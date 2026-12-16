// GEAR Up: DownShift - drivetrain simulation (no rendering dependencies).
// Units: metres, m/s, kg, rpm. Rear-wheel-drive car with a 6-speed manual.

export const IDLE_RPM = 900;
export const GEAR_RATIOS = [0, 3.6, 2.1, 1.45, 1.1, 0.88, 0.72]; // index 0 = neutral
const WHEEL_RADIUS = 0.32;
const GRAVITY = 9.81;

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
  clutch: boolean;     // true = clutch pedal pressed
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
    this.speed = Math.min(this.speed, otherSpeed) * 0.6;
  }

  update(dt: number, input: DriveInput): void {
    const s = this.stats;
    const thr = clamp01(input.throttle);
    const brk = clamp01(input.brake);
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.status = 'ok';

    const clutchIn = input.clutch || this.shiftTimer > 0;
    const ratio = GEAR_RATIOS[this.gear] * s.finalDrive;
    // wheel angular speed (rad/s) * ratio, converted to engine rpm (60/2pi = 9.549)
    const wheelRpm = (this.speed / WHEEL_RADIUS) * ratio * 9.549;
    let force = 0; // drive force at the tires, N
    let slip = 1;  // clutch slip factor (launch assist in gears 1-2)

    if (this.stalled) {
      this.status = 'stalled';
      this.rpm = Math.max(0, this.rpm - 3000 * dt);
      if (this.gear === 0 || input.clutch) {
        this.stalled = false;
        this.rpm = IDLE_RPM;
        this.events.push('Engine restarted');
      }
    } else if (this.gear === 0 || clutchIn) {
      // Engine free-revving: not connected to the wheels.
      const target = IDLE_RPM + thr * (s.redline - IDLE_RPM);
      this.rpm += (target - this.rpm) * Math.min(1, dt * (thr > 0 ? 5 : 2.5));
    } else {
      // Engine connected to the wheels.
      if (wheelRpm < IDLE_RPM) {
        if (this.gear <= 2) {
          // Clutch slip while launching.
          this.rpm = Math.max(wheelRpm, IDLE_RPM + thr * 2200);
          slip = thr > 0.05 ? 0.55 : 0.2;
        } else if (wheelRpm < IDLE_RPM * 0.65) {
          this.stalled = true;
          this.rpm = IDLE_RPM * 0.5;
          this.events.push('STALLED! Press clutch');
        } else {
          this.rpm = Math.max(wheelRpm, IDLE_RPM * 0.7); // lugging
          slip = 0.3;
        }
      } else {
        this.rpm = wheelRpm;
      }

      if (!this.stalled) {
        if (wheelRpm > s.redline * 1.25) {
          this.stalled = true;
          this.events.push('Engine blown by over-rev!');
        } else if (this.rpm >= s.redline) {
          // Rev limiter plus strong engine braking.
          force = (-this.peakTorque * 0.5 * ratio) / WHEEL_RADIUS;
          this.rpm = Math.min(this.rpm, s.redline * 1.1);
          this.status = 'revlimit';
        } else {
          const x = this.rpm / s.redline;
          const curve = Math.max(0.25, 1 - 2.2 * (x - 0.62) ** 2); // torque curve
          const torque = thr > 0 ? this.peakTorque * curve * thr : -this.peakTorque * 0.12 * x;
          force = ((torque * ratio * 0.9) / WHEEL_RADIUS) * (torque > 0 ? slip : 1);
          const limit = s.grip * s.massKg * GRAVITY * 0.55; // traction limit
          if (force > limit) {
            force = limit;
            this.status = 'wheelspin';
          }
        }
      }
    }

    const drag = 0.5 * 1.2 * 0.65 * this.speed * this.speed;
    const rolling = this.speed > 0.05 ? 0.015 * s.massKg * GRAVITY : 0;
    const braking = this.speed > 0 ? brk * s.grip * s.massKg * GRAVITY * 0.85 : 0;
    this.speed = Math.max(0, this.speed + ((force - drag - rolling - braking) / s.massKg) * dt);
    if (this.status === 'revlimit' && this.lastReportedStatus !== 'revlimit') {
      this.events.push('REV LIMIT!');
    } else if (this.status === 'wheelspin' && this.lastReportedStatus !== 'wheelspin') {
      this.events.push('Wheelspin!');
    }
    this.lastReportedStatus = this.status;
  }
}
