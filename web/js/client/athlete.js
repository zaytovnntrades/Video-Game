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
    const ids = rings.map((r) => Array.from({ length: seg }, (_, j) => { const a = (j / seg) * Math.PI * 2; return this.v(r.c[0] + Math.sin(a) * r.rx, r.c[1], r.c[2] + Math.cos(a) * r.rz, r.col, r.w); }));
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

// a face of their own for every player, picked from their name (or set explicitly in look.face)
const hash = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const IRIS = ['#3b2414', '#2a1a10', '#5a3a1c', '#2e5a8a', '#3d6b3a', '#6b5a2a'];
export function faceOf(p) {
  let h = hash(`${p.name || ''}#${p.number ?? ''}`);
  const r = () => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
  const f = { shape: Math.floor(r() * 3), eye: 0.82 + r() * 0.4, gap: 0.035 + r() * 0.011, lid: 0.85 + r() * 0.3, brow: -0.3 + r() * 0.75, browY: (r() - 0.5) * 0.012, browW: 0.85 + r() * 0.35, browT: 0.8 + r() * 0.8, mouth: Math.floor(r() * 4), nose: 0.8 + r() * 0.6, ear: 0.8 + r() * 0.5, jaw: 0.85 + r() * 0.25, iris: IRIS[r() < 0.75 ? Math.floor(r() * 3) : 3 + Math.floor(r() * 3)] };
  return { ...f, ...(p.look?.face || {}) };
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
    B.tube(prof.map(([y, rx, rz]) => ({ c: [0, y, 0.0], rx: rx * bw * (y < 1.12 ? 1.08 : 1.04), rz: rz * bw, w: chain(-y, tJ, 0.06), col: y < 1.1 ? shorts : y > 1.57 ? skin : y > 1.52 && style !== 'hoodie' ? trim : topC })), 16);
    // arms
    const sleeve = { pro: 0.04, tank: 0.04, shirtless: 0.2, tee: -0.17, hoodie: -0.58 }[style] ?? 0.04;
    const armP = [[0.06, 0.035], [0.03, 0.068], [0, 0.074], [-0.08, 0.07], [-0.17, 0.062], [-0.26, 0.055], [-0.32, 0.05], [-0.38, 0.054], [-0.46, 0.05], [-0.56, 0.04], [-0.62, 0.034], [-0.65, 0.03]];
    const sleeves = L.accessory === 3; // arm sleeve
    for (const s of [1, -1]) {
      const k = s > 0 ? 'L' : 'R', sh = wp('up' + k);
      const aJ = [{ t: 0.2, bone: BI('chest') }, { t: 0.02, bone: BI('up' + k) }, { t: -0.32, bone: BI('fore' + k) }, { t: -0.62, bone: BI('hand' + k) }];
      B.tube(armP.map(([t, r]) => ({ c: [sh.x + (t > 0 ? -s * 0.012 : 0), sh.y + t, sh.z], rx: r * Math.sqrt(bw) * 1.05, rz: r * Math.sqrt(bw), w: chain(t, aJ, 0.05), col: t > sleeve ? (style === 'shirtless' ? skin : jersey) : (sleeves && s > 0 && t < -0.05) ? C('#111111') : (L.accessory === 2 && t < -0.52 && t > -0.6) ? trim : skin })), 12);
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
      B.tube(legP.map(([t, r]) => ({ c: [th.x, th.y + t, 0], rx: r * bw * (t > shortsEnd ? baggy : 1), rz: r * bw * (t > shortsEnd ? baggy : 1) * 1.04, w: chain(t, lJ, 0.05), col: t > shortsEnd ? shorts : t < -0.78 ? sock : (L.accessory === 4 && s < 0) ? C('#111111') : (L.accessory === 6 && t < -0.42 && t > -0.56) ? C('#222222') : skin })), 12);
      const ft = wp('foot' + k);
      const fs = toon ? 1.3 : 1; // chunky sneakers in the cartoon look
      B.rigid(new THREE.SphereGeometry(0.06 * fs, 14, 8), M4(ft.x, ft.y - 0.035, ft.z + 0.06 * fs, 0, 0, 0, 1.0, 0.75, 2.2), BI('foot' + k), shoe);
      B.rigid(new THREE.BoxGeometry(0.115 * fs, 0.03 * fs, 0.3 * fs), M4(ft.x, ft.y - 0.075, ft.z + 0.05 * fs), BI('foot' + k), C('#f4f4f4'));
      B.rigid(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 10), M4(ft.x, ft.y + 0.02, ft.z), BI('foot' + k), shoe);
    }
    // head (stylized), eyes, ears, hair
    const hc = wp('head'), HB = BI('head');
    const hy = hc.y + 0.12;
    const F = (this.face = faceOf(p)), HS = [[0.88, 1.06, 0.98], [0.82, 1.14, 0.96], [0.95, 1.0, 1.0]][F.shape];
    B.rigid(new THREE.SphereGeometry(0.115, 20, 16), M4(0, hy, 0.01, 0, 0, 0, ...HS), HB, skin);
    B.rigid(new THREE.SphereGeometry(0.075, 14, 10), M4(0, hy - 0.06, 0.04, 0, 0, 0, F.jaw, 0.9, 1), HB, skin); // jaw
    const browC = hairC.clone().lerp(C('#000000'), 0.3), eyeC = C(F.iris);
    for (const s of [-1, 1]) {
      B.rigid(new THREE.SphereGeometry(0.03 * F.ear, 8, 6), M4(s * 0.1 * HS[0] / 0.88, hy, 0, 0, 0, 0, 0.5, 1, 0.8), HB, skin);
      const ex = s * F.gap, es = F.eye;
      if (toon) { // big cartoon eyes, bold brows; size, spacing, brow attitude and iris vary per player
        B.rigid(new THREE.SphereGeometry(0.033 * es, 14, 10), M4(ex, hy + 0.012, 0.1, 0, s * 0.25, 0, 0.85, 1.2 * F.lid, 0.55), HB, C('#ffffff'));
        B.rigid(new THREE.SphereGeometry(0.017 * es, 10, 8), M4(ex * 0.95, hy + 0.006, 0.116, 0, s * 0.25, 0, 1, 1.2, 0.45), HB, eyeC);
        B.rigid(new THREE.SphereGeometry(0.0075 * es, 8, 6), M4(ex * 0.93, hy + 0.006, 0.121, 0, s * 0.25, 0, 1, 1.2, 0.45), HB, C('#0b0706'));
        B.rigid(new THREE.SphereGeometry(0.0055, 6, 4), M4(ex * 0.86, hy + 0.017, 0.125), HB, C('#ffffff'));
        B.rigid(new THREE.BoxGeometry(0.05 * F.browW, 0.013 * F.browT, 0.02), M4(ex * 1.04, hy + 0.05 + 0.008 * es + F.browY, 0.108, 0.25, s * 0.25, s * F.brow), HB, browC);
      } else {
        B.rigid(new THREE.SphereGeometry(0.016, 8, 6), M4(ex, hy + 0.01, 0.1), HB, C('#f6f6f6'));
        B.rigid(new THREE.SphereGeometry(0.009, 6, 4), M4(ex, hy + 0.01, 0.112), HB, eyeC);
      }
    }
    const lip = C('#4a1d16');
    if (toon) switch (F.mouth) { // grin, smirk, flat, open "O"
      case 0: B.rigid(new THREE.TorusGeometry(0.026, 0.006, 5, 12, Math.PI * 0.8), M4(0.004, hy - 0.045, 0.112, 0.2, 0, Math.PI * 1.1), HB, lip); break;
      case 1: B.rigid(new THREE.TorusGeometry(0.022, 0.006, 5, 10, Math.PI * 0.55), M4(0.012, hy - 0.046, 0.112, 0.2, 0, Math.PI * 1.25), HB, lip); break;
      case 2: B.rigid(new THREE.CapsuleGeometry(0.005, 0.03, 2, 6), M4(0, hy - 0.05, 0.11, 0.2, 0, Math.PI / 2), HB, lip); break;
      default: B.rigid(new THREE.SphereGeometry(0.012, 10, 8), M4(0, hy - 0.052, 0.108, 0, 0, 0, 1, 1.25, 0.6), HB, C('#2a0c08'));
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
      const front = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), nm); front.position.set(0, 0.12, 0.128 * bw); J.chest.add(front);
      this.numMat = nm;
    }
    this.mat = mat; this.phase = Math.random() * 6; this.flash = 0;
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

  // pose from the engine player state
  update(pl, g, dt) {
    const J = this.J, P = {};
    const sp = Math.hypot(pl.vx, pl.vz), act = pl.act?.type;
    const hasBall = g.ball.state === 'held' && g.ball.owner === pl.id;
    const defending = g.poss != null && g.poss !== pl.side && !g.ffa;
    this.phase += sp * dt * 1.35;
    const ph = this.phase, run = Math.min(1, sp / 6);
    // legs: stride
    P.thighL = [-Math.sin(ph) * 0.8 * run - 0.15, 0, 0.04]; P.shinL = [Math.max(0, Math.cos(ph)) * 1.1 * run + 0.2, 0, 0];
    P.thighR = [Math.sin(ph) * 0.8 * run - 0.15, 0, -0.04]; P.shinR = [Math.max(0, -Math.cos(ph)) * 1.1 * run + 0.2, 0, 0];
    P.upL = [Math.sin(ph) * 0.6 * run, 0, 0.12]; P.foreL = [-0.5 - run * 0.6, 0, 0];
    P.upR = [-Math.sin(ph) * 0.6 * run, 0, -0.12]; P.foreR = [-0.5 - run * 0.6, 0, 0];
    P.spine = [0.08 + run * 0.15, 0, 0]; P.drop = -0.03 - Math.abs(Math.sin(ph)) * 0.04 * run;
    if (defending && !act) { // defensive stance: low, arms out
      P.thighL = [-0.7 - Math.sin(ph) * 0.3 * run, 0, 0.3]; P.shinL = [1.0, 0, 0]; P.thighR = [-0.7 + Math.sin(ph) * 0.3 * run, 0, -0.3]; P.shinR = [1.0, 0, 0];
      P.upL = [-0.7, 0, 0.9]; P.foreL = [-0.6, 0, 0]; P.upR = [-0.7, 0, -0.9]; P.foreR = [-0.6, 0, 0]; P.spine = [0.35, 0, 0]; P.drop = -0.2;
    }
    if (hasBall && !act) { // dribble with the strong hand
      const k = this.p.hand === 'L' ? 'L' : 'R', b = Math.abs(Math.sin(g.time * 9));
      P['up' + k] = [-0.55 + b * 0.25, 0, k === 'L' ? 0.25 : -0.25]; P['fore' + k] = [-0.9 + b * 0.6, 0, 0];
      P.spine = [0.25 + run * 0.1, 0, 0];
    }
    if (act === 'jumper') { // set and rise, release at the top
      const rel = pl.act.t >= pl.act.rel;
      P.upL = [-2.7, 0, 0.15]; P.foreL = [rel ? -0.1 : -1.6, 0, 0]; P.upR = [-2.5, 0, -0.25]; P.foreR = [-1.2, 0, 0];
      P.thighL = P.thighR = [-0.2, 0, 0]; P.shinL = P.shinR = [0.35, 0, 0]; P.spine = [-0.05, 0, 0];
    }
    if (act === 'finish') { const k = this.p.hand === 'L' ? 'L' : 'R'; P['up' + k] = [-2.9, 0, 0]; P['fore' + k] = [-0.2, 0, 0]; P.thighL = [-1.2, 0, 0]; P.shinL = [1.4, 0, 0]; P.thighR = [0.2, 0, 0]; }
    if (act === 'jump' || (pl.y > 0.1 && !act)) { P.upL = [-2.9, 0, 0.1]; P.upR = [-2.9, 0, -0.1]; P.foreL = P.foreR = [-0.1, 0, 0]; }
    let spin = 0;
    if (act === 'move') { // signature dribble moves
      const f = Math.min(1, pl.act.t / 0.32), kd = pl.act.kind, k = this.p.hand === 'L' ? 'L' : 'R', o = k === 'L' ? 'R' : 'L', sw = Math.sin(f * Math.PI);
      P.spine = [0.4, 0, 0]; P.drop = -0.14;
      P.thighL = [-0.9, 0, 0.35]; P.shinL = [1.1, 0, 0]; P.thighR = [-0.5, 0, -0.35]; P.shinR = [0.9, 0, 0];
      if (kd === 'crossover' || kd === 'hesitation') { P['up' + k] = [-0.6, 0, (k === 'L' ? 1 : -1) * (0.3 - sw * 0.9)]; P['fore' + k] = [-1.0, 0, 0]; P['up' + o] = [-0.8, 0, k === 'L' ? -0.6 : 0.6]; }
      else if (kd === 'behindBack') { P['up' + k] = [0.6 * sw, 0, (k === 'L' ? 1 : -1) * 0.3]; P['fore' + k] = [-1.3 * sw, 0, 0]; P.spine = [0.3, 0.3 * sw, 0]; }
      else if (kd === 'spin') { spin = f * Math.PI * 2; P['up' + k] = [-0.4, 0, (k === 'L' ? 1 : -1) * 0.8]; P['up' + o] = [-0.6, 0, k === 'L' ? -0.9 : 0.9]; }
      else if (kd === 'stepBack') { P.spine = [-0.15 * sw, 0, 0]; P.drop = -0.05; P.thighL = [0.3 * sw, 0, 0]; P.thighR = [-0.6, 0, 0]; P['up' + k] = [-0.9, 0, 0]; P['fore' + k] = [-1.2, 0, 0]; }
      else if (kd === 'euro') { P.thighL = [-1.0 * sw, 0, 0.5]; P.thighR = [-1.0 * (1 - sw), 0, -0.5]; P.upL = P.upR = [-1.2, 0, 0]; P.foreL = P.foreR = [-0.8, 0, 0]; P.spine = [0.25, 0, (sw - 0.5) * 0.5]; }
    }
    if (act === 'pass') { P.upL = [-1.4, 0, 0.1]; P.upR = [-1.4, 0, -0.1]; P.foreL = P.foreR = [-0.2, 0, 0]; }
    const k = Math.min(1, dt * 14);
    for (const [n, j] of Object.entries(J)) {
      const t = P[n] || ZERO, r = this.rest[n];
      j.rotation.x += (r.x + t[0] - j.rotation.x) * k; j.rotation.y += (r.y + t[1] - j.rotation.y) * k; j.rotation.z += (r.z + t[2] - j.rotation.z) * k;
    }
    this.body.position.y += ((P.drop || 0) - this.body.position.y) * k;
    this.body.rotation.z = pl.shook > 0 ? Math.sin(g.time * 30) * 0.12 : 0;
    this.body.rotation.y = spin;
  }

  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.ink?.material.dispose(); this.numMat?.map.dispose(); this.numMat?.dispose(); this.root.removeFromParent(); }
}
const ZERO = [0, 0, 0];
Athlete.style = 'cartoon';
