import * as THREE from 'three';
import {
  buildTrafficModel,
  setBrakeLights,
  setCarWheels,
  type TrafficBodyType,
  VEHICLE_RIDE_HEIGHT,
} from './car-models';
import { cloneTrafficGlb, preloadTrafficModels } from './car-glb-loader';
import { LANE_OFFSETS, LoopTrack, ONCOMING_LANE_OFFSETS, SAME_DIRECTION_LANE_OFFSETS } from './track';

const TRAFFIC_COLORS = [0x4c8794, 0xa34b3f, 0xc4c5bd, 0x566a4b, 0x625e84, 0xd4a448, 0x3b4d63];
const TRAFFIC_SPAWN_AHEAD = 650;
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
  private nightIntensity = 0;

  constructor(private readonly scene: THREE.Scene, private readonly track: LoopTrack) {
    void preloadTrafficModels().then(() => {
      if (this.cars.length > 0) this.rebuildWithGlbs();
    });
  }

  private rebuildWithGlbs(): void {
    for (let i = 0; i < this.cars.length; i += 1) {
      const car = this.cars[i]!;
      if (car.mesh.name.startsWith('traffic-glb-')) continue;
      const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length] ?? 0x4c8794;
      const glbMesh = cloneTrafficGlb(car.bodyType, color, car.length, car.width, i);
      if (!glbMesh) continue;
      this.scene.remove(car.mesh);
      car.mesh = glbMesh;
      this.applyTrafficHeadlights(car.mesh, this.nightIntensity);
      this.scene.add(car.mesh);
      this.place(car);
    }
  }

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

  setNightLights(intensity: number): void {
    const alpha = Math.max(0, Math.min(1, intensity));
    if (Math.abs(alpha - this.nightIntensity) < 0.02) return;
    this.nightIntensity = alpha;
    for (const car of this.cars) {
      this.applyTrafficHeadlights(car.mesh, alpha);
    }
  }

  // No boxy floating headlight meshes to toggle on real GLB traffic; skip cleanly!
  private applyTrafficHeadlights(_root: THREE.Object3D, _alpha: number): void {}

  update(dt: number, playerDistance: number): void {
    for (const car of this.cars) {
      const previousSpeed = car.speed;
      let nearestAhead = Number.POSITIVE_INFINITY;
      for (const other of this.cars) {
        if (other === car || other.lane !== car.lane) continue;
        // Oncoming traffic travels toward -distance, so "ahead" is smaller distance!
        const gap = car.oncoming
          ? this.track.forwardGap(other.distance, car.distance)
          : this.track.forwardGap(car.distance, other.distance);
        if (gap > 0.1) nearestAhead = Math.min(nearestAhead, gap);
      }

      const safeGap = 22 + car.speed * 0.65;
      if (nearestAhead < safeGap) {
        car.speed = Math.max(8, Math.min(car.speed, car.targetSpeed * (nearestAhead / safeGap)));
      } else {
        car.speed = Math.min(car.targetSpeed, car.speed + dt * 1.8);
      }

      car.wheelSpinAngle += car.speed / (car.truck ? 0.48 : 0.34) * dt;
      setCarWheels(car.mesh, car.wheelSpinAngle, 0);
      setBrakeLights(car.mesh, car.speed < previousSpeed - 0.01);
      car.distance = this.track.advance(car.distance, (car.oncoming ? -1 : 1) * car.speed * dt);
      this.place(car);
    }

    for (const car of this.cars) {
      if (
        (!car.oncoming && (car.distance < playerDistance - 110 || car.distance > playerDistance + 760)) ||
        (car.oncoming && (car.distance < playerDistance - 70 || car.distance > playerDistance + 650))
      ) {
        const desired = car.oncoming
          ? playerDistance + 420 + this.track.road.randomAt(playerDistance, car.lane + 97) * 140
          : playerDistance + 480 + this.track.road.randomAt(playerDistance, car.lane + 97) * 200;
        car.distance = this.nextSpawnDistance(car.lane, desired, car);
        car.speed = car.targetSpeed;
        this.place(car);
      }
    }
    this.fillPopulation(playerDistance);
  }

  private fillPopulation(playerDistance: number): void {
    // 4 forward lanes (indices 4, 5, 6, 7) -> higher density for true 8-lane expressway weaving!
    const targetSameDir = Math.min(40, Math.round(this.density * 3.8));
    let sameCount = this.cars.filter((car) => !car.oncoming).length;
    let index = 0;
    while (sameCount < targetSameDir) {
      const laneIndex = index % SAME_DIRECTION_LANE_OFFSETS.length; // 0..3
      const truck = index % 7 === 5;
      // Outer lanes (6, 7) carry trucks/vans & slower traffic; inner lanes (4, 5) are faster passing lanes!
      const lane = truck ? 7 : ONCOMING_LANE_OFFSETS.length + laneIndex;
      const color = TRAFFIC_COLORS[Math.floor(this.track.road.randomAt(playerDistance, index + 7) * TRAFFIC_COLORS.length)] ?? 0x4c8794;
      const bodyType = truck
        ? 'truck'
        : TRAFFIC_BODY_TYPES[
          Math.floor(this.track.road.randomAt(playerDistance, index + 19) * TRAFFIC_BODY_TYPES.length)
        ] ?? 'sedan';
      const spacing = (TRAFFIC_SPAWN_AHEAD - 58) / Math.max(1, targetSameDir);
      const desired = playerDistance + 58 + index * Math.max(MIN_SPAWN_GAP, spacing)
        + this.track.road.randomAt(playerDistance, index + 41) * 14;
      const distance = this.nextSpawnDistance(lane, desired);
      const length = truck ? 7.2 : 4.35;
      const width = truck ? 2.1 : 1.88;
      const mesh = cloneTrafficGlb(bodyType, color, length, width, index)
        ?? buildTrafficModel(bodyType, color, length, width);
      this.applyTrafficHeadlights(mesh, this.nightIntensity);
      // Realistic 4-lane speed hierarchy: inner lane 4 fastest -> outer lane 7 slowest!
      const baseSpeed = truck ? 15 : lane === 4 ? 26 : lane === 5 ? 23 : lane === 6 ? 20 : 17;
      const targetSpeed = baseSpeed + this.track.road.randomAt(distance, index + 31) * 4;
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
      sameCount += 1;
      index += 1;
    }

    const oncomingCount = Math.min(16, this.oncomingDensity);
    let oncomingIndex = 0;
    while (this.cars.filter((car) => car.oncoming).length < oncomingCount) {
      const lane = oncomingIndex % ONCOMING_LANE_OFFSETS.length; // 0..3 (left 4 lanes)
      const seedIdx = this.cars.length + oncomingIndex;
      const desired = playerDistance + 360 + oncomingIndex * 65
        + this.track.road.randomAt(playerDistance, seedIdx + 53) * 60;
      const distance = this.nextSpawnDistance(lane, desired);
      const bodyType = ONCOMING_BODY_TYPES[
        Math.floor(this.track.road.randomAt(distance, seedIdx + 83) * ONCOMING_BODY_TYPES.length)
      ] ?? 'sedan';
      const baseSpeed = bodyType === 'truck' ? 16 : lane === 0 ? 25 : lane === 1 ? 22 : 19;
      const speed = baseSpeed + this.track.road.randomAt(distance, seedIdx + 71) * 6;
      const length = bodyType === 'truck' ? 8 : 4.25;
      const width = bodyType === 'truck' ? 2 : 1.82;
      const mesh = cloneTrafficGlb(
        bodyType,
        TRAFFIC_COLORS[seedIdx % TRAFFIC_COLORS.length] ?? 0x4c8794,
        length,
        width,
        seedIdx,
      ) ?? buildTrafficModel(
        bodyType,
        TRAFFIC_COLORS[seedIdx % TRAFFIC_COLORS.length] ?? 0x4c8794,
        length,
        width,
      );
      this.applyTrafficHeadlights(mesh, this.nightIntensity);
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
