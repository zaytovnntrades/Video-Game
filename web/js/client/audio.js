// Synthesised arena sounds (no audio files): dribble, swish, rim, whistle, buzzer, crowd.
export class Sfx {
  constructor() { this.ctx = null; this.vol = 0.7; }
  unlock() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.m = this.ctx.createGain(); this.m.gain.value = this.vol; this.m.connect(this.ctx.destination); } catch { this.ctx = null; }
  }
  setVolume(v) { this.vol = v; if (this.m) this.m.gain.value = v; }
  env(node, a, peak, dur) { const t = this.ctx.currentTime, g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); node.connect(g); g.connect(this.m); }
  noise(dur, f0, f1, peak, type = 'bandpass') {
    if (!this.ctx) return; const c = this.ctx, b = c.createBuffer(1, Math.max(1, (c.sampleRate * dur) | 0), c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, c.currentTime); f.frequency.exponentialRampToValueAtTime(f1, c.currentTime + dur);
    s.connect(f); this.env(f, 0.005, peak, dur); s.start();
  }
  tone(type, f0, f1, dur, peak) { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, c.currentTime); o.frequency.exponentialRampToValueAtTime(f1, c.currentTime + dur); this.env(o, 0.005, peak, dur); o.start(); o.stop(c.currentTime + dur + 0.05); }
  play(k) {
    if (!this.ctx) return;
    if (k === 'dribble') { this.tone('sine', 140, 60, 0.08, 0.25); this.noise(0.05, 900, 300, 0.08); }
    if (k === 'swish') this.noise(0.35, 5000, 2500, 0.18, 'highpass');
    if (k === 'rim') { this.tone('triangle', 520, 380, 0.25, 0.2); this.tone('sine', 780, 600, 0.2, 0.08); }
    if (k === 'board') this.tone('square', 180, 120, 0.12, 0.12);
    if (k === 'whistle') { this.tone('sine', 2900, 2800, 0.35, 0.18); this.tone('sine', 3300, 3150, 0.3, 0.08); }
    if (k === 'buzzer') this.tone('sawtooth', 220, 210, 0.9, 0.2);
    if (k === 'cheer') this.noise(1.4, 1200, 700, 0.22);
    if (k === 'big') { this.noise(2.2, 1400, 600, 0.35); this.tone('sine', 90, 60, 0.4, 0.3); }
    if (k === 'ui') this.tone('triangle', 660, 880, 0.06, 0.1);
  }
}
