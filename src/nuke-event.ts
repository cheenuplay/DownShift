import * as THREE from 'three';

export type NukePhase = 'idle' | 'armed' | 'incoming' | 'detonated' | 'finished';

export interface NukeUpdateResult {
  phase: NukePhase;
  warningActive: boolean;
  flashOpacity: number;
  shake: number;
  justDetonated: boolean;
  showRunOver: boolean;
}

const WARNING_LEAD_METRES = 220;
const RUN_OVER_DELAY_S = 1.6;
const CLOUD_DURATION_S = 6.0;

/**
 * Tesla Easter Egg: between 2000 m and 3000 m, a glowing tactical nuke dives
 * from the sky, triggers a blinding flash + shockwave + rising mushroom cloud,
 * and shows the "NO AUTOMATIC ALLOWED" Run Over screen.
 */
export class NukeEasterEgg {
  private readonly group = new THREE.Group();
  private readonly missile = new THREE.Group();
  private readonly fireball: THREE.Mesh;
  private readonly fireballMat: THREE.MeshBasicMaterial;
  private readonly innerCore: THREE.Mesh;
  private readonly innerCoreMat: THREE.MeshBasicMaterial;
  private readonly shockwave: THREE.Mesh;
  private readonly shockwaveMat: THREE.MeshBasicMaterial;
  private readonly cloudGroup = new THREE.Group();
  private readonly cloudStem: THREE.Mesh;
  private readonly cloudCap: THREE.Mesh;
  private readonly cloudRing: THREE.Mesh;
  private readonly cloudMat: THREE.MeshBasicMaterial;
  private readonly plumeMat: THREE.MeshBasicMaterial;
  private readonly impactPoint = new THREE.Vector3();

  private phase: NukePhase = 'idle';
  private targetDistanceM = 2500;
  private blastTimer = 0;
  private whistleOsc: OscillatorNode | null = null;
  private whistleGain: GainNode | null = null;
  private audioCtx: AudioContext | null = null;

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = 'nuke-easter-egg';
    this.group.visible = false;
    this.scene.add(this.group);

    // Incoming tactical missile
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x30363b,
      roughness: 0.35,
      metalness: 0.8,
    });
    const noseMat = new THREE.MeshStandardMaterial({
      color: 0xd93526,
      emissive: 0xff4518,
      emissiveIntensity: 1.6,
      toneMapped: false,
      roughness: 0.3,
    });
    const finMat = new THREE.MeshStandardMaterial({
      color: 0x1d2124,
      roughness: 0.45,
      metalness: 0.65,
    });
    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 4.6, 12), bodyMat);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.8, 12), noseMat);
    nose.position.y = 3.2;
    this.missile.add(cylinder, nose);

    // 4 tail fins
    for (let i = 0; i < 4; i += 1) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.2, 0.9), finMat);
      const angle = (i * Math.PI) / 2;
      fin.position.set(Math.sin(angle) * 0.65, -1.7, Math.cos(angle) * 0.65);
      fin.rotation.y = angle;
      this.missile.add(fin);
    }

    // Glowing rocket plume behind the missile
    this.plumeMat = new THREE.MeshBasicMaterial({
      color: 0xffbb55,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.85, 8.5, 10), this.plumeMat);
    plume.rotation.x = Math.PI;
    plume.position.y = -6.4;
    this.missile.add(plume);

    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(1.6, 12, 12),
      new THREE.MeshBasicMaterial({
        color: 0xff621a,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    halo.position.y = -2.4;
    this.missile.add(halo);
    this.missile.visible = false;
    this.group.add(this.missile);

    // Blinding explosion fireball + inner white-hot core
    this.fireballMat = new THREE.MeshBasicMaterial({
      color: 0xff7b1c,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.fireball = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 16), this.fireballMat);
    this.fireball.visible = false;
    this.group.add(this.fireball);

    this.innerCoreMat = new THREE.MeshBasicMaterial({
      color: 0xfff8df,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.innerCore = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 14), this.innerCoreMat);
    this.innerCore.visible = false;
    this.group.add(this.innerCore);

    // Expanding ground shockwave ring
    this.shockwaveMat = new THREE.MeshBasicMaterial({
      color: 0xffe0b2,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.shockwave = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.0, 48), this.shockwaveMat);
    this.shockwave.rotation.x = -Math.PI / 2;
    this.shockwave.visible = false;
    this.group.add(this.shockwave);

    // Stylized rising mushroom cloud
    this.cloudMat = new THREE.MeshBasicMaterial({
      color: 0xe67a32,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.cloudStem = new THREE.Mesh(new THREE.CylinderGeometry(5, 10, 42, 16, 1, true), this.cloudMat);
    this.cloudStem.position.y = 20;
    this.cloudCap = new THREE.Mesh(new THREE.SphereGeometry(18, 20, 14), this.cloudMat);
    this.cloudCap.scale.set(1.5, 0.72, 1.5);
    this.cloudCap.position.y = 42;
    this.cloudRing = new THREE.Mesh(new THREE.TorusGeometry(20, 4.2, 10, 28), this.cloudMat);
    this.cloudRing.rotation.x = Math.PI / 2;
    this.cloudRing.position.y = 33;
    this.cloudGroup.add(this.cloudStem, this.cloudCap, this.cloudRing);
    this.cloudGroup.visible = false;
    this.group.add(this.cloudGroup);
  }

  get targetDistance(): number {
    return this.targetDistanceM;
  }

  get currentPhase(): NukePhase {
    return this.phase;
  }

  arm(targetDistance?: number): void {
    this.reset();
    // Randomized between 2000 m and 3000 m per run
    this.targetDistanceM = targetDistance ?? (2000 + Math.random() * 1000);
    this.phase = 'armed';
    this.group.visible = true;
  }

  reset(): void {
    this.stopWhistle();
    this.phase = 'idle';
    this.blastTimer = 0;
    this.group.visible = false;
    this.missile.visible = false;
    this.fireball.visible = false;
    this.innerCore.visible = false;
    this.shockwave.visible = false;
    this.cloudGroup.visible = false;
    this.fireballMat.opacity = 0;
    this.innerCoreMat.opacity = 0;
    this.shockwaveMat.opacity = 0;
    this.cloudMat.opacity = 0;
  }

  rebase(shift: THREE.Vector3): void {
    if (this.phase === 'detonated' || this.phase === 'finished') {
      this.impactPoint.sub(shift);
      this.fireball.position.copy(this.impactPoint);
      this.innerCore.position.copy(this.impactPoint);
      this.shockwave.position.set(this.impactPoint.x, this.impactPoint.y + 0.5, this.impactPoint.z);
      this.cloudGroup.position.copy(this.impactPoint);
    }
  }

  update(
    dt: number,
    distance: number,
    playerPos: THREE.Vector3,
    playerForward: THREE.Vector3,
    running: boolean,
  ): NukeUpdateResult {
    const empty: NukeUpdateResult = {
      phase: this.phase,
      warningActive: false,
      flashOpacity: 0,
      shake: 0,
      justDetonated: false,
      showRunOver: false,
    };
    if (this.phase === 'idle') return empty;

    if ((this.phase === 'armed' || this.phase === 'incoming') && running) {
      const remaining = this.targetDistanceM - distance;
      if (remaining <= WARNING_LEAD_METRES && remaining > 0) {
        if (this.phase === 'armed') {
          this.phase = 'incoming';
          this.startWhistle();
        }
        const t = 1 - remaining / WARNING_LEAD_METRES; // 0 (far/high) -> 1 (impact!)
        const alt = 145 * Math.pow(1 - t, 1.35) + 1.5;
        const ahead = 88 * (1 - t);
        const side = 16 * (1 - t);
        // Place missile nose-down diving toward the player!
        const right = new THREE.Vector3(-playerForward.z, 0, playerForward.x).normalize();
        const missilePos = playerPos.clone()
          .addScaledVector(playerForward, ahead)
          .addScaledVector(right, side);
        missilePos.y = playerPos.y + alt;
        this.missile.position.copy(missilePos);
        this.missile.visible = true;

        // Point +Y nose axis down toward player
        const toPlayer = playerPos.clone().sub(missilePos).normalize();
        this.missile.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), toPlayer);
        this.plumeMat.opacity = 0.72 + Math.sin(performance.now() * 0.04) * 0.22;
        this.updateWhistle(t);

        return {
          phase: this.phase,
          warningActive: true,
          flashOpacity: 0,
          shake: t > 0.65 ? (t - 0.65) * 1.4 : 0,
          justDetonated: false,
          showRunOver: false,
        };
      }

      if (remaining <= 0) {
        this.phase = 'detonated';
        this.blastTimer = 0;
        this.missile.visible = false;
        this.stopWhistle();
        this.playExplosion();
        this.impactPoint.copy(playerPos);
        this.fireball.position.copy(this.impactPoint);
        this.innerCore.position.copy(this.impactPoint);
        this.shockwave.position.set(this.impactPoint.x, this.impactPoint.y + 0.6, this.impactPoint.z);
        this.cloudGroup.position.copy(this.impactPoint);
        this.fireball.visible = true;
        this.innerCore.visible = true;
        this.shockwave.visible = true;
        this.cloudGroup.visible = true;
        return {
          phase: this.phase,
          warningActive: false,
          flashOpacity: 1,
          shake: 5.5,
          justDetonated: true,
          showRunOver: false,
        };
      }
      return empty;
    }

    if (this.phase === 'detonated' || this.phase === 'finished') {
      this.blastTimer += Math.max(0, dt);
      const t = Math.min(1, this.blastTimer / CLOUD_DURATION_S);
      // Expanding blazing fireball
      const fireScale = 4 + Math.pow(t, 0.55) * 58;
      this.fireball.scale.setScalar(fireScale);
      this.fireballMat.opacity = Math.max(0, 1 - t * 1.15);

      const coreScale = 2 + Math.pow(t, 0.5) * 30;
      this.innerCore.scale.setScalar(coreScale);
      this.innerCoreMat.opacity = Math.max(0, 1 - t * 2.1);

      // Fast ground shockwave ring
      const ringScale = 3 + t * 150;
      this.shockwave.scale.setScalar(ringScale);
      this.shockwaveMat.opacity = Math.max(0, (1 - t * 1.35) * 0.9);

      // Rising mushroom cloud
      const cloudGrow = 0.25 + Math.pow(t, 0.65) * 1.55;
      this.cloudGroup.scale.setScalar(cloudGrow);
      this.cloudMat.opacity = Math.min(0.88, this.blastTimer * 1.4) * Math.max(0.45, 1 - t * 0.45);

      const flashOpacity = Math.max(0, 1 - this.blastTimer / 1.15);
      const shake = Math.max(0, 5.5 * Math.exp(-this.blastTimer * 1.6));
      const showRunOver = this.blastTimer >= RUN_OVER_DELAY_S;
      if (showRunOver) this.phase = 'finished';

      return {
        phase: this.phase,
        warningActive: false,
        flashOpacity,
        shake,
        justDetonated: false,
        showRunOver,
      };
    }

    return empty;
  }

  private ensureAudio(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private startWhistle(): void {
    const ctx = this.ensureAudio();
    if (!ctx) return;
    this.stopWhistle();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 1150;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 950;
    filter.Q.value = 3;
    gain.gain.value = 0.001;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    this.whistleOsc = osc;
    this.whistleGain = gain;
  }

  private updateWhistle(t: number): void {
    if (!this.audioCtx || !this.whistleOsc || !this.whistleGain) return;
    const now = this.audioCtx.currentTime;
    // Classic falling whistle + frantic siren modulation!
    const siren = Math.sin(now * 14) * 90;
    const freq = Math.max(180, 1280 - t * 880 + siren);
    this.whistleOsc.frequency.setTargetAtTime(freq, now, 0.04);
    this.whistleGain.gain.setTargetAtTime(0.03 + t * 0.14, now, 0.05);
  }

  private stopWhistle(): void {
    if (this.whistleOsc) {
      try { this.whistleOsc.stop(); } catch {}
      this.whistleOsc.disconnect();
      this.whistleOsc = null;
    }
    if (this.whistleGain) {
      this.whistleGain.disconnect();
      this.whistleGain = null;
    }
  }

  private playExplosion(): void {
    const ctx = this.ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Massive sub-bass boom drop
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 2.2);
    subGain.gain.setValueAtTime(0.9, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 2.8);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 2.9);

    // 2. Filtered broadband nuclear roar noise burst
    const duration = 3.2;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.42));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + duration);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.85, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    noise.connect(lp);
    lp.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
  }
}
