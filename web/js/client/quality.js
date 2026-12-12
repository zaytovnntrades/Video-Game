// Graphics quality: presets, applying them to the renderer and a scene, and an automatic
// mode that watches the frame rate and steps quality down (or back up) to stay smooth.
export const QUALITY = {
  high: { name: 'High', pixelRatio: 2, shadows: true, shadowSize: 2048, outline: true, outlineDist: 40, particles: 1, flashes: true, crowd: 1, gloss: true, weather: 1 },
  medium: { name: 'Medium', pixelRatio: 1.5, shadows: true, shadowSize: 1024, outline: true, outlineDist: 24, particles: 0.7, flashes: true, crowd: 0.75, gloss: false, weather: 0.7 },
  low: { name: 'Low (smoothest)', pixelRatio: 1, shadows: false, shadowSize: 512, outline: false, outlineDist: 0, particles: 0.4, flashes: false, crowd: 0.45, gloss: false, weather: 0.4 },
};
export const QUALITY_KEYS = ['auto', 'high', 'medium', 'low'];
const ORDER = ['low', 'medium', 'high'];

// first guess for Auto: phones and small tablets start at Medium, big screens at High
export function startLevel() {
  const px = (globalThis.innerWidth || 1280) * (globalThis.innerHeight || 720);
  const touch = (globalThis.navigator?.maxTouchPoints || 0) > 0;
  return touch || px < 900 * 500 ? 'medium' : 'high';
}

export class QualityManager {
  constructor(setting) { this.set(setting); }
  set(setting) {
    this.setting = setting || 'auto';
    this.level = this.setting === 'auto' ? startLevel() : this.setting;
    this.samples = []; this.goodFor = 0; this.changed = true; this.ceiling = ORDER.length - 1;
  }
  get q() { return QUALITY[this.level]; }
  // feed real frame times; returns true when Auto changed the level
  tick(dt) {
    if (dt <= 0 || dt > 0.25) return false; // tab switches and hitches don't count
    this.samples.push(dt);
    if (this.samples.length < 90) return false;
    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length; this.samples = [];
    this.fps = 1 / avg;
    if (this.setting !== 'auto') return false;
    const i = ORDER.indexOf(this.level);
    if (this.fps < 45 && i > 0) { this.level = ORDER[i - 1]; this.ceiling = i - 1; this.goodFor = 0; return (this.changed = true); } // never retry a level that dropped frames
    if (this.fps > 58) this.goodFor++; else this.goodFor = 0;
    if (this.goodFor >= 12 && i < this.ceiling) { this.level = ORDER[i + 1]; this.goodFor = 0; return (this.changed = true); }
    return false;
  }
}

// renderer-wide settings (resolution, shadows)
export function applyRenderer(renderer, q) {
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, q.pixelRatio));
  renderer.shadowMap.enabled = q.shadows;
}

// per-scene settings: shadow casters, map sizes, crowd density. recompile: shadows were toggled
export function applyScene(scene, q, recompile = false) {
  scene.traverse((o) => {
    if (o.isLight && o.shadow && o.castShadow !== undefined) {
      if (o.userData.castsShadow === undefined) o.userData.castsShadow = o.castShadow;
      o.castShadow = q.shadows && o.userData.castsShadow;
      if (o.shadow.mapSize.x !== q.shadowSize && o.userData.castsShadow) { o.shadow.mapSize.set(q.shadowSize, q.shadowSize); o.shadow.map?.dispose(); o.shadow.map = null; }
    }
    if (o.userData.crowdTotal) o.count = Math.max(1, Math.floor(o.userData.crowdTotal * q.crowd));
    if (recompile && o.material) for (const m of [].concat(o.material)) m.needsUpdate = true;
  });
}
