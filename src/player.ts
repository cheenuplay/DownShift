import * as THREE from 'three';
import { type DriveInput, Drivetrain, IDLE_RPM } from './drivetrain';
import { LANE_OFFSETS, LoopTrack, ROAD_HALF_WIDTH } from './track';
import { createPlayerModel } from './vehicles';

const WHEELBASE = 2.6;
const MAX_STEER_ANGLE = 0.48;
export const PLAYER_LENGTH = 4.4;
export const PLAYER_WIDTH = 1.9;
const OFF_ROAD_MARGIN = ROAD_HALF_WIDTH - PLAYER_WIDTH / 2;
const RESPAWN_DISTANCE = ROAD_HALF_WIDTH + 8;
const RESPAWN_DELAY = 3;
const OFF_ROAD_GRIP = 0.38;

export interface VehicleBounds {
  x: number;
  z: number;
  heading: number;
  length: number;
  width: number;
}

function dot2(x: number, z: number, axisX: number, axisZ: number): number {
  return x * axisX + z * axisZ;
}

export function vehiclesOverlap(a: VehicleBounds, b: VehicleBounds): boolean {
  const deltaX = b.x - a.x;
  const deltaZ = b.z - a.z;
  const axes = [
    { x: Math.sin(a.heading), z: Math.cos(a.heading) },
    { x: Math.cos(a.heading), z: -Math.sin(a.heading) },
    { x: Math.sin(b.heading), z: Math.cos(b.heading) },
    { x: Math.cos(b.heading), z: -Math.sin(b.heading) },
  ];

  for (const axis of axes) {
    const aForward = Math.abs(dot2(Math.sin(a.heading), Math.cos(a.heading), axis.x, axis.z));
    const aSide = Math.abs(dot2(Math.cos(a.heading), -Math.sin(a.heading), axis.x, axis.z));
    const bForward = Math.abs(dot2(Math.sin(b.heading), Math.cos(b.heading), axis.x, axis.z));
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
  offRoad = false;
  skidding = false;
  private offRoadTime = 0;

  constructor(private readonly scene: THREE.Scene, private readonly track: LoopTrack, drivetrain: Drivetrain) {
    this.drivetrain = drivetrain;
    this.scene.add(this.mesh);
    this.reset();
  }

  get forward(): THREE.Vector3 {
    return new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  update(dt: number, steer: number, input: DriveInput): void {
    const road = this.track.road.sampleAt(this.progress);
    const surfaceGrip = this.offRoad ? OFF_ROAD_GRIP : 1;
    this.drivetrain.update(dt, input, road.grade, surfaceGrip, this.offRoad ? 4 : 1);

    const speed = this.drivetrain.speed;
    const steerAngle = THREE.MathUtils.clamp(steer, -1, 1) * MAX_STEER_ANGLE;
    const requestedCurvature = Math.tan(steerAngle) / WHEELBASE;
    const lateralAcceleration = Math.abs(requestedCurvature) * speed * speed;
    const gripLimit = this.drivetrain.stats.grip * surfaceGrip * 9.81;
    const gripScale = lateralAcceleration > gripLimit && lateralAcceleration > 0
      ? Math.max(0.08, gripLimit / lateralAcceleration)
      : 1;
    const curvature = requestedCurvature * gripScale;
    const yawStep = speed * curvature * dt;
    const travelHeading = this.heading + yawStep / 2;
    this.x += Math.sin(travelHeading) * speed * dt;
    this.z += Math.cos(travelHeading) * speed * dt;
    this.heading = wrapAngle(this.heading + yawStep);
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
    this.place();
  }

  rebase(shift: THREE.Vector3): void {
    this.x -= shift.x;
    this.z -= shift.z;
  }

  reset(): void {
    this.progress = 0;
    this.lateral = LANE_OFFSETS[1];
    this.distance = 0;
    this.offRoadTime = 0;
    this.offRoad = false;
    this.skidding = false;
    this.x = 0;
    this.z = 0;
    this.heading = this.track.road.sampleAt(0).heading;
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
    this.offRoadTime = 0;
    this.drivetrain.events.push('RESPAWNED TO ROAD');
    this.snapToRoad(LANE_OFFSETS[1]);
  }

  private snapToRoad(lateral: number): void {
    const sample = this.track.road.sampleAt(this.progress);
    const point = this.track.point(this.progress, lateral);
    this.lateral = lateral;
    this.x = point.x;
    this.z = point.z;
    this.heading = sample.heading;
    this.offRoad = false;
    this.skidding = false;
    this.place();
  }

  private place(): void {
    const roadPoint = this.track.point(this.progress, this.lateral);
    this.mesh.position.set(this.x, roadPoint.y, this.z);
    this.mesh.rotation.y = this.heading;
  }
}
