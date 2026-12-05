/** Tiny WebAudio synth: no external audio files, everything is generated. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private music: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private activeMusic = new Set<OscillatorNode>();
  sfxEnabled = true;
  musicEnabled = true;

  get ctxReady(): boolean {
    return this.ctx !== null;
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain();
    this.sfx.gain.value = 0.8;
    this.sfx.connect(this.master);
    this.music = this.ctx.createGain();
    this.music.gain.value = 0.14;
    this.music.connect(this.master);
    const len = Math.floor(this.ctx.sampleRate * 1.2);
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
  }

  setSfx(on: boolean): void {
    this.sfxEnabled = on;
    if (this.sfx) this.sfx.gain.value = on ? 0.8 : 0;
  }

  setMusic(on: boolean): void {
    this.musicEnabled = on;
    if (this.music) this.music.gain.value = on ? 0.14 : 0;
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.15, slideTo?: number, delay = 0): void {
    if (!this.ctx || !this.sfx || !this.sfxEnabled) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.sfx);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private hiss(dur: number, gain = 0.2, filter = 1200, type: BiquadFilterType = 'lowpass', delay = 0): void {
    if (!this.ctx || !this.sfx || !this.sfxEnabled || !this.noise) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = filter;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    src.start(t0);
    src.stop(t0 + dur);
  }

  play(name: string): void {
    if (!this.ctx || !this.sfxEnabled) return;
    switch (name) {
      case 'click': this.tone(720, 0.045, 'square', 0.045); break;
      case 'select': this.tone(520, 0.07, 'triangle', 0.08); this.tone(780, 0.06, 'triangle', 0.05, 900, 0.04); break;
      case 'deploy': this.hiss(0.22, 0.16, 900, 'bandpass'); this.tone(180, 0.16, 'sine', 0.08, 90); break;
      case 'sword': this.hiss(0.09, 0.16, 2600, 'highpass'); this.tone(240, 0.06, 'square', 0.03, 180); break;
      case 'arrow': this.tone(950, 0.1, 'triangle', 0.06, 420); break;
      case 'gun': this.hiss(0.12, 0.22, 1800, 'highpass'); this.tone(150, 0.08, 'square', 0.06, 80); break;
      case 'cannon': this.tone(100, 0.28, 'sine', 0.2, 36); this.hiss(0.18, 0.16, 500); break;
      case 'fireball': this.hiss(0.4, 0.2, 700, 'bandpass'); this.tone(130, 0.45, 'sawtooth', 0.12, 45); break;
      case 'zap': this.tone(1400, 0.12, 'square', 0.06, 380); this.tone(900, 0.18, 'sawtooth', 0.035, 160, 0.03); break;
      case 'explosion': this.hiss(0.55, 0.3, 600); this.tone(90, 0.5, 'sine', 0.24, 28); break;
      case 'towerdown': this.hiss(0.9, 0.4, 500); this.tone(70, 0.9, 'sine', 0.3, 22); this.tone(120, 0.5, 'square', 0.08, 40); break;
      case 'crown': this.tone(880, 0.16, 'triangle', 0.1); this.tone(1320, 0.22, 'triangle', 0.08, 1320, 0.07); break;
      case 'elixir': this.tone(660, 0.08, 'sine', 0.045); this.tone(990, 0.1, 'sine', 0.04, 990, 0.05); break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.12, f, i * 0.13));
        break;
      case 'lose':
        [392, 349, 311, 262].forEach((f, i) => this.tone(f, 0.4, 'triangle', 0.1, f, i * 0.15));
        break;
      default: break;
    }
  }

  private musicNote(freq: number, start: number, dur: number, gain: number, type: OscillatorType): void {
    if (!this.ctx || !this.music) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + Math.min(0.6, dur * 0.35));
    g.gain.linearRampToValueAtTime(gain * 0.72, start + dur * 0.62);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g);
    g.connect(this.music);
    osc.start(start);
    osc.stop(start + dur + 0.05);
    this.activeMusic.add(osc);
    osc.onended = () => {
      this.activeMusic.delete(osc);
      try { g.disconnect(); } catch { /* noop */ }
    };
  }

  private musicBar(): void {
    if (!this.ctx || !this.music || !this.musicEnabled) return;
    const battle = this.musicBattle;
    // Am – F – C – G, a warm low-mid pad. No detuned saw, no noise: this is a
    // deliberately quiet bed under the battle, not a lead line.
    const chords = battle
      ? [[110.0, 130.81, 164.81], [87.31, 110.0, 130.81], [130.81, 164.81, 196.0], [98.0, 123.47, 146.83]]
      : [[98.0, 123.47, 146.83], [110.0, 130.81, 164.81], [87.31, 110.0, 130.81], [130.81, 164.81, 196.0]];
    const arps = battle
      ? [440.0, 523.25, 659.26, 523.25, 392.0, 493.88, 587.33, 493.88]
      : [392.0, 493.88, 587.33, 493.88, 349.23, 440.0, 523.25, 440.0];
    const step = this.musicStep % 8;
    const chord = chords[Math.floor(step / 2) % 4];
    const t0 = this.ctx.currentTime + 0.02;
    const interval = battle ? 1.4 : 1.7;
    for (const f of chord) {
      this.musicNote(f, t0, interval * 0.92, 0.026, 'sine');
      this.musicNote(f * 2, t0, interval * 0.7, 0.007, 'triangle');
    }
    // A slow arpeggio, an octave above the pad, one note per pulse.
    const note = arps[step];
    this.musicNote(note, t0 + 0.1, interval * 0.5, 0.011, 'triangle');
    this.musicNote(note * 2, t0 + interval * 0.55, interval * 0.3, 0.005, 'sine');
    this.musicStep += 1;
  }

  private musicBattle = false;

  startMusic(kind: 'menu' | 'battle'): void {
    if (!this.ctx || !this.music || !this.musicEnabled) return;
    this.stopMusic();
    this.musicBattle = kind === 'battle';
    this.musicStep = 0;
    this.musicBar();
    const beat = kind === 'battle' ? 1400 : 1700;
    this.musicTimer = window.setInterval(() => this.musicBar(), beat);
  }

  stopMusic(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    for (const osc of [...this.activeMusic]) {
      try { osc.stop(); } catch { /* already stopped */ }
    }
    this.activeMusic.clear();
  }
}


