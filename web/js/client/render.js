// Grey-box 3D view of a game: court with regulation markings for the active ruleset,
// hoops, capsule players in team colours with numbers, the ball, a shot meter and
// two cameras (broadcast sideline and behind the play).
import * as THREE from '../../vendor/three/three.module.js';
import { COURT } from '../sim/rules.js';

const L2 = COURT.length / 2, W2 = COURT.width / 2;

function courtTexture(rules, colors) {
  const W = 2048, H = Math.round(W * COURT.width / COURT.length), s = W / COURT.length;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  // wood planks
  g.fillStyle = '#c99a5e'; g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 9) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '120,70,30' : '255,230,190'},${0.05 + Math.random() * 0.06})`; g.fillRect(0, y, W, 8); }
  for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(90,50,20,0.06)'; g.fillRect(Math.random() * W, Math.random() * H, 30 + Math.random() * 120, 1); }
  const X = (x) => (x + L2) * s, Z = (z) => (z + W2) * s;
  // painted keys in team colour
  g.lineWidth = 4; g.strokeStyle = '#fafafa';
  for (const sd of [-1, 1]) {
    const bx = sd * L2, keyW = COURT.laneHalf * 2, ftx = sd * (L2 - COURT.ftDist - (L2 - COURT.boardX)) ;
    g.fillStyle = sd > 0 ? colors[0] : colors[1];
    g.globalAlpha = 0.75; g.fillRect(Math.min(X(bx), X(ftx)), Z(-keyW / 2), Math.abs(X(bx) - X(ftx)), keyW * s); g.globalAlpha = 1;
    g.strokeRect(Math.min(X(bx), X(ftx)), Z(-keyW / 2), Math.abs(X(bx) - X(ftx)), keyW * s);
    g.beginPath(); g.arc(X(ftx), Z(0), 1.83 * s, 0, Math.PI * 2); g.stroke();
    // three-point line: corner straights + arc
    const hx = sd * COURT.hoopX, r = rules.three, cz = Math.min(rules.corner3Z, W2 - 0.91);
    const ang = Math.asin(Math.min(1, cz / r));
    const cornerX = hx - sd * Math.cos(ang) * r;
    g.beginPath(); g.moveTo(X(bx), Z(-cz)); g.lineTo(X(cornerX), Z(-cz)); g.stroke();
    g.beginPath(); g.moveTo(X(bx), Z(cz)); g.lineTo(X(cornerX), Z(cz)); g.stroke();
    g.beginPath(); if (sd > 0) g.arc(X(hx), Z(0), r * s, Math.PI - ang, Math.PI + ang); else g.arc(X(hx), Z(0), r * s, -ang, ang); g.stroke();
    // restricted area
    g.beginPath(); if (sd > 0) g.arc(X(hx), Z(0), 1.22 * s, Math.PI / 2, Math.PI * 1.5); else g.arc(X(hx), Z(0), 1.22 * s, -Math.PI / 2, Math.PI / 2); g.stroke();
  }
  g.strokeRect(2, 2, W - 4, H - 4);
  g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
  g.beginPath(); g.arc(W / 2, H / 2, 1.83 * s, 0, Math.PI * 2); g.stroke();
  g.fillStyle = colors[0]; g.globalAlpha = 0.6; g.beginPath(); g.arc(W / 2, H / 2, 1.83 * s, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function numberTexture(num, color, color2) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, 128, 128);
  g.fillStyle = color2; g.font = 'bold 72px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(num), 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class CourtView {
  constructor(renderer, game) {
    this.r = renderer; this.g = game;
    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color('#1b1f2a');
    scene.fog = new THREE.Fog('#1b1f2a', 40, 90);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3020, 1.3));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(-6, 22, 10); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); const sc = key.shadow.camera; sc.left = -18; sc.right = 18; sc.top = 12; sc.bottom = -12; sc.near = 1; sc.far = 60;
    scene.add(key);
    // floor + court
    const colors = [game.sides[0].color, game.sides[1]?.color || game.sides[0].color];
    const court = new THREE.Mesh(new THREE.PlaneGeometry(COURT.length, COURT.width), new THREE.MeshStandardMaterial({ map: courtTexture(game.rules, colors), roughness: 0.45 }));
    court.rotation.x = -Math.PI / 2; court.receiveShadow = true; scene.add(court);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(COURT.length + 8, COURT.width + 8), new THREE.MeshStandardMaterial({ color: '#2a3140', roughness: 0.9 }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -0.01; apron.receiveShadow = true; scene.add(apron);
    // simple stands
    const seat = new THREE.MeshStandardMaterial({ color: '#30384a', roughness: 1 });
    for (let k = 0; k < 6; k++) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(COURT.length + 6 + k * 2, 0.5, 1.2), seat);
      st.position.set(0, 0.25 + k * 0.5, -(W2 + 4 + k * 1.2)); scene.add(st);
    }
    // hoops (both, or one in half-court games)
    for (const sd of game.half ? [1] : [-1, 1]) this.hoop(sd);
    // players
    this.pm = game.ps.map((pl) => this.player(pl));
    // ball
    const bt = document.createElement('canvas'); bt.width = 128; bt.height = 64; const bg = bt.getContext('2d');
    bg.fillStyle = '#d2691e'; bg.fillRect(0, 0, 128, 64); bg.strokeStyle = '#2a1408'; bg.lineWidth = 3;
    for (const x of [32, 64, 96]) { bg.beginPath(); bg.moveTo(x, 0); bg.lineTo(x, 64); bg.stroke(); } bg.beginPath(); bg.moveTo(0, 32); bg.lineTo(128, 32); bg.stroke();
    const btex = new THREE.CanvasTexture(bt); btex.colorSpace = THREE.SRGBColorSpace;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), new THREE.MeshStandardMaterial({ map: btex, roughness: 0.6 }));
    this.ball.castShadow = true; scene.add(this.ball);
    // control rings: P1 yellow, P2 cyan
    this.rings = ['#ffe066', '#3dd6ff', '#ff6ad5', '#7dff7a'].map((c) => {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 32), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9 }));
      r.rotation.x = -Math.PI / 2; r.position.y = 0.02; r.visible = false; scene.add(r); return r;
    });
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
    this.camMode = 'broadcast'; this.camX = 0; this.camYaw = 0;
  }

  hoop(sd) {
    const g = new THREE.Group(); g.position.set(sd * COURT.hoopX, 0, 0); this.scene.add(g);
    const white = new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.3 });
    const metal = new THREE.MeshStandardMaterial({ color: '#555', roughness: 0.4, metalness: 0.6 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, COURT.rimY + 0.5, 12), metal);
    pole.position.set(sd * 2.6, (COURT.rimY + 0.5) / 2, 0); g.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.15, 0.15), metal); arm.position.set(sd * 1.6, COURT.rimY + 0.4, 0); g.add(arm);
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.07, 1.83), new THREE.MeshStandardMaterial({ color: '#dfe8f0', transparent: true, opacity: 0.55, roughness: 0.1 }));
    board.position.set(sd * (COURT.boardX - COURT.hoopX), COURT.rimY + 0.4, 0); g.add(board);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 0.6), new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true })); box.position.copy(board.position).add(new THREE.Vector3(-sd * 0.01, -0.15, 0)); g.add(box);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(COURT.rimR, 0.012, 8, 32), new THREE.MeshStandardMaterial({ color: '#e8541b', metalness: 0.4, roughness: 0.4 }));
    rim.rotation.x = Math.PI / 2; rim.position.set(0, COURT.rimY, 0); g.add(rim);
    const net = new THREE.Mesh(new THREE.CylinderGeometry(COURT.rimR, COURT.rimR * 0.6, 0.42, 16, 3, true), new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true, transparent: true, opacity: 0.7 }));
    net.position.set(0, COURT.rimY - 0.21, 0); g.add(net);
    (this.nets ||= []).push({ net, sd, t: 0 });
  }

  player(pl) {
    const s = this.g.sides[pl.side], h = pl.p.height;
    const grp = new THREE.Group();
    const jersey = new THREE.MeshStandardMaterial({ color: s.color, roughness: 0.7 });
    const skin = new THREE.MeshStandardMaterial({ color: pl.p.look?.skin || '#b07a4f', roughness: 0.6 });
    const shorts = new THREE.MeshStandardMaterial({ color: s.color2, roughness: 0.7 });
    const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, h * 0.32, 4, 10), skin); legs.position.y = h * 0.25; legs.scale.x = 1.6;
    const pants = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.24, h * 0.16, 12), shorts); pants.position.y = h * 0.44;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, h * 0.22, 4, 12), jersey); torso.position.y = h * 0.62; torso.scale.set(1.15, 1, 0.75);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), skin); head.position.y = h * 0.92;
    const numMat = new THREE.MeshBasicMaterial({ map: numberTexture(pl.p.number, s.color, s.color2) });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), numMat); back.position.set(0, h * 0.64, -0.16); back.rotation.y = Math.PI;
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), numMat); front.position.set(0, h * 0.66, 0.16);
    const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, h * 0.28, 3, 8), skin); armL.position.set(0.27, h * 0.6, 0);
    const armR = armL.clone(); armR.position.x = -0.27;
    for (const m of [legs, pants, torso, head, armL, armR]) { m.castShadow = true; grp.add(m); }
    grp.add(back, front);
    this.scene.add(grp);
    return { grp, armL, armR, legs, torso };
  }

  setCamera(mode) { this.camMode = mode; }

  update(dt, view) {
    const g = this.g, b = g.ball;
    for (const pl of g.ps) {
      const m = this.pm[pl.id];
      m.grp.visible = pl.onCourt;
      if (!pl.onCourt) continue;
      m.grp.position.set(pl.x, pl.y, pl.z);
      let dy = pl.face - m.grp.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      m.grp.rotation.y += dy * Math.min(1, dt * 12);
      // arms up when shooting / defending a shot, a little run bob
      const sp = Math.hypot(pl.vx, pl.vz), act = pl.act?.type;
      const up = act === 'jumper' || act === 'finish' || act === 'jump' ? 1 : 0;
      m.armL.rotation.x = -up * 2.6 + Math.sin(g.time * 10 + pl.id) * Math.min(0.6, sp * 0.08);
      m.armR.rotation.x = -up * 2.6 - Math.sin(g.time * 10 + pl.id) * Math.min(0.6, sp * 0.08);
      m.armL.position.y = pl.p.height * (0.6 + up * 0.12); m.armR.position.y = m.armL.position.y;
      m.grp.rotation.z = pl.shook > 0 ? Math.sin(g.time * 30) * 0.15 : 0;
      m.legs.scale.y = 1 - Math.abs(Math.sin(g.time * 9 + pl.id)) * Math.min(0.12, sp * 0.015);
    }
    this.ball.position.set(b.x, b.y, b.z);
    this.ball.rotation.x += dt * 8;
    for (const n of this.nets) { if (n.t > 0) { n.t -= dt; n.net.scale.y = 1 + Math.sin(n.t * 30) * 0.15; } }
    // a ring under every human-controlled player (controller order across sides)
    let ri = 0;
    for (const s of g.sides) {
      if (!s.human) continue;
      const ids = s.nh > 1 ? s.ctrls : [s.ctrl];
      for (const id of ids) { const r = this.rings[ri++], cp = g.ps[id]; if (!r || !cp) continue; r.visible = cp.onCourt; r.position.set(cp.x, 0.02, cp.z); }
    }
    for (; ri < this.rings.length; ri++) this.rings[ri].visible = false;
    // camera
    const target = b.state === 'held' ? g.ps[b.owner] : b;
    const tx = target.x, tz = target.z;
    this.camX += (tx - this.camX) * Math.min(1, dt * 2.5);
    const cam = this.camera;
    if (this.camMode === 'intro') { // slow orbit for the pregame introductions
      this.orbit = (this.orbit || 0) + dt * 0.12;
      cam.position.set(Math.cos(this.orbit) * 17, 7, Math.sin(this.orbit) * 13); cam.lookAt(0, 1.2, 0);
      this.camYaw = 0;
    } else if (this.camMode === 'broadcast') {
      const cx = g.half ? Math.max(tx * 0.6, 4) : this.camX * 0.85;
      cam.position.set(cx, 8.2, W2 + 10.5); cam.lookAt(cx, 1.0, tz * 0.3);
      this.camYaw = 0;
    } else { // behind the play, looking at the basket the ball is going to
      const atk = g.poss != null && g.sides[g.poss] ? g.hoopX(g.poss) : COURT.hoopX, sg = Math.sign(atk);
      const want = new THREE.Vector3(tx - sg * 9, 6.5, tz * 0.4);
      this.camPos = (this.camPos || want.clone()).lerp(want, Math.min(1, dt * 3));
      cam.position.copy(this.camPos); cam.lookAt(tx + sg * 6, 1.4, tz * 0.3);
      this.camYaw = sg > 0 ? -Math.PI / 2 : Math.PI / 2;
    }
  }

  swish(side) { for (const n of this.nets) if (this.g.half || n.sd === Math.sign(this.g.hoopX(side))) n.t = 0.5; }
  resize(w, h) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  dispose() { this.scene.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } }); }
}
