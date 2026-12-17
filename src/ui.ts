import { type CarStats, Drivetrain } from './drivetrain';
import { ClutchPedal } from './clutch-pedal';
import { type EngineSoundMode } from './audio';
import { steeringFromButtons } from './player';
import {
  CAR_PRESETS,
  CUSTOM_VEHICLE_ID,
  getCarPreset,
  type CarSpec,
  type CarSpecFields,
} from './car-presets';
import {
  type HeadlessSummary,
  calculateCarSummary,
  calculatePresetSummary,
  gearSpeedAtRedline,
  presetGearSpeedAtRedline,
} from './vehicle-dynamics';

type BindingAction =
  | 'throttle' | 'brake' | 'steerLeft' | 'steerRight' | 'clutch'
  | 'shiftUp' | 'shiftDown' | 'camera' | 'mute' | 'pause';
type CameraMode = 'chase' | 'hood';
type VolumeChannel = 'master' | 'engine' | 'effects';
const SETTINGS_STORAGE_KEY = 'gearUpDownShiftSettings';
const VEHICLE_STORAGE_KEY = 'gearUpDownShiftVehicle';
const PAINT_STORAGE_KEY = 'gearUpDownShiftPaints';
const CUSTOM_PAINT_SWATCHES = [0xe4a544, 0xf2eee3, 0x202329, 0x2868a8, 0xaa2635, 0x879a90] as const;

interface SavedSettings {
  invertSteering: boolean;
  steeringSensitivity: number;
  steeringCapEnabled: boolean;
  steeringCapPercent: number;
  engineSound: EngineSoundMode;
  exhaustIntensity: number;
  abs: boolean;
  billboards: boolean;
}

const savedSettings: SavedSettings = {
  invertSteering: false,
  steeringSensitivity: 1,
  steeringCapEnabled: true,
  steeringCapPercent: 90,
  engineSound: 'realistic',
  exhaustIntensity: 1,
  abs: true,
  billboards: true,
};

const DEFAULT_KEY_BINDINGS: Record<BindingAction, string[]> = {
  throttle: ['w', 'ArrowUp'],
  brake: ['s', 'ArrowDown'],
  steerLeft: ['a', 'ArrowLeft'],
  steerRight: ['d', 'ArrowRight'],
  clutch: [' '],
  shiftUp: ['e'],
  shiftDown: ['q'],
  camera: ['c'],
  mute: ['m'],
  pause: ['Escape', 'p'],
};

export const KEY_BINDINGS: Record<BindingAction, string[]> = structuredClone(DEFAULT_KEY_BINDINGS);

function isBindingAction(value: string | undefined): value is BindingAction {
  return value !== undefined && Object.hasOwn(DEFAULT_KEY_BINDINGS, value);
}

function normalizeKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

function loadBindings(): void {
  try {
    const saved = localStorage.getItem('gearUpDownShiftKeys');
    if (!saved) return;
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== 'object' || parsed === null) return;
    for (const action of Object.keys(DEFAULT_KEY_BINDINGS)) {
      if (!isBindingAction(action)) continue;
      const value = (parsed as Record<string, unknown>)[action];
      if (Array.isArray(value) && value.every((key): key is string => typeof key === 'string')) {
        KEY_BINDINGS[action] = value.map(normalizeKey);
      }
    }
  } catch (error) {
    console.error('Unable to load saved key bindings:', error);
  }
}

function loadSettings(): void {
  try {
    const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!saved) return;
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== 'object' || parsed === null) return;
    const values = parsed as Record<string, unknown>;
    if (typeof values.invertSteering === 'boolean') savedSettings.invertSteering = values.invertSteering;
    if (typeof values.steeringCapEnabled === 'boolean') {
      savedSettings.steeringCapEnabled = values.steeringCapEnabled;
    }
    if (
      typeof values.steeringCapPercent === 'number' &&
      Number.isFinite(values.steeringCapPercent) &&
      values.steeringCapPercent >= 35 &&
      values.steeringCapPercent <= 90
    ) {
      savedSettings.steeringCapPercent = values.steeringCapPercent;
    }
    if (
      typeof values.steeringSensitivity === 'number' &&
      Number.isFinite(values.steeringSensitivity) &&
      values.steeringSensitivity >= 0.5 &&
      values.steeringSensitivity <= 2
    ) {
      savedSettings.steeringSensitivity = values.steeringSensitivity;
    }
    if (values.engineSound === 'realistic' || values.engineSound === 'classic') {
      savedSettings.engineSound = values.engineSound;
    }
    if (
      typeof values.exhaustIntensity === 'number' &&
      Number.isFinite(values.exhaustIntensity) &&
      values.exhaustIntensity >= 0 &&
      values.exhaustIntensity <= 1.6
    ) {
      savedSettings.exhaustIntensity = values.exhaustIntensity;
    }
    if (typeof values.abs === 'boolean') savedSettings.abs = values.abs;
    if (typeof values.billboards === 'boolean') savedSettings.billboards = values.billboards;
  } catch (error) {
    console.error('Unable to load saved settings:', error);
  }
}

function saveSettings(): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(savedSettings));
  } catch (error) {
    console.error('Unable to save settings:', error);
  }
}

function saveBindings(): void {
  try {
    localStorage.setItem('gearUpDownShiftKeys', JSON.stringify(KEY_BINDINGS));
  } catch (error) {
    console.error('Unable to save key bindings:', error);
  }
}

function loadPaintColors(): Record<string, number> {
  try {
    const saved = localStorage.getItem(PAINT_STORAGE_KEY);
    if (!saved) return {};
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const colors: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        (key === 'custom' || /^[a-z0-9-]+$/.test(key)) &&
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0 &&
        value <= 0xffffff
      ) colors[key] = value;
    }
    return colors;
  } catch (error) {
    console.error('Unable to load saved paint colors:', error);
    return {};
  }
}

function savePaintColors(colors: Record<string, number>): void {
  try {
    localStorage.setItem(PAINT_STORAGE_KEY, JSON.stringify(colors));
  } catch (error) {
    console.error('Unable to save paint colors:', error);
  }
}

function displayKey(key: string): string {
  if (key === ' ') return 'Space';
  if (key === 'Escape') return 'Esc';
  if (key.startsWith('Arrow')) return key.slice(5);
  return key.toUpperCase();
}

loadBindings();
loadSettings();

export interface Controls {
  throttle: boolean;
  brake: boolean;
  steer: number;
  clutch: boolean;
  clutchPedal: number;
}

export interface UiActions {
  start(seed: string): string;
  menu(): void;
  pause(): void;
  resume(): void;
  restart(): void;
  quit(): void;
  setCameraMode(mode: CameraMode): void;
  toggleMute(): void;
  setVolume(channel: VolumeChannel, value: number): void;
  setSteeringSettings(
    invert: boolean,
    sensitivity: number,
    capEnabled: boolean,
    capPercent: number,
  ): void;
  setEngineSound(mode: EngineSoundMode): void;
  setExhaustIntensity(value: number): void;
  trafficDensity(value: number): void;
  oncomingDensity(value: number): void;
  clutchAssist(enabled: boolean): void;
  setAbs(enabled: boolean): void;
  setBillboards(enabled: boolean): void;
  setVehicle(preset: CarSpec | null, color: number): void;
}

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing UI element: #${id}`);
  return element as T;
};

const controls: Controls = { throttle: false, brake: false, steer: 0, clutch: false, clutchPedal: 0 };
const heldKeys = new Set<string>();
const heldPointers = new Map<number, string>();
const clutchPedal = new ClutchPedal();
let shiftHandler: ((direction: 1 | -1) => void) | null = null;
let messageTimeout: number | undefined;
let messageDeadline = 0;
let messageRemaining = 1900;
let messageTimerPaused = false;
let inputEnabled = false;

export function getControls(): Controls {
  return controls;
}

function scheduleMessageTimeout(): void {
  if (messageTimerPaused) return;
  messageDeadline = Date.now() + messageRemaining;
  messageTimeout = window.setTimeout(() => {
    $('message').classList.remove('visible');
    messageTimeout = undefined;
    messageRemaining = 1900;
  }, messageRemaining);
}

function pauseMessageTimer(paused: boolean): void {
  if (paused === messageTimerPaused) return;
  messageTimerPaused = paused;
  if (paused && messageTimeout !== undefined) {
    window.clearTimeout(messageTimeout);
    messageTimeout = undefined;
    messageRemaining = Math.max(0, messageDeadline - Date.now());
  } else if (!paused && $('message').classList.contains('visible')) {
    scheduleMessageTimeout();
  }
}

export function showMessage(message: string): void {
  const output = $('message');
  output.textContent = message;
  output.classList.add('visible');
  if (messageTimeout !== undefined) window.clearTimeout(messageTimeout);
  messageRemaining = 1900;
  scheduleMessageTimeout();
}

export function initializeUi(
  drivetrain: Drivetrain,
  actions: UiActions,
): void {
  const setup = $('setup');
  const menu = $('menu');
  const seed = $('road-seed') as HTMLInputElement;
  const vehicleSelect = $('vehicle-select') as HTMLSelectElement;
  const paintSwatches = $('paint-swatches');
  const customPaint = $('custom-paint') as HTMLInputElement;
  const savedPaintColors = loadPaintColors();
  const customControls = $('custom-controls');
  const customEngineSetting = $('custom-engine-setting');
  const presetCard = $('preset-card');
  const presetSources = $('preset-sources');
  const pauseOverlay = $('pause-overlay');
  const pauseMenuPanel = $('pause-menu-panel');
  const settingsPanel = $('settings-panel');
  const cameraMode = $('camera-mode') as HTMLSelectElement;
  const steeringInvert = $('invert-steering') as HTMLInputElement;
  const steeringSensitivity = $('steering-sensitivity') as HTMLInputElement;
  const steeringSensitivityOutput = $('steering-sensitivity-value');
  const steeringCapEnabled = $('steering-cap-enabled') as HTMLInputElement;
  const steeringCap = $('steering-cap') as HTMLInputElement;
  const steeringCapOutput = $('steering-cap-value');
  const engineSound = $('engine-sound') as HTMLSelectElement;
  const exhaustInputs = [
    $('setup-exhaust-intensity') as HTMLInputElement,
    $('pause-exhaust-intensity') as HTMLInputElement,
  ];
  const exhaustOutputs = [
    $('setup-exhaust-intensity-value'),
    $('pause-exhaust-intensity-value'),
  ];
  const absEnabled = $('abs-enabled') as HTMLInputElement;
  const billboardsEnabled = $('billboards-enabled') as HTMLInputElement;
  const releaseInputs = [
    $('clutch-release') as HTMLInputElement,
    $('pause-clutch-release') as HTMLInputElement,
  ];
  const releaseOutputs = [$('clutch-release-value'), $('pause-clutch-release-value')];
  shiftHandler = (direction) => drivetrain.shift(direction, controls.clutch);

  const updateClutchRelease = (value: string): void => {
    const seconds = Number(value);
    clutchPedal.releaseTime = seconds;
    for (let i = 0; i < releaseInputs.length; i += 1) {
      releaseInputs[i].value = seconds.toString();
      releaseOutputs[i].textContent = `${seconds.toFixed(2)} s`;
    }
  };
  const clearControls = (): void => {
    heldKeys.clear();
    heldPointers.clear();
    controls.throttle = false;
    controls.brake = false;
    controls.steer = 0;
    controls.clutch = false;
    clutchPedal.setHeld(false);
  };
  const openPause = (): void => {
    if (!inputEnabled) return;
    inputEnabled = false;
    clearControls();
    $('touch-controls').classList.remove('active');
    pauseMenuPanel.classList.remove('hidden');
    settingsPanel.classList.add('hidden');
    pauseOverlay.classList.remove('hidden');
    pauseMessageTimer(true);
    actions.pause();
  };
  const closePause = (): void => {
    pauseOverlay.classList.add('hidden');
    inputEnabled = true;
    $('touch-controls').classList.add('active');
    pauseMessageTimer(false);
    actions.resume();
  };
  const quitToSetup = (): void => {
    pauseOverlay.classList.add('hidden');
    settingsPanel.classList.add('hidden');
    setup.classList.remove('hidden');
    $('hud').classList.remove('active');
    $('touch-controls').classList.remove('active');
    inputEnabled = false;
    pauseMessageTimer(false);
    actions.quit();
  };

  const statsInput = {
    hp: $('power') as HTMLInputElement,
    massKg: $('weight') as HTMLInputElement,
    redline: $('redline') as HTMLInputElement,
    gearing: $('gearing') as HTMLInputElement,
    grip: $('grip') as HTMLInputElement,
  };
  const engineType = $('engine-type') as HTMLSelectElement;
  const copyPreset = $('copy-preset') as HTMLButtonElement;
  const selectedVehicleId = (): string => vehicleSelect.value;
  const paintKey = (preset: CarSpec | null): string => preset?.id ?? 'custom';
  const currentPaint = (preset: CarSpec | null): number =>
    savedPaintColors[paintKey(preset)] ?? preset?.color ?? CUSTOM_PAINT_SWATCHES[0];
  const renderPaintOptions = (preset: CarSpec | null): number => {
    const color = currentPaint(preset);
    const swatches = preset?.paintSwatches ?? CUSTOM_PAINT_SWATCHES;
    paintSwatches.replaceChildren();
    swatches.forEach((swatch, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'paint-swatch';
      button.dataset.paint = swatch.toString(16).padStart(6, '0');
      button.style.backgroundColor = `#${button.dataset.paint}`;
      button.setAttribute('aria-label', `Paint swatch ${index + 1}`);
      button.setAttribute('aria-pressed', String(swatch === color));
      paintSwatches.append(button);
    });
    customPaint.value = `#${color.toString(16).padStart(6, '0')}`;
    return color;
  };
  vehicleSelect.replaceChildren();
  const customOption = document.createElement('option');
  customOption.value = CUSTOM_VEHICLE_ID;
  customOption.textContent = 'Custom build';
  vehicleSelect.append(customOption);
  for (const preset of CAR_PRESETS) {
    const option = document.createElement('option');
    option.value = preset.id;
    option.textContent = preset.name;
    vehicleSelect.append(option);
  }
  try {
    const savedVehicle = localStorage.getItem(VEHICLE_STORAGE_KEY);
    if (
      savedVehicle !== null &&
      (savedVehicle === CUSTOM_VEHICLE_ID || getCarPreset(savedVehicle) !== undefined)
    ) {
      vehicleSelect.value = savedVehicle;
    }
  } catch (error) {
    console.error('Unable to load saved vehicle:', error);
  }
  const outputs: Record<keyof typeof statsInput, HTMLElement> = {
    hp: $('power-value'),
    massKg: $('weight-value'),
    redline: $('redline-value'),
    gearing: $('gearing-value'),
    grip: $('grip-value'),
  };
  const outputText: Record<keyof typeof statsInput, (value: number) => string> = {
    hp: (value) => `${value} hp`,
    massKg: (value) => `${value} kg`,
    redline: (value) => `${value} rpm`,
    gearing: (value) => `${value.toFixed(2)}x`,
    grip: (value) => value.toFixed(1),
  };
  let summaryTimer = 0;
  let lastModelId: string | null | undefined;
  let lastPaintColor: number | undefined;

  const readStats = (): CarStats => {
    const preset = getCarPreset(selectedVehicleId());
    if (preset) {
      return {
        hp: preset.peakPowerHp,
        massKg: preset.massKg,
        redline: preset.redline,
        grip: preset.grip,
        engineType: preset.aspiration,
        preset,
      };
    }
    return {
      hp: Number(statsInput.hp.value),
      massKg: Number(statsInput.massKg.value),
      redline: Number(statsInput.redline.value),
      gearing: Number(statsInput.gearing.value),
      grip: Number(statsInput.grip.value),
      engineType: engineType.value === 'turbo' ? 'turbo' : 'na',
    };
  };
  const renderPresetCard = (preset: CarSpec): void => {
    $('preset-name').textContent = preset.name;
    $('preset-specs').textContent =
      `${preset.engineDesc} · ${preset.peakPowerHp} hp @ ${preset.peakPowerRpm.toLocaleString()} rpm · ` +
      `${preset.peakTorqueNm} Nm · ${preset.massKg.toLocaleString()} kg · ${preset.transmission.kind.toUpperCase()} · RWD`;
    const references = [
      preset.benchmarks.zeroTo60Mph === undefined ? '' : `0-60 mph ${preset.benchmarks.zeroTo60Mph.toFixed(1)} s`,
      preset.benchmarks.zeroTo100Kmh === undefined ? '' : `0-100 km/h ${preset.benchmarks.zeroTo100Kmh.toFixed(1)} s`,
      preset.benchmarks.topSpeedKmh === undefined ? '' : `top speed ${preset.benchmarks.topSpeedKmh} km/h`,
    ].filter(Boolean);
    $('preset-benchmarks').textContent = `Published / estimated references: ${references.join(' · ') || 'None specified'}`;
    presetSources.replaceChildren();
    for (const field of Object.keys(preset.sourceNotes) as (keyof CarSpecFields)[]) {
      const note = preset.sourceNotes[field];
      const item = document.createElement('li');
      item.textContent = `${note.source.toUpperCase()} · ${field}: ${note.note}`;
      presetSources.append(item);
    }
  };
  const updateStats = (): void => {
    const stats = readStats();
    const preset = stats.preset ?? null;
    const paintColor = renderPaintOptions(preset);
    const custom = preset === null;
    customControls.hidden = !custom;
    customEngineSetting.hidden = !custom;
    presetCard.hidden = !preset;
    copyPreset.disabled = !preset;
    if (preset) {
      renderPresetCard(preset);
    } else {
      for (const key of Object.keys(statsInput) as (keyof typeof statsInput)[]) {
        const value = stats[key];
        if (typeof value === 'number') outputs[key].textContent = outputText[key](value);
      }
    }
    drivetrain.setStats(stats);
    if (lastModelId !== (preset?.id ?? null) || lastPaintColor !== paintColor) {
      actions.setVehicle(preset, paintColor);
      lastModelId = preset?.id ?? null;
      lastPaintColor = paintColor;
    }
    $('vehicle-name').textContent = preset?.name ?? 'Custom build';
    const gearSpeeds = preset
      ? preset.gearRatios.map((_, index) => presetGearSpeedAtRedline(preset, index + 1))
      : [1, 2, 3, 4, 5, 6].map((gear) => gearSpeedAtRedline(gear, stats.gearing ?? 1));
    $('gear-speed-table').textContent = gearSpeeds
      .map((speed, index) => {
        const gear = index + 1;
        const ratioValue = preset?.gearRatios[index] ?? drivetrain.overallRatio(gear);
        const ordinal = gear === 1 ? 'st' : gear === 2 ? 'nd' : gear === 3 ? 'rd' : 'th';
        return `${gear}${ordinal} ${ratioValue.toFixed(2)}:1 · ${Math.round(speed)} km/h`;
      })
      .join(' · ');
    window.clearTimeout(summaryTimer);
    summaryTimer = window.setTimeout(() => {
      let summary: HeadlessSummary;
      let summaryZeroTo60: number | null = null;
      if (preset) {
        const presetSummary = calculatePresetSummary(preset);
        summary = presetSummary;
        summaryZeroTo60 = presetSummary.zeroTo60MphSeconds;
      } else {
        summary = calculateCarSummary(stats);
      }
      $('summary-0060').textContent = summaryZeroTo60 === null
        ? (preset?.benchmarks.zeroTo60Mph === undefined ? '—' : `${preset.benchmarks.zeroTo60Mph.toFixed(1)} s ref`)
        : `${summaryZeroTo60.toFixed(1)} s`;
      $('summary-0100').textContent = `${summary.zeroTo100Seconds.toFixed(1)} s`;
      $('summary-top').textContent = `${Math.round(summary.topSpeedKmh)} km/h`;
      $('summary-first').textContent = `${Math.round(summary.firstGearRedlineKmh)} km/h`;
      $('summary-pw').textContent = `${summary.powerToWeight.toFixed(0)} hp/t`;
      $('summary-braking').textContent = `${summary.braking100To0Metres.toFixed(1)} m`;
      $('summary-lateral').textContent = `${summary.maxLateralG.toFixed(2)} g`;
    }, 150);
  };
  vehicleSelect.addEventListener('change', () => {
    try {
      localStorage.setItem(VEHICLE_STORAGE_KEY, selectedVehicleId());
    } catch (error) {
      console.error('Unable to save selected vehicle:', error);
    }
    updateStats();
    $('start').textContent = 'Start in neutral';
  });
  paintSwatches.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const swatch = event.target.closest<HTMLButtonElement>('[data-paint]');
    if (!swatch?.dataset.paint) return;
    const color = Number.parseInt(swatch.dataset.paint, 16);
    if (!Number.isInteger(color)) return;
    savedPaintColors[paintKey(getCarPreset(selectedVehicleId()) ?? null)] = color;
    savePaintColors(savedPaintColors);
    updateStats();
  });
  customPaint.addEventListener('input', () => {
    const color = Number.parseInt(customPaint.value.slice(1), 16);
    if (!Number.isInteger(color)) return;
    savedPaintColors[paintKey(getCarPreset(selectedVehicleId()) ?? null)] = color;
    savePaintColors(savedPaintColors);
    updateStats();
  });
  copyPreset.addEventListener('click', () => {
    const preset = getCarPreset(selectedVehicleId());
    if (!preset) return;
    statsInput.hp.value = Math.min(Number(statsInput.hp.max), preset.peakPowerHp).toString();
    statsInput.massKg.value = preset.massKg.toString();
    statsInput.redline.value = preset.redline.toString();
    statsInput.gearing.value = '1';
    statsInput.grip.value = preset.grip.toString();
    engineType.value = preset.aspiration;
    vehicleSelect.value = CUSTOM_VEHICLE_ID;
    try {
      localStorage.setItem(VEHICLE_STORAGE_KEY, CUSTOM_VEHICLE_ID);
    } catch (error) {
      console.error('Unable to save selected vehicle:', error);
    }
    updateStats();
  });
  for (const input of Object.values(statsInput)) input.addEventListener('input', updateStats);
  engineType.addEventListener('change', updateStats);
  updateStats();
  $('start').textContent = 'Start in neutral';

  const density = $('density') as HTMLInputElement;
  const densityOutput = $('density-value');
  density.addEventListener('input', () => {
    densityOutput.textContent = density.value;
    actions.trafficDensity(Number(density.value));
  });
  const oncoming = $('oncoming-density') as HTMLInputElement;
  const oncomingOutput = $('oncoming-density-value');
  oncoming.addEventListener('input', () => {
    oncomingOutput.textContent = oncoming.value;
    actions.oncomingDensity(Number(oncoming.value));
  });
  const assist = $('assist') as HTMLInputElement;
  assist.addEventListener('change', () => {
    drivetrain.clutchAssist = assist.checked;
    actions.clutchAssist(assist.checked);
  });
  for (const input of releaseInputs) {
    input.addEventListener('input', () => updateClutchRelease(input.value));
  }
  $('start').addEventListener('click', () => {
    setup.classList.add('hidden');
    $('hud').classList.add('active');
    $('touch-controls').classList.add('active');
    inputEnabled = true;
    seed.value = actions.start(seed.value.trim());
  });
  menu.addEventListener('click', () => {
    clearControls();
    setup.classList.remove('hidden');
    $('hud').classList.remove('active');
    $('touch-controls').classList.remove('active');
    inputEnabled = false;
    actions.menu();
  });
  $('pause').addEventListener('click', openPause);
  $('touch-pause').addEventListener('click', openPause);
  $('resume-game').addEventListener('click', closePause);
  $('restart-game').addEventListener('click', () => {
    pauseOverlay.classList.add('hidden');
    inputEnabled = true;
    $('touch-controls').classList.add('active');
    clearControls();
    pauseMessageTimer(false);
    actions.restart();
  });
  $('open-settings').addEventListener('click', () => {
    pauseMenuPanel.classList.add('hidden');
    settingsPanel.classList.remove('hidden');
  });
  $('settings-back').addEventListener('click', () => {
    settingsPanel.classList.add('hidden');
    pauseMenuPanel.classList.remove('hidden');
  });
  $('quit-to-setup').addEventListener('click', quitToSetup);
  cameraMode.addEventListener('change', () => {
    actions.setCameraMode(cameraMode.value === 'hood' ? 'hood' : 'chase');
  });
  for (const channel of ['master', 'engine', 'effects'] as const) {
    const slider = $(`${channel}-volume`) as HTMLInputElement;
    const output = $(`${channel}-volume-value`);
    slider.addEventListener('input', () => {
      const value = Number(slider.value);
      output.textContent = `${Math.round(value * 100)}%`;
      actions.setVolume(channel, value);
    });
  }
  steeringInvert.checked = savedSettings.invertSteering;
  steeringSensitivity.value = savedSettings.steeringSensitivity.toString();
  steeringSensitivityOutput.textContent = `${savedSettings.steeringSensitivity.toFixed(1)}x`;
  steeringCapEnabled.checked = savedSettings.steeringCapEnabled;
  steeringCap.value = savedSettings.steeringCapPercent.toString();
  steeringCap.disabled = !savedSettings.steeringCapEnabled;
  steeringCapOutput.textContent = `${savedSettings.steeringCapPercent}%`;
  engineSound.value = savedSettings.engineSound;
  for (let index = 0; index < exhaustInputs.length; index += 1) {
    const input = exhaustInputs[index];
    const output = exhaustOutputs[index];
    if (!input || !output) continue;
    input.value = savedSettings.exhaustIntensity.toString();
    output.textContent = `${Math.round(savedSettings.exhaustIntensity * 100)}%`;
  }
  absEnabled.checked = savedSettings.abs;
  billboardsEnabled.checked = savedSettings.billboards;
  const updateSteeringSettings = (): void => {
    savedSettings.invertSteering = steeringInvert.checked;
    savedSettings.steeringSensitivity = Number(steeringSensitivity.value);
    savedSettings.steeringCapEnabled = steeringCapEnabled.checked;
    savedSettings.steeringCapPercent = Number(steeringCap.value);
    steeringCap.disabled = !savedSettings.steeringCapEnabled;
    steeringSensitivityOutput.textContent = `${savedSettings.steeringSensitivity.toFixed(1)}x`;
    steeringCapOutput.textContent = `${savedSettings.steeringCapPercent}%`;
    saveSettings();
    actions.setSteeringSettings(
      savedSettings.invertSteering,
      savedSettings.steeringSensitivity,
      savedSettings.steeringCapEnabled,
      savedSettings.steeringCapPercent,
    );
  };
  steeringInvert.addEventListener('change', updateSteeringSettings);
  steeringSensitivity.addEventListener('input', updateSteeringSettings);
  steeringCapEnabled.addEventListener('change', updateSteeringSettings);
  steeringCap.addEventListener('input', updateSteeringSettings);
  const updateExhaustIntensity = (value: string): void => {
    savedSettings.exhaustIntensity = Math.max(0, Math.min(1.6, Number(value)));
    for (let index = 0; index < exhaustInputs.length; index += 1) {
      const input = exhaustInputs[index];
      const output = exhaustOutputs[index];
      if (!input || !output) continue;
      input.value = savedSettings.exhaustIntensity.toString();
      output.textContent = `${Math.round(savedSettings.exhaustIntensity * 100)}%`;
    }
    saveSettings();
    actions.setExhaustIntensity(savedSettings.exhaustIntensity);
  };
  for (const input of exhaustInputs) {
    input.addEventListener('input', () => updateExhaustIntensity(input.value));
  }
  engineSound.addEventListener('change', () => {
    savedSettings.engineSound = engineSound.value === 'classic' ? 'classic' : 'realistic';
    saveSettings();
    actions.setEngineSound(savedSettings.engineSound);
    drivetrain.abs = savedSettings.abs;
    actions.setAbs(savedSettings.abs);
    actions.setBillboards(savedSettings.billboards);
  });
  absEnabled.addEventListener('change', () => {
    savedSettings.abs = absEnabled.checked;
    drivetrain.abs = savedSettings.abs;
    saveSettings();
    actions.setAbs(savedSettings.abs);
  });
  billboardsEnabled.addEventListener('change', () => {
    savedSettings.billboards = billboardsEnabled.checked;
    saveSettings();
    actions.setBillboards(savedSettings.billboards);
  });
  actions.setSteeringSettings(
    savedSettings.invertSteering,
    savedSettings.steeringSensitivity,
    savedSettings.steeringCapEnabled,
    savedSettings.steeringCapPercent,
  );
  actions.setEngineSound(savedSettings.engineSound);
  document.querySelectorAll<HTMLInputElement>('[data-bind]').forEach((input) => {
    const action = input.dataset.bind;
    if (!isBindingAction(action)) return;
    input.value = KEY_BINDINGS[action].map(displayKey).join(' / ');
    input.addEventListener('focus', () => { input.value = 'Press a key'; });
    input.addEventListener('keydown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const key = normalizeKey(event.key);
      KEY_BINDINGS[action] = [key];
      input.value = displayKey(key);
      saveBindings();
      input.blur();
    });
  });

  const pressed = (action: string): boolean => {
    if (action === 'shiftUp' || action === 'shiftDown' || action === 'camera' || action === 'mute' || action === 'pause') return false;
    return heldKeys.has(action) || [...heldPointers.values()].includes(action);
  };
  const updateControls = (): void => {
    controls.throttle = pressed('throttle');
    controls.brake = pressed('brake');
    controls.steer = steeringFromButtons(pressed('steerLeft'), pressed('steerRight'));
    controls.clutch = pressed('clutch');
    clutchPedal.setHeld(controls.clutch);
  };
  const actionForKey = (key: string): BindingAction | undefined => {
    for (const [action, keys] of Object.entries(KEY_BINDINGS)) {
      if (keys.includes(key) && isBindingAction(action)) return action;
    }
    return undefined;
  };

  window.addEventListener('keydown', (event) => {
    const key = normalizeKey(event.key);
    const action = actionForKey(key);
    if (!action) return;
    if (!inputEnabled) {
      if (action === 'pause' && !event.repeat) openPause();
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(key)) event.preventDefault();
    if (action === 'pause') {
      if (inputEnabled && !event.repeat) openPause();
      return;
    }
    if (!inputEnabled) return;
    if (event.repeat && ['shiftUp', 'shiftDown', 'camera', 'mute'].includes(action)) return;
    heldKeys.add(action);
    updateControls();
    if (action === 'shiftUp') shiftHandler?.(1);
    if (action === 'shiftDown') shiftHandler?.(-1);
    if (action === 'camera') {
      cameraMode.value = cameraMode.value === 'hood' ? 'chase' : 'hood';
      actions.setCameraMode(cameraMode.value === 'hood' ? 'hood' : 'chase');
    }
    if (action === 'mute') actions.toggleMute();
  });
  window.addEventListener('keyup', (event) => {
    const key = normalizeKey(event.key);
    const action = actionForKey(key);
    if (action) heldKeys.delete(action);
    updateControls();
  });
  window.addEventListener('blur', () => {
    clearControls();
    openPause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) openPause();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-control], [data-action]').forEach((button) => {
    const control = button.dataset.control;
    const action = button.dataset.action;
    button.addEventListener('pointerdown', (event) => {
      if (!inputEnabled) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      if (action === 'pause') {
        openPause();
        return;
      }
      if (!inputEnabled) return;
      if (control) {
        heldPointers.set(event.pointerId, control);
        updateControls();
      } else if (action === 'shiftUp') shiftHandler?.(1);
      else if (action === 'shiftDown') shiftHandler?.(-1);
    });
    const release = (event: PointerEvent): void => {
      heldPointers.delete(event.pointerId);
      updateControls();
    };
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  });
}

export function updateClutchPedal(dt: number): number {
  controls.clutchPedal = clutchPedal.update(dt);
  return controls.clutchPedal;
}

export function updateHud(
  drivetrain: Drivetrain,
  input: Controls,
  distance: number,
  crashCount: number,
  passedCount: number,
): void {
  $('speed').textContent = Math.round(drivetrain.kmh).toString();
  $('gear').textContent = drivetrain.gear === 0 ? 'N' : drivetrain.gear.toString();
  $('rpm').textContent = Math.round(drivetrain.rpm).toLocaleString();
  $('tach-fill').setAttribute('style', `width:${Math.min(100, drivetrain.rpm / drivetrain.stats.redline * 100)}%`);
  $('shift-light').classList.toggle('on', drivetrain.shiftLight);
  $('clutch-indicator').textContent = `CLUTCH ${Math.round(input.clutchPedal * 100)}%`;
  $('clutch-indicator').classList.toggle('pressed', input.clutchPedal > 0.05);
  $('clutch-fill').setAttribute('style', `width:${Math.round(input.clutchPedal * 100)}%`);
  $('slip-indicator').classList.toggle('on', Math.abs(drivetrain.slipRpm) > 120);
  $('crashes').textContent = crashCount.toString();
  $('distance').textContent = distance.toFixed(1);
  $('passed').textContent = passedCount.toString();
}

export function setSetupVisibility(visible: boolean): void {
  $('setup').classList.toggle('hidden', !visible);
  $('hud').classList.toggle('active', !visible);
  $('touch-controls').classList.toggle('active', !visible);
}
