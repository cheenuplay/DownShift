// Right-handed world: +Y is up, heading 0 faces -Z, and positive yaw turns left.
import * as THREE from 'three';
import { type DriveInput, Drivetrain, IDLE_RPM } from './drivetrain';
import { MAX_ROAD_CURVATURE } from './road';
import { LANE_OFFSETS, LoopTrack, ROAD_HALF_WIDTH } from './track';
import { createPlayerModel, VEHICLE_RIDE_HEIGHT } from './vehicles';

const WHEELBASE = 2.6;
const MAX_STEER_ANGLE_LOW_SPEED = 0.52;
const MAX_STEER_ANGLE_HIGH_SPEED = 0.2;
const MAX_STEER_SPEED = 40;
const STEER_INPUT_RESPONSE = 24;
const STEER_RETURN_RESPONSE = 12;
const MIN_STEERING_GRIP_SCALE = 0.35;
const MAX_ROAD_STEER_ANGLE = Math.atan(WHEELBASE * MAX_ROAD_CURVATURE);
export const PLAYER_LENGTH = 4.4;
export const PLAYER_WIDTH = 1.9;
export const PLAYER_HEIGHT = 1.55;
export const PLAYER_RIDE_HEIGHT = VEHICLE_RIDE_HEIGHT;
const OFF_ROAD_MARGIN = ROAD_HALF_WIDTH - PLAYER_WIDTH / 2;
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
  const speedFactor = THREE.MathUtils.clamp(speed / MAX_STEER_SPEED, 0, 1);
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
  readonly mesh = createPlayerModel();
  readonly drivetrain: Drivetrain;
  progress = 0;
  lateral = LANE_OFFSETS[1];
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
  private offRoadTime = 0;

  constructor(private readonly scene: THREE.Scene, private readonly track: LoopTrack, drivetrain: Drivetrain) {
    this.drivetrain = drivetrain;
    this.scene.add(this.mesh);
    this.reset();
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
    const surfaceGrip = this.offRoad ? OFF_ROAD_GRIP : 1;
    this.drivetrain.update(dt, input, road.pitch, surfaceGrip, this.offRoad ? 4 : 1);

    const speed = this.drivetrain.speed;
    const steeringTarget = THREE.MathUtils.clamp(steer, -1, 1)
      * (this.invertSteering ? -1 : 1)
      * THREE.MathUtils.clamp(this.steeringSensitivity, 0.5, 2);
    const ramp = steeringTarget === 0 ? STEER_RETURN_RESPONSE : STEER_INPUT_RESPONSE;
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
    const requestedYawRate = (speed / WHEELBASE) * Math.tan(steerAngle);
    const lateralAcceleration = Math.abs(requestedYawRate * speed);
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

    const nearest = this.track.nearestPoint(this.x, this.z, this.progress, 100);
    this.progress = nearest.distance;
    this.lateral = nearest.lateral;
    this.offRoad = Math.abs(this.lateral) > OFF_ROAD_MARGIN;
    this.offRoadTime = this.offRoad ? this.offRoadTime + dt : 0;
    this.distance += speed * dt;

    if (this.offRoadTime >= RESPAWN_DELAY && Math.abs(this.lateral) > RESPAWN_DISTANCE) {
      this.respawn();
    }

    const pitchTarget = this.track.sample(this.progress, this.lateral).pitch;
    this.pitch += (pitchTarget - this.pitch) * (1 - Math.exp(-6 * dt));
    this.place();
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
    this.lateral = LANE_OFFSETS[1];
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
    this.drivetrain.speed = 0;
    this.drivetrain.rpm = IDLE_RPM;
    this.drivetrain.gear = 0;
    this.drivetrain.stalled = false;
    this.drivetrain.shiftTimer = 0;
    this.drivetrain.status = 'ok';
    this.drivetrain.slipRpm = 0;
    this.drivetrain.events.length = 0;
    this.snapToRoad(LANE_OFFSETS[1]);
  }

  private respawn(): void {
    this.drivetrain.speed = 0;
    this.drivetrain.rpm = IDLE_RPM;
    this.drivetrain.gear = 0;
    this.drivetrain.stalled = false;
    this.drivetrain.shiftTimer = 0;
    this.smoothedSteer = 0;
    this.offRoadTime = 0;
    this.respawnedThisFrame = true;
    this.drivetrain.events.push('RESPAWNED TO ROAD');
    this.snapToRoad(LANE_OFFSETS[1]);
  }

  private projectToRoad(): void {
    const nearest = this.track.nearestPoint(this.x, this.z, this.progress, 100);
    this.progress = nearest.distance;
    this.lateral = nearest.lateral;
    this.offRoad = Math.abs(this.lateral) > OFF_ROAD_MARGIN;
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
}
