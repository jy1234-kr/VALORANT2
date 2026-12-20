import { WeaponId } from './types';

class TacticalAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const length = this.ctx.sampleRate * 1.0;
      const buf = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  private playNoiseBurst(duration: number, filterFreq: number, filterType: BiquadFilterType, gainVal: number, delay = 0): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, filterFreq * 0.25), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    src.start(now);
    src.stop(now + duration);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gainVal: number,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration);
  }

  public playGunshot(weaponId: WeaponId, volumeScale = 1): void {
    if (this.muted) return;
    const v = Math.min(1, Math.max(0.08, volumeScale));
    switch (weaponId) {
      case 'vandal':
      case 'warden':
        this.playNoiseBurst(0.16, 2200, 'bandpass', 0.34 * v);
        this.playTone(170, 48, 0.12, 'sawtooth', 0.28 * v);
        break;
      case 'guardian':
        this.playNoiseBurst(0.18, 2500, 'bandpass', 0.38 * v);
        this.playTone(195, 55, 0.14, 'sawtooth', 0.3 * v);
        break;
      case 'bulldog':
        this.playNoiseBurst(0.13, 2400, 'bandpass', 0.28 * v);
        this.playTone(210, 72, 0.1, 'sawtooth', 0.22 * v);
        break;
      case 'phantom':
        this.playNoiseBurst(0.1, 3200, 'bandpass', 0.18 * v);
        this.playTone(230, 85, 0.08, 'triangle', 0.16 * v);
        break;
      case 'spectre':
        this.playNoiseBurst(0.08, 3600, 'highpass', 0.14 * v);
        this.playTone(280, 110, 0.06, 'triangle', 0.12 * v);
        break;
      case 'stinger':
      case 'frenzy':
        this.playNoiseBurst(0.075, 3100, 'bandpass', 0.2 * v);
        this.playTone(300, 120, 0.06, 'sawtooth', 0.15 * v);
        break;
      case 'shorty':
      case 'bucky':
      case 'judge':
        this.playNoiseBurst(0.24, 1400, 'lowpass', 0.44 * v);
        this.playTone(135, 36, 0.18, 'sawtooth', 0.34 * v);
        break;
      case 'operator':
      case 'outlaw':
        this.playNoiseBurst(0.35, 1600, 'lowpass', 0.45 * v);
        this.playTone(130, 32, 0.32, 'sawtooth', 0.4 * v);
        this.playTone(900, 120, 0.12, 'square', 0.15 * v, 0.02);
        break;
      case 'marshal':
        this.playNoiseBurst(0.24, 2100, 'bandpass', 0.36 * v);
        this.playTone(210, 50, 0.2, 'sawtooth', 0.3 * v);
        break;
      case 'sheriff':
        this.playNoiseBurst(0.2, 2600, 'bandpass', 0.36 * v);
        this.playTone(240, 58, 0.16, 'sawtooth', 0.3 * v);
        break;
      case 'ghost':
      case 'bandit':
        this.playNoiseBurst(0.09, 3400, 'highpass', 0.16 * v);
        this.playTone(250, 95, 0.07, 'triangle', 0.16 * v);
        break;
      case 'classic':
        this.playNoiseBurst(0.1, 2800, 'bandpass', 0.2 * v);
        this.playTone(260, 85, 0.09, 'triangle', 0.18 * v);
        break;
      case 'ares':
      case 'odin':
        this.playNoiseBurst(0.14, 1800, 'lowpass', 0.32 * v);
        this.playTone(150, 52, 0.11, 'sawtooth', 0.26 * v);
        break;
      case 'knife':
        this.playNoiseBurst(0.08, 4200, 'bandpass', 0.12 * v);
        break;
      case 'kunai':
        this.playTone(1400, 620, 0.09, 'sine', 0.16 * v);
        this.playNoiseBurst(0.06, 5200, 'highpass', 0.1 * v);
        break;
    }
  }

  public playHitmarker(headshot: boolean): void {
    if (headshot) {
      // Signature metallic crisp headshot dink
      this.playTone(1850, 2400, 0.09, 'triangle', 0.22);
      this.playTone(980, 1250, 0.12, 'sine', 0.18);
    } else {
      this.playTone(320, 140, 0.05, 'triangle', 0.14);
    }
  }

  public playKillConfirm(combo: number): void {
    const base = 440 + Math.min(combo, 5) * 90;
    this.playTone(base, base * 1.25, 0.14, 'triangle', 0.2);
    this.playTone(base * 1.5, base * 1.5, 0.18, 'sine', 0.15, 0.06);
  }

  public playReload(): void {
    this.playTone(520, 380, 0.05, 'square', 0.08);
    this.playTone(760, 920, 0.07, 'square', 0.08, 0.35);
  }

  public playFootstep(): void {
    this.playNoiseBurst(0.045, 500, 'lowpass', 0.05);
  }

  public playBuy(): void {
    this.playTone(620, 880, 0.08, 'sine', 0.12);
  }

  public playSpikeBeep(urgency: number): void {
    // urgency 0..1
    const freq = 920 + urgency * 480;
    this.playTone(freq, freq * 0.96, 0.08, 'sine', 0.18);
  }

  public playSpikePlant(): void {
    this.playTone(440, 880, 0.16, 'triangle', 0.2);
    this.playTone(660, 1320, 0.22, 'sine', 0.2, 0.1);
  }

  public playSpikeDefuse(): void {
    this.playTone(523, 659, 0.14, 'sine', 0.2);
    this.playTone(659, 1046, 0.25, 'sine', 0.2, 0.12);
  }

  public playSpikeExplode(): void {
    this.playNoiseBurst(1.1, 900, 'lowpass', 0.55);
    this.playTone(110, 24, 1.0, 'sawtooth', 0.5);
  }

  public playAbility(kind: 'dash' | 'smoke' | 'flash' | 'fire' | 'ult'): void {
    switch (kind) {
      case 'dash':
        this.playNoiseBurst(0.22, 3200, 'bandpass', 0.24);
        this.playTone(300, 750, 0.18, 'sine', 0.14);
        break;
      case 'smoke':
        this.playNoiseBurst(0.35, 1100, 'lowpass', 0.22);
        this.playTone(220, 110, 0.2, 'sine', 0.12);
        break;
      case 'flash':
        this.playTone(2200, 4200, 0.18, 'sine', 0.28);
        this.playNoiseBurst(0.25, 5000, 'highpass', 0.25);
        break;
      case 'fire':
        this.playNoiseBurst(0.4, 1500, 'bandpass', 0.24);
        this.playTone(180, 90, 0.25, 'sawtooth', 0.18);
        break;
      case 'ult':
        this.playTone(220, 880, 0.35, 'sawtooth', 0.24);
        this.playTone(440, 1320, 0.4, 'sine', 0.22, 0.08);
        break;
    }
  }

  public playRoundEnd(won: boolean): void {
    if (won) {
      this.playTone(440, 554, 0.18, 'triangle', 0.2);
      this.playTone(554, 659, 0.22, 'triangle', 0.2, 0.12);
      this.playTone(659, 880, 0.35, 'sine', 0.24, 0.24);
    } else {
      this.playTone(330, 293, 0.2, 'sawtooth', 0.16);
      this.playTone(293, 220, 0.38, 'sawtooth', 0.18, 0.16);
    }
  }
}

export const audio = new TacticalAudio();
