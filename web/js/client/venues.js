// Venues: everything around the court. 'arena' is the broadcast-style pro arena
// (glossy floor, lit bowl, instanced cheering crowd, centre-hung scoreboard, LED
// boards). Streetball venues are added in buildStreet().
import * as THREE from '../../vendor/three/three.module.js';
import { mergeGeometries } from '../../vendor/three/utils/BufferGeometryUtils.js';
import { COURT } from '../sim/rules.js';
import { mulberry32 } from '../sim/rng.js';

const L2 = COURT.length / 2, W2 = COURT.width / 2;

// one instanced mesh of seated/standing fans that bounce with the crowd's hype
export function crowd(scene, seats, palette, R) {
  const body = new THREE.CapsuleGeometry(0.2, 0.42, 2, 6); body.translate(0, 0.42, 0);
  const head = new THREE.SphereGeometry(0.13, 7, 5); head.translate(0, 0.95, 0);
  const geo = mergeGeometries([body, head]);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const uni = { uTime: { value: 0 }, uHype: { value: 0.2 } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = 'uniform float uTime; uniform float uHype;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = float(gl_InstanceID) * 1.618;
      transformed.y += max(0.0, sin(uTime * (5.0 + mod(ph, 3.0)) + ph * 7.0)) * uHype * 0.32;
      transformed.x += sin(uTime * 1.3 + ph) * 0.03;`);
  };
  // shuffle the seats so a lower crowd-density setting thins the whole bowl evenly
  for (let i = seats.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [seats[i], seats[j]] = [seats[j], seats[i]]; }
  const mesh = new THREE.InstancedMesh(geo, mat, seats.length);
  mesh.userData.crowdTotal = seats.length;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  seats.forEach((s, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
    const k = 0.9 + R() * 0.2;
    m.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(k, k, k));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.set(palette[Math.floor(R() * palette.length)]).multiplyScalar(0.7 + R() * 0.5));
  });
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { mesh, uni };
}

function screenTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { c, t };
}

export function buildArena(scene, { game, colors, courtTexture, surface = null }) {
  const R = mulberry32(77);
  scene.background = new THREE.Color('#07090f');
  scene.fog = new THREE.Fog('#07090f', 45, 110);
  scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x20180f, 0.55));
  const key = new THREE.DirectionalLight(0xfff4e6, 2.6); key.position.set(-4, 26, 8); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); const sc = key.shadow.camera; sc.left = -18; sc.right = 18; sc.top = 12; sc.bottom = -12; sc.near = 1; sc.far = 60;
  scene.add(key);
  for (const x of [-12, 12]) { const s = new THREE.SpotLight(0xffffff, 300, 60, 0.6, 0.6); s.position.set(x, 22, 10); s.target.position.set(x * 0.6, 0, 0); scene.add(s, s.target); }
  // glossy hardwood + team-coloured apron
  const home = game.sides[0], team = { abbr: home.abbr, name: home.name, color2: home.color2 };
  const map = courtTexture(game.rules, colors, { ...(surface || {}), team });
  const rough = surface?.rough ?? 0.22;
  const matte = new THREE.MeshStandardMaterial({ map, roughness: rough + 0.12, metalness: 0.0 });
  let gloss = null; // clearcoat varnish, only on High (one extra shader, built when first used)
  const court = new THREE.Mesh(new THREE.PlaneGeometry(COURT.length, COURT.width), matte);
  court.rotation.x = -Math.PI / 2; court.receiveShadow = true; scene.add(court);
  const setGloss = (on) => {
    if (on && !gloss) gloss = new THREE.MeshPhysicalMaterial({ map, roughness: rough + 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 });
    court.material = on ? gloss : matte;
  };
  const apronC = new THREE.Color(colors[0]).multiplyScalar(0.35);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(COURT.length + 10, COURT.width + 9), new THREE.MeshStandardMaterial({ color: apronC, roughness: 0.4 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.01; apron.receiveShadow = true; scene.add(apron);
  // the bowl: risers on all four sides, seats for the crowd
  const riser = new THREE.MeshStandardMaterial({ color: '#1c2130', roughness: 0.9 });
  const seats = [], rows = 9;
  const sides = [
    { len: COURT.length + 4, d: W2 + 3.4, axis: 'x', sgn: -1 }, // (no stand on the camera side, like a TV arena)
    { len: COURT.width + 2, d: L2 + 3.6, axis: 'z', sgn: -1 }, { len: COURT.width + 2, d: L2 + 3.6, axis: 'z', sgn: 1 },
  ];
  const parts = [];
  for (const sd of sides) for (let r = 0; r < rows; r++) {
    const dist = sd.d + r * 0.95, y = 0.35 + r * 0.5;
    const g = new THREE.BoxGeometry(sd.axis === 'x' ? sd.len + r * 1.6 : 0.95, y * 2, sd.axis === 'x' ? 0.95 : sd.len + r * 1.6);
    g.translate(sd.axis === 'x' ? 0 : sd.sgn * dist, 0, sd.axis === 'x' ? sd.sgn * dist : 0);
    parts.push(g);
    // fans in this row (front row behind the camera side stays clear)
    const n = Math.floor((sd.len + r * 1.6) / 0.62);
    for (let k = 0; k < n; k++) {
      if (R() < 0.12) continue;
      const along = -((sd.len + r * 1.6) / 2) + 0.31 + k * 0.62 + (R() - 0.5) * 0.08;
      const yaw = sd.axis === 'x' ? (sd.sgn > 0 ? Math.PI : 0) : (sd.sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
      seats.push(sd.axis === 'x' ? { x: along, y: y * 2 - 0.05, z: sd.sgn * dist, yaw } : { x: sd.sgn * dist, y: y * 2 - 0.05, z: along, yaw });
    }
  }
  const bowl = new THREE.Mesh(mergeGeometries(parts), riser); bowl.receiveShadow = true; scene.add(bowl);
  const fans = crowd(scene, seats, [colors[0], colors[0], colors[1], '#e8e8e8', '#222222', '#3a5f9e', '#9e3a3a'], R);
  // courtside LED boards with team colours, gently scrolling
  const led = document.createElement('canvas'); led.width = 512; led.height = 32; const lg = led.getContext('2d');
  for (let i = 0; i < 8; i++) { lg.fillStyle = i % 2 ? colors[0] : colors[1]; lg.fillRect(i * 64, 0, 64, 32); lg.fillStyle = '#fff'; lg.font = 'bold 18px system-ui'; lg.fillText('ALL-STAR', i * 64 + 4, 22); }
  const ledTex = new THREE.CanvasTexture(led); ledTex.wrapS = THREE.RepeatWrapping; ledTex.repeat.set(4, 1); ledTex.colorSpace = THREE.SRGBColorSpace;
  const ledMat = new THREE.MeshBasicMaterial({ map: ledTex });
  for (const z of [-(W2 + 2.2)]) { const b = new THREE.Mesh(new THREE.BoxGeometry(COURT.length, 0.8, 0.1), ledMat); b.position.set(0, 0.4, z); scene.add(b); }
  for (const x of [-(L2 + 2.4), L2 + 2.4]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, COURT.width - 2), ledMat); b.position.set(x, 0.4, 0); scene.add(b); }
  // scorer's table and benches on the far sideline
  const table = new THREE.Mesh(new THREE.BoxGeometry(6, 0.9, 0.8), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.5 })); table.position.set(0, 0.45, -(W2 + 1.3)); scene.add(table);
  const tableFace = new THREE.Mesh(new THREE.PlaneGeometry(5.9, 0.7), ledMat); tableFace.position.set(0, 0.45, -(W2 + 0.89)); scene.add(tableFace);
  for (const x of [-8, 8]) { const bench = new THREE.Mesh(new THREE.BoxGeometry(5, 0.45, 0.5), new THREE.MeshStandardMaterial({ color: '#2a2f3a', roughness: 0.6 })); bench.position.set(x, 0.23, -(W2 + 1.5)); scene.add(bench); }
  // centre-hung scoreboard
  const jumbo = new THREE.Group(); jumbo.position.set(0, 13.5, 0); scene.add(jumbo);
  jumbo.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.6, 4.2), new THREE.MeshStandardMaterial({ color: '#0c0f16', roughness: 0.6, metalness: 0.4 })));
  const scr = screenTexture(), scrMat = new THREE.MeshBasicMaterial({ map: scr.t });
  for (let i = 0; i < 4; i++) { const s = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 2.1), scrMat); const a = (i * Math.PI) / 2; s.position.set(Math.sin(a) * 2.12, 0, Math.cos(a) * 2.12); s.rotation.y = a; jumbo.add(s); }
  // the big screen: score, period and clock, and the latest play-by-play line (redrawn only on change)
  let last = '';
  const drawScore = (info = {}) => {
    if (game.sides.length > 2) return; // 21: no head-to-head scoreboard
    const [a, b] = game.sides, key2 = `${a.score}-${b?.score}|${info.clock || ''}|${info.caption || ''}`;
    if (key2 === last) return; last = key2;
    const g = scr.c.getContext('2d');
    g.fillStyle = '#05070b'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = a.color; g.fillRect(0, 0, 256, 48); g.fillStyle = b?.color || '#444'; g.fillRect(256, 0, 256, 48);
    g.fillStyle = '#fff'; g.font = 'bold 34px system-ui'; g.textAlign = 'center'; g.fillText(a.abbr, 128, 36); g.fillText(b?.abbr || '', 384, 36);
    g.font = 'bold 112px system-ui'; g.fillStyle = '#ffd166'; g.fillText(String(a.score), 128, 160); g.fillText(String(b?.score ?? ''), 384, 160);
    g.font = 'bold 30px system-ui'; g.fillStyle = '#9fe7ff'; g.fillText(info.clock || '', 256, 110);
    if (info.caption) { g.fillStyle = '#16202e'; g.fillRect(0, 196, 512, 60); g.fillStyle = '#fff'; g.font = 'bold 26px system-ui'; g.fillText(info.caption.length > 34 ? info.caption.slice(0, 33) + '\u2026' : info.caption, 256, 236); }
    scr.t.needsUpdate = true;
  };
  drawScore();
  // the rest of each roster on the benches (cheap seated figures in team colours)
  const sitter = mergeGeometries([new THREE.CapsuleGeometry(0.2, 0.5, 2, 6).translate(0, 0.72, 0), new THREE.SphereGeometry(0.13, 7, 5).translate(0, 1.18, 0)]);
  const benchFans = new THREE.InstancedMesh(sitter, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 14);
  const bm = new THREE.Matrix4(), bc = new THREE.Color();
  for (let i = 0; i < 14; i++) {
    const side = i < 7 ? 0 : 1, x = (side ? 8 : -8) - 2.1 + (i % 7) * 0.7;
    bm.makeTranslation(x, 0, -(W2 + 1.5)); benchFans.setMatrixAt(i, bm); benchFans.setColorAt(i, bc.set(colors[side]));
  }
  scene.add(benchFans);
  // camera flashes in the stands on big plays
  const NF = 70, fpos = new Float32Array(NF * 3), fcol = new Float32Array(NF * 3), life = new Float32Array(NF);
  for (let i = 0; i < NF; i++) { // at head height, just in front of the fan so the body never hides it
    const st = seats[Math.floor(R() * seats.length)], k = 0.45 / Math.max(1, Math.hypot(st.x, st.z));
    fpos.set([st.x - st.x * k, st.y + 0.8, st.z - st.z * k], i * 3);
  }
  const fgeo = new THREE.BufferGeometry(); fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3)); fgeo.setAttribute('color', new THREE.BufferAttribute(fcol, 3));
  const fc = document.createElement('canvas'); fc.width = fc.height = 32; const fg = fc.getContext('2d'), gr = fg.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.25, 'rgba(255,255,240,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); fg.fillStyle = gr; fg.fillRect(0, 0, 32, 32);
  const flashes = new THREE.Points(fgeo, new THREE.PointsMaterial({ size: 3.2, map: new THREE.CanvasTexture(fc), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
  flashes.frustumCulled = false; scene.add(flashes);
  const FR = mulberry32(5); // visual-only randomness, separate from the game's
  return {
    envIntensity: 0.45, padColor: colors[0], flashes, setGloss,
    update(dt, hype, g, info) {
      fans.uni.uTime.value += dt; fans.uni.uHype.value += (hype - fans.uni.uHype.value) * Math.min(1, dt * 4); ledTex.offset.x += dt * 0.05; drawScore(info);
      const rate = hype > 0.7 ? (hype - 0.6) * 90 : 0; // flashes per second
      for (let i = 0; i < NF; i++) {
        if (life[i] <= 0 && FR() < rate * dt / NF * 4) life[i] = 0.12 + FR() * 0.1;
        life[i] = Math.max(0, life[i] - dt);
        const v = life[i] > 0 ? 1 : 0; fcol[i * 3] = fcol[i * 3 + 1] = fcol[i * 3 + 2] = v;
      }
      fgeo.attributes.color.needsUpdate = true;
    },
  };
}

export function buildVenue(scene, key, ctx) {
  if (key === 'arena' || !buildStreet) return buildArena(scene, ctx);
  return buildStreet(scene, key, ctx);
}
// filled in by the streetball stage
let buildStreet = null;
export function registerStreet(fn) { buildStreet = fn; }
