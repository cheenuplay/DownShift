import type * as THREE from 'three';

/**
 * First-person cockpit controller driving the high-DPI SVG/HTML cockpit layer
 * (`#cockpit-overlay`). Replaces boxy 3D primitive geometry with a razor-sharp
 * curved leather wheel, analog tach/speedo needles, slim A-pillars, rearview
 * mirror, and spring-damped swaying pine air freshener.
 */
export class CabinRig {
  private swayAngle = 0;
  private swayVel = 0;
  private wheelDeg = 0;

  constructor(_camera: THREE.PerspectiveCamera) {
    // No boxy 3D primitives attached to the camera!
  }

  update(
    dt: number,
    visible: boolean,
    steerAngle: number,
    rpmRatio: number,
    speedKmh: number,
  ): void {
    const overlay = document.getElementById('cockpit-overlay');
    if (!overlay) return;
    overlay.classList.toggle('active', visible);
    if (!visible) return;

    const safeDt = Math.min(0.05, Math.max(0, dt));

    // Smooth steering wheel rotation (+left = counter-clockwise in CSS degrees)
    const targetDeg = Math.max(-135, Math.min(135, -steerAngle * 240));
    this.wheelDeg += (targetDeg - this.wheelDeg) * (1 - Math.exp(-16 * safeDt));
    const wheel = document.getElementById('cockpit-wheel');
    if (wheel) wheel.style.transform = `rotate(${this.wheelDeg.toFixed(1)}deg)`;

    // Subtle dashboard body roll sway during hard cornering
    const dash = document.getElementById('cockpit-dash');
    if (dash) {
      const rollX = Math.max(-10, Math.min(10, steerAngle * 14));
      dash.style.transform = `translate3d(${rollX.toFixed(1)}px, 0, 0)`;
    }

    // Spring-damped swaying pine air freshener hanging from rearview mirror
    const targetSway = Math.max(-34, Math.min(34, steerAngle * (speedKmh / 75) * 48));
    this.swayVel += ((targetSway - this.swayAngle) * 28 - this.swayVel * 4.5) * safeDt;
    this.swayAngle += this.swayVel * safeDt;
    const freshener = document.getElementById('cockpit-freshener');
    if (freshener) freshener.style.transform = `rotate(${this.swayAngle.toFixed(1)}deg)`;

    // Analog tachometer needle (-125deg .. +125deg)
    const rpmNeedle = document.getElementById('cockpit-rpm-needle');
    if (rpmNeedle) {
      const clampedRpm = Math.max(0, Math.min(1.04, rpmRatio));
      rpmNeedle.style.transform = `rotate(${(-125 + clampedRpm * 250).toFixed(1)}deg)`;
    }

    // Analog speedometer needle (0 .. 320 km/h -> -125deg .. +125deg)
    const spdNeedle = document.getElementById('cockpit-spd-needle');
    if (spdNeedle) {
      const clampedSpd = Math.max(0, Math.min(1, Math.abs(speedKmh) / 320));
      spdNeedle.style.transform = `rotate(${(-125 + clampedSpd * 250).toFixed(1)}deg)`;
    }
  }
}
