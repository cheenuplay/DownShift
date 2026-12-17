import * as THREE from 'three';
import { EngineAudio, type EngineSoundMode } from './audio';
import { Drivetrain } from './drivetrain';
import {
  PLAYER_HEIGHT,
  PLAYER_RIDE_HEIGHT,
  PlayerCar,
  vehiclesOverlap,
} from './player';
import { createScene } from './scene';
import { LoopTrack } from './track';
import { type TrafficCar, TrafficManager } from './traffic';
import { getControls, initializeUi, showMessage, updateClutchPedal, updateHud } from './ui';
import { VEHICLE_RIDE_HEIGHT } from './vehicles';
import { BillboardManager } from './billboards';
import { DEFAULT_SOUND_PROFILE } from './car-presets';

const DEFAULT_STATS = { hp: 200, massKg: 1200, redline: 7000, gearing: 1, grip: 1, engineType: 'na' as const, abs: true };
const container = document.getElementById('game');
if (!container) throw new Error('Missing game container');

const world = createScene(container);
const track = new LoopTrack(world.scene);
const drivetrain = new Drivetrain(DEFAULT_STATS);
const player = new PlayerCar(world.scene, track, drivetrain);
const traffic = new TrafficManager(world.scene, track);
const billboards = new BillboardManager(world.scene);
const audio = new EngineAudio();
audio.setExhaustEventHandler((event, flameSize) => {
  player.triggerExhaustFlames(event.intensity, flameSize);
});

let active = false;
let started = false;
let hoodView = false;
let trafficDensity = 4;
let oncomingDensity = 3;
let lastGear = 0;
let crashCount = 0;
let passedCount = 0;
let cameraShake = 0;
let crashCooldown = 0;
let lastFrame = performance.now();
let slowFrameSamples = 0;
const contacts = new Set<TrafficCar>();
const passedOncoming = new Set<TrafficCar>();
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
  void fetch('/api/heartbeat', {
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
  lastGear = 0;
  contacts.clear();
  passedOncoming.clear();
  crashCooldown = 0;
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

initializeUi(drivetrain, {
  start: (seed) => {
    if (remotelyBanned) {
      showMessage('ACCESS BLOCKED BY SERVER');
      return track.seed;
    }
    const isNewSeed = seed.trim().length === 0;
    resetRun(seed);
    if (isNewSeed) {
      void fetch('/api/seed', {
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
    stopHeartbeats();
    audio.suspend().catch((error: unknown) => console.error('Unable to stop engine audio:', error));
  },
  setCameraMode: (mode) => { hoodView = mode === 'hood'; },
  toggleMute: () => { showMessage(audio.toggleMute() ? 'AUDIO MUTED' : 'AUDIO ON'); },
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
  clutchAssist: (enabled) => { drivetrain.clutchAssist = enabled; },
  setAbs: (enabled) => { drivetrain.abs = enabled; },
  setBillboards: (enabled) => billboards.setEnabled(enabled),
  setVehicle: (preset, color) => {
    player.setVehicle(preset, color);
    audio.setVehicle(preset);
  },
});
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
  if (hoodView) {
    desired.copy(playerPosition).addScaledVector(forward, 2.5);
    desired.y += 1.35;
    target.addScaledVector(forward, 15);
    target.y += 0.9;
  } else {
    desired.copy(playerPosition).addScaledVector(forward, -10.5);
    desired.y += 5.2 + Math.min(player.drivetrain.speed * 0.025, 1.2);
    target.addScaledVector(forward, 7);
  }
  const desiredProjection = track.nearestPoint(desired.x, desired.z, player.progress, 100);
  const desiredGround = track.sample(desiredProjection.distance, desiredProjection.lateral).position.y;
  desired.y = Math.max(desired.y, desiredGround + (hoodView ? 1.2 : 2.2));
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
    const alpha = THREE.MathUtils.clamp(1 - Math.exp(-5 * Math.max(0, dt)), 0, 1);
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
      cameraShake = closingSpeed > 25 ? 3.5 : 2.2;
      crashCooldown = 1.2;
      showMessage('Head-on!');
    } else {
      drivetrain.crash(car.speed);
      player.separateFrom(car.mesh.position.x, car.mesh.position.z, 1);
      audio.crash();
      crashCount += 1;
      cameraShake = 1.2;
      crashCooldown = 1;
      showMessage('CRASH! Speed reduced');
    }
  }
  contacts.clear();
  for (const car of currentContacts) contacts.add(car);
}

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (dt * 1000 > 22) slowFrameSamples = Math.min(180, slowFrameSamples + 1);
  else slowFrameSamples = Math.max(0, slowFrameSamples - 1);
  billboards.setDensityScale(slowFrameSamples > 120 ? 0.5 : 1);
  const input = getControls();
  if (active) {
    crashCooldown = Math.max(0, crashCooldown - dt);
    const clutch = updateClutchPedal(dt);
    const originShift = track.updateWindow(player.progress);
    player.rebase(originShift);
    world.camera.position.sub(originShift);
    billboards.update(player.progress, track);
    const gapsBefore = new Map<TrafficCar, number>();
    for (const car of traffic.cars) gapsBefore.set(car, track.signedGap(player.progress, car.distance));
    player.update(dt, input.steer, {
      throttle: input.throttle ? 1 : 0,
      brake: input.brake ? 1 : 0,
      clutch,
    });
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
      }
    }
    checkTrafficCollisions();
    audio.update({
      rpm: drivetrain.rpm,
      redline: drivetrain.stats.redline,
      cylinders: drivetrain.stats.preset?.cylinders ?? 4,
      throttle: input.throttle ? 1 : 0,
      speed: drivetrain.speed,
      dt,
      stalled: drivetrain.stalled,
      revLimit: drivetrain.status === 'revlimit',
      wheelspin: drivetrain.status === 'wheelspin',
      skidding: player.skidding,
      braking: input.brake ? 1 : 0,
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

  updateCamera(dt);
  updateHud(drivetrain, input, player.distance, crashCount, passedCount);
  world.renderer.render(world.scene, world.camera);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
