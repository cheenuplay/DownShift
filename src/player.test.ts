import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Drivetrain } from './drivetrain';
import { PlayerCar, vehiclesOverlap } from './player';
import { LoopTrack } from './track';

const stats = { hp: 200, massKg: 1200, redline: 7000, finalDrive: 3.7, grip: 1 };
const clutchIn = { throttle: 0, brake: 0, clutch: 1 };

function createPlayer(): PlayerCar {
  const scene = new THREE.Scene();
  const track = new LoopTrack(scene, 'player-test');
  return new PlayerCar(scene, track, new Drivetrain(stats));
}

describe('PlayerCar', () => {
  it('does not yaw from steering input while stationary', () => {
    const player = createPlayer();
    player.update(0.1, 1, clutchIn);
    expect(player.heading).toBeCloseTo(0);
  });

  it('steers in world space and loses cornering force beyond tire grip', () => {
    const player = createPlayer();
    const startX = player.x;
    player.drivetrain.speed = 10;
    player.update(0.1, 1, clutchIn);
    expect(player.x).toBeGreaterThan(startX);
    expect(player.heading).toBeGreaterThan(0);
    expect(player.skidding).toBe(true);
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
    expect(player.lateral).toBeCloseTo(-1.8);
    expect(player.drivetrain.speed).toBe(0);
    expect(player.drivetrain.events).toContain('RESPAWNED TO ROAD');
  });
});

describe('world-space vehicle collisions', () => {
  const vehicle = { x: 0, z: 0, heading: 0, length: 4.4, width: 1.9 };

  it('detects overlapping rectangles along their actual headings', () => {
    expect(vehiclesOverlap(vehicle, { ...vehicle, z: 4 })).toBe(true);
    expect(vehiclesOverlap(vehicle, { ...vehicle, z: 5 })).toBe(false);
    expect(vehiclesOverlap(vehicle, { ...vehicle, x: 2, heading: Math.PI / 2 })).toBe(true);
  });
});
