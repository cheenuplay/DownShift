import { type CarStats, Drivetrain } from './drivetrain';
import { ClutchPedal } from './clutch-pedal';

export const KEY_BINDINGS = {
  throttle: ['w', 'ArrowUp'],
  brake: ['s', 'ArrowDown'],
  steerLeft: ['a', 'ArrowLeft'],
  steerRight: ['d', 'ArrowRight'],
  clutch: [' '],
  shiftUp: ['e'],
  shiftDown: ['q'],
  camera: ['c'],
  mute: ['m'],
} as const;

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
  toggleCamera(): void;
  toggleMute(): void;
  trafficDensity(value: number): void;
  clutchAssist(enabled: boolean): void;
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

export function getControls(): Controls {
  return controls;
}

export function showMessage(message: string): void {
  const output = $('message');
  output.textContent = message;
  output.classList.add('visible');
  if (messageTimeout !== undefined) window.clearTimeout(messageTimeout);
  messageTimeout = window.setTimeout(() => output.classList.remove('visible'), 1900);
}

export function initializeUi(
  drivetrain: Drivetrain,
  actions: UiActions,
): void {
  const setup = $('setup');
  const menu = $('menu');
  const seed = $('road-seed') as HTMLInputElement;
  shiftHandler = (direction) => drivetrain.shift(direction, controls.clutch);

  const statsInput = {
    hp: $('power') as HTMLInputElement,
    massKg: $('weight') as HTMLInputElement,
    redline: $('redline') as HTMLInputElement,
    finalDrive: $('final-drive') as HTMLInputElement,
    grip: $('grip') as HTMLInputElement,
  };
  const outputs: Record<keyof typeof statsInput, HTMLElement> = {
    hp: $('power-value'),
    massKg: $('weight-value'),
    redline: $('redline-value'),
    finalDrive: $('final-drive-value'),
    grip: $('grip-value'),
  };
  const outputText: Record<keyof typeof statsInput, (value: number) => string> = {
    hp: (value) => `${value} hp`,
    massKg: (value) => `${value} kg`,
    redline: (value) => `${value} rpm`,
    finalDrive: (value) => value.toFixed(1),
    grip: (value) => value.toFixed(1),
  };

  const readStats = (): CarStats => ({
    hp: Number(statsInput.hp.value),
    massKg: Number(statsInput.massKg.value),
    redline: Number(statsInput.redline.value),
    finalDrive: Number(statsInput.finalDrive.value),
    grip: Number(statsInput.grip.value),
  });
  const updateStats = (): void => {
    const stats = readStats();
    for (const key of Object.keys(statsInput) as (keyof typeof statsInput)[]) {
      outputs[key].textContent = outputText[key](stats[key]);
    }
    drivetrain.setStats(stats);
  };
  for (const input of Object.values(statsInput)) input.addEventListener('input', updateStats);

  const density = $('density') as HTMLInputElement;
  const densityOutput = $('density-value');
  density.addEventListener('input', () => {
    densityOutput.textContent = density.value;
    actions.trafficDensity(Number(density.value));
  });
  const assist = $('assist') as HTMLInputElement;
  assist.addEventListener('change', () => {
    drivetrain.clutchAssist = assist.checked;
    actions.clutchAssist(assist.checked);
  });
  const clutchRelease = $('clutch-release') as HTMLInputElement;
  const clutchReleaseValue = $('clutch-release-value');
  clutchRelease.addEventListener('input', () => {
    const seconds = Number(clutchRelease.value);
    clutchReleaseValue.textContent = `${seconds.toFixed(2)} s`;
    clutchPedal.releaseTime = seconds;
  });
  $('start').addEventListener('click', () => {
    setup.classList.add('hidden');
    $('hud').classList.add('active');
    $('touch-controls').classList.add('active');
    seed.value = actions.start(seed.value.trim());
  });
  menu.addEventListener('click', () => {
    controls.throttle = false;
    controls.brake = false;
    controls.steer = 0;
    controls.clutch = false;
    clutchPedal.setHeld(false);
    setup.classList.remove('hidden');
    $('hud').classList.remove('active');
    $('touch-controls').classList.remove('active');
    actions.menu();
  });

  const pressed = (action: string): boolean => {
    if (action === 'shiftUp' || action === 'shiftDown' || action === 'camera' || action === 'mute') return false;
    return heldKeys.has(action) || [...heldPointers.values()].includes(action);
  };
  const updateControls = (): void => {
    controls.throttle = pressed('throttle');
    controls.brake = pressed('brake');
    controls.steer = Number(pressed('steerRight')) - Number(pressed('steerLeft'));
    controls.clutch = pressed('clutch');
    clutchPedal.setHeld(controls.clutch);
  };
  const actionForKey = (key: string): string | undefined => {
    for (const [action, keys] of Object.entries(KEY_BINDINGS)) {
      if ((keys as readonly string[]).includes(key)) return action;
    }
    return undefined;
  };

  window.addEventListener('keydown', (event) => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const action = actionForKey(key);
    if (!action) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(key)) event.preventDefault();
    if (event.repeat && ['shiftUp', 'shiftDown', 'camera', 'mute'].includes(action)) return;
    heldKeys.add(action);
    updateControls();
    if (action === 'shiftUp') shiftHandler?.(1);
    if (action === 'shiftDown') shiftHandler?.(-1);
    if (action === 'camera') actions.toggleCamera();
    if (action === 'mute') actions.toggleMute();
  });
  window.addEventListener('keyup', (event) => {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const action = actionForKey(key);
    if (action) heldKeys.delete(action);
    updateControls();
  });
  window.addEventListener('blur', () => {
    heldKeys.clear();
    heldPointers.clear();
    updateControls();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-control], [data-action]').forEach((button) => {
    const control = button.dataset.control;
    const action = button.dataset.action;
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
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
