import type { GapRating } from './gapping-score';

/**
 * Lightweight Web Audio close-call whoosh + escalating combo chime.
 * Gives tactile dopamine feedback every time you thread a highway gap cleanly!
 */
export class GappingSfx {
  private ctx: AudioContext | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playCloseCall(rating: GapRating, combo: number, threaded: boolean, volume = 0.6): void {
    if (volume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Short crisp Doppler air whoosh
    const dur = rating === 'razor' ? 0.22 : 0.16;
    const bufLen = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i += 1) {
      const env = Math.sin((i / bufLen) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(rating === 'razor' ? 1600 : 980, now);
    bp.frequency.exponentialRampToValueAtTime(340, now + dur);
    bp.Q.value = 1.6;
    const whooshGain = ctx.createGain();
    whooshGain.gain.value = Math.min(0.32, (rating === 'razor' ? 0.24 : 0.15) * volume);
    noise.connect(bp);
    bp.connect(whooshGain);
    whooshGain.connect(ctx.destination);
    noise.start(now);

    // 2. Clean rising combo chime (pentatonic pitch climb as combo builds!)
    const scale = [392, 440, 493.88, 587.33, 659.25, 783.99, 880, 987.77, 1174.66];
    const baseFreq = scale[Math.min(scale.length - 1, Math.max(0, combo - 2))] ?? 587.33;
    const osc = ctx.createOscillator();
    osc.type = rating === 'razor' || threaded ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    if (threaded) {
      osc.frequency.setValueAtTime(baseFreq * 1.25, now + 0.07);
    }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(Math.min(0.24, (rating === 'razor' ? 0.2 : 0.12) * volume), now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (threaded ? 0.28 : 0.18));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);
  }
}
