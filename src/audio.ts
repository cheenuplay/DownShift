const ENGINE_CYLINDERS = 4;

export interface EngineAudioFrame {
  rpm: number;
  throttle: number;
  speed: number;
  stalled: boolean;
  revLimit: boolean;
  wheelspin: boolean;
  skidding: boolean;
  braking: number;
  offRoad: boolean;
}

type VolumeChannel = 'master' | 'engine' | 'effects';

function makeDistortionCurve() {
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i += 1) {
    const x = (i * 2) / curve.length - 1;
    curve[i] = Math.tanh(x * 2.8);
  }
  return curve;
}

export class EngineAudio {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private effectsBus: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscillators: OscillatorNode[] = [];
  private intakeGain: GainNode | null = null;
  private exhaustGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private gravelGain: GainNode | null = null;
  private muted = false;
  private masterVolume = 0.8;
  private engineVolume = 0.75;
  private effectsVolume = 0.7;
  private wasStalled = false;

  async start(): Promise<void> {
    if (this.context) {
      await this.context.resume();
      return;
    }

    this.context = new AudioContext();
    const context = this.context;
    this.masterGain = context.createGain();
    this.engineBus = context.createGain();
    this.effectsBus = context.createGain();
    this.masterGain.gain.value = this.masterVolume;
    this.engineBus.gain.value = this.engineVolume;
    this.effectsBus.gain.value = this.effectsVolume;
    this.engineBus.connect(this.masterGain);
    this.effectsBus.connect(this.masterGain);
    this.masterGain.connect(context.destination);

    const waveshaper = context.createWaveShaper();
    waveshaper.curve = makeDistortionCurve();
    waveshaper.oversample = '2x';
    this.engineFilter = context.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 700;
    this.engineGain = context.createGain();
    this.engineGain.gain.value = 0;
    waveshaper.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.engineBus);

    for (const [type, gainValue] of [['sawtooth', 0.62], ['sine', 0.16], ['triangle', 0.22]] as const) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = type;
      gain.gain.value = gainValue;
      oscillator.connect(gain);
      gain.connect(waveshaper);
      oscillator.start();
      this.oscillators.push(oscillator);
    }

    const noiseSource = this.createNoiseSource();
    const intakeFilter = context.createBiquadFilter();
    intakeFilter.type = 'highpass';
    intakeFilter.frequency.value = 850;
    this.intakeGain = context.createGain();
    this.intakeGain.gain.value = 0;
    noiseSource.connect(intakeFilter);
    intakeFilter.connect(this.intakeGain);
    this.intakeGain.connect(this.effectsBus);

    const exhaustFilter = context.createBiquadFilter();
    exhaustFilter.type = 'bandpass';
    exhaustFilter.frequency.value = 280;
    exhaustFilter.Q.value = 0.7;
    this.exhaustGain = context.createGain();
    this.exhaustGain.gain.value = 0;
    noiseSource.connect(exhaustFilter);
    exhaustFilter.connect(this.exhaustGain);
    this.exhaustGain.connect(this.effectsBus);

    const windFilter = context.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 520;
    this.windGain = context.createGain();
    this.windGain.gain.value = 0;
    noiseSource.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.effectsBus);

    const tireFilter = context.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.value = 2200;
    tireFilter.Q.value = 1.4;
    this.tireGain = context.createGain();
    this.tireGain.gain.value = 0;
    noiseSource.connect(tireFilter);
    tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.effectsBus);

    const gravelFilter = context.createBiquadFilter();
    gravelFilter.type = 'lowpass';
    gravelFilter.frequency.value = 520;
    this.gravelGain = context.createGain();
    this.gravelGain.gain.value = 0;
    noiseSource.connect(gravelFilter);
    gravelFilter.connect(this.gravelGain);
    this.gravelGain.connect(this.effectsBus);

    this.applyVolumes();
    await context.resume();
  }

  update(frame: EngineAudioFrame): void {
    if (!this.context || !this.engineFilter || !this.engineGain) return;
    const now = this.context.currentTime;
    const rpm = Math.max(0, frame.rpm);
    const throttle = Math.max(0, Math.min(1, frame.throttle));
    const firingHz = Math.max(1, (rpm / 60) * (ENGINE_CYLINDERS / 2));
    this.oscillators[0]?.frequency.setTargetAtTime(firingHz, now, 0.035);
    this.oscillators[1]?.frequency.setTargetAtTime(firingHz * 2, now, 0.035);
    this.oscillators[2]?.frequency.setTargetAtTime(Math.max(1, firingHz * 0.5), now, 0.035);

    const cutoff = Math.min(9000, 420 + rpm * 0.36 + throttle * 1600);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
    const limiter = frame.revLimit ? 0.18 + Math.abs(Math.sin(now * 48)) * 0.74 : 1;
    const engineLevel = frame.stalled ? 0 : (0.045 + throttle * 0.13) * limiter;
    this.engineGain.gain.setTargetAtTime(engineLevel, now, 0.035);
    this.intakeGain?.gain.setTargetAtTime(throttle * 0.22, now, 0.08);
    this.exhaustGain?.gain.setTargetAtTime(0.035 + throttle * 0.12, now, 0.08);
    this.windGain?.gain.setTargetAtTime(Math.min(0.18, frame.speed / 190), now, 0.12);

    const tireLevel = frame.wheelspin || frame.skidding
      ? 0.2
      : frame.braking > 0.72
        ? (frame.braking - 0.72) * 0.45
        : 0;
    this.tireGain?.gain.setTargetAtTime(tireLevel, now, 0.05);
    this.gravelGain?.gain.setTargetAtTime(frame.offRoad ? 0.18 : 0, now, 0.07);

    if (frame.stalled && !this.wasStalled) this.playEngineOff();
    this.wasStalled = frame.stalled;
  }

  setVolume(channel: VolumeChannel, value: number): void {
    const volume = Math.max(0, Math.min(1, value));
    if (channel === 'master') this.masterVolume = volume;
    else if (channel === 'engine') this.engineVolume = volume;
    else this.effectsVolume = volume;
    this.applyVolumes();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyVolumes();
    return this.muted;
  }

  async suspend(): Promise<void> {
    if (this.context && this.context.state === 'running') await this.context.suspend();
  }

  async resume(): Promise<void> {
    if (this.context && this.context.state !== 'running') await this.context.resume();
  }

  shift(): void {
    this.playTone(820, 0.045, 0.045, 'square');
    this.playTone(125, 0.08, 0.018, 'sine');
  }

  crash(): void {
    this.playTone(74, 0.28, 0.22, 'triangle');
    this.playTone(42, 0.36, 0.18, 'sine');
  }

  private createNoiseSource(): AudioBufferSourceNode {
    if (!this.context) throw new Error('Audio context is not initialized');
    const context = this.context;
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.start();
    return source;
  }

  private playEngineOff(): void {
    this.playTone(270, 0.24, 0.05, 'sawtooth', 42);
  }

  private playTone(
    frequency: number,
    duration: number,
    volume: number,
    type: OscillatorType,
    endFrequency = frequency,
  ): void {
    if (!this.context || !this.effectsBus) return;
    const now = this.context.currentTime;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    oscillator.connect(gain);
    gain.connect(this.effectsBus);
    oscillator.start(now);
    oscillator.stop(now + duration);
  }

  private applyVolumes(): void {
    if (!this.context || !this.masterGain || !this.engineBus || !this.effectsBus) return;
    const now = this.context.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, now, 0.025);
    this.engineBus.gain.setTargetAtTime(this.engineVolume, now, 0.025);
    this.effectsBus.gain.setTargetAtTime(this.effectsVolume, now, 0.025);
  }
}
