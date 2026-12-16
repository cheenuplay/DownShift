import type * as THREE from 'three';
import { createVehicleModel } from './vehicles';
import { LANE_OFFSETS, LoopTrack } from './track';

const TRAFFIC_COLORS = [0x4c8794, 0xa34b3f, 0xc4c5bd, 0x566a4b, 0x625e84];

export interface TrafficCar {
  mesh: THREE.Group;
  lane: number;
  distance: number;
  speed: number;
  targetSpeed: number;
  length: number;
  width: number;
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
      if (car.distance < playerDistance - 110 || car.distance > playerDistance + 600) {
        car.distance = playerDistance + 350 + this.track.road.randomAt(playerDistance, car.lane + 97) * 130;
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
      const sameLane = this.cars.filter((car) => car.lane === lane);
      const lastDistance = sameLane.reduce(
        (latest, car) => Math.max(latest, car.distance),
        playerDistance + 20,
      );
      const distance = Math.max(playerDistance + 25 + index * 480 / Math.max(1, targetCount), lastDistance + 24);
      const mesh = createVehicleModel(color, truck);
      const laneSpeed = 16 + lane * 2.5;
      const targetSpeed = Math.min(26, laneSpeed + this.track.road.randomAt(distance, index + 31) * 2);
      const car: TrafficCar = {
        mesh,
        lane,
        distance,
        speed: targetSpeed,
        targetSpeed,
        length: truck ? 6.8 : 4.25,
        width: truck ? 2 : 1.82,
      };
      this.cars.push(car);
      this.scene.add(mesh);
      this.place(car);
    }
  }

  private place(car: TrafficCar): void {
    const point = this.track.point(car.distance, LANE_OFFSETS[car.lane]);
    const tangent = this.track.tangent(car.distance);
    car.mesh.position.set(point.x, 0, point.z);
    car.mesh.rotation.y = Math.atan2(tangent.x, tangent.z);
  }
}
