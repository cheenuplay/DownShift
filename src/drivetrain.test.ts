import { describe, expect, it } from 'vitest';
import { Drivetrain } from './drivetrain';
import { ClutchPedal } from './clutch-pedal';
import { CAR_PRESETS, getCarPreset } from './car-presets';
import { calculatePresetSummary } from './vehicle-dynamics';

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
    expect(car.engineOn).toBe(false);
    expect(car.events).toContain('STALLED! Press clutch');
  });

  it('restarts a stalled engine only in neutral or with the clutch held', () => {
    const car = new Drivetrain(stats);
    car.gear = 6;
    for (let i = 0; i < 5; i += 1) car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    expect(car.engineOn).toBe(false);

    car.toggleEngine();
    expect(car.engineOn).toBe(false);
    expect(car.events).toContain('Hold clutch or select neutral to start');

    car.toggleEngine(1);
    expect(car.engineOn).toBe(true);
    expect(car.stalled).toBe(false);
    expect(car.rpm).toBe(car.idleRpm);
  });

  it('supports manually turning the engine off and starting it again in neutral', () => {
    const car = new Drivetrain(stats);
    car.toggleEngine();
    expect(car.engineOn).toBe(false);
    car.update(1 / 60, { throttle: 1, brake: 0, clutch: 0 });
    expect(car.rpm).toBe(0);
    expect(car.speed).toBe(0);

    car.toggleEngine();
    expect(car.engineOn).toBe(true);
    expect(car.rpm).toBe(car.idleRpm);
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
    const speedBeforeBlowup = car.speed;
    for (let i = 0; i < 60 && !car.stalled; i += 1) {
      car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    }
    expect(car.stalled).toBe(true);
    expect(car.speed).toBeLessThan(speedBeforeBlowup * 0.75);
    for (let i = 0; i < 120; i += 1) car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    expect(car.stalled).toBe(true);
    expect(car.engineOn).toBe(false);
    expect(car.events).toContain('Engine blown by over-rev!');
    car.toggleEngine(1);
    expect(car.engineOn).toBe(true);
    expect(car.rpm).toBe(car.idleRpm);
  });

  it('uses the handbrake to slow the car', () => {
    const car = new Drivetrain(stats);
    car.speed = 20;
    car.update(0.1, { throttle: 0, brake: 0, clutch: 1, handbrake: 1 });
    expect(car.speed).toBeLessThan(19.6);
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

  it('holds an automatic gear after a crash until the driver releases and reapplies throttle', () => {
    const preset = getCarPreset('corvette-c8-z06');
    if (!preset) throw new Error('Corvette preset is missing');
    const automaticPreset = {
      ...preset,
      transmission: { kind: 'auto' as const, shiftTimeMs: 200 },
    };
    const car = new Drivetrain({
      hp: automaticPreset.peakPowerHp,
      massKg: automaticPreset.massKg,
      redline: automaticPreset.redline,
      grip: automaticPreset.grip,
      preset: automaticPreset,
    });
    car.gear = 5;
    car.speed = 40 / 3.6;
    car.crash(0);
    for (let i = 0; i < 30; i += 1) {
      car.update(1 / 60, { throttle: 1, brake: 0, clutch: 0 });
    }
    expect(car.gear).toBe(5);

    car.update(1 / 60, { throttle: 0, brake: 0, clutch: 0 });
    expect(car.gear).toBe(5);
    car.update(1 / 60, { throttle: 0.4, brake: 0, clutch: 0 });
    expect(car.gear).toBe(4);
  });

  it('keeps runtime launches close to each preset 0-60 summary', () => {
    for (const preset of CAR_PRESETS) {
      const car = new Drivetrain({
        hp: preset.peakPowerHp,
        massKg: preset.massKg,
        redline: preset.redline,
        grip: preset.grip,
        preset,
      });
      expect(car.shift(1, true)).toBe(true);
      const step = 1 / 120;
      const shiftRpm = Math.min(
        preset.redline * 0.97,
        Math.max(preset.peakPowerRpm, preset.redline * 0.82),
      );
      let elapsed = 0;
      while (car.kmh < 96.56064 && elapsed < 30) {
        if (
          car.transmissionKind === 'manual' &&
          car.gear < car.maxGear &&
          car.rpm >= shiftRpm &&
          car.shiftTimer <= 0
        ) car.shift(1, true);
        car.update(step, { throttle: 1, brake: 0, clutch: 0 });
        elapsed += step;
      }

      const summary = calculatePresetSummary(preset).zeroTo60MphSeconds;
      if (summary === null) throw new Error(`${preset.id} did not reach 60 mph in its summary`);
      expect(
        elapsed,
        `${preset.id}: ${car.kmh.toFixed(1)} km/h, ${car.rpm.toFixed(0)} rpm, gear ${car.gear}, ${car.status}`,
      ).toBeLessThanOrEqual(summary * 1.2);
    }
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

  it('keeps the Corvette and BMW in manual mode and shifts only on driver input', () => {
    for (const id of ['corvette-c8-z06', 'bmw-m4-competition']) {
      const preset = getCarPreset(id);
      if (!preset) throw new Error(`${id} preset is missing`);
      const car = new Drivetrain({
        hp: preset.peakPowerHp,
        massKg: preset.massKg,
        redline: preset.redline,
        grip: preset.grip,
        preset,
      });
      expect(car.transmissionKind).toBe('manual');
      expect(car.gear).toBe(0);
      expect(car.shift(1, true)).toBe(true);
      car.speed = 3;
      car.rpm = 2500;
      for (let i = 0; i < 120; i += 1) {
        car.update(1 / 60, { throttle: 1, brake: 0, clutch: 0 });
      }
      expect(car.gear).toBe(1);
      expect(car.shift(1, true)).toBe(true);
      expect(car.gear).toBe(2);
    }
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

  it('supports shifting into Reverse when stopped, drives backward, and blocks high-speed R shifts', () => {
    const car = new Drivetrain(stats);
    car.speed = 10;
    expect(car.shift(-1, true)).toBe(false);
    expect(car.events).toContain('Slow down to shift into Reverse');

    car.speed = 0;
    expect(car.shift(-1, true)).toBe(true);
    expect(car.gear).toBe(-1);
    for (let i = 0; i < 120; i += 1) {
      car.update(1 / 60, { throttle: 1, brake: 0, clutch: 0 });
    }
    expect(car.speed).toBeLessThan(-3);
    expect(car.speed).toBeGreaterThanOrEqual(-12.6);

    // Braking slows reversing back toward 0, then shifting up returns to Neutral
    for (let i = 0; i < 180; i += 1) {
      car.update(1 / 60, { throttle: 0, brake: 1, clutch: 1 });
    }
    expect(Math.abs(car.speed)).toBeLessThan(0.5);
    expect(car.shift(1, true)).toBe(true);
    expect(car.gear).toBe(0);
  });

  it('models the Tesla Model S Plaid with R/N/F gears, blazing EV launch, and zero stalling', () => {
    const preset = getCarPreset('tesla-model-s-plaid');
    if (!preset) throw new Error('Expected the Tesla Model S Plaid preset');
    const car = new Drivetrain({
      hp: preset.peakPowerHp,
      massKg: preset.massKg,
      redline: preset.redline,
      grip: preset.grip,
      preset,
    });
    expect(car.maxGear).toBe(1);
    expect(car.transmissionKind).toBe('auto');
    expect(car.gear).toBe(0);
    expect(car.shift(1, false)).toBe(true);
    expect(car.gear).toBe(1);
    expect(car.shift(1, false)).toBe(false); // no 2nd gear beyond F

    // Accelerates to 100 km/h rapidly from standstill without stalling
    let elapsed = 0;
    const dt = 1 / 120;
    while (car.kmh < 100 && elapsed < 5) {
      car.update(dt, { throttle: 1, brake: 0, clutch: 0 });
      elapsed += dt;
    }
    expect(car.stalled).toBe(false);
    expect(car.engineOn).toBe(true);
    expect(elapsed).toBeLessThan(3.0);

    // Braking to stop and shifting down passes through N to R
    car.speed = 0;
    expect(car.shift(-1, false)).toBe(true);
    expect(car.gear).toBe(0);
    expect(car.shift(-1, false)).toBe(true);
    expect(car.gear).toBe(-1);
    for (let i = 0; i < 60; i += 1) car.update(1 / 60, { throttle: 1, brake: 0, clutch: 0 });
    expect(car.speed).toBeLessThan(-5);
    expect(car.stalled).toBe(false);
  });
});
