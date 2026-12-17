import * as THREE from 'three';
import {
  buildTrafficModel,
  setBrakeLights,
  setCarWheels,
  type TrafficBodyType,
  VEHICLE_RIDE_HEIGHT,
} from './car-models';
import { LANE_OFFSETS, LoopTrack, ONCOMING_LANE_OFFSETS, SAME_DIRECTION_LANE_OFFSETS } from './track';

const TRAFFIC_COLORS = [0x4c8794, 0xa34b3f, 0xc4c5bd, 0x566a4b, 0x625e84];
const TRAFFIC_SPAWN_AHEAD = 600;
const MIN_SPAWN_GAP = 24;
const TRAFFIC_BODY_TYPES: readonly TrafficBodyType[] = ['hatchback', 'sedan', 'suv'];
const ONCOMING_BODY_TYPES: readonly TrafficBodyType[] = ['hatchback', 'sedan', 'suv', 'truck'];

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
  oncoming: boolean;
  truck: boolean;
  bodyType: TrafficBodyType;
  wheelSpinAngle: number;
}

export class TrafficManager {
  readonly cars: TrafficCar[] = [];
  private density = 4;
  private oncomingDensity = 3;

  constructor(private readonly scene: THREE.Scene, private readonly track: LoopTrack) {}

  setDensity(density: number, playerDistance = 0): void {
    this.density = Math.max(0, Math.min(10, density));
    for (const car of this.cars) this.scene.remove(car.mesh);
    this.cars.length = 0;
    this.fillPopulation(playerDistance);
  }

  setOncomingDensity(density: number, playerDistance = 0): void {
    this.oncomingDensity = Math.max(0, Math.min(10, density));
    for (const car of this.cars) this.scene.remove(car.mesh);
    this.cars.length = 0;
    this.fillPopulation(playerDistance);
  }

  update(dt: number, playerDistance: number): void {
    for (const car of this.cars) {
      const previousSpeed = car.speed;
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

      car.wheelSpinAngle += car.speed / (car.truck ? 0.48 : 0.34) * dt;
      setCarWheels(car.mesh, car.wheelSpinAngle, 0);
      setBrakeLights(car.mesh, car.speed < previousSpeed - 0.01);
      car.distance = this.track.advance(car.distance, (car.oncoming ? -1 : 1) * car.speed * dt);
      this.place(car);
    }
    for (const car of this.cars) {
      if (
        (!car.oncoming && car.distance < playerDistance - 110) ||
        (car.oncoming && (car.distance < playerDistance - 50 || car.distance > playerDistance + 600))
      ) {
        const desired = car.oncoming
          ? playerDistance + 450 + this.track.road.randomAt(playerDistance, car.lane + 97) * 100
          : playerDistance + TRAFFIC_SPAWN_AHEAD + this.track.road.randomAt(playerDistance, car.lane + 97) * 180;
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
      const laneIndex = index % SAME_DIRECTION_LANE_OFFSETS.length;
      const truck = index % 10 === 5;
      const lane = truck ? 3 : 2 + laneIndex;
      const color = TRAFFIC_COLORS[Math.floor(this.track.road.randomAt(playerDistance, index + 7) * TRAFFIC_COLORS.length)];
      const bodyType = truck
        ? 'truck'
        : TRAFFIC_BODY_TYPES[
          Math.floor(this.track.road.randomAt(playerDistance, index + 19) * TRAFFIC_BODY_TYPES.length)
        ] ?? 'sedan';
      const desired = playerDistance + TRAFFIC_SPAWN_AHEAD + index * MIN_SPAWN_GAP;
      const distance = this.nextSpawnDistance(lane, desired);
      const length = truck ? 8 : 4.25;
      const width = truck ? 2 : 1.82;
      const mesh = buildTrafficModel(bodyType, color, length, width);
      const laneSpeed = 16 + lane * 2.5;
      const targetSpeed = Math.min(26, laneSpeed + this.track.road.randomAt(distance, index + 31) * 2);
      const car: TrafficCar = {
        mesh,
        lane,
        distance,
        heading: 0,
        speed: targetSpeed,
        targetSpeed,
        length,
        width,
        height: truck ? 2.3 : 1.55,
        oncoming: false,
        truck,
        bodyType,
        wheelSpinAngle: 0,
      };
      this.cars.push(car);
      this.scene.add(mesh);
      this.place(car);
    }
    const oncomingCount = Math.min(12, this.oncomingDensity);
    let oncomingIndex = 0;
    while (this.cars.filter((car) => car.oncoming).length < oncomingCount) {
      const lane = oncomingIndex % ONCOMING_LANE_OFFSETS.length;
      const index = this.cars.length + oncomingIndex;
      const desired = playerDistance + 450 + oncomingIndex * 95
        + this.track.road.randomAt(playerDistance, index + 53) * 100;
      const distance = this.nextSpawnDistance(lane, desired);
      const speed = 18 + this.track.road.randomAt(distance, index + 71) * 12;
      const bodyType = ONCOMING_BODY_TYPES[
        Math.floor(this.track.road.randomAt(distance, index + 83) * ONCOMING_BODY_TYPES.length)
      ] ?? 'sedan';
      const length = bodyType === 'truck' ? 8 : 4.25;
      const width = bodyType === 'truck' ? 2 : 1.82;
      const mesh = buildTrafficModel(
        bodyType,
        TRAFFIC_COLORS[index % TRAFFIC_COLORS.length],
        length,
        width,
      );
      const car: TrafficCar = {
        mesh,
        lane,
        distance,
        heading: Math.PI,
        speed,
        targetSpeed: speed,
        length,
        width,
        height: bodyType === 'truck' ? 2.3 : 1.55,
        oncoming: true,
        truck: bodyType === 'truck',
        bodyType,
        wheelSpinAngle: 0,
      };
      this.cars.push(car);
      this.scene.add(mesh);
      this.place(car);
      oncomingIndex += 1;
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
    const forward = car.oncoming ? surface.tangent.clone().negate() : surface.tangent;
    car.mesh.position.copy(surface.position).addScaledVector(surface.normal, VEHICLE_RIDE_HEIGHT);
    car.heading = Math.atan2(-forward.x, -forward.z);
    const orientation = new THREE.Matrix4().makeBasis(
      surface.normal.clone().cross(forward).normalize(),
      surface.normal,
      forward,
    );
    car.mesh.quaternion.setFromRotationMatrix(orientation);
  }
}
