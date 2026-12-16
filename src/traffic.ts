import type * as THREE from 'three';
import { createVehicleModel } from './vehicles';
import { LANE_OFFSETS, LoopTrack } from './track';

const TRAFFIC_COLORS = [0x4c8794, 0xa34b3f, 0xc4c5bd, 0x566a4b, 0x625e84];

export interface TrafficCar {
  mesh: THREE.Group;
  lane: number;
  progress: number;
  speed: number;
  targetSpeed: number;
  length: number;
}

export class TrafficManager {
  readonly cars: TrafficCar[] = [];

  constructor(private readonly scene: THREE.Scene, private readonly track: LoopTrack) {}

  setDensity(density: number): void {
    for (const car of this.cars) this.scene.remove(car.mesh);
    this.cars.length = 0;
    const count = Math.min(24, Math.max(0, Math.round(density * 2.4)));
    if (count === 0) return;

    const spacing = this.track.length / count;
    for (let i = 0; i < count; i += 1) {
      const lane = i % LANE_OFFSETS.length;
      const truck = i % 5 === 3;
      const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const mesh = createVehicleModel(color, truck);
      const progress = (i / count + (Math.random() - 0.5) * 0.12 / count + 1) % 1;
      const targetSpeed = Math.min(26, 16 + lane * 3 + Math.random() * 4);
      const car: TrafficCar = { mesh, lane, progress, speed: targetSpeed, targetSpeed, length: truck ? 6.8 : 4.25 };
      this.cars.push(car);
      this.scene.add(mesh);
      this.place(car);
      if (spacing < 20) car.speed = Math.min(car.speed, 16);
    }
  }

  update(dt: number): void {
    for (const car of this.cars) {
      let nearestAhead = Number.POSITIVE_INFINITY;
      for (const other of this.cars) {
        if (other === car || other.lane !== car.lane) continue;
        const gap = this.track.forwardGap(car.progress, other.progress);
        if (gap > 0.1) nearestAhead = Math.min(nearestAhead, gap);
      }

      const safeGap = 20 + car.speed * 0.55;
      if (nearestAhead < safeGap) {
        car.speed = Math.max(10, Math.min(car.speed, car.targetSpeed * (nearestAhead / safeGap)));
      } else {
        car.speed = Math.min(car.targetSpeed, car.speed + dt * 1.4);
      }

      car.progress = this.track.advance(car.progress, car.speed * dt);
      this.place(car);
    }
  }

  private place(car: TrafficCar): void {
    const point = this.track.point(car.progress, LANE_OFFSETS[car.lane]);
    const tangent = this.track.tangent(car.progress);
    car.mesh.position.set(point.x, 0, point.z);
    car.mesh.rotation.y = Math.atan2(tangent.x, tangent.z);
  }
}
