// Right-handed world: +Y is up, heading 0 faces -Z, and positive yaw turns left.
import * as THREE from 'three';
import { type DriveInput, Drivetrain } from './drivetrain';
import { MAX_ROAD_CURVATURE } from './road';
import { LoopTrack, MEDIAN_HALF_WIDTH, ROAD_HALF_WIDTH, SAME_DIRECTION_LANE_OFFSETS } from './track';
import { createPlayerModel, VEHICLE_RIDE_HEIGHT } from './vehicles';
import {
  setBrakeLights,
  setCarWheels,
  setReverseLights,
  disposeModelResources,
  setModelPaint,
} from './car-models';
import { loadOptionalCarModel } from './car-glb-loader';
import { steeringTimeConstant } from './vehicle-dynamics';
import type { CarSpec } from './car-presets';

const WHEELBASE = 2.6;
const MAX_STEER_ANGLE_LOW_SPEED = 0.52;
const MAX_STEER_ANGLE_HIGH_SPEED = 0.2;
const MAX_STEER_SPEED = 40;
const STEER_RETURN_RESPONSE = 14;
const MIN_STEERING_GRIP_SCALE = 0.5;
const MAX_ROAD_STEER_ANGLE = Math.atan(WHEELBASE * MAX_ROAD_CURVATURE);
export const PLAYER_LENGTH = 4.4;
export const PLAYER_WIDTH = 1.9;
export const PLAYER_HEIGHT = 1.55;
export const PLAYER_RIDE_HEIGHT = VEHICLE_RIDE_HEIGHT;
const RESPAWN_DISTANCE = ROAD_HALF_WIDTH + 8;
const RESPAWN_DELAY = 3;
const OFF_ROAD_GRIP = 0.38;

export interface VehicleBounds {
  x: number;
  z: number;
  centerY: number;
  heading: number;
  length: number;
  width: number;
  height: number;
}

export interface BicyclePose {
  x: number;
  z: number;
  heading: number;
}

export function steeringFromButtons(left: boolean, right: boolean): number {
  return Number(left) - Number(right);
}

export function maxSteerAngle(speed: number): number {
  const speedFactor = THREE.MathUtils.clamp(Math.abs(speed) / MAX_STEER_SPEED, 0, 1);
  return THREE.MathUtils.lerp(
    MAX_STEER_ANGLE_LOW_SPEED,
    MAX_STEER_ANGLE_HIGH_SPEED,
    speedFactor,
  );
}

function limitSteerAngle(angle: number, maxAngle: number): number {
  return THREE.MathUtils.clamp(angle, -maxAngle, maxAngle);
}

export function advanceBicycle(
  pose: BicyclePose,
  speed: number,
  steerAngle: number,
  dt: number,
  gripScale = 1,
  maxSteerAngleLimit = MAX_ROAD_STEER_ANGLE,
): BicyclePose {
  const grip = THREE.MathUtils.clamp(gripScale, 0, 1);
  const yawRate = (speed / WHEELBASE)
    * Math.tan(limitSteerAngle(steerAngle, maxSteerAngleLimit))
    * grip;
  const yawStep = yawRate * dt;
  const travelHeading = pose.heading + yawStep / 2;
  return {
    x: pose.x - Math.sin(travelHeading) * speed * dt,
    z: pose.z - Math.cos(travelHeading) * speed * dt,
    heading: wrapAngle(pose.heading + yawStep),
  };
}

function dot2(x: number, z: number, axisX: number, axisZ: number): number {
  return x * axisX + z * axisZ;
}

export function vehiclesOverlap(a: VehicleBounds, b: VehicleBounds): boolean {
  const values = [
    a.x, a.z, a.centerY, a.heading, a.length, a.width, a.height,
    b.x, b.z, b.centerY, b.heading, b.length, b.width, b.height,
  ];
  if (!values.every(Number.isFinite)) return false;
  if (Math.abs(a.centerY - b.centerY) > (a.height + b.height) / 2) return false;

  const deltaX = b.x - a.x;
  const deltaZ = b.z - a.z;
  const axes = [
    { x: -Math.sin(a.heading), z: -Math.cos(a.heading) },
    { x: Math.cos(a.heading), z: -Math.sin(a.heading) },
    { x: -Math.sin(b.heading), z: -Math.cos(b.heading) },
    { x: Math.cos(b.heading), z: -Math.sin(b.heading) },
  ];

  for (const axis of axes) {
    const aForward = Math.abs(dot2(-Math.sin(a.heading), -Math.cos(a.heading), axis.x, axis.z));
    const aSide = Math.abs(dot2(Math.cos(a.heading), -Math.sin(a.heading), axis.x, axis.z));
    const bForward = Math.abs(dot2(-Math.sin(b.heading), -Math.cos(b.heading), axis.x, axis.z));
    const bSide = Math.abs(dot2(Math.cos(b.heading), -Math.sin(b.heading), axis.x, axis.z));
    const radiusA = (a.length * aForward + a.width * aSide) / 2;
    const radiusB = (b.length * bForward + b.width * bSide) / 2;
    if (Math.abs(dot2(deltaX, deltaZ, axis.x, axis.z)) > radiusA + radiusB) return false;
  }
  return true;
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export class PlayerCar {
  mesh: THREE.Group;
  readonly drivetrain: Drivetrain;
  progress = 0;
  lateral = SAME_DIRECTION_LANE_OFFSETS[0];
  distance = 0;
  x = 0;
  z = 0;
  heading = 0;
  pitch = 0;
  offRoad = false;
  skidding = false;
  respawnedThisFrame = false;
  invertSteering = false;
  steeringSensitivity = 1;
  steeringCapEnabled = true;
  steeringCapPercent = 90;
  private smoothedSteer = 0;
  private lastSteerAngle = 0;
  private offRoadTime = 0;
  private vehicleSpec: CarSpec | null = null;
  private vehicleVersion = 0;
  private paintColor = 0xe4a544;
  private wheelSpinAngle = 0;
  private readonly smokeMeshes: THREE.Mesh[] = [];
  private readonly smokeLives = new Float32Array(20);
  private readonly smokeMaxLives = new Float32Array(20);
  private smokeCursor = 0;
  private smokeSpawnTime = 0;
  private readonly flameMeshes: THREE.Mesh[] = [];
  private readonly flameLives = new Float32Array(8);
  private readonly flameMaxLives = new Float32Array(8);
  private flameCursor = 0;
  private weatherGripMultiplier = 1;

  constructor(private readonly scene: THREE.Scene, private readonly track: LoopTrack, drivetrain: Drivetrain) {
    this.drivetrain = drivetrain;
    this.mesh = createPlayerModel();
    this.scene.add(this.mesh);
    this.createSmokePool();
    this.refreshFlamePool();
    this.reset();
  }

  get length(): number { return this.vehicleSpec?.lengthM ?? PLAYER_LENGTH; }
  get width(): number { return this.vehicleSpec?.widthM ?? PLAYER_WIDTH; }
  get currentSteerAngle(): number { return this.lastSteerAngle; }

  setWeatherGrip(multiplier: number): void {
    this.weatherGripMultiplier = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1;
  }

  get weatherGrip(): number {
    return this.weatherGripMultiplier;
  }

  setVehicle(spec: CarSpec | null, color = spec?.color ?? this.paintColor): void {
    const version = ++this.vehicleVersion;
    this.vehicleSpec = spec;
    this.paintColor = color;
    this.disposeMesh(this.mesh);
    this.mesh = createPlayerModel(spec ?? undefined, color);
    this.scene.add(this.mesh);
    this.smokeMeshes.length = 0;
    this.smokeLives.fill(0);
    this.smokeMaxLives.fill(0);
    this.createSmokePool();
    this.refreshFlamePool();
    this.place();
    if (spec) {
      void loadOptionalCarModel(spec).then((customModel) => {
        if (!customModel) return;
        if (version !== this.vehicleVersion || this.vehicleSpec?.id !== spec.id) {
          this.disposeMesh(customModel);
          return;
        }
        this.disposeMesh(this.mesh);
        this.mesh = customModel;
        setModelPaint(this.mesh, this.paintColor);
        this.scene.add(this.mesh);
        this.smokeMeshes.length = 0;
        this.smokeLives.fill(0);
        this.smokeMaxLives.fill(0);
        this.smokeCursor = 0;
        this.createSmokePool();
        this.refreshFlamePool();
        this.place();
      });
    } else {
      // Load real downloaded GLB for custom builds too!
      const customProxy = {
        id: 'custom',
        widthM: PLAYER_WIDTH,
        lengthM: PLAYER_LENGTH,
        color,
      } as CarSpec;
      void loadOptionalCarModel(customProxy).then((customModel) => {
        if (!customModel) return;
        if (version !== this.vehicleVersion || this.vehicleSpec !== null) {
          this.disposeMesh(customModel);
          return;
        }
        this.disposeMesh(this.mesh);
        this.mesh = customModel;
        setModelPaint(this.mesh, this.paintColor);
        this.scene.add(this.mesh);
        this.smokeMeshes.length = 0;
        this.smokeLives.fill(0);
        this.smokeMaxLives.fill(0);
        this.smokeCursor = 0;
        this.createSmokePool();
        this.refreshFlamePool();
        this.place();
      });
    }
  }

  setPaintColor(color: number): void {
    this.paintColor = color;
    setModelPaint(this.mesh, color);
  }

  triggerExhaustFlames(intensity: number, flameSize: number): void {
    if (flameSize <= 0 || intensity <= 0 || this.flameMeshes.length === 0) return;
    const count = Math.min(8, Math.max(1, Math.ceil(intensity * 4)));
    for (let index = 0; index < count; index += 1) {
      const poolIndex = this.flameCursor;
      this.flameCursor = (this.flameCursor + 1) % this.flameMeshes.length;
      const mesh = this.flameMeshes[poolIndex];
      if (!mesh) continue;
      const life = 0.06 + Math.random() * 0.06;
      this.flameLives[poolIndex] = life;
      this.flameMaxLives[poolIndex] = life;
      const scale = 0.25 + THREE.MathUtils.clamp(intensity * flameSize, 0, 1) * 0.9;
      mesh.scale.setScalar(scale);
      mesh.visible = true;
    }
  }

  cancelCosmeticEffects(): void {
    this.flameLives.fill(0);
    for (const flame of this.flameMeshes) flame.visible = false;
    this.smokeLives.fill(0);
    for (const smoke of this.smokeMeshes) smoke.visible = false;
  }

  get forward(): THREE.Vector3 {
    const cosPitch = Math.cos(this.pitch);
    return new THREE.Vector3(
      -Math.sin(this.heading) * cosPitch,
      Math.sin(this.pitch),
      -Math.cos(this.heading) * cosPitch,
    ).normalize();
  }

  update(dt: number, steer: number, input: DriveInput): void {
    this.respawnedThisFrame = false;
    const road = this.track.sample(this.progress, this.lateral);
    const surfaceGrip = (this.offRoad ? OFF_ROAD_GRIP : 1) * this.weatherGripMultiplier;
    const previousSpeed = this.drivetrain.speed;
    this.drivetrain.update(dt, input, road.pitch, surfaceGrip, this.offRoad ? 4 : 1);

    const speed = this.drivetrain.speed;
    const steeringTarget = THREE.MathUtils.clamp(steer, -1, 1)
      * (this.invertSteering ? -1 : 1)
      * THREE.MathUtils.clamp(this.steeringSensitivity, 0.5, 2);
    const yawTau = steeringTimeConstant(this.drivetrain.stats.massKg);
    const ramp = steeringTarget === 0
      ? STEER_RETURN_RESPONSE
      : Math.max(6, 1 / yawTau);
    this.smoothedSteer += (steeringTarget - this.smoothedSteer) * (1 - Math.exp(-ramp * dt));
    const physicalSteerLimit = maxSteerAngle(speed);
    const roadSteerLimit = Math.atan(
      WHEELBASE *
      MAX_ROAD_CURVATURE *
      THREE.MathUtils.clamp(this.steeringCapPercent, 35, 90) / 100,
    );
    const steerAngleLimit = this.steeringCapEnabled
      ? Math.min(physicalSteerLimit, roadSteerLimit)
      : physicalSteerLimit;
    const steerAngle = limitSteerAngle(
      this.smoothedSteer * physicalSteerLimit,
      steerAngleLimit,
    );
    this.lastSteerAngle = steerAngle;
    const requestedYawRate = (speed / WHEELBASE) * Math.tan(steerAngle);
    const lateralAcceleration = Math.abs(requestedYawRate * speed);
    this.drivetrain.lateralAcceleration = lateralAcceleration;
    const gripLimit = this.drivetrain.stats.grip * surfaceGrip * 9.81;
    const gripScale = lateralAcceleration > gripLimit && lateralAcceleration > 0
      ? Math.max(MIN_STEERING_GRIP_SCALE, gripLimit / lateralAcceleration)
      : 1;
    const nextPose = advanceBicycle(
      { x: this.x, z: this.z, heading: this.heading },
      speed,
      steerAngle,
      dt,
      gripScale,
      steerAngleLimit,
    );
    this.x = nextPose.x;
    this.z = nextPose.z;
    this.heading = nextPose.heading;
    this.skidding = gripScale < 0.98;

    const prevLateral = this.lateral;
    const nearest = this.track.nearestPoint(this.x, this.z, this.progress, 100);
    this.progress = nearest.distance;
    this.lateral = nearest.lateral;
    // Solid concrete Jersey median barrier collision: keep car cleanly on its carriageway!
    const barrierClearance = MEDIAN_HALF_WIDTH + this.width / 2;
    if (prevLateral >= MEDIAN_HALF_WIDTH && this.lateral < barrierClearance) {
      const pushed = this.track.sample(this.progress, barrierClearance);
      this.x = pushed.position.x;
      this.z = pushed.position.z;
      this.lateral = barrierClearance;
      this.heading = Math.atan2(-pushed.tangent.x, -pushed.tangent.z);
      this.drivetrain.speed *= 0.92;
      this.drivetrain.events.push('Barrier scrape!');
    }
    this.offRoad = Math.abs(this.lateral) > ROAD_HALF_WIDTH - this.width / 2;
    this.offRoadTime = this.offRoad ? this.offRoadTime + dt : 0;
    this.distance += Math.abs(speed) * dt;

    if (this.offRoadTime >= RESPAWN_DELAY && Math.abs(this.lateral) > RESPAWN_DISTANCE) {
      this.respawn();
    }

    const pitchTarget = this.track.sample(this.progress, this.lateral).pitch;
    this.pitch += (pitchTarget - this.pitch) * (1 - Math.exp(-6 * dt));
    this.place();
    this.updateVisuals(dt, input, previousSpeed, steerAngle);
  }

  rebase(shift: THREE.Vector3): void {
    this.x -= shift.x;
    this.z -= shift.z;
  }

  separateFrom(x: number, z: number, distance = 1): void {
    let dx = this.x - x;
    let dz = this.z - z;
    let length = Math.hypot(dx, dz);
    if (length < 1e-6) {
      dx = Math.cos(this.heading);
      dz = -Math.sin(this.heading);
      length = 1;
    }
    this.x += (dx / length) * distance;
    this.z += (dz / length) * distance;
    this.projectToRoad();
    this.place();
  }

  reset(): void {
    this.progress = 0;
    this.lateral = SAME_DIRECTION_LANE_OFFSETS[0];
    this.distance = 0;
    this.offRoadTime = 0;
    this.offRoad = false;
    this.skidding = false;
    this.respawnedThisFrame = false;
    this.smoothedSteer = 0;
    this.x = 0;
    this.z = 0;
    this.heading = 0;
    this.pitch = 0;
    this.drivetrain.reset();
    this.snapToRoad(SAME_DIRECTION_LANE_OFFSETS[0]);
  }

  private respawn(): void {
    this.drivetrain.reset();
    this.smoothedSteer = 0;
    this.offRoadTime = 0;
    this.respawnedThisFrame = true;
    this.drivetrain.events.push('RESPAWNED TO ROAD');
    this.snapToRoad(SAME_DIRECTION_LANE_OFFSETS[0]);
  }

  private projectToRoad(): void {
    const prevLateral = this.lateral;
    const nearest = this.track.nearestPoint(this.x, this.z, this.progress, 100);
    this.progress = nearest.distance;
    this.lateral = nearest.lateral;
    // Solid concrete Jersey median barrier collision: keep car cleanly on its carriageway!
    const barrierClearance = MEDIAN_HALF_WIDTH + this.width / 2;
    if (prevLateral >= MEDIAN_HALF_WIDTH && this.lateral < barrierClearance) {
      const pushed = this.track.sample(this.progress, barrierClearance);
      this.x = pushed.position.x;
      this.z = pushed.position.z;
      this.lateral = barrierClearance;
      this.heading = Math.atan2(-pushed.tangent.x, -pushed.tangent.z);
      this.drivetrain.speed *= 0.92;
      this.drivetrain.events.push('Barrier scrape!');
    }
    this.offRoad = Math.abs(this.lateral) > ROAD_HALF_WIDTH - this.width / 2;
  }

  private snapToRoad(lateral: number): void {
    const surface = this.track.sample(this.progress, lateral);
    this.lateral = lateral;
    this.x = surface.position.x;
    this.z = surface.position.z;
    this.heading = Math.atan2(-surface.tangent.x, -surface.tangent.z);
    this.pitch = surface.pitch;
    this.offRoad = false;
    this.skidding = false;
    this.place();
  }

  private place(): void {
    const surface = this.track.sample(this.progress, this.lateral);
    this.mesh.position.copy(surface.position).addScaledVector(surface.normal, PLAYER_RIDE_HEIGHT);
    const forward = this.forward;
    const right = surface.normal.clone().cross(forward).normalize();
    const up = forward.clone().cross(right).normalize();
    const orientation = new THREE.Matrix4().makeBasis(right, up, forward);
    this.mesh.quaternion.setFromRotationMatrix(orientation);
  }

  private updateVisuals(dt: number, input: DriveInput, previousSpeed: number, steerAngle: number): void {
    const speed = this.drivetrain.speed;
    this.wheelSpinAngle += speed / Math.max(0.1, this.drivetrain.wheelRadiusM) * dt;
    // Clamp displayed wheel turn to realistic ±0.48 rad and use smoothed physical steerAngle!
    setCarWheels(this.mesh, this.wheelSpinAngle, THREE.MathUtils.clamp(steerAngle, -0.48, 0.48));
    setBrakeLights(this.mesh, input.brake > 0.05 || (input.handbrake ?? 0) > 0.05);
    setReverseLights(this.mesh, this.drivetrain.gear === -1);

    const body = this.mesh.getObjectByName('bodyMotion');
    if (body) {
      const acceleration = dt > 0 ? (speed - previousSpeed) / dt : 0;
      const pitchTarget = THREE.MathUtils.clamp(-acceleration * 0.0025, -0.055, 0.055);
      const rollTarget = THREE.MathUtils.clamp(-steerAngle * speed * speed * 0.00008, -0.065, 0.065);
      const blend = 1 - Math.exp(-8 * dt);
      body.rotation.x += (pitchTarget - body.rotation.x) * blend;
      body.rotation.z += (rollTarget - body.rotation.z) * blend;
    }

    for (let index = 0; index < this.flameMeshes.length; index += 1) {
      const life = Math.max(0, (this.flameLives[index] ?? 0) - dt);
      this.flameLives[index] = life;
      const mesh = this.flameMeshes[index];
      if (mesh) mesh.visible = life > 0;
    }

    const smokeActive = this.drivetrain.status === 'wheelspin' ||
      this.drivetrain.status === 'lockup' ||
      this.skidding;
    if (smokeActive) {
      this.smokeSpawnTime -= dt;
      while (this.smokeSpawnTime <= 0) {
        this.spawnSmoke();
        this.smokeSpawnTime += 0.085;
      }
    } else {
      this.smokeSpawnTime = 0;
    }
    for (let index = 0; index < this.smokeMeshes.length; index += 1) {
      const life = Math.max(0, (this.smokeLives[index] ?? 0) - dt);
      this.smokeLives[index] = life;
      const mesh = this.smokeMeshes[index];
      if (!mesh) continue;
      mesh.visible = life > 0;
      if (life <= 0) continue;
      const maxLife = Math.max(0.001, this.smokeMaxLives[index] ?? 0.45);
      const fade = life / maxLife;
      const material = mesh.material;
      if (material instanceof THREE.MeshBasicMaterial) material.opacity = fade * 0.22;
      const size = 0.65 + (1 - fade) * 1.15;
      mesh.scale.set(size, size, 1);
      mesh.position.y += dt * 0.18;
    }
  }

  private spawnSmoke(): void {
    const poolIndex = this.smokeCursor;
    this.smokeCursor = (this.smokeCursor + 1) % this.smokeMeshes.length;
    const mesh = this.smokeMeshes[poolIndex];
    if (!mesh) return;
    const spec = this.vehicleSpec;
    const rearOffset = spec ? spec.wheelbaseM / 2 : 1.3;
    const side = poolIndex % 2 === 0 ? -1 : 1;
    const track = spec ? spec.rearTrackM : 1.55;
    mesh.position.set(side * track * 0.45, -VEHICLE_RIDE_HEIGHT + 0.12, -rearOffset);
    mesh.visible = true;
    this.smokeLives[poolIndex] = 0.45;
    this.smokeMaxLives[poolIndex] = 0.45;
  }

  private createSmokePool(): void {
    const pool = new THREE.Group();
    pool.name = 'tire-smoke-pool';
    const geometry = new THREE.CircleGeometry(0.18, 7);
    for (let index = 0; index < 20; index += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xb9c0bc,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const smoke = new THREE.Mesh(geometry, material);
      smoke.name = `tire_smoke_${index}`;
      smoke.rotation.x = -Math.PI / 2;
      smoke.visible = false;
      pool.add(smoke);
      this.smokeMeshes.push(smoke);
    }
    this.mesh.add(pool);
  }

  private refreshFlamePool(): void {
    this.flameMeshes.length = 0;
    this.flameLives.fill(0);
    this.flameMaxLives.fill(0);
    for (let index = 1; index <= 8; index += 1) {
      const flame = this.mesh.getObjectByName(`flame_${index}`);
      if (!(flame instanceof THREE.Mesh)) continue;
      flame.visible = false;
      this.flameMeshes.push(flame);
    }
    this.flameCursor = 0;
  }

  private disposeMesh(root: THREE.Group): void {
    this.scene.remove(root);
    disposeModelResources(root);
  }
}
