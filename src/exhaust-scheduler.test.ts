import { describe, expect, it } from 'vitest';
import { DEFAULT_SOUND_PROFILE } from './car-presets';
import type { ExhaustFrameState } from './drivetrain';
import { ExhaustPopScheduler } from './exhaust-scheduler';

const state: ExhaustFrameState = {
  overrun: true,
  heat: 1,
  liftEvent: true,
  liftRpm: 7000,
  shiftCut: false,
  shiftEvent: 0,
  limiter: false,
};

describe('ExhaustPopScheduler', () => {
  it('limits due exhaust events to eight simultaneous voices', () => {
    const scheduler = new ExhaustPopScheduler(() => 0);
    const profile = { ...DEFAULT_SOUND_PROFILE, popCount: [1, 1] as const };
    for (let index = 0; index < 12; index += 1) {
      scheduler.scheduleLift(1000, profile, 1, 7000, 8000, 1);
    }
    const events = scheduler.update({
      nowMs: 1000,
      dt: 1 / 60,
      throttle: 0,
      redline: 8000,
      boost: 0,
      transmission: 'manual',
      state,
      profile,
      intensityScale: 1,
    });
    expect(events).toHaveLength(8);
    expect(scheduler.activeCount).toBe(8);
  });

  it('cancels delayed burble events when throttle returns', () => {
    const scheduler = new ExhaustPopScheduler(() => 0);
    const profile = { ...DEFAULT_SOUND_PROFILE, popCount: [6, 6] as const };
    scheduler.update({
      nowMs: 100,
      dt: 1 / 60,
      throttle: 0,
      redline: 8000,
      boost: 0,
      transmission: 'manual',
      state,
      profile,
      intensityScale: 1,
    });
    expect(scheduler.pendingEvents.length).toBeGreaterThan(0);
    scheduler.update({
      nowMs: 110,
      dt: 1 / 60,
      throttle: 0.4,
      redline: 8000,
      boost: 0,
      transmission: 'manual',
      state,
      profile,
      intensityScale: 1,
    });
    expect(scheduler.pendingEvents).toHaveLength(0);
  });

  it('keeps automatic shift bangs available under throttle', () => {
    const scheduler = new ExhaustPopScheduler(() => 0);
    const profile = { ...DEFAULT_SOUND_PROFILE, shiftBang: 0.8 };
    const events = scheduler.update({
      nowMs: 200,
      dt: 1 / 60,
      throttle: 0.8,
      redline: 8000,
      boost: 0,
      transmission: 'auto',
      state: { ...state, liftEvent: false, shiftEvent: 1 },
      profile,
      intensityScale: 1,
    });
    expect(events[0]?.kind).toBe('bang');
  });
});
