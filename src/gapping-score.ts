// Pure logic for Gappin-style close-call scoring, gap threading, combos, and run receipts.
// Zero rendering or DOM dependencies so it stays cleanly unit-testable.

export type GameMode = 'ranked' | 'endless';
export type TrafficTier = 'light' | 'normal' | 'rush';
export type GapRating = 'near' | 'close' | 'razor';
export type DamageCondition = 'Pristine' | 'Scuffed' | 'Battered' | 'Wrecked';

export const RANKED_DURATION_S = 180; // 3:00
export const COMBO_DECAY_S = 5.0;
export const MAX_COMBO = 12;
export const THREAD_WINDOW_S = 0.5;

export const TRAFFIC_TIERS: Record<
  TrafficTier,
  { label: string; sameDir: number; oncoming: number; scoreMultiplier: number; tag: string }
> = {
  light: { label: 'Light', sameDir: 3, oncoming: 3, scoreMultiplier: 0.8, tag: '×0.8' },
  normal: { label: 'Normal', sameDir: 6, oncoming: 6, scoreMultiplier: 1.0, tag: '×1.0' },
  rush: { label: 'Rush hour', sameDir: 10, oncoming: 10, scoreMultiplier: 1.25, tag: '×1.25' },
};

export interface GapEvent {
  rating: GapRating;
  label: string;
  points: number;
  combo: number;
  clearanceM: number;
  oncoming: boolean;
  threaded: boolean;
}

export interface RunReceipt {
  mode: GameMode;
  trafficTier: TrafficTier;
  score: number;
  distanceM: number;
  closeCalls: number;
  closestGapM: number | null;
  bestCombo: number;
  topSpeedKmh: number;
  hits: number;
  condition: DamageCondition;
  elapsedS: number;
}

export function conditionFromHits(hits: number): DamageCondition {
  if (hits <= 0) return 'Pristine';
  if (hits <= 2) return 'Scuffed';
  if (hits <= 5) return 'Battered';
  return 'Wrecked';
}

export function formatTimer(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function classifyGap(edgeClearanceM: number): GapRating | null {
  if (!Number.isFinite(edgeClearanceM) || edgeClearanceM < 0) return null;
  if (edgeClearanceM <= 0.65) return 'razor';
  if (edgeClearanceM <= 1.25) return 'close';
  if (edgeClearanceM <= 2.0) return 'near';
  return null;
}

export class GappingScorer {
  mode: GameMode = 'ranked';
  trafficTier: TrafficTier = 'normal';

  score = 0;
  combo = 1;
  bestCombo = 1;
  comboTimeLeft = 0;
  closeCalls = 0;
  closestGapM: number | null = null;
  hits = 0;
  elapsedS = 0;
  timeRemainingS = RANKED_DURATION_S;
  finished = false;

  private lastGapTimeS = -99;
  private recentGapCount = 0;
  private scoredCarIds = new WeakSet<object>();

  reset(mode = this.mode, trafficTier = this.trafficTier): void {
    this.mode = mode;
    this.trafficTier = trafficTier;
    this.score = 0;
    this.combo = 1;
    this.bestCombo = 1;
    this.comboTimeLeft = 0;
    this.closeCalls = 0;
    this.closestGapM = null;
    this.hits = 0;
    this.elapsedS = 0;
    this.timeRemainingS = RANKED_DURATION_S;
    this.finished = false;
    this.lastGapTimeS = -99;
    this.recentGapCount = 0;
    this.scoredCarIds = new WeakSet<object>();
  }

  get comboFraction(): number {
    return this.combo > 1 ? Math.max(0, Math.min(1, this.comboTimeLeft / COMBO_DECAY_S)) : 0;
  }

  get condition(): DamageCondition {
    return conditionFromHits(this.hits);
  }

  /** Advance timers; returns true on the frame a Ranked 3:00 run finishes. */
  update(dt: number, speedKmh: number): boolean {
    if (this.finished || !Number.isFinite(dt) || dt <= 0) return false;
    this.elapsedS += dt;

    if (this.comboTimeLeft > 0) {
      this.comboTimeLeft = Math.max(0, this.comboTimeLeft - dt);
      if (this.comboTimeLeft === 0) this.combo = 1;
    }

    // Gentle distance/speed pacing score so clean highway cruising always ticks upward
    if (speedKmh > 40) {
      const mult = TRAFFIC_TIERS[this.trafficTier].scoreMultiplier;
      this.score += (speedKmh / 120) * dt * 6 * mult;
    }

    if (this.mode === 'ranked') {
      this.timeRemainingS = Math.max(0, this.timeRemainingS - dt);
      if (this.timeRemainingS === 0) {
        this.finished = true;
        return true;
      }
    }
    return false;
  }

  /**
   * Call when passing a traffic car cleanly. Returns a GapEvent if the pass
   * qualifies as a close call (near miss, close gap, razor gap, or threaded).
   */
  recordPass(
    carToken: object,
    edgeClearanceM: number,
    speedKmh: number,
    oncoming: boolean,
  ): GapEvent | null {
    if (this.finished || this.scoredCarIds.has(carToken)) return null;
    if (Math.abs(speedKmh) < 35) return null;

    const rating = classifyGap(edgeClearanceM);
    if (!rating) return null;

    this.scoredCarIds.add(carToken);
    this.closeCalls += 1;
    if (this.closestGapM === null || edgeClearanceM < this.closestGapM) {
      this.closestGapM = edgeClearanceM;
    }

    // Detect threading two cars back-to-back within THREAD_WINDOW_S
    let threaded = false;
    if (this.elapsedS - this.lastGapTimeS <= THREAD_WINDOW_S) {
      this.recentGapCount += 1;
      if (this.recentGapCount >= 2) threaded = true;
    } else {
      this.recentGapCount = 1;
    }
    this.lastGapTimeS = this.elapsedS;

    // Advance combo multiplier
    const bump = rating === 'razor' ? 2 : 1;
    this.combo = Math.min(MAX_COMBO, this.combo + bump + (threaded ? 1 : 0));
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.comboTimeLeft = COMBO_DECAY_S;

    const base = rating === 'razor' ? 250 : rating === 'close' ? 120 : 60;
    const speedFactor = Math.max(0.5, Math.min(2.8, Math.abs(speedKmh) / 100));
    const oncomingFactor = oncoming ? 1.6 : 1.0;
    const tierFactor = TRAFFIC_TIERS[this.trafficTier].scoreMultiplier;
    const threadBonus = threaded ? 200 : 0;
    const points = Math.round((base * speedFactor * oncomingFactor + threadBonus) * this.combo * tierFactor);
    this.score += points;

    const label = threaded
      ? 'THREADED!'
      : oncoming && rating !== 'near'
        ? `ONCOMING ${rating.toUpperCase()}!`
        : rating === 'razor'
          ? 'RAZOR GAP!'
          : rating === 'close'
            ? 'CLOSE GAP'
            : 'NEAR MISS';

    return {
      rating,
      label,
      points,
      combo: this.combo,
      clearanceM: edgeClearanceM,
      oncoming,
      threaded,
    };
  }

  recordHit(): void {
    if (this.finished) return;
    this.hits += 1;
    this.combo = 1;
    this.comboTimeLeft = 0;
    this.recentGapCount = 0;
  }

  receipt(distanceM: number, topSpeedKmh: number): RunReceipt {
    return {
      mode: this.mode,
      trafficTier: this.trafficTier,
      score: Math.round(this.score),
      distanceM,
      closeCalls: this.closeCalls,
      closestGapM: this.closestGapM,
      bestCombo: this.bestCombo,
      topSpeedKmh,
      hits: this.hits,
      condition: this.condition,
      elapsedS: this.elapsedS,
    };
  }
}

export function buildReceiptShareText(
  receipt: RunReceipt,
  vehicleName: string,
  seed: string,
): string {
  const modeLabel = receipt.mode === 'ranked' ? 'Ranked 3:00' : 'Endless';
  const tierLabel = TRAFFIC_TIERS[receipt.trafficTier].label;
  const gapStr = receipt.closestGapM === null ? '—' : `${receipt.closestGapM.toFixed(2)} m`;
  return [
    `GEAR Up: DownShift — ${modeLabel} (${tierLabel})`,
    `Car: ${vehicleName} | Seed: ${seed}`,
    `Score: ${receipt.score.toLocaleString()} | Best Combo: ×${receipt.bestCombo}`,
    `Close Calls: ${receipt.closeCalls} | Closest Gap: ${gapStr}`,
    `Distance: ${(receipt.distanceM / 1000).toFixed(2)} km | Top Speed: ${Math.round(receipt.topSpeedKmh)} km/h`,
    `Hits: ${receipt.hits} (${receipt.condition})`,
  ].join('\n');
}
