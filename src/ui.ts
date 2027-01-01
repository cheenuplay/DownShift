import { type CarStats, Drivetrain } from './drivetrain';
import { ClutchPedal } from './clutch-pedal';
import { type EngineSoundMode } from './audio';
import { steeringFromButtons } from './player';
import type { MapSettings } from './map-settings';
import {
  BIOME_LABELS,
  TIME_OF_DAY_LABELS,
  WEATHER_LABELS,
  SCENERY_DENSITY_LABELS,
  QUALITY_LABELS,
  MAP_PRESETS,
  dailySeed,
  mapGenerationSeed,
} from './map-settings';
import { encodeMapCode } from './map-code';
import { generateRoutePreview, type RoutePreviewData } from './map-preview';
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

import { Capacitor } from '@capacitor/core';
import {
  buildReceiptShareText,
  formatTimer,
  type GameMode,
  type GapEvent,
  type GappingScorer,
  type RunReceipt,
  type TrafficTier,
} from './gapping-score';

type BindingAction =
  | 'throttle' | 'brake' | 'steerLeft' | 'steerRight' | 'clutch'
  | 'shiftUp' | 'shiftDown' | 'camera' | 'mute' | 'pause' | 'handbrake' | 'engine';
export type CameraMode = 'chase' | 'hood' | 'cabin';
type VolumeChannel = 'master' | 'engine' | 'effects';
const SETTINGS_STORAGE_KEY = 'gearUpDownShiftSettingsV2';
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
  steeringCapEnabled: false,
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
  handbrake: ['h'],
  engine: ['i'],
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
  handbrake: boolean;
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
  toggleEngine(clutch: number): void;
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
  setMode(mode: GameMode): void;
  setTrafficTier(tier: TrafficTier): void;
  endRun(): void;
  clutchAssist(enabled: boolean): void;
  setAbs(enabled: boolean): void;
  setBillboards(enabled: boolean): void;
  setVehicle(preset: CarSpec | null, color: number): void;
  getMapSettings(): MapSettings;
  updateMapSettings(partial: Partial<MapSettings>): void;
  applyMapCode(code: string): boolean;
  getGripMultiplier(): number;
  updateRoutePreview(): void;
  submitFeedback(kind: 'feedback' | 'bug' | 'idea', message: string): Promise<{ ok: boolean; message: string }>;
}

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing UI element: #${id}`);
  return element as T;
};

const controls: Controls = {
  throttle: false,
  brake: false,
  steer: 0,
  clutch: false,
  clutchPedal: 0,
  handbrake: false,
};
const heldKeys = new Set<string>();
const heldPointers = new Map<number, string>();
const clutchPedal = new ClutchPedal();
let shiftHandler: ((direction: 1 | -1) => void) | null = null;
let clearControlsHandler: (() => void) | null = null;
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

  // Slide-over Garage Drawer (keeps full-bleed 3D title screen clean!)
  const garageBackdrop = $('garage-backdrop');
  const openGarage = (): void => { garageBackdrop.classList.remove('hidden'); };
  const closeGarage = (): void => { garageBackdrop.classList.add('hidden'); };
  $('open-garage').addEventListener('click', openGarage);
  $('close-garage').addEventListener('click', closeGarage);
  garageBackdrop.addEventListener('click', (event) => {
    if (event.target === garageBackdrop) closeGarage();
  });

  let settingsOpenedFromMenu = false;
  $('open-settings-setup').addEventListener('click', () => {
    settingsOpenedFromMenu = true;
    pauseMenuPanel.classList.add('hidden');
    settingsPanel.classList.remove('hidden');
    pauseOverlay.classList.remove('hidden');
  });

  // Wire Game Mode (Ranked 3:00 / Endless) & Traffic Tier (Light / Normal / Rush)
  let selectedMode: GameMode = 'ranked';
  const startBtn = $('start');
  const syncStartLabel = (): void => {
    const sub = document.getElementById('start-mode-sub');
    if (sub) sub.textContent = selectedMode === 'ranked' ? 'Ranked 3:00' : 'Endless';
    else startBtn.textContent = selectedMode === 'ranked' ? 'Start Ranked 3:00' : 'Start Endless';
  };
  document.querySelectorAll<HTMLButtonElement>('[data-game-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode: GameMode = btn.dataset.gameMode === 'endless' ? 'endless' : 'ranked';
      selectedMode = mode;
      document.querySelectorAll<HTMLButtonElement>('[data-game-mode]').forEach((other) => {
        const active = other === btn;
        other.classList.toggle('active', active);
        other.setAttribute('aria-pressed', String(active));
      });
      actions.setMode(mode);
      syncStartLabel();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('[data-traffic-tier]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = btn.dataset.trafficTier;
      const tier: TrafficTier = raw === 'light' || raw === 'rush' ? raw : 'normal';
      document.querySelectorAll<HTMLButtonElement>('[data-traffic-tier]').forEach((other) => {
        const active = other === btn;
        other.classList.toggle('active', active);
        other.setAttribute('aria-pressed', String(active));
      });
      actions.setTrafficTier(tier);
    });
  });

  // Wire sleek Garage / Tuning / World / Traffic tabs
  const tabButtons = document.querySelectorAll<HTMLButtonElement>('[data-setup-tab]');
  const tabPanes = document.querySelectorAll<HTMLElement>('[data-tab-pane]');
  tabButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const target = button.dataset.setupTab;
      tabButtons.forEach((btn) => {
        const isActive = btn === button;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      });
      tabPanes.forEach((pane) => {
        pane.classList.toggle('active', pane.dataset.tabPane === target);
      });
    });
  });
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
  const setControlGlow = (action: string, active: boolean): void => {
    document.querySelectorAll<HTMLElement>(
      `[data-control="${action}"], [data-action="${action}"], [data-key-hint="${action}"]`,
    ).forEach((element) => element.classList.toggle('active', active));
    document.querySelectorAll<HTMLButtonElement>(`[data-action="${action}"]`).forEach((element) => {
      element.setAttribute('aria-pressed', String(active));
    });
  };
  const refreshKeyLabels = (): void => {
    document.querySelectorAll<HTMLElement>('[data-key-label]').forEach((element) => {
      const action = element.dataset.keyLabel;
      if (isBindingAction(action)) {
        element.textContent = KEY_BINDINGS[action].map(displayKey).join(' / ');
      }
    });
  };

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
    controls.handbrake = false;
    clutchPedal.setHeld(false);
    for (const action of [
      'throttle', 'brake', 'steerLeft', 'steerRight', 'clutch',
      'shiftUp', 'shiftDown', 'handbrake',
    ]) {
      setControlGlow(action, false);
    }
  };
  clearControlsHandler = clearControls;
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
      `${preset.peakTorqueNm} Nm · ${preset.massKg.toLocaleString()} kg · ${preset.transmission.kind.toUpperCase()} · ${preset.driveLayout}`;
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
    const topName = document.getElementById('topbar-car-name');
    const topMeta = document.getElementById('topbar-car-meta');
    if (topName) topName.textContent = preset?.name ?? 'Custom build';
    if (topMeta) {
      topMeta.textContent = preset
        ? `${preset.peakPowerHp} hp · ${preset.driveLayout} · ${preset.id === 'tesla-model-s-plaid' ? 'R/N/F EV' : `${preset.gearRatios.length}MT`}`
        : `${stats.hp} hp · Manual`;
    }
    const gearSpeeds = preset
      ? preset.gearRatios.map((_, index) => presetGearSpeedAtRedline(preset, index + 1))
      : [1, 2, 3, 4, 5, 6].map((gear) => gearSpeedAtRedline(gear, stats.gearing ?? 1));
    if (preset?.id === 'tesla-model-s-plaid') {
      $('gear-speed-table').textContent =
        `R Reverse · N Neutral · F Forward (direct-drive EV · ${preset.speedLimiterKmh ?? 322} km/h)`;
    } else {
      $('gear-speed-table').textContent = gearSpeeds
        .map((speed, index) => {
          const gear = index + 1;
          const ratioValue = preset?.gearRatios[index] ?? drivetrain.overallRatio(gear);
          const ordinal = gear === 1 ? 'st' : gear === 2 ? 'nd' : gear === 3 ? 'rd' : 'th';
          return `${gear}${ordinal} ${ratioValue.toFixed(2)}:1 · ${Math.round(speed)} km/h`;
        })
        .join(' · ');
    }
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
    syncStartLabel();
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
  syncStartLabel();

  // ---- Map settings (setup + pause) ----
  const mapBiome = $('map-biome') as HTMLSelectElement;
  const mapTimeOfDay = $('map-time-of-day') as HTMLSelectElement;
  const mapHour = $('map-hour') as HTMLInputElement;
  const mapHourValue = $('map-hour-value');
  const mapTimePasses = $('map-time-passes') as HTMLInputElement;
  const mapWeather = $('map-weather') as HTMLSelectElement;
  const mapCurviness = $('map-curviness') as HTMLInputElement;
  const mapCurvinessValue = $('map-curviness-value');
  const mapHilliness = $('map-hilliness') as HTMLInputElement;
  const mapHillinessValue = $('map-hilliness-value');
  const mapScenery = $('map-scenery') as HTMLSelectElement;
  const mapQuality = $('map-quality') as HTMLSelectElement;
  const mapWeatherGrip = $('map-weather-grip') as HTMLInputElement;
  const mapSeed = $('map-seed') as HTMLInputElement;
  const mapRandomize = $('map-randomize') as HTMLButtonElement;
  const mapDailySeed = $('map-daily-seed') as HTMLButtonElement;
  const mapCopyCode = $('map-copy-code');
  const mapPasteCode = $('map-paste-code');
  const mapCodeInput = $('map-code') as HTMLInputElement;
  const mapPresets = $('map-presets');
  const mapGenerationToggle = $('map-generation-toggle') as HTMLInputElement;
  const mapPreview = $('map-preview') as HTMLCanvasElement;

  const pauseMapBiome = $('pause-map-biome') as HTMLSelectElement;
  const pauseMapWeather = $('pause-map-weather') as HTMLSelectElement;
  const pauseMapTimeOfDay = $('pause-map-time-of-day') as HTMLSelectElement;
  const pauseMapCurviness = $('pause-map-curviness') as HTMLInputElement;
  const pauseMapCurvinessValue = $('pause-map-curviness-value');
  const pauseMapHilliness = $('pause-map-hilliness') as HTMLInputElement;
  const pauseMapHillinessValue = $('pause-map-hilliness-value');
  const pauseMapQuality = $('pause-map-quality') as HTMLSelectElement;
  const pauseMapWeatherGrip = $('pause-map-weather-grip') as HTMLInputElement;

  const fillSelect = (select: HTMLSelectElement, items: { value: string; label: string }[]): void => {
    select.replaceChildren();
    for (const item of items) {
      const option = document.createElement('option');
      option.value = item.value;
      option.textContent = item.label;
      select.append(option);
    }
  };
  fillSelect(mapBiome, Object.entries(BIOME_LABELS).map(([value, label]) => ({ value, label })));
  fillSelect(mapTimeOfDay, Object.entries(TIME_OF_DAY_LABELS).map(([value, label]) => ({ value, label })));
  fillSelect(mapWeather, Object.entries(WEATHER_LABELS).map(([value, label]) => ({ value, label })));
  fillSelect(mapScenery, Object.entries(SCENERY_DENSITY_LABELS).map(([value, label]) => ({ value, label })));
  fillSelect(mapQuality, Object.entries(QUALITY_LABELS).map(([value, label]) => ({ value, label })));
  fillSelect(pauseMapBiome, Object.entries(BIOME_LABELS).map(([value, label]) => ({ value, label })));
  fillSelect(pauseMapWeather, Object.entries(WEATHER_LABELS).map(([value, label]) => ({ value, label })));
  fillSelect(pauseMapTimeOfDay, Object.entries(TIME_OF_DAY_LABELS).map(([value, label]) => ({ value, label })));
  fillSelect(pauseMapQuality, Object.entries(QUALITY_LABELS).map(([value, label]) => ({ value, label })));
  for (const preset of MAP_PRESETS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = preset.label;
    button.dataset.mapPreset = preset.label;
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      actions.updateMapSettings({
        ...preset.settings,
        mapSource: 'preset',
        presetName: preset.label,
      });
      renderMapSettings(actions.getMapSettings());
      refreshGripReadout();
    });
    mapPresets.append(button);
  }

  let mapSettingsPreview = actions.getMapSettings();
  let previewDebounce: number | undefined;

  const schedulePreview = (): void => {
    if (previewDebounce !== undefined) window.clearTimeout(previewDebounce);
    previewDebounce = window.setTimeout(() => {
      drawRoutePreview();
    }, 150);
  };

  const commitMapSettings = (partial: Partial<MapSettings>): void => {
    actions.updateMapSettings(partial);
    refreshGripReadout();
  };

  const drawRoutePreview = (): void => {
    const ctx = mapPreview.getContext('2d');
    if (!ctx) return;
    const { width, height } = mapPreview;
    const data: RoutePreviewData = generateRoutePreview(mapSettingsPreview);
    ctx.clearRect(0, 0, width, height);

    // Subtle dark telemetry grid background
    ctx.fillStyle = '#090f0d';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(200,240,82,0.06)';
    ctx.lineWidth = 1;
    for (let x = 24; x < width; x += 28) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
    }
    for (let y = 20; y < height; y += 28) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
    }

    const { points, bounds } = data;
    const margin = 16;
    const plotTop = 18;
    const plotHeight = 76;
    const rangeX = Math.max(bounds.maxX - bounds.minX, 1);
    const rangeZ = Math.max(bounds.maxZ - bounds.minZ, 1);
    const scale = Math.min((width - margin * 2) / rangeX, plotHeight / rangeZ);
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerZ = (bounds.minZ + bounds.maxZ) / 2;
    const toCanvas = (p: { x: number; z: number }) => ({
      x: width / 2 + (p.x - centerX) * scale,
      y: plotTop + plotHeight / 2 + (p.z - centerZ) * scale,
    });

    // Elevation strip with soft gradient fill
    const stripTop = plotTop + plotHeight + 14;
    const stripHeight = 36;
    const rangeY = Math.max(bounds.maxY - bounds.minY, 1);
    const elevPoints = points.map((p, idx) => ({
      x: margin + (idx / Math.max(1, points.length - 1)) * (width - margin * 2),
      y: stripTop + stripHeight - ((p.y - bounds.minY) / rangeY) * stripHeight,
    }));
    if (elevPoints.length > 1) {
      const gradFill = ctx.createLinearGradient(0, stripTop, 0, stripTop + stripHeight);
      gradFill.addColorStop(0, 'rgba(200,240,82,0.28)');
      gradFill.addColorStop(1, 'rgba(200,240,82,0.02)');
      ctx.fillStyle = gradFill;
      ctx.beginPath();
      ctx.moveTo(elevPoints[0].x, stripTop + stripHeight);
      for (const ep of elevPoints) ctx.lineTo(ep.x, ep.y);
      ctx.lineTo(elevPoints[elevPoints.length - 1].x, stripTop + stripHeight);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#c8f052';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      elevPoints.forEach((ep, i) => (i === 0 ? ctx.moveTo(ep.x, ep.y) : ctx.lineTo(ep.x, ep.y)));
      ctx.stroke();
    }

    // Route centerline glow + crisp stroke
    ctx.strokeStyle = 'rgba(200,240,82,0.25)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach((p, i) => {
      const c = toCanvas(p);
      if (i === 0) ctx.moveTo(c.x, c.y);
      else ctx.lineTo(c.x, c.y);
    });
    ctx.stroke();

    ctx.strokeStyle = '#f2f5ee';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    points.forEach((p, i) => {
      const c = toCanvas(p);
      if (i === 0) ctx.moveTo(c.x, c.y);
      else ctx.lineTo(c.x, c.y);
    });
    ctx.stroke();

    const start = toCanvas(points[0]);
    ctx.fillStyle = '#ffaa3b';
    ctx.beginPath();
    ctx.arc(start.x, start.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#090f0d';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Footer swatches: biome + sky + elevation delta
    const footY = height - 12;
    const swatch = 12;
    ctx.fillStyle = `#${data.biomeColor.toString(16).padStart(6, '0')}`;
    ctx.fillRect(margin, footY - swatch + 2, swatch, swatch);
    ctx.font = '700 9px Consolas, monospace';
    ctx.fillStyle = '#b4c2b5';
    ctx.fillText(mapSettingsPreview.biome.toUpperCase(), margin + swatch + 6, footY);

    const skyX = margin + 96;
    const skyGrad = ctx.createLinearGradient(skyX, footY - swatch + 2, skyX, footY + 2);
    skyGrad.addColorStop(0, data.skyHigh);
    skyGrad.addColorStop(1, data.skyLow);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(skyX, footY - swatch + 2, swatch, swatch);
    ctx.fillStyle = '#b4c2b5';
    ctx.fillText(`${Math.round(mapSettingsPreview.hour)}:00 · ${mapSettingsPreview.weather.toUpperCase()}`, skyX + swatch + 6, footY);

    const deltaY = Math.round(bounds.maxY - bounds.minY);
    const label = `Δ${deltaY}m`;
    ctx.fillStyle = '#c8f052';
    ctx.textAlign = 'right';
    ctx.fillText(label, width - margin, footY);
    ctx.textAlign = 'left';
  };

  const renderMapSettings = (settings: MapSettings): void => {
    mapSettingsPreview = settings;
    const presetMode = settings.mapSource === 'preset' && settings.presetName !== null;
    const activeSeed = mapGenerationSeed(settings);
    mapGenerationToggle.checked = presetMode;
    seed.disabled = presetMode;
    mapSeed.disabled = presetMode;
    mapRandomize.disabled = presetMode;
    mapDailySeed.disabled = presetMode;
    for (const button of mapPresets.querySelectorAll<HTMLButtonElement>('[data-map-preset]')) {
      button.setAttribute(
        'aria-pressed',
        String(presetMode && button.dataset.mapPreset === settings.presetName),
      );
    }
    mapBiome.value = settings.biome;
    mapTimeOfDay.value = settings.timeOfDay;
    mapHour.value = String(Math.round(settings.hour));
    mapHourValue.textContent = String(Math.round(settings.hour));
    mapTimePasses.checked = settings.timePasses;
    mapWeather.value = settings.weather;
    mapCurviness.value = String(settings.curviness);
    mapCurvinessValue.textContent = String(settings.curviness);
    mapHilliness.value = String(settings.hilliness);
    mapHillinessValue.textContent = String(settings.hilliness);
    mapScenery.value = settings.sceneryDensity;
    mapQuality.value = settings.quality;
    mapWeatherGrip.checked = settings.weatherAffectsGrip;
    mapSeed.value = activeSeed;
    seed.value = activeSeed;
    pauseMapBiome.value = settings.biome;
    pauseMapWeather.value = settings.weather;
    pauseMapTimeOfDay.value = settings.timeOfDay;
    pauseMapCurviness.value = String(settings.curviness);
    pauseMapCurvinessValue.textContent = String(settings.curviness);
    pauseMapHilliness.value = String(settings.hilliness);
    pauseMapHillinessValue.textContent = String(settings.hilliness);
    pauseMapQuality.value = settings.quality;
    pauseMapWeatherGrip.checked = settings.weatherAffectsGrip;
    drawRoutePreview();
  };

  const bindMapSlider = (
    input: HTMLInputElement,
    output: HTMLElement,
    field: 'hour' | 'curviness' | 'hilliness',
  ): void => {
    input.addEventListener('input', () => {
      const value = Number(input.value);
      output.textContent = field === 'hour' ? Math.round(value).toString() : value.toString();
      const next: Partial<MapSettings> = field === 'hour'
        ? { hour: value }
        : field === 'curviness'
          ? { curviness: value }
          : { hilliness: value };
      commitMapSettings(next);
      schedulePreview();
    });
  };
  bindMapSlider(mapHour, mapHourValue, 'hour');
  bindMapSlider(mapCurviness, mapCurvinessValue, 'curviness');
  bindMapSlider(mapHilliness, mapHillinessValue, 'hilliness');

  const bindMapSelect = (select: HTMLSelectElement, field: keyof MapSettings): void => {
    select.addEventListener('change', () => {
      commitMapSettings({ [field]: select.value as unknown as MapSettings[keyof MapSettings] });
      drawRoutePreview();
    });
  };
  bindMapSelect(mapBiome, 'biome');
  bindMapSelect(mapTimeOfDay, 'timeOfDay');
  bindMapSelect(mapWeather, 'weather');
  bindMapSelect(mapScenery, 'sceneryDensity');
  bindMapSelect(mapQuality, 'quality');
  bindMapSelect(pauseMapBiome, 'biome');
  bindMapSelect(pauseMapWeather, 'weather');
  bindMapSelect(pauseMapTimeOfDay, 'timeOfDay');
  bindMapSelect(pauseMapQuality, 'quality');

  const bindMapCheckbox = (input: HTMLInputElement, field: 'timePasses' | 'weatherAffectsGrip'): void => {
    input.addEventListener('change', () => commitMapSettings({ [field]: input.checked }));
  };
  bindMapCheckbox(mapTimePasses, 'timePasses');
  bindMapCheckbox(mapWeatherGrip, 'weatherAffectsGrip');
  bindMapCheckbox(pauseMapWeatherGrip, 'weatherAffectsGrip');

  mapSeed.addEventListener('change', () => {
    actions.updateMapSettings({
      seed: mapSeed.value,
      mapSource: 'seed',
      presetName: null,
    });
    renderMapSettings(actions.getMapSettings());
  });
  mapSeed.addEventListener('input', () => {
    mapSettingsPreview = {
      ...mapSettingsPreview,
      seed: mapSeed.value,
      mapSource: 'seed',
      presetName: null,
    };
    mapGenerationToggle.checked = false;
    schedulePreview();
  });

  mapRandomize.addEventListener('click', () => {
    const random = crypto.getRandomValues(new Uint32Array(1))[0].toString(16);
    actions.updateMapSettings({ seed: random, mapSource: 'seed', presetName: null });
    renderMapSettings(actions.getMapSettings());
  });
  mapDailySeed.addEventListener('click', () => {
    actions.updateMapSettings({
      seed: dailySeed(),
      mapSource: 'seed',
      presetName: null,
    });
    renderMapSettings(actions.getMapSettings());
  });

  mapCopyCode.addEventListener('click', () => {
    const code = encodeMapCode(actions.getMapSettings());
    void navigator.clipboard.writeText(code);
    mapCodeInput.value = code;
    showMessage('Map code copied');
  });
  mapPasteCode.addEventListener('click', () => {
    const applied = actions.applyMapCode(mapCodeInput.value.trim());
    if (applied) renderMapSettings(actions.getMapSettings());
  });

  renderMapSettings(actions.getMapSettings());

  const gripReadout = document.createElement('p');
  gripReadout.id = 'grip-multiplier-readout';
  gripReadout.style.cssText = 'margin:6px 0 0;color:#c3e263;font:11px var(--mono);';
  const settingsActions = $('settings-actions');
  settingsActions.parentElement?.insertBefore(gripReadout, settingsActions);
  const refreshGripReadout = (): void => {
    const multiplier = actions.getGripMultiplier();
    gripReadout.textContent = multiplier === 1 ? '' : `Weather grip: ×${multiplier.toFixed(2)}`;
  };
  mapGenerationToggle.addEventListener('change', () => {
    if (mapGenerationToggle.checked) {
      const currentSettings = actions.getMapSettings();
      const preset = MAP_PRESETS.find(
        (candidate) => candidate.label === currentSettings.presetName,
      ) ?? MAP_PRESETS[0];
      if (!preset) throw new Error('No map presets are configured');
      actions.updateMapSettings({
        ...preset.settings,
        mapSource: 'preset',
        presetName: preset.label,
      });
    } else {
      actions.updateMapSettings({ mapSource: 'seed', presetName: null });
    }
    renderMapSettings(actions.getMapSettings());
    refreshGripReadout();
  });
  refreshGripReadout();

  document.querySelectorAll<HTMLButtonElement>('[data-quick-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.quickTime;
      const hour = mode === 'night' ? 22 : mode === 'sunset' ? 18 : 12;
      const tod = mode === 'night' || mode === 'sunset' ? mode : 'day';
      actions.updateMapSettings({ timeOfDay: tod, hour });
      document.querySelectorAll<HTMLButtonElement>('[data-quick-time]').forEach((other) => {
        const active = other === btn;
        other.classList.toggle('active', active);
        other.setAttribute('aria-pressed', String(active));
      });
      renderMapSettings(actions.getMapSettings());
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-quick-map]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const label = btn.dataset.quickMap;
      const preset = MAP_PRESETS.find((p) => p.label === label);
      if (!preset) return;
      actions.updateMapSettings({
        ...preset.settings,
        mapSource: 'preset',
        presetName: preset.label,
      });
      document.querySelectorAll<HTMLButtonElement>('[data-quick-map]').forEach((other) => {
        other.classList.toggle('active', other === btn);
      });
      renderMapSettings(actions.getMapSettings());
    });
  });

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
    closeGarage();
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
    settingsOpenedFromMenu = false;
    pauseMenuPanel.classList.add('hidden');
    settingsPanel.classList.remove('hidden');
  });
  $('settings-back').addEventListener('click', () => {
    settingsPanel.classList.add('hidden');
    if (settingsOpenedFromMenu) {
      settingsOpenedFromMenu = false;
      pauseOverlay.classList.add('hidden');
    } else {
      pauseMenuPanel.classList.remove('hidden');
    }
  });
  $('quit-to-setup').addEventListener('click', quitToSetup);

  // Fullscreen toggle + non-intrusive ask prompt (completely hidden inside native Android APK!)
  const isNativeApp = Capacitor.isNativePlatform();
  const fsPrompt = document.getElementById('fullscreen-prompt');
  const fsSetupBtn = document.getElementById('fullscreen-setup-btn');
  const fsHudBtn = document.getElementById('hud-fullscreen');
  if (isNativeApp) {
    fsPrompt?.classList.add('hidden');
    if (fsSetupBtn) fsSetupBtn.hidden = true;
    if (fsHudBtn) fsHudBtn.hidden = true;
  } else {
    const syncFullscreenLabels = (): void => {
      const active = Boolean(document.fullscreenElement);
      if (fsSetupBtn) fsSetupBtn.textContent = active ? '⛶ Exit Fullscreen' : '⛶ Fullscreen';
      if (fsHudBtn) fsHudBtn.title = active ? 'Exit Fullscreen (F)' : 'Toggle Fullscreen (F)';
    };
    const toggleFullscreen = async (): Promise<void> => {
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        showMessage('Fullscreen unavailable in this window');
      }
      syncFullscreenLabels();
    };
    const hideFsPrompt = (remember = true): void => {
      fsPrompt?.classList.add('hidden');
      if (remember) {
        try { sessionStorage.setItem('dsFsDismissed', '1'); } catch {}
      }
    };
    fsSetupBtn?.addEventListener('click', () => { void toggleFullscreen(); });
    fsHudBtn?.addEventListener('click', () => { void toggleFullscreen(); });
    document.getElementById('fs-accept')?.addEventListener('click', () => {
      hideFsPrompt(true);
      void toggleFullscreen();
    });
    document.getElementById('fs-dismiss')?.addEventListener('click', () => hideFsPrompt(true));
    document.addEventListener('fullscreenchange', () => {
      syncFullscreenLabels();
      if (document.fullscreenElement) hideFsPrompt(false);
    });
    window.addEventListener('keydown', (event) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.key.toLowerCase() === 'f' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        void toggleFullscreen();
      }
    });
    try {
      if (
        document.fullscreenEnabled &&
        !document.fullscreenElement &&
        sessionStorage.getItem('dsFsDismissed') !== '1'
      ) {
        fsPrompt?.classList.remove('hidden');
      }
    } catch {}
    syncFullscreenLabels();
  }
  $('end-run-receipt').addEventListener('click', () => {
    pauseOverlay.classList.add('hidden');
    clearControls();
    actions.endRun();
  });
  $('receipt-retry').addEventListener('click', () => {
    hideReceipt();
    inputEnabled = true;
    $('touch-controls').classList.add('active');
    clearControls();
    pauseMessageTimer(false);
    actions.restart();
  });
  $('receipt-garage').addEventListener('click', () => {
    hideReceipt();
    quitToSetup();
  });
  $('receipt-share').addEventListener('click', () => {
    if (!lastReceiptShareText) return;
    void navigator.clipboard.writeText(lastReceiptShareText);
    showMessage('Run stats copied!');
  });
  const cycleCamera = (): void => {
    const order: CameraMode[] = ['chase', 'hood', 'cabin'];
    const current = (cameraMode.value as CameraMode) || 'chase';
    const next = order[(order.indexOf(current) + 1) % order.length] ?? 'chase';
    cameraMode.value = next;
    $('hud-camera').textContent = `CAM: ${next.toUpperCase()}`;
    actions.setCameraMode(next);
  };
  $('hud-camera').addEventListener('click', cycleCamera);
  $('nuke-garage').addEventListener('click', () => {
    hideNukeUi();
    quitToSetup();
  });
  $('nuke-retry').addEventListener('click', () => {
    hideNukeUi();
    inputEnabled = true;
    $('touch-controls').classList.add('active');
    clearControls();
    pauseMessageTimer(false);
    actions.restart();
  });

  // ---- Feedback / Bug Report modal ----
  const feedbackOverlay = $('feedback-overlay');
  const feedbackForm = $('feedback-form') as HTMLFormElement;
  const feedbackText = $('feedback-message') as HTMLTextAreaElement;
  const feedbackCharCount = $('feedback-char-count');
  const feedbackStatus = $('feedback-status');
  const feedbackSubmit = $('feedback-submit') as HTMLButtonElement;
  const openFeedback = (): void => {
    feedbackStatus.textContent = '';
    feedbackStatus.className = 'feedback-status';
    feedbackOverlay.classList.remove('hidden');
    feedbackText.focus();
  };
  const closeFeedback = (): void => {
    feedbackOverlay.classList.add('hidden');
  };
  $('open-feedback-setup').addEventListener('click', openFeedback);
  $('open-feedback-pause').addEventListener('click', openFeedback);
  $('feedback-cancel').addEventListener('click', closeFeedback);
  feedbackOverlay.addEventListener('click', (event) => {
    if (event.target === feedbackOverlay) closeFeedback();
  });
  feedbackText.addEventListener('input', () => {
    feedbackCharCount.textContent = `${feedbackText.value.length} / 1000`;
  });
  feedbackForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const message = feedbackText.value.trim();
    if (!message) return;
    const checked = feedbackForm.querySelector<HTMLInputElement>('input[name="feedback-kind"]:checked');
    const kind = checked?.value === 'bug' || checked?.value === 'idea' ? checked.value : 'feedback';
    feedbackSubmit.disabled = true;
    feedbackStatus.className = 'feedback-status';
    feedbackStatus.textContent = 'Sending...';
    void actions.submitFeedback(kind, message).then((result) => {
      feedbackSubmit.disabled = false;
      feedbackStatus.textContent = result.message;
      feedbackStatus.className = result.ok ? 'feedback-status ok' : 'feedback-status';
      if (result.ok) {
        feedbackText.value = '';
        feedbackCharCount.textContent = '0 / 1000';
        window.setTimeout(closeFeedback, 1100);
      }
    });
  });
  cameraMode.addEventListener('change', () => {
    const mode: CameraMode = cameraMode.value === 'hood' || cameraMode.value === 'cabin'
      ? cameraMode.value
      : 'chase';
    $('hud-camera').textContent = `CAM: ${mode.toUpperCase()}`;
    actions.setCameraMode(mode);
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
      refreshKeyLabels();
      input.blur();
    });
  });
  refreshKeyLabels();

  const pressed = (action: string): boolean => {
    if (
      action === 'camera' || action === 'mute' || action === 'pause' ||
      action === 'handbrake' || action === 'engine'
    ) {
      return false;
    }
    return heldKeys.has(action) || [...heldPointers.values()].includes(action);
  };
  const updateControls = (): void => {
    controls.throttle = pressed('throttle');
    controls.brake = pressed('brake');
    controls.steer = steeringFromButtons(pressed('steerLeft'), pressed('steerRight'));
    controls.clutch = pressed('clutch');
    clutchPedal.setHeld(controls.clutch);
    setControlGlow('throttle', controls.throttle);
    setControlGlow('brake', controls.brake);
    setControlGlow('steerLeft', pressed('steerLeft'));
    setControlGlow('steerRight', pressed('steerRight'));
    setControlGlow('clutch', controls.clutch);
    setControlGlow('shiftUp', pressed('shiftUp'));
    setControlGlow('shiftDown', pressed('shiftDown'));
    setControlGlow('handbrake', controls.handbrake);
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
    if (action === 'pause') {
      if (event.repeat) return;
      if (inputEnabled) {
        openPause();
      } else if (!pauseOverlay.classList.contains('hidden')) {
        if (!settingsPanel.classList.contains('hidden')) {
          settingsPanel.classList.add('hidden');
          pauseMenuPanel.classList.remove('hidden');
        } else {
          closePause();
        }
      }
      return;
    }
    if (!inputEnabled) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(key)) event.preventDefault();
    if (event.repeat && ['shiftUp', 'shiftDown', 'camera', 'mute', 'handbrake', 'engine'].includes(action)) return;
    if (action === 'handbrake') {
      controls.handbrake = !controls.handbrake;
      setControlGlow('handbrake', controls.handbrake);
      return;
    }
    if (action === 'engine') {
      actions.toggleEngine(controls.clutchPedal);
      return;
    }
    heldKeys.add(action);
    updateControls();
    if (action === 'shiftUp') shiftHandler?.(1);
    if (action === 'shiftDown') shiftHandler?.(-1);
    if (action === 'camera') {
      cycleCamera();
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
      } else if (action === 'shiftUp' || action === 'shiftDown') {
        heldPointers.set(event.pointerId, action);
        updateControls();
        shiftHandler?.(action === 'shiftUp' ? 1 : -1);
      } else if (action === 'handbrake') {
        controls.handbrake = !controls.handbrake;
        setControlGlow('handbrake', controls.handbrake);
      } else if (action === 'engine') {
        actions.toggleEngine(controls.clutchPedal);
      } else if (action === 'camera') {
        cycleCamera();
      }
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

export interface HudTelemetryExtras {
  topSpeedKmh?: number;
  streak?: number;
  surfaceLabel?: 'DRY' | 'WET' | 'SNOW' | 'OFF-ROAD';
}

export function updateHud(
  drivetrain: Drivetrain,
  input: Controls,
  distance: number,
  crashCount: number,
  passedCount: number,
  extras?: HudTelemetryExtras,
): void {
  const rpmRatio = Math.max(0, Math.min(1, drivetrain.rpm / Math.max(1, drivetrain.stats.redline)));
  $('speed').textContent = Math.abs(Math.round(drivetrain.kmh)).toString();
  const engineButton = $('engine-toggle') as HTMLButtonElement;
  engineButton.textContent = drivetrain.engineOn ? '● ENGINE ON' : '○ ENGINE OFF';
  engineButton.setAttribute('aria-pressed', String(!drivetrain.engineOn));
  const isTeslaEv = drivetrain.stats.preset?.id === 'tesla-model-s-plaid';
  const gearEl = $('gear');
  gearEl.textContent = drivetrain.gear === -1
    ? 'R'
    : drivetrain.gear === 0
      ? 'N'
      : isTeslaEv
        ? 'F'
        : `M${drivetrain.gear}`;
  gearEl.classList.toggle('reverse', drivetrain.gear === -1);
  gearEl.classList.toggle('forward-ev', isTeslaEv && drivetrain.gear === 1);
  $('rpm').textContent = Math.round(drivetrain.rpm).toLocaleString();
  $('tach-fill').setAttribute('style', `width:${rpmRatio * 100}%`);

  // Curved SVG Arc Tachometer (path length = 289)
  const arcFill = document.getElementById('tach-arc-fill');
  if (arcFill) {
    const offset = 289 * (1 - rpmRatio);
    arcFill.setAttribute('stroke-dashoffset', offset.toFixed(1));
    arcFill.setAttribute(
      'stroke',
      rpmRatio > 0.88 ? '#ff4f42' : rpmRatio > 0.72 ? '#ffaa3b' : '#c8f052',
    );
  }

  // 8-LED Shift Light Strip
  const leds = document.querySelectorAll<HTMLElement>('#shift-leds span');
  const activeLeds = drivetrain.engineOn ? Math.round(Math.max(0, (rpmRatio - 0.25) / 0.72) * leds.length) : 0;
  leds.forEach((led, idx) => {
    led.className = '';
    if (idx < activeLeds) {
      if (idx >= 8) led.classList.add('on-red');
      else if (idx >= 5) led.classList.add('on-amber');
      else led.classList.add('on-green');
    }
  });

  // Horizontal Pedal Telemetry Bars (Gappin telemetry pill)
  const clutchPct = Math.round(input.clutchPedal * 100);
  const clutchBar = document.getElementById('clutch-bar');
  const brakeBar = document.getElementById('brake-bar');
  const throttleBar = document.getElementById('throttle-bar');
  if (clutchBar) clutchBar.style.width = `${clutchPct}%`;
  if (brakeBar) brakeBar.style.width = `${input.brake || input.handbrake ? 100 : 0}%`;
  if (throttleBar) throttleBar.style.width = `${input.throttle ? 100 : 0}%`;

  // Turbo Boost Gauge
  const boostWrap = document.getElementById('boost-wrap');
  const boostFill = document.getElementById('boost-fill');
  const isTurbo = drivetrain.stats.engineType === 'turbo';
  if (boostWrap) boostWrap.classList.toggle('hidden', !isTurbo);
  if (boostFill && isTurbo) {
    boostFill.style.width = `${Math.round(Math.max(0, Math.min(1, drivetrain.boost)) * 100)}%`;
  }

  $('shift-light').classList.toggle('on', drivetrain.shiftLight);
  $('clutch-indicator').textContent = `CLUTCH ${clutchPct}%`;
  $('clutch-indicator').classList.toggle('pressed', input.clutchPedal > 0.05);
  $('clutch-fill').setAttribute('style', `width:${clutchPct}%`);
  $('slip-indicator').classList.toggle('on', Math.abs(drivetrain.slipRpm) > 120);
  $('crashes').textContent = crashCount.toString();
  $('distance').textContent = distance.toFixed(1);
  $('passed').textContent = passedCount.toString();

  if (extras?.topSpeedKmh !== undefined) {
    const topEl = document.getElementById('top-speed');
    if (topEl) topEl.textContent = Math.round(extras.topSpeedKmh).toString();
  }
  if (extras?.streak !== undefined) {
    const streakEl = document.getElementById('streak');
    if (streakEl) streakEl.textContent = extras.streak.toString();
  }
  if (extras?.surfaceLabel) {
    const badge = document.getElementById('surface-badge');
    if (badge) {
      badge.textContent = extras.surfaceLabel;
      badge.className = 'surface-badge';
      if (extras.surfaceLabel === 'WET') badge.classList.add('wet');
      else if (extras.surfaceLabel === 'SNOW') badge.classList.add('snow');
      else if (extras.surfaceLabel === 'OFF-ROAD') badge.classList.add('offroad');
    }
  }
}

export interface MinimapSample {
  x: number;
  z: number;
}

export function updateMinimap(
  playerX: number,
  playerZ: number,
  playerHeading: number,
  roadPoints: readonly MinimapSample[],
  trafficPoints: readonly { x: number; z: number; oncoming: boolean }[],
): void {
  const canvas = document.getElementById('minimap') as HTMLCanvasElement | null;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h * 0.72;
  const scale = 0.28; // pixels per metre
  const cos = Math.cos(playerHeading);
  const sin = Math.sin(playerHeading);

  const toMap = (wx: number, wz: number) => {
    const dx = wx - playerX;
    const dz = wz - playerZ;
    // Rotate so player's forward (-Z at heading 0) points UP on minimap
    const rx = dx * cos - dz * sin;
    const rz = dx * sin + dz * cos;
    return { x: cx + rx * scale, y: cy + rz * scale };
  };

  // Subtle radar ring
  ctx.strokeStyle = 'rgba(200,240,82,0.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, 44, 0, Math.PI * 2);
  ctx.stroke();

  // Road centerline ribbon
  if (roadPoints.length > 1) {
    ctx.strokeStyle = 'rgba(240,245,238,0.22)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    roadPoints.forEach((p, idx) => {
      const m = toMap(p.x, p.z);
      if (idx === 0) ctx.moveTo(m.x, m.y);
      else ctx.lineTo(m.x, m.y);
    });
    ctx.stroke();

    ctx.strokeStyle = 'rgba(200,240,82,0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Traffic dots
  for (const car of trafficPoints) {
    const m = toMap(car.x, car.z);
    if (m.x < 4 || m.x > w - 4 || m.y < 4 || m.y > h - 4) continue;
    ctx.fillStyle = car.oncoming ? '#ff5d52' : '#5ce1e6';
    ctx.beginPath();
    ctx.arc(m.x, m.y, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Player directional chevron
  ctx.fillStyle = '#c8f052';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 7);
  ctx.lineTo(cx - 5, cy + 5);
  ctx.lineTo(cx, cy + 2.5);
  ctx.lineTo(cx + 5, cy + 5);
  ctx.closePath();
  ctx.fill();
}

export function setSetupVisibility(visible: boolean): void {
  $('setup').classList.toggle('hidden', !visible);
  $('hud').classList.toggle('active', !visible);
  $('touch-controls').classList.toggle('active', !visible);
}

export interface NukeRunStats {
  distance: number;
  topSpeedKmh: number;
  passed: number;
  streak: number;
}

export function setNukeWarning(visible: boolean): void {
  document.getElementById('nuke-warning')?.classList.toggle('active', visible);
}

export function setNukeFlash(opacity: number): void {
  const el = document.getElementById('nuke-flash');
  if (el) el.style.opacity = Math.max(0, Math.min(1, opacity)).toFixed(3);
}

export function showNukeRunOver(stats: NukeRunStats): void {
  inputEnabled = false;
  clearControlsHandler?.();
  document.getElementById('cockpit-overlay')?.classList.remove('active');
  document.getElementById('touch-controls')?.classList.remove('active');
  document.getElementById('nuke-distance')!.textContent = `${Math.round(stats.distance).toLocaleString()} m`;
  document.getElementById('nuke-top-speed')!.textContent = `${Math.round(stats.topSpeedKmh)} km/h`;
  document.getElementById('nuke-passed')!.textContent = stats.passed.toString();
  document.getElementById('nuke-streak')!.textContent = stats.streak.toString();
  document.getElementById('nuke-overlay')?.classList.remove('hidden');
}

export function hideNukeUi(): void {
  setNukeWarning(false);
  setNukeFlash(0);
  document.getElementById('nuke-overlay')?.classList.add('hidden');
}

let gapPopupTimer: number | undefined;
let lastReceiptShareText = '';

export function showGapPopup(event: GapEvent): void {
  const popup = document.getElementById('gap-popup');
  const label = document.getElementById('gap-label');
  const pts = document.getElementById('gap-points');
  if (!popup || !label || !pts) return;
  label.textContent = event.combo > 1 ? `${event.label} ×${event.combo}` : event.label;
  pts.textContent = `+${event.points.toLocaleString()}`;
  popup.className = 'gap-popup visible';
  if (event.threaded) popup.classList.add('threaded');
  else if (event.rating === 'razor') popup.classList.add('razor');
  if (gapPopupTimer !== undefined) window.clearTimeout(gapPopupTimer);
  gapPopupTimer = window.setTimeout(() => {
    popup.classList.remove('visible');
    gapPopupTimer = undefined;
  }, 1150);
}

export function setRunHintVisible(visible: boolean): void {
  document.getElementById('run-hint')?.classList.toggle('visible', visible);
}

export function updateGappingHud(scorer: GappingScorer): void {
  const timerCard = document.getElementById('mode-timer-card');
  const modeLabel = document.getElementById('mode-label');
  const modeTimer = document.getElementById('mode-timer');
  if (timerCard && modeLabel && modeTimer) {
    if (scorer.mode === 'ranked') {
      modeLabel.textContent = 'RANKED';
      modeTimer.textContent = formatTimer(scorer.timeRemainingS);
      timerCard.classList.toggle('urgent', scorer.timeRemainingS <= 30 && scorer.timeRemainingS > 0);
      timerCard.classList.remove('endless');
    } else {
      modeLabel.textContent = 'ENDLESS';
      modeTimer.textContent = formatTimer(scorer.elapsedS);
      timerCard.classList.remove('urgent');
      timerCard.classList.add('endless');
    }
  }
  const closeEl = document.getElementById('close-calls');
  if (closeEl) closeEl.textContent = scorer.closeCalls.toString();
  const scoreEl = document.getElementById('score-value');
  if (scoreEl) scoreEl.textContent = Math.round(scorer.score).toLocaleString();
  const comboBadge = document.getElementById('combo-badge');
  if (comboBadge) {
    comboBadge.textContent = `×${scorer.combo}`;
    comboBadge.classList.toggle('hidden', scorer.combo <= 1);
  }
  const comboFill = document.getElementById('combo-fill');
  if (comboFill) comboFill.style.width = `${Math.round(scorer.comboFraction * 100)}%`;
}

export function showReceipt(receipt: RunReceipt, vehicleName: string, seed: string): void {
  inputEnabled = false;
  clearControlsHandler?.();
  document.getElementById('cockpit-overlay')?.classList.remove('active');
  document.getElementById('touch-controls')?.classList.remove('active');
  lastReceiptShareText = buildReceiptShareText(receipt, vehicleName, seed);
  const modeLabel = receipt.mode === 'ranked' ? 'Ranked 3:00' : 'Endless';
  document.getElementById('receipt-meta')!.textContent = `${modeLabel} · ${receipt.trafficTier.toUpperCase()} · ${vehicleName}`;
  document.getElementById('receipt-score')!.textContent = receipt.score.toLocaleString();
  document.getElementById('receipt-distance')!.textContent = `${(receipt.distanceM / 1000).toFixed(2)} km`;
  document.getElementById('receipt-close-calls')!.textContent = receipt.closeCalls.toString();
  document.getElementById('receipt-closest-gap')!.textContent =
    receipt.closestGapM === null ? '—' : `${receipt.closestGapM.toFixed(2)} m`;
  document.getElementById('receipt-best-combo')!.textContent = `×${receipt.bestCombo}`;
  document.getElementById('receipt-top-speed')!.textContent = `${Math.round(receipt.topSpeedKmh)} km/h`;
  document.getElementById('receipt-hits')!.textContent = `${receipt.hits} · ${receipt.condition}`;
  document.getElementById('receipt-overlay')?.classList.remove('hidden');
}

export function hideReceipt(): void {
  document.getElementById('receipt-overlay')?.classList.add('hidden');
}
