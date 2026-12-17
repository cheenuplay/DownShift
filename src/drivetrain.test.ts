import { describe, expect, it } from 'vitest';
import { Drivetrain } from './drivetrain';
import { ClutchPedal } from './clutch-pedal';
import { CAR_PRESETS, getCarPreset } from './car-presets';

const stats = { hp: 200, massKg: 1200, redline: 7000, finalDrive: 3.7, grip: 1 };

describe('Drivetrain', () => {
  it('starts every preset in neutral and resets run state to neutral', () => {
    for (const preset of CAR_PRESETS) {
      const car = new Drivetrain({
        hp: preset.peakPowerHp,
        massKg: preset.massKg,
        redline: preset.redline,
        grip: preset.grip,
        preset,
      });
      expect(car.gear).toBe(0);
      car.gear = 3;
      car.speed = 20;
      car.reset();
      expect(car.gear).toBe(0);
      expect(car.speed).toBe(0);
    }
  });

  it('ramps the clutch pedal and preserves a quick tap', () => {
    const pedal = new ClutchPedal();
    pedal.setHeld(true, 0);
    expect(pedal.update(0.08)).toBe(1);
    pedal.releaseTime = 0.2;
    pedal.setHeld(false, 80);
    expect(pedal.update(0.1)).toBeCloseTo(0.5);
    expect(pedal.update(0.1)).toBe(0);

    const tapped = new ClutchPedal();
    tapped.setHeld(true, 0);
    tapped.setHeld(false, 10);
    expect(tapped.update(1 / 60)).toBeGreaterThan(0);
  });

  it('does not accelerate in neutral', () => {
    const car = new Drivetrain(stats);
    for (let i = 0; i < 120; i += 1) car.update(1 / 60, { throttle: 1, brake: 0, clutch: 0 });
    expect(car.speed).toBe(0);
  });

  it('launches in first gear with throttle', () => {
    const car = new Drivetrain(stats);
    car.shift(1, true);
    for (let i = 0; i < 180; i += 1) car.update(1 / 60, { throttle: 1, brake: 0, clutch: 0 });
    expect(car.speed).toBeGreaterThan(5);
  });

  it('stalls when held in sixth at a standstill without slip', () => {
    const car = new Drivetrain(stats);
    car.gear = 6;
    for (let i = 0; i < 5; i += 1) car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    expect(car.stalled).toBe(true);
    expect(car.events).toContain('STALLED! Press clutch');
  });

  it('activates the rev limiter when held in first past redline', () => {
    const car = new Drivetrain(stats);
    car.shift(1, true);
    for (let i = 0; i < 1800 && car.status !== 'revlimit'; i += 1) {
      car.update(1 / 60, { throttle: 1, brake: 0, clutch: 0 });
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
    for (let i = 0; i < 120; i += 1) car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    expect(car.stalled).toBe(true);
    expect(car.events).toContain('Engine blown by over-rev!');
  });

  it('rejects a clutchless shift without assist and reports a grind', () => {
    const car = new Drivetrain(stats, false);
    expect(car.shift(1, false)).toBe(false);
    expect(car.events).toContain('Grind! Hold the clutch to shift');
  });

  it('exposes manual shift direction for cosmetic exhaust audio', () => {
    const preset = getCarPreset('toyota-gr-supra-30');
    if (!preset) throw new Error('Expected the Supra preset');
    const car = new Drivetrain({
      hp: preset.peakPowerHp,
      massKg: preset.massKg,
      redline: preset.redline,
      grip: preset.grip,
      preset,
    });
    expect(car.shift(1, true)).toBe(true);
    car.update(1 / 60, { throttle: 0.6, brake: 0, clutch: 1 });
    expect(car.exhaust.shiftEvent).toBe(1);
  });

  it('keeps crash speed finite and nonnegative for invalid collision speeds', () => {
    const car = new Drivetrain(stats);
    car.speed = 8;
    car.crash(-2);
    expect(car.speed).toBe(0);

    car.speed = Number.NaN;
    car.crash(Number.NaN);
    expect(Number.isFinite(car.speed)).toBe(true);
    expect(car.speed).toBeGreaterThanOrEqual(0);
  });

  it('holds an automatic gear after a crash until the driver accelerates', () => {
    const preset = getCarPreset('corvette-c8-z06');
    if (!preset) throw new Error('Corvette preset is missing');
    const car = new Drivetrain({
      hp: preset.peakPowerHp,
      massKg: preset.massKg,
      redline: preset.redline,
      grip: preset.grip,
      preset,
    });
    car.gear = 5;
    car.speed = 40 / 3.6;
    car.crash(0);
    for (let i = 0; i < 30; i += 1) {
      car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    }
    expect(car.gear).toBe(5);

    car.update(1 / 60, { throttle: 0.4, brake: 0, clutch: 0 });
    expect(car.gear).toBe(4);
  });

  it('pulls harder after a high-rpm clutch-in launch in second', () => {
    const highRpm = new Drivetrain(stats);
    const lowRpm = new Drivetrain(stats);
    highRpm.gear = 2;
    highRpm.speed = 20 / 3.6;
    highRpm.rpm = 5000;
    lowRpm.rpm = 2000;

    for (let i = 0; i < 3; i += 1) {
      highRpm.update(1 / 60, { throttle: 0.8, brake: 0, clutch: 1 });
      lowRpm.update(1 / 60, { throttle: 0.8, brake: 0, clutch: 0 });
    }
    expect(highRpm.rpm).toBeGreaterThan(5000);
    expect(highRpm.rpm).toBeLessThan(6000);
    for (let i = 0; i < 12; i += 1) {
      const clutch = 1 - (i + 1) / 12;
      highRpm.update(1 / 60, { throttle: 0.8, brake: 0, clutch });
      lowRpm.update(1 / 60, { throttle: 0.8, brake: 0, clutch: 0 });
    }

    expect(highRpm.speed - 20 / 3.6).toBeGreaterThan(lowRpm.speed);
    expect(highRpm.stalled).toBe(false);
    expect(Number.isFinite(highRpm.speed)).toBe(true);
    expect(Number.isFinite(highRpm.rpm)).toBe(true);
  });

  it('stalls or bogs on a dumped clutch in third and never reverses speed', () => {
    const car = new Drivetrain(stats, false);
    car.gear = 3;
    car.rpm = 1500;
    for (let i = 0; i < 30; i += 1) {
      car.update(1 / 60, { throttle: 0.15, brake: 0, clutch: 0 });
      expect(car.speed).toBeGreaterThanOrEqual(0);
    }
    expect(car.stalled || car.speed < 0.5).toBe(true);
  });

  it('applies road grade as an uphill or downhill load', () => {
    const level = new Drivetrain(stats);
    const uphill = new Drivetrain(stats);
    const downhill = new Drivetrain(stats);
    level.speed = 10;
    uphill.speed = 10;
    downhill.speed = 10;
    level.update(0.1, { throttle: 0, brake: 0, clutch: 1 });
    uphill.update(0.1, { throttle: 0, brake: 0, clutch: 1 }, 0.1);
    downhill.update(0.1, { throttle: 0, brake: 0, clutch: 1 }, -0.1);
    expect(downhill.speed).toBeGreaterThan(level.speed);
    expect(level.speed).toBeGreaterThan(uphill.speed);
  });

  it('drops 600 hp turbo RPM to idle with no throttle in neutral', () => {
    const car = new Drivetrain({
      hp: 600,
      massKg: 1782,
      redline: 9500,
      gearing: 1,
      grip: 1,
      engineType: 'turbo',
    });
    car.rpm = 9500;
    car.boost = 1;
    for (let i = 0; i < 300; i += 1) {
      car.update(1 / 60, { throttle: 0, brake: 0, clutch: 1 });
    }
    expect(car.rpm).toBeLessThan(1000);
    expect(car.rpm).toBeGreaterThanOrEqual(850);
    expect(car.boost).toBe(0);
  });

  it('drops 600 hp turbo RPM and boost with no throttle in gear', () => {
    const car = new Drivetrain({
      hp: 600,
      massKg: 1782,
      redline: 9500,
      gearing: 1,
      grip: 1,
      engineType: 'turbo',
    });
    car.gear = 5;
    car.speed = 100 / 3.6;
    car.rpm = 9500;
    car.boost = 1;
    for (let i = 0; i < 300; i += 1) {
      car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    }
    expect(car.rpm).toBeLessThan(9500);
    expect(car.boost).toBe(0);
  });

  it('decays wheelspin slip when torque comes off', () => {
    const car = new Drivetrain({
      hp: 600,
      massKg: 1200,
      redline: 9500,
      gearing: 1,
      grip: 1,
      engineType: 'turbo',
    });
    car.gear = 1;
    car.speed = 10;
    car.rpm = 9000;
    car.wheelSlipRatio = 0.5;
    for (let i = 0; i < 120; i += 1) {
      car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    }
    expect(car.wheelSlipRatio).toBeLessThan(0.01);
    expect(car.rpm).toBeLessThan(9000);
  });

  it('keeps speed and engine speed finite during 60 seconds of random inputs', () => {
    const car = new Drivetrain(stats);
    let randomState = 0x1234abcd;
    const random = (): number => {
      randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
      return randomState / 0x100000000;
    };
    for (let i = 0; i < 60 * 60; i += 1) {
      if (i % 90 === 0) {
        const direction = random() > 0.5 ? 1 : -1;
        car.shift(direction, true);
      }
      car.update(1 / 60, {
        throttle: random(),
        brake: random() * 0.5,
        clutch: random(),
      }, (random() - 0.5) * 0.2);
      expect(Number.isFinite(car.speed) && Number.isFinite(car.rpm)).toBe(true);
    }
  });

  it('keeps an automatic preset near idle at zero throttle and shifts within its gear count', () => {
    const preset = getCarPreset('bmw-m4-competition');
    if (!preset) throw new Error('BMW preset is missing');
    const car = new Drivetrain({
      hp: preset.peakPowerHp,
      massKg: preset.massKg,
      redline: preset.redline,
      grip: preset.grip,
      preset,
    });
    expect(car.gear).toBe(0);
    expect(car.shift(1, false)).toBe(true);
    for (let i = 0; i < 180; i += 1) {
      car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    }
    expect(car.rpm).toBeLessThan(1500);
    expect(car.boost).toBe(0);

    for (let i = 0; i < 1800; i += 1) {
      car.update(1 / 60, { throttle: 1, brake: 0, clutch: 0 });
    }
    expect(car.gear).toBeGreaterThan(1);
    expect(car.gear).toBeLessThanOrEqual(preset.gearRatios.length);
    expect(car.speed).toBeLessThanOrEqual((preset.speedLimiterKmh ?? Infinity) / 3.6 + 1);
  });

  it('uses the preset tire radius, final drive, and full variable gear range', () => {
    const preset = getCarPreset('corvette-c8-z06');
    if (!preset) throw new Error('Corvette preset is missing');
    const car = new Drivetrain({
      hp: preset.peakPowerHp,
      massKg: preset.massKg,
      redline: preset.redline,
      grip: preset.grip,
      preset,
    });
    const expected = preset.gearRatios[7] * preset.finalDrive;
    expect(car.gearCount).toBe(8);
    expect(car.overallRatio(8)).toBeCloseTo(expected);
    expect(car.overallRatio(9)).toBe(0);
    expect(car.wheelRadiusM).toBeGreaterThan(0.3);
    expect(car.wheelRadiusM).toBeLessThan(0.4);
  });
});
