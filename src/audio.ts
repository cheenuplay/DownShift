import type { CarSpec, CarSoundProfile } from './car-presets';
import type { ExhaustFrameState } from './drivetrain';
import {
  ExhaustPopScheduler,
  type ScheduledExhaustEvent,
} from './exhaust-scheduler';
import {
  fetchCarAudioManifest,
  type CarAudioLoop,
  type CarLoopSlot,
} from './car-audio-overrides';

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
  redline?: number;
  cylinders?: number;
  throttle: number;
  speed: number;
  dt?: number;
  stalled: boolean;
  revLimit: boolean;
  wheelspin: boolean;
  skidding: boolean;
  slipRatio?: number;
  braking: number;
  offRoad: boolean;
  blowOff?: boolean;
  boost?: number;
  exhaust?: ExhaustFrameState;
  soundProfile?: CarSoundProfile;
  transmission?: 'manual' | 'dct' | 'auto';
}

interface EngineSample {
  source: AudioBufferSourceNode;
  gain: GainNode;
  recordedRpm: number;
}

export class EngineAudio {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private engineBus: GainNode | null = null;
  private effectsBus: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineHighpass: BiquadFilterNode | null = null;
  private enginePeaking: BiquadFilterNode | null = null;
  private classicOscillator: OscillatorNode | null = null;
  private classicFilter: BiquadFilterNode | null = null;
  private classicGain: GainNode | null = null;
  private readonly profileHarmonics: Array<{ oscillator: OscillatorNode; gain: GainNode }> = [];
  private whistleOscillator: OscillatorNode | null = null;
  private whistleToneGain: GainNode | null = null;
  private customWhistleSource: AudioBufferSourceNode | null = null;
  private transmissionOscillator: OscillatorNode | null = null;
  private readonly engineSamples: EngineSample[] = [];
  private windGain: GainNode | null = null;
  private tireScrubGain: GainNode | null = null;
  private tireScrubFilter: BiquadFilterNode | null = null;
  private tireSquealGain: GainNode | null = null;
  private tireSquealFilter: BiquadFilterNode | null = null;
  private tireHowlGain: GainNode | null = null;
  private tireHowlFilter: BiquadFilterNode | null = null;
  private tireChatterLfo: OscillatorNode | null = null;
  private tireChatterGain: GainNode | null = null;
  private gravelGain: GainNode | null = null;
  private intakeGain: GainNode | null = null;
  private transmissionGain: GainNode | null = null;
  private whistleGain: GainNode | null = null;
  private weatherGain: GainNode | null = null;
  private readonly exhaustScheduler = new ExhaustPopScheduler();
  private readonly exhaustSources = new Set<AudioScheduledSourceNode>();
  private readonly customEngineSamples: EngineSample[] = [];
  private customPopBuffers: AudioBuffer[] = [];
  private selectedCar: CarSpec | null = null;
  private overridesCarId: string | null = null;
  private exhaustEventHandler: ((event: ScheduledExhaustEvent, flameSize: number) => void) | null = null;
  private exhaustIntensity = 1;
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
    this.limiter = context.createDynamicsCompressor();
    this.limiter.threshold.value = -8;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.12;
    this.engineBus = context.createGain();
    this.effectsBus = context.createGain();
    this.masterGain.gain.value = this.masterVolume;
    this.engineBus.gain.value = this.engineVolume;
    this.effectsBus.gain.value = this.effectsVolume;
    this.engineBus.connect(this.masterGain);
    this.effectsBus.connect(this.masterGain);
    this.masterGain.connect(this.limiter);
    this.limiter.connect(context.destination);

    this.engineFilter = context.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 700;
    this.engineHighpass = context.createBiquadFilter();
    this.engineHighpass.type = 'highpass';
    this.engineHighpass.frequency.value = 70;
    this.enginePeaking = context.createBiquadFilter();
    this.enginePeaking.type = 'peaking';
    this.enginePeaking.frequency.value = 480;
    this.enginePeaking.Q.value = 0.8;
    this.enginePeaking.gain.value = 2;
    this.engineGain = context.createGain();
    this.engineGain.gain.value = 1;
    this.engineFilter.connect(this.engineHighpass);
    this.engineHighpass.connect(this.enginePeaking);
    this.enginePeaking.connect(this.engineGain);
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
    for (let index = 0; index < 3; index += 1) {
      const oscillator = context.createOscillator();
      oscillator.type = 'triangle';
      const gain = context.createGain();
      gain.gain.value = 0;
      oscillator.connect(gain);
      gain.connect(this.engineBus);
      oscillator.start();
      this.profileHarmonics.push({ oscillator, gain });
    }

    const noiseSource = this.createNoiseSource();
    const windFilter = context.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 520;
    this.windGain = context.createGain();
    this.windGain.gain.value = 0;
    noiseSource.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.effectsBus);

    // Layered realistic tire grip / scrub / squeal synthesizer (zero harsh white-noise hiss!)
    const pinkSource = this.createPinkNoiseSource();
    const tireBus = context.createBiquadFilter();
    tireBus.type = 'lowpass';
    tireBus.frequency.value = 2800; // Caps harsh fizzy highs
    tireBus.Q.value = 0.7;
    tireBus.connect(this.effectsBus);

    // Layer A: warm rubber-on-asphalt scrub texture (low-mid)
    this.tireScrubFilter = context.createBiquadFilter();
    this.tireScrubFilter.type = 'bandpass';
    this.tireScrubFilter.frequency.value = 520;
    this.tireScrubFilter.Q.value = 1.0;
    this.tireScrubGain = context.createGain();
    this.tireScrubGain.gain.value = 0;
    pinkSource.connect(this.tireScrubFilter);
    this.tireScrubFilter.connect(this.tireScrubGain);
    this.tireScrubGain.connect(tireBus);

    // Layer B: resonant stick-slip tread squeal (mid, chatter-modulated)
    this.tireSquealFilter = context.createBiquadFilter();
    this.tireSquealFilter.type = 'bandpass';
    this.tireSquealFilter.frequency.value = 1280;
    this.tireSquealFilter.Q.value = 5.2;
    this.tireSquealGain = context.createGain();
    this.tireSquealGain.gain.value = 0;
    pinkSource.connect(this.tireSquealFilter);
    this.tireSquealFilter.connect(this.tireSquealGain);
    this.tireSquealGain.connect(tireBus);

    // Layer C: subtle secondary harmonic howl at high slip / fast corners
    this.tireHowlFilter = context.createBiquadFilter();
    this.tireHowlFilter.type = 'bandpass';
    this.tireHowlFilter.frequency.value = 1920;
    this.tireHowlFilter.Q.value = 7.0;
    this.tireHowlGain = context.createGain();
    this.tireHowlGain.gain.value = 0;
    pinkSource.connect(this.tireHowlFilter);
    this.tireHowlFilter.connect(this.tireHowlGain);
    this.tireHowlGain.connect(tireBus);

    // Subtle stick-slip rubber chatter LFO sweeping the squeal pitch
    this.tireChatterLfo = context.createOscillator();
    this.tireChatterLfo.type = 'sine';
    this.tireChatterLfo.frequency.value = 18;
    this.tireChatterGain = context.createGain();
    this.tireChatterGain.gain.value = 0;
    this.tireChatterLfo.connect(this.tireChatterGain);
    this.tireChatterGain.connect(this.tireSquealFilter.frequency);
    this.tireChatterLfo.start();

    const gravelFilter = context.createBiquadFilter();
    gravelFilter.type = 'lowpass';
    gravelFilter.frequency.value = 440;
    this.gravelGain = context.createGain();
    this.gravelGain.gain.value = 0;
    pinkSource.connect(gravelFilter);
    gravelFilter.connect(this.gravelGain);
    this.gravelGain.connect(this.effectsBus);

    const intakeFilter = context.createBiquadFilter();
    intakeFilter.type = 'bandpass';
    intakeFilter.frequency.value = 1400;
    intakeFilter.Q.value = 0.6;
    this.intakeGain = context.createGain();
    this.intakeGain.gain.value = 0;
    noiseSource.connect(intakeFilter);
    intakeFilter.connect(this.intakeGain);
    this.intakeGain.connect(this.effectsBus);

    const transmissionOscillator = context.createOscillator();
    this.transmissionOscillator = transmissionOscillator;
    transmissionOscillator.type = 'sine';
    transmissionOscillator.frequency.value = 120;
    const transmissionFilter = context.createBiquadFilter();
    transmissionFilter.type = 'bandpass';
    transmissionFilter.frequency.value = 800;
    transmissionFilter.Q.value = 3;
    this.transmissionGain = context.createGain();
    this.transmissionGain.gain.value = 0;
    transmissionOscillator.connect(transmissionFilter);
    transmissionFilter.connect(this.transmissionGain);
    this.transmissionGain.connect(this.effectsBus);
    transmissionOscillator.start();

    const weatherFilter = context.createBiquadFilter();
    weatherFilter.type = 'bandpass';
    weatherFilter.frequency.value = 3200;
    weatherFilter.Q.value = 1.2;
    this.weatherGain = context.createGain();
    this.weatherGain.gain.value = 0;
    noiseSource.connect(weatherFilter);
    weatherFilter.connect(this.weatherGain);
    this.weatherGain.connect(this.effectsBus);

    const whistleOscillator = context.createOscillator();
    this.whistleOscillator = whistleOscillator;
    whistleOscillator.type = 'sine';
    whistleOscillator.frequency.value = 900;
    this.whistleToneGain = context.createGain();
    this.whistleToneGain.gain.value = 1;
    this.whistleGain = context.createGain();
    this.whistleGain.gain.value = 0;
    whistleOscillator.connect(this.whistleToneGain);
    this.whistleToneGain.connect(this.whistleGain);
    this.whistleGain.connect(this.effectsBus);
    whistleOscillator.start();

    await context.resume();
    await this.loadEngineSamples(context);
    if (this.selectedCar) await this.loadCarOverrides(this.selectedCar, context);
    this.applyVolumes();
  }

  update(frame: EngineAudioFrame): void {
    if (!this.context || !this.engineFilter || !this.engineGain) return;
    const now = this.context.currentTime;
    const rpm = Math.max(0, frame.rpm);
    const throttle = Math.max(0, Math.min(1, frame.throttle));
    const hasEngineSamples = this.customEngineSamples.length > 0 || this.engineSamples.length > 0;
    const cylinders = Math.max(1, frame.cylinders ?? 4);
    const firingHz = Math.max(1, (rpm / 60) * cylinders / 2);
    this.classicOscillator?.frequency.setTargetAtTime(firingHz, now, 0.035);
    if (this.classicFilter) {
      this.classicFilter.frequency.setTargetAtTime(
        throttle < 0.08 && frame.speed > 2 ? 520 : 900,
        now,
        0.06,
      );
    }

    const decelFilter = throttle < 0.08 && frame.speed > 2 ? 0.58 : 1;
    const redline = Math.max(1000, frame.redline ?? 7000);
    const profile = this.soundMode === 'classic' ? undefined : frame.soundProfile;
    const cutoff = Math.min(
      profile?.lowpassHz ?? 9000,
      9000,
      (420 + rpm * (9000 / redline) * 0.36 + throttle * 1600) * decelFilter,
    );
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
    this.engineHighpass?.frequency.setTargetAtTime(profile?.highpassHz ?? 70, now, 0.08);
    this.enginePeaking?.frequency.setTargetAtTime(profile?.peakingHz ?? 480, now, 0.08);
    this.enginePeaking?.gain.setTargetAtTime(profile?.peakingGainDb ?? 0, now, 0.08);
    const limiter = frame.revLimit && Math.sin(now * 48) > 0 ? 0.12 : 1;
    const roughness = profile && rpm < redline * 0.22
      ? 1 + Math.sin(now * 37) * profile.idleRoughness
      : 1;
    const engineLevel = frame.stalled ? 0 : (0.055 + throttle * 0.12) * limiter * roughness;
    this.classicGain?.gain.setTargetAtTime(
      this.soundMode === 'classic' || !hasEngineSamples ? engineLevel : 0,
      now,
      0.035,
    );
    for (let index = 0; index < this.profileHarmonics.length; index += 1) {
      const harmonic = this.profileHarmonics[index];
      if (!harmonic) continue;
      const weight = profile?.harmonicWeights[index + 1] ?? 0;
      harmonic.oscillator.frequency.setTargetAtTime(firingHz * (index + 2), now, 0.04);
      harmonic.gain.gain.setTargetAtTime(
        profile && this.soundMode === 'realistic' && !hasEngineSamples
          ? engineLevel * weight * 0.35
          : 0,
        now,
        0.04,
      );
    }
    this.updateSampleMix(rpm, engineLevel, now);
    this.windGain?.gain.setTargetAtTime(Math.min(0.18, frame.speed / 190), now, 0.12);

    // Velocity & slip-proportional 3-layer tire grip/wheelspin synthesis
    const absSpeed = Math.abs(frame.speed);
    const speedFactor = Math.min(1, absSpeed / 22);
    const slip = Math.max(0, Math.min(1, frame.slipRatio ?? 0));
    const brakeSlip = frame.braking > 0.78 && absSpeed > 3 ? (frame.braking - 0.78) * 1.4 : 0;
    let tireIntensity = 0;
    if (frame.wheelspin) {
      // Smooth launch chirp even at low wheel speed, deeper & stronger with higher slipRatio
      tireIntensity = Math.min(1, 0.32 + slip * 1.35) * Math.min(1, 0.35 + speedFactor * 0.85);
    } else if (frame.skidding) {
      tireIntensity = Math.min(0.85, 0.25 + speedFactor * 0.6);
    } else if (brakeSlip > 0) {
      tireIntensity = Math.min(0.65, brakeSlip * speedFactor);
    }
    if (frame.offRoad) tireIntensity *= 0.25; // Dirt/gravel dominates off-road

    const tireTau = tireIntensity > 0.02 ? 0.075 : 0.16;
    const pitchLift = speedFactor * 360 + slip * 220;
    this.tireScrubFilter?.frequency.setTargetAtTime(420 + speedFactor * 260, now, 0.08);
    this.tireSquealFilter?.frequency.setTargetAtTime(1020 + pitchLift, now, 0.08);
    this.tireHowlFilter?.frequency.setTargetAtTime(1680 + pitchLift * 1.15, now, 0.09);
    this.tireChatterLfo?.frequency.setTargetAtTime(15 + speedFactor * 14, now, 0.1);
    this.tireChatterGain?.gain.setTargetAtTime(tireIntensity * 42, now, 0.08);

    this.tireScrubGain?.gain.setTargetAtTime(tireIntensity * 0.11, now, tireTau);
    this.tireSquealGain?.gain.setTargetAtTime(Math.max(0, tireIntensity - 0.08) * 0.085, now, tireTau);
    this.tireHowlGain?.gain.setTargetAtTime(Math.max(0, tireIntensity - 0.32) * 0.055, now, tireTau);
    this.gravelGain?.gain.setTargetAtTime(frame.offRoad && absSpeed > 1 ? Math.min(0.16, 0.04 + speedFactor * 0.14) : 0, now, 0.09);
    this.intakeGain?.gain.setTargetAtTime(
      profile ? profile.intakeNoiseLevel * throttle * (0.35 + rpm / redline * 0.65) : 0,
      now,
      0.08,
    );
    this.transmissionGain?.gain.setTargetAtTime(
      profile && frame.speed > 1 ? profile.transmissionWhine * frame.speed / 55 : 0,
      now,
      0.08,
    );
    this.whistleGain?.gain.setTargetAtTime(
      profile && (frame.boost ?? 0) > 0.2
        ? (profile.whistleGain ?? 0) * (frame.boost ?? 0)
        : 0,
      now,
      0.08,
    );
    this.whistleToneGain?.gain.setTargetAtTime(this.customWhistleSource ? 0 : 1, now, 0.08);
    this.whistleOscillator?.frequency.setTargetAtTime(
      700 + rpm / redline * 1300,
      now,
      0.08,
    );
    this.transmissionOscillator?.frequency.setTargetAtTime(
      90 + frame.speed * 13,
      now,
      0.08,
    );

    if (
      profile &&
      frame.exhaust &&
      !frame.stalled &&
      this.context.state === 'running' &&
      this.soundMode === 'realistic' &&
      !this.muted
    ) {
      const events = this.exhaustScheduler.update({
        nowMs: now * 1000,
        dt: Math.min(0.1, Math.max(0, frame.dt ?? 0)),
        throttle,
        redline,
        boost: frame.boost ?? 0,
        transmission: frame.transmission ?? 'manual',
        state: frame.exhaust,
        profile,
        intensityScale: this.exhaustIntensity,
      });
      for (const event of events) {
        this.playExhaustEvent(event, profile);
        this.exhaustEventHandler?.(event, profile.flameSize);
      }
    } else {
      this.cancelExhaustEvents();
    }

    if (frame.stalled && !this.wasStalled) this.playEngineOff();
    if (frame.blowOff) this.playBlowOff();
    this.wasStalled = frame.stalled;
  }

  setEngineSoundMode(mode: EngineSoundMode): void {
    this.soundMode = mode;
    if (mode === 'classic') {
      this.exhaustScheduler.cancel();
      this.stopExhaustVoices();
    }
  }

  setExhaustIntensity(value: number): void {
    this.exhaustIntensity = Math.max(0, Math.min(1.6, value));
    if (this.exhaustIntensity === 0) {
      this.exhaustScheduler.cancel();
      this.stopExhaustVoices();
    }
  }

  setWeatherAmbience(weather: string, intensity: number): void {
    if (!this.weatherGain) return;
    const level = Math.max(0, Math.min(1, intensity));
    let base = 0;
    switch (weather) {
      case 'rain':
        base = 0.14;
        break;
      case 'heavy-rain':
        base = 0.26;
        break;
      case 'snowfall':
        base = 0.06;
        break;
      case 'fog':
        base = 0.02;
        break;
      default:
        base = 0;
    }
    this.weatherGain.gain.setTargetAtTime(base * level, this.context?.currentTime ?? 0, 0.1);
  }

  setVehicle(spec: CarSpec | null): void {
    if (this.selectedCar?.id === spec?.id) return;
    this.cancelExhaustEvents();
    this.selectedCar = spec;
    if (this.context && spec) void this.loadCarOverrides(spec, this.context);
    else this.clearCarOverrides();
  }

  setExhaustEventHandler(
    handler: ((event: ScheduledExhaustEvent, flameSize: number) => void) | null,
  ): void {
    this.exhaustEventHandler = handler;
  }

  cancelExhaustEvents(): void {
    this.exhaustScheduler.cancel();
    this.stopExhaustVoices();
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
    if (this.muted) {
      this.exhaustScheduler.cancel();
      this.stopExhaustVoices();
    }
    return this.muted;
  }

  async suspend(): Promise<void> {
    this.cancelExhaustEvents();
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

  passBy(): void {
    this.playTone(260, 0.18, 0.09, 'triangle');
  }

  horn(): void {
    this.playTone(420, 0.28, 0.12, 'square');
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
    const samples = this.customEngineSamples.length > 0 ? this.customEngineSamples : this.engineSamples;
    const sorted = [...samples].sort((a, b) => a.recordedRpm - b.recordedRpm);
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

  private async loadCarOverrides(spec: CarSpec, context: AudioContext): Promise<void> {
    if (this.overridesCarId === spec.id) return;
    this.clearCarOverrides();
    const manifest = await fetchCarAudioManifest(spec.id);
    if (!manifest || this.context !== context || this.selectedCar?.id !== spec.id) return;

    const loopEntries: Array<[CarLoopSlot, CarAudioLoop]> = [];
    for (const slot of ['idle', 'low', 'mid', 'high'] as const) {
      const loop = manifest.loops[slot];
      if (loop) loopEntries.push([slot, loop]);
    }
    const loadedLoops = await Promise.all(loopEntries.map(async ([, loop]): Promise<EngineSample | null> => {
      const buffer = await this.fetchAudioBuffer(context, `/audio/cars/${spec.id}/${loop.file}`);
      if (!buffer) return null;
      const source = context.createBufferSource();
      const gain = context.createGain();
      gain.gain.value = 0;
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      gain.connect(this.engineFilter ?? context.destination);
      source.start();
      return { source, gain, recordedRpm: loop.recordedRpm };
    }));
    const loadedPops = await Promise.all(manifest.pops.map(async (file) =>
      this.fetchAudioBuffer(context, `/audio/cars/${spec.id}/${file}`)));
    const whistleBuffer = manifest.whistleLoop
      ? await this.fetchAudioBuffer(context, `/audio/cars/${spec.id}/${manifest.whistleLoop}`)
      : null;
    if (this.context !== context || this.selectedCar?.id !== spec.id) {
      for (const sample of loadedLoops) {
        if (!sample) continue;
        sample.source.stop();
        sample.source.disconnect();
        sample.gain.disconnect();
      }
      return;
    }
    this.customEngineSamples.push(...loadedLoops.filter((sample): sample is EngineSample => sample !== null));
    this.customPopBuffers = loadedPops.filter((buffer): buffer is AudioBuffer => buffer !== null);
    if (whistleBuffer && this.whistleGain) {
      const source = context.createBufferSource();
      source.buffer = whistleBuffer;
      source.loop = true;
      source.connect(this.whistleGain);
      source.start();
      this.customWhistleSource = source;
    }
    this.overridesCarId = spec.id;
  }

  private async fetchAudioBuffer(context: AudioContext, url: string): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(url);
      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (
        !response.ok ||
        (!contentType.startsWith('audio/') && !contentType.includes('application/octet-stream'))
      ) return null;
      return await context.decodeAudioData(await response.arrayBuffer());
    } catch {
      return null;
    }
  }

  private clearCarOverrides(): void {
    if (this.customWhistleSource) {
      try {
        this.customWhistleSource.stop();
      } catch {
        // The optional loop may have stopped before a new vehicle was selected.
      }
      this.customWhistleSource.disconnect();
      this.customWhistleSource = null;
    }
    for (const sample of this.customEngineSamples) {
      try {
        sample.source.stop();
      } catch {
        // A loop may already have stopped while the selected preset was changing.
      }
      sample.source.disconnect();
      sample.gain.disconnect();
    }
    this.customEngineSamples.length = 0;
    this.customPopBuffers = [];
    this.overridesCarId = null;
  }

  private playExhaustEvent(event: ScheduledExhaustEvent, profile: CarSoundProfile): void {
    if (!this.context || !this.effectsBus || this.context.state !== 'running' || this.muted) return;
    const now = this.context.currentTime;
    const duration = event.durationMs / 1000;
    const intensity = Math.min(1, event.intensity);
    const customBuffer = event.kind === 'pop' && this.customPopBuffers.length > 0
      ? this.customPopBuffers[Math.floor(Math.random() * this.customPopBuffers.length)]
      : undefined;
    if (customBuffer) {
      const source = this.context.createBufferSource();
      const gain = this.context.createGain();
      source.buffer = customBuffer;
      source.connect(gain);
      gain.connect(this.effectsBus);
      gain.gain.setValueAtTime(Math.max(0.001, intensity), now);
      source.onended = () => this.exhaustSources.delete(source);
      this.exhaustSources.add(source);
      source.start(now);
      source.stop(now + Math.min(duration, customBuffer.duration));
      return;
    }

    const crack = this.context.createOscillator();
    const crackGain = this.context.createGain();
    crack.type = 'sawtooth';
    const crackFrequency = event.kind === 'limiter' ? profile.crackFreqHz * 1.15 : profile.crackFreqHz;
    crack.frequency.setValueAtTime(crackFrequency, now);
    crack.frequency.exponentialRampToValueAtTime(Math.max(80, crackFrequency * 0.45), now + duration);
    crackGain.gain.setValueAtTime(Math.max(0.001, intensity * 0.12), now);
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    crack.connect(crackGain);
    crackGain.connect(this.effectsBus);
    crack.onended = () => this.exhaustSources.delete(crack);
    this.exhaustSources.add(crack);
    crack.start(now);
    crack.stop(now + duration);

    const thump = this.context.createOscillator();
    const thumpGain = this.context.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(profile.thumpFreqHz, now);
    thump.frequency.exponentialRampToValueAtTime(Math.max(30, profile.bodyFreqHz * 0.35), now + duration);
    thumpGain.gain.setValueAtTime(Math.max(0.001, intensity * 0.2), now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    thump.connect(thumpGain);
    thumpGain.connect(this.effectsBus);
    thump.onended = () => this.exhaustSources.delete(thump);
    this.exhaustSources.add(thump);
    thump.start(now);
    thump.stop(now + duration);
  }

  private stopExhaustVoices(): void {
    for (const source of this.exhaustSources) {
      try {
        source.stop();
      } catch {
        // Sources can finish between the scheduler and this cleanup.
      }
    }
    this.exhaustSources.clear();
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

  private createPinkNoiseSource(): AudioBufferSourceNode {
    if (!this.context) throw new Error('Audio context is not initialized');
    const context = this.context;
    const length = context.sampleRate * 3;
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    // Paul Kellet pink-noise filter: warm -3 dB/oct roll-off (sounds like real rubber/gravel!)
    let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.start();
    return source;
  }

  private playEngineOff(): void {
    this.playTone(270, 0.24, 0.05, 'sawtooth', 42);
  }

  private playBlowOff(): void {
    this.playTone(1050, 0.12, 0.045, 'sawtooth', 360);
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
