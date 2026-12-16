const PRESS_TIME = 0.08;
const MIN_TAP_TRAVEL = 0.18;

export class ClutchPedal {
  value = 0;
  releaseTime = 0.3;
  private held = false;
  private pressStartedAt = 0;
  private tapPeak = 0;

  setHeld(held: boolean, timestampMs = performance.now()): void {
    if (held === this.held) return;
    this.held = held;
    if (held) {
      this.pressStartedAt = timestampMs;
      return;
    }

    const pressDuration = Math.max(0, (timestampMs - this.pressStartedAt) / 1000);
    if (this.value < 1) {
      this.tapPeak = Math.max(this.tapPeak, Math.max(MIN_TAP_TRAVEL, Math.min(1, pressDuration / PRESS_TIME)));
    }
  }

  update(dt: number): number {
    if (!Number.isFinite(dt) || dt <= 0) return this.value;
    if (this.held) {
      this.value = Math.min(1, this.value + dt / PRESS_TIME);
      this.tapPeak = 0;
      return this.value;
    }

    this.value = Math.max(this.value, this.tapPeak);
    this.tapPeak = 0;
    const releaseTime = Math.max(0.05, Math.min(0.8, this.releaseTime));
    this.value = Math.max(0, this.value - dt / releaseTime);
    return this.value;
  }
}
