// All-Star Basketball Universe: app shell (menus, exhibition setup, game loop, HUD).
import * as THREE from '../vendor/three/three.module.js';
import { Game, DT } from './sim/game.js';
import { makeRules, RULESETS } from './sim/rules.js';
import { generateTeams, IDENTITIES } from './sim/teams.js';
import { DIFFICULTY, DIFFICULTY_KEYS } from './sim/model.js';
import { PLAYSTYLES } from './sim/players.js';
import { CourtView } from './client/render.js';
import { Input } from './client/input.js';
import { Sfx } from './client/audio.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TEST = new URLSearchParams(location.search).has('test');
const SAVE = 'asbu.save.v1';
const SAVE_VERSION = 1;

function loadSave() { try { const s = JSON.parse(localStorage.getItem(SAVE)); if (s && s.v === SAVE_VERSION) return s; } catch { /* corrupt */ } return null; }

class App {
  constructor() {
    this.canvas = $('#gl');
    const gl = this.canvas.getContext('webgl2', { antialias: true });
    if (!gl) { $('#nogl').hidden = false; throw new Error('WebGL2 required'); }
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, context: gl, antialias: true });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const saved = loadSave();
    this.save = saved || { v: SAVE_VERSION, leagueSeed: 2026, settings: { volume: 0.7, difficulty: 'allstar', minutes: 3, camera: 'broadcast' } };
    this.teams = generateTeams(this.save.leagueSeed);
    this.sfx = new Sfx(); this.sfx.setVolume(this.save.settings.volume);
    this.input = new Input($('#ui')); this.input.show(false);
    this.ex = { home: 0, away: 1, format: 5, rules: 'pro', control: 'home' };
    this.menuScene = new THREE.Scene(); this.menuScene.background = new THREE.Color('#10131c');
    this.menuCam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.resize(); addEventListener('resize', () => this.resize());
    this.bind();
    this.show('title');
    this.last = performance.now(); this.acc = 0;
    if (!TEST) requestAnimationFrame((t) => this.loop(t));
    addEventListener('pointerdown', () => this.sfx.unlock());
    this.persist();
  }

  persist() { try { localStorage.setItem(SAVE, JSON.stringify(this.save)); } catch { /* full or blocked */ } }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); this.renderer.setSize(w, h, false);
    this.menuCam.aspect = w / h; this.menuCam.updateProjectionMatrix();
    this.view?.resize(w, h);
  }

  show(name) {
    this.mode = name;
    for (const el of $$('.screen')) el.hidden = el.id !== name;
    this.input.show(name === 'game');
    if (name === 'exhibition') this.renderExhibition();
    if (name === 'settings') this.renderSettings();
  }

  bind() {
    $('#title').addEventListener('click', () => { this.sfx.unlock(); this.sfx.play('ui'); this.show('menu'); });
    for (const b of $$('[data-go]')) b.addEventListener('click', () => { this.sfx.play('ui'); this.show(b.dataset.go); });
    $('#btn-tip').addEventListener('click', () => this.startExhibition());
    $('#btn-pause').addEventListener('click', () => this.pause(true));
    $('#btn-resume').addEventListener('click', () => this.pause(false));
    $('#btn-cam').addEventListener('click', () => { const m = this.save.settings.camera === 'broadcast' ? 'behind' : 'broadcast'; this.save.settings.camera = m; this.view?.setCamera(m); this.persist(); $('#btn-cam').textContent = 'Camera: ' + (m === 'broadcast' ? 'Broadcast' : 'Behind the play'); });
    $('#btn-quit').addEventListener('click', () => this.endGame());
    $('#btn-again').addEventListener('click', () => this.startExhibition());
    $('#btn-menu').addEventListener('click', () => this.endGame());
    addEventListener('keydown', (e) => { if (e.code === 'Escape' || e.code === 'KeyP') { if (this.mode === 'game') this.pause(true); else if (this.mode === 'pause') this.pause(false); } if (e.code === 'KeyC' && this.mode === 'game') $('#btn-cam').click(); });
  }

  // ---------------------------------------------------------------- exhibition setup
  renderExhibition() {
    const ex = this.ex, T = this.teams;
    const ovr = (t) => Math.round(t.players.slice(0, 5).reduce((s, p) => s + p.ovr, 0) / 5);
    const card = (t, i, which) => `<button class="tcard${ex[which] === i ? ' sel' : ''}" data-w="${which}" data-i="${i}" style="--c:${t.color};--c2:${t.color2}"><i></i><b>${esc(t.name)}</b><small>OVR ${ovr(t)} · ${IDENTITIES[t.identity].name}</small></button>`;
    $('#ex-home').innerHTML = T.map((t, i) => card(t, i, 'home')).join('');
    $('#ex-away').innerHTML = T.map((t, i) => card(t, i, 'away')).join('');
    const chips = (id, opts, cur, key) => { $(id).innerHTML = opts.map(([v, n]) => `<button class="chip${String(cur) === String(v) ? ' sel' : ''}" data-k="${key}" data-v="${v}">${n}</button>`).join(''); };
    chips('#ex-format', [[5, '5v5'], [3, '3v3'], [1, '1v1']], ex.format, 'format');
    chips('#ex-rules', [['pro', 'Pro'], ['college', 'College'], ['highschool', 'High School']], ex.rules, 'rules');
    chips('#ex-min', [[1, '1 min'], [2, '2'], [3, '3'], [5, '5'], [8, '8'], [12, '12']], this.save.settings.minutes, 'minutes');
    chips('#ex-diff', DIFFICULTY_KEYS.map((k) => [k, DIFFICULTY[k].name]), this.save.settings.difficulty, 'difficulty');
    chips('#ex-ctrl', [['home', 'Play Home'], ['away', 'Play Away'], ['watch', 'Watch CPU vs CPU']], ex.control, 'control');
    const per = RULESETS[ex.rules].periods === 2 ? 'halves' : 'quarters';
    $('#ex-min-label').textContent = `Length of ${per} (real minutes)`;
    for (const b of $$('#exhibition .tcard')) b.onclick = () => { ex[b.dataset.w] = +b.dataset.i; this.sfx.play('ui'); this.renderExhibition(); };
    for (const b of $$('#exhibition .chip')) b.onclick = () => {
      const k = b.dataset.k, v = b.dataset.v;
      if (k === 'minutes' || k === 'difficulty') { this.save.settings[k] = k === 'minutes' ? +v : v; this.persist(); } else ex[k] = k === 'format' ? +v : v;
      this.sfx.play('ui'); this.renderExhibition();
    };
    $('#btn-random').onclick = () => { ex.home = Math.floor(Math.random() * 20); do ex.away = Math.floor(Math.random() * 20); while (ex.away === ex.home); this.renderExhibition(); };
    this.renderRoster();
  }

  renderRoster() {
    const t = this.teams[this.ex.home];
    $('#ex-roster').innerHTML = `<h3>${esc(t.name)} roster</h3><table class="roster"><tr><th>#</th><th>Name</th><th>Pos</th><th>Ht</th><th>OVR</th><th>Style</th></tr>${t.players.map((p, k) => `<tr class="${k < 5 ? 'starter' : ''}"><td>${p.number}</td><td>${esc(p.name)}</td><td>${p.pos}${p.utility ? '*' : ''}</td><td>${p.height.toFixed(2)}m</td><td>${p.ovr}</td><td>${PLAYSTYLES[p.style].name}</td></tr>`).join('')}</table><small>Bold = starters · * utility player</small>`;
  }

  // ---------------------------------------------------------------- game
  startExhibition() {
    this.endGame(true);
    const ex = this.ex;
    const home = this.teams[ex.home], away = this.teams[ex.away === ex.home ? (ex.home + 1) % 20 : ex.away];
    const fmt = ex.format;
    const side = (t) => ({ ...t, players: fmt === 1 ? [t.players[0]] : t.players });
    const rules = fmt === 5
      ? makeRules(ex.rules, { periodMinutes: this.save.settings.minutes })
      : makeRules('street', { teamSize: fmt, winScore: fmt === 1 ? 11 : 15, scoring: [1, 2] });
    const humans = ex.control === 'home' ? [0] : ex.control === 'away' ? [1] : [];
    this.game = new Game({ sides: [side(home), side(away)], rules, seed: (Math.random() * 1e9) | 0, difficulty: this.save.settings.difficulty, humans });
    this.human = humans[0] ?? -1;
    this.view = new CourtView(this.renderer, this.game);
    this.view.setCamera(this.save.settings.camera);
    this.resize();
    $('#hud-a').textContent = home.abbr; $('#hud-b').textContent = away.abbr;
    $('#hud-a').style.background = home.color; $('#hud-b').style.background = away.color;
    $('#btn-cam').textContent = 'Camera: ' + (this.save.settings.camera === 'broadcast' ? 'Broadcast' : 'Behind the play');
    this.show('game');
    this.input.show(this.human >= 0);
    this.banner(`${home.name} vs ${away.name}`, 2.2);
    this.sfx.play('cheer');
  }

  endGame(silent) {
    if (this.view) { this.view.dispose(); this.view = null; }
    this.game = null;
    if (!silent) this.show('menu');
  }

  pause(on) { if (on && this.mode === 'game') this.show('pause'); else if (!on && this.mode === 'pause') { this.show('game'); this.input.show(this.human >= 0); this.last = performance.now(); } }

  banner(text, secs = 1.4) { const el = $('#banner'); el.textContent = text; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); clearTimeout(this.bt); this.bt = setTimeout(() => el.classList.remove('on'), secs * 1000); }
  pop(text) { const el = $('#pop'); el.textContent = text; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }

  handleEvents() {
    const g = this.game;
    for (const e of g.events) {
      const pl = e.who != null ? g.ps[e.who] : null;
      switch (e.t) {
        case 'score':
          this.view.swish(e.side); this.sfx.play('swish'); this.sfx.play(e.pts >= 3 || e.kind.includes('Dunk') ? 'big' : 'cheer');
          this.pop(e.kind.includes('Dunk') ? 'SLAM!' : e.three ? `${pl.p.name.split(' ')[1]} FROM DEEP!` : `+${e.pts} ${pl.p.name.split(' ')[1]}`);
          break;
        case 'miss': this.sfx.play('rim'); break;
        case 'block': this.sfx.play('board'); this.pop('REJECTED!'); break;
        case 'steal': this.pop('STEAL!'); break;
        case 'shook': this.pop('ANKLES!'); break;
        case 'foul': this.sfx.play('whistle'); this.pop(e.shooting ? 'SHOOTING FOUL' : 'FOUL'); break;
        case 'fouledOut': this.pop(`${pl.p.name} fouled out`); break;
        case 'shotClock': this.sfx.play('buzzer'); this.pop('SHOT CLOCK'); break;
        case 'outOfBounds': this.sfx.play('whistle'); break;
        case 'turnover': if (e.why === 'out of bounds' || e.why === 'not cleared') this.pop(e.why === 'not cleared' ? 'TAKE IT BACK!' : 'OUT OF BOUNDS'); break;
        case 'periodEnd': this.sfx.play('buzzer'); break;
        case 'period': this.banner(e.ot ? 'OVERTIME' : g.period === Math.floor(g.rules.periods / 2) + 1 ? 'HALFTIME — 2ND HALF' : `PERIOD ${g.period}`, 1.8); break;
        case 'gather': if (e.kind.includes('Dunk')) this.sfx.play('dribble'); break;
        case 'final': this.sfx.play('buzzer'); setTimeout(() => this.showResults(), 1600); break;
      }
    }
    g.events.length = 0;
  }

  stepGame(dt) {
    const g = this.game;
    this.acc += dt;
    let n = 0;
    while (this.acc >= DT && n < 5) {
      this.acc -= DT; n++;
      const inputs = {};
      if (this.human >= 0) inputs[this.human] = this.input.read(this.view.camYaw);
      g.step(inputs);
      this.handleEvents();
      if (g.ball.state === 'held' && g.tick % 22 === 0 && !g.ps[g.ball.owner].act) this.sfx.play('dribble');
    }
    if (n === 5) this.acc = 0;
    this.view.update(dt);
    this.hud();
  }

  hud() {
    const g = this.game, [a, b] = g.sides;
    $('#hud-sa').textContent = a.score; $('#hud-sb').textContent = b.score;
    const timed = g.clock !== Infinity;
    const m = Math.floor(g.clock / 60), s = Math.floor(g.clock % 60), tenth = Math.floor((g.clock % 1) * 10);
    $('#hud-clock').textContent = timed ? (g.clock < 60 ? `${s}.${tenth}` : `${m}:${String(s).padStart(2, '0')}`) : `to ${g.rules.winScore}`;
    const per = g.rules.periods === 2 ? ['1st', '2nd'][g.period - 1] || 'OT' : ['Q1', 'Q2', 'Q3', 'Q4'][g.period - 1] || 'OT';
    $('#hud-per').textContent = timed ? per : g.rules.scoring.join('s & ') + 's';
    $('#hud-shot').textContent = Math.max(0, Math.ceil(g.shotClock));
    $('#hud-shot').classList.toggle('low', g.shotClock < 5);
    $('#hud-poss-a').classList.toggle('on', g.poss === 0); $('#hud-poss-b').classList.toggle('on', g.poss === 1);
    // shot meter for the human shooter
    const hs = this.human >= 0 ? g.sides[this.human] : null, cp = hs && g.ps[hs.ctrl];
    const meter = $('#meter');
    if (cp && cp.act?.type === 'jumper') {
      meter.hidden = false;
      const fill = Math.min(1, cp.act.t / (cp.act.rel + 0.3));
      meter.querySelector('i').style.height = fill * 100 + '%';
      meter.querySelector('b').style.bottom = (cp.act.rel / (cp.act.rel + 0.3)) * 100 + '%';
      const p = new THREE.Vector3(cp.x, cp.p.height + 0.6, cp.z).project(this.view.camera);
      meter.style.left = ((p.x + 1) / 2) * 100 + '%'; meter.style.top = ((1 - p.y) / 2) * 100 + '%';
    } else meter.hidden = true;
    const h = g.holder();
    this.input.setOffense(this.human >= 0 && g.poss === this.human && (!h || h.side === this.human));
    $('#hud-ctrl').textContent = cp ? `${cp.p.name} · ${cp.p.pos} · ${Math.round(cp.stamina * 100)}% energy` : '';
  }

  showResults() {
    const g = this.game; if (!g) return;
    const [a, b] = g.sides;
    $('#res-score').innerHTML = `<span style="--c:${a.color}">${esc(a.name)} <b>${a.score}</b></span><span style="--c:${b.color}"><b>${b.score}</b> ${esc(b.name)}</span>`;
    const table = (s) => {
      const rows = g.boxScore(s).filter((r) => r.sec > 0 || r.pts);
      return `<h3>${esc(g.sides[s].name)}</h3><table class="box"><tr><th>Player</th><th>MIN</th><th>PTS</th><th>FG</th><th>3P</th><th>FT</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>TO</th><th>PF</th></tr>${rows.map((r) => `<tr><td>${esc(r.name)} <small>${r.pos}</small></td><td>${Math.round(r.sec / 60)}</td><td><b>${r.pts}</b></td><td>${r.fgm}-${r.fga}</td><td>${r.tpm}-${r.tpa}</td><td>${r.ftm}-${r.fta}</td><td>${r.oreb + r.dreb}</td><td>${r.ast}</td><td>${r.stl}</td><td>${r.blk}</td><td>${r.tov}</td><td>${r.pf}</td></tr>`).join('')}</table>`;
    };
    $('#res-box').innerHTML = table(0) + table(1);
    this.show('results');
  }

  renderSettings() {
    const s = this.save.settings;
    $('#set-vol').value = s.volume;
    $('#set-vol').oninput = (e) => { s.volume = +e.target.value; this.sfx.setVolume(s.volume); this.persist(); };
  }

  loop(t) { const dt = Math.min(0.05, (t - this.last) / 1000); this.last = t; this.frame(dt); requestAnimationFrame((tt) => this.loop(tt)); }
  frame(dt) {
    if (this.game && this.mode === 'game') this.stepGame(dt);
    if (this.view && (this.mode === 'game' || this.mode === 'pause' || this.mode === 'results')) this.renderer.render(this.view.scene, this.view.camera);
    else { this.menuCam.position.set(0, 0, 5); this.renderer.render(this.menuScene, this.menuCam); }
  }
  stepFrame(dt = 1 / 60) { this.frame(dt); }
}

try { window.app = new App(); } catch (e) { console.error(e); $('#nogl').hidden = false; }
