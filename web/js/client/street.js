// Streetball venues, all procedural: neighbourhood park, schoolyard, rec center,
// beach, rooftop, midnight cage and the championship pit. Each returns the same
// shape as the arena ({ update, envIntensity, padColor, poleColor, netColor }).
// The broadcast camera sits at +z, so scenery goes behind (-z) and at the ends.
import * as THREE from '../../vendor/three/three.module.js';
import { mergeGeometries } from '../../vendor/three/utils/BufferGeometryUtils.js';
import { COURT } from '../sim/rules.js';
import { mulberry32 } from '../sim/rng.js';
import { crowd, registerStreet, buildArena } from './venues.js';

const L2 = COURT.length / 2, W2 = COURT.width / 2;

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, repeat = null) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
const gradient = (stops) => canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); stops.forEach(([o, c]) => gr.addColorStop(o, c)); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
function windows(lit, wall, R) {
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = wall; g.fillRect(0, 0, w, h);
    for (let y = 8; y < h - 8; y += 22) for (let x = 8; x < w - 8; x += 24) {
      const on = R() < lit; g.fillStyle = on ? (R() < 0.5 ? '#ffd98a' : '#fff2c8') : 'rgba(20,28,40,0.85)'; g.fillRect(x, y, 14, 14);
    }
  });
}
const brick = (base) => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 16) for (let x = (y / 16) % 2 ? -16 : 0; x < w; x += 32) { g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.12})`; g.fillRect(x + 1, y + 1, 30, 14); }
  g.fillStyle = 'rgba(255,255,255,0.08)'; for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 1);
}, [6, 2]);
const chain = () => canvasTex(64, 64, (g) => {
  g.strokeStyle = '#c8ccd2'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.moveTo(32, 0); g.lineTo(64, 32); g.lineTo(32, 64); g.lineTo(0, 32); g.closePath(); g.stroke();
}, [1, 1]);
// spray-paint tags on walls (original shapes and words, no real crews or brands)
const graffiti = (R) => canvasTex(512, 128, (g, w, h) => {
  g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, w, h);
  const words = ['HOOPS', 'NEXT UP', 'BLOCK', 'GAME TIME', 'RUN IT', 'ALL DAY', 'COURT 7'];
  let x = 16;
  for (let i = 0; i < 4; i++) {
    const col = ['#ff3d7f', '#00d1b2', '#ffd400', '#7b2ff7', '#ff6b1a'][Math.floor(R() * 5)];
    const wd = words[Math.floor(R() * words.length)], size = 34 + R() * 12;
    g.font = `italic 900 ${size}px Impact, "Arial Black", sans-serif`;
    const tw = g.measureText(wd).width; if (x + tw > w - 10) break;
    g.save(); g.translate(x, 72 + (R() - 0.5) * 30); g.rotate((R() - 0.5) * 0.2);
    g.lineWidth = 8; g.strokeStyle = '#111'; g.fillStyle = col; g.strokeText(wd, 0, 0); g.fillText(wd, 0, 0); g.restore();
    x += tw + 26;
  }
});

// ---------------------------------------------------------------- props
class Kit {
  constructor(scene) { this.scene = scene; this.parts = new Map(); }
  add(geo, mat) { if (!this.parts.has(mat)) this.parts.set(mat, []); this.parts.get(mat).push(geo); }
  box(w, h, d, x, y, z, mat, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); if (ry) g.rotateY(ry); g.translate(x, y, z); this.add(g, mat); }
  cyl(r0, r1, h, x, y, z, mat, seg = 8) { const g = new THREE.CylinderGeometry(r0, r1, h, seg); g.translate(x, y, z); this.add(g, mat); }
  done({ shadows = true } = {}) {
    for (const [mat, geos] of this.parts) { const m = new THREE.Mesh(mergeGeometries(geos.map((g) => g.index ? g.toNonIndexed() : g)), mat); m.castShadow = shadows; m.receiveShadow = true; this.scene.add(m); }
    this.parts.clear();
  }
}
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });

function ground(scene, color, size = 160, map = null) {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(size, size), std(color, { map, roughness: 0.95 }));
  g.rotation.x = -Math.PI / 2; g.position.y = -0.02; g.receiveShadow = true; scene.add(g);
}
function court(scene, game, colors, courtTexture, { base, line = '#f4f4f4', wood = false, rough = 0.75, paint = 0.8 }) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(COURT.length, COURT.width), std('#ffffff', { map: courtTexture(game.rules, colors, { wood, base, line, paint }), roughness: rough }));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true; m.userData.court = true; scene.add(m);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(COURT.length + 3, COURT.width + 3), std(new THREE.Color(base).multiplyScalar(0.8), { roughness: 0.95 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.01; apron.receiveShadow = true; scene.add(apron);
}
function sun(scene, color, intensity, pos, hemi = [0xbfd9ff, 0x4a3b2a, 0.7]) {
  scene.add(new THREE.HemisphereLight(...hemi));
  const d = new THREE.DirectionalLight(color, intensity); d.position.set(...pos); d.castShadow = true;
  d.shadow.mapSize.set(2048, 2048); const c = d.shadow.camera; c.left = -20; c.right = 20; c.top = 14; c.bottom = -14; c.near = 1; c.far = 90; d.shadow.bias = -0.0004;
  scene.add(d); return d;
}
// chain-link fence segment from (x0,z0) to (x1,z1)
function fence(scene, kit, x0, z0, x1, z1, h, mesh, post) {
  const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(z1 - z0, x1 - x0);
  const t = mesh.clone(); t.needsUpdate = true; t.repeat.set(len / 1.2, h / 1.2);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(len, h), new THREE.MeshStandardMaterial({ map: t, alphaMap: t, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.4 }));
  m.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2); m.rotation.y = -ang; scene.add(m);
  for (let k = 0; k <= Math.ceil(len / 3); k++) { const f = Math.min(1, (k * 3) / len); kit.cyl(0.05, 0.05, h, x0 + (x1 - x0) * f, h / 2, z0 + (z1 - z0) * f, post, 6); }
  kit.cyl(0.04, 0.04, len, 0, 0, 0, post, 6); // top rail (placed below)
  const rail = kit.parts.get(post).pop(); rail.rotateZ(Math.PI / 2); rail.rotateY(-ang); rail.translate((x0 + x1) / 2, h, (z0 + z1) / 2); kit.add(rail, post);
}
function tree(kit, x, z, s, trunk, leaf) { kit.cyl(0.18 * s, 0.25 * s, 2.6 * s, x, 1.3 * s, z, trunk, 6); const g = new THREE.IcosahedronGeometry(1.7 * s, 1); g.translate(x, 3.4 * s, z); kit.add(g, leaf); }
function palm(kit, x, z, s, trunk, leaf) {
  for (let i = 0; i < 6; i++) kit.cyl(0.16 * s, 0.2 * s, 1.1 * s, x + i * 0.12 * s, 0.55 * s + i * 1.05 * s, z, trunk, 6);
  for (let k = 0; k < 7; k++) { const g = new THREE.BoxGeometry(2.6 * s, 0.05, 0.55 * s); g.translate(1.3 * s, 0, 0); g.rotateZ(-0.35); g.rotateY((k / 7) * Math.PI * 2); g.translate(x + 0.7 * s, 6.5 * s, z); kit.add(g, leaf); }
}
function building(scene, x, z, w, h, d, tex, emissive = false) {
  const t = tex.clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(Math.max(1, w / 6), Math.max(1, h / 10));
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, ...(emissive ? { emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.55 } : {}) });
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, h / 2, z); m.receiveShadow = true; scene.add(m);
}
function skyline(scene, R, { count = 40, dist = 70, lit = 0.35, wall = '#2a3140', night = false, minH = 10, maxH = 45 } = {}) {
  const tex = windows(lit, wall, R);
  for (let i = 0; i < count; i++) {
    const a = -Math.PI * 0.05 - (i / count) * Math.PI * 0.9, r = dist + R() * 25;
    building(scene, Math.cos(a) * r * 1.3, Math.sin(a) * r, 6 + R() * 10, minH + R() * (maxH - minH), 6 + R() * 8, tex, night);
  }
}
function lightPole(scene, kit, x, z, h, aim, mat, head, color = 0xfff1d6, power = 900) {
  kit.cyl(0.12, 0.16, h, x, h / 2, z, mat, 8);
  kit.box(1.6, 0.5, 0.4, x, h, z, head);
  const s = new THREE.SpotLight(color, power, 70, 0.75, 0.5, 1.6); s.position.set(x, h, z); s.target.position.set(...aim); scene.add(s, s.target);
  return s;
}
// spectators standing along a line (x0..x1 at z, facing the court)
function standLine(seats, x0, x1, z, R, rows = 2, yaw = 0, y0 = 0, step = 0.75) {
  for (let r = 0; r < rows; r++) for (let x = x0; x <= x1; x += step) { if (R() < 0.25) continue; seats.push({ x: x + (R() - 0.5) * 0.3, y: y0 + r * 0.45, z: z - r * 0.8 * Math.cos(yaw) + (R() - 0.5) * 0.2, yaw }); }
}
function standCol(seats, z0, z1, x, R, rows = 2, yaw, y0 = 0, step = 0.75) {
  for (let r = 0; r < rows; r++) for (let z = z0; z <= z1; z += step) { if (R() < 0.25) continue; seats.push({ x: x + Math.sign(x) * r * 0.8 + (R() - 0.5) * 0.3, y: y0 + r * 0.45, z, yaw }); }
}
const STREET_PAL = ['#e63946', '#f1faee', '#1d3557', '#ffb703', '#219ebc', '#2b2d42', '#8d99ae', '#ff006e', '#06d6a0', '#111111', '#f4a261'];

// ---------------------------------------------------------------- venues
function build(scene, key, { game, colors, courtTexture }) {
  const R = mulberry32(key.length * 977 + 13);
  const kit = new Kit(scene), seats = [];
  const metal = std('#9aa1a8', { metalness: 0.7, roughness: 0.35 }), dark = std('#2b2f36', { metalness: 0.5, roughness: 0.5 });
  const trunk = std('#5b3a24'), leaf = std('#3f7d3a'), lamp = new THREE.MeshBasicMaterial({ color: '#fff6dc' });
  let env = 0.5, pad = colors[0], pole = '#30343b', net = '#ffffff', fans = null, extra = null;
  const fenceTex = chain();

  if (key === 'playground' || key === 'school') {
    const school = key === 'school';
    scene.background = gradient([[0, '#5aa7e6'], [0.6, '#a9d4f5'], [1, '#e6f2fb']]); scene.fog = new THREE.Fog('#cfe6f7', 60, 160);
    sun(scene, 0xfff3df, 2.8, [-14, 30, 18]);
    ground(scene, school ? '#7a7f86' : '#5c8a45');
    if (!school) { const walk = new THREE.Mesh(new THREE.PlaneGeometry(COURT.length + 10, COURT.width + 10), std('#9a9893')); walk.rotation.x = -Math.PI / 2; walk.position.y = -0.015; walk.receiveShadow = true; scene.add(walk); }
    court(scene, game, colors, courtTexture, school ? { base: '#2f6f8f', paint: 0.9 } : { base: '#3a3e45', paint: 0.7 });
    // fence around three sides
    fence(scene, kit, -L2 - 2.5, -W2 - 3, L2 + 2.5, -W2 - 3, 3.6, fenceTex, metal);
    fence(scene, kit, -L2 - 2.5, -W2 - 3, -L2 - 2.5, W2 + 2, 3.6, fenceTex, metal);
    fence(scene, kit, L2 + 2.5, -W2 - 3, L2 + 2.5, W2 + 2, 3.6, fenceTex, metal);
    if (school) {
      building(scene, 0, -W2 - 16, 60, 11, 12, brick('#9c4a33'));
      const win = windows(0.15, 'rgba(0,0,0,0)', R); // windows painted on the brick
      const wm = new THREE.Mesh(new THREE.PlaneGeometry(56, 7), new THREE.MeshStandardMaterial({ map: win, transparent: true }));
      win.wrapS = THREE.RepeatWrapping; win.repeat.set(8, 1); wm.position.set(0, 5.5, -W2 - 9.95); scene.add(wm);
      kit.box(5, 3.5, 0.3, 0, 1.75, -W2 - 9.9, std('#2b4b6b')); // doors
      for (let i = 0; i < 5; i++) kit.box(4.5, 0.45 + 0, 0.45, -10 + i * 5, 0.22, -W2 - 1.8, std('#c58b3c')); // benches
      for (const x of [-26, 26]) tree(kit, x, -W2 - 6, 1.2, trunk, leaf);
    } else {
      const bricks = [brick('#7d3b2c'), brick('#5d4a3f'), brick('#8a6248')];
      for (let i = 0; i < 7; i++) building(scene, -36 + i * 12, -W2 - 18 - R() * 4, 11.5, 10 + R() * 9, 10, bricks[i % 3]);
      for (let i = 0; i < 7; i++) tree(kit, -L2 - 5 + R() * 2 + i * 0.1, -W2 + i * 2.6, 1 + R() * 0.3, trunk, leaf);
      for (let i = 0; i < 6; i++) tree(kit, L2 + 5 + R() * 2, -W2 - 2 + i * 3, 1 + R() * 0.3, trunk, leaf);
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5), new THREE.MeshStandardMaterial({ map: graffiti(R), transparent: true })); tag.position.set(-6, 3, -W2 - 12.9); scene.add(tag);
      kit.box(16, 4, 0.4, -6, 2, -W2 - 13.2, std('#b8b2a6')); // handball wall
    }
    standLine(seats, -L2 - 1, L2 + 1, -W2 - 1.6, R, 2, 0);
    standCol(seats, -W2, W2 - 1, -L2 - 1.4, R, 1, Math.PI / 2); standCol(seats, -W2, W2 - 1, L2 + 1.4, R, 1, -Math.PI / 2);
    env = 0.6;
  } else if (key === 'rec') {
    scene.background = new THREE.Color('#1b1f27');
    scene.add(new THREE.HemisphereLight(0xfff4e0, 0x3a3020, 0.9));
    const roomW = COURT.length + 9, back = -W2 - 7;
    court(scene, game, colors, courtTexture, { base: '#d0a066', wood: true, rough: 0.3, paint: 0.65 });
    ground(scene, '#a87d4c', 80);
    const wall = std('#d9d4c7'), trim = std(colors[0]);
    kit.box(roomW, 13, 0.4, 0, 6.5, back, wall); kit.box(0.4, 13, 40, -roomW / 2, 6.5, back + 20, wall); kit.box(0.4, 13, 40, roomW / 2, 6.5, back + 20, wall);
    kit.box(roomW, 1.2, 0.45, 0, 0.6, back + 0.05, trim); kit.box(0.45, 1.2, 40, -roomW / 2 + 0.05, 0.6, back + 20, trim); kit.box(0.45, 1.2, 40, roomW / 2 - 0.05, 0.6, back + 20, trim);
    kit.box(roomW, 0.4, 40, 0, 13, back + 20, std('#3a3f48'));
    for (let i = 0; i < 6; i++) for (const z of [-4, 4]) { kit.box(2.4, 0.15, 1.0, -L2 + 2 + i * (COURT.length - 4) / 5, 12.7, z, lamp); }
    for (const [x, z] of [[-8, 0], [8, 0], [0, -5]]) { const p = new THREE.PointLight(0xfff1d6, 260, 40, 1.6); p.position.set(x, 11.5, z); scene.add(p); }
    const key2 = new THREE.DirectionalLight(0xffffff, 1.4); key2.position.set(0, 20, 6); key2.castShadow = true; key2.shadow.mapSize.set(2048, 2048); Object.assign(key2.shadow.camera, { left: -18, right: 18, top: 12, bottom: -12 }); scene.add(key2);
    // pull-out bleachers along the back wall
    for (let r = 0; r < 6; r++) kit.box(COURT.length - 2, 0.42 * (r + 1), 0.85, 0, 0.21 * (r + 1), back + 1 + (5 - r) * 0.85, std(r % 2 ? '#8a6a44' : '#a07c50'));
    for (let r = 0; r < 6; r++) standLine(seats, -L2 + 1, L2 - 1, back + 1 + (5 - r) * 0.85, R, 1, 0, 0.42 * (r + 1), 0.7);
    const ban = canvasTex(1024, 128, (g, w, h) => { g.fillStyle = colors[0]; g.fillRect(0, 0, w, h); g.fillStyle = colors[1]; g.fillRect(0, h - 16, w, 16); g.fillStyle = '#fff'; g.font = 'italic 900 80px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.fillText('COMMUNITY REC LEAGUE', w / 2, 92); });
    const bm = new THREE.Mesh(new THREE.PlaneGeometry(18, 2.25), new THREE.MeshBasicMaterial({ map: ban })); bm.position.set(0, 9.5, back + 0.25); scene.add(bm);
    env = 0.5; net = '#ffffff';
  } else if (key === 'beach') {
    scene.background = gradient([[0, '#3d8bd9'], [0.55, '#8cc6f0'], [1, '#fde7c2']]); scene.fog = new THREE.Fog('#f5e3c4', 80, 190);
    sun(scene, 0xffe8c2, 3.0, [18, 26, -10], [0xcfe7ff, 0xe8cf9a, 0.85]);
    const sand = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#e8d1a0'; g.fillRect(0, 0, w, h); for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '120,90,50' : '255,250,235'},${Math.random() * 0.2})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); } }, [30, 30]);
    ground(scene, '#ffffff', 220, sand);
    court(scene, game, colors, courtTexture, { base: '#2a7ca6', paint: 0.85 });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(400, 160), new THREE.MeshStandardMaterial({ color: '#1f78b4', roughness: 0.15, metalness: 0.3 }));
    sea.rotation.x = -Math.PI / 2; sea.position.set(0, 0.02, -W2 - 95); scene.add(sea);
    const foam = new THREE.Mesh(new THREE.PlaneGeometry(400, 1.5), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7 }));
    foam.rotation.x = -Math.PI / 2; foam.position.set(0, 0.03, -W2 - 15.2); scene.add(foam);
    const plank = std('#9c7650');
    kit.box(70, 0.4, 4, 0, 0.2, -W2 - 5, plank); for (let i = 0; i < 24; i++) kit.cyl(0.15, 0.15, 1.6, -34 + i * 3, 0.2, -W2 - 6.9, plank, 6);
    for (const [x, z, s] of [[-L2 - 6, -W2 - 3, 1.1], [-L2 - 4, 3, 0.95], [L2 + 6, -W2 - 2, 1.15], [L2 + 5, 4, 1], [-4, -W2 - 10, 1.2], [9, -W2 - 11, 1.05]]) palm(kit, x, z, s, std('#8a6a48'), std('#2f8a4a'));
    for (let i = 0; i < 4; i++) { kit.cyl(0.04, 0.04, 2.4, -20 + i * 13, 1.2, -W2 - 9, std('#eeeeee'), 6); const um = new THREE.ConeGeometry(1.4, 0.7, 10); um.translate(-20 + i * 13, 2.6, -W2 - 9); kit.add(um, std(['#ff6b6b', '#ffd166', '#06d6a0', '#118ab2'][i])); }
    standLine(seats, -L2, L2, -W2 - 2.0, R, 2, 0);
    standCol(seats, -W2, W2 - 1, -L2 - 1.6, R, 1, Math.PI / 2); standCol(seats, -W2, W2 - 1, L2 + 1.6, R, 1, -Math.PI / 2);
    extra = (dt, t) => { foam.material.opacity = 0.45 + Math.sin(t * 0.8) * 0.25; foam.position.z = -W2 - 15.2 + Math.sin(t * 0.8) * 0.6; };
    env = 0.7; pad = '#ff6b1a';
  } else if (key === 'rooftop') {
    scene.background = gradient([[0, '#2b2160'], [0.45, '#b4477a'], [0.75, '#ff8c42'], [1, '#ffd08a']]); scene.fog = new THREE.Fog('#d96d6a', 70, 170);
    sun(scene, 0xffb37a, 2.4, [-30, 12, -24], [0xffc8a0, 0x30243a, 0.75]);
    ground(scene, '#55585e', 60);
    court(scene, game, colors, courtTexture, { base: '#6b2d5c', paint: 0.85 });
    const parapet = std('#4a4d53');
    kit.box(COURT.length + 14, 1.1, 0.5, 0, 0.55, -W2 - 6, parapet); kit.box(0.5, 1.1, 26, -L2 - 7, 0.55, 0, parapet); kit.box(0.5, 1.1, 26, L2 + 7, 0.55, 0, parapet);
    fence(scene, kit, -L2 - 2, -W2 - 2.5, L2 + 2, -W2 - 2.5, 5, fenceTex, dark); fence(scene, kit, -L2 - 2, -W2 - 2.5, -L2 - 2, W2 + 2, 5, fenceTex, dark); fence(scene, kit, L2 + 2, -W2 - 2.5, L2 + 2, W2 + 2, 5, fenceTex, dark);
    // water tower
    kit.cyl(1.6, 1.6, 3, -L2 - 4.5, 6.2, -W2 - 4, std('#7a5a3a'), 14); const cone = new THREE.ConeGeometry(1.8, 1.2, 14); cone.translate(-L2 - 4.5, 8.3, -W2 - 4); kit.add(cone, std('#5a4030'));
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kit.cyl(0.08, 0.08, 4.7, -L2 - 4.5 + dx, 2.35, -W2 - 4 + dz, dark, 6);
    // string lights over the court
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffe9a8' }), 120);
    const m4 = new THREE.Matrix4(); let bi = 0;
    for (const z of [-W2 - 2.4, W2 + 1.9]) for (let i = 0; i < 60; i++) { const x = -L2 - 2 + (i / 59) * (COURT.length + 4); m4.setPosition(x, 4.6 - Math.sin((i / 59) * Math.PI * 6) ** 2 * 0.5, z); bulbs.setMatrixAt(bi++, m4); }
    scene.add(bulbs);
    skyline(scene, R, { count: 46, dist: 55, lit: 0.4, wall: '#3a3450', night: true, minH: 14, maxH: 60 });
    standLine(seats, -L2, L2, -W2 - 1.4, R, 2, 0);
    env = 0.55; pad = '#2b2d42';
  } else if (key === 'night') {
    scene.background = gradient([[0, '#03040a'], [0.7, '#0b1430'], [1, '#1b2850']]); scene.fog = new THREE.Fog('#0b1226', 40, 130);
    scene.add(new THREE.HemisphereLight(0x5a6aa0, 0x0a0a10, 0.35));
    ground(scene, '#26282c');
    court(scene, game, colors, courtTexture, { base: '#2c2f36', paint: 0.75, rough: 0.55 });
    fence(scene, kit, -L2 - 2.5, -W2 - 3, L2 + 2.5, -W2 - 3, 5.5, fenceTex, dark); fence(scene, kit, -L2 - 2.5, -W2 - 3, -L2 - 2.5, W2 + 2, 5.5, fenceTex, dark); fence(scene, kit, L2 + 2.5, -W2 - 3, L2 + 2.5, W2 + 2, 5.5, fenceTex, dark);
    for (const [x, z] of [[-L2 - 3, -W2 - 3.5], [L2 + 3, -W2 - 3.5], [-L2 - 3, W2 + 2.5], [L2 + 3, W2 + 2.5]]) {
      const s = lightPole(scene, kit, x, z, 11, [x * 0.35, 0, z * 0.2], dark, lamp, 0xe8f0ff, z < 0 ? 560 : 260); // camera-side poles dimmer: no glare in the foreground
      if (z < 0) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); }
    }
    const lit = windows(0.45, '#151a26', R);
    for (let i = 0; i < 8; i++) building(scene, -42 + i * 12, -W2 - 18 - R() * 6, 11.5, 12 + R() * 14, 10, lit, true);
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(16, 4), new THREE.MeshStandardMaterial({ map: graffiti(R), transparent: true, emissive: '#ffffff', emissiveMap: graffiti(R), emissiveIntensity: 0.15 }));
    tag.position.set(4, 2.4, -W2 - 6.6); scene.add(tag); kit.box(18, 4.8, 0.4, 4, 2.4, -W2 - 6.9, std('#3a3d44'));
    standLine(seats, -L2, L2, -W2 - 1.6, R, 2, 0);
    standCol(seats, -W2, W2 - 1, -L2 - 1.4, R, 1, Math.PI / 2); standCol(seats, -W2, W2 - 1, L2 + 1.4, R, 1, -Math.PI / 2);
    env = 0.25; pad = '#ff3d7f';
  } else if (key === 'champ') {
    const v = buildArena(scene, { game, colors, courtTexture, surface: { wood: false, base: '#24262c', line: '#ffffff', paint: 0.9, rough: 0.55 } });
    for (const [x, c] of [[-10, 0xff3d7f], [10, 0x00d1b2]]) { const s = new THREE.SpotLight(c, 500, 50, 0.35, 0.7); s.position.set(x, 18, 6); s.target.position.set(x * 0.3, 0, 0); scene.add(s, s.target); }
    return { ...v, padColor: '#111111', poleColor: '#111111', netColor: '#ff3d7f' };
  }
  kit.done();
  if (seats.length) fans = crowd(scene, seats, [...STREET_PAL, colors[0], colors[1]], R);
  let t = 0;
  return {
    envIntensity: env, padColor: pad, poleColor: pole, netColor: net,
    update(dt, hype) { t += dt; if (fans) { fans.uni.uTime.value += dt; fans.uni.uHype.value += (hype - fans.uni.uHype.value) * Math.min(1, dt * 4); } extra?.(dt, t); },
  };
}

registerStreet(build);
