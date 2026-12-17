export type Aspiration = 'na' | 'turbo';
export type TransmissionKind = 'manual' | 'dct' | 'auto';
export type DataStatus = 'verified' | 'estimate';

export interface SourceNote {
  source: DataStatus;
  note: string;
}

export interface TireSpec {
  frontWidthMm: number;
  frontAspect: number;
  frontRimIn: number;
  rearWidthMm: number;
  rearAspect: number;
  rearRimIn: number;
}

export interface TransmissionSpec {
  kind: TransmissionKind;
  shiftTimeMs: number;
}

export interface TurboSpec {
  spoolTimeS: number;
  maxBoost: number;
}

export interface BenchmarkSpec {
  zeroTo100Kmh?: number;
  zeroTo60Mph?: number;
  topSpeedKmh?: number;
}

export interface CarSoundProfile {
  popRpmMin: number;
  popCount: readonly [number, number];
  popIntervalMs: readonly [number, number];
  popIntensity: number;
  crackFreqHz: number;
  thumpFreqHz: number;
  bodyFreqHz: number;
  shiftBang: number;
  limiterBurble: number;
  flameSize: number;
  turboFlutter?: number;
  whistleGain?: number;
  harmonicWeights: readonly [number, number, number, number];
  lowpassHz: number;
  highpassHz: number;
  peakingHz: number;
  peakingGainDb: number;
  idleRoughness: number;
  intakeNoiseLevel: number;
  transmissionWhine: number;
}

export interface CarSpecFields {
  id: string;
  name: string;
  engineDesc: string;
  cylinders: number;
  aspiration: Aspiration;
  peakPowerHp: number;
  peakPowerRpm: number;
  peakTorqueNm: number;
  torqueRpmLow: number;
  torqueRpmHigh: number;
  redline: number;
  idleRpm: number;
  gearRatios: number[];
  finalDrive: number;
  transmission: TransmissionSpec;
  tire: TireSpec;
  massKg: number;
  frontWeightFrac: number;
  wheelbaseM: number;
  frontTrackM: number;
  rearTrackM: number;
  lengthM: number;
  widthM: number;
  cdA: number;
  grip: number;
  speedLimiterKmh?: number;
  turbo?: TurboSpec;
  benchmarks: BenchmarkSpec;
  driveLayout: 'RWD';
  color: number;
  paintSwatches: readonly [number, number, number, number, number, number];
  sound?: CarSoundProfile;
}

export interface CarSpec extends CarSpecFields {
  sourceNotes: Record<keyof CarSpecFields, SourceNote>;
}

const userBrief = 'Provided vehicle data in the v1.2 request.';
const estimate = (note: string): SourceNote => ({ source: 'estimate', note });
const verified = (note: string): SourceNote => ({ source: 'verified', note });

export const DEFAULT_SOUND_PROFILE: CarSoundProfile = {
  popRpmMin: 3000,
  popCount: [3, 6],
  popIntervalMs: [45, 110],
  popIntensity: 0.65,
  crackFreqHz: 2600,
  thumpFreqHz: 85,
  bodyFreqHz: 270,
  shiftBang: 0,
  limiterBurble: 0.45,
  flameSize: 0.35,
  harmonicWeights: [1, 0.55, 0.3, 0.16],
  lowpassHz: 3200,
  highpassHz: 70,
  peakingHz: 480,
  peakingGainDb: 2,
  idleRoughness: 0.08,
  intakeNoiseLevel: 0.12,
  transmissionWhine: 0,
};

export const CAR_PRESETS: readonly CarSpec[] = [
  {
    id: 'corvette-c8-z06',
    name: 'Corvette C8 Z06 (2023)',
    engineDesc: '5.5 L flat-plane V8',
    cylinders: 8,
    aspiration: 'na',
    peakPowerHp: 670,
    peakPowerRpm: 8400,
    peakTorqueNm: 623,
    torqueRpmLow: 6300,
    torqueRpmHigh: 6300,
    redline: 8600,
    idleRpm: 1000,
    gearRatios: [2.91, 1.76, 1.22, 0.88, 0.65, 0.51, 0.4, 0.33],
    finalDrive: 5.56,
    transmission: { kind: 'dct', shiftTimeMs: 80 },
    tire: {
      frontWidthMm: 275, frontAspect: 30, frontRimIn: 20,
      rearWidthMm: 345, rearAspect: 25, rearRimIn: 21,
    },
    massKg: 1640,
    frontWeightFrac: 0.4,
    wheelbaseM: 2.723,
    frontTrackM: 1.68,
    rearTrackM: 1.70,
    lengthM: 4.69,
    widthM: 2.024,
    cdA: 0.7,
    grip: 1.15,
    benchmarks: { zeroTo60Mph: 2.6, topSpeedKmh: 306 },
    driveLayout: 'RWD',
    color: 0x6ab4d7,
    paintSwatches: [0x6ab4d7, 0xf3f0e7, 0x1b2028, 0x8e1e35, 0x87a5a2, 0xb5a889],
    sound: {
      popRpmMin: 4500, popCount: [2, 6], popIntervalMs: [45, 120], popIntensity: 0.8,
      crackFreqHz: 3500, thumpFreqHz: 90, bodyFreqHz: 300, shiftBang: 0.9,
      limiterBurble: 0.7, flameSize: 0.5, whistleGain: 0,
      harmonicWeights: [1, 0.8, 0.6, 0.42], lowpassHz: 6200, highpassHz: 120,
      peakingHz: 1800, peakingGainDb: 4, idleRoughness: 0.04, intakeNoiseLevel: 0.22,
      transmissionWhine: 0.35,
    },
    sourceNotes: {
      id: verified(userBrief),
      name: verified('GM 2023 model-year designation; see Chevrolet media specifications.'),
      engineDesc: verified(userBrief),
      cylinders: verified(userBrief),
      aspiration: verified(userBrief),
      peakPowerHp: verified(userBrief),
      peakPowerRpm: verified(userBrief),
      peakTorqueNm: verified(userBrief),
      torqueRpmLow: verified(userBrief),
      torqueRpmHigh: verified(userBrief),
      redline: verified(userBrief),
      idleRpm: estimate('No manufacturer idle speed found; value supplied in the request.'),
      gearRatios: verified('TREMEC TR-9080 DCT specification sheet, F-9080.DCT_01.20: https://www.autoevolution.com/pdf/news_attachements/adding-transmission-fluid-to-the-c8-corvette-dct-is-a-laborious-undertaking-145051.pdf'),
      finalDrive: estimate('5.56 is the value supplied in the request. The TREMEC TR-9080 sheet lists variant-dependent differential gearing (5.2 × 1.46 × 3.55 or 4.9 × 1.38 × 3.55), not a 5.56 final drive.'),
      transmission: verified(userBrief),
      tire: estimate('Sizes supplied as estimates in the request; not independently checked against the exact Z06 option package.'),
      massKg: estimate(userBrief),
      frontWeightFrac: estimate(userBrief),
      wheelbaseM: verified(userBrief),
      frontTrackM: estimate('Approximate track widths used to place the procedural wheels.'),
      rearTrackM: estimate('Approximate track widths used to place the procedural wheels.'),
      lengthM: estimate(userBrief),
      widthM: verified(userBrief),
      cdA: estimate(userBrief),
      grip: estimate(userBrief),
      speedLimiterKmh: estimate('No limiter specified; no electronic speed limiter modeled.'),
      turbo: verified('Not applicable: this engine is naturally aspirated.'),
      benchmarks: verified('0-60 mph: request cites 2.6 s. The 190 mph top speed is an estimate, converted to km/h.'),
      driveLayout: verified('Rear-wheel drive, as specified for all four cars in the request.'),
      color: estimate('Distinct illustrative paint color for the game.'),
      paintSwatches: estimate('Six cosmetic paint choices; first swatch matches the factory-style default color.'),
      sound: estimate('Procedural exhaust and engine-character tuning values supplied by the v1.3 request/gameplay design.'),
    },
  },
  {
    id: 'bmw-m4-competition',
    name: 'BMW M4 Competition (G82, RWD)',
    engineDesc: '3.0 L twin-turbo inline-6 (S58)',
    cylinders: 6,
    aspiration: 'turbo',
    peakPowerHp: 503,
    peakPowerRpm: 6250,
    peakTorqueNm: 650,
    torqueRpmLow: 2750,
    torqueRpmHigh: 5730,
    redline: 7200,
    idleRpm: 750,
    gearRatios: [5, 3.2, 2.14, 1.72, 1.31, 1, 0.82, 0.64],
    finalDrive: 3.15,
    transmission: { kind: 'auto', shiftTimeMs: 200 },
    tire: {
      frontWidthMm: 275, frontAspect: 40, frontRimIn: 18,
      rearWidthMm: 285, rearAspect: 35, rearRimIn: 19,
    },
    massKg: 1800,
    frontWeightFrac: 0.52,
    wheelbaseM: 2.857,
    frontTrackM: 1.62,
    rearTrackM: 1.63,
    lengthM: 4.794,
    widthM: 1.887,
    cdA: 0.714,
    grip: 1.08,
    speedLimiterKmh: 250,
    turbo: { spoolTimeS: 0.35, maxBoost: 0.45 },
    benchmarks: { zeroTo100Kmh: 3.9, zeroTo60Mph: 3.8, topSpeedKmh: 250 },
    driveLayout: 'RWD',
    color: 0xb95d62,
    paintSwatches: [0xb95d62, 0xeff0ea, 0x171a20, 0x254e87, 0x748e76, 0xaaa9a1],
    sound: {
      popRpmMin: 3500, popCount: [3, 9], popIntervalMs: [40, 110], popIntensity: 1,
      crackFreqHz: 2800, thumpFreqHz: 70, bodyFreqHz: 250, shiftBang: 0.8,
      limiterBurble: 0.8, flameSize: 0.7, turboFlutter: 0.3, whistleGain: 0.3,
      harmonicWeights: [1, 0.52, 0.28, 0.14], lowpassHz: 4200, highpassHz: 55,
      peakingHz: 310, peakingGainDb: 3, idleRoughness: 0.035, intakeNoiseLevel: 0.18,
      transmissionWhine: 0.5,
    },
    sourceNotes: {
      id: verified(userBrief),
      name: verified(userBrief),
      engineDesc: verified('BMW M4 Competition S58 3.0 L twin-turbo inline-six specification.'),
      cylinders: verified(userBrief),
      aspiration: verified(userBrief),
      peakPowerHp: verified('BMW press release: 503 hp @ 6,250 rpm; https://press.bmwgroup.com/usa/article/detail/T0330025EN_US/the-new-2022-bmw-m3-competition-xdrive-sedan-and-m4-competition-xdrive-coupe'),
      peakPowerRpm: verified(userBrief),
      peakTorqueNm: verified('BMW press release reports 479 lb-ft (about 650 Nm).'),
      torqueRpmLow: verified(userBrief),
      torqueRpmHigh: estimate('BMW press material for the linked xDrive model gives the plateau through 5,500 rpm, not 5,730 rpm; 5,730 is retained from the request.'),
      redline: estimate('Redline supplied in the request; not independently confirmed from the cited BMW release.'),
      idleRpm: estimate('No manufacturer idle speed found; value supplied in the request.'),
      gearRatios: verified('BMW press release gear-ratio table, M8HP76; same listed transmission ratios.'),
      finalDrive: verified(userBrief),
      transmission: verified('BMW press release lists the M8HP76 8-speed automatic; shift time is an estimate from the request.'),
      tire: estimate('RWD tire sizes supplied in the request; BMW release accessed here specifies xDrive fitment instead.'),
      massKg: verified('BMW press release lists 3,979 lb (about 1,805 kg); request rounds to 1,800 kg.'),
      frontWeightFrac: estimate('Front distribution supplied in the request; not specified in the BMW release retrieved.'),
      wheelbaseM: verified(userBrief),
      frontTrackM: estimate('Approximate RWD track widths used to place the procedural wheels.'),
      rearTrackM: estimate('Approximate RWD track widths used to place the procedural wheels.'),
      lengthM: verified(userBrief),
      widthM: verified(userBrief),
      cdA: estimate('Cd 0.34 and frontal area 2.1 m2 supplied in the request.'),
      grip: estimate(userBrief),
      speedLimiterKmh: verified(userBrief),
      turbo: estimate('0.35 s spool and 0.45 normalized maximum boost are gameplay estimates.'),
      benchmarks: verified('Request cites 0-100 km/h 3.9 s and 0-60 mph 3.8 s; 250 km/h limiter.'),
      driveLayout: verified('Rear-wheel drive variant as specified in the request.'),
      color: estimate('Distinct illustrative paint color for the game.'),
      paintSwatches: estimate('Six cosmetic paint choices; first swatch matches the factory-style default color.'),
      sound: estimate('Procedural exhaust and engine-character tuning values supplied by the v1.3 request/gameplay design.'),
    },
  },
  {
    id: 'toyota-gr-supra-30',
    name: 'Toyota GR Supra 3.0 (A90, 6MT)',
    engineDesc: '3.0 L turbo inline-6 (B58)',
    cylinders: 6,
    aspiration: 'turbo',
    peakPowerHp: 382,
    peakPowerRpm: 6200,
    peakTorqueNm: 499,
    torqueRpmLow: 1800,
    torqueRpmHigh: 5000,
    redline: 7000,
    idleRpm: 750,
    gearRatios: [4.11, 2.315, 1.542, 1.179, 1, 0.846],
    finalDrive: 3.46,
    transmission: { kind: 'manual', shiftTimeMs: 0 },
    tire: {
      frontWidthMm: 255, frontAspect: 35, frontRimIn: 19,
      rearWidthMm: 275, rearAspect: 35, rearRimIn: 19,
    },
    massKg: 1542,
    frontWeightFrac: 0.5,
    wheelbaseM: 2.47,
    frontTrackM: 1.595,
    rearTrackM: 1.59,
    lengthM: 4.379,
    widthM: 1.854,
    cdA: 0.6,
    grip: 1.05,
    speedLimiterKmh: 249,
    turbo: { spoolTimeS: 0.4, maxBoost: 0.45 },
    benchmarks: { zeroTo60Mph: 4.1, topSpeedKmh: 249 },
    driveLayout: 'RWD',
    color: 0xe7b34d,
    paintSwatches: [0xe7b34d, 0xf2eee3, 0x202329, 0x2868a8, 0xaa2635, 0x8e9694],
    sound: {
      popRpmMin: 3000, popCount: [4, 12], popIntervalMs: [30, 90], popIntensity: 0.7,
      crackFreqHz: 2500, thumpFreqHz: 80, bodyFreqHz: 260, shiftBang: 0.4,
      limiterBurble: 0.6, flameSize: 0.4, turboFlutter: 0.4, whistleGain: 0.6,
      harmonicWeights: [1, 0.48, 0.25, 0.12], lowpassHz: 3800, highpassHz: 50,
      peakingHz: 260, peakingGainDb: 2.5, idleRoughness: 0.025, intakeNoiseLevel: 0.26,
      transmissionWhine: 0,
    },
    sourceNotes: {
      id: verified(userBrief),
      name: verified(userBrief),
      engineDesc: verified(userBrief),
      cylinders: verified(userBrief),
      aspiration: verified(userBrief),
      peakPowerHp: verified('Toyota GR Supra 3.0 specification: 382 hp, 5,800-6,500 rpm.'),
      peakPowerRpm: estimate('6200 rpm is the midpoint of the manufacturer-listed power band.'),
      peakTorqueNm: verified('Toyota UK specification sheet gives 368 lb-ft (about 499 Nm).'),
      torqueRpmLow: verified('Toyota UK B58 specification gives peak torque from 1,800 rpm.'),
      torqueRpmHigh: verified('Toyota UK B58 specification gives peak torque to 5,000 rpm.'),
      redline: estimate('Approximate redline supplied in the request; not verified.'),
      idleRpm: estimate('No manufacturer idle speed found; value supplied in the request.'),
      gearRatios: verified('Toyota UK GR Supra technical specification: https://media.toyota.co.uk/wp-content/uploads/sites/5/pdf/220607M-GR-Supra-Tech-Spec.pdf'),
      finalDrive: verified('Toyota UK GR Supra technical specification.'),
      transmission: verified('Toyota UK source lists the six-speed manual; shiftTimeMs is unused for manual clutch shifts.'),
      tire: verified('Toyota UK GR Supra technical specification lists 255/35R19 front and 275/35R19 rear.'),
      massKg: verified(userBrief),
      frontWeightFrac: estimate('Front distribution supplied in the request; not confirmed in the Toyota sheet retrieved.'),
      wheelbaseM: verified(userBrief),
      frontTrackM: estimate('Approximate track widths used to place the procedural wheels.'),
      rearTrackM: estimate('Approximate track widths used to place the procedural wheels.'),
      lengthM: verified(userBrief),
      widthM: verified(userBrief),
      cdA: estimate('Cd 0.30 and frontal area 2.0 m2 supplied in the request.'),
      grip: estimate(userBrief),
      speedLimiterKmh: verified(userBrief),
      turbo: estimate('0.4 s spool and 0.45 normalized maximum boost are gameplay estimates.'),
      benchmarks: estimate('0-60 mph estimated from the automatic benchmark plus the manual-transmission adjustment in the request; limiter supplied as verified.'),
      driveLayout: verified('Rear-wheel drive, as specified for all four cars in the request.'),
      color: estimate('Distinct illustrative paint color for the game.'),
      paintSwatches: estimate('Six cosmetic paint choices; first swatch matches the factory-style default color.'),
      sound: estimate('Procedural exhaust and engine-character tuning values supplied by the v1.3 request/gameplay design.'),
    },
  },
  {
    id: 'mustang-ecoboost-hpp',
    name: 'Ford Mustang EcoBoost High Performance (6MT)',
    engineDesc: '2.3 L turbo inline-4',
    cylinders: 4,
    aspiration: 'turbo',
    peakPowerHp: 330,
    peakPowerRpm: 5500,
    peakTorqueNm: 475,
    torqueRpmLow: 3000,
    torqueRpmHigh: 3000,
    redline: 6800,
    idleRpm: 800,
    gearRatios: [3.237, 2.104, 1.422, 1, 0.814, 0.622],
    finalDrive: 3.55,
    transmission: { kind: 'manual', shiftTimeMs: 0 },
    tire: {
      frontWidthMm: 255, frontAspect: 40, frontRimIn: 19,
      rearWidthMm: 275, rearAspect: 40, rearRimIn: 19,
    },
    massKg: 1625,
    frontWeightFrac: 0.54,
    wheelbaseM: 2.72,
    frontTrackM: 1.59,
    rearTrackM: 1.63,
    lengthM: 4.788,
    widthM: 1.915,
    cdA: 0.735,
    grip: 0.98,
    speedLimiterKmh: 233,
    turbo: { spoolTimeS: 0.7, maxBoost: 0.45 },
    benchmarks: { zeroTo60Mph: 5, topSpeedKmh: 233 },
    driveLayout: 'RWD',
    color: 0x91a36c,
    paintSwatches: [0x91a36c, 0xf0f0ec, 0x161a21, 0x9b2632, 0x32527c, 0xb5a77c],
    sound: {
      popRpmMin: 3500, popCount: [2, 5], popIntervalMs: [60, 150], popIntensity: 0.5,
      crackFreqHz: 2000, thumpFreqHz: 100, bodyFreqHz: 220, shiftBang: 0.3,
      limiterBurble: 0.4, flameSize: 0.2, turboFlutter: 0.8, whistleGain: 0.5,
      harmonicWeights: [1, 0.72, 0.43, 0.24], lowpassHz: 3000, highpassHz: 45,
      peakingHz: 190, peakingGainDb: 3, idleRoughness: 0.15, intakeNoiseLevel: 0.22,
      transmissionWhine: 0,
    },
    sourceNotes: {
      id: verified(userBrief),
      name: verified(userBrief),
      engineDesc: verified('Ford Mustang EcoBoost High Performance Package 2.3 L turbo-four.'),
      cylinders: verified(userBrief),
      aspiration: verified(userBrief),
      peakPowerHp: estimate('330 hp @ 5,500 rpm supplied as an estimate; not confirmed from a primary source.'),
      peakPowerRpm: estimate(userBrief),
      peakTorqueNm: estimate('350 lb-ft converted to 475 Nm, with rpm supplied as an estimate; not independently confirmed.'),
      torqueRpmLow: estimate(userBrief),
      torqueRpmHigh: estimate('A single-rpm torque peak is an approximation for the estimated torque band.'),
      redline: verified('Ford technical specification notes 6,800 rpm intermittent and 6,500 rpm continuous; https://media.ford.com/content/dam/fordmedia/North%20America/US/product/2021/mustang/2021-Mustang-Tech-Specs.pdf'),
      idleRpm: estimate('No manufacturer idle speed found; value supplied in the request.'),
      gearRatios: estimate('Getrag ratios supplied in the request from a 2020 EcoBoost listing; not rechecked against a Ford primary spec.'),
      finalDrive: verified('Ford technical specification for Performance Package; source URL noted with the redline.'),
      transmission: estimate('Six-speed manual confirmed by the supplied data; shift time is not applicable to clutch shifts.'),
      tire: estimate('Sizes supplied in the request; not independently verified.'),
      massKg: estimate('Curb mass supplied from approximate EcoBoost trim range in the request.'),
      frontWeightFrac: estimate(userBrief),
      wheelbaseM: verified(userBrief),
      frontTrackM: estimate('Approximate track widths used to place the procedural wheels.'),
      rearTrackM: estimate('Approximate track widths used to place the procedural wheels.'),
      lengthM: verified(userBrief),
      widthM: verified(userBrief),
      cdA: estimate('Cd 0.35 and frontal area 2.1 m2 supplied in the request.'),
      grip: estimate(userBrief),
      speedLimiterKmh: verified('233 km/h (145 mph) limiter supplied in the request.'),
      turbo: estimate('0.7 s spool and 0.45 normalized maximum boost are gameplay estimates.'),
      benchmarks: estimate('0-60 mph 4.8-5.2 s supplied as an estimate; simulation reference uses the midpoint.'),
      driveLayout: verified('Rear-wheel drive, as specified for all four cars in the request.'),
      color: estimate('Distinct illustrative paint color for the game.'),
      paintSwatches: estimate('Six cosmetic paint choices; first swatch matches the factory-style default color.'),
      sound: estimate('Procedural exhaust and engine-character tuning values supplied by the v1.3 request/gameplay design.'),
    },
  },
];

export const CUSTOM_VEHICLE_ID = 'custom';

export function getCarPreset(id: string): CarSpec | undefined {
  return CAR_PRESETS.find((preset) => preset.id === id);
}

export function driveWheelRadiusM(tire: TireSpec): number {
  return (tire.rearWidthMm * tire.rearAspect / 100 + tire.rearRimIn * 25.4 / 2) / 1000;
}
