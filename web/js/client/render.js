// 3D view of a game: venue (broadcast arena, or a streetball venue), court with the
// regulation markings of the active ruleset, hoops, skinned athletes (built only for
// players on the floor), the ball, and cameras (broadcast, behind the play, intro orbit).
import * as THREE from '../../vendor/three/three.module.js';
import { RoomEnvironment } from '../../vendor/three/environments/RoomEnvironment.js';
import { COURT } from '../sim/rules.js';
import { Athlete } from './athlete.js';
import { buildVenue } from './venues.js';
import { QUALITY, applyScene } from './quality.js';
import { Vfx } from './vfx.js';

const L2 = COURT.length / 2, W2 = COURT.width / 2;

export function courtTexture(rules, colors, { wood = true, base = '#c99a5e', line = '#fafafa', paint = 0.75 } = {}) {
  const W = 2048, H = Math.round(W * COURT.width / COURT.length), s = W / COURT.length;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  if (wood) {
    for (let y = 0; y < H; y += 9) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '120,70,30' : '255,230,190'},${0.05 + Math.random() * 0.06})`; g.fillRect(0, y, W, 8); }
    for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(90,50,20,0.06)'; g.fillRect(Math.random() * W, Math.random() * H, 30 + Math.random() * 120, 1); }
  } else { // asphalt / sport surface speckle
    for (let i = 0; i < 26000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.08})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
  }
  const X = (x) => (x + L2) * s, Z = (z) => (z + W2) * s;
  g.lineWidth = 4; g.strokeStyle = line;
  for (const sd of [-1, 1]) {
    const bx = sd * L2, keyW = COURT.laneHalf * 2, ftx = sd * (COURT.boardX - COURT.ftDist);
    g.fillStyle = sd > 0 ? colors[0] : colors[1];
    g.globalAlpha = paint; g.fillRect(Math.min(X(bx), X(ftx)), Z(-keyW / 2), Math.abs(X(bx) - X(ftx)), keyW * s); g.globalAlpha = 1;
    g.strokeRect(Math.min(X(bx), X(ftx)), Z(-keyW / 2), Math.abs(X(bx) - X(ftx)), keyW * s);
    g.beginPath(); g.arc(X(ftx), Z(0), 1.83 * s, 0, Math.PI * 2); g.stroke();
    const hx = sd * COURT.hoopX, r = rules.three, cz = Math.min(rules.corner3Z, W2 - 0.91);
    const ang = Math.asin(Math.min(1, cz / r)), cornerX = hx - sd * Math.cos(ang) * r;
    g.beginPath(); g.moveTo(X(bx), Z(-cz)); g.lineTo(X(cornerX), Z(-cz)); g.stroke();
    g.beginPath(); g.moveTo(X(bx), Z(cz)); g.lineTo(X(cornerX), Z(cz)); g.stroke();
    g.beginPath(); if (sd > 0) g.arc(X(hx), Z(0), r * s, Math.PI - ang, Math.PI + ang); else g.arc(X(hx), Z(0), r * s, -ang, ang); g.stroke();
    g.beginPath(); if (sd > 0) g.arc(X(hx), Z(0), 1.22 * s, Math.PI / 2, Math.PI * 1.5); else g.arc(X(hx), Z(0), 1.22 * s, -Math.PI / 2, Math.PI / 2); g.stroke();
  }
  g.strokeRect(2, 2, W - 4, H - 4);
  g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
  g.beginPath(); g.arc(W / 2, H / 2, 1.83 * s, 0, Math.PI * 2); g.stroke();
  g.fillStyle = colors[0]; g.globalAlpha = 0.6; g.beginPath(); g.arc(W / 2, H / 2, 1.83 * s, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export class CourtView {
  // opts: { venue: 'arena' | streetball venue key, pmrem, kit: (side) => kit }
  constructor(renderer, game, opts = {}) {
    this.r = renderer; this.g = game; this.opts = opts;
    const scene = (this.scene = new THREE.Scene());
    const colors = [game.sides[0].color, game.sides[1]?.color || game.sides[0].color];
    this.venue = buildVenue(scene, opts.venue || 'arena', { game, colors, courtTexture });
    if (opts.pmrem) { // reflections for the glossy floor and rims
      this.env = opts.pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = this.env.texture; scene.environmentIntensity = this.venue.envIntensity ?? 0.35;
    }
    for (const sd of game.half ? [1] : [-1, 1]) this.hoop(sd);
    this.pm = [];
    const bt = document.createElement('canvas'); bt.width = 128; bt.height = 64; const bg = bt.getContext('2d');
    bg.fillStyle = '#d2691e'; bg.fillRect(0, 0, 128, 64); bg.strokeStyle = '#2a1408'; bg.lineWidth = 3;
    for (const x of [32, 64, 96]) { bg.beginPath(); bg.moveTo(x, 0); bg.lineTo(x, 64); bg.stroke(); } bg.beginPath(); bg.moveTo(0, 32); bg.lineTo(128, 32); bg.stroke();
    const btex = new THREE.CanvasTexture(bt); btex.colorSpace = THREE.SRGBColorSpace;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), new THREE.MeshStandardMaterial({ map: btex, roughness: 0.6 }));
    this.ball.castShadow = true; scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.13, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2; scene.add(this.ballShadow);
    this.rings = ['#ffe066', '#3dd6ff', '#ff6ad5', '#7dff7a'].map((c) => {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 32), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9 }));
      r.rotation.x = -Math.PI / 2; r.position.y = 0.02; r.visible = false; scene.add(r); return r;
    });
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
    this.vfx = new Vfx(scene, { outdoor: !['arena', 'rec'].includes(opts.venue || 'arena') });
    this.setQuality(opts.quality || QUALITY.high, false);
    this.camMode = 'broadcast'; this.camX = 0; this.camYaw = 0; this.hype = 0.2;
  }

  hoop(sd) {
    const g = new THREE.Group(); g.position.set(sd * COURT.hoopX, 0, 0); this.scene.add(g);
    const metal = new THREE.MeshStandardMaterial({ color: this.venue.poleColor || '#3a3f48', roughness: 0.35, metalness: 0.7 });
    const pad = new THREE.MeshStandardMaterial({ color: this.venue.padColor || '#c0392b', roughness: 0.7 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 1.4), pad); base.position.set(sd * 2.9, 0.55, 0); base.castShadow = true; g.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, COURT.rimY + 0.5, 12), metal); pole.position.set(sd * 2.7, (COURT.rimY + 0.5) / 2, 0); pole.castShadow = true; g.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 0.14), metal); arm.position.set(sd * 1.65, COURT.rimY + 0.45, 0); g.add(arm);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.07, 1.83), new THREE.MeshPhysicalMaterial({ color: '#e8f2fa', transparent: true, opacity: 0.4, roughness: 0.05, metalness: 0, transmission: 0 }));
    board.position.set(sd * (COURT.boardX - COURT.hoopX), COURT.rimY + 0.4, 0); g.add(board);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.1, 1.86), new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true })); frame.position.copy(board.position); g.add(frame);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.46, 0.6), new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true })); box.position.copy(board.position).add(new THREE.Vector3(-sd * 0.01, -0.15, 0)); g.add(box);
    // rim and net hang from a pivot at the backboard, so a dunk can rattle them
    const ax = sd * (COURT.boardX - COURT.hoopX), rimG = new THREE.Group(); rimG.position.set(ax, COURT.rimY, 0); g.add(rimG);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(COURT.rimR, 0.012, 8, 32), new THREE.MeshStandardMaterial({ color: '#e8541b', metalness: 0.5, roughness: 0.35 }));
    rim.rotation.x = Math.PI / 2; rim.position.set(-ax, 0, 0); rimG.add(rim);
    const net = new THREE.Mesh(new THREE.CylinderGeometry(COURT.rimR, COURT.rimR * 0.6, 0.42, 16, 3, true), new THREE.MeshBasicMaterial({ color: this.venue.netColor || '#ffffff', wireframe: true, transparent: true, opacity: 0.75 }));
    net.position.set(-ax, -0.21, 0); rimG.add(net);
    (this.nets ||= []).push({ net, sd, t: 0, rimG });
  }

  model(pl) {
    if (this.pm[pl.id]) return this.pm[pl.id];
    const s = this.g.sides[pl.side];
    const kit = { abbr: s.abbr, ...(this.opts.kit ? this.opts.kit(pl.side, pl) : { jersey: s.color, trim: s.color2, shorts: s.color, style: 'pro' }) };
    const a = new Athlete(pl.p, kit);
    this.scene.add(a.root);
    return (this.pm[pl.id] = a);
  }

  setQuality(q, recompile = true) {
    const shadowsChanged = this.q && this.q.shadows !== q.shadows;
    this.q = q; applyScene(this.scene, q, recompile && shadowsChanged); this.vfx.setQuality(q);
    if (this.venue.flashes) this.venue.flashes.visible = q.flashes;
  }
  setCamera(mode) { this.camMode = mode; if (mode === 'replay') { this.rT = 0; this.rPos = this.rLook = null; } }
  replayFocus(id, hx) { this.focus = { id, hx }; }
  // a line for the arena's big screen (score, clock and the latest caption)
  setInfo(info) { this.info = info; }
  cheer(level) { this.hype = Math.max(this.hype, level); }

  // gOverride: a recorded frame stand-in during instant replays (see replay.js)
  update(dt, gOverride = null) {
    const g = gOverride || this.g, b = g.ball;
    for (const pl of g.ps) {
      if (!pl.onCourt) { if (this.pm[pl.id]) this.pm[pl.id].root.visible = false; continue; }
      const m = this.model(pl);
      m.root.visible = true;
      m.root.position.set(pl.x, pl.y, pl.z);
      let dy = pl.face - m.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      m.root.rotation.y += dy * Math.min(1, dt * 12);
      m.update(pl, g, dt);
      if (m.ink) m.ink.visible = this.q.outline && this.camera.position.distanceTo(m.root.position) < this.q.outlineDist; // outline LOD
    }
    const holder = b.state === 'held' ? this.pm[b.owner] : null;
    if (holder && g.ps[b.owner]?.onCourt) { holder.ballPos(this.ball.position, g); this.wasHeld = true; } // the ball follows the dribbling hand
    else {
      if (this.wasHeld) { this.ballFrom = this.ball.position.clone(); this.blendT = 0.12; this.wasHeld = false; } // hand-off to the flight path without a pop
      this.ball.position.set(b.x, b.y, b.z);
      if (this.blendT > 0) { this.blendT -= dt; this.ball.position.lerp(this.ballFrom, Math.max(0, this.blendT / 0.12)); }
    }
    this.ball.rotation.x += dt * 8;
    const bp = this.ball.position;
    this.ballShadow.position.set(bp.x, 0.015, bp.z); this.ballShadow.material.opacity = Math.max(0.05, 0.35 - bp.y * 0.06);
    for (const n of this.nets) { if (n.t > 0) { n.t -= dt; n.net.scale.y = 1 + Math.sin(n.t * 30) * 0.15; } }
    let ri = 0;
    for (const s of g.replay ? [] : g.sides) {
      if (!s.human) continue;
      for (const id of s.nh > 1 ? s.ctrls : [s.ctrl]) { const r = this.rings[ri++], cp = g.ps[id]; if (!r || !cp) continue; r.visible = cp.onCourt; r.position.set(cp.x, 0.02, cp.z); }
    }
    for (; ri < this.rings.length; ri++) this.rings[ri].visible = false;
    this.hype = Math.max(0.15, this.hype - dt * 0.35);
    this.ballFast = b.state === 'shot' || b.state === 'pass' || g.replay;
    this.venue.update?.(dt, this.hype, g, this.info);
    // cameras
    const target = b.state === 'held' ? g.ps[b.owner] : b;
    const tx = target.x, tz = target.z;
    this.camX += (tx - this.camX) * Math.min(1, dt * 2.5);
    const cam = this.camera;
    if (this.camMode === 'replay' && this.focus) { // low baseline angle on the play, drifting slowly
      const f = g.ps[this.focus.id]?.onCourt ? g.ps[this.focus.id] : b, sg = Math.sign(this.focus.hx) || 1;
      this.rT = (this.rT || 0) + dt;
      const side = f.z >= 0 ? 1 : -1, sw = Math.sin(this.rT * 0.35) * 1.5;
      const want = new THREE.Vector3(f.x - sg * (4.2 + sw), 2.4 + this.rT * 0.15, f.z + side * (6.4 - sw * 0.6));
      this.rPos = (this.rPos || want.clone()).lerp(want, Math.min(1, dt * 2));
      const look = new THREE.Vector3(f.x, 1.6 + (f.y || 0) * 0.6, f.z);
      this.rLook = (this.rLook || look.clone()).lerp(look, Math.min(1, dt * 5));
      cam.position.copy(this.rPos); cam.lookAt(this.rLook); this.camYaw = 0;
    } else if (this.camMode === 'intro') {
      this.orbit = (this.orbit || 0) + dt * 0.12;
      cam.position.set(Math.cos(this.orbit) * 17, 7, Math.sin(this.orbit) * 13); cam.lookAt(0, 1.2, 0); this.camYaw = 0;
    } else if (this.camMode === 'tv') { // close, low TV sideline shot that follows the ball
      this.tvX = (this.tvX ?? tx) + (tx - (this.tvX ?? tx)) * Math.min(1, dt * 4.5);
      const cx = g.half ? Math.max(this.tvX * 0.75, 3.5) : this.tvX;
      this.tvZ = (this.tvZ ?? tz) + (tz - (this.tvZ ?? tz)) * Math.min(1, dt * 1.5);
      cam.position.set(cx, 4.4, W2 + 6.4 + Math.max(0, this.tvZ) * 0.25); cam.lookAt(cx, 1.25, this.tvZ * 0.35); this.camYaw = 0;
    } else if (this.camMode === 'broadcast') {
      const cx = g.half ? Math.max(tx * 0.6, 4) : this.camX * 0.85;
      cam.position.set(cx, 8.2, W2 + 10.5); cam.lookAt(cx, 1.0, tz * 0.3); this.camYaw = 0;
    } else {
      const atk = g.poss != null && g.sides[g.poss] ? g.hoopX(g.poss) : COURT.hoopX, sg = Math.sign(atk);
      const want = new THREE.Vector3(tx - sg * 9, 6.5, tz * 0.4);
      this.camPos = (this.camPos || want.clone()).lerp(want, Math.min(1, dt * 3));
      cam.position.copy(this.camPos); cam.lookAt(tx + sg * 6, 1.4, tz * 0.3);
      this.camYaw = sg > 0 ? -Math.PI / 2 : Math.PI / 2;
    }
    this.vfx.update(dt, g, cam, this.ballFast);
  }

  swish(side, dunk = false) {
    for (const n of this.nets) if (this.g.half || n.sd === Math.sign(this.g.hoopX(side))) { n.t = dunk ? 0.9 : 0.5; if (dunk) this.vfx.rimShake(n.rimG); }
  }
  // event-driven effects (the view knows where everything is)
  fx(e, g = this.g) {
    const V = this.vfx, pl = e.who != null ? g.ps[e.who] : null;
    switch (e.t) {
      case 'score': {
        const hx = g.hoopX(e.side), sd = Math.sign(hx);
        if (e.kind.includes('Dunk')) {
          V.shake(0.55); V.sparks(hx, COURT.rimY, 0, 22, undefined, 5); V.dunkLight(hx - sd * 0.6, COURT.rimY + 0.4, 0);
          if (pl) { V.sweat(pl.x, pl.y + (pl.p.height || 2), pl.z, 8); this.pm[pl.id]?.react('yell', 1.1); }
        } else if (e.three) V.sparks(hx, COURT.rimY - 0.2, 0, 12, new THREE.Color('#8fe3ff'), 2.5);
        if (pl) this.pm[pl.id]?.react('celebrate', 1.4);
        break;
      }
      case 'block': { const b = g.ball; V.sparks(b.x, b.y, b.z, 16, undefined, 4.5); V.shake(0.2); if (pl) this.pm[pl.id]?.react('yell', 0.9); break; }
      case 'steal': if (pl) { V.dust(pl.x, pl.z, 0.7); this.pm[pl.id]?.react('swipe', 0.35); } break;
      case 'stealTry': if (pl) this.pm[pl.id]?.react('swipe', 0.35); break;
      case 'shook': { const d = g.ps[e.who], by = g.ps[e.by]; if (d) { V.dust(d.x, d.z, 1.4); this.pm[d.id]?.react('stumble', 0.8); } if (by) V.aura(by.x, by.z, this.g.sides[by.side].color, 20); break; }
      case 'move': if (pl && e.chosen) V.aura(pl.x, pl.z, '#ffd166', 12); break;
      case 'foul': if (pl && e.shooting) { const v = g.ps[e.on]; if (v) V.sparks(v.x, (v.p.height || 2) * 0.8, v.z, 6, new THREE.Color('#ffffff'), 2); } break;
      case 'rebound': if (pl) this.pm[pl.id]?.react('reach', 0.4); break;
      case 'final': for (const p of g.ps) if (p.onCourt) this.pm[p.id]?.react(p.side === e.winner ? 'win' : 'lose', 99); break;
    }
  }
  resize(w, h) {
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vfx.resize(this.r.getDrawingBufferSize(new THREE.Vector2()).y);
  }
  dispose() {
    for (const m of this.pm) m?.dispose();
    this.venue.dispose?.(); this.vfx.dispose();
    this.env?.dispose();
    this.scene.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
  }
}
