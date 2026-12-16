import * as THREE from 'three';
import { type DriveInput, Drivetrain } from './drivetrain';
import { LANE_OFFSETS, LoopTrack } from './track';
import { createPlayerModel } from './vehicles';

export class PlayerCar {
  readonly mesh = createPlayerModel();
  readonly drivetrain: Drivetrain;
  progress = 0;
  lateral = LANE_OFFSETS[1];
  distance = 0;

  constructor(private readonly scene: THREE.Scene, private readonly track: LoopTrack, drivetrain: Drivetrain) {
    this.drivetrain = drivetrain;
    this.scene.add(this.mesh);
    this.place();
  }

  update(dt: number, steer: number, input: DriveInput): void {
    this.drivetrain.update(dt, input, this.track.road.sampleAt(this.progress).grade);
    const speedFactor = Math.min(1, this.drivetrain.speed / 8);
    this.lateral = THREE.MathUtils.clamp(this.lateral + steer * 5.2 * speedFactor * dt, -6.5, 6.5);
    this.progress = this.track.advance(this.progress, this.drivetrain.speed * dt);
    this.distance += this.drivetrain.speed * dt;
    this.place();
  }

  reset(): void {
    this.progress = 0;
    this.lateral = LANE_OFFSETS[1];
    this.distance = 0;
    this.drivetrain.speed = 0;
    this.drivetrain.rpm = 900;
    this.drivetrain.gear = 0;
    this.drivetrain.stalled = false;
    this.place();
  }

  private place(): void {
    const point = this.track.point(this.progress, this.lateral);
    const tangent = this.track.tangent(this.progress);
    this.mesh.position.set(point.x, 0, point.z);
    this.mesh.rotation.y = Math.atan2(tangent.x, tangent.z);
  }
}
