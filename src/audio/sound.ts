import type { SimEvent } from '../sim/types';

/**
 * Zero-dependency procedural Web Audio API sound engine with lazy resume and voice limiting
 * (prevents clipping during gatling bursts & multi-ricochet chaos).
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private volume = 0.55;
  private activeVoices = 0;
  private readonly maxVoices = 12;
  private lastRicochetAt = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public handleEvents(events: readonly SimEvent[]): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    for (const ev of events) {
      switch (ev.type) {
        case 'shot':
          if (ev.weapon === 'laser') this.playLaser();
          else if (ev.weapon === 'gatling') this.playTone(340, 140, 0.05, 'square', 0.14);
          else if (ev.weapon === 'mine') this.playTone(260, 420, 0.08, 'triangle', 0.18);
          else this.playShot();
          break;
        case 'ricochet':
          this.playRicochet();
          break;
        case 'wall_crack':
          this.playNoise(0.08, 900, 0.2);
          break;
        case 'wall_break':
          this.playNoise(0.2, 520, 0.34);
          this.playTone(180, 58, 0.18, 'triangle', 0.26);
          break;
        case 'portal':
          this.playTone(ev.isTank ? 360 : 580, ev.isTank ? 880 : 1120, 0.16, 'sine', 0.18);
          break;
        case 'boost':
          this.playTone(280, 740, 0.15, 'sawtooth', 0.12);
          break;
        case 'pickup':
          this.playPickup();
          break;
        case 'shield_break':
          this.playTone(760, 220, 0.22, 'triangle', 0.28);
          break;
        case 'tank_hit':
          this.playArmorHit();
          break;
        case 'tank_destroyed':
        case 'frag_explode':
        case 'mine_explode':
          this.playExplosion();
          break;
      }
    }
  }

  private playTone(
    f0: number,
    f1: number,
    dur: number,
    type: OscillatorType,
    gainVal: number,
  ): void {
    if (!this.ctx || !this.masterGain || this.activeVoices >= this.maxVoices) return;
    this.activeVoices++;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1), now + dur);

    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.01);
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
  }

  private playNoise(dur: number, cutoffHz: number, gainVal: number): void {
    if (!this.ctx || !this.masterGain || this.activeVoices >= this.maxVoices) return;
    this.activeVoices++;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
  }

  private playShot(): void {
    this.playTone(230, 72, 0.11, 'triangle', 0.28);
    this.playNoise(0.07, 1400, 0.18);
  }

  private playRicochet(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastRicochetAt < 0.035) return;
    this.lastRicochetAt = now;
    // Crisp toy-plastic "clack" bounce sound
    this.playTone(720 + Math.random() * 180, 460, 0.055, 'triangle', 0.16);
  }

  private playLaser(): void {
    this.playTone(1320, 260, 0.24, 'sawtooth', 0.22);
    this.playTone(880, 180, 0.2, 'sine', 0.18);
  }

  private playPickup(): void {
    this.playTone(523, 784, 0.09, 'sine', 0.2);
    setTimeout(() => this.playTone(784, 1046, 0.12, 'sine', 0.2), 65);
  }

  private playArmorHit(): void {
    this.playTone(540, 145, 0.14, 'sawtooth', 0.24);
    this.playNoise(0.11, 1100, 0.28);
  }

  private playExplosion(): void {
    this.playNoise(0.38, 420, 0.45);
    this.playTone(130, 32, 0.34, 'sine', 0.36);
  }
}
