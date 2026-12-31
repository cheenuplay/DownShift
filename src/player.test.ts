import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Drivetrain } from './drivetrain';
import { getCarPreset } from './car-presets';
import {
  advanceBicycle,
  maxSteerAngle,
  PlayerCar,
  steeringFromButtons,
  vehiclesOverlap,
} from './player';
import { MAX_ROAD_CURVATURE } from './road';
import { LoopTrack } from './track';

const stats = { hp: 200, massKg: 1200, redline: 7000, finalDrive: 3.7, grip: 1 };
const clutchIn = { throttle: 0, brake: 0, clutch: 1 };

function headingDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function createPlayer(drivetrain = new Drivetrain(stats)): PlayerCar {
  const scene = new THREE.Scene();
  const track = new LoopTrack(scene, 'player-test');
  return new PlayerCar(scene, track, drivetrain);
}

describe('PlayerCar', () => {
  it('does not yaw from steering input while stationary', () => {
    const player = createPlayer();
    const startingHeading = player.heading;
    player.update(0.1, 1, clutchIn);
    expect(headingDelta(startingHeading, player.heading)).toBeCloseTo(0);
  });

  it('responds immediately to steering while moving without exceeding road curvature', () => {
    const player = createPlayer();
    const speed = 5;
    const dt = 1 / 60;
    const startingHeading = player.heading;
    player.drivetrain.speed = speed;
    player.update(dt, 1, clutchIn);

    const yaw = headingDelta(startingHeading, player.heading);
    expect(yaw).toBeGreaterThan(0);
    expect(yaw / (speed * dt)).toBeLessThanOrEqual(MAX_ROAD_CURVATURE + 1e-12);
  });

  it('keeps turning under low grip instead of dropping to near-zero yaw', () => {
    const player = createPlayer();
    player.steeringCapPercent = 90;
    player.offRoad = true;
    player.drivetrain.speed = 40;
    const startingHeading = player.heading;
    player.update(0.1, 1, clutchIn);

    expect(player.skidding).toBe(true);
    const yaw = headingDelta(startingHeading, player.heading);
    expect(yaw).toBeGreaterThan(0);
    expect(yaw / (40 * 0.1)).toBeGreaterThan(MAX_ROAD_CURVATURE * 0.3);
  });

  it('steers left car-relatively without exceeding the road curvature limit', () => {
    const player = createPlayer();
    const startX = player.x;
    const startZ = player.z;
    const startingHeading = player.heading;
    player.drivetrain.speed = 10;
    player.update(0.1, 1, clutchIn);
    const initialForwardX = -Math.sin(startingHeading);
    const initialForwardZ = -Math.cos(startingHeading);
    const leftwardDisplacement =
      initialForwardZ * (player.x - startX) - initialForwardX * (player.z - startZ);
    expect(leftwardDisplacement).toBeGreaterThan(0);
    expect(headingDelta(startingHeading, player.heading)).toBeGreaterThan(0);
    expect(player.skidding).toBe(false);

    const cappedPose = advanceBicycle(
      { x: 0, z: 0, heading: 0 },
      10,
      Math.PI / 4,
      0.1,
    );
    const curvature = Math.abs(cappedPose.heading) / (10 * 0.1);
    expect(curvature).toBeLessThanOrEqual(MAX_ROAD_CURVATURE + 1e-12);
  });

  it('respects the 35%-90% steering cap and allows disabling the cap', () => {
    const capped = createPlayer();
    capped.steeringCapPercent = 35;
    const cappedStartingHeading = capped.heading;
    capped.drivetrain.speed = 10;
    capped.update(0.1, 1, clutchIn);
    const cappedCurvature = headingDelta(cappedStartingHeading, capped.heading) / (10 * 0.1);
    expect(cappedCurvature).toBeGreaterThan(0);
    expect(cappedCurvature).toBeLessThanOrEqual(MAX_ROAD_CURVATURE * 0.35 + 1e-3);

    const uncapped = createPlayer();
    uncapped.steeringCapEnabled = false;
    const uncappedStartingHeading = uncapped.heading;
    uncapped.drivetrain.speed = 10;
    uncapped.update(0.1, 1, clutchIn);
    expect(headingDelta(uncappedStartingHeading, uncapped.heading) / (10 * 0.1))
      .toBeGreaterThan(MAX_ROAD_CURVATURE);
  });

  it('turns left and right on a flat plane for two seconds at 40 km/h', () => {
    const displacementCrossY = (left: boolean): number => {
      const speed = 40 / 3.6;
      const steer = steeringFromButtons(left, !left);
      const steerAngle = steer * maxSteerAngle(speed);
      const initialForward = { x: 0, z: -1 };
      let pose = { x: 0, z: 0, heading: 0 };
      for (let i = 0; i < 120; i += 1) {
        pose = advanceBicycle(pose, speed, steerAngle, 1 / 60);
      }
      const displacementX = pose.x;
      const displacementZ = pose.z;
      return initialForward.z * displacementX - initialForward.x * displacementZ;
    };

    expect(displacementCrossY(true)).toBeGreaterThan(0);
    expect(displacementCrossY(false)).toBeLessThan(0);
  });

  it('aligns the model nose with the car heading', () => {
    const player = createPlayer();
    player.drivetrain.speed = 8;
    player.update(0.2, 1, clutchIn);
    const modelForward = new THREE.Vector3(0, 0, 1)
      .applyQuaternion(player.mesh.quaternion)
      .normalize();
    expect(modelForward.distanceTo(player.forward)).toBeLessThan(1e-6);
  });

  it('respawns after leaving the road and emits a HUD event', () => {
    const player = createPlayer();
    player.x += 24;
    player.update(0.1, 0, clutchIn);
    expect(player.offRoad).toBe(true);

    for (let i = 0; i < 35; i += 1) {
      player.update(0.1, 0, clutchIn);
      if (player.drivetrain.events.includes('RESPAWNED TO ROAD')) break;
    }

    expect(player.offRoad).toBe(false);
    expect(player.lateral).toBeCloseTo(2.5);
    expect(player.drivetrain.speed).toBe(0);
    expect(player.drivetrain.events).toContain('RESPAWNED TO ROAD');
  });

  it('resets Corvette and BMW presets to neutral on run reset and respawn', () => {
    for (const id of ['corvette-c8-z06', 'bmw-m4-competition']) {
      const preset = getCarPreset(id);
      if (!preset) throw new Error(`Missing preset: ${id}`);
      const player = createPlayer(new Drivetrain({
        hp: preset.peakPowerHp,
        massKg: preset.massKg,
        redline: preset.redline,
        grip: preset.grip,
        preset,
      }));
      player.drivetrain.gear = 1;
      player.reset();
      expect(player.drivetrain.gear).toBe(0);

      player.drivetrain.gear = 3;
      player.x += 24;
      for (let i = 0; i < 40 && !player.respawnedThisFrame; i += 1) {
        player.update(0.1, 0, clutchIn);
      }
      expect(player.respawnedThisFrame).toBe(true);
      expect(player.drivetrain.gear).toBe(0);
    }
  });
});

describe('world-space vehicle collisions', () => {
  const vehicle = {
    x: 0,
    z: 0,
    centerY: 0,
    heading: 0,
    length: 4.4,
    width: 1.9,
    height: 1.55,
  };

  it('detects overlapping rectangles along their actual headings', () => {
    expect(vehiclesOverlap(vehicle, { ...vehicle, z: 4 })).toBe(true);
    expect(vehiclesOverlap(vehicle, { ...vehicle, z: 5 })).toBe(false);
    expect(vehiclesOverlap(vehicle, { ...vehicle, x: 2, heading: Math.PI / 2 })).toBe(true);
    expect(vehiclesOverlap(vehicle, { ...vehicle, centerY: 4 })).toBe(false);
  });
});
