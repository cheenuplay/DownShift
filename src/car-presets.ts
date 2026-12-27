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
  driveLayout: 'RWD' | 'AWD';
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
    transmission: { kind: 'manual', shiftTimeMs: 0 },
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
      transmission: estimate('Manual in-game controls are requested; the real-world C8 Z06 uses an 8-speed dual-clutch transmission.'),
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
    transmission: { kind: 'manual', shiftTimeMs: 0 },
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
      transmission: estimate('Manual in-game controls are requested; the real-world M4 Competition uses an 8-speed automatic.'),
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
  {
    id: 'porsche-911-gt3',
    name: 'Porsche 911 GT3 (992, 6MT)',
    engineDesc: '4.0 L naturally aspirated flat-6',
    cylinders: 6,
    aspiration: 'na',
    peakPowerHp: 502,
    peakPowerRpm: 8400,
    peakTorqueNm: 470,
    torqueRpmLow: 6100,
    torqueRpmHigh: 6100,
    redline: 9000,
    idleRpm: 950,
    gearRatios: [3.75, 2.38, 1.72, 1.34, 1.11, 0.91],
    finalDrive: 3.97,
    transmission: { kind: 'manual', shiftTimeMs: 0 },
    tire: {
      frontWidthMm: 255, frontAspect: 35, frontRimIn: 20,
      rearWidthMm: 315, rearAspect: 30, rearRimIn: 21,
    },
    massKg: 1418,
    frontWeightFrac: 0.39,
    wheelbaseM: 2.457,
    frontTrackM: 1.601,
    rearTrackM: 1.553,
    lengthM: 4.573,
    widthM: 1.852,
    cdA: 0.68,
    grip: 1.24,
    benchmarks: { zeroTo60Mph: 3.7, zeroTo100Kmh: 3.9, topSpeedKmh: 320 },
    driveLayout: 'RWD',
    color: 0x3b86d1,
    paintSwatches: [0x3b86d1, 0xf2eee3, 0x16191e, 0xd8b136, 0x9b2430, 0x7f8885],
    sound: {
      popRpmMin: 4800, popCount: [3, 8], popIntervalMs: [35, 95], popIntensity: 0.9,
      crackFreqHz: 3900, thumpFreqHz: 110, bodyFreqHz: 380, shiftBang: 0.65,
      limiterBurble: 0.85, flameSize: 0.45, whistleGain: 0,
      harmonicWeights: [1, 0.88, 0.72, 0.5], lowpassHz: 6800, highpassHz: 140,
      peakingHz: 2200, peakingGainDb: 5, idleRoughness: 0.05, intakeNoiseLevel: 0.28,
      transmissionWhine: 0.48,
    },
    sourceNotes: {
      id: estimate('Added in DownShift Overhaul update.'),
      name: estimate('Porsche 911 GT3 (992) 6-speed GT Sport manual designation.'),
      engineDesc: estimate('4.0 L flat-six naturally aspirated motorsport engine.'),
      cylinders: estimate('Flat-six boxer layout.'),
      aspiration: estimate('Naturally aspirated high-revving engine.'),
      peakPowerHp: estimate('502 hp (US) / 510 PS (EU) at 8,400 rpm.'),
      peakPowerRpm: estimate('8,400 rpm peak power.'),
      peakTorqueNm: estimate('470 Nm at 6,100 rpm.'),
      torqueRpmLow: estimate('Peak torque anchor approximation.'),
      torqueRpmHigh: estimate('Peak torque anchor approximation.'),
      redline: estimate('9,000 rpm redline.'),
      idleRpm: estimate('Approximate idle speed.'),
      gearRatios: estimate('Approximate 6-speed GT Sport manual ratios.'),
      finalDrive: estimate('Approximate final drive ratio.'),
      transmission: estimate('Manual 6-speed GT Sport transmission.'),
      tire: estimate('255/35ZR20 front, 315/30ZR21 rear.'),
      massKg: estimate('1,418 kg DIN curb weight (manual).'),
      frontWeightFrac: estimate('Rear-engine weight distribution ~39/61.'),
      wheelbaseM: estimate('2,457 mm wheelbase.'),
      frontTrackM: estimate('Approximate front track width.'),
      rearTrackM: estimate('Approximate rear track width.'),
      lengthM: estimate('4,573 mm length.'),
      widthM: estimate('1,852 mm body width.'),
      cdA: estimate('High-downforce GT3 aero drag estimate.'),
      grip: estimate('Track-compound tire grip estimate.'),
      speedLimiterKmh: estimate('No electronic limiter modeled.'),
      turbo: verified('Not applicable: naturally aspirated.'),
      benchmarks: estimate('3.7 s 0-60 mph, 3.9 s 0-100 km/h, 320 km/h top speed.'),
      driveLayout: verified('Rear-wheel drive.'),
      color: estimate('Shark Blue inspired default paint.'),
      paintSwatches: estimate('Six cosmetic paint choices.'),
      sound: estimate('High-pitched flat-six howling procedural sound profile.'),
    },
  },
  {
    id: 'mazda-mx5-nd',
    name: 'Mazda MX-5 Miata ND2 (6MT)',
    engineDesc: '2.0 L Skyactiv-G inline-4',
    cylinders: 4,
    aspiration: 'na',
    peakPowerHp: 181,
    peakPowerRpm: 7000,
    peakTorqueNm: 205,
    torqueRpmLow: 4000,
    torqueRpmHigh: 4000,
    redline: 7500,
    idleRpm: 700,
    gearRatios: [5.087, 2.991, 2.035, 1.594, 1.286, 1.0],
    finalDrive: 2.866,
    transmission: { kind: 'manual', shiftTimeMs: 0 },
    tire: {
      frontWidthMm: 205, frontAspect: 45, frontRimIn: 17,
      rearWidthMm: 205, rearAspect: 45, rearRimIn: 17,
    },
    massKg: 1060,
    frontWeightFrac: 0.52,
    wheelbaseM: 2.31,
    frontTrackM: 1.495,
    rearTrackM: 1.505,
    lengthM: 3.915,
    widthM: 1.735,
    cdA: 0.62,
    grip: 0.96,
    benchmarks: { zeroTo60Mph: 5.7, zeroTo100Kmh: 6.5, topSpeedKmh: 219 },
    driveLayout: 'RWD',
    color: 0xc22b38,
    paintSwatches: [0xc22b38, 0xf2eee3, 0x1b2026, 0x35588a, 0x7b8685, 0x627a57],
    sound: {
      popRpmMin: 4200, popCount: [1, 4], popIntervalMs: [55, 120], popIntensity: 0.35,
      crackFreqHz: 2400, thumpFreqHz: 95, bodyFreqHz: 290, shiftBang: 0.15,
      limiterBurble: 0.35, flameSize: 0.12, whistleGain: 0,
      harmonicWeights: [1, 0.55, 0.32, 0.16], lowpassHz: 3500, highpassHz: 80,
      peakingHz: 620, peakingGainDb: 2.5, idleRoughness: 0.06, intakeNoiseLevel: 0.24,
      transmissionWhine: 0.12,
    },
    sourceNotes: {
      id: estimate('Added in DownShift Overhaul update.'),
      name: estimate('Mazda MX-5 Miata ND2 (2.0 L) 6-speed manual.'),
      engineDesc: estimate('Lightweight rev-happy 2.0 L naturally aspirated inline-4.'),
      cylinders: estimate('Inline-4.'),
      aspiration: estimate('Naturally aspirated.'),
      peakPowerHp: estimate('181 hp at 7,000 rpm.'),
      peakPowerRpm: estimate('7,000 rpm peak power.'),
      peakTorqueNm: estimate('205 Nm at 4,000 rpm.'),
      torqueRpmLow: estimate('Peak torque anchor approximation.'),
      torqueRpmHigh: estimate('Peak torque anchor approximation.'),
      redline: estimate('7,500 rpm redline.'),
      idleRpm: estimate('Approximate idle speed.'),
      gearRatios: estimate('Approximate ND 6-speed manual gear ratios.'),
      finalDrive: estimate('2.866 final drive.'),
      transmission: estimate('6-speed short-throw manual.'),
      tire: estimate('205/45R17 square fitment.'),
      massKg: estimate('1,060 kg lightweight roadster curb mass.'),
      frontWeightFrac: estimate('Near 50/50 weight balance.'),
      wheelbaseM: estimate('2,310 mm compact wheelbase.'),
      frontTrackM: estimate('Approximate front track width.'),
      rearTrackM: estimate('Approximate rear track width.'),
      lengthM: estimate('3,915 mm length.'),
      widthM: estimate('1,735 mm width.'),
      cdA: estimate('Small frontal area estimate.'),
      grip: estimate('Playful street tire grip estimate.'),
      speedLimiterKmh: estimate('No electronic limiter modeled.'),
      turbo: verified('Not applicable: naturally aspirated.'),
      benchmarks: estimate('5.7 s 0-60 mph, 6.5 s 0-100 km/h, 219 km/h top speed.'),
      driveLayout: verified('Rear-wheel drive.'),
      color: estimate('Soul Red Crystal inspired default paint.'),
      paintSwatches: estimate('Six cosmetic paint choices.'),
      sound: estimate('Crisp four-cylinder induction note.'),
    },
  },
  {
    id: 'tesla-model-s-plaid',
    name: 'Tesla Model S Plaid (EV · R/N/F)',
    engineDesc: 'Tri-motor electric AWD (no gearbox)',
    cylinders: 4,
    aspiration: 'na',
    peakPowerHp: 1020,
    peakPowerRpm: 12000,
    peakTorqueNm: 1420,
    torqueRpmLow: 100,
    torqueRpmHigh: 5000,
    redline: 18000,
    idleRpm: 100,
    gearRatios: [1.0],
    finalDrive: 7.35,
    transmission: { kind: 'auto', shiftTimeMs: 0 },
    tire: {
      frontWidthMm: 265, frontAspect: 35, frontRimIn: 21,
      rearWidthMm: 295, rearAspect: 30, rearRimIn: 21,
    },
    massKg: 2162,
    frontWeightFrac: 0.49,
    wheelbaseM: 2.96,
    frontTrackM: 1.66,
    rearTrackM: 1.66,
    lengthM: 4.97,
    widthM: 1.964,
    cdA: 0.49,
    grip: 1.32,
    speedLimiterKmh: 322,
    benchmarks: { zeroTo60Mph: 1.99, zeroTo100Kmh: 2.1, topSpeedKmh: 322 },
    driveLayout: 'AWD',
    color: 0xf2f4f5,
    paintSwatches: [0xf2f4f5, 0x16191e, 0xa11a26, 0x20477a, 0x5c6268, 0x4b6a58],
    sound: {
      popRpmMin: 99999, popCount: [0, 0], popIntervalMs: [100, 200], popIntensity: 0,
      crackFreqHz: 2400, thumpFreqHz: 60, bodyFreqHz: 520, shiftBang: 0,
      limiterBurble: 0, flameSize: 0, whistleGain: 0.85,
      harmonicWeights: [0.35, 0.25, 0.55, 0.3], lowpassHz: 7500, highpassHz: 420,
      peakingHz: 2200, peakingGainDb: 5, idleRoughness: 0, intakeNoiseLevel: 0.05,
      transmissionWhine: 0.95,
    },
    sourceNotes: {
      id: estimate('Easter-egg EV sedan added in DownShift.'),
      name: verified('Tesla Model S Plaid (tri-motor AWD, single-speed R/N/F).'),
      engineDesc: verified('Tri-motor carbon-sleeved electric powertrain.'),
      cylinders: estimate('Placeholder value for legacy audio synthesis scaling.'),
      aspiration: verified('Not applicable: battery electric vehicle.'),
      peakPowerHp: verified('1,020 hp peak system output.'),
      peakPowerRpm: estimate('Representative peak-power rotor RPM.'),
      peakTorqueNm: estimate('Approximate combined wheel-equivalent motor torque rating.'),
      torqueRpmLow: estimate('Instant torque from standstill.'),
      torqueRpmHigh: estimate('Constant-torque region before power taper.'),
      redline: estimate('Approximate 18,000 rpm carbon-sleeved rotor limit.'),
      idleRpm: estimate('Minimal idle proxy for EV drivetrain simulation.'),
      gearRatios: verified('Single-speed direct-drive reduction gear (F forward, N neutral, R reverse).'),
      finalDrive: estimate('Reduction ratio tuned for ~322 km/h top speed.'),
      transmission: verified('Single-speed automatic (no clutch, no manual shifting).'),
      tire: verified('21-inch Arachnid staggered tire specification.'),
      massKg: verified('~2,162 kg curb mass.'),
      frontWeightFrac: estimate('Near 49/51 low-CG battery pack balance.'),
      wheelbaseM: verified('2,960 mm wheelbase.'),
      frontTrackM: estimate('Approximate track width.'),
      rearTrackM: estimate('Approximate track width.'),
      lengthM: verified('4,970 mm overall length.'),
      widthM: verified('1,964 mm body width.'),
      cdA: estimate('Cd ~0.208 * frontal area ~2.35 m².'),
      grip: estimate('AWD tri-motor launch traction estimate.'),
      speedLimiterKmh: verified('322 km/h (200 mph) rated top speed.'),
      turbo: verified('Not applicable: electric vehicle.'),
      benchmarks: verified('Claimed 0-60 mph 1.99 s, 0-100 km/h 2.1 s, 322 km/h top speed.'),
      driveLayout: verified('All-wheel drive.'),
      color: estimate('Pearl White Multi-Coat default finish.'),
      paintSwatches: estimate('Six Tesla-inspired paint choices.'),
      sound: estimate('High-pitched electric inverter whine profile.'),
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
