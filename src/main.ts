import * as THREE from 'three';
import { EngineAudio, type EngineSoundMode } from './audio';
import { Drivetrain } from './drivetrain';
import {
  PLAYER_HEIGHT,
  PLAYER_RIDE_HEIGHT,
  PlayerCar,
  vehiclesOverlap,
} from './player';
import { createScene, updateWorldLighting, createHeadlightRig, updateHeadlightRig } from './scene';
import { LoopTrack, setNightLights, setRoadRoughness } from './track';
import { type TrafficCar, TrafficManager } from './traffic';
import {
  getControls,
  hideNukeUi,
  hideReceipt,
  initializeUi,
  setNukeFlash,
  setNukeWarning,
  setRunHintVisible,
  showGapPopup,
  showMessage,
  showNukeRunOver,
  showReceipt,
  updateClutchPedal,
  updateGappingHud,
  updateHud,
  updateMinimap,
  type CameraMode,
  type UiActions,
} from './ui';
import { NukeEasterEgg } from './nuke-event';
import { CabinRig } from './cabin-rig';
import { GappingScorer, TRAFFIC_TIERS, type GameMode, type TrafficTier } from './gapping-score';
import { GappingSfx } from './gapping-sfx';
import { apiUrl } from './api-url';
import { startNotificationEngine } from './notifications';
import { VEHICLE_RIDE_HEIGHT } from './vehicles';
import { BillboardManager } from './billboards';
import { DEFAULT_SOUND_PROFILE } from './car-presets';
import {
  DEFAULT_MAP_SETTINGS,
  MAP_PRESETS,
  mapGenerationSeed,
  type MapSettings,
  weatherGripMultiplier,
} from './map-settings';
import { decodeMapCode, encodeMapCode, parseMapUrlParam } from './map-code';
import { timeOfDayLighting } from './time-of-day';
import { WeatherManager } from './weather';

const DEFAULT_STATS = { hp: 200, massKg: 1200, redline: 7000, gearing: 1, grip: 1, engineType: 'na' as const, abs: true };
const MAP_STORAGE_KEY = 'gearUpDownShiftMapSettings';
let mapSettings = loadMapSettings();

const urlParams = new URLSearchParams(window.location.search);
const urlMap = parseMapUrlParam(urlParams);
if (urlMap) {
  mapSettings = { ...mapSettings, ...urlMap, seed: urlMap.seed || mapSettings.seed };
}

let lightingHour = mapSettings.hour;
let weatherManager: WeatherManager | null = null;
let headlightRig: ReturnType<typeof createHeadlightRig> | null = null;

const container = document.getElementById('game');
if (!container) throw new Error('Missing game container');

const world = createScene(container);
const track = new LoopTrack(
  world.scene,
  mapSettings.seed,
  mapSettings.curviness,
  mapSettings.hilliness,
  fixedBiomeFor(mapSettings),
  mapSettings.quality,
  mapSettings.sceneryDensity,
);
const drivetrain = new Drivetrain(DEFAULT_STATS);
const player = new PlayerCar(world.scene, track, drivetrain);
const traffic = new TrafficManager(world.scene, track);
const billboards = new BillboardManager(world.scene);
const nuke = new NukeEasterEgg(world.scene);
world.scene.add(world.camera);
const cabinRig = new CabinRig(world.camera);
const gapping = new GappingScorer();
const gappingSfx = new GappingSfx();
const audio = new EngineAudio();
audio.setExhaustEventHandler((event, flameSize) => {
  player.triggerExhaustFlames(event.intensity, flameSize);
});

weatherManager = new WeatherManager(world.scene, mapSettings.quality);
weatherManager.setWeather(mapSettings.weather, 0);
headlightRig = createHeadlightRig(mapSettings.quality);
world.scene.add(headlightRig.cone);
world.scene.add(headlightRig.patch);
if (headlightRig.spotLight) {
  world.scene.add(headlightRig.spotLight);
  world.scene.add(headlightRig.spotLight.target);
}
if (headlightRig.spotLightRight) {
  world.scene.add(headlightRig.spotLightRight);
  world.scene.add(headlightRig.spotLightRight.target);
}

function loadMapSettings(): MapSettings {
  try {
    const saved = localStorage.getItem(MAP_STORAGE_KEY);
    if (!saved) return { ...DEFAULT_MAP_SETTINGS };
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ...DEFAULT_MAP_SETTINGS };
    }
    const values = parsed as Record<string, unknown>;
    const settings: MapSettings = { ...DEFAULT_MAP_SETTINGS };
    if (typeof values.seed === 'string') settings.seed = values.seed;
    if (
      values.mapSource === 'preset' &&
      typeof values.presetName === 'string' &&
      MAP_PRESETS.some((preset) => preset.label === values.presetName)
    ) {
      settings.mapSource = 'preset';
      settings.presetName = values.presetName;
    }
    if (values.biome === 'mixed' || values.biome === 'forest' || values.biome === 'desert' || values.biome === 'snow' || values.biome === 'autumn') {
      settings.biome = values.biome;
    }
    if (values.timeOfDay === 'dawn' || values.timeOfDay === 'day' || values.timeOfDay === 'sunset' || values.timeOfDay === 'night') {
      settings.timeOfDay = values.timeOfDay;
    }
    if (typeof values.hour === 'number' && Number.isFinite(values.hour) && values.hour >= 0 && values.hour <= 24) {
      settings.hour = values.hour;
    }
    if (typeof values.timePasses === 'boolean') settings.timePasses = values.timePasses;
    if (
      values.weather === 'clear' || values.weather === 'cloudy' || values.weather === 'rain'
      || values.weather === 'heavy-rain' || values.weather === 'fog' || values.weather === 'snowfall'
    ) {
      settings.weather = values.weather;
    }
    if (
      typeof values.curviness === 'number' && Number.isFinite(values.curviness)
      && values.curviness >= 0 && values.curviness <= 10
    ) {
      settings.curviness = values.curviness;
    }
    if (
      typeof values.hilliness === 'number' && Number.isFinite(values.hilliness)
      && values.hilliness >= 0 && values.hilliness <= 10
    ) {
      settings.hilliness = values.hilliness;
    }
    if (values.sceneryDensity === 'low' || values.sceneryDensity === 'medium' || values.sceneryDensity === 'high') {
      settings.sceneryDensity = values.sceneryDensity;
    }
    if (typeof values.weatherAffectsGrip === 'boolean') settings.weatherAffectsGrip = values.weatherAffectsGrip;
    if (values.quality === 'fast' || values.quality === 'medium' || values.quality === 'high') {
      settings.quality = values.quality;
    }
    return settings;
  } catch {
    return { ...DEFAULT_MAP_SETTINGS };
  }
}

function saveMapSettings(settings: MapSettings): void {
  try {
    localStorage.setItem(MAP_STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.error('Unable to save map settings:', error);
  }
}

function fixedBiomeFor(settings: MapSettings): Exclude<MapSettings['biome'], 'mixed'> | null {
  return settings.biome === 'mixed' ? null : settings.biome;
}

function applyMapSettingsToWorld(next: MapSettings): void {
  const worldChanged =
    next.biome !== mapSettings.biome ||
    next.curviness !== mapSettings.curviness ||
    next.hilliness !== mapSettings.hilliness ||
    next.quality !== mapSettings.quality ||
    next.sceneryDensity !== mapSettings.sceneryDensity ||
    next.seed !== mapSettings.seed ||
    next.mapSource !== mapSettings.mapSource ||
    next.presetName !== mapSettings.presetName;
  mapSettings = next;
  saveMapSettings(mapSettings);
  const fixed = fixedBiomeFor(mapSettings);
  track.configure(
    mapSettings.curviness,
    mapSettings.hilliness,
    fixed,
    mapSettings.quality,
    mapSettings.sceneryDensity,
  );
  if (!started && worldChanged) {
    track.reset(mapGenerationSeed(mapSettings) || track.seed);
    player.reset();
    void billboards.reset(track.seed, track);
  }
  const grip = weatherGripMultiplier(mapSettings.weather, mapSettings.weatherAffectsGrip);
  gripMultiplierValue = grip;
  player.setWeatherGrip(grip);
  const weatherActive = mapSettings.weather === 'rain' || mapSettings.weather === 'heavy-rain' || mapSettings.weather === 'snowfall';
  if (weatherManager) {
    weatherManager.setQuality(mapSettings.quality);
    weatherManager.setWeather(mapSettings.weather, weatherActive ? 1 : 0);
  }
  setRoadRoughness(mapSettings.weather === 'rain' || mapSettings.weather === 'heavy-rain' ? 0.36 : 0.9);
  audio.setWeatherAmbience(mapSettings.weather, weatherActive ? 1 : 0);
  lightingHour = mapSettings.hour;
  void actions.updateRoutePreview?.();
}

let active = false;
let started = false;
let cameraMode: CameraMode = 'chase';
let lookBackHeld = false;
let gameMode: GameMode = 'ranked';
let trafficTier: TrafficTier = 'normal';
let trafficDensity = TRAFFIC_TIERS.normal.sameDir;
let oncomingDensity = TRAFFIC_TIERS.normal.oncoming;
let lastGear = 0;
let crashCount = 0;
let passedCount = 0;
let topSpeedKmh = 0;
let cleanStreak = 0;
let elapsedTime = 0;
let cameraShake = 0;
let crashCooldown = 0;
let lastFrame = performance.now();
let slowFrameSamples = 0;
const contacts = new Set<TrafficCar>();
const passedOncoming = new Set<TrafficCar>();
let nukeRunOverShown = false;
const CLIENT_ID_KEY = 'gearUpDownShiftClientId';
const CLIENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEARTBEAT_INTERVAL_MS = 30_000;
let heartbeatTimer: number | undefined;
let remotelyBanned = false;

function createClientId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function getClientId(): string {
  try {
    const stored = localStorage.getItem(CLIENT_ID_KEY);
    if (stored && CLIENT_ID_PATTERN.test(stored)) return stored;
    const clientId = createClientId();
    localStorage.setItem(CLIENT_ID_KEY, clientId);
    return clientId;
  } catch {
    return createClientId();
  }
}

const clientId = getClientId();

function stopHeartbeats(): void {
  if (heartbeatTimer !== undefined) {
    window.clearInterval(heartbeatTimer);
    heartbeatTimer = undefined;
  }
}

function blockRemoteClient(): void {
  if (remotelyBanned) return;
  remotelyBanned = true;
  active = false;
  started = false;
  stopHeartbeats();
  audio.suspend().catch((error: unknown) => console.error('Unable to stop engine audio:', error));
  showMessage('ACCESS BLOCKED BY SERVER');
}

function sendHeartbeat(): void {
  void fetch(apiUrl('/api/heartbeat'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, seed: track.seed }),
    keepalive: true,
  }).then((response) => {
    if (response.status === 403) blockRemoteClient();
  }).catch(() => {});
}

function startHeartbeats(): void {
  stopHeartbeats();
  if (remotelyBanned) return;
  sendHeartbeat();
  heartbeatTimer = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
}

function resetRun(seed: string): void {
  audio.cancelExhaustEvents();
  drivetrain.reset();
  track.reset(seed);
  player.reset();
  traffic.setDensity(trafficDensity, player.progress);
  traffic.setOncomingDensity(oncomingDensity, player.progress);
  void billboards.reset(track.seed, track);
  crashCount = 0;
  passedCount = 0;
  topSpeedKmh = 0;
  cleanStreak = 0;
  lastGear = 0;
  contacts.clear();
  passedOncoming.clear();
  crashCooldown = 0;
  nukeRunOverShown = false;
  hideNukeUi();
  hideReceipt();
  gapping.reset(gameMode, trafficTier);
  setRunHintVisible(true);
  if (drivetrain.stats.preset?.id === 'tesla-model-s-plaid') {
    nuke.arm();
  } else {
    nuke.reset();
  }
}

function finishRunWithReceipt(): void {
  active = false;
  stopHeartbeats();
  setRunHintVisible(false);
  audio.suspend().catch((error: unknown) => console.error('Unable to stop engine audio:', error));
  showReceipt(
    gapping.receipt(player.distance, topSpeedKmh),
    drivetrain.stats.preset?.name ?? 'Custom build',
    track.seed,
  );
}

function pauseGame(): void {
  if (!active) return;
  active = false;
  stopHeartbeats();
  audio.suspend().catch((error: unknown) => console.error('Unable to pause engine audio:', error));
}

function resumeGame(): void {
  if (!started || remotelyBanned) return;
  lastFrame = performance.now();
  active = true;
  startHeartbeats();
  audio.resume().catch((error: unknown) => console.error('Unable to resume engine audio:', error));
}

let gripMultiplierValue = 1;

const actions: UiActions = {
  start: (seed) => {
    if (remotelyBanned) {
      showMessage('ACCESS BLOCKED BY SERVER');
      return track.seed;
    }
    const inputSeed = seed.trim();
    const presetMode = mapSettings.mapSource === 'preset' && mapSettings.presetName !== null;
    const isNewSeed = !presetMode && inputSeed.length === 0 && mapSettings.seed.trim().length === 0;
    const runSeed = presetMode
      ? mapGenerationSeed(mapSettings)
      : inputSeed || mapSettings.seed;
    if (!presetMode && inputSeed.length > 0 && runSeed !== mapSettings.seed) {
      applyMapSettingsToWorld({ ...mapSettings, seed: runSeed });
    } else {
      applyMapSettingsToWorld(mapSettings);
    }
    resetRun(runSeed);
    if (presetMode || isNewSeed) {
      void fetch(apiUrl('/api/seed'), {
        method: 'POST',
        body: JSON.stringify({ seed: track.seed }),
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
      }).catch(() => {});
    }
    started = true;
    active = true;
    startHeartbeats();
    audio.start().catch((error: unknown) => console.error('Unable to start engine audio:', error));
    return track.seed;
  },
  menu: () => {
    active = false;
    started = false;
    nuke.reset();
    hideNukeUi();
    hideReceipt();
    setRunHintVisible(false);
    stopHeartbeats();
    audio.suspend().catch((error: unknown) => console.error('Unable to stop engine audio:', error));
  },
  pause: pauseGame,
  resume: resumeGame,
  restart: () => {
    resetRun(track.seed);
    resumeGame();
  },
  quit: () => {
    active = false;
    started = false;
    nuke.reset();
    hideNukeUi();
    hideReceipt();
    setRunHintVisible(false);
    stopHeartbeats();
    audio.suspend().catch((error: unknown) => console.error('Unable to stop engine audio:', error));
  },
  setCameraMode: (mode) => { cameraMode = mode; },
  toggleMute: () => { showMessage(audio.toggleMute() ? 'AUDIO MUTED' : 'AUDIO ON'); },
  toggleEngine: (clutch) => drivetrain.toggleEngine(clutch),
  setVolume: (channel, value) => audio.setVolume(channel, value),
  setSteeringSettings: (invert, sensitivity, capEnabled, capPercent) => {
    player.invertSteering = invert;
    player.steeringSensitivity = sensitivity;
    player.steeringCapEnabled = capEnabled;
    player.steeringCapPercent = capPercent;
  },
  setEngineSound: (mode: EngineSoundMode) => audio.setEngineSoundMode(mode),
  setExhaustIntensity: (value) => audio.setExhaustIntensity(value),
  trafficDensity: (value) => {
    trafficDensity = value;
    traffic.setDensity(value, player.progress);
  },
  oncomingDensity: (value) => {
    oncomingDensity = value;
    traffic.setOncomingDensity(value, player.progress);
  },
  setMode: (mode) => { gameMode = mode; },
  setTrafficTier: (tier) => {
    trafficTier = tier;
    trafficDensity = TRAFFIC_TIERS[tier].sameDir;
    oncomingDensity = TRAFFIC_TIERS[tier].oncoming;
    traffic.setDensity(trafficDensity, player.progress);
    traffic.setOncomingDensity(oncomingDensity, player.progress);
  },
  endRun: () => {
    if (started) finishRunWithReceipt();
  },
  clutchAssist: (enabled) => { drivetrain.clutchAssist = enabled; },
  setAbs: (enabled) => { drivetrain.abs = enabled; },
  setBillboards: (enabled) => billboards.setEnabled(enabled),
  setVehicle: (preset, color) => {
    player.setVehicle(preset, color);
    audio.setVehicle(preset);
  },
  getMapSettings: () => ({ ...mapSettings }),
  updateMapSettings: (partial) => {
    applyMapSettingsToWorld({ ...mapSettings, ...partial });
  },
  applyMapCode: (code) => {
    const result = decodeMapCode(code);
    if (!result.ok) {
      showMessage(result.error);
      return false;
    }
    applyMapSettingsToWorld(result.settings);
    showMessage('Map settings applied');
    return true;
  },
  getGripMultiplier: () => gripMultiplierValue,
  updateRoutePreview: () => {},
  submitFeedback: async (kind, message) => {
    try {
      const response = await fetch(apiUrl('/api/feedback'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          message,
          clientId,
          vehicleId: drivetrain.stats.preset?.id ?? 'custom',
          mapCode: encodeMapCode(mapSettings),
        }),
      });
      if (response.status === 204 || response.ok) {
        return { ok: true, message: 'Report sent — thank you!' };
      }
      if (response.status === 403) {
        return { ok: false, message: 'This network is blocked from submitting reports.' };
      }
      if (response.status === 429) {
        return { ok: false, message: 'Too many reports sent recently. Please try again shortly.' };
      }
      return { ok: false, message: 'Unable to send report right now.' };
    } catch {
      return { ok: false, message: 'Network error — could not reach the server.' };
    }
  },
};
initializeUi(drivetrain, actions);
startNotificationEngine();
traffic.setDensity(trafficDensity);
traffic.setOncomingDensity(oncomingDensity);
void billboards.reset(track.seed, track);

function updateCamera(dt: number): void {
  const playerPosition = player.mesh.position;
  const finiteVector = (value: THREE.Vector3): boolean =>
    Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
  if (
    !finiteVector(playerPosition) ||
    !Number.isFinite(player.heading) ||
    !Number.isFinite(player.lateral) ||
    !Number.isFinite(player.x) ||
    !Number.isFinite(player.z) ||
    !Number.isFinite(player.pitch) ||
    !Number.isFinite(player.drivetrain.speed) ||
    !Number.isFinite(player.progress)
  ) {
    const safePoint = finiteVector(playerPosition)
      ? playerPosition
      : track.sample(0).position;
    world.camera.position.set(safePoint.x, safePoint.y + 6, safePoint.z + 12);
    world.camera.lookAt(safePoint);
    world.updateEnvironment(world.camera.position);
    return;
  }

  const forward = player.forward;
  const target = playerPosition.clone();
  const desired = new THREE.Vector3();
  if (!started) {
    // Stable hero 3/4 view from the right shoulder so car is NEVER behind the left menu or median!
    const sway = Math.sin(elapsedTime * 0.28) * 0.22;
    const angle = 0.72 + sway;
    const radius = 6.2;
    desired.set(
      playerPosition.x + Math.sin(angle) * radius,
      playerPosition.y + 1.48,
      playerPosition.z + Math.cos(angle) * radius,
    );
    target.set(playerPosition.x - 1.55, playerPosition.y + 0.52, playerPosition.z + 0.2);
    world.camera.fov += (44 - world.camera.fov) * (1 - Math.exp(-4 * Math.max(0.016, dt)));
    world.camera.updateProjectionMatrix();
    world.camera.position.copy(desired);
    world.camera.lookAt(target);
    world.updateEnvironment(world.camera.position);
    return;
  }

  // Dynamic speed FOV (62° → 76° chase, 66° → 78° hood, 68° → 80° cabin)
  const absKmh = Math.abs(player.drivetrain.kmh);
  const targetFov = cameraMode === 'cabin'
    ? 68 + Math.min(12, absKmh * 0.05)
    : cameraMode === 'hood'
      ? 66 + Math.min(12, absKmh * 0.05)
      : 62 + Math.min(14, absKmh * 0.055);
  if (Math.abs(world.camera.fov - targetFov) > 0.05) {
    world.camera.fov += (targetFov - world.camera.fov) * (1 - Math.exp(-5 * Math.max(0, dt)));
    world.camera.updateProjectionMatrix();
  }

  if (lookBackHeld) {
    desired.copy(playerPosition).addScaledVector(forward, 1.4);
    desired.y += 1.65;
    target.copy(playerPosition).addScaledVector(forward, -45);
    target.y += 0.85;
    world.camera.position.copy(desired);
    world.camera.lookAt(target);
    world.updateEnvironment(world.camera.position);
    return;
  }

  if (cameraMode === 'cabin') {
    // Crisp forward driver eye-line framing the 8-lane highway behind the SVG cockpit overlay!
    desired.copy(playerPosition).addScaledVector(forward, 0.25);
    desired.y += 1.18;
    target.copy(playerPosition).addScaledVector(forward, 54);
    target.y += 0.65;
    if (cameraShake > 0) {
      desired.x += (Math.random() - 0.5) * cameraShake * 0.32;
      desired.y += (Math.random() - 0.5) * cameraShake * 0.24;
      cameraShake = Math.max(0, cameraShake - dt * 3.0);
    }
    world.camera.position.copy(desired);
    world.camera.lookAt(target);
    world.updateEnvironment(world.camera.position);
    return;
  }

  if (cameraMode === 'hood') {
    // True locked Hood Cam seated cleanly above the windshield edge looking down the hood!
    desired.copy(playerPosition).addScaledVector(forward, 0.55);
    desired.y += 1.14;
    target.copy(playerPosition).addScaledVector(forward, 42);
    target.y += 0.62;
    if (cameraShake > 0) {
      desired.x += (Math.random() - 0.5) * cameraShake * 0.4;
      desired.y += (Math.random() - 0.5) * cameraShake * 0.3;
      cameraShake = Math.max(0, cameraShake - dt * 3.0);
    }
    world.camera.position.copy(desired);
    world.camera.lookAt(target);
    world.updateEnvironment(world.camera.position);
    return;
  }

  // Snappy motorsport Chase Cam framing full rear end cleanly above dash cluster!
  const reversing = player.drivetrain.speed < -0.4;
  const chaseDist = 8.4 + Math.min(0.9, Math.abs(player.drivetrain.speed) * 0.015);
  const chaseHeight = (reversing ? 3.2 : 2.75) + Math.min(0.5, Math.abs(player.drivetrain.speed) * 0.012);
  desired.copy(playerPosition).addScaledVector(forward, -chaseDist);
  desired.y += chaseHeight;
  target.copy(playerPosition).addScaledVector(forward, 11);
  target.y -= reversing ? 0.35 : 0.15;

  const desiredProjection = track.nearestPoint(desired.x, desired.z, player.progress, 100);
  const desiredGround = track.sample(desiredProjection.distance, desiredProjection.lateral).position.y;
  desired.y = Math.max(desired.y, desiredGround + 2.1);
  if (cameraShake > 0) {
    desired.x += (Math.random() - 0.5) * cameraShake;
    desired.y += (Math.random() - 0.5) * cameraShake;
    cameraShake = Math.max(0, cameraShake - dt * 2.8);
  }
  if (!finiteVector(desired) || !finiteVector(target)) {
    const safePoint = track.sample(player.progress, player.lateral).position;
    world.camera.position.set(safePoint.x, safePoint.y + 6, safePoint.z + 12);
    world.camera.lookAt(safePoint);
    world.updateEnvironment(world.camera.position);
    return;
  }
  if (!finiteVector(world.camera.position) || player.respawnedThisFrame) {
    world.camera.position.copy(desired);
  } else {
    const alpha = THREE.MathUtils.clamp(1 - Math.exp(-12 * Math.max(0, dt)), 0, 1);
    world.camera.position.lerp(desired, alpha);
  }
  const cameraProjection = track.nearestPoint(
    world.camera.position.x,
    world.camera.position.z,
    player.progress,
    100,
  );
  const cameraGround = track.sample(cameraProjection.distance, cameraProjection.lateral).position.y;
  world.camera.position.y = Math.max(world.camera.position.y, cameraGround + 1.2);
  world.camera.lookAt(target);
  world.updateEnvironment(world.camera.position);
}

function checkTrafficCollisions(): void {
  const currentContacts = new Set<TrafficCar>();
  for (const car of traffic.cars) {
    if (!vehiclesOverlap(
      {
        x: player.x,
        z: player.z,
        centerY: player.mesh.position.y + PLAYER_HEIGHT / 2 - PLAYER_RIDE_HEIGHT,
        heading: player.heading,
        length: player.length,
        width: player.width,
        height: PLAYER_HEIGHT,
      },
      {
        x: car.mesh.position.x,
        z: car.mesh.position.z,
        centerY: car.mesh.position.y + car.height / 2 - VEHICLE_RIDE_HEIGHT,
        heading: car.heading,
        length: car.length,
        width: car.width,
        height: car.height,
      },
    )) continue;
    currentContacts.add(car);
    if (contacts.has(car)) continue;
    if (crashCooldown > 0) continue;
    if (car.oncoming) {
      const closingSpeed = drivetrain.speed + car.speed;
      drivetrain.speed = Math.max(0, drivetrain.speed * 0.2);
      drivetrain.notifyCrash();
      player.separateFrom(car.mesh.position.x, car.mesh.position.z, 1.5);
      audio.crash();
      crashCount += 1;
      cleanStreak = 0;
      gapping.recordHit();
      cameraShake = closingSpeed > 25 ? 3.5 : 2.2;
      crashCooldown = 1.2;
      showMessage('Head-on! Combo reset');
    } else {
      drivetrain.crash(car.speed);
      player.separateFrom(car.mesh.position.x, car.mesh.position.z, 1);
      audio.crash();
      crashCount += 1;
      cleanStreak = 0;
      gapping.recordHit();
      cameraShake = 1.2;
      crashCooldown = 1;
      showMessage('Hit! Combo reset');
    }
  }
  contacts.clear();
  for (const car of currentContacts) contacts.add(car);
}

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  elapsedTime += dt;
  if (dt * 1000 > 22) slowFrameSamples = Math.min(180, slowFrameSamples + 1);
  else slowFrameSamples = Math.max(0, slowFrameSamples - 1);
  billboards.setDensityScale(slowFrameSamples > 120 ? 0.5 : 1);
  const input = getControls();
  if (active) {
    crashCooldown = Math.max(0, crashCooldown - dt);
    const clutch = updateClutchPedal(dt);
    const originShift = track.updateWindow(player.progress);
    player.rebase(originShift);
    nuke.rebase(originShift);
    world.camera.position.sub(originShift);
    billboards.update(player.progress, track);
    const gapsBefore = new Map<TrafficCar, number>();
    for (const car of traffic.cars) gapsBefore.set(car, track.signedGap(player.progress, car.distance));
    player.update(dt, input.steer, {
      throttle: input.throttle ? 1 : 0,
      brake: input.brake ? 1 : 0,
      clutch,
      handbrake: input.handbrake ? 1 : 0,
    });
    if (drivetrain.kmh > topSpeedKmh) topSpeedKmh = drivetrain.kmh;
    if (player.respawnedThisFrame) audio.cancelExhaustEvents();
    const wrongWay = document.getElementById('wrong-way');
    wrongWay?.classList.toggle('active', player.lateral < 0);
    if (drivetrain.gear !== lastGear) {
      audio.shift();
      lastGear = drivetrain.gear;
    }
    traffic.update(dt, player.progress);
    for (const car of traffic.cars) {
      if (!car.oncoming) continue;
      const gap = Math.abs(track.signedGap(player.progress, car.distance));
      if (gap < 60 && !passedOncoming.has(car)) {
        passedOncoming.add(car);
        audio.passBy();
        if (gap < 25 && player.lateral < 0) audio.horn();
      }
      if (gap > 80) passedOncoming.delete(car);
    }
    for (const car of traffic.cars) {
      const gapBefore = gapsBefore.get(car);
      if (gapBefore !== undefined && gapBefore > 0 && track.signedGap(player.progress, car.distance) <= 0) {
        passedCount += 1;
        cleanStreak += 1;
        const carLat = track.nearestPoint(car.mesh.position.x, car.mesh.position.z, car.distance, 30).lateral;
        const edgeClearance = Math.max(0, Math.abs(player.lateral - carLat) - (player.width + car.width) / 2);
        const gapEvent = gapping.recordPass(car, edgeClearance, Math.abs(drivetrain.kmh), car.oncoming);
        if (gapEvent) {
          showGapPopup(gapEvent);
          gappingSfx.playCloseCall(gapEvent.rating, gapEvent.combo, gapEvent.threaded);
          if (gapEvent.rating === 'razor' || gapEvent.threaded) {
            cameraShake = Math.max(cameraShake, 0.35);
          }
        }
      }
    }
    checkTrafficCollisions();
    setRunHintVisible(gapping.elapsedS < 5.0);
    const rankedEnded = gapping.update(dt, Math.abs(drivetrain.kmh));
    if (rankedEnded) {
      finishRunWithReceipt();
    }
    if (mapSettings.timePasses) {
      lightingHour = (lightingHour + dt / 120) % 24;
    }
    audio.update({
      rpm: drivetrain.rpm,
      redline: drivetrain.stats.redline,
      cylinders: drivetrain.stats.preset?.cylinders ?? 4,
      throttle: input.throttle ? 1 : 0,
      speed: drivetrain.speed,
      dt,
      stalled: !drivetrain.engineOn,
      revLimit: drivetrain.status === 'revlimit',
      wheelspin: drivetrain.status === 'wheelspin',
      skidding: player.skidding,
      slipRatio: drivetrain.wheelSlipRatio,
      braking: input.brake || input.handbrake ? 1 : 0,
      offRoad: player.offRoad,
      blowOff: drivetrain.blowOffEvent,
      boost: drivetrain.boost,
      exhaust: drivetrain.exhaust,
      soundProfile: drivetrain.stats.preset?.sound ?? DEFAULT_SOUND_PROFILE,
      transmission: drivetrain.transmissionKind,
    });
    if (drivetrain.events.length > 0) {
      showMessage(drivetrain.events.join(' · '));
      drivetrain.events.length = 0;
    }
  }

  // Tesla Easter Egg: tactical nuke between 2000 m and 3000 m!
  if (started && nuke.currentPhase !== 'idle') {
    const nukeState = nuke.update(dt, player.distance, player.mesh.position, player.forward, active);
    setNukeWarning(nukeState.warningActive);
    setNukeFlash(nukeState.flashOpacity);
    if (nukeState.shake > cameraShake) cameraShake = nukeState.shake;
    if (nukeState.justDetonated) {
      active = false;
      stopHeartbeats();
      audio.suspend().catch((error: unknown) => console.error('Unable to stop engine audio:', error));
      showMessage('NO AUTOMATIC ALLOWED!');
    }
    if (nukeState.showRunOver && !nukeRunOverShown) {
      nukeRunOverShown = true;
      showNukeRunOver({
        distance: player.distance,
        topSpeedKmh,
        passed: passedCount,
        streak: cleanStreak,
      });
    }
  }

  const renderHour = mapSettings.timePasses ? lightingHour : mapSettings.hour;
  const lighting = timeOfDayLighting(renderHour);
  updateWorldLighting(world, lighting, mapSettings.quality, player.mesh.position, elapsedTime);
  weatherManager?.update(dt, world.camera.position);
  const nightIntensity = Math.max(0, Math.min(1, (-lighting.sunAltitude + 0.15) * 1.3));
  setNightLights(nightIntensity, world.skyUniforms.skyLow.value as THREE.Color);
  traffic.setNightLights(nightIntensity);
  updateHeadlightRig(headlightRig!, player.mesh.position, player.heading, nightIntensity);

  // Real-time planar wet-road reflection sized for 8-lane expressway!
  const wetness = mapSettings.weather === 'heavy-rain'
    ? 1.0
    : mapSettings.weather === 'rain'
      ? 0.72
      : mapSettings.quality === 'high'
        ? 0.16
        : 0;
  const roadAnchor = track.sample(player.progress, 0);
  const roadHeading = Math.atan2(-roadAnchor.tangent.x, -roadAnchor.tangent.z);
  world.updatePlanarReflection(
    roadAnchor.position.clone().add(new THREE.Vector3(0, 0.35, 0)),
    roadHeading,
    roadAnchor.pitch,
    wetness,
    mapSettings.quality,
  );

  updateCamera(dt);
  const rpmRatio = Math.max(0, Math.min(1, drivetrain.rpm / Math.max(1, drivetrain.stats.redline)));
  cabinRig.update(dt, started && !lookBackHeld && cameraMode === 'cabin', player.currentSteerAngle, rpmRatio, Math.abs(drivetrain.kmh));
  const surfaceLabel = player.offRoad
    ? 'OFF-ROAD'
    : mapSettings.weather === 'snowfall'
      ? 'SNOW'
      : mapSettings.weather === 'rain' || mapSettings.weather === 'heavy-rain'
        ? 'WET'
        : 'DRY';
  updateHud(drivetrain, input, player.distance, gapping.hits, passedCount, {
    topSpeedKmh,
    streak: cleanStreak,
    surfaceLabel,
  });
  updateGappingHud(gapping);

  if (active) {
    const roadPts: { x: number; z: number }[] = [];
    for (let d = -60; d <= 360; d += 20) {
      const p = track.sample(player.progress + d).position;
      roadPts.push({ x: p.x, z: p.z });
    }
    const trafficPts = traffic.cars.map((c) => ({
      x: c.mesh.position.x,
      z: c.mesh.position.z,
      oncoming: c.oncoming,
    }));
    updateMinimap(player.x, player.z, player.heading, roadPts, trafficPts);
  }

  world.renderFrame(mapSettings.quality, Math.abs(drivetrain.kmh), nightIntensity);
  requestAnimationFrame(frame);
}

window.addEventListener('keydown', (event) => {
  const tag = (event.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (event.key.toLowerCase() === 'b') lookBackHeld = true;
});
window.addEventListener('keyup', (event) => {
  if (event.key.toLowerCase() === 'b') lookBackHeld = false;
});
window.addEventListener('blur', () => { lookBackHeld = false; });

requestAnimationFrame(frame);
