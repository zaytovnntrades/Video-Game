// Player input: on-screen stick + buttons, keyboard and gamepad, merged into the
// engine's input struct. Button labels change between offense and defense.
import { blankInput } from '../sim/game.js';

const KEYS = {
  KeyW: ['y', 1], ArrowUp: ['y', 1], KeyS: ['y', -1], ArrowDown: ['y', -1], KeyA: ['x', -1], ArrowLeft: ['x', -1], KeyD: ['x', 1], ArrowRight: ['x', 1],
  KeyJ: 'shoot', KeyK: 'pass', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyL: 'move', Space: 'jump', KeyQ: 'swap', KeyE: 'steal',
};
const BTNS = [
  ['shoot', 'b-shoot', 'SHOOT', 'BLOCK'], ['pass', 'b-pass', 'PASS', 'CALL'], ['move', 'b-move', 'MOVE', 'STEAL'],
  ['sprint', 'b-sprint', 'SPRINT', 'SPRINT'], ['swap', 'b-swap', '', 'SWITCH'],
];

export class Input {
  constructor(root) {
    this.keys = new Set(); this.touch = {}; this.stick = { id: null, x: 0, y: 0, ox: 0, oy: 0 }; this.enabled = false;
    addEventListener('keydown', (e) => { if (KEYS[e.code] && this.enabled) { this.keys.add(e.code); e.preventDefault(); } });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.touch = {}; this.stick.id = null; this.stick.x = this.stick.y = 0; });
    const el = (this.el = document.createElement('div'));
    el.className = 'touch';
    el.innerHTML = `<div class="stickzone"><div class="stickbase"><div class="stickknob"></div></div></div><div class="btns">${BTNS.map(([k, c, a]) => `<button data-k="${k}" class="${c}">${a}</button>`).join('')}</div>`;
    root.appendChild(el);
    const zone = el.querySelector('.stickzone'), base = el.querySelector('.stickbase'), knob = el.querySelector('.stickknob'), R = 50;
    const setKnob = () => { knob.style.transform = `translate(${this.stick.x * R}px, ${-this.stick.y * R}px)`; };
    zone.addEventListener('pointerdown', (e) => { this.stick.id = e.pointerId; zone.setPointerCapture?.(e.pointerId); const r = zone.getBoundingClientRect(); this.stick.ox = e.clientX; this.stick.oy = e.clientY; base.style.left = `${e.clientX - r.left}px`; base.style.top = `${e.clientY - r.top}px`; base.classList.add('on'); });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId !== this.stick.id) return; let x = (e.clientX - this.stick.ox) / R, y = -(e.clientY - this.stick.oy) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } this.stick.x = x; this.stick.y = y; setKnob(); });
    const end = (e) => { if (e.pointerId !== this.stick.id) return; this.stick.id = null; this.stick.x = this.stick.y = 0; setKnob(); base.classList.remove('on'); };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    for (const b of el.querySelectorAll('button')) {
      const k = b.dataset.k;
      const on = (e) => { e.preventDefault(); this.touch[k] = true; b.classList.add('down'); b.setPointerCapture?.(e.pointerId); navigator.vibrate?.(6); };
      const off = (e) => { e.preventDefault(); this.touch[k] = false; b.classList.remove('down'); };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    this.btnEls = Object.fromEntries([...el.querySelectorAll('button')].map((b) => [b.dataset.k, b]));
  }
  show(on) { this.el.style.display = on ? '' : 'none'; this.enabled = on; if (!on) { this.keys.clear(); this.touch = {}; } }
  setOffense(off) {
    if (this.off === off) return; this.off = off;
    for (const [k, , a, d] of BTNS) { const b = this.btnEls[k]; b.textContent = off ? a : d; b.style.visibility = (off ? a : d) ? '' : 'hidden'; }
    // on defense SHOOT=block (jump) and MOVE=steal
  }
  static pads() { return (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(Boolean); }

  // camera yaw maps the stick to world directions; returns the engine input.
  // slot 0 = touch + keyboard + first controller, slot 1 = second controller
  read(camYaw = 0, slot = 0, offense = this.off) {
    const inp = blankInput();
    if (!this.enabled) return inp;
    let x = 0, y = 0;
    if (slot === 0) {
      x = this.stick.x; y = this.stick.y;
      for (const code of this.keys) { const m = KEYS[code]; if (Array.isArray(m)) { if (m[0] === 'x') x += m[1]; else y += m[1]; } else if (m) inp[m] = true; }
      for (const k of Object.keys(this.touch)) if (this.touch[k]) inp[k] = true;
    }
    const pad = Input.pads()[slot];
    for (const p of pad ? [pad] : []) {
      if (Math.hypot(p.axes[0], p.axes[1]) > 0.2) { x = p.axes[0]; y = -p.axes[1]; }
      const b = (i) => p.buttons[i]?.pressed;
      if (b(2)) inp.shoot = true; if (b(0)) inp.pass = true; if (b(1)) inp.move = true; if (b(3)) inp.jump = true;
      if (b(7) || b(5)) inp.sprint = true; if (b(4)) inp.swap = true; if (b(6)) inp.steal = true;
    }
    if (!offense) { if (inp.shoot) inp.jump = true; if (inp.move) inp.steal = true; }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    // screen right/up -> world, given the camera's facing yaw
    const c = Math.cos(camYaw), s = Math.sin(camYaw);
    inp.mx = x * c - y * s; inp.mz = -(x * s + y * c);
    return inp;
  }
}
