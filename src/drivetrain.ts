import {
  DEFAULT_SOUND_PROFILE,
  driveWheelRadiusM,
  type CarSpec,
} from './car-presets';
import {
  airDragForce,
  effectiveMass,
  clamp,
  driveForce,
  engineInertia,
  gearingRatios,
  GRAVITY,
  powerTorque,
  rollingResistanceForce,
  rearAxleTractionLimit,
  torqueAtRpm,
  updateTurbo,
  type EngineType,
  WHEEL_RADIUS,
} from './vehicle-dynamics';

// GEAR Up: DownShift - drivetrain simulation (no rendering dependencies).
// Units: metres, m/s, kg, rpm. Presets can use 1-10 gears and automatic transmissions.
export const IDLE_RPM = 900;
export const GEAR_RATIOS = [0, 3.6, 2.1, 1.45, 1.1, 0.88, 0.72]; // legacy display/export
export interface CarStats {
  hp: number;          // peak power, ~80-600
  massKg: number;      // ~800-2200
  redline: number;     // rpm, ~5500-9500
  finalDrive?: number; // deprecated compatibility field
  gearing?: number;    // 0.75 short to 1.25 long
  grip: number;        // tire grip multiplier, ~0.7-1.3
  engineType?: EngineType;
  abs?: boolean;
  preset?: CarSpec;
}

export interface DriveInput {
  throttle: number;    // 0..1
  brake: number;       // 0..1
  clutch: number;      // 0 = pedal up, 1 = fully pressed
  handbrake?: number;  // 0..1
}

export type DriveStatus = 'ok' | 'wheelspin' | 'lockup' | 'revlimit' | 'stalled';

export interface ExhaustFrameState {
  readonly overrun: boolean;
  readonly heat: number;
  readonly liftEvent: boolean;
  readonly liftRpm: number;
  readonly shiftCut: boolean;
  readonly shiftEvent: -1 | 0 | 1;
  readonly limiter: boolean;
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

export class Drivetrain {
  speed = 0;                 // m/s
  rpm = IDLE_RPM;
  gear = 0;                  // 0 = neutral, 1..6
  engineOn = true;
  stalled = false;
  shiftTimer = 0;            // seconds of auto-clutch left (assist mode)
  status: DriveStatus = 'ok';
  events: string[] = [];     // one-shot messages; UI reads then clears
  private peakTorque = 0;    // Nm
  private lastReportedStatus: DriveStatus = 'ok';
  slipRpm = 0;
  boost = 0;
  blowOff = false;
  blowOffEvent = false;
  abs = true;
  lateralAcceleration = 0;
  wheelSlipRatio = 0;
  shiftCutTimer = 0;
  private previousThrottle = 0;
  private previousRpm = IDLE_RPM;
  private exhaustHeat = 0;
  private pendingShiftDirection: -1 | 0 | 1 = 0;
  private holdAutoDownshiftAfterCrash = false;
  private autoDownshiftArmedAfterCrash = false;
  private exhaustState: ExhaustFrameState = {
    overrun: false,
    heat: 0,
    liftEvent: false,
    liftRpm: 0,
    shiftCut: false,
    shiftEvent: 0,
    limiter: false,
  };

  constructor(public stats: CarStats, public clutchAssist = true) {
    this.setStats(stats);
  }

  setStats(s: CarStats): void {
    const previousPresetId = this.stats.preset?.id ?? null;
    const nextPresetId = s.preset?.id ?? null;
    this.stats = s;
    this.peakTorque = s.preset?.peakTorqueNm ?? powerTorque(s.hp, s.redline);
    this.abs = s.abs !== false;
    if (previousPresetId !== nextPresetId) this.gear = 0;
    this.gear = Math.min(this.gear, this.maxGear);
    this.rpm = Math.min(this.rpm, s.redline * 1.08);
  }

  reset(): void {
    this.speed = 0;
    this.rpm = this.idleRpm;
    this.gear = 0;
    this.engineOn = true;
    this.stalled = false;
    this.shiftTimer = 0;
    this.status = 'ok';
    this.events.length = 0;
    this.lastReportedStatus = 'ok';
    this.slipRpm = 0;
    this.boost = 0;
    this.blowOff = false;
    this.blowOffEvent = false;
    this.lateralAcceleration = 0;
    this.wheelSlipRatio = 0;
    this.shiftCutTimer = 0;
    this.holdAutoDownshiftAfterCrash = false;
    this.autoDownshiftArmedAfterCrash = false;
    this.resetExhaustState();
  }

  get kmh(): number { return this.speed * 3.6; }
  get shiftLight(): boolean { return this.rpm > this.stats.redline * 0.9; }
  get gearCount(): number { return this.stats.preset?.gearRatios.length ?? 6; }
  get maxGear(): number { return this.gearCount; }
  get idleRpm(): number { return this.stats.preset?.idleRpm ?? IDLE_RPM; }
  get transmissionKind(): 'manual' | 'dct' | 'auto' {
    return this.stats.preset?.transmission.kind ?? 'manual';
  }
  get exhaust(): ExhaustFrameState { return this.exhaustState; }
  get wheelRadiusM(): number {
    if (!this.stats.preset) return WHEEL_RADIUS;
    return driveWheelRadiusM(this.stats.preset.tire);
  }

  overallRatio(gear: number): number {
    if (gear === -1) {
      if (this.stats.preset) return 3.4 * this.stats.preset.finalDrive;
      return (gearingRatios(this.stats.redline, this.stats.gearing ?? 1)[1] ?? 12) * 0.95;
    }
    if (gear < 1 || gear > this.gearCount) return 0;
    if (this.stats.preset) {
      return this.stats.preset.gearRatios[gear - 1] * this.stats.preset.finalDrive;
    }
    return gearingRatios(this.stats.redline, this.stats.gearing ?? 1)[gear] ?? 0;
  }

  resetExhaustState(): void {
    this.previousThrottle = 0;
    this.previousRpm = this.idleRpm;
    this.exhaustHeat = 0;
    this.pendingShiftDirection = 0;
    this.exhaustState = {
      overrun: false,
      heat: 0,
      liftEvent: false,
      liftRpm: 0,
      shiftCut: false,
      shiftEvent: 0,
      limiter: false,
    };
  }

  /** dir +1 = up, -1 = down. Supports Reverse (-1), Neutral (0), and 1..maxGear. Returns true if the shift happened. */
  shift(dir: 1 | -1, clutchHeld: boolean): boolean {
    const next = this.gear + dir;
    if (next < -1 || next > this.maxGear) return false;
    if (next === -1 && this.speed > 2.5) {
      this.events.push('Slow down to shift into Reverse');
      return false;
    }
    if (this.gear === -1 && next === 0 && this.speed < -2.5) {
      this.events.push('Brake before shifting out of Reverse');
      return false;
    }
    if (this.transmissionKind === 'manual' && !this.clutchAssist && !clutchHeld) {
      this.events.push('Grind! Hold the clutch to shift');
      return false;
    }
    this.gear = next;
    this.pendingShiftDirection = dir;
    this.holdAutoDownshiftAfterCrash = false;
    this.autoDownshiftArmedAfterCrash = false;
    if (this.transmissionKind === 'manual') {
      if (this.clutchAssist) this.shiftTimer = 0.2;
    } else {
      this.shiftCutTimer = (this.stats.preset?.transmission.shiftTimeMs ?? 0) / 1000;
    }
    return true;
  }

  /** Call when hitting another car. */
  crash(otherSpeed: number): void {
    const currentSpeed = Number.isFinite(this.speed) ? Math.max(0, this.speed) : 0;
    const safeOtherSpeed = Number.isFinite(otherSpeed) ? Math.max(0, otherSpeed) : 0;
    this.speed = Math.max(0, Math.min(currentSpeed, safeOtherSpeed) * 0.6);
    this.notifyCrash();
  }

  notifyCrash(): void {
    if (this.transmissionKind !== 'manual') {
      this.holdAutoDownshiftAfterCrash = true;
      this.autoDownshiftArmedAfterCrash = false;
    }
  }

  toggleEngine(clutch = 0): void {
    if (this.engineOn) {
      this.engineOn = false;
      this.stalled = false;
      this.rpm = 0;
      this.boost = 0;
      this.blowOff = false;
      this.events.push('Engine off');
      return;
    }

    if (this.gear !== 0 && clamp01(clutch) <= 0.97) {
      this.events.push('Hold clutch or select neutral to start');
      return;
    }

    this.engineOn = true;
    this.stalled = false;
    this.status = 'ok';
    this.rpm = this.idleRpm;
    this.boost = 0;
    this.events.push('Engine started');
  }

  update(dt: number, input: DriveInput, grade = 0, surfaceGrip = 1, rollingMultiplier = 1): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.1);
    const s = this.stats;
    const thr = clamp01(input.throttle);
    const brk = clamp01(input.brake);
    const hbrk = clamp01(input.handbrake ?? 0);
    const pedal = clamp01(input.clutch);
    if (this.holdAutoDownshiftAfterCrash) {
      if (thr < 0.05) this.autoDownshiftArmedAfterCrash = true;
      else if (this.autoDownshiftArmedAfterCrash) {
        this.holdAutoDownshiftAfterCrash = false;
        this.autoDownshiftArmedAfterCrash = false;
      }
    }
    const wasStalled = this.stalled;
    const previousThrottle = this.previousThrottle;
    const previousRpm = this.previousRpm;
    let shiftEvent = this.pendingShiftDirection;
    this.pendingShiftDirection = 0;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    this.status = 'ok';
    this.blowOffEvent = false;
    const previousWheelSlipRatio = this.wheelSlipRatio;
    this.wheelSlipRatio = Math.max(0, this.wheelSlipRatio * Math.exp(-dt / 0.16));

    const manual = this.transmissionKind === 'manual';
    const reversing = this.gear === -1;
    const clutchPedal = manual && this.clutchAssist && this.shiftTimer > 0 ? 1 : (manual ? pedal : 0);
    const engagement = 1 - clutchPedal;
    const absSpeed = Math.abs(this.speed);
    let ratio = this.overallRatio(this.gear);
    let wheelRpm = ratio > 0
      ? (absSpeed / this.wheelRadiusM) * ratio * 9.549
      : 0;
    if (!manual && this.gear > 0 && this.shiftCutTimer <= 0) {
      const shiftUpRpm = s.redline * (this.transmissionKind === 'dct' ? 0.96 : 0.92);
      if (Math.max(wheelRpm, this.rpm) >= shiftUpRpm && this.gear < this.maxGear) {
        this.gear += 1;
        this.shiftCutTimer = (s.preset?.transmission.shiftTimeMs ?? 0) / 1000;
        shiftEvent = 1;
      } else if (
        !this.holdAutoDownshiftAfterCrash &&
        this.gear > 1 &&
        wheelRpm < this.idleRpm * 1.65
      ) {
        this.gear -= 1;
        this.shiftCutTimer = (s.preset?.transmission.shiftTimeMs ?? 0) / 1000;
        shiftEvent = -1;
      }
      ratio = this.overallRatio(this.gear);
      wheelRpm = ratio > 0 ? (absSpeed / this.wheelRadiusM) * ratio * 9.549 : 0;
    }
    this.slipRpm = this.gear !== 0 ? this.rpm - wheelRpm : 0;

    if (this.stalled) {
      this.status = 'stalled';
      this.rpm = 0;
    }

    const engineType = s.preset?.aspiration ?? s.engineType;
    const turbo = engineType === 'turbo'
      ? updateTurbo(
        this.boost,
        this.engineOn ? thr : 0,
        this.rpm,
        s.redline,
        dt,
        s.preset?.turbo?.spoolTimeS,
      )
      : { boost: 0, blowOff: false };
    this.boost = turbo.boost;
    if (turbo.blowOff && !this.blowOff) {
      this.events.push('Blow-off!');
      this.blowOffEvent = true;
    }
    this.blowOff = turbo.blowOff;

    let engineTorque = 0;
    if (this.engineOn && !this.stalled) {
      const x = this.rpm / s.redline;
      const curve = engineType === 'turbo'
        ? Math.max(0.55, 0.82 + 0.18 * clamp01(x))
        : Math.max(0.25, 1 - 2.2 * (x - 0.62) ** 2);
      if (this.rpm >= s.redline) {
        engineTorque = -this.peakTorque * 0.65;
        this.status = 'revlimit';
      } else if (thr > 0) {
        engineTorque = s.preset
          ? torqueAtRpm(s.preset, this.rpm, this.boost) * thr
          : this.peakTorque * curve * thr * (engineType === 'turbo' ? 1 + 0.45 * this.boost : 1);
      } else {
        engineTorque = -this.peakTorque * (s.preset ? 0.08 : 0.12) * x;
      }
      if (thr < 0.05 && this.rpm < this.idleRpm) {
        engineTorque += Math.min(this.peakTorque * 0.25, (this.idleRpm - this.rpm) * 0.15);
      }
      if (
        this.gear !== 0 &&
        thr > 0 &&
        this.rpm < this.idleRpm * (this.clutchAssist && absSpeed < 8 ? 1.8 : 1) &&
        (!manual || this.clutchAssist)
      ) {
        const idleTorque = s.preset
          ? torqueAtRpm(s.preset, this.idleRpm, this.boost)
          : this.peakTorque * 0.72;
        engineTorque = Math.max(engineTorque, idleTorque * thr * (this.clutchAssist ? 1.15 : 1));
      }
    }

    const isTeslaEv = s.preset?.id === 'tesla-model-s-plaid';
    let clutchTorque = 0;
    let locked = false;
    if (this.engineOn && !this.stalled) {
      if (isTeslaEv && this.gear !== 0) {
        // Direct-drive tri-motor EV: zero clutch slip, instant smooth torque, never stalls!
        this.rpm = Math.max(this.idleRpm, wheelRpm);
        clutchTorque = engineTorque;
        locked = true;
      } else {
        let effectiveEngagement = engagement;
        if (manual && this.clutchAssist && this.gear !== 0 && this.gear <= 2 && wheelRpm < this.idleRpm) {
          // Smoother, stronger bite-point coupling so every car launches briskly instead of bogging down!
          effectiveEngagement *= 0.86;
        }
        if (!manual && this.gear !== 0 && absSpeed < 4) {
          effectiveEngagement *= Math.max(thr > 0 ? 0.82 : 0.04, clamp(absSpeed / 4, 0, 1));
        }
        const capacity = this.peakTorque * 2.2 * effectiveEngagement * effectiveEngagement;
        const slip = this.rpm - wheelRpm;
        if (this.gear !== 0 && effectiveEngagement > 0.02) {
          if (wheelRpm > s.redline * 1.25) {
            this.stalled = true;
            this.rpm = 0;
            clutchTorque = 0;
            this.events.push('Engine blown by over-rev!');
          } else if (
            effectiveEngagement > 0.97 &&
            absSpeed < 2 &&
            manual &&
            Math.abs(thr) < 0.2
          ) {
            this.stalled = true;
            this.rpm = 0;
            clutchTorque = 0;
            this.events.push('STALLED! Press clutch');
          } else if (effectiveEngagement > 0.97 && Math.abs(slip) < 60 && Math.abs(engineTorque) < capacity) {
            this.rpm = wheelRpm;
            clutchTorque = engineTorque;
            locked = true;
          } else if (engineTorque <= 0 && slip > 60) {
            this.rpm = Math.max(0, this.rpm + (engineTorque / engineInertia(s.hp)) * 9.549 * dt);
          } else {
            let slipTorque = capacity * Math.tanh(slip / 60);
            if (
              manual &&
              this.clutchAssist &&
              thr > 0 &&
              (this.gear === -1 || (this.gear >= 1 && this.gear <= 2)) &&
              wheelRpm < this.idleRpm * 1.4 &&
              this.rpm < this.idleRpm * 2.0 &&
              slipTorque > 0
            ) {
              // Feather launch slip smoothly: transmit ~92% of engine torque to the wheels
              // while letting the engine rev cleanly into the power band instead of bogging down!
              slipTorque = Math.min(slipTorque, Math.max(0, engineTorque * 0.92));
            }
            clutchTorque = slipTorque;
            const inertia = engineInertia(s.hp);
            this.rpm = Math.max(0, this.rpm + ((engineTorque - clutchTorque) / inertia) * 9.549 * dt);
          }
          if (locked && wheelRpm > s.redline * 1.25) {
            this.stalled = true;
            this.rpm = 0;
            clutchTorque = 0;
            this.events.push('Engine blown by over-rev!');
          } else if (this.rpm < 350 && effectiveEngagement > 0.97) {
            this.stalled = true;
            this.rpm = 0;
            clutchTorque = 0;
            this.events.push('STALLED! Press clutch');
          }
        } else {
          if (manual && this.clutchAssist && this.shiftTimer > 0 && this.gear > 0) {
            // Smooth rev-match toward the target gear's wheel speed during assisted shifts
            const targetRpm = Math.max(this.idleRpm, wheelRpm);
            this.rpm += (targetRpm - this.rpm) * (1 - Math.exp(-dt / 0.08));
          } else {
            const inertia = engineInertia(s.hp);
            this.rpm = Math.max(0, this.rpm + (engineTorque / inertia) * 9.549 * dt);
            this.rpm = Math.min(this.rpm, s.redline * 1.08);
            if (this.gear === 0 && thr < 0.05) {
              this.rpm += (this.idleRpm - this.rpm) * (1 - Math.exp(-dt / 0.2));
            }
          }
        }
      }
    } else {
      this.slipRpm = 0;
      this.rpm = 0;
    }
    // Don't blow or stall automatic EVs (e.g. Tesla Model S Plaid single-speed F/N/R)!
    if (this.stalled && !manual) {
      this.stalled = false;
      this.engineOn = true;
      this.rpm = this.idleRpm;
    } else if (this.stalled && !wasStalled) {
      this.engineOn = false;
      this.speed *= 0.6;
    }

    const rearFraction = s.preset ? 1 - s.preset.frontWeightFrac : 0.48;
    const rearStaticLoad = s.massKg * GRAVITY * rearFraction;
    const axleMu = clamp01(s.grip) * clamp(1 - 0.12 * ((rearStaticLoad / (s.massKg * GRAVITY * 0.48)) - 1), 0.85, 1.05);
    let force = ratio > 0
      ? (s.preset ? driveForce(clutchTorque, ratio, this.wheelRadiusM) : (clutchTorque * ratio * 1.06) / WHEEL_RADIUS)
      : 0;
    if (this.shiftCutTimer > 0 && force > 0) force = 0;
    const lateralFraction = Math.abs(this.lateralAcceleration) / Math.max(1, s.grip * GRAVITY * 1.25);
    const rearShare = Math.max(0.55, 1 - lateralFraction * 0.6);
    // Launch weight transfer puts extra load on rear tires (and AWD EVs get full 4-wheel traction!)
    const isAwd = s.preset?.driveLayout === 'AWD';
    const launchTransfer = isAwd ? 0.96 : Math.min(0.88, rearFraction * 1.28);
    const rearLimit = s.preset
      ? rearAxleTractionLimit(s.massKg, s.grip * surfaceGrip, launchTransfer) * rearShare
      : Math.max(0, axleMu * surfaceGrip * (s.massKg * GRAVITY * Math.min(0.82, rearFraction * 1.28)) * rearShare);
    if (force > rearLimit && force > 0) {
      const excess = force / Math.max(1, rearLimit);
      force = Math.sign(force) * rearLimit * 0.95;
      this.wheelSlipRatio = Math.max(0, Math.min(0.5, (excess - 1) * 0.5));
      if (wheelRpm > 0) {
        // Wheelspin lets the engine rev HIGHER than wheel speed — never crush RPM down to wheelRpm!
        this.rpm = Math.min(s.redline * 1.08, Math.max(this.rpm, wheelRpm * (1 + this.wheelSlipRatio)));
      }
      this.status = 'wheelspin';
    } else if (previousWheelSlipRatio > 0.01 && wheelRpm > 0 && engagement > 0.97 && wheelRpm >= this.idleRpm) {
      this.rpm = wheelRpm + (this.rpm - wheelRpm) * Math.exp(-dt / 0.16);
    }
    if (this.wheelSlipRatio < 0.0001) this.wheelSlipRatio = 0;

    const drag = airDragForce(absSpeed, s.preset?.cdA ?? 0.72);
    const rolling = absSpeed > 0.05
      ? rollingResistanceForce(s.massKg, rollingMultiplier)
      : 0;
    const frontFraction = s.preset?.frontWeightFrac ?? 0.52;
    const frontLoad = s.massKg * GRAVITY * frontFraction;
    const brakeLimit = s.grip * surfaceGrip * frontLoad;
    const frontShare = Math.max(0.55, 1 - lateralFraction * 0.75);
    const usableBrakeLimit = brakeLimit * frontShare;
    const rearBrakeLimit = s.grip * surfaceGrip * rearStaticLoad;
    let braking = absSpeed > 0.01
      ? brk * usableBrakeLimit + hbrk * rearBrakeLimit
      : 0;
    if (braking > brakeLimit + rearBrakeLimit) braking = brakeLimit + rearBrakeLimit;
    if (brk > 0.05 && braking >= usableBrakeLimit * 0.98 && !this.abs) {
      this.status = 'lockup';
      braking *= 0.9;
    }
    if (reversing) {
      // Softly cap reverse speed at ~45 km/h (12.5 m/s) for controllable backing up
      const revCap = clamp((12.5 - absSpeed) / 2.5, 0, 1);
      force *= revCap;
      const gradeForce = s.massKg * GRAVITY * Math.sin(Number.isFinite(grade) ? grade : 0);
      const massEff = effectiveMass(s.massKg, ratio);
      const revAccel = (force - drag - rolling - braking + gradeForce) / massEff;
      this.speed = Math.min(0, this.speed - revAccel * dt);
    } else {
      if (s.preset?.speedLimiterKmh !== undefined && force > 0) {
        const limiter = clamp((s.preset.speedLimiterKmh - this.kmh) / 5, 0, 1);
        force *= limiter;
      }
      const gradeForce = s.massKg * GRAVITY * Math.sin(Number.isFinite(grade) ? grade : 0);
      const massEff = effectiveMass(s.massKg, ratio);
      const acceleration = (force - drag - rolling - braking - gradeForce) / massEff;
      if (this.speed < 0 && this.gear === 0) {
        // Coasting backwards in neutral: drag/brakes bring speed cleanly back to 0
        const decel = (drag + rolling + braking - gradeForce) / massEff;
        this.speed = Math.min(0, this.speed + decel * dt);
      } else {
        this.speed = Math.max(0, this.speed + acceleration * dt);
      }
    }
    this.slipRpm = this.gear !== 0 ? this.rpm - wheelRpm : 0;
    if (this.status === 'revlimit' && this.lastReportedStatus !== 'revlimit') {
      this.events.push('REV LIMIT!');
    } else if (this.status === 'wheelspin' && this.lastReportedStatus !== 'wheelspin') {
      this.events.push('Wheelspin!');
    } else if (this.status === 'lockup' && this.lastReportedStatus !== 'lockup') {
      this.events.push('Lock-up!');
    }
    this.lastReportedStatus = this.status;

    const sound = s.preset?.sound ?? DEFAULT_SOUND_PROFILE;
    const liftEvent = previousThrottle > 0.6 && thr < 0.1 && this.rpm >= sound.popRpmMin;
    if (thr >= 0.05) {
      this.exhaustHeat = Math.min(
        1,
        this.exhaustHeat + dt * thr * clamp01(this.rpm / s.redline) / 2.5,
      );
    } else {
      this.exhaustHeat *= Math.exp(-dt / 6);
    }
    this.exhaustState = {
      overrun: thr < 0.05 &&
        !this.stalled &&
        this.rpm >= sound.popRpmMin &&
        ((this.gear > 0 && clutchPedal < 0.95) || this.rpm < previousRpm - 1),
      heat: this.exhaustHeat,
      liftEvent,
      liftRpm: liftEvent ? this.rpm : 0,
      shiftCut: !manual && this.shiftCutTimer > 0,
      shiftEvent,
      limiter: this.status === 'revlimit',
    };
    this.previousThrottle = thr;
    this.previousRpm = this.rpm;
  }
}
