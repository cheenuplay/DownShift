import { driveWheelRadiusM, type CarSpec } from './car-presets';

export const WHEEL_RADIUS = 0.32;
export const GRAVITY = 9.81;
export const AIR_DENSITY = 1.2;
export const DRIVETRAIN_EFFICIENCY = 0.9;
export const ROLLING_RESISTANCE_COEFFICIENT = 0.015;
export const CG_HEIGHT = 0.5;
export const WHEELBASE = 2.7;
export const STATIC_FRONT_SPLIT = 0.52;
export const TARGET_GEAR_SPEED_KMH = [0, 50, 86, 124, 163, 204, 250] as const;

export type EngineType = 'na' | 'turbo';
export type TireStatus = 'ok' | 'wheelspin' | 'lockup';

export function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) return minimum;
  return Math.max(minimum, Math.min(maximum, value));
}

export function gearingRatios(redlineRpm: number, gearing = 1): number[] {
  const safeRedline = Number.isFinite(redlineRpm) && redlineRpm > 0 ? redlineRpm : 7000;
  const safeGearing = clamp(Number.isFinite(gearing) ? gearing : 1, 0.75, 1.25);
  const ratios = [0];
  for (let gear = 1; gear <= 6; gear += 1) {
    const speedMs = TARGET_GEAR_SPEED_KMH[gear] * safeGearing / 3.6;
    ratios.push((safeRedline * 2 * Math.PI / 60 * WHEEL_RADIUS) / speedMs);
  }
  return ratios;
}

export function gearSpeedAtRedline(gear: number, gearing = 1): number {
  if (!Number.isInteger(gear) || gear < 1 || gear > 6) return 0;
  return TARGET_GEAR_SPEED_KMH[gear] * clamp(Number.isFinite(gearing) ? gearing : 1, 0.75, 1.25);
}

export function presetGearSpeedAtRedline(spec: CarSpec, gear: number): number {
  const ratio = spec.gearRatios[gear - 1];
  if (!Number.isInteger(gear) || ratio === undefined || ratio <= 0) return 0;
  const wheelRpm = spec.redline / (ratio * spec.finalDrive);
  return wheelRpm * 2 * Math.PI / 60 * driveWheelRadiusM(spec.tire) * 3.6;
}

export function torqueAtRpm(spec: CarSpec, rpm: number, boost = 1): number {
  const safeRpm = clamp(rpm, 0, spec.redline);
  const turboScale = spec.aspiration === 'turbo' && spec.turbo
    ? 1 + spec.turbo.maxBoost
    : 1;
  const boostScale = spec.aspiration === 'turbo' && spec.turbo
    ? 1 + spec.turbo.maxBoost * clamp(boost, 0, 1)
    : 1;
  const plateauTorque = spec.peakTorqueNm / turboScale;
  const ratedTorque = spec.peakPowerHp * 745.7 * 60 / (2 * Math.PI * spec.peakPowerRpm) / turboScale;
  const idleTorque = plateauTorque * 0.58;
  let baseTorque: number;

  if (safeRpm <= spec.idleRpm) {
    baseTorque = idleTorque * safeRpm / Math.max(1, spec.idleRpm);
  } else if (safeRpm < spec.torqueRpmLow) {
    const t = smoothStep((safeRpm - spec.idleRpm) / Math.max(1, spec.torqueRpmLow - spec.idleRpm));
    baseTorque = idleTorque + (plateauTorque - idleTorque) * t;
  } else if (safeRpm <= spec.torqueRpmHigh) {
    baseTorque = plateauTorque;
  } else if (safeRpm < spec.peakPowerRpm) {
    const t = smoothStep((safeRpm - spec.torqueRpmHigh) / Math.max(1, spec.peakPowerRpm - spec.torqueRpmHigh));
    baseTorque = plateauTorque + (ratedTorque - plateauTorque) * t;
  } else {
    const ratio = spec.peakPowerRpm / Math.max(spec.peakPowerRpm, safeRpm);
    const taper = 1 - 0.12 * smoothStep(
      (safeRpm - spec.peakPowerRpm) / Math.max(1, spec.redline - spec.peakPowerRpm),
    );
    baseTorque = ratedTorque * ratio * taper;
  }
  return Math.max(0, baseTorque * boostScale);
}

export function powerHpAtRpm(spec: CarSpec, rpm: number, boost = 1): number {
  return torqueAtRpm(spec, rpm, boost) * (rpm * 2 * Math.PI / 60) / 745.7;
}

function smoothStep(value: number): number {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

export function airDragForce(speedMs: number, cdA: number): number {
  return 0.5 * AIR_DENSITY * Math.max(0, cdA) * speedMs * speedMs;
}

export function rollingResistanceForce(massKg: number, multiplier = 1): number {
  return ROLLING_RESISTANCE_COEFFICIENT * Math.max(0, massKg) * GRAVITY * Math.max(0.1, multiplier);
}

export function driveForce(torqueNm: number, overallRatio: number, wheelRadiusM: number): number {
  return torqueNm * overallRatio * DRIVETRAIN_EFFICIENCY / Math.max(0.05, wheelRadiusM);
}

export function rearAxleTractionLimit(massKg: number, grip: number, rearWeightFraction: number): number {
  return Math.max(0, massKg * GRAVITY * clamp(grip, 0.1, 2) * clamp(rearWeightFraction, 0.1, 0.9));
}

export function engineInertia(hp: number): number {
  return 0.14 + 0.0006 * Math.max(0, hp);
}

export function effectiveMass(massKg: number, overallRatio: number): number {
  // Realistic rotational drivetrain inertia (prevents bloated 2,800+ kg effective mass in 1st gear!)
  return massKg * (1 + 0.04 + 0.0007 * overallRatio * overallRatio);
}

export interface AxleLoads {
  front: number;
  rear: number;
}

export function axleLoads(
  massKg: number,
  longitudinalAcceleration: number,
  lateralAcceleration = 0,
  surfaceGrip = 1,
): AxleLoads {
  const staticLoad = massKg * GRAVITY;
  const deltaLongitudinal = massKg * longitudinalAcceleration * CG_HEIGHT / WHEELBASE;
  const frontBase = staticLoad * STATIC_FRONT_SPLIT - deltaLongitudinal;
  const rearBase = staticLoad * (1 - STATIC_FRONT_SPLIT) + deltaLongitudinal;
  const lateralTransfer = Math.abs(massKg * lateralAcceleration * CG_HEIGHT / WHEELBASE);
  const gripTransferFactor = clamp(1 - Math.abs(lateralAcceleration) / (GRAVITY * 18) * (1 - surfaceGrip), 0.96, 1);
  return {
    front: Math.max(0, (frontBase - lateralTransfer) * gripTransferFactor),
    rear: Math.max(0, (rearBase - lateralTransfer) * gripTransferFactor),
  };
}

export function effectiveMu(grip: number, axleLoad: number, referenceLoad: number): number {
  const reference = Math.max(1, referenceLoad);
  const loadSensitivity = clamp(1 - 0.12 * (axleLoad / reference - 1), 0.85, 1.05);
  return clamp(grip, 0.7, 1.3) * loadSensitivity;
}

export function frictionLimit(
  longitudinalForce: number,
  lateralAcceleration: number,
  axleLoad: number,
  grip: number,
  referenceLoad: number,
): { fx: number; fy: number; limit: number; status: TireStatus } {
  const mu = effectiveMu(grip, axleLoad, referenceLoad);
  const limit = mu * axleLoad;
  const lateralForce = lateralAcceleration * (axleLoad / GRAVITY);
  const magnitude = Math.hypot(longitudinalForce, lateralForce);
  if (magnitude <= limit) return { fx: longitudinalForce, fy: lateralForce, limit, status: 'ok' };
  const scale = limit / magnitude;
  return {
    fx: longitudinalForce * scale,
    fy: lateralForce * scale,
    limit,
    status: longitudinalForce < 0 ? 'lockup' : 'wheelspin',
  };
}

export interface TurboState {
  boost: number;
  blowOff: boolean;
}

export function updateTurbo(
  boost: number,
  throttle: number,
  rpm: number,
  redline: number,
  dt: number,
  spoolTimeS = 0.8,
): TurboState {
  const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
  const safeThrottle = clamp(throttle, 0, 1);
  const rpmFactor = clamp((rpm - 2500) / (redline - 2500), 0, 1);
  const target = safeThrottle >= 0.05 ? safeThrottle * rpmFactor : 0;
  const tau = target > boost ? Math.max(0.05, spoolTimeS) : 0.12;
  const next = boost + (target - boost) * (1 - Math.exp(-safeDt / tau));
  const decayed = next < 0.00001 ? 0 : clamp(next, 0, 1);
  return { boost: decayed, blowOff: safeThrottle < 0.05 && boost > 0.08 };
}

export function powerTorque(hp: number, redlineRpm: number): number {
  const omega = 0.8 * redlineRpm * Math.PI / 30;
  return (Math.max(0, hp) * 745.7) / omega / 0.9;
}

export function steeringTimeConstant(massKg: number): number {
  return 0.12 * Math.sqrt(Math.max(800, massKg) / 1200);
}

export interface HeadlessSummary {
  zeroTo100Seconds: number;
  topSpeedKmh: number;
  firstGearRedlineKmh: number;
  powerToWeight: number;
  braking100To0Metres: number;
  maxLateralG: number;
  status: TireStatus;
}

export interface PresetSummary extends HeadlessSummary {
  zeroTo60MphSeconds: number | null;
  gearSpeedsKmh: number[];
}

export function calculatePresetSummary(spec: CarSpec): PresetSummary {
  const radius = driveWheelRadiusM(spec.tire);
  const rearFraction = 1 - spec.frontWeightFrac;
  const effectiveCdA = spec.cdA;
  const dt = 1 / 120;
  const maxTime = 90;
  const shiftRpm = Math.min(spec.redline * 0.97, Math.max(spec.peakPowerRpm, spec.redline * 0.82));
  let speed = 0;
  let rpm = spec.idleRpm;
  let boost = 0;
  let gear = 1;
  let shiftRemaining = 0;
  let elapsed = 0;
  let zeroTo100Seconds: number | null = null;
  let zeroTo60MphSeconds: number | null = null;
  let lastStatus: TireStatus = 'ok';

  while (elapsed < maxTime) {
    const ratio = spec.gearRatios[gear - 1];
    if (ratio === undefined) break;
    const overallRatio = ratio * spec.finalDrive;
    const wheelRpm = speed / radius * overallRatio * 60 / (2 * Math.PI);
    const launchSlip = spec.transmission.kind === 'manual' ? 0.72 : 0.88;
    rpm = Math.max(spec.idleRpm, wheelRpm + Math.max(0, spec.peakPowerRpm - wheelRpm) * launchSlip * Math.max(0, 1 - speed / 8));
    if (spec.aspiration === 'turbo' && spec.turbo) {
      const state = updateTurbo(boost, 1, rpm, spec.redline, dt, spec.turbo.spoolTimeS);
      boost = state.boost;
    }

    if (shiftRemaining <= 0 && gear < spec.gearRatios.length && rpm >= shiftRpm) {
      gear += 1;
      shiftRemaining = spec.transmission.shiftTimeMs / 1000;
      continue;
    }

    let force = shiftRemaining > 0
      ? 0
      : driveForce(torqueAtRpm(spec, rpm, boost), overallRatio, radius);
    // Include realistic launch weight transfer onto rear drive tires (or full AWD grip for Tesla!)
    const effectiveRearFrac = spec.driveLayout === 'AWD' ? 0.96 : Math.min(0.88, rearFraction * 1.28);
    const rearLimit = rearAxleTractionLimit(spec.massKg, spec.grip, effectiveRearFrac);
    if (force > rearLimit) {
      force = rearLimit * 0.95;
      lastStatus = 'wheelspin';
    }
    const speedKmh = speed * 3.6;
    const limiter = spec.speedLimiterKmh === undefined
      ? 1
      : clamp((spec.speedLimiterKmh - speedKmh) / 5, 0, 1);
    if (limiter === 0) force = Math.min(force, 0);

    const drag = airDragForce(speed, effectiveCdA);
    const rolling = rollingResistanceForce(spec.massKg);
    const effectiveMassKg = effectiveMass(spec.massKg, overallRatio);
    speed = Math.max(0, speed + (force * limiter - drag - rolling) / effectiveMassKg * dt);
    shiftRemaining = Math.max(0, shiftRemaining - dt);
    elapsed += dt;
    const updatedKmh = speed * 3.6;
    if (zeroTo100Seconds === null && updatedKmh >= 100) zeroTo100Seconds = elapsed;
    if (zeroTo60MphSeconds === null && updatedKmh >= 96.56064) zeroTo60MphSeconds = elapsed;

    if (updatedKmh >= (spec.speedLimiterKmh ?? Number.POSITIVE_INFINITY) - 0.05) break;
    if (gear === spec.gearRatios.length && Math.abs(force - drag - rolling) < 1) break;
  }

  const brakingDistance = (100 / 3.6) ** 2 / (2 * Math.max(0.1, spec.grip) * GRAVITY);
  const gearSpeedsKmh = spec.gearRatios.map((_, index) => presetGearSpeedAtRedline(spec, index + 1));
  return {
    zeroTo100Seconds: zeroTo100Seconds ?? maxTime,
    zeroTo60MphSeconds,
    topSpeedKmh: speed * 3.6,
    firstGearRedlineKmh: gearSpeedsKmh[0] ?? 0,
    powerToWeight: spec.peakPowerHp / (spec.massKg / 1000),
    braking100To0Metres: brakingDistance,
    maxLateralG: clamp(spec.grip, 0.1, 2),
    status: lastStatus,
    gearSpeedsKmh,
  };
}

export interface SummaryStats {
  hp: number;
  massKg: number;
  redline: number;
  gearing?: number;
  grip: number;
  engineType?: EngineType;
  abs?: boolean;
}

export function calculateCarSummary(stats: SummaryStats): HeadlessSummary {
  const hp = clamp(Number.isFinite(stats.hp) ? stats.hp : 200, 80, 800);
  const mass = clamp(Number.isFinite(stats.massKg) ? stats.massKg : 1200, 800, 2200);
  const redline = clamp(Number.isFinite(stats.redline) ? stats.redline : 7000, 5500, 10000);
  const gearing = clamp(stats.gearing ?? 1, 0.75, 1.25);
  const grip = clamp(stats.grip, 0.7, 1.3);
  const ratios = gearingRatios(redline, gearing);
  const peakTorque = powerTorque(hp, redline);
  let speed = 0;
  let rpm = 900;
  let gear = 1;
  let boost = 0;
  let status: TireStatus = 'ok';
  let time100 = 0;
  let reached100 = false;
  let timeTo100 = 60;
  const dt = 1 / 60;
  for (let i = 0; i < 60 * 60; i += 1) {
    const ratio = ratios[gear];
    const wheelRpm = speed / WHEEL_RADIUS * ratio * 9.549;
    rpm = gear > 0 ? wheelRpm : 900;
    if (rpm > redline * 0.82 && gear < 6) gear += 1;
    const nextRatio = ratios[gear];
    const wheelForForce = speed / WHEEL_RADIUS * nextRatio * 9.549;
    const activeRatio = nextRatio;
    rpm = gear > 0 ? wheelForForce : 900;
    if (rpm > redline) rpm = redline;
    const x = rpm / redline;
    const torqueCurve = stats.engineType === 'turbo'
      ? Math.max(0.55, 0.82 + 0.18 * x)
      : Math.max(0.25, 1 - 2.2 * (x - 0.62) ** 2);
    if (stats.engineType === 'turbo') {
      const target = clamp((rpm - 2500) / (redline - 2500), 0, 1);
      boost += (target - boost) * (1 - Math.exp(-dt / 0.8));
    }
    const turboMultiplier = stats.engineType === 'turbo' ? 1 + 0.45 * boost : 1;
    let force = peakTorque * torqueCurve * turboMultiplier * activeRatio * 0.9 / WHEEL_RADIUS;
    const rearLimit = grip * 0.48 * mass * GRAVITY;
    if (force > rearLimit) {
      force = rearLimit * 0.88;
      status = 'wheelspin';
    }
    const drag = 0.5 * 1.2 * 0.72 * speed * speed;
    const rolling = 0.015 * mass * GRAVITY;
    const massEff = effectiveMass(mass, activeRatio);
    speed = Math.max(0, speed + (force - drag - rolling) / massEff * dt);
    time100 += dt;
    if (!reached100 && speed >= 100 / 3.6) {
      reached100 = true;
      timeTo100 = time100;
    }
  }

  const brakingMu = grip;
  const brakingAcceleration = brakingMu * GRAVITY;
  const brakingDistance = (100 / 3.6) ** 2 / (2 * brakingAcceleration);
  return {
    zeroTo100Seconds: timeTo100,
    topSpeedKmh: speed * 3.6,
    firstGearRedlineKmh: gearSpeedAtRedline(1, gearing),
    powerToWeight: hp / (mass / 1000),
    braking100To0Metres: brakingDistance,
    maxLateralG: grip,
    status,
  };
}
