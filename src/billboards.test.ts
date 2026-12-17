import { describe, expect, it } from 'vitest';
import { createBillboardPlacements } from './billboards';

describe('billboard placements', () => {
  it('is deterministic by seed and differs between seeds', () => {
    const first = createBillboardPlacements('billboard-one');
    const second = createBillboardPlacements('billboard-one');
    const other = createBillboardPlacements('billboard-two');
    expect(first).toEqual(second);
    expect(first).not.toEqual(other);
  });

  it('places every billboard outside the shoulder', () => {
    const placements = createBillboardPlacements('shoulder-test');
    expect(placements.every((placement) => Math.abs(placement.lateral) > 7.2 + 5)).toBe(true);
  });
});
