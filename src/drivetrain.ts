// GEAR Up: DownShift - drivetrain simulation (no rendering dependencies).
// Units: metres, m/s, kg, rpm. Rear-wheel-drive car with a 6-speed manual.

export const IDLE_RPM = 900;
export const GEAR_RATIOS = [0, 3.6, 2.1, 1.45, 1.1, 0.88, 0.72]; // index 0 = neutral
const WHEEL_RADIUS = 0.32;
const GRAVITY = 9.81;
const ENGINE_INERTIA = 0.22;

export interface CarStats {
  hp: number;          // peak power, ~80-600
  massKg: number;      // ~800-2200
  redline: number;     // rpm, ~5500-9500
  finalDrive: number;  // ~2.6-4.8 (higher = shorter gearing)
  grip: number;        // tire grip multiplier, ~0.7-1.3
}

export interface DriveInput {
  throttle: number;    // 0..1
  brake: number;       // 0..1
  clutch: number;      // 0 = pedal up, 1 = fully pressed
}

export type DriveStatus = 'ok' | 'wheelspin' | 'revlimit' | 'stalled';

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

export class Drivetrain {
  speed = 0;                 // m/s
  rpm = IDLE_RPM;
  gear = 0;                  // 0 = neutral, 1..6
  stalled = false;
  shiftTimer = 0;            // seconds of auto-clutch left (assist mode)
  status: DriveStatus = 'ok';
  events: string[] = [];     // one-shot messages; UI reads then clears
  private peakTorque = 0;    // Nm
  private lastReportedStatus: DriveStatus = 'ok';
  slipRpm = 0;

  constructor(public stats: CarStats, public clutchAssist = true) {
    this.setStats(stats);
  }

  setStats(s: CarStats): void {
    this.stats = s;
    // Power peaks at about 80% of redline; torque = P / omega at that point.
    const omega = (0.8 * s.redline * Math.PI) / 30;
    this.peakTorque = (s.hp * 745.7) / omega / 0.9;
  }

  get kmh(): number { return this.speed * 3.6; }
  get shiftLight(): boolean { return this.rpm > this.stats.redline * 0.9; }

  /** dir +1 = up, -1 = down. Returns true if the shift happened. */
  shift(dir: 1 | -1, clutchHeld: boolean): boolean {
    const next = this.gear + dir;
    if (next < 0 || next > 6) return false;
    if (!this.clutchAssist && !clutchHeld) {
      this.events.push('Grind! Hold the clutch to shift');
      return false;
    }
    this.gear = next;
    if (this.clutchAssist) this.shiftTimer = 0.3;
    return true;
  }

  /** Call when hitting another car. */
  crash(otherSpeed: number): void {
    const currentSpeed = Number.isFinite(this.speed) ? Math.max(0, this.speed) : 0;
    const safeOtherSpeed = Number.isFinite(otherSpeed) ? Math.max(0, otherSpeed) : 0;
    this.speed = Math.max(0, Math.min(currentSpeed, safeOtherSpeed) * 0.6);
  }

  update(dt: number, input: DriveInput, grade = 0, surfaceGrip = 1, rollingMultiplier = 1): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.1);
    const s = this.stats;
    const thr = clamp01(input.throttle);
    const brk = clamp01(input.brake);
    const pedal = clamp01(input.clutch);
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.status = 'ok';

    const clutchPedal = this.clutchAssist && this.shiftTimer > 0 ? 1 : pedal;
    const engagement = 1 - clutchPedal;
    const ratio = GEAR_RATIOS[this.gear] * s.finalDrive;
    const wheelRpm = (this.speed / WHEEL_RADIUS) * ratio * 9.549;
    this.slipRpm = this.gear > 0 ? this.rpm - wheelRpm : 0;

    if (this.stalled) {
      this.status = 'stalled';
      this.rpm = 0;
      if (this.gear === 0 || clutchPedal > 0.97) {
        this.stalled = false;
        this.rpm = IDLE_RPM;
        this.events.push('Engine restarted');
      }
    }

    let engineTorque = 0;
    if (!this.stalled) {
      const x = this.rpm / s.redline;
      const curve = Math.max(0.25, 1 - 2.2 * (x - 0.62) ** 2);
      if (this.rpm >= s.redline) {
        engineTorque = -this.peakTorque * 0.3;
        this.status = 'revlimit';
      } else if (thr > 0) {
        engineTorque = this.peakTorque * curve * thr;
      } else {
        engineTorque = -this.peakTorque * 0.12 * x;
      }
      if (thr < 0.05 && this.rpm < IDLE_RPM) {
        engineTorque += Math.min(this.peakTorque * 0.25, (IDLE_RPM - this.rpm) * 0.15);
      }
    }

    let clutchTorque = 0;
    let locked = false;
    if (!this.stalled) {
      let effectiveEngagement = engagement;
      if (this.clutchAssist && this.gear > 0 && this.gear <= 2 && wheelRpm < IDLE_RPM) {
        effectiveEngagement *= 0.55;
      }
      const capacity = this.peakTorque * 2.2 * effectiveEngagement * effectiveEngagement;
      const slip = this.rpm - wheelRpm;
      if (this.gear > 0 && effectiveEngagement > 0.02) {
        if (effectiveEngagement > 0.97 && Math.abs(slip) < 60 && Math.abs(engineTorque) < capacity) {
          this.rpm = wheelRpm;
          clutchTorque = engineTorque;
          locked = true;
        } else {
          clutchTorque = capacity * Math.tanh(slip / 60);
          this.rpm = Math.max(0, this.rpm + ((engineTorque - clutchTorque) / ENGINE_INERTIA) * 9.549 * dt);
        }

        if (locked && wheelRpm > s.redline * 1.25) {
          this.stalled = true;
          this.rpm = 0;
          clutchTorque = 0;
          this.events.push('Engine blown by over-rev!');
        } else if (this.rpm < 350 && effectiveEngagement > 0.97) {
          this.stalled = true;
          this.rpm = 0;
          clutchTorque = 0;
          this.events.push('STALLED! Press clutch');
        }
      } else {
        this.rpm = Math.max(0, this.rpm + (engineTorque / ENGINE_INERTIA) * 9.549 * dt);
        this.rpm = Math.min(this.rpm, s.redline * 1.08);
      }
    } else {
      this.slipRpm = 0;
    }

    let force = (clutchTorque * ratio * 0.9) / WHEEL_RADIUS;
    const tractionLimit = s.grip * Math.max(0, surfaceGrip) * s.massKg * GRAVITY * 0.55;
    if (Math.abs(force) > tractionLimit) {
      force = Math.sign(force) * tractionLimit;
      this.status = 'wheelspin';
    }
    const drag = 0.5 * 1.2 * 0.65 * this.speed * this.speed;
    const rolling = this.speed > 0.05
      ? 0.015 * s.massKg * GRAVITY * Math.max(0.1, rollingMultiplier)
      : 0;
    const braking = this.speed > 0 ? brk * s.grip * s.massKg * GRAVITY * 0.85 : 0;
    const gradeForce = s.massKg * GRAVITY * Math.sin(Number.isFinite(grade) ? grade : 0);
    this.speed = Math.max(0, this.speed + ((force - drag - rolling - braking - gradeForce) / s.massKg) * dt);
    this.slipRpm = this.gear > 0 ? this.rpm - wheelRpm : 0;
    if (this.status === 'revlimit' && this.lastReportedStatus !== 'revlimit') {
      this.events.push('REV LIMIT!');
    } else if (this.status === 'wheelspin' && this.lastReportedStatus !== 'wheelspin') {
      this.events.push('Wheelspin!');
    }
    this.lastReportedStatus = this.status;
  }
}
