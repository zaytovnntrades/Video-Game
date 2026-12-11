// Card portraits: renders a player's 3D athlete (head and shoulders) once into an
// image for their collectible card. One small offscreen renderer, a queue worked
// through one portrait per frame, results cached by key.
import * as THREE from '../../vendor/three/three.module.js';
import { Athlete } from './athlete.js';

const W = 200, H = 240;
export class Portraits {
  constructor() { this.cache = new Map(); this.queue = []; this.waiting = new Map(); this.busy = false; }

  init() {
    if (this.r) return true;
    try {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      this.r = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: true, preserveDrawingBuffer: true });
      this.r.setSize(W, H, false); this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.setClearColor(0x000000, 0);
    } catch { this.r = null; return false; }
    const s = (this.scene = new THREE.Scene());
    s.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.3));
    const key = new THREE.DirectionalLight(0xfff2e0, 2.4); key.position.set(1.5, 2.5, 3); s.add(key);
    const rim = new THREE.DirectionalLight(0x9fd3ff, 2.0); rim.position.set(-2.5, 2, -2); s.add(rim);
    this.cam = new THREE.PerspectiveCamera(26, W / H, 0.1, 20);
    return true;
  }

  // returns a cached data URL, or null and calls onReady(url) once it is drawn
  get(key, p, kit, onReady) {
    if (this.cache.has(key)) return this.cache.get(key);
    if (!this.waiting.has(key)) { this.waiting.set(key, []); this.queue.push({ key, p, kit }); }
    if (onReady) this.waiting.get(key).push(onReady);
    this.pump();
    return null;
  }

  pump() {
    if (this.busy || !this.queue.length) return;
    this.busy = true;
    setTimeout(() => {
      const job = this.queue.shift();
      let url = '';
      if (this.init()) {
        const a = new Athlete(job.p, job.kit);
        this.scene.add(a.root);
        const fake = { vx: 0, vz: 0, act: null, shook: 0, y: 0 }, g = { ball: { state: 'dead' }, poss: null, time: 0, ffa: true };
        a.update(fake, g, 1); a.update(fake, g, 1);
        a.root.rotation.y = 0.35;
        const h = job.p.height || 2;
        if (a.toon) { this.cam.position.set(0.32, h * 0.95, 3.05); this.cam.lookAt(0, h * 0.84, 0); } // fit the big head
        else { this.cam.position.set(0.25, h * 0.86, 2.35); this.cam.lookAt(0, h * 0.8, 0); }
        this.r.render(this.scene, this.cam);
        url = this.r.domElement.toDataURL('image/png');
        a.dispose();
      }
      this.cache.set(job.key, url);
      for (const cb of this.waiting.get(job.key) || []) cb(url);
      this.waiting.delete(job.key);
      this.busy = false;
      this.pump();
    }, 0);
  }
}
