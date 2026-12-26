import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LANE_OFFSETS, LoopTrack } from './track';
import { TrafficManager } from './traffic';
import { VEHICLE_RIDE_HEIGHT } from './vehicles';

describe('traffic road placement', () => {
  it('keeps sampled cars on the elevated road across random lanes and distances', () => {
    const scene = new THREE.Scene();
    const track = new LoopTrack(scene, 'traffic-height-test');
    const traffic = new TrafficManager(scene, track);
    traffic.setDensity(1);
    const car = traffic.cars[0];
    if (!car) throw new Error('Traffic manager did not create its first car');

    let state = 0x4f1bbcdc;
    const random = (): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    };

    for (let i = 0; i < 1000; i += 1) {
      const distance = random() * 20_000;
      const lane = Math.floor(random() * LANE_OFFSETS.length);
      car.distance = distance;
      car.lane = lane;
      traffic.update(0, distance - 200);
      const surface = track.sample(distance, LANE_OFFSETS[lane]);
      const roadPosition = surface.position;
      const carForward = new THREE.Vector3(0, 0, 1)
        .applyQuaternion(car.mesh.quaternion)
        .normalize();

      expect(Number.isFinite(car.mesh.position.y)).toBe(true);
      expect(car.mesh.position.y).toBeCloseTo(roadPosition.y + VEHICLE_RIDE_HEIGHT, 1);
      expect(Number.isFinite(car.mesh.position.x)).toBe(true);
      expect(Number.isFinite(car.mesh.position.z)).toBe(true);
      expect(carForward.distanceTo(surface.tangent)).toBeLessThan(1e-6);
      for (const value of [
        ...surface.position.toArray(),
        ...surface.tangent.toArray(),
        ...surface.normal.toArray(),
        ...surface.lateral.toArray(),
        surface.pitch,
        surface.roll,
        ...car.mesh.quaternion.toArray(),
      ]) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
  }, 15_000);

  it('spawns oncoming cars ahead of the player and 180 degrees opposite', () => {
    const scene = new THREE.Scene();
    const track = new LoopTrack(scene, 'oncoming-test');
    const traffic = new TrafficManager(scene, track);
    traffic.setDensity(0);
    traffic.setOncomingDensity(4);
    const oncoming = traffic.cars.filter((car) => car.oncoming);
    expect(oncoming.length).toBe(4);
    for (const car of oncoming) {
      expect(car.distance).toBeGreaterThanOrEqual(300);
      const surface = track.sample(car.distance, LANE_OFFSETS[car.lane]);
      const carForward = new THREE.Vector3(0, 0, 1)
        .applyQuaternion(car.mesh.quaternion)
        .normalize();
      expect(carForward.distanceTo(surface.tangent.clone().negate())).toBeLessThan(1e-6);
    }
  });

  it('slows oncoming cars for slower traffic ahead in their lane (not behind)', () => {
    const scene = new THREE.Scene();
    const track = new LoopTrack(scene, 'oncoming-gap-test');
    const traffic = new TrafficManager(scene, track);
    traffic.setDensity(0);
    traffic.setOncomingDensity(2);
    const sameLane = traffic.cars.filter((car) => car.oncoming);
    expect(sameLane.length).toBe(2);
    const [lead, follower] = sameLane;
    if (!lead || !follower) throw new Error('Expected two oncoming cars');
    follower.lane = lead.lane;
    // Oncoming travels toward -distance, so lead has SMALLER distance than follower
    lead.distance = 400;
    lead.speed = 10;
    lead.targetSpeed = 10;
    follower.distance = 420;
    follower.speed = 24;
    follower.targetSpeed = 24;

    traffic.update(0.1, 0);
    expect(follower.speed).toBeLessThan(24);
  });
});
