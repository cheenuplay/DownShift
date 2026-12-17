import type { CarSoundProfile } from './car-presets';
import type { ExhaustFrameState } from './drivetrain';
import type { TransmissionKind } from './car-presets';

export type ExhaustEventKind = 'pop' | 'bang' | 'flutter' | 'limiter';

export interface ScheduledExhaustEvent {
  atMs: number;
  durationMs: number;
  intensity: number;
  kind: ExhaustEventKind;
}

export interface ExhaustSchedulerFrame {
  nowMs: number;
  dt: number;
  throttle: number;
  redline: number;
  boost: number;
  transmission: TransmissionKind;
  state: ExhaustFrameState;
  profile: CarSoundProfile;
  intensityScale: number;
}

const MAX_ACTIVE_EVENTS = 8;

export class ExhaustPopScheduler {
  private readonly queue: ScheduledExhaustEvent[] = [];
  private readonly activeUntil: number[] = [];
  private lastTailPopMs = Number.NEGATIVE_INFINITY;
  private nextLimiterPopMs = 0;
  private previousLift = false;

  constructor(private readonly random: () => number = Math.random) {}

  get pendingEvents(): readonly ScheduledExhaustEvent[] {
    return this.queue;
  }

  get activeCount(): number {
    return this.activeUntil.length;
  }

  scheduleLift(
    nowMs: number,
    profile: CarSoundProfile,
    heat: number,
    liftRpm: number,
    redline: number,
    intensityScale: number,
  ): number {
    if (intensityScale <= 0 || liftRpm < profile.popRpmMin) return 0;
    const heatScale = 0.25 + 0.75 * clamp01(heat);
    const rpmScale = clamp01((liftRpm - profile.popRpmMin) / Math.max(1, redline - profile.popRpmMin));
    const [minimum, maximum] = profile.popCount;
    const expected = minimum + (maximum - minimum) * heatScale * (0.45 + 0.55 * rpmScale);
    const scaled = Math.max(1, Math.round(expected * clamp(intensityScale, 0, 1.6)));
    const count = Math.min(maximum, scaled);
    const [shortest, longest] = profile.popIntervalMs;
    let atMs = nowMs;

    for (let index = 0; index < count; index += 1) {
      if (index > 0) {
        const progress = index / Math.max(1, count - 1);
        const base = shortest + (longest - shortest) * progress;
        atMs += base * (0.85 + this.random() * 0.3);
      }
      this.enqueue({
        atMs,
        durationMs: 60 + this.random() * 40,
        intensity: profile.popIntensity * heatScale * intensityScale,
        kind: 'pop',
      });
    }
    return count;
  }

  update(frame: ExhaustSchedulerFrame): ScheduledExhaustEvent[] {
    const { state, profile, nowMs, dt, intensityScale } = frame;
    if (intensityScale <= 0) {
      this.cancel();
      return [];
    }
    const hasThrottle = frame.throttle >= 0.1;
    if (hasThrottle) {
      this.previousLift = state.liftEvent;
      this.cancelBurble();
    } else if (state.liftEvent && !this.previousLift) {
      this.scheduleLift(nowMs, profile, state.heat, state.liftRpm, frame.redline, intensityScale);
    }
    this.previousLift = state.liftEvent;

    if (state.shiftEvent !== 0 && profile.shiftBang > 0) {
      const heatScale = 0.3 + state.heat * 0.7;
      this.enqueue({
        atMs: nowMs,
        durationMs: 70 + this.random() * 25,
        intensity: profile.shiftBang * heatScale * intensityScale,
        kind: 'bang',
      });
      const smallPops = Math.floor(this.random() * 3);
      for (let index = 0; index < smallPops; index += 1) {
        this.enqueue({
          atMs: nowMs + 18 + index * (20 + this.random() * 20),
          durationMs: 60 + this.random() * 30,
          intensity: profile.shiftBang * heatScale * intensityScale * 0.35,
          kind: 'pop',
        });
      }
    }

    if (state.limiter && profile.limiterBurble > 0 && nowMs >= this.nextLimiterPopMs) {
      this.enqueue({
        atMs: nowMs,
        durationMs: 65 + this.random() * 25,
        intensity: profile.limiterBurble * intensityScale * 0.45,
        kind: 'limiter',
      });
      this.nextLimiterPopMs = nowMs + 70 + this.random() * 40;
    }

    if (
      state.overrun &&
      !hasThrottle &&
      frame.throttle < 0.05 &&
      state.heat > 0.05 &&
      nowMs - this.lastTailPopMs >= 40 &&
      this.random() < clamp(dt * 8 * state.heat * profile.popIntensity * intensityScale, 0, 1)
    ) {
      this.enqueue({
        atMs: nowMs,
        durationMs: 60 + this.random() * 40,
        intensity: profile.popIntensity * state.heat * intensityScale * 0.55,
        kind: 'pop',
      });
      this.lastTailPopMs = nowMs;
    }

    if (!hasThrottle && state.liftEvent && frame.boost > 0.35 && (profile.turboFlutter ?? 0) > 0) {
      const flutter = profile.turboFlutter ?? 0;
      const bursts = 2 + Math.floor(this.random() * 3);
      for (let index = 0; index < bursts; index += 1) {
        this.enqueue({
          atMs: nowMs + index * (18 + this.random() * 12),
          durationMs: 28 + this.random() * 15,
          intensity: flutter * clamp01(frame.boost) * intensityScale,
          kind: 'flutter',
        });
      }
    }

    return this.drain(nowMs);
  }

  cancel(): void {
    this.queue.length = 0;
    this.activeUntil.length = 0;
    this.lastTailPopMs = Number.NEGATIVE_INFINITY;
    this.nextLimiterPopMs = 0;
    this.previousLift = false;
  }

  private cancelBurble(): void {
    this.queue.length = 0;
    this.lastTailPopMs = Number.NEGATIVE_INFINITY;
  }

  private enqueue(event: ScheduledExhaustEvent): void {
    if (event.intensity <= 0) return;
    const insertionIndex = this.queue.findIndex((queued) => queued.atMs > event.atMs);
    if (insertionIndex < 0) this.queue.push(event);
    else this.queue.splice(insertionIndex, 0, event);
  }

  private drain(nowMs: number): ScheduledExhaustEvent[] {
    for (let index = this.activeUntil.length - 1; index >= 0; index -= 1) {
      if ((this.activeUntil[index] ?? 0) <= nowMs) this.activeUntil.splice(index, 1);
    }
    const due: ScheduledExhaustEvent[] = [];
    while (this.queue.length > 0 && (this.queue[0]?.atMs ?? Infinity) <= nowMs) {
      const event = this.queue.shift();
      if (!event || this.activeUntil.length >= MAX_ACTIVE_EVENTS) continue;
      due.push(event);
      this.activeUntil.push(nowMs + event.durationMs);
    }
    return due;
  }
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Number.isFinite(value) ? value : minimum));
}
