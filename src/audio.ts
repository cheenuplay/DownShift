const ENGINE_SAMPLE_SLOTS = [
  { url: '/audio/engine-loop-0.wav', recordedRpm: 1100 },
  { url: '/audio/engine-loop-1.wav', recordedRpm: 2300 },
  { url: '/audio/engine-loop-2.wav', recordedRpm: 3700 },
  { url: '/audio/engine-loop-3.wav', recordedRpm: 5300 },
] as const;

export type EngineSoundMode = 'realistic' | 'classic';
type VolumeChannel = 'master' | 'engine' | 'effects';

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

interface EngineSample {
  source: AudioBufferSourceNode;
  gain: GainNode;
  recordedRpm: number;
}

export class EngineAudio {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private effectsBus: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private classicOscillator: OscillatorNode | null = null;
  private classicFilter: BiquadFilterNode | null = null;
  private classicGain: GainNode | null = null;
  private readonly engineSamples: EngineSample[] = [];
  private windGain: GainNode | null = null;
  private tireGain: GainNode | null = null;
  private gravelGain: GainNode | null = null;
  private muted = false;
  private masterVolume = 0.8;
  private engineVolume = 0.75;
  private effectsVolume = 0.7;
  private soundMode: EngineSoundMode = 'realistic';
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

    this.engineFilter = context.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 700;
    this.engineGain = context.createGain();
    this.engineGain.gain.value = 1;
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.engineBus);

    this.classicOscillator = context.createOscillator();
    this.classicOscillator.type = 'sawtooth';
    this.classicFilter = context.createBiquadFilter();
    this.classicFilter.type = 'lowpass';
    this.classicFilter.frequency.value = 900;
    this.classicGain = context.createGain();
    this.classicGain.gain.value = 0;
    this.classicOscillator.connect(this.classicFilter);
    this.classicFilter.connect(this.classicGain);
    this.classicGain.connect(this.engineBus);
    this.classicOscillator.start();

    const noiseSource = this.createNoiseSource();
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

    await context.resume();
    await this.loadEngineSamples(context);
    this.applyVolumes();
  }

  update(frame: EngineAudioFrame): void {
    if (!this.context || !this.engineFilter || !this.engineGain) return;
    const now = this.context.currentTime;
    const rpm = Math.max(0, frame.rpm);
    const throttle = Math.max(0, Math.min(1, frame.throttle));
    const firingHz = Math.max(1, (rpm / 60) * 4);
    this.classicOscillator?.frequency.setTargetAtTime(firingHz, now, 0.035);
    if (this.classicFilter) {
      this.classicFilter.frequency.setTargetAtTime(
        throttle < 0.08 && frame.speed > 2 ? 520 : 900,
        now,
        0.06,
      );
    }

    const decelFilter = throttle < 0.08 && frame.speed > 2 ? 0.58 : 1;
    const cutoff = Math.min(9000, (420 + rpm * 0.36 + throttle * 1600) * decelFilter);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
    const limiter = frame.revLimit && Math.sin(now * 48) > 0 ? 0.12 : 1;
    const engineLevel = frame.stalled ? 0 : (0.055 + throttle * 0.12) * limiter;
    this.classicGain?.gain.setTargetAtTime(
      this.soundMode === 'classic' || this.engineSamples.length === 0 ? engineLevel : 0,
      now,
      0.035,
    );
    this.updateSampleMix(rpm, engineLevel, now);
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

  setEngineSoundMode(mode: EngineSoundMode): void {
    this.soundMode = mode;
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

  private async loadEngineSamples(context: AudioContext): Promise<void> {
    const engineFilter = this.engineFilter;
    if (!engineFilter) throw new Error('Engine filter is not initialized');
    const results: (EngineSample | null)[] = await Promise.all(
      ENGINE_SAMPLE_SLOTS.map(async (slot): Promise<EngineSample | null> => {
        try {
          const response = await fetch(slot.url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const buffer = await context.decodeAudioData(await response.arrayBuffer());
          const source = context.createBufferSource();
          const gain = context.createGain();
          gain.gain.value = 0;
          source.buffer = buffer;
          source.loop = true;
          source.connect(gain);
          gain.connect(engineFilter);
          source.start();
          return { source, gain, recordedRpm: slot.recordedRpm };
        } catch (error) {
          console.warn(`Engine sample unavailable (${slot.url}); using synthesized fallback.`, error);
          return null;
        }
      }),
    );
    this.engineSamples.push(...results.filter((sample): sample is EngineSample => sample !== null));
  }

  private updateSampleMix(rpm: number, level: number, now: number): void {
    const sorted = [...this.engineSamples].sort((a, b) => a.recordedRpm - b.recordedRpm);
    for (const sample of sorted) {
      sample.source.playbackRate.setTargetAtTime(
        Math.max(0.5, Math.min(2.4, rpm / sample.recordedRpm)),
        now,
        0.045,
      );
      sample.gain.gain.setTargetAtTime(0, now, 0.045);
    }
    if (this.soundMode !== 'realistic' || sorted.length === 0) return;

    let lower = sorted[0];
    let upper = sorted[sorted.length - 1];
    for (let i = 1; i < sorted.length; i += 1) {
      if (rpm <= sorted[i].recordedRpm) {
        lower = sorted[i - 1];
        upper = sorted[i];
        break;
      }
    }
    if (lower === upper || rpm <= lower.recordedRpm) {
      lower.gain.gain.setTargetAtTime(level, now, 0.045);
      return;
    }
    if (rpm >= upper.recordedRpm) {
      upper.gain.gain.setTargetAtTime(level, now, 0.045);
      return;
    }
    const t = (rpm - lower.recordedRpm) / (upper.recordedRpm - lower.recordedRpm);
    lower.gain.gain.setTargetAtTime(level * Math.cos(t * Math.PI / 2), now, 0.045);
    upper.gain.gain.setTargetAtTime(level * Math.sin(t * Math.PI / 2), now, 0.045);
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
