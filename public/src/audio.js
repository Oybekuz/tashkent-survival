// Procedural audio: every sound is synthesised with WebAudio, no asset files.
import { clamp } from './util.js';

export class AudioSys {
  constructor(game) {
    this.game = game;
    this.ctx = null;
    this.lx = 0; this.lz = 0; this.lyaw = 0;
    this.loops = {};
    this.vol = 0.8; this.volFx = 1; this.volAmb = 1;     // master, effects (the world, the car, the body), ambience (wind, rain, crickets, music)
    this.muffle = 0;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.vol;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(ctx.destination);
    // world bus goes through a low-pass we can close when indoors
    this.worldLP = ctx.createBiquadFilter(); this.worldLP.type = 'lowpass'; this.worldLP.frequency.value = 18000;
    this.fxBus = ctx.createGain(); this.fxBus.gain.value = this.volFx; this.fxBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = this.volAmb; this.ambBus.connect(this.master);
    this.worldLP.connect(this.fxBus);
    // cheap slap-back echo for gunshots / big hits
    this.echo = ctx.createDelay(1); this.echo.delayTime.value = 0.21;
    const fb = ctx.createGain(); fb.gain.value = 0.34;
    const elp = ctx.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 1500;
    this.echo.connect(elp); elp.connect(fb); fb.connect(this.echo); elp.connect(this.worldLP);
    const n = ctx.sampleRate * 2, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.pluckCache = {};
    this.startAmbience();
  }

  // volumes from the settings (0..1 each)
  setVolumes(master, fx, amb) {
    this.vol = master; this.volFx = fx; this.volAmb = amb;
    if (!this.ctx) return;
    this.master.gain.value = master; this.fxBus.gain.value = fx; this.ambBus.gain.value = amb;
  }

  setListener(x, z, yaw, indoors) {
    this.lx = x; this.lz = z; this.lyaw = yaw;
    if (!this.ctx) return;
    const target = indoors ? 2600 : 18000;
    this.worldLP.frequency.setTargetAtTime(target, this.ctx.currentTime, 0.2);
  }

  // returns {gain, pan} for a world position, or null if inaudible
  spatial(x, z, ref, max) {
    if (x === undefined) return { g: 1, p: 0 };
    const dx = x - this.lx, dz = z - this.lz, d = Math.hypot(dx, dz);
    if (d > max) return null;
    const g = Math.min(1, ref / (ref + d)) * (1 - d / max);
    // right vector for yaw (camera looks down -z rotated by yaw)
    const rx = Math.cos(this.lyaw), rz = -Math.sin(this.lyaw);
    const p = d > 0.3 ? clamp((dx * rx + dz * rz) / d, -1, 1) * 0.85 : 0;
    return { g, p };
  }

  out(g, p, echo, amb) {
    const ctx = this.ctx, gain = ctx.createGain();
    gain.gain.value = g;
    let node = gain;
    if (ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = p; gain.connect(pn); node = pn; }
    node.connect(amb ? this.ambBus : this.worldLP);
    if (echo) { const eg = ctx.createGain(); eg.gain.value = echo; node.connect(eg); eg.connect(this.echo); }
    return gain;
  }

  noise(dest, t, dur, vol, ftype, f0, f1, q = 1, attack = 0.004) {
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true; src.loopStart = Math.random() * 1.5;
    const f = ctx.createBiquadFilter(); f.type = ftype; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  }

  tone(dest, t, dur, vol, type, f0, f1, attack = 0.004) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  play(name, x, z, vol = 1, rate = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + 0.002, R = Math.random;
    const S = SPEC[name] || [8, 40];
    const sp = this.spatial(x, z, S[0], S[1]);
    if (!sp || sp.g * vol < 0.004) return;
    const o = this.out(sp.g * vol, sp.p, S[2] || 0);
    switch (name) {
      case 'step': this.noise(o, t, 0.09, 0.22, 'lowpass', 700 + R() * 500, 200); this.tone(o, t, 0.06, 0.16, 'sine', 90, 50); break;
      case 'stepIn': this.noise(o, t, 0.07, 0.14, 'bandpass', 500 + R() * 300, 250, 1.5); this.tone(o, t, 0.08, 0.2, 'sine', 120, 60); break;
      case 'stepGrass': this.noise(o, t, 0.12, 0.16, 'bandpass', 2400 + R() * 1200, 900, 0.8); break;
      case 'stepWater': this.noise(o, t, 0.22, 0.3, 'bandpass', 1400 + R() * 800, 500, 1.2, 0.02); break;
      case 'swing': this.noise(o, t, 0.2 / rate, 0.34, 'bandpass', 500, 2600, 1.4, 0.05); break;
      case 'hit': this.noise(o, t, 0.1, 0.8, 'lowpass', 1600, 220); this.tone(o, t, 0.14, 0.75, 'sine', 150 * rate, 46); this.noise(o, t + 0.01, 0.16, 0.3, 'bandpass', 900, 300, 2); break;
      case 'hitBlade': this.noise(o, t, 0.08, 0.6, 'bandpass', 2600, 700, 1.2); this.tone(o, t, 0.1, 0.5, 'sine', 180, 60); this.noise(o, t + 0.02, 0.2, 0.3, 'lowpass', 1200, 200); break;
      case 'headshot': this.noise(o, t, 0.12, 0.9, 'lowpass', 2400, 180); this.tone(o, t, 0.2, 0.9, 'sine', 120, 34); this.noise(o, t + 0.03, 0.3, 0.4, 'bandpass', 700, 200, 1.6); break;
      case 'shove': this.noise(o, t, 0.1, 0.4, 'lowpass', 700, 150); this.tone(o, t, 0.12, 0.5, 'sine', 110, 50); break;
      case 'stomp': this.tone(o, t, 0.2, 0.9, 'sine', 100, 34); this.noise(o, t, 0.14, 0.7, 'lowpass', 900, 150); this.noise(o, t + 0.02, 0.22, 0.35, 'bandpass', 1400, 400, 1.5); break;
      case 'bodyfall': this.tone(o, t, 0.25, 0.6, 'sine', 80, 30); this.noise(o, t, 0.2, 0.4, 'lowpass', 500, 100); break;
      case 'groan': {
        const f = (72 + R() * 50) * rate, dur = 0.7 + R() * 0.9, ctx = this.ctx;
        const osc = ctx.createOscillator(); osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f * 1.15, t); osc.frequency.linearRampToValueAtTime(f * (0.7 + R() * 0.2), t + dur);
        const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 5 + R() * 9; lg.gain.value = f * 0.07; lfo.connect(lg); lg.connect(osc.frequency);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5, t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        for (const [ff, q, gg] of [[520 + R() * 200, 5, 1], [1100 + R() * 400, 7, 0.5], [2500, 6, 0.16]]) {
          const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = ff; b.Q.value = q;
          const bg = ctx.createGain(); bg.gain.value = gg; osc.connect(b); b.connect(bg); bg.connect(g);
        }
        g.connect(o); osc.start(t); lfo.start(t); osc.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
        this.noise(o, t, dur, 0.07, 'bandpass', 900, 500, 1, dur * 0.3);
        break;
      }
      case 'snarl': {
        const ctx = this.ctx, f = 110 + R() * 60, dur = 0.35 + R() * 0.2;
        const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.setValueAtTime(f, t); osc.frequency.exponentialRampToValueAtTime(f * 1.7, t + dur * 0.4); osc.frequency.exponentialRampToValueAtTime(f * 0.8, t + dur);
        const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 28; lg.gain.value = f * 0.2; lfo.connect(lg); lg.connect(osc.frequency);
        const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = 900; b.Q.value = 2;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.8, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(b); b.connect(g); g.connect(o); osc.start(t); lfo.start(t); osc.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
        this.noise(o, t, dur, 0.25, 'bandpass', 1800, 900, 1.5);
        break;
      }
      case 'doorOpen': this.noise(o, t, 0.25, 0.25, 'bandpass', 500, 1300, 6, 0.05); this.tone(o, t, 0.05, 0.3, 'square', 180, 90); break;
      case 'doorClose': this.tone(o, t, 0.12, 0.6, 'sine', 120, 50); this.noise(o, t, 0.08, 0.4, 'lowpass', 900, 200); break;
      case 'locked': this.tone(o, t, 0.04, 0.35, 'square', 900, 500); this.tone(o, t + 0.09, 0.04, 0.35, 'square', 800, 450); this.noise(o, t, 0.12, 0.18, 'bandpass', 2400, 1200, 3); break;
      case 'thump': this.tone(o, t, 0.2, 1.0, 'sine', 95, 38); this.noise(o, t, 0.12, 0.55, 'lowpass', 600, 120); break;
      case 'woodBreak': this.noise(o, t, 0.3, 0.9, 'bandpass', 1500, 300, 0.8); this.tone(o, t, 0.2, 0.7, 'sawtooth', 160, 50); for (let i = 0; i < 5; i++) this.noise(o, t + 0.03 + R() * 0.25, 0.05, 0.4, 'bandpass', 1200 + R() * 2000, 600, 3); break;
      case 'glass': this.noise(o, t, 0.28, 0.8, 'highpass', 3200, 5000, 0.7); for (let i = 0; i < 9; i++) this.tone(o, t + R() * 0.35, 0.09 + R() * 0.12, 0.13, 'sine', 2200 + R() * 4200, 0, 0.002); this.noise(o, t + 0.2, 0.5, 0.2, 'highpass', 5000); break;
      case 'pistol': this.noise(o, t, 0.06, 1.0, 'highpass', 900, 3000); this.noise(o, t, 0.3, 0.9, 'lowpass', 2600, 240); this.tone(o, t, 0.16, 1.0, 'sine', 170, 42); break;
      case 'shotgun': this.noise(o, t, 0.09, 1.0, 'highpass', 500, 1500); this.noise(o, t, 0.5, 1.0, 'lowpass', 1900, 150); this.tone(o, t, 0.3, 1.0, 'sine', 120, 30); break;
      case 'rifle': this.noise(o, t, 0.05, 1.0, 'highpass', 1500, 4000); this.noise(o, t, 0.36, 1.0, 'lowpass', 3200, 200); this.tone(o, t, 0.2, 1.0, 'sine', 200, 40); break;
      case 'dry': this.tone(o, t, 0.03, 0.4, 'square', 1500, 700); break;
      case 'reload': this.tone(o, t, 0.03, 0.3, 'square', 700, 300); this.noise(o, t, 0.06, 0.25, 'bandpass', 2600, 1200, 3); this.tone(o, t + 0.22, 0.04, 0.4, 'square', 1100, 400); this.noise(o, t + 0.22, 0.07, 0.3, 'bandpass', 3200, 1500, 3); break;
      case 'eat': for (let i = 0; i < 4; i++) this.noise(o, t + i * 0.22, 0.09, 0.3, 'bandpass', 900 + R() * 500, 400, 2); break;
      case 'drink': for (let i = 0; i < 4; i++) this.tone(o, t + i * 0.2, 0.1, 0.25, 'sine', 300 + R() * 80, 180 + R() * 40, 0.02); break;
      case 'pickup': this.tone(o, t, 0.05, 0.22, 'triangle', 620, 880); this.noise(o, t, 0.05, 0.1, 'bandpass', 2800, 1600, 2); break;
      case 'drop': this.tone(o, t, 0.07, 0.22, 'triangle', 420, 260); break;
      case 'ui': this.tone(o, t, 0.035, 0.14, 'triangle', 760, 620); break;
      case 'equip': this.noise(o, t, 0.1, 0.3, 'bandpass', 2000, 4200, 2, 0.02); this.tone(o, t + 0.05, 0.04, 0.2, 'square', 500, 300); break;
      case 'bandage': this.noise(o, t, 0.35, 0.2, 'bandpass', 3000, 1600, 1.2, 0.1); break;
      case 'rip': this.noise(o, t, 0.3, 0.4, 'highpass', 1800, 4200, 1, 0.02); break;
      case 'hammer': this.tone(o, t, 0.05, 0.8, 'square', 620, 260); this.noise(o, t, 0.06, 0.7, 'bandpass', 2400, 900, 2); this.tone(o, t, 0.12, 0.5, 'sine', 140, 60); break;
      case 'hurt': this.noise(o, t, 0.16, 0.5, 'bandpass', 700, 300, 1.2); this.tone(o, t, 0.2, 0.5, 'sawtooth', 190, 110); break;
      case 'bite': this.noise(o, t, 0.12, 0.8, 'bandpass', 1500, 500, 2); this.tone(o, t, 0.25, 0.6, 'sawtooth', 240, 100); this.noise(o, t + 0.05, 0.2, 0.4, 'lowpass', 900, 200); break;
      case 'horn': for (const f of [392, 494]) this.tone(o, t, 0.55 * rate, 0.32, 'square', f, f * 0.995, 0.02); break;
      case 'carLock': this.tone(o, t, 0.06, 0.3, 'square', 1250, 1250, 0.005); this.tone(o, t + 0.12, 0.06, 0.3, 'square', 1250, 1250, 0.005); this.noise(o, t, 0.05, 0.35, 'bandpass', 1800, 900, 3); break;
      case 'carUnlock': this.tone(o, t, 0.07, 0.3, 'square', 1150, 1150, 0.005); this.noise(o, t, 0.06, 0.35, 'bandpass', 1500, 800, 3); this.noise(o, t + 0.05, 0.05, 0.25, 'bandpass', 2200, 1200, 3); break;
      case 'trunk': this.tone(o, t, 0.16, 0.55, 'sine', 105, 55); this.noise(o, t, 0.1, 0.45, 'lowpass', 1100, 180); this.noise(o, t + 0.02, 0.06, 0.2, 'bandpass', 2600, 1400, 3); break;
      case 'gear': this.noise(o, t, 0.05, 0.22, 'bandpass', 1400, 700, 4); this.tone(o, t, 0.04, 0.16, 'square', 260, 140); break;
      case 'keys': for (let i = 0; i < 5; i++) this.tone(o, t + i * 0.035 + R() * 0.02, 0.05, 0.12, 'sine', 3200 + R() * 2400, 0, 0.002); break;
      case 'scrape': this.noise(o, t, 0.35, 0.5, 'bandpass', 900 + R() * 400, 500, 1.2, 0.02); break;
      case 'heart': this.tone(o, t, 0.1, 0.75, 'sine', 62, 38); this.tone(o, t + 0.17, 0.12, 0.55, 'sine', 54, 34); break;
      case 'levelup': [523, 659, 784, 1046].forEach((f, i) => this.tone(o, t + i * 0.09, 0.22, 0.2, 'triangle', f, 0, 0.01)); break;
      case 'engineStart': this.noise(o, t, 0.7, 0.5, 'bandpass', 300, 900, 2, 0.1); for (let i = 0; i < 6; i++) this.tone(o, t + i * 0.1, 0.07, 0.4, 'sawtooth', 70 + i * 6, 50); break;
      case 'engineFail': for (let i = 0; i < 5; i++) this.tone(o, t + i * 0.13, 0.08, 0.4, 'sawtooth', 62 - i * 3, 40); this.noise(o, t, 0.7, 0.3, 'bandpass', 400, 200, 2, 0.1); break;
      case 'carDoor': this.tone(o, t, 0.1, 0.7, 'sine', 140, 55); this.noise(o, t, 0.07, 0.5, 'lowpass', 1400, 300); break;
      case 'crash': this.noise(o, t, 0.5, 1.0, 'lowpass', 2600, 200); this.tone(o, t, 0.3, 1.0, 'sine', 90, 30); for (let i = 0; i < 6; i++) this.noise(o, t + R() * 0.3, 0.07, 0.5, 'bandpass', 2000 + R() * 3000, 800, 3); break;
      case 'splash': this.noise(o, t, 0.4, 0.5, 'bandpass', 1500, 500, 0.8, 0.03); break;
      case 'thunder': this.noise(o, t, 3.2, 1.0, 'lowpass', 420, 60, 0.7, 0.2); this.tone(o, t, 2.2, 0.6, 'sine', 55, 28, 0.2); break;
      case 'fire': this.noise(o, t, 0.5, 0.3, 'bandpass', 900, 400, 0.8, 0.1); break;
      case 'climb': this.noise(o, t, 0.4, 0.3, 'bandpass', 900, 400, 1, 0.1); this.tone(o, t + 0.3, 0.1, 0.4, 'sine', 100, 50); break;
      case 'chopper': for (let i = 0; i < 10; i++) { this.noise(o, t + i * 0.085, 0.07, 0.8, 'lowpass', 300, 90); this.tone(o, t + i * 0.085, 0.06, 0.5, 'sine', 70, 40); } break;
      case 'radio': this.noise(o, t, 0.5, 0.2, 'bandpass', 2400, 1800, 6, 0.05); this.tone(o, t + 0.1, 0.12, 0.1, 'sine', 1400, 900); break;
      case 'pluck': this.pluck(o, t, 146.83 * rate, 0.6); break;
    }
  }

  // Karplus-Strong plucked string (a guitar)
  pluck(dest, t, freq, vol) {
    const ctx = this.ctx, key = Math.round(freq * 10);
    let buf = this.pluckCache[key];
    if (!buf) {
      const sr = ctx.sampleRate, len = Math.floor(sr * 2.6), N = Math.max(2, Math.round(sr / freq));
      buf = ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0), ring = new Float32Array(N);
      for (let i = 0; i < N; i++) ring[i] = (Math.random() * 2 - 1) * (1 - i / N * 0.3);
      let p = 0;
      for (let i = 0; i < len; i++) { const nx = (p + 1) % N; const v = (ring[p] + ring[nx]) * 0.4975; d[i] = ring[p]; ring[p] = v; p = nx; }
      this.pluckCache[key] = buf;
    }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = vol;
    const bp = ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 900; bp.gain.value = 5;
    src.connect(bp); bp.connect(g); g.connect(dest); src.start(t);
  }

  startAmbience() {
    const ctx = this.ctx;
    const mk = (ftype, freq, q) => {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = ftype; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.ambBus); src.start();
      return { g, f };
    };
    this.loops.wind = mk('bandpass', 420, 0.6);
    this.loops.rain = mk('highpass', 2200, 0.5);
    this.loops.rainIn = mk('lowpass', 500, 0.7);
    // engine: two detuned saws through a low-pass
    const eg = ctx.createGain(); eg.gain.value = 0;
    const elp = ctx.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 500;
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(); o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = 50; o2.frequency.value = 25;
    const o2g = ctx.createGain(); o2g.gain.value = 0.5;
    o1.connect(elp); o2.connect(o2g); o2g.connect(elp); elp.connect(eg); eg.connect(this.fxBus); o1.start(); o2.start();
    this.loops.engine = { g: eg, o1, o2, lp: elp };
    this.loops.skid = mk('bandpass', 1150, 4);                 // tyres sliding
    // tension drone
    const dg = ctx.createGain(); dg.gain.value = 0;
    const d1 = ctx.createOscillator(), d2 = ctx.createOscillator(); d1.type = 'sine'; d2.type = 'sine'; d1.frequency.value = 55; d2.frequency.value = 58.3;
    d1.connect(dg); d2.connect(dg); dg.connect(this.ambBus); d1.start(); d2.start();
    this.loops.drone = { g: dg };
    this.windPhase = 0; this.cricket = 0; this.musicT = 0; this.musicStep = 0; this.heartT = 0;
  }

  // called every frame with ambient state
  update(dt, st) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, L = this.loops;
    this.windPhase += dt;
    const gust = 0.5 + 0.5 * Math.sin(this.windPhase * 0.23) * Math.sin(this.windPhase * 0.071 + 1);
    L.wind.g.gain.setTargetAtTime((st.indoors ? 0.015 : 0.05) + gust * (st.indoors ? 0.015 : 0.06) + st.rain * 0.05, t, 0.4);
    L.wind.f.frequency.setTargetAtTime(300 + gust * 400, t, 0.5);
    L.rain.g.gain.setTargetAtTime(st.rain * (st.indoors ? 0.02 : 0.2), t, 0.5);
    L.rainIn.g.gain.setTargetAtTime(st.rain * (st.indoors ? 0.3 : 0.05), t, 0.5);
    // engine: st.engine = rpm (0 idle .. 1 redline), st.load = throttle (0..1): louder and brighter under load
    const e = L.engine, ld = st.load || 0;
    e.g.gain.setTargetAtTime(st.engine > 0 ? (0.08 + st.engine * 0.08 + ld * 0.06) * (st.engineVol ?? 1) : 0, t, 0.06);
    if (st.engine > 0) { e.o1.frequency.setTargetAtTime(38 + st.engine * 120, t, 0.04); e.o2.frequency.setTargetAtTime(19 + st.engine * 60, t, 0.04); e.lp.frequency.setTargetAtTime(300 + st.engine * 700 + ld * 700, t, 0.06); }
    L.skid.g.gain.setTargetAtTime(Math.min(0.3, (st.skid || 0) * 0.3), t, 0.05);
    L.skid.f.frequency.setTargetAtTime(950 + (st.skid || 0) * 500, t, 0.1);
    L.drone.g.gain.setTargetAtTime(Math.min(0.16, st.tension * 0.16), t, 1.2);
    // crickets at night, outdoors
    if (st.night > 0.5 && st.rain < 0.3) {
      this.cricket -= dt;
      if (this.cricket <= 0) {
        this.cricket = 0.35 + Math.random() * 1.6;
        const g = this.out(st.indoors ? 0.012 : 0.04, Math.random() * 1.6 - 0.8, 0, true), f = 3800 + Math.random() * 900;
        for (let i = 0; i < 3; i++) this.tone(g, t + i * 0.055, 0.035, 1, 'sine', f, f * 1.01, 0.005);
      }
    }
    // heartbeat under panic
    if (st.panic > 45) {
      this.heartT -= dt;
      if (this.heartT <= 0) { this.heartT = 1.05 - st.panic * 0.006; const o = this.ctx.createGain(); o.gain.value = Math.min(0.5, (st.panic - 40) / 110); o.connect(this.fxBus); this.tone(o, t, 0.1, 0.8, 'sine', 62, 38); this.tone(o, t + 0.17, 0.12, 0.55, 'sine', 54, 34); }
    }
    // sparse guitar phrases: menu, death, and now and then in the quiet
    if (st.music > 0) {
      this.musicT -= dt;
      if (this.musicT <= 0) {
        const scale = [146.83, 164.81, 174.61, 196.0, 220.0, 233.08, 261.63, 293.66];
        const ph = PHRASES[Math.floor(Math.random() * PHRASES.length)];
        const g = this.ctx.createGain(); g.gain.value = 0.22 * st.music; g.connect(this.ambBus);
        const eg = this.ctx.createGain(); eg.gain.value = 0.3; g.connect(eg); eg.connect(this.echo);
        let tt = t + 0.05;
        for (const [n, d] of ph) { this.pluck(g, tt, scale[n], 0.9); tt += d * 0.34; }
        this.pluck(g, t + 0.05, 73.42, 0.7);
        this.musicT = (tt - t) + (st.music >= 1 ? 1.2 + Math.random() * 2.5 : 30 + Math.random() * 70);
      }
    }
  }
}

// [reference distance, max distance, echo send]
const SPEC = {
  step: [3, 22], stepIn: [3, 22], stepGrass: [3, 20], stepWater: [4, 26], swing: [4, 24], hit: [6, 45], hitBlade: [6, 40], headshot: [7, 50], shove: [5, 30], stomp: [6, 45],
  bodyfall: [5, 35], groan: [7, 60], snarl: [8, 60], doorOpen: [5, 34], doorClose: [6, 40], locked: [4, 26], thump: [10, 85, 0.2], woodBreak: [12, 100, 0.3], glass: [12, 100, 0.25],
  pistol: [40, 420, 0.6], shotgun: [50, 520, 0.7], rifle: [50, 520, 0.7], dry: [3, 20], reload: [3, 24], hammer: [10, 80, 0.15], crash: [20, 200, 0.5], engineStart: [10, 90],
  engineFail: [10, 80], carDoor: [8, 60], horn: [30, 300, 0.4], carLock: [8, 60], carUnlock: [6, 40], trunk: [7, 50], gear: [3, 12], keys: [2, 10], scrape: [8, 60], splash: [6, 40], thunder: [9999, 99999], fire: [5, 30], chopper: [9999, 99999], bite: [5, 30], hurt: [5, 30],
};

const PHRASES = [
  [[0, 2], [2, 1], [3, 1], [4, 3], [3, 1], [2, 1], [1, 1], [0, 4]],
  [[4, 2], [5, 1], [4, 1], [3, 2], [2, 2], [0, 4]],
  [[0, 1], [0, 1], [3, 2], [2, 1], [1, 1], [0, 3], [4, 1], [3, 1], [0, 4]],
  [[7, 2], [6, 1], [5, 1], [4, 3], [5, 1], [4, 1], [2, 1], [0, 5]],
  [[2, 1], [3, 1], [4, 2], [4, 1], [5, 1], [4, 2], [3, 1], [2, 1], [0, 4]],
];
