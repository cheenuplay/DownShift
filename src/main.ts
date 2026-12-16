import * as THREE from 'three';
import { EngineAudio } from './audio';
import { Drivetrain } from './drivetrain';
import { PLAYER_LENGTH, PLAYER_WIDTH, PlayerCar, vehiclesOverlap } from './player';
import { createScene } from './scene';
import { LoopTrack } from './track';
import { type TrafficCar, TrafficManager } from './traffic';
import { getControls, initializeUi, showMessage, updateClutchPedal, updateHud } from './ui';

const DEFAULT_STATS = { hp: 200, massKg: 1200, redline: 7000, finalDrive: 3.7, grip: 1 };
const container = document.getElementById('game');
if (!container) throw new Error('Missing game container');

const world = createScene(container);
const track = new LoopTrack(world.scene);
const drivetrain = new Drivetrain(DEFAULT_STATS);
const player = new PlayerCar(world.scene, track, drivetrain);
const traffic = new TrafficManager(world.scene, track);
const audio = new EngineAudio();

let active = false;
let started = false;
let hoodView = false;
let trafficDensity = 4;
let lastGear = 0;
let crashCount = 0;
let passedCount = 0;
let cameraShake = 0;
let lastFrame = performance.now();
const contacts = new Set<TrafficCar>();

function resetRun(seed: string): void {
  track.reset(seed);
  player.reset();
  traffic.setDensity(trafficDensity, player.progress);
  crashCount = 0;
  passedCount = 0;
  lastGear = 0;
  contacts.clear();
}

function pauseGame(): void {
  if (!active) return;
  active = false;
  audio.suspend().catch((error: unknown) => console.error('Unable to pause engine audio:', error));
}

function resumeGame(): void {
  if (!started) return;
  lastFrame = performance.now();
  active = true;
  audio.resume().catch((error: unknown) => console.error('Unable to resume engine audio:', error));
}

initializeUi(drivetrain, {
  start: (seed) => {
    resetRun(seed);
    started = true;
    active = true;
    audio.start().catch((error: unknown) => console.error('Unable to start engine audio:', error));
    return track.seed;
  },
  menu: () => {
    active = false;
    started = false;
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
    audio.suspend().catch((error: unknown) => console.error('Unable to stop engine audio:', error));
  },
  setCameraMode: (mode) => { hoodView = mode === 'hood'; },
  toggleMute: () => { showMessage(audio.toggleMute() ? 'AUDIO MUTED' : 'AUDIO ON'); },
  setVolume: (channel, value) => audio.setVolume(channel, value),
  trafficDensity: (value) => {
    trafficDensity = value;
    traffic.setDensity(value, player.progress);
  },
  clutchAssist: (enabled) => { drivetrain.clutchAssist = enabled; },
});
traffic.setDensity(trafficDensity);

function updateCamera(dt: number): void {
  const forward = player.forward;
  const position = player.mesh.position;
  const target = new THREE.Vector3(position.x, 1, position.z);
  const desired = new THREE.Vector3();
  if (hoodView) {
    desired.copy(position).addScaledVector(forward, 2.5);
    desired.y += 1.7;
    target.addScaledVector(forward, 15);
    target.y = 1.3;
  } else {
    desired.copy(position).addScaledVector(forward, -10.5);
    desired.y += 5.2;
    target.addScaledVector(forward, 7);
  }
  if (cameraShake > 0) {
    desired.x += (Math.random() - 0.5) * cameraShake;
    desired.y += (Math.random() - 0.5) * cameraShake;
    cameraShake = Math.max(0, cameraShake - dt * 2.8);
  }
  world.camera.position.lerp(desired, 1 - Math.exp(-dt * 5));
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
        heading: player.heading,
        length: PLAYER_LENGTH,
        width: PLAYER_WIDTH,
      },
      {
        x: car.mesh.position.x,
        z: car.mesh.position.z,
        heading: car.mesh.rotation.y,
        length: car.length,
        width: car.width,
      },
    )) continue;
    currentContacts.add(car);
    if (contacts.has(car)) continue;
    drivetrain.crash(car.speed);
    audio.crash();
    crashCount += 1;
    cameraShake = 1.2;
    showMessage('CRASH! Speed reduced');
  }
  contacts.clear();
  for (const car of currentContacts) contacts.add(car);
}

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  const input = getControls();
  if (active) {
    const clutch = updateClutchPedal(dt);
    const originShift = track.updateWindow(player.progress);
    player.rebase(originShift);
    world.camera.position.sub(originShift);
    const gapsBefore = new Map<TrafficCar, number>();
    for (const car of traffic.cars) gapsBefore.set(car, track.signedGap(player.progress, car.distance));
    player.update(dt, input.steer, {
      throttle: input.throttle ? 1 : 0,
      brake: input.brake ? 1 : 0,
      clutch,
    });
    if (drivetrain.gear !== lastGear) {
      audio.shift();
      lastGear = drivetrain.gear;
    }
    traffic.update(dt, player.progress);
    for (const car of traffic.cars) {
      const gapBefore = gapsBefore.get(car);
      if (gapBefore !== undefined && gapBefore > 0 && track.signedGap(player.progress, car.distance) <= 0) {
        passedCount += 1;
      }
    }
    checkTrafficCollisions();
    audio.update({
      rpm: drivetrain.rpm,
      throttle: input.throttle ? 1 : 0,
      speed: drivetrain.speed,
      stalled: drivetrain.stalled,
      revLimit: drivetrain.status === 'revlimit',
      wheelspin: drivetrain.status === 'wheelspin',
      skidding: player.skidding,
      braking: input.brake ? 1 : 0,
      offRoad: player.offRoad,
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
