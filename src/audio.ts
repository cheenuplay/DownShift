export class EngineAudio {
  private context: AudioContext | null = null;
  private oscillator: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private muted = false;

  async start(): Promise<void> {
    if (this.context) {
      await this.context.resume();
      return;
    }
    this.context = new AudioContext();
    this.oscillator = this.context.createOscillator();
    this.oscillator.type = 'sawtooth';
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    this.gain = this.context.createGain();
    this.gain.gain.value = 0;
    this.oscillator.connect(filter);
    filter.connect(this.gain);
    this.gain.connect(this.context.destination);
    this.oscillator.start();
  }

  update(rpm: number, throttle: number, stalled: boolean): void {
    if (!this.context || !this.oscillator || !this.gain) return;
    const now = this.context.currentTime;
    this.oscillator.frequency.setTargetAtTime(Math.max(1, (rpm / 60) * 4), now, 0.05);
    const volume = this.muted || stalled ? 0 : 0.035 + Math.max(0, Math.min(1, throttle)) * 0.09;
    this.gain.gain.setTargetAtTime(volume, now, 0.06);
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted && this.gain && this.context) {
      this.gain.gain.setTargetAtTime(0, this.context.currentTime, 0.03);
    }
    return this.muted;
  }
}
