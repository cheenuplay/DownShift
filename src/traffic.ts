import * as THREE from 'three';
import { createVehicleModel, VEHICLE_RIDE_HEIGHT } from './vehicles';
import { LANE_OFFSETS, LoopTrack } from './track';

const TRAFFIC_COLORS = [0x4c8794, 0xa34b3f, 0xc4c5bd, 0x566a4b, 0x625e84];
const TRAFFIC_SPAWN_AHEAD = 600;
const MIN_SPAWN_GAP = 24;

export interface TrafficCar {
  mesh: THREE.Group;
  lane: number;
  distance: number;
  heading: number;
  speed: number;
  targetSpeed: number;
  length: number;
  width: number;
  height: number;
}

export class TrafficManager {
  readonly cars: TrafficCar[] = [];
  private density = 4;

  constructor(private readonly scene: THREE.Scene, private readonly track: LoopTrack) {}

  setDensity(density: number, playerDistance = 0): void {
    this.density = Math.max(0, Math.min(10, density));
    for (const car of this.cars) this.scene.remove(car.mesh);
    this.cars.length = 0;
    this.fillPopulation(playerDistance);
  }

  update(dt: number, playerDistance: number): void {
    for (const car of this.cars) {
      let nearestAhead = Number.POSITIVE_INFINITY;
      for (const other of this.cars) {
        if (other === car || other.lane !== car.lane) continue;
        const gap = this.track.forwardGap(car.distance, other.distance);
        if (gap > 0.1) nearestAhead = Math.min(nearestAhead, gap);
      }

      const safeGap = 20 + car.speed * 0.55;
      if (nearestAhead < safeGap) {
        car.speed = Math.max(10, Math.min(car.speed, car.targetSpeed * (nearestAhead / safeGap)));
      } else {
        car.speed = Math.min(car.targetSpeed, car.speed + dt * 1.4);
      }

      car.distance = this.track.advance(car.distance, car.speed * dt);
      this.place(car);
    }
    for (const car of this.cars) {
      if (car.distance < playerDistance - 110) {
        const desired = playerDistance + TRAFFIC_SPAWN_AHEAD
          + this.track.road.randomAt(playerDistance, car.lane + 97) * 180;
        car.distance = this.nextSpawnDistance(car.lane, desired, car);
        car.speed = car.targetSpeed;
        this.place(car);
      }
    }
    this.fillPopulation(playerDistance);
  }

  private fillPopulation(playerDistance: number): void {
    const targetCount = Math.min(24, Math.round(this.density * 2.4));
    while (this.cars.length < targetCount) {
      const index = this.cars.length;
      const lane = index % LANE_OFFSETS.length;
      const truck = index % 5 === 3;
      const color = TRAFFIC_COLORS[Math.floor(this.track.road.randomAt(playerDistance, index + 7) * TRAFFIC_COLORS.length)];
      const desired = playerDistance + TRAFFIC_SPAWN_AHEAD + index * MIN_SPAWN_GAP;
      const distance = this.nextSpawnDistance(lane, desired);
      const mesh = createVehicleModel(color, truck);
      const laneSpeed = 16 + lane * 2.5;
      const targetSpeed = Math.min(26, laneSpeed + this.track.road.randomAt(distance, index + 31) * 2);
      const car: TrafficCar = {
        mesh,
        lane,
        distance,
        heading: 0,
        speed: targetSpeed,
        targetSpeed,
        length: truck ? 6.8 : 4.25,
        width: truck ? 2 : 1.82,
        height: truck ? 2.3 : 1.55,
      };
      this.cars.push(car);
      this.scene.add(mesh);
      this.place(car);
    }
  }

  private nextSpawnDistance(lane: number, desired: number, excluded?: TrafficCar): number {
    let candidate = desired;
    for (let attempt = 0; attempt <= this.cars.length; attempt += 1) {
      const blocker = this.cars.find((car) =>
        car !== excluded &&
        car.lane === lane &&
        Math.abs(car.distance - candidate) < MIN_SPAWN_GAP,
      );
      if (!blocker) return candidate;
      candidate = blocker.distance + MIN_SPAWN_GAP;
    }
    return candidate;
  }

  private place(car: TrafficCar): void {
    const surface = this.track.sample(car.distance, LANE_OFFSETS[car.lane]);
    car.mesh.position.copy(surface.position).addScaledVector(surface.normal, VEHICLE_RIDE_HEIGHT);
    car.heading = Math.atan2(-surface.tangent.x, -surface.tangent.z);
    const orientation = new THREE.Matrix4().makeBasis(
      surface.normal.clone().cross(surface.tangent).normalize(),
      surface.normal,
      surface.tangent,
    );
    car.mesh.quaternion.setFromRotationMatrix(orientation);
  }
}
