// Stylized basketball athlete: ONE skinned mesh per player (body, uniform, head, hair,
// shoes and accessories all baked together with vertex colours), so ten players stay
// cheap. Proportions come from the player's height and weight; poses come from the
// engine state (run, dribble, defensive stance, jump shot, layup, block, pass).
import * as THREE from '../../vendor/three/three.module.js';
import { mergeVertices } from '../../vendor/three/utils/BufferGeometryUtils.js';

const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const C = (c) => new THREE.Color(c);

// weights along a chain: joints = [{t, bone}] (t decreasing down the chain)
function chain(t, joints, b) {
  const s = joints.map((j, i) => (i === 0 ? 1 : sstep(j.t + b, j.t - b, t)));
  return joints.map((j, i) => [j.bone, Math.max(0, s[i] - (s[i + 1] ?? 0))]).filter((w) => w[1] > 0.001);
}

class Builder {
  constructor() { this.p = []; this.c = []; this.si = []; this.sw = []; this.idx = []; }
  v(x, y, z, col, w) {
    this.p.push(x, y, z); this.c.push(col.r, col.g, col.b);
    const ws = w.slice().sort((a, b) => b[1] - a[1]).slice(0, 4), tot = ws.reduce((s, a) => s + a[1], 0) || 1;
    for (let i = 0; i < 4; i++) { this.si.push(ws[i] ? ws[i][0] : 0); this.sw.push(ws[i] ? ws[i][1] / tot : 0); }
    return this.p.length / 3 - 1;
  }
  // rings: [{c:[x,y,z], rx, rz, w, col}] along a tube
  tube(rings, seg = 12, caps = true) {
    const ids = rings.map((r) => Array.from({ length: seg }, (_, j) => { const a = (j / seg) * Math.PI * 2; return this.v(r.c[0] + Math.sin(a) * r.rx, r.c[1], r.c[2] + Math.cos(a) * r.rz, r.colAt ? r.colAt(a) : r.col, r.w); }));
    for (let i = 0; i < rings.length - 1; i++) {
      const A = ids[i], B = ids[i + 1], down = rings[i + 1].c[1] < rings[i].c[1];
      for (let j = 0; j < seg; j++) { const j2 = (j + 1) % seg; if (down) this.idx.push(A[j], B[j], A[j2], A[j2], B[j], B[j2]); else this.idx.push(A[j], A[j2], B[j], A[j2], B[j2], B[j]); }
    }
    if (caps) {
      const down = rings[rings.length - 1].c[1] < rings[0].c[1];
      const cap = (ri, top) => { const r = rings[ri], c = this.v(r.c[0], r.c[1] + (top ? 1 : -1) * Math.min(r.rx, r.rz) * 0.5, r.c[2], r.col, r.w); for (let j = 0; j < seg; j++) { const a = ids[ri][j], b = ids[ri][(j + 1) % seg]; if (top) this.idx.push(c, a, b); else this.idx.push(c, b, a); } };
      cap(0, down); cap(rings.length - 1, !down);
    }
  }
  // a rigid piece of geometry bound fully to one bone, placed in bind space
  rigid(geo, matrix, bone, col) {
    const g = (geo.index ? geo : mergeVertices(geo)).clone(); g.applyMatrix4(matrix);
    const p = g.attributes.position, base = this.p.length / 3;
    for (let i = 0; i < p.count; i++) this.v(p.getX(i), p.getY(i), p.getZ(i), col, [[bone, 1]]);
    const ix = g.index.array; for (let i = 0; i < ix.length; i++) this.idx.push(base + ix[i]);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx); g.computeVertexNormals();
    return g;
  }
}

const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

function numberTexture(num, fg, bg) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 64, 64);
  g.fillStyle = fg; g.font = 'bold 46px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(num), 32, 36);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// jersey front: team wordmark arched over a smaller number
function frontTexture(abbr, num, fg, bg) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 128, 128);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (abbr) { g.font = 'italic 900 30px system-ui, sans-serif'; g.save(); g.translate(64, 40); g.transform(1, 0, -0.15, 1, 0, 0); g.fillText(abbr, 0, 0); g.restore(); }
  g.font = 'bold 56px system-ui, sans-serif'; g.fillText(String(num), 64, abbr ? 90 : 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// a face of their own for every player, picked from their name (or set explicitly in look.face)
const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const IRIS = ['#3b2414', '#2a1a10', '#5a3a1c', '#2e5a8a', '#3d6b3a', '#6b5a2a'];
export function faceOf(p) {
  let h = hash(`${p.name || ''}#${p.number ?? ''}`);
  const r = () => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  const f = { shape: Math.floor(r() * 3), eye: 0.82 + r() * 0.4, gap: 0.035 + r() * 0.011, lid: 0.85 + r() * 0.3, brow: -0.3 + r() * 0.75, browY: (r() - 0.5) * 0.012, browW: 0.85 + r() * 0.35, browT: 0.8 + r() * 0.8, mouth: Math.floor(r() * 4), nose: 0.8 + r() * 0.6, ear: 0.8 + r() * 0.5, jaw: 0.85 + r() * 0.25, iris: IRIS[r() < 0.75 ? Math.floor(r() * 3) : 3 + Math.floor(r() * 3)] };
  return { ...f, ...(p.look?.face || {}) };
}

// how a player moves: stride bounce, arm swing, dribble, shot form, dunk package, defense,
// celebration. Picked from the name (stable for life) and shaped by ratings and position.
export function moveStyle(p) {
  let h = hash(`style:${p.name || ''}#${p.number ?? ''}`);
  const r = () => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  const a = p.a || {}, n = (v) => ((v ?? 60) - 25) / 74, big = p.pos === 'C' || p.pos === 'PF';
  const dunks = big ? ['twoHand', 'oneHand', 'tomahawk', 'twoHand'] : n(a.vertical) > 0.68 || p.style === 'athletic' ? ['windmill', 'tomahawk', 'reverse', 'oneHand'] : ['oneHand', 'twoHand', 'tomahawk'];
  return {
    bounce: big ? 0.025 + r() * 0.02 : 0.04 + r() * 0.035, arm: 0.55 + r() * 0.4, lean: (big ? 0.07 : 0.13) + r() * 0.1, swagger: r(),
    dribbleLow: n(a.ballHandle), combo: n(a.ballHandle) > 0.62 && r() < 0.85, dribbleRate: 8 + r() * 3,
    setHigh: r() < 0.45 + n(a.threePoint) * 0.35,
    fade: ['post', 'threeLevel', 'superstar'].includes(p.style) || p.pos === 'SG' || p.pos === 'SF' ? 0.35 + r() * 0.45 : r() * 0.25,
    kick: r() < 0.35, dunk: dunks[Math.floor(r() * dunks.length)],
    defWide: 0.25 + n(a.perimeterD) * 0.12 + r() * 0.1, defLow: 0.12 + n(a.perimeterD) * 0.1 + r() * 0.06,
    celebrate: ['fist', 'flex', 'point', 'chest', 'shimmy', 'sky'][Math.floor(r() * 6)],
    blinkEvery: 2.2 + r() * 2.5,
  };
}

// cel-shading ramp shared by every cartoon athlete (3 flat tones)
let RAMP = null;
function ramp() {
  if (RAMP) return RAMP;
  RAMP = new THREE.DataTexture(new Uint8Array([90, 175, 255]), 3, 1, THREE.RedFormat);
  RAMP.minFilter = RAMP.magFilter = THREE.NearestFilter; RAMP.needsUpdate = true;
  return RAMP;
}
// black ink outline: the same skinned mesh drawn inside-out, pushed out along its normals
function inkMaterial(width) {
  const m = new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <skinning_vertex>', `#include <skinning_vertex>\n\ttransformed += normalize(objectNormal) * ${width.toFixed(4)};`); };
  return m;
}

// kit: { jersey, trim, shorts, style: 'pro' | 'tee' | 'tank' | 'shirtless' | 'hoodie' }
export class Athlete {
  constructor(p, kit) {
    this.p = p;
    const toon = (this.toon = Athlete.style !== 'real'); // cartoon big-head look (default) or realistic
    const h = p.height || 1.98, S = h / 1.98, bmi = (p.weight || 100) / (h * h);
    const bw = Math.max(0.85, Math.min(1.35, 0.6 + bmi / 60)); // build from weight/height
    const L = p.look || {}, skin = C(L.skin || '#b07a4f'), hairC = C(L.hairColor || '#1a1412');
    const mus = 1 + 0.22 * Math.max(0, ((p.a?.strength ?? 60) - 40) / 59); // muscle definition from strength
    const det = hash(`kit:${p.name || ''}#${p.number ?? ''}`), wrist = det % 3 === 0, highSocks = det % 5 < 2;
    const jersey = C(kit.jersey), trim = C(kit.trim), shorts = C(kit.shorts || kit.jersey), shoe = C(L.shoes || '#ffffff'), sock = C('#f2f2f2');
    const style = kit.style || 'pro';
    this.root = new THREE.Group();
    this.body = new THREE.Group(); this.body.scale.setScalar(S); this.root.add(this.body);
    // skeleton (metres for a 1.98 m athlete)
    const J = (this.J = {});
    const bone = (parent, x, y, z) => { const b = new THREE.Bone(); b.position.set(x, y, z); parent.add(b); return b; };
    J.hips = bone(this.body, 0, 1.0, 0); J.spine = bone(J.hips, 0, 0.14, 0); J.chest = bone(J.spine, 0, 0.2, 0); J.neck = bone(J.chest, 0, 0.26, 0); J.head = bone(J.neck, 0, 0.1, 0.01);
    const shX = 0.21 * Math.sqrt(bw);
    for (const s of [1, -1]) {
      const k = s > 0 ? 'L' : 'R';
      J['up' + k] = bone(J.chest, s * shX, 0.17, 0); J['fore' + k] = bone(J['up' + k], 0, -0.32, 0); J['hand' + k] = bone(J['fore' + k], 0, -0.3, 0);
      J['thigh' + k] = bone(J.hips, s * 0.1 * bw, -0.02, 0); J['shin' + k] = bone(J['thigh' + k], 0, -0.48, 0); J['foot' + k] = bone(J['shin' + k], 0, -0.47, 0);
    }
    const bones = Object.values(J), BI = (n) => bones.indexOf(J[n]);
    this.root.updateMatrixWorld(true);
    const wp = (n) => { const v = new THREE.Vector3(); J[n].getWorldPosition(v); return v.divideScalar(S); };
    const B = new Builder();
    // torso: shorts below the waist, jersey above (tank top: open arms)
    const prof = [[0.86, 0.13, 0.095], [0.92, 0.165, 0.115], [1.0, 0.172, 0.118], [1.08, 0.158, 0.11], [1.16, 0.152, 0.105], [1.26, 0.168, 0.112], [1.36, 0.2, 0.125], [1.46, 0.205, 0.12], [1.53, 0.17, 0.1], [1.58, 0.075, 0.065], [1.63, 0.058, 0.058], [1.71, 0.055, 0.056]];
    const tJ = [{ t: 0, bone: BI('hips') }, { t: -1.16, bone: BI('spine') }, { t: -1.36, bone: BI('chest') }, { t: -1.6, bone: BI('neck') }, { t: -1.7, bone: BI('head') }];
    const topC = style === 'shirtless' ? skin : jersey;
    const side = (a) => Math.abs(Math.sin(a)) > 0.92; // side panels in the trim colour
    B.tube(prof.map(([y, rx, rz]) => { const col = y < 1.1 ? shorts : y > 1.57 ? skin : y > 1.52 && style !== 'hoodie' ? trim : topC; const striped = style !== 'shirtless' && style !== 'hoodie' && y < 1.52 && (y < 1.1 || style === 'pro' || style === 'tank'); return { c: [0, y, 0.0], rx: rx * bw * (y < 1.12 ? 1.08 : 1.04) * (y > 1.3 && y < 1.5 ? Math.sqrt(mus) : 1), rz: rz * bw, w: chain(-y, tJ, 0.06), col, colAt: striped ? (a) => (side(a) ? trim : col) : null }; }), 16);
    // arms
    const sleeve = { pro: 0.04, tank: 0.04, shirtless: 0.2, tee: -0.17, hoodie: -0.58 }[style] ?? 0.04;
    const armP = [[0.06, 0.035], [0.03, 0.068], [0, 0.074], [-0.08, 0.07], [-0.17, 0.062], [-0.26, 0.055], [-0.32, 0.05], [-0.38, 0.054], [-0.46, 0.05], [-0.56, 0.04], [-0.62, 0.034], [-0.65, 0.03]];
    const sleeves = L.accessory === 3; // arm sleeve
    for (const s of [1, -1]) {
      const k = s > 0 ? 'L' : 'R', sh = wp('up' + k);
      const aJ = [{ t: 0.2, bone: BI('chest') }, { t: 0.02, bone: BI('up' + k) }, { t: -0.32, bone: BI('fore' + k) }, { t: -0.62, bone: BI('hand' + k) }];
      const bulge = (t) => (t < 0.04 && t > -0.24 ? mus : t < -0.34 && t > -0.48 ? 1 + (mus - 1) * 0.6 : 1); // deltoid/biceps, forearm
      B.tube(armP.map(([t, r]) => ({ c: [sh.x + (t > 0 ? -s * 0.012 : 0), sh.y + t, sh.z], rx: r * Math.sqrt(bw) * 1.05 * bulge(t), rz: r * Math.sqrt(bw) * bulge(t), w: chain(t, aJ, 0.05), col: t > sleeve ? (style === 'shirtless' ? skin : jersey) : (sleeves && s > 0 && t < -0.05) ? C('#111111') : ((L.accessory === 2 || wrist) && t < -0.52 && t > -0.6) ? trim : skin })), 12);
      // hand
      const hd = wp('hand' + k);
      const hs = toon ? 1.45 : 1;
      B.rigid(new THREE.SphereGeometry(0.048 * hs, 10, 8), M4(hd.x, hd.y - 0.05 * hs, hd.z, 0, 0, 0, 1, 1.2, 0.7), BI('hand' + k), skin);
    }
    // legs: baggy shorts to the knee, socks, shoes
    const legP = [[0.08, 0.1], [0, 0.104], [-0.12, 0.098], [-0.26, 0.086], [-0.4, 0.07], [-0.48, 0.062], [-0.56, 0.066], [-0.66, 0.066], [-0.78, 0.052], [-0.88, 0.042], [-0.95, 0.04]];
    for (const s of [1, -1]) {
      const k = s > 0 ? 'L' : 'R', th = wp('thigh' + k);
      const lJ = [{ t: 0.3, bone: BI('hips') }, { t: 0.03, bone: BI('thigh' + k) }, { t: -0.48, bone: BI('shin' + k) }, { t: -0.95, bone: BI('foot' + k) }];
      const shortsEnd = (style === 'pro' || style === 'tank' ? -0.44 : -0.38) - (toon ? 0.06 : 0);
      const baggy = toon ? 1.6 : 1.35;
      const sockTop = highSocks ? -0.62 : -0.78, calf = (t) => (t < -0.54 && t > -0.72 ? 1 + (mus - 1) * 0.8 : 1);
      const legCol = (t) => t > shortsEnd ? shorts : t < sockTop ? (t > sockTop - 0.035 ? trim : sock) : (L.accessory === 4 && s < 0) ? C('#111111') : (L.accessory === 6 && t < -0.42 && t > -0.56) ? C('#222222') : skin;
      const rAt = (t) => { for (let i = 0; i < legP.length - 1; i++) { const [t0, r0] = legP[i], [t1, r1] = legP[i + 1]; if (t <= t0 && t >= t1) return r0 + (r1 - r0) * ((t - t0) / (t1 - t0)); } return legP.at(-1)[1]; };
      const legRings = [...legP, ...[sockTop + 0.002, sockTop - 0.002, sockTop - 0.033, sockTop - 0.037].map((t) => [t, rAt(t)])].sort((a, b) => b[0] - a[0]);
      B.tube(legRings.map(([t, r]) => ({ c: [th.x, th.y + t, 0], rx: r * bw * (t > shortsEnd ? baggy : 1) * calf(t), rz: r * bw * (t > shortsEnd ? baggy : 1) * 1.04 * calf(t), w: chain(t, lJ, 0.05), col: legCol(t), colAt: t > shortsEnd ? (a) => (side(a) ? trim : shorts) : null })), 12);
      const ft = wp('foot' + k);
      const fs = toon ? 1.3 : 1; // chunky sneakers in the cartoon look
      B.rigid(new THREE.SphereGeometry(0.06 * fs, 14, 8), M4(ft.x, ft.y - 0.035, ft.z + 0.06 * fs, 0, 0, 0, 1.0, 0.75, 2.2), BI('foot' + k), shoe);
      B.rigid(new THREE.BoxGeometry(0.115 * fs, 0.03 * fs, 0.3 * fs), M4(ft.x, ft.y - 0.075, ft.z + 0.05 * fs), BI('foot' + k), C('#f4f4f4'));
      B.rigid(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 10), M4(ft.x, ft.y + 0.02, ft.z), BI('foot' + k), shoe);
      B.rigid(new THREE.BoxGeometry(0.012, 0.035 * fs, 0.16 * fs), M4(ft.x + s * 0.062 * fs, ft.y - 0.03, ft.z + 0.05 * fs, 0, 0, s * 0.1), BI('foot' + k), trim); // side stripe
    }
    // head (stylized), eyes, ears, hair
    const hc = wp('head'), HB = BI('head');
    const hy = hc.y + 0.12;
    // face bones (children of the head): eyes blink, brows lift and knit, the mouth opens to yell
    const faceBone = (name, y, z) => { const b = new THREE.Bone(); b.position.set(0, y - hc.y, z - hc.z); J.head.add(b); J[name] = b; bones.push(b); return bones.length - 1; };
    const EB = faceBone('eyes', hy + 0.01, 0.1), BB = faceBone('brows', hy + 0.055, 0.105), MB = faceBone('mouth', hy - 0.048, 0.11);
    this.root.updateMatrixWorld(true);
    const F = (this.face = faceOf(p)), HS = [[0.88, 1.06, 0.98], [0.82, 1.14, 0.96], [0.95, 1.0, 1.0]][F.shape];
    B.rigid(new THREE.SphereGeometry(0.115, 20, 16), M4(0, hy, 0.01, 0, 0, 0, ...HS), HB, skin);
    B.rigid(new THREE.SphereGeometry(0.075, 14, 10), M4(0, hy - 0.06, 0.04, 0, 0, 0, F.jaw, 0.9, 1), HB, skin); // jaw
    const browC = hairC.clone().lerp(C('#000000'), 0.3), eyeC = C(F.iris);
    for (const s of [-1, 1]) {
      B.rigid(new THREE.SphereGeometry(0.03 * F.ear, 8, 6), M4(s * 0.1 * HS[0] / 0.88, hy, 0, 0, 0, 0, 0.5, 1, 0.8), HB, skin);
      const ex = s * F.gap, es = F.eye;
      if (toon) { // big cartoon eyes, bold brows; size, spacing, brow attitude and iris vary per player
        B.rigid(new THREE.SphereGeometry(0.033 * es, 14, 10), M4(ex, hy + 0.012, 0.1, 0, s * 0.25, 0, 0.85, 1.2 * F.lid, 0.55), EB, C('#ffffff'));
        B.rigid(new THREE.SphereGeometry(0.017 * es, 10, 8), M4(ex * 0.95, hy + 0.006, 0.116, 0, s * 0.25, 0, 1, 1.2, 0.45), EB, eyeC);
        B.rigid(new THREE.SphereGeometry(0.0075 * es, 8, 6), M4(ex * 0.93, hy + 0.006, 0.121, 0, s * 0.25, 0, 1, 1.2, 0.45), EB, C('#0b0706'));
        B.rigid(new THREE.SphereGeometry(0.0055, 6, 4), M4(ex * 0.86, hy + 0.017, 0.125), EB, C('#ffffff'));
        B.rigid(new THREE.BoxGeometry(0.05 * F.browW, 0.013 * F.browT, 0.02), M4(ex * 1.04, hy + 0.05 + 0.008 * es + F.browY, 0.108, 0.25, s * 0.25, s * F.brow), BB, browC);
      } else {
        B.rigid(new THREE.SphereGeometry(0.016, 8, 6), M4(ex, hy + 0.01, 0.1), EB, C('#f6f6f6'));
        B.rigid(new THREE.SphereGeometry(0.009, 6, 4), M4(ex, hy + 0.01, 0.112), EB, eyeC);
      }
    }
    const lip = C('#4a1d16');
    if (toon) switch (F.mouth) { // grin, smirk, flat, open "O"
      case 0: B.rigid(new THREE.TorusGeometry(0.026, 0.006, 5, 12, Math.PI * 0.8), M4(0.004, hy - 0.045, 0.112, 0.2, 0, Math.PI * 1.1), MB, lip); break;
      case 1: B.rigid(new THREE.TorusGeometry(0.022, 0.006, 5, 10, Math.PI * 0.55), M4(0.012, hy - 0.046, 0.112, 0.2, 0, Math.PI * 1.25), MB, lip); break;
      case 2: B.rigid(new THREE.CapsuleGeometry(0.005, 0.03, 2, 6), M4(0, hy - 0.05, 0.11, 0.2, 0, Math.PI / 2), MB, lip); break;
      default: B.rigid(new THREE.SphereGeometry(0.012, 10, 8), M4(0, hy - 0.052, 0.108, 0, 0, 0, 1, 1.25, 0.6), MB, C('#2a0c08'));
    }
    B.rigid(new THREE.ConeGeometry(0.018 * F.nose, 0.045 * F.nose, 8), M4(0, hy - 0.025, 0.115, Math.PI / 2 + 0.3, 0, 0), HB, skin.clone().multiplyScalar(0.92));
    this.hair(B, L.hair ?? 2, hairC, HB, hy);
    const fh = L.facial || 0;
    if (fh >= 2) B.rigid(new THREE.SphereGeometry(0.075, 14, 10, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45), M4(0, hy - 0.04, 0.035, 0, 0, 0, fh === 3 ? 1.02 : 0.6, 1, fh === 3 ? 1.05 : 0.9), HB, hairC);
    if (fh === 4 || fh === 3) B.rigid(new THREE.CapsuleGeometry(0.008, 0.05, 2, 6), M4(0, hy - 0.05, 0.105, 0, 0, Math.PI / 2), HB, hairC);
    if (L.accessory === 1) B.rigid(new THREE.TorusGeometry(0.106, 0.014, 6, 24), M4(0, hy + 0.05, 0.005, Math.PI / 2 + 0.12, 0, 0, 0.92, 1.02, 1), HB, trim);
    if (L.accessory === 5) B.rigid(new THREE.TorusGeometry(0.1, 0.012, 6, 20), M4(0, hy + 0.01, 0.02, 0.05, 0, 0, 0.95, 0.45, 1), HB, C('#222'));
    const geo = B.build();
    const mat = toon ? new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp() }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    const mesh = (this.mesh = new THREE.SkinnedMesh(geo, mat));
    mesh.castShadow = true; mesh.frustumCulled = false;
    this.body.add(mesh);
    this.root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    if (toon) {
      const ink = (this.ink = new THREE.SkinnedMesh(geo, inkMaterial(0.011)));
      ink.frustumCulled = false; this.body.add(ink); ink.bind(mesh.skeleton, mesh.bindMatrix);
      // after binding: grow the head (and everything on it) for the big-head look
      J.head.scale.setScalar(2.1);
    }
    // jersey numbers ride on the chest bone
    if (style !== 'shirtless') {
      const nm = new THREE.MeshBasicMaterial({ map: numberTexture(p.number ?? 0, '#' + trim.getHexString(), '#' + jersey.getHexString()) });
      const back = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), nm); back.position.set(0, 0.12, -0.13 * bw); back.rotation.y = Math.PI; J.chest.add(back);
      const fm = new THREE.MeshBasicMaterial({ map: frontTexture(kit.abbr || '', p.number ?? 0, '#' + trim.getHexString(), '#' + jersey.getHexString()) });
      const front = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), fm); front.position.set(0, 0.11, 0.128 * bw); J.chest.add(front);
      this.numMat = nm; this.frontMat = fm;
    }
    this.mat = mat; this.phase = Math.random() * 6; this.flash = 0;
    this.st = moveStyle(p); this.blinkT = Math.random() * 3; this.rx = null; this.restBrow = J.brows.position.y;
    this.rest = {}; for (const [k, j] of Object.entries(J)) this.rest[k] = j.rotation.clone();
  }

  hair(B, style, col, HB, hy) {
    const cap = (k = 1.04, cut = 0.5) => B.rigid(new THREE.SphereGeometry(0.118, 18, 12, 0, Math.PI * 2, 0, Math.PI * cut), M4(0, hy + 0.012, -0.004, -0.25, 0, 0, 0.9 * k, 1.06 * k, 1.0 * k), HB, col);
    switch (style) {
      case 0: break; // bald
      case 1: cap(1.0, 0.45); break; // buzz
      case 2: cap(1.04, 0.5); break; // short
      case 3: B.rigid(new THREE.IcosahedronGeometry(0.16, 3), M4(0, hy + 0.05, -0.02, 0, 0, 0, 1, 0.9, 1), HB, col); break; // afro
      case 4: cap(1.03, 0.52); for (let i = 0; i < 6; i++) B.rigid(new THREE.CapsuleGeometry(0.011, 0.2, 2, 6), M4(-0.06 + i * 0.024, hy - 0.06, -0.1, 0.2, 0, 0), HB, col); break; // braids
      case 5: cap(1.04, 0.55); for (let i = 0; i < 10; i++) { const a = -2.4 + i * 0.53; B.rigid(new THREE.CapsuleGeometry(0.014, 0.22, 2, 6), M4(Math.sin(a) * 0.1, hy - 0.06, Math.cos(a) * 0.1 - 0.02, Math.cos(a) * -0.2, 0, Math.sin(a) * 0.2), HB, col); } break; // locs
      case 6: cap(1.02, 0.45); B.rigid(new THREE.CylinderGeometry(0.1, 0.105, 0.1, 16), M4(0, hy + 0.12, -0.01), HB, col); break; // flat top
      case 7: for (let i = 0; i < 6; i++) B.rigid(new THREE.ConeGeometry(0.02, 0.07, 6), M4(0, hy + 0.1 + Math.sin(i * 0.5) * 0.02, -0.08 + i * 0.03, -0.5 + i * 0.2, 0, 0), HB, col); cap(0.99, 0.4); break; // mohawk
      case 8: cap(1.01, 0.48); break; // waves
      case 9: cap(1.03, 0.5); B.rigid(new THREE.SphereGeometry(0.045, 10, 8), M4(0, hy + 0.1, -0.08), HB, col); break; // bun
      default: cap(1.06, 0.52); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.28; B.rigid(new THREE.SphereGeometry(0.035, 8, 6), M4(Math.cos(a) * 0.07, hy + 0.09, Math.sin(a) * 0.07 - 0.01), HB, col); } // curly
    }
  }

  // a short reaction layered over the pose: celebrate, yell, swipe, stumble, reach, win, lose
  react(kind, secs) { this.rx = { kind, t: 0, dur: secs }; }

  // where the ball sits while this player holds it: it follows the dribbling hand to the
  // floor and back, or rests in the hands for a shot, pass or move. Writes into `out`.
  ballPos(out, g) {
    const act = this.actType, k = this.dribHand;
    this.root.updateMatrixWorld(true);
    if (act === 'jumper' || act === 'finish' || act === 'pass') { // in both hands, above the strong one
      this.J.handL.getWorldPosition(out); const r = this.J.handR.getWorldPosition(TMP); out.add(r).multiplyScalar(0.5); out.y += 0.08; return out;
    }
    this.J['hand' + k].getWorldPosition(out);
    const d = this.dribble; // 1 = just under the hand, 0 = on the floor
    out.y = 0.12 + Math.max(0, out.y - 0.26) * d;
    return out;
  }

  // pose from the engine player state, with this player's own style
  update(pl, g, dt) {
    const J = this.J, P = {}, st = this.st, hand = this.p.hand === 'L' ? 'L' : 'R', off = hand === 'L' ? 'R' : 'L', sgH = hand === 'L' ? 1 : -1;
    const sp = Math.hypot(pl.vx, pl.vz), act = pl.act?.type; this.actType = act;
    const hasBall = g.ball.state === 'held' && g.ball.owner === pl.id;
    const defending = g.poss != null && g.poss !== pl.side && !g.ffa;
    const S = this.body.scale.x;
    // footfalls match ground speed (no sliding feet): stride grows with speed and leg length
    const run = Math.min(1, sp / 6.5), sprint = Math.max(0, (sp - 5.5) / 2.5);
    const stride = (0.55 + 0.6 * run) * S;
    this.phase += (sp * Math.PI / stride) * dt;
    const ph = this.phase, sw = Math.sin(ph), cw = Math.cos(ph);
    const amp = 0.25 + 0.65 * run + 0.15 * sprint;
    P.thighL = [-sw * amp - 0.12, 0, 0.04]; P.shinL = [Math.max(0, cw) * (0.4 + 1.0 * run) + 0.18, 0, 0];
    P.thighR = [sw * amp - 0.12, 0, -0.04]; P.shinR = [Math.max(0, -cw) * (0.4 + 1.0 * run) + 0.18, 0, 0];
    const arm = st.arm * (0.3 + 0.7 * run);
    P.upL = [sw * arm, 0, 0.12]; P.foreL = [-0.45 - run * 0.75, 0, 0];
    P.upR = [-sw * arm, 0, -0.12]; P.foreR = [-0.45 - run * 0.75, 0, 0];
    P.spine = [0.05 + run * st.lean + sprint * 0.12, 0, 0]; P.chest = [0, -sw * 0.12 * run, 0]; // shoulders counter-rotate
    P.drop = -0.02 - Math.abs(cw) * st.bounce * (0.3 + run);
    if (sp < 1.2 && !act) { // walking or standing: breathing, a little swagger
      const t = g.time;
      P.chest = [Math.sin(t * 2.2) * 0.02, Math.sin(t * 0.9) * 0.06 * st.swagger, 0]; P.neck = [0, Math.sin(t * 0.7 + st.swagger * 6) * 0.15, 0];
    }
    // defense: low, wide stance; sideways movement becomes a slide (feet never cross)
    if (defending && !act && !hasBall) {
      const f = pl.face, lat = pl.vx * Math.cos(f) - pl.vz * Math.sin(f), fwd = pl.vx * Math.sin(f) + pl.vz * Math.cos(f);
      const slide = Math.abs(lat) > 1.2 && Math.abs(lat) > Math.abs(fwd);
      const w = st.defWide, lo = st.defLow, stp = slide ? Math.abs(Math.sin(ph * 0.5)) * 0.22 : 0;
      P.thighL = [-0.75 - (slide ? 0 : sw * 0.25 * run), 0, w + stp]; P.shinL = [1.05, 0, 0];
      P.thighR = [-0.75 + (slide ? 0 : sw * 0.25 * run), 0, -w - stp]; P.shinR = [1.05, 0, 0];
      P.upL = [-0.75, 0, 0.95]; P.foreL = [-0.55, 0, 0]; P.upR = [-0.75, 0, -0.95]; P.foreR = [-0.55, 0, 0];
      P.spine = [0.38, 0, 0]; P.chest = [0, 0, 0]; P.drop = -0.16 - lo + (slide ? Math.abs(Math.sin(ph)) * 0.03 : 0);
    }
    // dribbling: the ball goes floor-to-hand; idle combos (crossovers, between the legs) for good handlers
    this.dribHand = hand; this.dribble = 1;
    if (hasBall && !act) {
      const rate = st.dribbleRate * (1 + run * 0.3);
      let k = hand;
      if (st.combo && sp < 1.5) { // standing: play with it
        const beat = Math.floor(g.time * 0.9 + st.swagger * 5) % 4;
        if (beat === 1 || beat === 3) k = off; // crossed to the other hand
        if (beat === 2) { P.thighL = [-0.5, 0, 0.42]; P.thighR = [-0.2, 0, -0.42]; P.shinL = [0.7, 0, 0]; P.drop = -0.14; } // between-the-legs set
      }
      const bounce = Math.abs(Math.sin(g.time * rate));
      this.dribHand = k; this.dribble = bounce;
      const sk = k === 'L' ? 1 : -1, low = 0.2 + st.dribbleLow * 0.35;
      P['up' + k] = [-0.45 + bounce * 0.3, 0, sk * 0.28]; P['fore' + k] = [-0.85 + bounce * 0.55 + low * 0.4, 0, 0];
      P['up' + (k === 'L' ? 'R' : 'L')] = [-0.5, 0, -sk * 0.55]; // guard arm out
      P.spine = [0.22 + low * 0.35 + run * 0.1, 0, 0]; P.drop = Math.min(P.drop, -0.05 - low * 0.12);
    }
    let spin = 0, lean = 0, twist = 0;
    if (act === 'jumper') { // gather, rise to the set point, release with a wrist snap; fadeaway or leg kick by style
      const a = pl.act, f = Math.min(1, a.t / Math.max(0.2, a.rel)), rel = a.t >= a.rel, high = st.setHigh;
      const fade = a.kind === 'midRange' || a.kind === 'threePoint' ? st.fade : 0;
      P['up' + hand] = [f < 0.35 ? -1.2 : high ? -2.85 : -2.4, 0, sgH * -0.15]; P['fore' + hand] = [rel ? -0.05 : f < 0.35 ? -1.8 : -1.5, 0, 0];
      P['up' + off] = [f < 0.35 ? -1.1 : -2.55, 0, -sgH * 0.35]; P['fore' + off] = [rel ? -0.6 : -1.2, 0, 0];
      P.thighL = P.thighR = [f < 0.25 ? -0.6 : -0.15, 0, 0]; P.shinL = P.shinR = [f < 0.25 ? 1.0 : 0.3, 0, 0];
      if (st.kick && f > 0.4) P.thighR = [-0.65, 0, -0.1];
      P.spine = [f < 0.25 ? 0.25 : -0.05 - fade * 0.35 * f, 0, 0]; lean = -fade * 0.25 * f;
      P.drop = f < 0.25 ? -0.12 : 0;
    }
    if (act === 'finish') {
      const a = pl.act, f = Math.min(1, a.t / (a.dur || 0.4)), dunk = (a.kind || '').includes('Dunk');
      P.thighL = [-1.3, 0, 0.05]; P.shinL = [1.5, 0, 0]; P.thighR = [0.25, 0, -0.05]; P.shinR = [0.4, 0, 0]; // knee drive
      if (!dunk) {
        const reverse = Math.abs(pl.x) > Math.abs(g.hoopX(pl.side)) - 0.2; // under/behind the rim: reverse layup
        P['up' + hand] = [-2.9, 0, sgH * -0.1]; P['fore' + hand] = [-0.25, 0, 0]; P['up' + off] = [-1.0, 0, -sgH * 0.6];
        if (reverse) { spin = Math.PI * Math.min(1, f * 1.4); P['up' + hand] = [-2.6, 0, sgH * 0.5]; }
        P.spine = [-0.05, 0, 0];
      } else {
        const pk = st.dunk; P.thighL = [-0.9, 0, 0.12]; P.thighR = [-0.6, 0, -0.12]; P.shinL = P.shinR = [1.3, 0, 0]; // legs tuck at the peak
        if (pk === 'twoHand') { const up = f < 0.65; P.upL = P.upR = [up ? -3.0 : -2.2, 0, 0]; P.foreL = P.foreR = [up ? -0.4 : 0, 0, 0]; }
        else if (pk === 'tomahawk') { const cock = f < 0.6; P['up' + hand] = [cock ? -3.3 : -2.1, 0, sgH * -0.1]; P['fore' + hand] = [cock ? -1.7 : -0.1, 0, 0]; P['up' + off] = [-0.9, 0, -sgH * 0.8]; P.spine = [cock ? -0.25 : 0.2, 0, 0]; }
        else if (pk === 'windmill') { P['up' + hand] = [-0.4 - f * Math.PI * 2 * 0.95, 0, sgH * -0.25]; P['fore' + hand] = [-0.1, 0, 0]; P['up' + off] = [-0.8, 0, -sgH * 0.9]; }
        else if (pk === 'reverse') { spin = Math.PI * Math.min(1, f * 1.3); P.upL = P.upR = [-3.1, 0, 0]; P.foreL = P.foreR = [-0.3, 0, 0]; P.spine = [-0.2, 0, 0]; }
        else { P['up' + hand] = [f < 0.6 ? -3.0 : -2.3, 0, sgH * -0.1]; P['fore' + hand] = [-0.2, 0, 0]; P['up' + off] = [-1.1, 0, -sgH * 0.7]; } // one hand
      }
    }
    if (act === 'jump' || (pl.y > 0.1 && !act)) { // blocks and rebounds: both hands high
      P.upL = [-3.0, 0, 0.18]; P.upR = [-3.0, 0, -0.18]; P.foreL = P.foreR = [-0.1, 0, 0];
      P.thighL = P.thighR = [-0.35, 0, 0]; P.shinL = P.shinR = [0.6, 0, 0];
    }
    if (act === 'move') { // signature dribble moves
      const f = Math.min(1, pl.act.t / 0.32), kd = pl.act.kind, k = hand, o = off, s2 = Math.sin(f * Math.PI);
      P.spine = [0.42, 0, 0]; P.drop = -0.16;
      P.thighL = [-0.95, 0, 0.38]; P.shinL = [1.15, 0, 0]; P.thighR = [-0.5, 0, -0.38]; P.shinR = [0.95, 0, 0];
      this.dribble = 0.35 + 0.65 * Math.abs(Math.cos(f * Math.PI));
      if (kd === 'crossover' && st.combo && this.p.number % 2) { // between the legs instead of across the front
        P.thighL = [-1.1, 0, 0.5]; P.thighR = [0.3, 0, -0.45]; P['up' + k] = [-0.2, 0, sgH * -0.2 * s2]; P['fore' + k] = [-0.6, 0, 0]; this.dribHand = f > 0.5 ? o : k; this.dribble = 0.3 + 0.7 * Math.abs(Math.cos(f * Math.PI));
      } else if (kd === 'crossover' || kd === 'hesitation') {
        P['up' + k] = [-0.6, 0, sgH * (0.3 - s2 * 0.9)]; P['fore' + k] = [-1.0, 0, 0]; P['up' + o] = [-0.8, 0, -sgH * 0.6]; this.dribHand = f > 0.5 ? o : k;
        if (kd === 'hesitation') { P.spine = [0.1 + s2 * 0.3, 0, 0]; P.drop = -0.05; }
      } else if (kd === 'behindBack') { P['up' + k] = [0.6 * s2, 0, sgH * 0.3]; P['fore' + k] = [-1.3 * s2, 0, 0]; P.spine = [0.3, 0.3 * s2, 0]; this.dribHand = f > 0.55 ? o : k; }
      else if (kd === 'spin') { spin = f * Math.PI * 2; P['up' + k] = [-0.4, 0, sgH * 0.8]; P['up' + o] = [-0.6, 0, -sgH * 0.9]; }
      else if (kd === 'stepBack') { P.spine = [-0.15 * s2, 0, 0]; P.drop = -0.05; P.thighL = [0.3 * s2, 0, 0]; P.thighR = [-0.6, 0, 0]; P['up' + k] = [-0.9, 0, 0]; P['fore' + k] = [-1.2, 0, 0]; }
      else if (kd === 'euro') { P.thighL = [-1.0 * s2, 0, 0.5]; P.thighR = [-1.0 * (1 - s2), 0, -0.5]; P.upL = P.upR = [-1.2, 0, 0]; P.foreL = P.foreR = [-0.8, 0, 0]; P.spine = [0.25, 0, (s2 - 0.5) * 0.5]; this.dribble = 1; }
    }
    if (act === 'pass') { const f = Math.min(1, pl.act.t / 0.2); P.upL = [-1.3 - f * 0.2, 0, 0.1]; P.upR = [-1.3 - f * 0.2, 0, -0.1]; P.foreL = P.foreR = [-0.9 + f * 0.8, 0, 0]; P.spine = [0.15, 0, 0]; }
    // reactions over the top
    let mouth = 1, brow = 0, eyes = 1, hop = 0;
    const rx = this.rx;
    if (rx) {
      rx.t += dt; const f = rx.t / rx.dur, onGround = !act && pl.y < 0.05;
      if (f >= 1) this.rx = null;
      else switch (rx.kind) {
        case 'yell': mouth = 2.4; brow = 0.012; eyes = 1.15; break;
        case 'swipe': { const s2 = Math.sin(Math.min(1, f) * Math.PI); P['up' + hand] = [-1.2 - s2 * 0.4, 0, sgH * (0.2 - s2 * 0.9)]; P['fore' + hand] = [-0.1, 0, 0]; P.spine = [0.45, 0, 0]; break; }
        case 'reach': P.upL = [-3.0, 0, 0.12]; P.upR = [-3.0, 0, -0.12]; P.foreL = P.foreR = [-0.1, 0, 0]; break;
        case 'stumble': P.spine = [-0.35, 0, Math.sin(rx.t * 18) * 0.15]; P.upL = [-1.6, 0, 1.2]; P.upR = [-1.4, 0, -1.3]; mouth = 1.8; eyes = 1.3; brow = 0.01; break;
        case 'celebrate': if (onGround || pl.y < 0.3) {
          mouth = 2; brow = 0.01; const c = st.celebrate, b2 = Math.sin(rx.t * 10);
          if (c === 'fist') { P['up' + hand] = [-2.4 + b2 * 0.3, 0, sgH * -0.2]; P['fore' + hand] = [-1.6, 0, 0]; }
          else if (c === 'flex') { P.upL = [-0.2, 0, 1.5]; P.upR = [-0.2, 0, -1.5]; P.foreL = P.foreR = [-2.0, 0, 0]; P.spine = [0.1, 0, 0]; }
          else if (c === 'point') { P['up' + hand] = [-1.6, 0, sgH * 0.4]; P['fore' + hand] = [-0.05, 0, 0]; }
          else if (c === 'chest') { P.upL = P.upR = [-1.0, 0, 0]; P.foreL = P.foreR = [-2.2, 0, 0]; P.spine = [-0.15 + b2 * 0.05, 0, 0]; }
          else if (c === 'shimmy') { P.chest = [0, b2 * 0.35, 0]; P.upL = [-0.5, 0, 0.8]; P.upR = [-0.5, 0, -0.8]; P.foreL = P.foreR = [-1.4, 0, 0]; }
          else { P.upL = [-3.0, 0, 0.3]; P.upR = [-3.0, 0, -0.3]; P.neck = [-0.4, 0, 0]; } // to the sky
        } break;
        case 'win': if (onGround) { hop = Math.abs(Math.sin(rx.t * 7)) * 0.18; P.upL = [-3.0, 0, 0.45]; P.upR = [-3.0, 0, -0.45]; P.foreL = P.foreR = [-0.3, 0, 0]; mouth = 2.2; brow = 0.012; } break;
        case 'lose': if (onGround) { P.spine = [0.75, 0, 0]; P.neck = [0.5, 0, 0]; P.upL = [-0.55, 0, 0.15]; P.upR = [-0.55, 0, -0.15]; P.foreL = P.foreR = [-0.4, 0, 0]; P.thighL = P.thighR = [-0.35, 0, 0]; P.shinL = P.shinR = [0.6, 0, 0]; P.drop = -0.12; mouth = 0.6; brow = -0.008; eyes = 0.7; } break;
      }
    }
    // effort face when defending or driving hard; blinking
    if (!rx && (defending || sprint > 0.3)) { brow = -0.006; eyes = 0.85; }
    this.blinkT -= dt; if (this.blinkT < -0.12) this.blinkT = st.blinkEvery * (0.6 + Math.random() * 0.8);
    const blink = this.blinkT < 0 ? 0.12 : 1;
    // blend toward the target pose (faster for quick actions)
    const k = Math.min(1, dt * (act === 'move' || act === 'finish' || rx?.kind === 'swipe' ? 20 : 13));
    for (const [n, j] of Object.entries(J)) {
      const t = P[n] || ZERO, r = this.rest[n];
      j.rotation.x += (r.x + t[0] - j.rotation.x) * k; j.rotation.y += (r.y + t[1] - j.rotation.y) * k; j.rotation.z += (r.z + t[2] - j.rotation.z) * k;
    }
    J.eyes.scale.y += (eyes * blink - J.eyes.scale.y) * Math.min(1, dt * 30);
    J.mouth.scale.y += (mouth - J.mouth.scale.y) * k; J.mouth.scale.x += ((mouth > 1.5 ? 1.25 : 1) - J.mouth.scale.x) * k;
    J.brows.position.y += (this.restBrow + brow - J.brows.position.y) * k;
    this.body.position.y += ((P.drop || 0) + hop - this.body.position.y) * k;
    this.body.rotation.z = pl.shook > 0 ? Math.sin(g.time * 30) * 0.12 : lean;
    this.body.rotation.y = spin + twist;
  }

  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.ink?.material.dispose(); this.numMat?.map.dispose(); this.numMat?.dispose(); this.frontMat?.map.dispose(); this.frontMat?.dispose(); this.root.removeFromParent(); }
}
const ZERO = [0, 0, 0];
const TMP = new THREE.Vector3();
Athlete.style = 'cartoon';
