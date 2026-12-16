import { describe, expect, it } from 'vitest';
import { Drivetrain } from './drivetrain';

const stats = { hp: 200, massKg: 1200, redline: 7000, finalDrive: 3.7, grip: 1 };

describe('Drivetrain', () => {
  it('does not accelerate in neutral', () => {
    const car = new Drivetrain(stats);
    for (let i = 0; i < 120; i += 1) car.update(1 / 60, { throttle: 1, brake: 0, clutch: false });
    expect(car.speed).toBe(0);
  });

  it('launches in first gear with throttle', () => {
    const car = new Drivetrain(stats);
    car.shift(1, true);
    for (let i = 0; i < 180; i += 1) car.update(1 / 60, { throttle: 1, brake: 0, clutch: false });
    expect(car.speed).toBeGreaterThan(5);
  });

  it('stalls when held in sixth at a standstill without slip', () => {
    const car = new Drivetrain(stats);
    car.gear = 6;
    car.update(1 / 60, { throttle: 0, brake: 0, clutch: false });
    expect(car.stalled).toBe(true);
    expect(car.events).toContain('STALLED! Press clutch');
  });

  it('activates the rev limiter when held in first past redline', () => {
    const car = new Drivetrain(stats);
    car.shift(1, true);
    for (let i = 0; i < 1800 && car.status !== 'revlimit'; i += 1) {
      car.update(1 / 60, { throttle: 1, brake: 0, clutch: false });
    }
    expect(car.status).toBe('revlimit');
    expect(car.events).toContain('REV LIMIT!');
  });

  it('blows the engine after a severe downshift over-rev', () => {
    const car = new Drivetrain(stats);
    car.gear = 6;
    car.speed = 150 / 3.6;
    for (let gear = 6; gear > 1; gear -= 1) expect(car.shift(-1, true)).toBe(true);
    expect(car.gear).toBe(1);
    for (let i = 0; i < 24; i += 1) car.update(1 / 60, { throttle: 0, brake: 0, clutch: false });
    expect(car.stalled).toBe(true);
    expect(car.events).toContain('Engine blown by over-rev!');
  });

  it('rejects a clutchless shift without assist and reports a grind', () => {
    const car = new Drivetrain(stats, false);
    expect(car.shift(1, false)).toBe(false);
    expect(car.events).toContain('Grind! Hold the clutch to shift');
  });
});
