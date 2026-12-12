// Arcade effects for the 3D view, cheap enough for phones: two pooled particle clouds
// (soft dust/sweat with normal blending, additive sparks/glow), a fading ball trail,
// camera shake, rim shake and a dunk light. Everything is visual only and uses its own
// random numbers, so it never touches the game simulation.
import * as THREE from '../../vendor/three/three.module.js';
import { COURT } from '../sim/rules.js';

const VERT = `
attribute float size; attribute float alpha; attribute vec3 tint;
varying float vA; varying vec3 vC;
uniform float uScale;
void main() {
  vA = alpha; vC = tint;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
varying float vA; varying vec3 vC;
void main() {
  vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = vA * smoothstep(1.0, 0.35, r);
  gl_FragColor = vec4(vC, a);
}`;

class Pool {
  constructor(scene, n, additive) {
    this.n = n; this.next = 0;
    const g = (this.geo = new THREE.BufferGeometry());
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.grow = new Float32Array(n); this.grav = new Float32Array(n); this.a0 = new Float32Array(n);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('tint', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uScale: { value: 400 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 5;
    scene.add(this.pts);
  }
  spawn(x, y, z, vx, vy, vz, color, size, life, { grow = 0, grav = 0, alpha = 1 } = {}) {
    const i = this.next; this.next = (this.next + 1) % this.n;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set([color.r, color.g, color.b], i * 3);
    this.size[i] = size; this.life[i] = this.max[i] = life; this.grow[i] = grow; this.grav[i] = grav; this.a0[i] = alpha; this.alpha[i] = alpha;
  }
  update(dt) {
    let live = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      live++;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] -= this.grav[i] * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < 0.02 && this.grav[i] > 0) { this.pos[k + 1] = 0.02; this.vel[k + 1] *= -0.25; this.vel[k] *= 0.6; this.vel[k + 2] *= 0.6; }
      this.vel[k] *= 1 - dt * 1.5; this.vel[k + 2] *= 1 - dt * 1.5;
      this.size[i] += this.grow[i] * dt;
      const t = Math.max(0, this.life[i] / this.max[i]);
      this.alpha[i] = this.a0[i] * t;
    }
    if (live || this.dirty) {
      for (const a of ['position', 'tint', 'size', 'alpha']) this.geo.attributes[a].needsUpdate = true;
      this.dirty = live > 0;
    }
  }
  resize(h) { this.mat.uniforms.uScale.value = h * 0.6; }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.pts.removeFromParent(); }
}

const DUST = new THREE.Color('#c9b89a'), DUST_OUT = new THREE.Color('#9a8f80'), SWEAT = new THREE.Color('#dff3ff'), SPARK = new THREE.Color('#fff1a8'), HOT = new THREE.Color('#ff8a2a'), WHITE = new THREE.Color('#ffffff');

export class Vfx {
  constructor(scene, { outdoor = false, quality } = {}) {
    this.scene = scene; this.outdoor = outdoor;
    this.R = (() => { let s = 99991; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
    this.soft = new Pool(scene, 260, false);
    this.glow = new Pool(scene, 220, true);
    this.trailN = 14; this.trail = []; this.trailPool = new Pool(scene, this.trailN, true);
    this.shakeAmt = 0; this.shakeT = 0;
    this.rims = []; // { group, t }
    this.light = new THREE.PointLight(0xffb347, 0, 9, 2); this.light.position.set(0, COURT.rimY, 0); scene.add(this.light); // created now: no shader recompile later
    this.prev = new Map(); // per-player velocity, for dust on hard cuts
    this.setQuality(quality || { particles: 1 });
  }
  setQuality(q) { this.k = q.particles ?? 1; }
  n(base) { return Math.max(1, Math.round(base * this.k)); }

  // ------------------------------------------------------------ bursts
  dust(x, z, power = 1) {
    const c = this.outdoor ? DUST_OUT : DUST;
    for (let i = 0, n = this.n(6 * power); i < n; i++) {
      const a = this.R() * 6.28, s = 0.6 + this.R() * 1.2 * power;
      this.soft.spawn(x + Math.cos(a) * 0.15, 0.06, z + Math.sin(a) * 0.15, Math.cos(a) * s, 0.25 + this.R() * 0.4, Math.sin(a) * s, c, 0.12 + this.R() * 0.1, 0.45 + this.R() * 0.3, { grow: 0.5, alpha: 0.55 });
    }
  }
  sweat(x, y, z, n = 4) {
    for (let i = 0, m = this.n(n); i < m; i++) {
      const a = this.R() * 6.28;
      this.soft.spawn(x, y, z, Math.cos(a) * 1.4, 1.2 + this.R() * 1.4, Math.sin(a) * 1.4, SWEAT, 0.035 + this.R() * 0.03, 0.6 + this.R() * 0.3, { grav: 9.8, alpha: 0.9 });
    }
  }
  sparks(x, y, z, n = 14, color = SPARK, speed = 4) {
    for (let i = 0, m = this.n(n); i < m; i++) {
      const a = this.R() * 6.28, b = (this.R() - 0.3) * 2.2, s = speed * (0.5 + this.R());
      this.glow.spawn(x, y, z, Math.cos(a) * s, b * s * 0.6, Math.sin(a) * s, color, 0.06 + this.R() * 0.06, 0.25 + this.R() * 0.25, { grav: 6 });
    }
    this.glow.spawn(x, y, z, 0, 0, 0, WHITE, 0.9, 0.16, { grow: 3, alpha: 0.8 }); // flash core
  }
  // a ring of glow around a player's feet: special moves, ankle breakers
  aura(x, z, color, n = 16) {
    const c = new THREE.Color(color);
    for (let i = 0, m = this.n(n); i < m; i++) {
      const a = (i / m) * 6.28;
      this.glow.spawn(x + Math.cos(a) * 0.45, 0.1, z + Math.sin(a) * 0.45, Math.cos(a) * 0.8, 1.2 + this.R() * 0.8, Math.sin(a) * 0.8, c, 0.14, 0.5 + this.R() * 0.2, { grow: -0.1, alpha: 0.85 });
    }
  }
  shake(a) { this.shakeAmt = Math.max(this.shakeAmt, a); }
  rimShake(group) { if (group) this.rims.push({ group, t: 0.7, base: group.rotation.z }); }
  dunkLight(x, y, z) { this.light.position.set(x, y, z); this.light.intensity = 14; }

  // ------------------------------------------------------------ per frame
  update(dt, g, camera, ballFast) {
    // ball trail: recent positions, shown while the ball flies fast
    const b = g.ball;
    this.trail.unshift([b.x, b.y, b.z]); if (this.trail.length > this.trailN) this.trail.pop();
    const tp = this.trailPool;
    for (let i = 0; i < this.trailN; i++) {
      const p = this.trail[i] || this.trail[this.trail.length - 1];
      tp.pos.set(p, i * 3); tp.col.set([1, 0.55 - i * 0.02, 0.15], i * 3);
      tp.size[i] = 0.24 * (1 - i / this.trailN); tp.alpha[i] = ballFast ? 0.5 * (1 - i / this.trailN) : 0; tp.life[i] = 0;
    }
    for (const a of ['position', 'tint', 'size', 'alpha']) tp.geo.attributes[a].needsUpdate = true;
    // dust on hard stops and cuts, sweat when tired and running hard
    for (const pl of g.ps) {
      if (!pl.onCourt) continue;
      const pv = this.prev.get(pl.id) || [pl.vx, pl.vz];
      const dv = Math.hypot(pl.vx - pv[0], pl.vz - pv[1]);
      if (dv > 3.2 * dt * 60 * 0.06 && pl.y < 0.05 && Math.hypot(pv[0], pv[1]) > 3) this.dust(pl.x, pl.z, Math.min(1.5, dv / 2));
      this.prev.set(pl.id, [pl.vx, pl.vz]);
      if (pl.stamina < 0.55 && Math.hypot(pl.vx, pl.vz) > 4.5 && this.R() < dt * 1.5) this.sweat(pl.x, (pl.p.height || 2) + 0.05, pl.z, 2);
    }
    this.soft.update(dt); this.glow.update(dt);
    // rims wobble after a dunk
    for (const r of this.rims) { r.t -= dt; r.group.rotation.z = r.base + Math.sin(r.t * 40) * 0.05 * Math.max(0, r.t); }
    this.rims = this.rims.filter((r) => { if (r.t > 0) return true; r.group.rotation.z = r.base; return false; });
    this.light.intensity = Math.max(0, this.light.intensity - dt * 30);
    // camera shake (applied after the camera is placed)
    if (this.shakeAmt > 0.001) {
      this.shakeT += dt;
      const s = this.shakeAmt;
      camera.position.x += Math.sin(this.shakeT * 53) * s * 0.25; camera.position.y += Math.sin(this.shakeT * 71 + 1) * s * 0.2;
      camera.rotation.z += Math.sin(this.shakeT * 61 + 2) * s * 0.02;
      this.shakeAmt = Math.max(0, s - dt * 1.6);
    }
  }
  resize(h) { for (const p of [this.soft, this.glow, this.trailPool]) p.resize(h); }
  dispose() { for (const p of [this.soft, this.glow, this.trailPool]) p.dispose(); this.light.removeFromParent(); this.light.dispose?.(); }
}
export const COLORS = { SPARK, HOT };

// ---------------------------------------------------------------- weather
// Outdoor-court weather, animated entirely on the GPU from a time uniform (no per-frame
// buffer uploads): rain streaks with splashes, drifting leaves, or blowing sand.
const WX_VERT = `
attribute vec4 seed; // x, y0, z, phase
uniform float uTime, uScale, uFall, uWind, uTop, uSize, uSpanX;
varying float vPh; varying float vNear;
void main() {
  vPh = seed.w;
  float y = mod(seed.y - uTime * uFall * (0.8 + 0.4 * seed.w), uTop);
  float x = mod(seed.x + uTime * uWind * (0.7 + 0.6 * seed.w) + uSpanX, uSpanX * 2.0) - uSpanX;
  x += sin(uTime * 1.7 + seed.w * 40.0) * 0.35 * step(uFall, 3.0); // leaves flutter
  vec4 mv = modelViewMatrix * vec4(x, y, seed.z, 1.0);
  vNear = smoothstep(2.5, 6.0, -mv.z); // drops right at the lens fade out instead of filling the screen
  gl_PointSize = min(uSize * uScale / max(0.1, -mv.z), 48.0);
  gl_Position = projectionMatrix * mv;
}`;
const WX_FRAG = `
uniform vec3 uC1, uC2; uniform float uAlpha, uStreak;
varying float vPh; varying float vNear;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  // rain: thin vertical streak; leaves/sand: soft blob
  float a = uStreak > 0.5 ? smoothstep(0.08, 0.0, abs(d.x)) * smoothstep(0.5, 0.2, abs(d.y)) : smoothstep(0.5, 0.25, length(d * vec2(1.0, 1.6)));
  if (a < 0.02) discard;
  gl_FragColor = vec4(mix(uC1, uC2, fract(vPh * 7.0)), a * uAlpha * vNear);
}`;
const WEATHER = {
  rain: { n: 1600, fall: 16, wind: 1.2, top: 14, size: 0.55, alpha: 0.45, streak: 1, c1: '#cfe3ff', c2: '#ffffff' },
  leaves: { n: 120, fall: 0.7, wind: 1.4, top: 9, size: 0.16, alpha: 0.95, streak: 0, c1: '#e0862b', c2: '#c9a227' },
  sand: { n: 600, fall: 0.15, wind: 6, top: 1.6, size: 0.07, alpha: 0.6, streak: 0, c1: '#e8d1a0', c2: '#fff3d6' },
};
export const WEATHER_KINDS = Object.keys(WEATHER);

export class Weather {
  constructor(scene, kind, q = { weather: 1 }) {
    const W = WEATHER[kind]; this.kind = kind; this.W = W;
    const span = COURT.length / 2 + 6, depth = COURT.width / 2 + 6, R = (() => { let s = 4242; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
    const seed = new Float32Array(W.n * 4);
    for (let i = 0; i < W.n; i++) seed.set([(R() * 2 - 1) * span, R() * W.top, (R() * 2 - 1) * depth, R()], i * 4);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(W.n * 3), 3)); // unused, keeps three happy
    this.mat = new THREE.ShaderMaterial({
      vertexShader: WX_VERT, fragmentShader: WX_FRAG, transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uScale: { value: 400 }, uFall: { value: W.fall }, uWind: { value: W.wind }, uTop: { value: W.top }, uSize: { value: W.size }, uSpanX: { value: span }, uAlpha: { value: W.alpha }, uStreak: { value: W.streak }, uC1: { value: new THREE.Color(W.c1) }, uC2: { value: new THREE.Color(W.c2) } },
    });
    this.pts = new THREE.Points(this.geo, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 4;
    scene.add(this.pts);
    this.splashT = 0; this.setQuality(q);
  }
  setQuality(q) { const k = q.weather ?? 1; this.k = k; this.geo.setDrawRange(0, Math.round(this.W.n * k)); this.pts.visible = k > 0; }
  update(dt, vfx) {
    this.mat.uniforms.uTime.value += dt;
    if (this.kind === 'rain' && vfx && this.k > 0) { // splashes on the court
      this.splashT += dt * 45 * this.k;
      while (this.splashT > 1) {
        this.splashT--;
        const x = (vfx.R() * 2 - 1) * (COURT.length / 2), z = (vfx.R() * 2 - 1) * (COURT.width / 2);
        vfx.soft.spawn(x, 0.03, z, 0, 0.6, 0, SWEAT, 0.05, 0.22, { grow: 0.5, alpha: 0.6 });
      }
    }
  }
  resize(h) { this.mat.uniforms.uScale.value = h * 0.6; }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.pts.removeFromParent(); }
}
