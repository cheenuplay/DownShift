// GEAR Up: DownShift - weather particles.
// Pooled instanced rain streaks and snow flakes that follow the camera.

import * as THREE from 'three';
import { weatherParticleCount } from './map-settings';
import type { Weather, Quality } from './map-settings';

const PARTICLE_RADIUS = 18;
const PARTICLE_HEIGHT = 24;

export class WeatherManager {
  readonly group = new THREE.Group();
  private rain: THREE.InstancedMesh | null = null;
  private snow: THREE.InstancedMesh | null = null;
  private readonly rainOffsets: number[] = [];
  private readonly snowOffsets: number[] = [];
  private activeWeather: Weather = 'clear';
  private intensity = 0;
  private quality: Quality = 'medium';
  private time = 0;
  private readonly tempMatrix = new THREE.Matrix4();
  private readonly tempPos = new THREE.Vector3();
  private readonly rainQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.14, 0, 0.08));
  private readonly snowQuat = new THREE.Quaternion();
  private readonly tempScale = new THREE.Vector3();

  constructor(scene: THREE.Scene, quality: Quality = 'medium') {
    this.quality = quality;
    scene.add(this.group);
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.buildParticles();
  }

  setWeather(weather: Weather, intensity: number): void {
    this.activeWeather = weather;
    this.intensity = Math.max(0, Math.min(1, intensity));
    this.buildParticles();
  }

  private buildParticles(): void {
    if (this.rain) {
      this.group.remove(this.rain);
      this.rain.geometry.dispose();
      this.disposeMaterial(this.rain.material);
      this.rain = null;
    }
    if (this.snow) {
      this.group.remove(this.snow);
      this.snow.geometry.dispose();
      this.disposeMaterial(this.snow.material);
      this.snow = null;
    }
    this.rainOffsets.length = 0;
    this.snowOffsets.length = 0;

    const rainCount = this.activeWeather === 'rain' || this.activeWeather === 'heavy-rain'
      ? weatherParticleCount(this.activeWeather, this.quality)
      : 0;
    const snowCount = this.activeWeather === 'snowfall'
      ? weatherParticleCount(this.activeWeather, this.quality)
      : 0;

    if (rainCount > 0) {
      const geometry = new THREE.BoxGeometry(0.035, 2.3, 0.035);
      const material = new THREE.MeshBasicMaterial({
        color: 0xc2d8f2,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      this.rain = new THREE.InstancedMesh(geometry, material, rainCount);
      this.rainOffsets.length = rainCount * 3;
      for (let i = 0; i < rainCount * 3; i += 3) {
        this.rainOffsets[i] = (Math.random() - 0.5) * 2 * PARTICLE_RADIUS;
        this.rainOffsets[i + 1] = Math.random() * PARTICLE_HEIGHT;
        this.rainOffsets[i + 2] = (Math.random() - 0.5) * 2 * PARTICLE_RADIUS;
      }
      this.group.add(this.rain);
    }
    if (snowCount > 0) {
      const geometry = new THREE.OctahedronGeometry(0.10, 0);
      const material = new THREE.MeshBasicMaterial({
        color: 0xf4f9ff,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      this.snow = new THREE.InstancedMesh(geometry, material, snowCount);
      this.snowOffsets.length = snowCount * 3;
      for (let i = 0; i < snowCount * 3; i += 3) {
        this.snowOffsets[i] = (Math.random() - 0.5) * 2 * PARTICLE_RADIUS;
        this.snowOffsets[i + 1] = Math.random() * PARTICLE_HEIGHT;
        this.snowOffsets[i + 2] = (Math.random() - 0.5) * 2 * PARTICLE_RADIUS;
      }
      this.group.add(this.snow);
    }
  }

  update(dt: number, cameraPosition: THREE.Vector3): void {
    if (!cameraPosition) return;
    this.time += dt;
    const fallSpeed = 22 + this.intensity * 18;
    const snowFall = 2.6 + this.intensity * 3.8;

    if (this.rain) {
      const count = this.rain.count;
      const opacity = Math.max(0, Math.min(0.6, 0.25 + this.intensity * 0.28));
      this.tempScale.set(1, 1, 1);
      for (let i = 0; i < count; i += 1) {
        const ox = this.rainOffsets[i * 3] ?? 0;
        const baseY = this.rainOffsets[i * 3 + 1] ?? 0;
        const oz = this.rainOffsets[i * 3 + 2] ?? 0;
        const wrappedY = (((baseY - this.time * fallSpeed) % PARTICLE_HEIGHT) + PARTICLE_HEIGHT) % PARTICLE_HEIGHT - 3;
        this.tempPos.set(cameraPosition.x + ox, cameraPosition.y + wrappedY, cameraPosition.z + oz);
        this.tempMatrix.compose(this.tempPos, this.rainQuat, this.tempScale);
        this.rain.setMatrixAt(i, this.tempMatrix);
      }
      this.rain.instanceMatrix.needsUpdate = true;
      if (this.rain.material instanceof THREE.MeshBasicMaterial) {
        this.rain.material.opacity = opacity;
      }
      this.rain.visible = this.intensity > 0;
    }
    if (this.snow) {
      const count = this.snow.count;
      const opacity = Math.max(0, Math.min(0.85, 0.35 + this.intensity * 0.4));
      this.tempScale.set(1, 1, 1);
      for (let i = 0; i < count; i += 1) {
        const ox = this.snowOffsets[i * 3] ?? 0;
        const baseY = this.snowOffsets[i * 3 + 1] ?? 0;
        const oz = this.snowOffsets[i * 3 + 2] ?? 0;
        const driftX = Math.sin(this.time * 1.6 + i) * 1.2;
        const driftZ = Math.cos(this.time * 1.1 + i * 0.5) * 0.9;
        const wrappedY = (((baseY - this.time * snowFall) % PARTICLE_HEIGHT) + PARTICLE_HEIGHT) % PARTICLE_HEIGHT - 3;
        this.tempPos.set(cameraPosition.x + ox + driftX, cameraPosition.y + wrappedY, cameraPosition.z + oz + driftZ);
        this.snowQuat.setFromAxisAngle(new THREE.Vector3(0.5, 1, 0.2).normalize(), this.time + i);
        this.tempMatrix.compose(this.tempPos, this.snowQuat, this.tempScale);
        this.snow.setMatrixAt(i, this.tempMatrix);
      }
      this.snow.instanceMatrix.needsUpdate = true;
      if (this.snow.material instanceof THREE.MeshBasicMaterial) {
        this.snow.material.opacity = opacity;
      }
      this.snow.visible = this.intensity > 0;
    }
  }

  dispose(): void {
    if (this.rain) {
      this.group.remove(this.rain);
      this.rain.geometry.dispose();
      this.disposeMaterial(this.rain.material);
    }
    if (this.snow) {
      this.group.remove(this.snow);
      this.snow.geometry.dispose();
      this.disposeMaterial(this.snow.material);
    }
  }

  private disposeMaterial(material: THREE.Material | THREE.Material[]): void {
    if (Array.isArray(material)) {
      for (const item of material) item.dispose();
    } else {
      material.dispose();
    }
  }
}
