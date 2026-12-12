// All-Star Basketball Universe: app shell (menus, exhibition setup, lineups, player
// cards, custom rules, intros, game loop, substitutions, HUD, box scores).
import * as THREE from '../vendor/three/three.module.js';
import { Game, DT, SKILL_MOVES } from './sim/game.js';
import { makeRules, RULESETS } from './sim/rules.js';
import { generateTeams, IDENTITIES } from './sim/teams.js';
import { DIFFICULTY, DIFFICULTY_KEYS } from './sim/model.js';
import { PLAYSTYLES, ATTRS, ATTR_NAMES } from './sim/players.js';
import { CourtView } from './client/render.js';
import { Input } from './client/input.js';
import { Sfx } from './client/audio.js';
import { Portraits } from './client/portrait.js';
import { Athlete } from './client/athlete.js';
import './client/street.js';
import { migrate } from './meta/save.js';
import { crewTeam, bestLineup } from './meta/collection.js';
import { BOOSTS } from './sim/boosts.js';
import { installMeta } from './ui/meta.js';
import { installEra } from './ui/era.js';
import { Commentator, lastName } from './client/commentary.js';
import { Recorder, replayGame } from './client/replay.js';
import { QualityManager, QUALITY, QUALITY_KEYS, applyRenderer } from './client/quality.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TEST = new URLSearchParams(location.search).has('test');
const SAVE = 'asbu.save.v1';
const ft = (m) => { const inches = Math.round(m / 0.0254); return `${Math.floor(inches / 12)}'${inches % 12}"`; };

function loadSave() { try { return JSON.parse(localStorage.getItem(SAVE)); } catch { return null; } } // corrupt -> fresh
// menus and Streetball wear the bright arcade look; Exhibition games the TV broadcast look
const BROADCAST = new Set(['exhibition', 'lineup', 'era', 'era-new']);
const IN_GAME = new Set(['intro', 'game', 'pause', 'subs', 'results', 'replay', 'half']);

class App {
  constructor() {
    this.canvas = $('#gl');
    const gl = this.canvas.getContext('webgl2', { antialias: true });
    if (!gl) { $('#nogl').hidden = false; throw new Error('WebGL2 required'); }
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, context: gl, antialias: true });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.save = migrate(loadSave());
    if (this.save.settings.showFps) queueMicrotask(() => { $('#fps').hidden = false; });
    this.quality = new QualityManager(this.save.settings.gfx); applyRenderer(this.renderer, this.quality.q);
    if (!this.save.settings.camV2) { this.save.settings.camera = 'tv'; this.save.settings.camV2 = true; } // new default camera
    this.GameClass = Game; this.ViewClass = CourtView;
    this.portraits = new Portraits();
    this.teams = generateTeams(this.save.leagueSeed);
    this.sfx = new Sfx(); this.sfx.setVolume(this.save.settings.volume);
    Athlete.style = this.save.settings.charStyle;
    this.input = new Input($('#ui')); this.input.show(false);
    this.ex = { home: 0, away: 1, format: 5, rules: 'pro', control: 'home', players: 'solo', custom: { shotClock: 'on', fouls: 'rules', ot: 'rules', target: 15, scoring: 'street', mitt: 'off' } };
    this.menuScene = new THREE.Scene(); this.menuScene.background = new THREE.Color('#10131c');
    this.menuCam = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.resize(); addEventListener('resize', () => this.resize());
    this.bind();
    this.show('title');
    this.last = performance.now(); this.acc = 0;
    if (!TEST) requestAnimationFrame((t) => this.loop(t));
    addEventListener('pointerdown', () => this.sfx.unlock());
    addEventListener('gamepadconnected', () => { if (this.mode === 'exhibition') this.renderExhibition(); });
    this.persist();
  }

  persist() { try { localStorage.setItem(SAVE, JSON.stringify(this.save)); } catch { /* full or blocked */ } }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.quality.q.pixelRatio)); this.renderer.setSize(w, h, false);
    this.menuCam.aspect = w / h; this.menuCam.updateProjectionMatrix();
    this.view?.resize(w, h);
  }

  show(name) {
    this.mode = name;
    for (const el of $$('.screen')) el.hidden = el.id !== name;
    const broadcast = BROADCAST.has(name) || (IN_GAME.has(name) && (this.ctx?.mode === 'exhibition' || this.ctx?.mode === 'era'));
    $('#ui').classList.toggle('broadcast', broadcast); $('#ui').classList.toggle('arcade', !broadcast);
    this.input.show(name === 'game' && this.humanSides().length > 0);
    if (name === 'exhibition') this.renderExhibition();
    if (name === 'settings') this.renderSettings();
    if (name === 'menu') this.wallet();
    if (name === 'street') this.renderStreet();
    if (name === 'collection') this.renderCollection();
    if (name === 'packs') this.renderPacks();
    if (name === 'crew') this.renderCrew();
    if (name === 'bracket') { this.wallet(); }
  }

  bind() {
    $('#title').addEventListener('click', () => { this.sfx.unlock(); this.sfx.play('ui'); this.show('menu'); });
    for (const b of $$('[data-go]')) b.addEventListener('click', () => { this.sfx.play('ui'); this.show(b.dataset.go); });
    $('#btn-tip').addEventListener('click', () => this.startExhibition());
    $('#btn-pause').addEventListener('click', () => this.pause(true));
    $('#btn-resume').addEventListener('click', () => this.pause(false));
    $('#btn-subs').addEventListener('click', () => this.openSubs());
    $('#btn-subs-done').addEventListener('click', () => this.show(this.subsReturn || 'pause'));
    $('#btn-subs').addEventListener('click', () => { this.subsReturn = 'pause'; });
    $('#btn-replay').addEventListener('click', () => this.replayLast());
    $('#replay').addEventListener('pointerdown', () => { if (performance.now() - (this.rp?.at || 0) > 600) this.endReplay(); }); // short grace: a held thumb doesn't skip it
    $('#btn-half-go').addEventListener('click', () => this.endHalftime());
    $('#btn-half-subs').addEventListener('click', () => { this.subsReturn = 'half'; this.openSubs(); });
    $('#btn-cam').addEventListener('click', () => { const order = ['tv', 'broadcast', 'behind'], m = order[(order.indexOf(this.save.settings.camera) + 1) % order.length]; this.save.settings.camera = m; this.view?.setCamera(m); this.persist(); this.camLabel(); });
    $('#btn-quit').addEventListener('click', () => this.leave());
    $('#btn-era').addEventListener('click', () => { this.sfx.play('ui'); this.openEra(); });
    $('#btn-cr-go').addEventListener('click', () => this.startCareer());
    $('#btn-cr-rand').addEventListener('click', () => { this.randomSpec(); this.renderCreator(); });
    $('#btn-again').addEventListener('click', () => this.rematch());
    $('#btn-menu').addEventListener('click', () => this.leave());
    $('#btn-intro-go').addEventListener('click', () => this.tipOff());
    $('#btn-lineup-home').addEventListener('click', () => this.openLineup('home'));
    $('#btn-lineup-away').addEventListener('click', () => this.openLineup('away'));
    $('#btn-lineup-done').addEventListener('click', () => this.show('exhibition'));
    $('#btn-card-close').addEventListener('click', () => { $('#card').hidden = true; });
    $('#btn-newleague').addEventListener('click', () => {
      if (!confirm('Generate a brand-new league of 20 teams? Saved lineups will be reset.')) return;
      this.save.leagueSeed = (Math.random() * 1e9) | 0; this.save.lineups = {}; this.persist();
      this.teams = generateTeams(this.save.leagueSeed); this.renderExhibition();
    });
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') { if (this.mode === 'game') this.pause(true); else if (this.mode === 'pause') this.pause(false); }
      if (e.code === 'KeyC' && this.mode === 'game') $('#btn-cam').click();
    });
  }

  humanSides() { return !this.game ? [] : this.game.sides.filter((s) => s.human).map((s) => s.i); }
  camLabel() { $('#btn-cam').textContent = 'Camera: ' + ({ tv: 'TV close', broadcast: 'Broadcast wide', behind: 'Behind the play' }[this.save.settings.camera] || 'TV close'); }

  // ---------------------------------------------------------------- exhibition setup
  teamOvr(t) { const lu = this.lineupOf(t, 5); return Math.round(lu.reduce((s, k) => s + t.players[k].ovr, 0) / lu.length); }
  // the 20 league teams plus your crew (built from your cards)
  allTeams() { return [...this.teams, crewTeam(this.save)]; }
  lineupOf(t, n) {
    const saved = this.save.lineups[t.id];
    if (t.id === 'crew' && !(saved && saved.length >= n && saved.every((k) => k < t.players.length))) return bestLineup(t, n);
    if (saved && saved.length >= n) return saved.slice(0, n);
    return t.players.map((_, k) => k).slice(0, n);
  }

  renderExhibition() {
    const ex = this.ex, T = this.allTeams(), C = ex.custom;
    const card = (t, i, which) => `<button class="tcard${ex[which] === i ? ' sel' : ''}${t.id === 'crew' ? ' crewteam' : ''}" data-w="${which}" data-i="${i}" style="--c:${t.color};--c2:${t.color2}"><i></i><b>${esc(t.name)}</b><small>OVR ${this.teamOvr(t)} · ${t.id === 'crew' ? 'Your crew' : IDENTITIES[t.identity].name}</small></button>`;
    $('#ex-home').innerHTML = T.map((t, i) => card(t, i, 'home')).join('');
    $('#ex-away').innerHTML = T.map((t, i) => card(t, i, 'away')).join('');
    const chips = (id, opts, cur, key) => { $(id).innerHTML = opts.map(([v, n]) => `<button class="chip${String(cur) === String(v) ? ' sel' : ''}" data-k="${key}" data-v="${v}">${n}</button>`).join(''); };
    const pads = Input.pads().length;
    chips('#ex-players', [['solo', '1 Player'], ['versus', '2P Versus'], ['coop', '2P Co-op']], ex.players, 'players');
    $('#ex-pads').textContent = ex.players === 'solo' ? '' : pads >= 2 ? `${pads} controllers connected ✓` : pads === 1 ? 'Player 2 needs a second controller (player 1 can use touch/keyboard + controller 1).' : 'Connect two Bluetooth controllers (P1 can also use touch or keyboard).';
    $('#ex-ctrl-row').hidden = ex.players !== 'solo';
    chips('#ex-format', [[5, '5v5'], [3, '3v3'], [1, '1v1']], ex.format, 'format');
    chips('#ex-rules', [['pro', 'Pro'], ['college', 'College'], ['highschool', 'High School']], ex.rules, 'rules');
    chips('#ex-min', [[1, '1 min'], [2, '2'], [3, '3'], [5, '5'], [8, '8'], [12, '12']], this.save.settings.minutes, 'minutes');
    chips('#ex-diff', DIFFICULTY_KEYS.map((k) => [k, DIFFICULTY[k].name]), this.save.settings.difficulty, 'difficulty');
    chips('#ex-ctrl', [['home', 'Play Home'], ['away', 'Play Away'], ['manage', 'Manage Home (watch + boosts)'], ['watch', 'Watch CPU vs CPU']], ex.control, 'control');
    // custom rules
    chips('#cr-shot', [['on', 'On'], ['off', 'Off']], C.shotClock, 'c.shotClock');
    chips('#cr-fouls', [['rules', 'By rules'], ['off', 'No foul-outs']], C.fouls, 'c.fouls');
    chips('#cr-ot', [['rules', 'By rules'], [2, '2 min'], [3, '3 min']], C.ot, 'c.ot');
    chips('#cr-target', [[11, '11'], [15, '15'], [21, '21']], C.target, 'c.target');
    chips('#cr-scoring', [['street', "1s & 2s"], ['league', "2s & 3s"]], C.scoring, 'c.scoring');
    chips('#cr-mitt', [['off', 'Off'], ['on', 'On']], C.mitt, 'c.mitt');
    $('#cr-league').hidden = ex.format !== 5; $('#cr-street').hidden = ex.format === 5;
    $('#ex-rules-row').hidden = ex.format !== 5;
    const per = RULESETS[ex.rules].periods === 2 ? 'halves' : 'quarters';
    $('#ex-min-label').textContent = `Length of ${per} (real minutes)`;
    for (const b of $$('#exhibition .tcard')) b.onclick = () => { ex[b.dataset.w] = +b.dataset.i; this.sfx.play('ui'); this.renderExhibition(); };
    for (const b of $$('#exhibition .chip[data-k]')) b.onclick = () => {
      const k = b.dataset.k, v = b.dataset.v;
      if (k.startsWith('c.')) C[k.slice(2)] = isNaN(+v) ? v : +v;
      else if (k === 'minutes' || k === 'difficulty') { this.save.settings[k] = k === 'minutes' ? +v : v; this.persist(); }
      else ex[k] = k === 'format' ? +v : v;
      this.sfx.play('ui'); this.renderExhibition();
    };
    $('#btn-random').onclick = () => { ex.home = Math.floor(Math.random() * 20); do ex.away = Math.floor(Math.random() * 20); while (ex.away === ex.home); this.renderExhibition(); };
    $('#ex-deck').innerHTML = this.deckIds().length ? 'Boost deck: ' + this.deckIds().map((id) => BOOSTS[id].icon + ' ' + BOOSTS[id].name).join(' · ') : 'No boost cards equipped (Team Management)';
    this.renderRoster();
  }

  renderRoster() {
    const t = this.allTeams()[this.ex.home], lu = this.lineupOf(t, 5);
    $('#ex-roster').innerHTML = `<h3>${esc(t.name)} roster <small>(tap a player for ratings)</small></h3>${this.rosterTable(t, lu)}`;
    this.bindCards($('#ex-roster'), t);
  }

  rosterTable(t, lu, pick = false) {
    return `<table class="roster"><tr>${pick ? '<th></th>' : ''}<th>#</th><th>Name</th><th>Pos</th><th>Ht</th><th>OVR</th><th>Style</th></tr>${t.players.map((p, k) => `<tr class="${lu.includes(k) ? 'starter' : ''}" data-k="${k}">${pick ? `<td><button class="chk${lu.includes(k) ? ' on' : ''}" data-pick="${k}">${lu.includes(k) ? '★' : '+'}</button></td>` : ''}<td>${p.number}</td><td><a data-card="${k}">${esc(p.name)}</a></td><td>${p.pos}${p.utility ? '*' : ''}</td><td>${ft(p.height)}</td><td><b>${p.ovr}</b></td><td>${PLAYSTYLES[p.style].name}</td></tr>`).join('')}</table><small>★ / bold = starters · * utility player</small>`;
  }

  bindCards(root, t) { for (const a of $$('[data-card]', root)) a.onclick = (e) => { e.stopPropagation(); this.playerCard(t.players[+a.dataset.card], t); }; }

  playerCard(p, t) {
    const bar = (k) => `<div class="attr"><span>${ATTR_NAMES[k]}</span><i><b style="width:${((p.a[k] - 25) / 74) * 100}%;background:${p.a[k] >= 80 ? '#3dff7a' : p.a[k] >= 65 ? '#ffd166' : '#ff7a5a'}"></b></i><em>${p.a[k]}</em></div>`;
    $('#card-body').innerHTML = `<div class="cardhead" style="--c:${t.color};--c2:${t.color2}"><span class="num">${p.number}</span><div><h2>${esc(p.name)}</h2><p>${esc(t.name)} · ${p.pos}${p.utility ? ' (utility)' : ''} · ${ft(p.height)} · ${p.weight} kg · wingspan ${ft(p.wingspan)} · ${p.hand === 'L' ? 'left' : 'right'}-handed</p><p><b>OVR ${p.ovr}</b> · ${PLAYSTYLES[p.style].name} — <em>${PLAYSTYLES[p.style].perk}</em></p></div></div>
      <div class="attrs">${Object.entries(ATTRS).map(([g, ks]) => `<div><h3>${g}</h3>${ks.map(bar).join('')}</div>`).join('')}</div>`;
    $('#card').hidden = false;
  }

  openLineup(which) {
    const t = this.allTeams()[this.ex[which]], n = this.ex.format === 1 ? 1 : this.ex.format;
    this.lineupTeam = t; this.lineupN = n;
    const draw = () => {
      const lu = this.lineupOf(t, n);
      $('#lineup-title').textContent = `${t.name}: pick ${n} starter${n > 1 ? 's' : ''}`;
      $('#lineup-body').innerHTML = this.rosterTable(t, lu, true);
      this.bindCards($('#lineup-body'), t);
      for (const b of $$('[data-pick]', $('#lineup-body'))) b.onclick = () => {
        const k = +b.dataset.pick; let cur = this.lineupOf(t, n);
        if (cur.includes(k)) { if (cur.length <= 1) return; cur = cur.filter((x) => x !== k); }
        else {
          // a new starter replaces the current starter at the same position (else the last one)
          if (cur.length >= n) { const same = cur.findIndex((i) => t.players[i].pos === t.players[k].pos); cur.splice(same >= 0 ? same : cur.length - 1, 1); }
          cur = [...cur, k];
        }
        // pad with bench players so a lineup is always full
        const bench = t.players.map((_, i) => i).filter((i) => !cur.includes(i));
        this.save.lineups[t.id] = [...cur, ...bench]; this.persist(); this.sfx.play('ui'); draw();
      };
    };
    draw();
    this.show('lineup');
  }

  // ---------------------------------------------------------------- game
  buildRules() {
    const ex = this.ex, C = ex.custom;
    let r;
    if (ex.format === 5) {
      r = makeRules(ex.rules, { periodMinutes: this.save.settings.minutes });
      if (C.ot !== 'rules') r.otMinutes = +C.ot;
    } else {
      r = makeRules('street', { teamSize: ex.format, winScore: C.target, scoring: C.scoring === 'street' ? [1, 2] : [2, 3], makeItTakeIt: C.mitt === 'on' });
    }
    if (C.shotClock === 'off') { r.shotClock = 9999; r.offRebReset = 9999; }
    if (C.fouls === 'off') r.foulLimit = 99;
    return r;
  }

  startExhibition() {
    this.endGame(true);
    const ex = this.ex;
    const T = this.allTeams(), home = T[ex.home], away = T[ex.away === ex.home ? (ex.home + 1) % T.length : ex.away];
    const n = ex.format;
    const side = (t) => ({ ...t, players: n === 1 ? [t.players[this.lineupOf(t, 1)[0]]] : t.players, lineup: n === 1 ? [0] : this.lineupOf(t, n) });
    let humans = [], controllers = {};
    if (ex.players === 'versus') humans = [0, 1];
    else if (ex.players === 'coop') { humans = [0]; controllers = { 0: 2 }; }
    else humans = ex.control === 'home' ? [0] : ex.control === 'away' ? [1] : [];
    const watch = ex.players === 'solo' && ex.control === 'watch';
    this.ctx = { mode: 'exhibition', side: ex.players === 'solo' && ex.control === 'away' ? 1 : 0, manage: ex.players === 'solo' && ex.control === 'manage', watch, difficulty: this.save.settings.difficulty };
    this.launch([side(home), side(away)], this.buildRules(), { humans, controllers, venue: 'arena' });
    if (watch) { this.game.sides[0].deck = []; this.renderTray(); } // nobody to play the cards
    this.intro(home, away);
  }

  // pregame: both starting fives over a slow orbit of the court
  intro(home, away) {
    const g = this.game;
    const five = (s) => `<div class="five" style="--c:${g.sides[s].color};--c2:${g.sides[s].color2}"><h3>${esc(g.sides[s].name)} <small>${(s ? away : home).id === 'crew' ? 'Your crew' : (s ? away : home).street ? 'Street crew' : IDENTITIES[(s ? away : home).identity].name}</small></h3>${g.onCourt(s).map((pl, k) => `<div class="pcard" style="animation-delay:${0.15 * k + s * 0.08}s"><span class="num">${pl.p.number}</span><b>${esc(pl.p.name)}</b><small>${pl.p.pos} · ${ft(pl.p.height)} · OVR ${pl.p.ovr}</small><em>${PLAYSTYLES[pl.p.style].name}</em></div>`).join('')}</div>`;
    $('#intro-body').innerHTML = five(0) + `<div class="vs">VS</div>` + five(1);
    this.view.setCamera('intro');
    this.show('intro');
    this.sfx.play('cheer');
    clearTimeout(this.introT);
    this.introT = setTimeout(() => { if (this.mode === 'intro') this.tipOff(); }, TEST ? 999999 : 9000);
  }

  tipOff() {
    if (!this.game) return;
    this.view.setCamera(this.save.settings.camera);
    this.show('game');
    this.banner('TIP OFF', 1.2);
    this.sfx.play('whistle');
  }

  endGame(silent) {
    clearTimeout(this.introT); clearTimeout(this.halfT);
    this.queue = []; this.rp = null; this.rec = null; this.comm = null;
    if (this.view) { this.view.dispose(); this.view = null; }
    this.game = null;
    if (!silent) this.show('menu');
  }
  // back out of a game to where it was started from
  leave() {
    const mode = this.ctx?.mode;
    if (mode === 'era') return this.leaveEra();
    this.endGame(true);
    if (mode === 'cup') this.renderBracket(); else this.show(mode === 'street' ? 'street' : mode === 'exhibition' ? 'exhibition' : 'menu');
  }
  rematch() {
    const ctx = this.ctx;
    if (ctx?.mode === 'cup' || ctx?.mode === 'era') return this.leave();
    if (ctx?.mode === 'street') return this.startStreet(ctx.opts);
    this.startExhibition();
  }

  pause(on) {
    if (on && this.mode === 'game') this.show('pause');
    else if (!on && this.mode === 'subs' && this.subsReturn === 'half') this.show('half'); // subs opened at halftime go back there
    else if (!on && (this.mode === 'pause' || this.mode === 'subs')) { this.show('game'); this.last = performance.now(); }
  }

  // ---------------------------------------------------------------- substitutions
  openSubs() {
    const g = this.game; if (!g) return;
    const sides = this.humanSides().length ? this.humanSides() : [0];
    this.subSide = this.subSide != null && sides.includes(this.subSide) ? this.subSide : sides[0];
    this.subPick = null;
    const draw = () => {
      const s = g.sides[this.subSide];
      const row = (pl, court) => `<button class="subrow${this.subPick === pl.id ? ' sel' : ''}${pl.out ? ' out' : ''}" data-id="${pl.id}" data-court="${court ? 1 : 0}" ${pl.out ? 'disabled' : ''}><span class="num">${pl.p.number}</span><b>${esc(pl.p.name)}</b><small>${pl.p.pos} · OVR ${pl.p.ovr}</small><i class="energy"><em style="width:${pl.stamina * 100}%"></em></i><small>${pl.stats.pts} pts · ${pl.fouls} PF${pl.out ? ' · OUT' : ''}</small></button>`;
      const on = s.onCourt.map((id) => g.ps[id]), bench = s.roster.map((id) => g.ps[id]).filter((p) => !p.onCourt);
      $('#subs-tabs').innerHTML = sides.length > 1 ? sides.map((i) => `<button class="chip${i === this.subSide ? ' sel' : ''}" data-side="${i}">${esc(g.sides[i].name)}</button>`).join('') : `<b>${esc(s.name)}</b>`;
      $('#subs-court').innerHTML = on.map((p) => row(p, true)).join('');
      $('#subs-bench').innerHTML = bench.length ? bench.map((p) => row(p, false)).join('') : '<p class="dim">No bench in this format.</p>';
      $('#subs-auto').checked = this.save.settings.autoSubs;
      for (const b of $$('#subs-tabs [data-side]')) b.onclick = () => { this.subSide = +b.dataset.side; this.subPick = null; draw(); };
      for (const b of $$('#subs .subrow')) b.onclick = () => {
        const id = +b.dataset.id, court = b.dataset.court === '1';
        const pick = this.subPick != null ? g.ps[this.subPick] : null;
        if (pick && pick.onCourt !== court) { // one from the court, one from the bench: swap
          const outId = court ? id : pick.id, inId = court ? pick.id : id;
          if (g.substitute(this.subSide, outId, inId)) { this.sfx.play('whistle'); this.subPick = null; }
        } else this.subPick = this.subPick === id ? null : id;
        draw();
      };
    };
    $('#subs-auto').onchange = (e) => { this.save.settings.autoSubs = e.target.checked; this.persist(); g.autoSubsOff = this.autoSubsOffSides(); };
    draw();
    this.show('subs');
  }
  autoSubsOffSides() { return this.save.settings.autoSubs ? [] : this.humanSides(); }

  banner(text, secs = 1.4) { const el = $('#banner'); el.textContent = text; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); clearTimeout(this.bt); this.bt = setTimeout(() => el.classList.remove('on'), secs * 1000); }
  pop(text) { const el = $('#pop'); el.textContent = text; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }

  handleEvents() {
    const g = this.game;
    for (const e of g.events) {
      const pl = e.who != null ? g.ps[e.who] : null;
      const line = this.comm?.line(e);
      if (line && this.save.settings.commentary !== false) this.caption(line.text, line.big);
      if (line) this.view.setInfo({ ...this.view.info, caption: line.text });
      this.highlight(e);
      this.view.fx(e);
      switch (e.t) {
        case 'score':
          this.view.swish(e.side, e.kind.includes('Dunk')); this.view.cheer(e.pts >= 3 || e.kind.includes('Dunk') ? 1 : 0.6); this.sfx.play('swish'); this.sfx.play(e.pts >= 3 || e.kind.includes('Dunk') ? 'big' : 'cheer');
          this.pop(e.oop ? 'ALLEY-OOP!' : e.kind.includes('Dunk') ? 'SLAM!' : e.three ? `${pl.p.name.split(' ')[1]} FROM DEEP!` : `+${e.pts} ${pl.p.name.split(' ')[1]}`);
          this.trashTalk(e.side);
          break;
        case 'miss': this.sfx.play('rim'); break;
        case 'block': this.sfx.play('board'); this.view.cheer(0.9); this.pop('REJECTED!'); break;
        case 'steal': this.pop('STEAL!'); break;
        case 'shook': this.pop('ANKLES!'); break;
        case 'move': if (e.chosen && g.ctrlOf(g.ps[e.who]) >= 0) this.pop(SKILL_MOVES[e.kind].name); break;
        case 'foul': this.sfx.play('whistle'); this.pop(e.shooting ? 'SHOOTING FOUL' : 'FOUL'); break;
        case 'fouledOut': this.pop(`${pl.p.name} fouled out`); break;
        case 'sub': if (g.sides[e.side].human) this.pop(`SUB: ${g.ps[e.in].p.name.split(' ')[1]} in`); break;
        case 'shotClock': this.sfx.play('buzzer'); this.pop('SHOT CLOCK'); break;
        case 'outOfBounds': this.sfx.play('whistle'); break;
        case 'turnover': if (e.why === 'out of bounds' || e.why === 'not cleared') this.pop(e.why === 'not cleared' ? 'TAKE IT BACK!' : 'OUT OF BOUNDS'); break;
        case 'periodEnd': {
          this.sfx.play('buzzer');
          const r = g.rules;
          if (g.clock !== Infinity && r.periods >= 2 && e.period === r.periods / 2) this.enqueue({ k: 'half', wait: 1.4 });
          break;
        }
        case 'period': if (!this.queue?.some((q) => q.k === 'half')) this.banner(e.ot ? 'OVERTIME' : g.period === Math.floor(g.rules.periods / 2) + 1 ? 'SECOND HALF' : `PERIOD ${g.period}`, 1.8); break;
        case 'final': this.sfx.play('buzzer'); this.enqueue({ k: 'results', wait: 1.6 }); break;
        case 'boost': { const B = BOOSTS[e.id]; this.banner(`${B.icon} ${g.sides[e.side].abbr}: ${B.name.toUpperCase()}`, 1.6); this.sfx.play('big'); this.view.cheer(0.8); this.updateTray(); break; }
        case 'bust': this.pop(`BUST! ${g.sides[e.side].abbr} back to ${g.rules.bustTo}`); break;
      }
    }
    g.events.length = 0;
  }

  inputsFor(g) {
    const yaw = this.view.camYaw, ex = this.ex, inputs = {};
    const h = g.holder();
    const off = (side) => g.poss === side && (!h || h.side === side);
    if (ex.players === 'versus') { inputs[0] = this.input.read(yaw, 0, off(0)); inputs[1] = this.input.read(yaw, 1, off(1)); }
    else if (ex.players === 'coop') inputs[0] = [this.input.read(yaw, 0, off(0)), this.input.read(yaw, 1, off(0))];
    else for (const s of this.humanSides()) inputs[s] = this.input.read(yaw, 0, off(s));
    return inputs;
  }

  stepGame(dt) {
    const g = this.game;
    this.acc += dt;
    let n = 0;
    g.autoSubsOff = this.autoSubsOffSides();
    if (!this.rec || this.rec.g !== g) { this.rec = new Recorder(g); this.comm = new Commentator(g); this.queue = []; this.lastReplayT = -99; this.lastHL = null; }
    while (this.acc >= DT && n < 5) {
      this.acc -= DT; n++;
      g.step(this.inputsFor(g));
      this.rec.record();
      this.handleEvents();
      if (!this.game) return;
      if (this.mode !== 'game') { this.acc = 0; break; }
      if (g.ball.state === 'held' && g.tick % 22 === 0 && !g.ps[g.ball.owner].act) this.sfx.play('dribble');
    }
    if (n === 5) this.acc = 0;
    if (this.mode !== 'game') return;
    this.view.update(dt);
    this.hud();
    this.runQueue(dt);
  }

  // ---------------------------------------------------------------- presentation: captions, replays, halftime
  caption(text, big) {
    if (innerWidth < 1000 && text.length > 70) { // small screens: whole sentences only, about two lines
      const parts = text.split(/(?<=[.!?])\s+/); let t = parts[0];
      for (const x of parts.slice(1)) { if ((t + ' ' + x).length > 70) break; t += ' ' + x; }
      text = t;
    }
    const el = $('#cap'); el.textContent = text; el.classList.toggle('big', !!big);
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }
  enqueue(item) {
    if (item.k === 'replay') { this.queue = this.queue.filter((q) => q.k !== 'replay'); this.queue.unshift(item); }
    else this.queue.push(item);
  }
  runQueue(dt) {
    const q = this.queue?.[0], g = this.game; if (!q || this.mode !== 'game') return;
    q.wait -= dt; if (q.wait > 0) return;
    if (q.k === 'replay' && !g.over && g.phase !== 'dead') { // never cut away from a live ball: wait for the next dead ball
      if (!this.rec.covers(q.tick, 2.6) || g.tick - q.tick > 60 * 8) this.queue.shift(); // too late now: drop it
      return;
    }
    this.queue.shift();
    if (q.k === 'results') this.showResults();
    else if (q.k === 'half') this.showHalftime();
    else if (q.k === 'replay') this.startReplay(q, 'game');
  }
  replaysOn() {
    if (this.save.settings.replays === false || (TEST && !this.forceReplays)) return false;
    return !(this.ctx?.mode === 'exhibition' && this.ex.players === 'versus'); // two players mid-duel: never interrupt
  }
  // remember the latest big play; queue an automatic replay now and then
  highlight(e) {
    const g = this.game;
    let hl = null;
    if (e.t === 'score' && (e.kind.includes('Dunk') || e.three || e.buzzer)) hl = { id: e.who, hx: g.hoopX(e.side), side: e.side, score: true, buzzer: !!e.buzzer, label: e.buzzer ? 'BUZZER BEATER' : e.oop ? 'ALLEY-OOP' : e.kind.includes('Dunk') ? 'SLAM' : 'FROM DEEP' };
    else if (e.t === 'block') hl = { id: e.who, hx: g.hoopX(g.ps[e.on].side), label: 'REJECTED' };
    else if (e.t === 'shook') hl = { id: e.by, hx: g.hoopX(g.ps[e.by].side), label: 'ANKLE BREAKER' };
    if (!hl) return;
    hl.tick = e.tick; this.lastHL = hl;
    if (this.replaysOn() && (hl.buzzer || g.time - this.lastReplayT > 40)) { this.lastReplayT = g.time; this.enqueue({ k: 'replay', wait: 1.0, ...hl }); }
  }
  // pause menu: the last big play if it is still in the buffer, otherwise the last few seconds
  replayLast() {
    const g = this.game; if (!g || !this.rec) return;
    const hl = this.lastHL && this.rec.covers(this.lastHL.tick, 2.6) ? this.lastHL : { id: g.holder()?.id ?? g.ps.find((p) => p.onCourt).id, hx: g.hoopX(g.poss ?? 0), tick: g.tick, label: 'INSTANT REPLAY', back: 5, after: 0 };
    this.startReplay(hl, 'pause');
  }
  startReplay(q, ret) {
    const frames = this.rec?.clip(q.tick, q.back || 2.6, q.after ?? 2.0) || [];
    if (frames.length < 30 || !this.view) return;
    this.rp = { frames, i: 0, q, ret, swished: false, at: performance.now() };
    this.view.replayFocus(q.id, q.hx); this.view.setCamera('replay');
    $('#rp-label').textContent = q.label || 'INSTANT REPLAY';
    for (const id of ['#banner', '#pop', '#cap']) $(id).classList.remove('on');
    this.show('replay');
    this.input.show(false);
  }
  stepReplay(dt) {
    const rp = this.rp, g = this.game; if (!rp || !g) return;
    rp.i += dt * 60 * 0.5; // half speed
    const f = rp.frames[Math.floor(rp.i)];
    if (!f) { this.endReplay(); return; }
    if (rp.q.score && !rp.swished && f.tick >= rp.q.tick) { rp.swished = true; this.view.swish(rp.q.side, rp.q.label === 'SLAM'); if (rp.q.label === 'SLAM') this.view.vfx.shake(0.5); this.sfx.play('swish'); this.sfx.play('big'); this.view.cheer(1); }
    this.view.update(dt, replayGame(g, f));
  }
  endReplay() {
    if (this.mode !== 'replay' || !this.rp) return;
    const ret = this.rp.ret; this.rp = null;
    this.view?.setCamera(this.save.settings.camera);
    this.show(ret); this.last = performance.now(); this.acc = 0;
  }

  showHalftime() {
    const g = this.game; if (!g) return;
    const [a, b] = g.sides, A = g.teamStats(0), B = g.teamStats(1);
    const pct = (m, x) => (x ? Math.round((m / x) * 100) + '%' : '—');
    const rows = [['Field goals', `${A.fgm}-${A.fga} (${pct(A.fgm, A.fga)})`, `${B.fgm}-${B.fga} (${pct(B.fgm, B.fga)})`], ['Threes', `${A.tpm}-${A.tpa}`, `${B.tpm}-${B.tpa}`], ['Free throws', `${A.ftm}-${A.fta}`, `${B.ftm}-${B.fta}`],
      ['Rebounds', A.oreb + A.dreb, B.oreb + B.dreb], ['Assists', A.ast, B.ast], ['Steals', A.stl, B.stl], ['Blocks', A.blk, B.blk], ['Turnovers', A.tov, B.tov]];
    const leader = (side) => {
      const ps = g.sides[side].roster.map((id) => g.ps[id]).filter((p) => p.stats.sec > 0);
      const top = (k, f) => ps.slice().sort((x, y) => f(y) - f(x))[0];
      const P = top('pts', (p) => p.stats.pts), Rb = top('reb', (p) => p.stats.oreb + p.stats.dreb), As = top('ast', (p) => p.stats.ast);
      return `<div class="hl-lead" style="--c:${g.sides[side].color}"><h3>${esc(g.sides[side].name)}</h3>${P ? `<p><b>${P.stats.pts}</b> PTS ${esc(lastName(P.p.name))}</p>` : ''}${Rb ? `<p><b>${Rb.stats.oreb + Rb.stats.dreb}</b> REB ${esc(lastName(Rb.p.name))}</p>` : ''}${As ? `<p><b>${As.stats.ast}</b> AST ${esc(lastName(As.p.name))}</p>` : ''}</div>`;
    };
    const lead = a.score === b.score ? 'All square at the break.' : `${esc((a.score > b.score ? a : b).name)} lead by ${Math.abs(a.score - b.score)}.`;
    $('#half-body').innerHTML = `<div class="final"><span style="--c:${a.color}">${esc(a.name)} <b>${a.score}</b></span><span style="--c:${b.color}"><b>${b.score}</b> ${esc(b.name)}</span></div><p class="dim center">${lead}</p>
      <div class="half-grid">${leader(0)}<table class="cmp"><tr><th>${esc(a.abbr)}</th><th></th><th>${esc(b.abbr)}</th></tr>${rows.map(([k, x, y]) => `<tr><td>${x}</td><th>${k}</th><td>${y}</td></tr>`).join('')}</table>${leader(1)}</div>`;
    $('#btn-half-subs').hidden = !this.humanSides().length;
    this.view.setCamera('intro');
    for (const id of ['#banner', '#pop', '#cap']) $(id).classList.remove('on');
    this.show('half');
    this.sfx.play('cheer');
    clearTimeout(this.halfT);
    if (!this.humanSides().length && !TEST) this.halfT = setTimeout(() => this.endHalftime(), 8000);
  }
  endHalftime() {
    clearTimeout(this.halfT);
    if (!this.game || !['half', 'subs'].includes(this.mode)) return;
    this.view.setCamera(this.save.settings.camera);
    this.subsReturn = null;
    this.show('game'); this.banner('SECOND HALF', 1.6); this.sfx.play('whistle');
    this.last = performance.now(); this.acc = 0;
  }

  hud() {
    const g = this.game, [a, b] = g.sides;
    $('#hud-sa').textContent = a.score; $('#hud-sb').textContent = b.score;
    const ffa = $('#hud-ffa'); ffa.hidden = !g.ffa;
    if (g.ffa) ffa.innerHTML = g.sides.slice().sort((x, y) => y.score - x.score).map((s) => `<span class="${s.i === this.ctx.side ? 'me' : ''}${g.poss === s.i ? ' ball' : ''}" style="--c:${s.color}">${esc(s.abbr)} <b>${s.score}</b></span>`).join('');
    if (g.tick % 6 === 0) this.updateTray();
    const timed = g.clock !== Infinity;
    const m = Math.floor(g.clock / 60), s = Math.floor(g.clock % 60), tenth = Math.floor((g.clock % 1) * 10);
    $('#hud-clock').textContent = timed ? (g.clock < 60 ? `${s}.${tenth}` : `${m}:${String(s).padStart(2, '0')}`) : `to ${g.rules.winScore}`;
    const per = g.rules.periods === 2 ? ['1st', '2nd'][g.period - 1] || 'OT' : ['Q1', 'Q2', 'Q3', 'Q4'][g.period - 1] || 'OT';
    $('#hud-per').textContent = timed ? per : g.rules.scoring.join('s & ') + 's';
    if (g.tick % 30 === 0) this.view.setInfo({ ...this.view.info, clock: timed ? `${per}  ${m}:${String(s).padStart(2, '0')}` : '' });
    $('#hud-shot').textContent = g.rules.shotClock > 999 ? '—' : Math.max(0, Math.ceil(g.shotClock));
    $('#hud-shot').classList.toggle('low', g.shotClock < 5);
    $('#hud-poss-a').classList.toggle('on', g.poss === 0); $('#hud-poss-b').classList.toggle('on', g.poss === 1);
    $('#hud-fouls').textContent = g.rules.teamFouls === 'none' ? '' : `Fouls ${a.teamFouls} · ${b.teamFouls}${a.teamFouls >= g.rules.bonusAt ? ' (B away)' : ''}${b.teamFouls >= g.rules.bonusAt ? ' (B home)' : ''}`;
    // shot meter for the main human shooter
    const hsIdx = this.humanSides()[0], hs = hsIdx != null ? g.sides[hsIdx] : null, cp = hs && g.ps[hs.ctrl];
    const meter = $('#meter');
    const shooter = g.ps.find((pl) => pl.act?.type === 'jumper' && g.ctrlOf(pl) >= 0);
    if (shooter) {
      meter.hidden = false;
      const fill = Math.min(1, shooter.act.t / (shooter.act.rel + 0.3));
      meter.querySelector('i').style.height = fill * 100 + '%';
      meter.querySelector('b').style.bottom = (shooter.act.rel / (shooter.act.rel + 0.3)) * 100 + '%';
      const p = new THREE.Vector3(shooter.x, shooter.p.height + 0.6, shooter.z).project(this.view.camera);
      meter.style.left = ((p.x + 1) / 2) * 100 + '%'; meter.style.top = ((1 - p.y) / 2) * 100 + '%';
    } else meter.hidden = true;
    const h = g.holder();
    this.input.setOffense(hsIdx != null && g.poss === hsIdx && (!h || h.side === hsIdx));
    // teammate icons (not in 1v1 / 21): offense shows the others to pass to, defense shows all five to switch to
    if (hsIdx != null && !g.ffa && g.tick % 3 === 0) {
      const S = g.sides[hsIdx], off = this.input.off;
      const team = g.onCourt(hsIdx).filter((q) => !off || q.id !== S.ctrl);
      this.input.setMates(team.length && S.nh <= 1 ? team.map((q) => ({ id: q.id, pos: q.p.pos, num: q.p.number, color: S.color, ball: g.ball.owner === q.id, me: q.id === S.ctrl })) : []);
    } else if (g.tick % 3 === 0) this.input.setMates([]);
    $('#hud-ctrl').textContent = cp ? `P1: ${cp.p.name} · ${cp.p.pos} · ${Math.round(cp.stamina * 100)}% energy` : '';
  }

  showResults() {
    const g = this.game; if (!g) return;
    const [a, b] = g.sides;
    $('#res-reward').innerHTML = this.ctx.watch ? '' : this.ctx.mode === 'era' ? this.finishEraGame() : this.applyRewards();
    if (this.ctx.mode === 'cup') this.cupResult();
    $('#btn-again').textContent = this.ctx.mode === 'cup' ? 'Back to the bracket' : this.ctx.mode === 'era' ? 'Continue career' : 'Rematch';
    $('#btn-menu').textContent = this.ctx.mode === 'cup' ? 'Bracket' : this.ctx.mode === 'street' ? 'Streetball' : this.ctx.mode === 'era' ? 'Career hub' : 'Exhibition';
    if (g.ffa) {
      const w = g.sides[g.winner];
      $('#res-score').innerHTML = `<span style="--c:${w.color}">${esc(w.name)} wins the 21 <b>${w.score}</b></span>`;
      $('#res-pog').innerHTML = ''; $('#res-box').innerHTML = this.ffaTable();
      this.show('results'); return;
    }
    $('#res-score').innerHTML = `<span style="--c:${a.color}">${esc(a.name)} <b>${a.score}</b></span><span style="--c:${b.color}"><b>${b.score}</b> ${esc(b.name)}</span>`;
    // player of the game
    const best = g.ps.filter((p) => p.stats.sec > 0).map((p) => ({ p, v: p.stats.pts + 1.2 * (p.stats.oreb + p.stats.dreb) + 1.5 * p.stats.ast + 2 * (p.stats.stl + p.stats.blk) - p.stats.tov + (p.side === g.winner ? 5 : 0) })).sort((x, y) => y.v - x.v)[0];
    $('#res-pog').innerHTML = best ? `Player of the game: <b>${esc(best.p.p.name)}</b> — ${best.p.stats.pts} pts, ${best.p.stats.oreb + best.p.stats.dreb} reb, ${best.p.stats.ast} ast` : '';
    const table = (s) => {
      const rows = g.boxScore(s).filter((r) => r.sec > 0 || r.pts);
      const T = g.teamStats(s), pct = (m, a) => (a ? Math.round((m / a) * 100) + '%' : '—');
      return `<h3>${esc(g.sides[s].name)}</h3><table class="box"><tr><th>Player</th><th>MIN</th><th>PTS</th><th>FG</th><th>3P</th><th>FT</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>TO</th><th>PF</th></tr>${rows.map((r) => `<tr><td>${esc(r.name)} <small>${r.pos}</small></td><td>${Math.round(r.sec / 60)}</td><td><b>${r.pts}</b></td><td>${r.fgm}-${r.fga}</td><td>${r.tpm}-${r.tpa}</td><td>${r.ftm}-${r.fta}</td><td>${r.oreb + r.dreb}</td><td>${r.ast}</td><td>${r.stl}</td><td>${r.blk}</td><td>${r.tov}</td><td>${r.pf}</td></tr>`).join('')}<tr class="tot"><td>Team</td><td></td><td><b>${T.pts}</b></td><td>${pct(T.fgm, T.fga)}</td><td>${pct(T.tpm, T.tpa)}</td><td>${pct(T.ftm, T.fta)}</td><td>${T.oreb + T.dreb}</td><td>${T.ast}</td><td>${T.stl}</td><td>${T.blk}</td><td>${T.tov}</td><td>${T.pf}</td></tr></table>`;
    };
    $('#res-box').innerHTML = table(0) + table(1);
    this.show('results');
  }

  renderSettings() {
    const s = this.save.settings;
    $('#set-vol').value = s.volume;
    $('#set-vol').oninput = (e) => { s.volume = +e.target.value; this.sfx.setVolume(s.volume); this.persist(); };
    $('#set-look').value = s.charStyle;
    $('#set-look').onchange = (e) => { s.charStyle = Athlete.style = e.target.value; this.portraits.cache.clear(); this.persist(); };
    $('#set-gfx').innerHTML = QUALITY_KEYS.map((k) => `<option value="${k}">${k === 'auto' ? 'Auto (adjusts to keep 60 fps)' : QUALITY[k].name}</option>`).join('');
    $('#set-gfx').value = s.gfx || 'auto';
    $('#set-gfx').onchange = (e) => { s.gfx = e.target.value; this.quality.set(s.gfx); this.applyQuality(); this.persist(); };
    $('#set-weather').value = s.weather || 'auto'; $('#set-weather').onchange = (e) => { s.weather = e.target.value; this.persist(); };
    $('#set-fps').checked = !!s.showFps; $('#set-fps').onchange = (e) => { s.showFps = e.target.checked; $('#fps').hidden = !s.showFps; this.persist(); };
    $('#set-comm').checked = s.commentary !== false; $('#set-comm').onchange = (e) => { s.commentary = e.target.checked; this.persist(); };
    $('#set-replay').checked = s.replays !== false; $('#set-replay').onchange = (e) => { s.replays = e.target.checked; this.persist(); };
  }

  loop(t) {
    const raw = (t - this.last) / 1000, dt = Math.min(0.05, raw); this.last = t;
    if (this.view && ['game', 'replay'].includes(this.mode) && this.quality.tick(raw)) this.applyQuality(); // Auto quality
    if (this.save.settings.showFps && this.quality.fps) $('#fps').textContent = `${Math.round(this.quality.fps)} fps · ${this.quality.q.name}`;
    this.frame(dt); requestAnimationFrame((tt) => this.loop(tt));
  }
  applyQuality() {
    const q = this.quality.q;
    applyRenderer(this.renderer, q); this.resize();
    this.view?.setQuality(q);
  }
  frame(dt) {
    if (this.game && this.mode === 'game') this.stepGame(dt);
    else if (this.mode === 'replay') this.stepReplay(dt);
    else if (this.view && (this.mode === 'intro' || this.mode === 'half')) this.view.update(dt);
    if (this.view && ['game', 'pause', 'results', 'intro', 'subs', 'replay', 'half'].includes(this.mode)) this.renderer.render(this.view.scene, this.view.camera);
    else { this.menuCam.position.set(0, 0, 5); this.renderer.render(this.menuScene, this.menuCam); }
  }
  stepFrame(dt = 1 / 60) { this.frame(dt); }
  testReplay() { const hl = this.lastHL; if (hl) this.startReplay(hl, 'game'); return !!hl; }
  get forceReplays() { return this._forceReplays; } set forceReplays(v) { this._forceReplays = v; } // test hook: auto replays under ?test
}

installMeta(App);
installEra(App);
try { window.app = new App(); } catch (e) { console.error(e); $('#nogl').hidden = false; }
