import { describe, expect, it } from 'vitest';
import {
  buildReceiptShareText,
  classifyGap,
  conditionFromHits,
  formatTimer,
  GappingScorer,
  RANKED_DURATION_S,
} from './gapping-score';

describe('GappingScorer', () => {
  it('classifies edge clearance into near, close, and razor gaps', () => {
    expect(classifyGap(0.4)).toBe('razor');
    expect(classifyGap(1.0)).toBe('close');
    expect(classifyGap(1.8)).toBe('near');
    expect(classifyGap(2.5)).toBeNull();
    expect(classifyGap(-0.1)).toBeNull();
  });

  it('builds combos, awards oncoming & threaded bonuses, and deduplicates per car', () => {
    const scorer = new GappingScorer();
    scorer.reset('ranked', 'normal');
    const carA = {};
    const carB = {};

    const first = scorer.recordPass(carA, 0.5, 140, false);
    expect(first).not.toBeNull();
    expect(first?.rating).toBe('razor');
    expect(first?.threaded).toBe(false);
    expect(scorer.combo).toBe(3);

    // Passing the same car token again does not double-score
    expect(scorer.recordPass(carA, 0.5, 140, false)).toBeNull();

    // Passing a second car within the thread window triggers THREADED! bonus
    scorer.update(0.25, 140);
    const second = scorer.recordPass(carB, 0.8, 140, true);
    expect(second?.threaded).toBe(true);
    expect(second?.oncoming).toBe(true);
    expect(second?.label).toBe('THREADED!');
    expect(scorer.closeCalls).toBe(2);
    expect(scorer.closestGapM).toBeCloseTo(0.5);
    expect(scorer.bestCombo).toBeGreaterThan(3);
  });

  it('decays combo after 5 seconds and resets immediately on hit', () => {
    const scorer = new GappingScorer();
    scorer.reset('endless', 'rush');
    scorer.recordPass({}, 0.9, 120, false);
    expect(scorer.combo).toBeGreaterThan(1);

    scorer.recordHit();
    expect(scorer.hits).toBe(1);
    expect(scorer.combo).toBe(1);
    expect(scorer.condition).toBe('Scuffed');

    scorer.recordPass({}, 0.9, 120, false);
    expect(scorer.combo).toBeGreaterThan(1);
    scorer.update(5.1, 120);
    expect(scorer.combo).toBe(1);
  });

  it('counts down Ranked 3:00 and finishes cleanly with a formatted receipt', () => {
    const scorer = new GappingScorer();
    scorer.reset('ranked', 'normal');
    expect(formatTimer(RANKED_DURATION_S)).toBe('03:00');
    expect(scorer.update(179, 100)).toBe(false);
    expect(scorer.update(2, 100)).toBe(true);
    expect(scorer.finished).toBe(true);
    expect(conditionFromHits(0)).toBe('Pristine');
    expect(conditionFromHits(4)).toBe('Battered');
    expect(conditionFromHits(7)).toBe('Wrecked');

    const receipt = scorer.receipt(5432, 241);
    const text = buildReceiptShareText(receipt, 'Porsche 911 GT3', 'seed-123');
    expect(text).toContain('Ranked 3:00');
    expect(text).toContain('Porsche 911 GT3');
    expect(text).toContain('5.43 km');
  });
});
