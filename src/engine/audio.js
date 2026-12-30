// Prosedürel Web Audio API Ortam Sesleri & Yürüyüş Adım Sesi (Harici ses dosyası gerektirmez!)
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.master = null;
    this.gains = {};
    this._noiseBuf = null;
    this._crackleTimer = 0;
  }

  _init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.45;
    this.master.connect(this.ctx.destination);

    // 2 saniyelik pembe gürültü (rüzgar, yağmur, dalga, adım için paylaşılan buffer)
    const sr = this.ctx.sampleRate;
    const len = sr * 2;
    const buf = this.ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.95 * b2 + w * 0.048;
      d[i] = (b0 + b1 + b2 + w * 0.12) * 0.42;
    }
    this._noiseBuf = buf;

    const mkLoop = (name, filterType, freq, q = 0.8) => {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const flt = this.ctx.createBiquadFilter();
      flt.type = filterType;
      flt.frequency.value = freq;
      flt.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(flt).connect(g).connect(this.master);
      src.start();
      this.gains[name] = { g, flt };
    };

    mkLoop('wind', 'bandpass', 420, 0.7);
    mkLoop('rain', 'highpass', 1750, 0.5);
    mkLoop('waves', 'lowpass', 320, 0.6);
  }

  async setEnabled(on) {
    this.enabled = !!on;
    if (this.enabled) {
      this._init();
      if (this.ctx && this.ctx.state === 'suspended') {
        try { await this.ctx.resume(); } catch { /* tarayıcı politikası */ }
      }
      if (this.master) this.master.gain.setTargetAtTime(0.45, this.ctx.currentTime, 0.15);
    } else if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.15);
    }
    return this.enabled;
  }

  _playCrackle() {
    if (!this.ctx || !this.enabled || !this._noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 1800 + Math.random() * 2400;
    flt.Q.value = 2.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    src.connect(flt).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5, 0.05);
  }

  update(dt, { windMul = 1, rainAmt = 0, camAboveWater = 20, nearFireDist = 999 }) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const windGain = Math.min(0.45, 0.08 + windMul * 0.12);
    this.gains.wind.g.gain.setTargetAtTime(windGain, t, 0.25);
    this.gains.wind.flt.frequency.setTargetAtTime(280 + windMul * 220, t, 0.3);

    this.gains.rain.g.gain.setTargetAtTime(Math.min(0.5, rainAmt * 0.38), t, 0.25);

    const shore = Math.max(0, 1 - Math.abs(camAboveWater) / 85);
    const waveLfo = 0.65 + 0.35 * Math.sin(t * 0.62);
    this.gains.waves.g.gain.setTargetAtTime(shore * 0.34 * waveLfo, t, 0.2);

    if (nearFireDist < 42) {
      this._crackleTimer -= dt;
      if (this._crackleTimer <= 0) {
        this._crackleTimer = 0.08 + Math.random() * 0.28;
        this._playCrackle();
      }
    }
  }

  playFootstep(surface = 'grass') {
    if (!this.ctx || !this.enabled || !this._noiseBuf) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    let dur = 0.09;

    if (surface === 'stone') {
      flt.type = 'bandpass'; flt.frequency.value = 1150 + Math.random() * 250; flt.Q.value = 1.6;
      g.gain.setValueAtTime(0.24, t); dur = 0.07;
    } else if (surface === 'water') {
      flt.type = 'lowpass'; flt.frequency.value = 680 + Math.random() * 180; flt.Q.value = 0.8;
      g.gain.setValueAtTime(0.32, t); dur = 0.16;
    } else if (surface === 'snow') {
      flt.type = 'highpass'; flt.frequency.value = 1400; flt.Q.value = 0.6;
      g.gain.setValueAtTime(0.20, t); dur = 0.12;
    } else {
      flt.type = 'lowpass'; flt.frequency.value = 540 + Math.random() * 140; flt.Q.value = 0.9;
      g.gain.setValueAtTime(0.22, t); dur = 0.09;
    }
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.4, dur + 0.02);
  }
}
