// The basketball engine: a deterministic 60 Hz simulation driven only by input
// structs (humans) and the CPU brain (sim/ai.js). One engine runs every mode:
// full-court team games, half-court streetball and 21 (3-5 one-player "sides").
//
// Ball states: held, shot, pass, loose, dead. A shot's result is decided the
// moment it is released (attributes, distance, contest, fatigue, timing), then
// the flight plays that result out. Possession and violations follow from it.
import { COURT } from './rules.js';
export let OOP_CHANCE = 0.3; // share of eligible lobs thrown as alley-oops
export function setOopChance(v) { OOP_CHANCE = v; }
import * as M from './model.js';
import { mulberry32 } from './rng.js';
import { think } from './ai.js';
import { BOOSTS, BOOST_COOLDOWN, cpuDeck } from './boosts.js';
import { ATTR_KEYS } from './players.js';

export const DT = 1 / 60;
const L2 = COURT.length / 2, W2 = COURT.width / 2;
const RAD = 0.42; // player body radius for spacing
const G = 9.8;
export const blankInput = () => ({ mx: 0, mz: 0, shoot: false, pass: false, sprint: false, move: false, jump: false, steal: false, swap: false, skill: null, passTo: -1, switchTo: -1 });
// signature dribble moves: how far each one shakes a defender, how risky it is, and where it goes
export const SKILL_MOVES = {
  crossover: { name: 'Crossover', shake: 1, loose: 1, dir: 'side' },
  behindBack: { name: 'Behind the Back', shake: 0.85, loose: 0.5, dir: 'side' },
  spin: { name: 'Spin Move', shake: 1.25, loose: 1.4, dir: 'hoop' },
  stepBack: { name: 'Step-Back', shake: 0.9, loose: 0.7, dir: 'back' },
  euro: { name: 'Euro Step', shake: 1.15, loose: 1, dir: 'euro' },
};
export const SKILL_KEYS = Object.keys(SKILL_MOVES);
const blankStats = () => ({ pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, sec: 0 });
const hyp = Math.hypot;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Game {
  // sides: [{ name, abbr, color, color2, players: [player data], lineup?: [indexes] }]
  // controllers: { side: number of human controllers } (2 = co-op on one team)
  // cards: true turns boost cards on. decks: { side: [boost ids] } (sides without one get
  // a CPU deck sized by difficulty); manualCards: sides whose cards are played through
  // useBoost() (the human, or Manage mode) instead of by the CPU.
  // lock: { side: player index } — career mode: that human only ever controls their own player,
  // who is never auto-subbed for fatigue (fouling out still ends their night)
  constructor({ sides, rules, seed = 1, difficulty = 'allstar', humans = [], controllers = {}, cards = false, decks = {}, manualCards = humans, lock = {} }) {
    this.rules = rules;
    this.R = mulberry32(seed >>> 0);
    this.diff = M.DIFFICULTY[difficulty] || M.DIFFICULTY.allstar;
    this.humans = new Set(humans);
    this.half = rules.court === 'half';
    this.ffa = rules.base === 'twentyOne';
    this.tick = 0; this.time = 0;
    this.events = [];
    this.ps = [];
    this.sides = sides.map((s, i) => ({ i, name: s.name, abbr: s.abbr || s.name.slice(0, 3).toUpperCase(), color: s.color || '#c0392b', color2: s.color2 || '#ffffff', score: 0, teamFouls: 0, roster: [], onCourt: [], human: this.humans.has(i), needClear: false, ctrl: -1, input: blankInput(), prev: blankInput(), nh: this.humans.has(i) ? controllers[i] || 1 : 0, ctrls: [], inputs: [], prevs: [] }));
    sides.forEach((s, si) => {
      const size = rules.teamSize || Math.min(5, s.players.length);
      const ORDER = ['PG', 'SG', 'SF', 'PF', 'C'];
      // starters in position order, so matchups line up man-to-man
      const lineup = (s.lineup || s.players.map((_, k) => k).slice(0, size)).slice().sort((a, b) => ORDER.indexOf(s.players[a].pos) - ORDER.indexOf(s.players[b].pos));
      s.players.forEach((p, k) => {
        const pl = {
          id: this.ps.length, side: si, p: { ...p, mult: this.humans.has(si) ? 1 : this.diff.cpu },
          x: 0, z: 0, vx: 0, vz: 0, face: 0, y: 0, vy: 0, stamina: 1, fouls: 0, onCourt: false, out: false,
          act: null, shook: 0, stealCD: 0, boost: 0, boostT: 0, stats: blankStats(), brain: {},
        };
        this.ps.push(pl); this.sides[si].roster.push(pl.id);
      });
      for (const k of lineup) { const pl = this.ps[this.sides[si].roster[k]]; pl.onCourt = true; this.sides[si].onCourt.push(pl.id); }
      if (lock[si] != null) { // career: your player always starts the game you play
        const S = this.sides[si], id = S.roster[lock[si]], me = this.ps[id]; S.lockId = id;
        if (!me.onCourt) { const k = Math.max(0, S.onCourt.findIndex((o) => this.ps[o].p.pos === me.p.pos)); this.ps[S.onCourt[k]].onCourt = false; S.onCourt[k] = id; me.onCourt = true; }
      }
    });
    this.cards = cards;
    for (const s of this.sides) {
      const ids = !cards ? [] : decks[s.i] || cpuDeck(this.R, difficulty);
      s.deck = ids.filter((id) => BOOSTS[id]).slice(0, 4).map((id) => ({ id, used: false }));
      s.autoCards = cards && !manualCards.includes(s.i);
      s.boostCD = 0; s.active = [];
    }
    this.period = 1;
    this.clock = rules.periodMinutes > 0 ? rules.periodMinutes * 60 : Infinity;
    this.shotClock = rules.shotClock;
    this.flip = false; // teams swap baskets at halftime (full court)
    this.ball = { state: 'dead', owner: -1, x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, lastTouch: -1, shot: null, pass: null, rimHit: false };
    this.poss = 0;
    this.arrow = 1; // alternating possession
    this.phase = 'dead'; this.deadT = 1.2; this.next = null;
    this.over = false; this.winner = -1;
    this.lastPass = null; // for assists
    this.ft = null;
    this.startPossession(this.R() < 0.5 ? 0 : 1, 'start');
  }

  // ---------------------------------------------------------------- geometry
  hoopX(side) { // basket a side attacks
    if (this.half) return COURT.hoopX;
    return (side === 0) !== this.flip ? COURT.hoopX : -COURT.hoopX;
  }
  hoopDist(pl, side = pl.side) { return hyp(pl.x - this.hoopX(side), pl.z); }
  isThree(x, z, side) {
    const hx = this.hoopX(side), d = hyp(x - hx, z);
    if (Math.abs(z) > W2 - 0.91 && Math.abs(x - hx) < 4.3) return Math.abs(z) >= this.rules.corner3Z - 0.02; // corners
    return d >= this.rules.three;
  }
  onCourt(side) { return this.sides[side].onCourt.map((id) => this.ps[id]); }
  opponents(pl) { return this.ps.filter((o) => o.onCourt && o.side !== pl.side); }
  teammates(pl) { return this.ps.filter((o) => o.onCourt && o.side === pl.side && o !== pl); }
  holder() { return this.ball.state === 'held' ? this.ps[this.ball.owner] : null; }
  emit(e) { this.events.push({ ...e, tick: this.tick }); }
  inBounds(x, z) { return Math.abs(z) <= W2 && (this.half ? x >= -0.5 && x <= L2 : Math.abs(x) <= L2); }

  // ---------------------------------------------------------------- possessions
  // give the ball to `side` after a dead ball: kinds 'start' | 'made' | 'side' | 'check' | 'period'
  startPossession(side, kind, at = null) {
    if (this.ffa && kind === 'made' && this.rules.makeItTakeIt) side = this.poss;
    this.phase = 'dead'; this.deadT = kind === 'start' || kind === 'period' ? 1.5 : 0.9;
    this.ball.state = 'dead'; this.ball.owner = -1;
    this.poss = side;
    this.next = { side, kind, at };
    this.shotClock = this.rules.shotClock;
    for (const s of this.sides) s.needClear = false;
    if (this.half && this.rules.checkBall) for (const s of this.sides) s.needClear = false; // checked at the top: already cleared
    this.subs();
  }

  resume() {
    const { side, kind, at } = this.next;
    const hx = this.hoopX(side), sgn = Math.sign(hx);
    const team = this.onCourt(side);
    // who takes it: point guard for inbounds, otherwise the nearest
    let rec = team.find((p) => p.p.pos === 'PG') || team[0];
    let x, z;
    if (this.half || kind === 'check') { x = hx - sgn * (this.rules.three + 1.2); z = 0; }
    else if (kind === 'start' || kind === 'period') { x = 0; z = 0; }
    else if (kind === 'side' && at) { x = clamp(at.x, -L2 + 1, L2 - 1); z = Math.sign(at.z || 1) * (W2 - 0.4); rec = team.reduce((a, b) => (hyp(a.x - x, a.z - z) < hyp(b.x - x, b.z - z) ? a : b)); }
    else { x = -sgn * (L2 - 1.2); z = 1.2; } // inbound under the defended basket after a make
    rec.x = x; rec.z = z; rec.vx = rec.vz = 0; rec.act = null;
    this.give(rec, false);
    this.phase = 'live';
    this.emit({ t: 'possession', side, kind });
  }

  give(pl, live = true) {
    const b = this.ball;
    b.state = 'held'; b.owner = pl.id; b.lastTouch = pl.side; b.shot = null; b.pass = null; b.rimHit = false;
    const changed = this.poss !== pl.side;
    this.poss = pl.side;
    if (changed && live) {
      this.shotClock = this.rules.shotClock;
      if (this.half && this.rules.checkBall) { this.sides[pl.side].needClear = !this.isThree(pl.x, pl.z, pl.side); }
    }
    if (this.sides[pl.side].nh === 1 && this.sides[pl.side].lockId == null) this.sides[pl.side].ctrl = pl.id;
  }

  turnover(pl, why) {
    pl.stats.tov++;
    this.emit({ t: 'turnover', who: pl.id, why });
    const other = this.otherSide(pl.side);
    this.startPossession(other, this.half ? 'check' : 'side', { x: pl.x, z: pl.z });
  }
  otherSide(side) {
    if (this.sides.length === 2) return 1 - side;
    // 21: the ball goes to the next player who isn't the offender (cycle)
    return (side + 1 + Math.floor(this.R() * (this.sides.length - 1))) % this.sides.length;
  }

  // ---------------------------------------------------------------- scoring & rules
  addPoints(side, pts, pl) {
    const s = this.sides[side];
    s.score += pts;
    if (pl) pl.stats.pts += pts;
    const r = this.rules;
    if (r.exact && s.score > r.winScore) { s.score = r.bustTo; this.emit({ t: 'bust', side }); }
    if (r.winScore > 0) {
      const best = Math.max(...this.sides.filter((o) => o !== s).map((o) => o.score));
      if (r.exact ? s.score === r.winScore : s.score >= r.winScore && (!r.winByTwo || s.score - best >= 2)) this.end(side);
    }
  }

  end(winner) {
    if (this.over) return;
    this.over = true; this.winner = winner; this.phase = 'over';
    this.emit({ t: 'final', winner });
  }

  foul(def, victim, shot = null) {
    def.fouls++; def.stats.pf++;
    const r = this.rules, ds = this.sides[def.side];
    if (r.teamFouls !== 'none') ds.teamFouls++;
    this.emit({ t: 'foul', who: def.id, on: victim.id, shooting: !!shot });
    if (def.fouls >= r.foulLimit) { this.emit({ t: 'fouledOut', who: def.id }); def.out = true; }
    if (shot) return; // the shot code awards the free throws
    if (r.teamFouls !== 'none' && ds.teamFouls >= r.bonusAt) {
      const n = ds.teamFouls >= r.doubleBonusAt ? 2 : 1;
      this.freeThrows(victim, n, n === 1 && r.oneAndOne);
    } else this.startPossession(victim.side, this.half ? 'check' : 'side', { x: victim.x, z: victim.z });
  }

  freeThrows(pl, n, oneAndOne = false, after = null) {
    if (n <= 0) return;
    this.phase = 'ft';
    this.ball.state = 'dead'; this.ball.owner = -1;
    const hx = this.hoopX(pl.side), sgn = Math.sign(hx);
    this.ft = { shooter: pl.id, left: n, oneAndOne, t: -0.9, value: 1, after, made: 0 };
    pl.x = hx - sgn * (COURT.boardX - COURT.hoopX + COURT.ftDist); pl.z = 0; pl.vx = pl.vz = 0; pl.act = null;
    // everyone else lines the lane
    let k = 0;
    for (const o of this.ps) if (o.onCourt && o !== pl) {
      const slot = k++, sd = slot % 2 ? 1 : -1, row = Math.floor(slot / 2);
      o.x = hx - sgn * (1.2 + row * 1.0); o.z = sd * (COURT.laneHalf + 0.5); o.vx = o.vz = 0; o.act = null;
      if (row > 2) { o.x = hx - sgn * 8.5; o.z = sd * 3; }
    }
    this.emit({ t: 'ftStart', who: pl.id, n });
  }

  stepFT(dt) {
    const f = this.ft, pl = this.ps[f.shooter];
    f.t += dt;
    if (f.t < 1.2) return;
    f.t = 0;
    const timing = 0.82 + this.R() * 0.15;
    const made = this.R() < M.ftChance(pl.p, timing, pl.stamina);
    pl.stats.fta++;
    if (made) { pl.stats.ftm++; f.made++; this.addPoints(pl.side, 1, pl); }
    this.emit({ t: 'ft', who: pl.id, made });
    if (this.over) return;
    f.left--;
    if (f.after === 'twentyOne' && !made) f.left = 0; // 21: keep shooting until a miss
    if (f.oneAndOne && made && f.left === 0 && !f.bonusGiven) { f.left = 1; f.bonusGiven = true; }
    if (f.oneAndOne && !made) f.left = 0;
    if (f.left > 0) return;
    // last free throw
    this.phase = 'live'; this.ft = null;
    if (f.after === 'twentyOne') { // 21: all three made = ball back at the top, otherwise live rebound
      if (made && f.made === this.rules.tipFreeThrows) { this.startPossession(pl.side, 'check'); return; }
    } else if (made) { this.startPossession(this.otherSide(pl.side), this.half ? 'check' : 'made'); return; }
    // a miss: ball comes off the rim, live
    const hx = this.hoopX(pl.side), sgn = Math.sign(hx);
    const b = this.ball;
    Object.assign(b, { state: 'loose', owner: -1, x: hx - sgn * 0.3, y: COURT.rimY + 0.1, z: 0, lastTouch: pl.side, rimHit: true });
    const a = (this.R() - 0.5) * 2.2;
    b.vx = -sgn * Math.cos(a) * 2.6; b.vz = Math.sin(a) * 2.6; b.vy = 2.5;
    this.shotClock = this.rules.offRebReset;
  }

  // substitutions at dead balls: tired or fouled-out players come off
  subs() {
    if (this.ffa) return;
    for (const s of this.sides) {
      for (let k = 0; k < s.onCourt.length; k++) {
        const pl = this.ps[s.onCourt[k]];
        if (!pl.out && (pl.stamina > 0.42 || pl.id === s.lockId || (this.autoSubsOff || []).includes(s.i))) continue; // manual-only teams still replace foul-outs
        const bench = s.roster.map((id) => this.ps[id]).filter((b) => !b.onCourt && !b.out && b.stamina > 0.7);
        if (!bench.length) continue;
        const same = bench.filter((b) => b.p.pos === pl.p.pos);
        const pick = (same.length ? same : bench).sort((a, b) => b.p.ovr * b.stamina - a.p.ovr * a.stamina)[0];
        pl.onCourt = false; pick.onCourt = true; pick.x = pl.x; pick.z = pl.z; pick.vx = pick.vz = 0; pick.act = null;
        s.onCourt[k] = pick.id;
        if (s.ctrl === pl.id) s.ctrl = s.lockId != null ? -1 : pick.id;
        s.ctrls = s.ctrls.map((id) => (id === pl.id ? pick.id : id));
        this.emit({ t: 'sub', side: s.i, out: pl.id, in: pick.id });
      }
    }
  }
  // manual substitution (team management / the human)
  substitute(side, outId, inId) {
    const s = this.sides[side], k = s.onCourt.indexOf(outId), pin = this.ps[inId];
    if (k < 0 || pin.onCourt || pin.out || pin.side !== side) return false;
    const pout = this.ps[outId];
    pout.onCourt = false; pin.onCourt = true; pin.x = pout.x; pin.z = pout.z; s.onCourt[k] = inId;
    this.emit({ t: 'sub', side, out: outId, in: inId });
    return true;
  }

  // ---------------------------------------------------------------- main loop
  // inputs: { [side]: input } for human sides
  step(inputs = {}) {
    if (this.over) return;
    this.tick++; this.time += DT;
    for (const s of this.sides) {
      const raw = inputs[s.i], arr = Array.isArray(raw) ? raw : [raw || blankInput()];
      s.prevs = s.inputs; s.inputs = Array.from({ length: Math.max(1, s.nh) }, (_, k) => arr[k] || blankInput());
      s.prev = s.prevs[0] || blankInput(); s.input = s.inputs[0];
    }
    if (this.cards) this.stepBoosts(); // boosts run on real time, through dead balls too
    if (this.phase === 'dead') {
      this.deadT -= DT;
      this.movePlayers(DT, true);
      if (this.deadT <= 0) this.resume();
      return;
    }
    if (this.phase === 'ft') { this.stepFT(DT); return; }
    const gameDT = DT * (this.rules.timeScale || 1);
    // clocks (stop while a shot is in the air at zero)
    if (this.clock !== Infinity) this.clock = Math.max(0, this.clock - gameDT);
    if (this.ball.state === 'held' || this.ball.state === 'pass') this.shotClock -= gameDT;
    for (const pl of this.ps) {
      if (pl.onCourt) { pl.stats.sec += gameDT; pl.stamina = Math.max(0.05, pl.stamina - M.drain(pl.p, pl.sprint, DT)); }
      else pl.stamina = Math.min(1, pl.stamina + M.recover(pl.p, DT));
      if (pl.boostT > 0) pl.boostT -= DT;
      if (pl.stealCD > 0) pl.stealCD -= DT;
      if (pl.shook > 0) pl.shook -= DT;
    }
    this.control();
    this.movePlayers(DT, false);
    this.actions(DT);
    this.updateBall(DT);
    this.checkViolations();
    if (this.clock === 0 && this.ball.state !== 'shot' && this.phase === 'live') this.endPeriod();
  }

  // ---------------------------------------------------------------- boost cards
  canBoost(side, slot) { const s = this.sides[side], c = s?.deck[slot]; return !!c && !c.used && s.boostCD <= 0 && !this.over; }
  useBoost(side, slot) {
    if (!this.canBoost(side, slot)) return false;
    const s = this.sides[side], c = s.deck[slot], B = BOOSTS[c.id];
    c.used = true; s.boostCD = BOOST_COOLDOWN;
    if (B.energy) for (const pl of this.onCourt(side)) pl.stamina = Math.min(1, pl.stamina + B.energy);
    if (B.secs > 0) { s.active.push({ id: c.id, t: B.secs }); this.applyBoosts(s); }
    this.emit({ t: 'boost', side, id: c.id });
    return true;
  }
  applyBoosts(s) {
    const bst = {};
    for (const e of s.active) { const B = BOOSTS[e.id]; for (const k of ATTR_KEYS) { const v = (B.bonus?.[k] || 0) + (B.all || 0); if (v) bst[k] = (bst[k] || 0) + v; } }
    const any = Object.keys(bst).length ? bst : null;
    for (const id of s.roster) this.ps[id].p.bst = any;
  }
  stepBoosts() {
    for (const s of this.sides) {
      if (s.boostCD > 0) s.boostCD -= DT;
      if (s.active.length) {
        for (const e of s.active) e.t -= DT;
        const n = s.active.length; s.active = s.active.filter((e) => e.t > 0);
        if (s.active.length !== n) { this.applyBoosts(s); this.emit({ t: 'boostEnd', side: s.i }); }
      }
      // the CPU plays its cards when it is behind or the game is on the line
      if (!s.autoCards || s.boostCD > 0 || this.tick % 30 || !s.deck.some((c) => !c.used)) continue;
      const best = Math.max(...this.sides.filter((o) => o !== s).map((o) => o.score));
      const behind = best - s.score;
      const late = this.clock !== Infinity ? this.period >= this.rules.periods && this.clock < this.rules.periodMinutes * 60 * 0.4 : best >= this.rules.winScore * 0.6;
      const tired = this.onCourt(s.i).reduce((a, p) => a + p.stamina, 0) / Math.max(1, s.onCourt.length) < 0.6;
      const pr = behind >= 4 ? 0.12 : late && behind >= -3 ? 0.1 : tired ? 0.05 : 0.004;
      if (this.R() >= pr) continue;
      let slot = s.deck.findIndex((c) => !c.used && tired && BOOSTS[c.id].energy);
      if (slot < 0) slot = s.deck.findIndex((c) => !c.used && !BOOSTS[c.id].energy);
      if (slot < 0) slot = s.deck.findIndex((c) => !c.used);
      this.useBoost(s.i, slot);
    }
  }

  // ---------------------------------------------------------------- control: humans and CPU
  // which human controller (index) drives this player, or -1
  ctrlOf(pl) { const s = this.sides[pl.side]; if (!s.human) return -1; return s.nh > 1 ? s.ctrls.indexOf(pl.id) : s.ctrl === pl.id ? 0 : -1; }

  control() {
    for (const s of this.sides) {
      if (!s.human) continue;
      if (s.nh > 1) { this.coopControl(s); continue; }
      if (s.lockId != null) { s.ctrl = this.ps[s.lockId].onCourt ? s.lockId : -1; continue; }
      const team = this.onCourt(s.i);
      const h = this.holder();
      if (h && h.side === s.i) s.ctrl = h.id;
      else if (s.input.switchTo >= 0 && team.some((p) => p.id === s.input.switchTo)) s.ctrl = s.input.switchTo; // icon switch
      else if (!team.some((p) => p.id === s.ctrl) || (s.input.swap && !s.prev.swap)) {
        // control the defender nearest the ball (cycles on "switch")
        const b = this.ball;
        const sorted = team.slice().sort((a, c) => hyp(a.x - b.x, a.z - b.z) - hyp(c.x - b.x, c.z - b.z));
        const cur = sorted.findIndex((p) => p.id === s.ctrl);
        s.ctrl = (s.input.swap && !s.prev.swap && cur >= 0 ? sorted[(cur + 1) % sorted.length] : sorted[0]).id;
      }
    }
    for (const pl of this.ps) {
      if (!pl.onCourt) continue;
      const s = this.sides[pl.side];
      const k = this.ctrlOf(pl);
      if (k >= 0) this.humanIntent(pl, s.inputs[k] || blankInput(), (s.prevs && s.prevs[k]) || blankInput());
      else pl.intent = think(this, pl);
    }
  }

  // co-op: each controller keeps its own player; SWITCH takes the free teammate nearest the ball
  coopControl(s) {
    const team = this.onCourt(s.i), b = this.ball;
    s.ctrls = s.ctrls.filter((id) => team.some((p) => p.id === id));
    const free = () => team.filter((p) => !s.ctrls.includes(p.id)).sort((a, c) => hyp(a.x - b.x, a.z - b.z) - hyp(c.x - b.x, c.z - b.z));
    while (s.ctrls.length < Math.min(s.nh, team.length)) s.ctrls.push(free()[0].id);
    for (let k = 0; k < s.ctrls.length; k++) {
      const inp = s.inputs[k], prev = (s.prevs && s.prevs[k]) || blankInput();
      if (inp && inp.swap && !prev.swap && free().length) s.ctrls[k] = free()[0].id;
    }
    s.ctrl = s.ctrls[0];
  }

  humanIntent(pl, inp, prev) {
    const press = (k) => inp[k] && !prev[k];
    const it = { mx: inp.mx, mz: inp.mz, sprint: inp.sprint, human: true };
    const hasBall = this.ball.owner === pl.id && this.ball.state === 'held';
    if (hasBall) {
      if (press('shoot')) it.shoot = true;
      if (pl.act?.type === 'jumper' && !inp.shoot) it.release = true; // let go of the button = release
      if (press('pass')) it.pass = this.passTarget(pl, inp.mx, inp.mz);
      if (inp.passTo >= 0 && this.teammates(pl).some((m) => m.id === inp.passTo)) it.pass = inp.passTo; // icon pass
      if (press('move')) it.move = true;
      if (inp.skill && inp.skill !== prev.skill && SKILL_MOVES[inp.skill]) { it.move = true; it.moveKind = inp.skill; }
    } else {
      if (press('jump') || press('shoot')) it.jump = true;
      if (press('steal') || press('move')) it.steal = true;
      if (press('pass') && this.ball.state === 'held' && this.ps[this.ball.owner].side === pl.side) it.callPass = true;
    }
    pl.intent = it;
  }

  // the teammate in the stick direction (or the most open one)
  passTarget(pl, mx, mz) {
    const mates = this.teammates(pl);
    if (!mates.length) return -1;
    const l = hyp(mx, mz);
    let best = null, bs = -Infinity;
    for (const m of mates) {
      const dx = m.x - pl.x, dz = m.z - pl.z, d = hyp(dx, dz) || 1;
      const s = l > 0.3 ? (dx * mx + dz * mz) / (d * l) * 3 - d * 0.03 : this.openness(m) - d * 0.05;
      if (s > bs) { bs = s; best = m; }
    }
    return best.id;
  }

  // how open a player is: distance to the nearest opponent (capped)
  openness(pl) {
    let d = 9;
    for (const o of this.opponents(pl)) d = Math.min(d, hyp(o.x - pl.x, o.z - pl.z));
    return d;
  }

  // ---------------------------------------------------------------- movement
  movePlayers(dt, dead) {
    for (const pl of this.ps) {
      if (!pl.onCourt) continue;
      const it = pl.intent || {};
      let dx = 0, dz = 0;
      if (dead) { // walk to a sensible spot while the ball is dead
        const t = this.formation(pl); dx = t.x - pl.x; dz = t.z - pl.z;
        const l = hyp(dx, dz); if (l > 0.05) { dx /= Math.max(l, 1); dz /= Math.max(l, 1); } else dx = dz = 0;
      } else if (it.human) { dx = it.mx; dz = it.mz; }
      else if (it.tx != null) {
        dx = it.tx - pl.x; dz = it.tz - pl.z;
        const l = hyp(dx, dz);
        const k = l > 0.3 ? Math.min(1, l / 1.2) / l : 0; dx *= k; dz *= k;
      }
      const l = hyp(dx, dz); if (l > 1) { dx /= l; dz /= l; }
      let busy = pl.act && (pl.act.type === 'jumper' || pl.act.type === 'pass') ? 0.15 : 1;
      if (pl.shook > 0) busy *= 0.25; // ankles broken
      if (pl.y > 0.05) busy *= 0.35;
      pl.sprint = !!it.sprint && l > 0.2;
      let max = M.maxSpeed(pl.p, pl.sprint, pl.stamina) * busy;
      if (this.ball.owner === pl.id) max *= 0.93; // dribbling costs a little speed
      // defenders shuffle slower sideways
      const wantVx = dx * max, wantVz = dz * max;
      const a = M.accel(pl.p) * dt * (pl.p.pos ? 1 : 1);
      const ddx = wantVx - pl.vx, ddz = wantVz - pl.vz, dl = hyp(ddx, ddz);
      if (dl > a) { pl.vx += (ddx / dl) * a; pl.vz += (ddz / dl) * a; } else { pl.vx = wantVx; pl.vz = wantVz; }
      if (pl.act?.type === 'move' || pl.act?.type === 'finish') { pl.vx = pl.act.vx; pl.vz = pl.act.vz; }
      pl.x += pl.vx * dt; pl.z += pl.vz * dt;
      // jumping
      if (pl.y > 0 || pl.vy > 0) { pl.vy -= G * dt; pl.y += pl.vy * dt; if (pl.y <= 0) { pl.y = 0; pl.vy = 0; } }
      const sp = hyp(pl.vx, pl.vz);
      if (sp > 0.4) pl.face = Math.atan2(pl.vx, pl.vz);
      else if (!dead) { const b = this.ball; pl.face = this.ball.owner === pl.id ? Math.atan2(this.hoopX(pl.side) - pl.x, -pl.z) : Math.atan2(b.x - pl.x, b.z - pl.z); }
      // stay on the floor (only the ball carrier can step out; AI never aims outside)
      const human = this.ctrlOf(pl) >= 0;
      if (!(human && this.ball.owner === pl.id)) { pl.z = clamp(pl.z, -W2 + 0.3, W2 - 0.3); pl.x = this.half ? clamp(pl.x, -1, L2 - 0.3) : clamp(pl.x, -L2 + 0.3, L2 - 0.3); }
    }
    // bodies don't overlap (this is also what makes screens work)
    const on = this.ps.filter((p) => p.onCourt);
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const a = on[i], b = on[j], dx = b.x - a.x, dz = b.z - a.z, d = hyp(dx, dz), min = RAD * 2;
      if (d >= min || d < 1e-6) continue;
      const push = (min - d) / 2, nx = dx / d, nz = dz / d;
      // stronger players hold their ground
      const sa = 0.5 + (a.p.a.strength - b.p.a.strength) / 300;
      a.x -= nx * push * 2 * (1 - sa); a.z -= nz * push * 2 * (1 - sa); b.x += nx * push * 2 * sa; b.z += nz * push * 2 * sa;
    }
  }

  // where players stand during dead balls
  formation(pl) {
    const n = this.next, side = n ? n.side : this.poss, att = pl.side === side;
    const hx = this.hoopX(side), sgn = Math.sign(hx);
    const team = this.onCourt(pl.side), k = team.indexOf(pl);
    const spots = [[-7.5, 0], [-6, 4.5], [-6, -4.5], [-3, 2.5], [-3, -2.5]];
    const sp = spots[k % spots.length];
    if (n && (n.kind === 'start' || n.kind === 'period') && !this.half) return { x: (att ? -1 : 1) * sgn * (1.2 + k * 0.8), z: (k - 2) * 1.6 };
    const x = hx + sgn * sp[0] * (att ? 1 : 0.85), z = sp[1] * (att ? 1 : 0.9);
    return { x, z };
  }

  // ---------------------------------------------------------------- actions
  actions(dt) {
    const b = this.ball;
    for (const pl of this.ps) {
      if (!pl.onCourt) continue;
      const it = pl.intent || {};
      const hasBall = b.state === 'held' && b.owner === pl.id;
      // ongoing actions
      if (pl.act) {
        pl.act.t += dt;
        const a = pl.act;
        if (a.type === 'jumper') {
          const auto = !a.human && a.t >= a.releaseAt;
          const late = a.t >= a.rel + 0.45;
          if ((a.human && (it.release || late)) || auto) this.releaseShot(pl, a);
          continue;
        }
        if (a.type === 'finish') { if (a.t >= a.dur) this.releaseShot(pl, a); continue; }
        if (a.type === 'pass' && a.t >= 0.12) { this.releasePass(pl, a.to); pl.act = null; continue; }
        if (a.type === 'move' && a.t >= 0.32) { pl.act = null; }
        if (a.type === 'jump' && pl.y <= 0 && a.t > 0.2) pl.act = null;
        if (pl.act && a.type !== 'move') continue;
      }
      if (hasBall) {
        if (it.shoot) this.startShot(pl, it);
        else if (it.pass != null && it.pass >= 0) pl.act = { type: 'pass', t: 0, to: it.pass };
        else if (it.move) this.dribbleMove(pl, it);
      } else {
        if (it.jump && pl.y <= 0) { pl.vy = 3.2 + 1.6 * ((pl.p.a.vertical - 25) / 74); pl.y = 0.001; pl.act = { type: 'jump', t: 0 }; }
        if (it.steal) this.trySteal(pl);
      }
    }
  }

  startShot(pl, it) {
    const side = pl.side, hx = this.hoopX(side), dist = this.hoopDist(pl);
    if (this.sides[side].needClear) { // streetball: take it back past the arc first
      this.emit({ t: 'notCleared', who: pl.id });
      this.turnover(pl, 'not cleared');
      return;
    }
    const moving = hyp(pl.vx, pl.vz) > 2.5;
    const dunk = M.canDunk(pl.p, dist) && (pl.p.style === 'athletic' || this.R() < 0.75);
    const kind = M.shotKind(dist, moving, dunk, this.rules.three);
    if (kind === 'layup' || kind.includes('Dunk') || (kind === 'closeShot' && moving && dist < 3.2)) {
      // driving finish: a short gather toward the rim, no meter
      const d = dist || 1;
      pl.act = { type: 'finish', t: 0, dur: kind.includes('Dunk') ? 0.42 : 0.34, kind, vx: ((hx - pl.x) / d) * 4, vz: (-pl.z / d) * 4, human: !!it.human };
      pl.vy = kind.includes('Dunk') ? 4.2 : 3.0; pl.y = 0.001;
      this.emit({ t: 'gather', who: pl.id, kind });
      return;
    }
    const rel = M.releaseTime(pl.p);
    // CPU release error shrinks with skill; humans release by letting go of the button
    const err = (this.R() - 0.5) * 2 * (0.16 - 0.1 * this.diff.react) * (1.2 - pl.p.mult * 0.25);
    pl.act = { type: 'jumper', t: 0, rel, releaseAt: rel + err, kind, human: !!it.human };
    pl.vy = 2.6 + 0.8 * ((pl.p.a.vertical - 25) / 74); pl.y = 0.001;
    this.emit({ t: 'gather', who: pl.id, kind });
  }

  // decide the shot at release, then launch the flight
  releaseShot(pl, a) {
    pl.act = null;
    const b = this.ball;
    if (b.owner !== pl.id || b.state !== 'held') return;
    const side = pl.side, hx = this.hoopX(side), dist = this.hoopDist(pl);
    const three = this.isThree(pl.x, pl.z, side);
    const kind = a.kind === 'threePoint' && !three ? 'midRange' : a.kind;
    const value = this.rules.scoring[three ? 1 : 0];
    // timing quality
    let timing = 0.9;
    if (a.type === 'jumper') {
      const win = M.releaseWindow(pl.p, this.sides[side].human ? this.diff.help : 1);
      const e = Math.abs(a.t - a.rel);
      timing = e <= win ? 1 : clamp(1 - (e - win) / 0.22, 0, 1);
    }
    // the closest defender in front of the shooter contests
    let cd = null, cdist = 99;
    for (const o of this.opponents(pl)) {
      const d = hyp(o.x - pl.x, o.z - pl.z);
      const front = (o.x - pl.x) * (hx - pl.x) + (o.z - pl.z) * (0 - pl.z) > -0.3;
      if (front && d < cdist) { cdist = d; cd = o; }
    }
    const c = M.contest(cd?.p, cdist, kind) * (cd && cd.shook > 0 ? 0.3 : 1) * (cd && cd.y > 0.1 ? 1.15 : 1);
    const late = !this.ffa && this.rules.periodMinutes > 0 && this.period >= this.rules.periods && this.clock < 120 && Math.abs(this.sides[0].score - this.sides[1].score) <= 6;
    const team = this.onCourt(side).map((t) => t.p);
    const pr = M.shotChance(pl.p, kind, { dist, timing, c, stamina: pl.stamina, clutch: late, boost: pl.boostT > 0 ? pl.boost : 0, team: M.leadershipBonus(team) - 0.01 });
    let made = this.R() < pr;
    // a block from any airborne defender near the release point
    let blocker = null;
    for (const o of this.opponents(pl)) {
      if (o.y < 0.12) continue;
      const d = hyp(o.x - pl.x, o.z - pl.z);
      if (this.R() < M.blockChance(o.p, pl.p, kind, d)) { blocker = o; break; }
    }
    // contact: a shooting foul
    const fouled = cd && !blocker && this.R() < M.shootingFoulChance(cd.p, c, kind);
    if (fouled && this.R() < 0.65) made = false;
    pl.stats.fga++; if (three) pl.stats.tpa++;
    this.shotClockStop = true;
    b.state = 'shot'; b.owner = -1; b.lastTouch = side; b.rimHit = false;
    const sx = pl.x, sz = pl.z, sy = pl.p.height + 0.35 + pl.y;
    b.x = sx; b.y = sy; b.z = sz;
    const tFlight = kind.includes('Dunk') ? 0.12 : kind === 'layup' ? 0.45 : 0.55 + dist * 0.06;
    b.shot = { by: pl.id, side, kind, value, made, three, t: 0, T: tFlight, from: { x: sx, y: sy, z: sz }, blocked: !!blocker, fouled: fouled ? cd.id : -1, assist: this.assistFor(pl), buzzer: this.clock === 0, oop: !!a?.oop };
    this.emit({ t: 'shot', who: pl.id, kind, value, timing, chance: pr, contest: c });
    if (blocker) {
      blocker.stats.blk++;
      b.state = 'loose'; b.shot = null;
      const ang = Math.atan2(sx - blocker.x, sz - blocker.z);
      b.vx = Math.sin(ang) * 5 + (this.R() - 0.5) * 2; b.vz = Math.cos(ang) * 5 + (this.R() - 0.5) * 2; b.vy = 1.5;
      b.lastTouch = blocker.side;
      this.emit({ t: 'block', who: blocker.id, on: pl.id });
      if (this.half) this.sides.forEach((s) => { s.needClear = false; });
      return;
    }
    if (fouled) this.foul(cd, pl, true);
  }

  assistFor(pl) {
    const lp = this.lastPass;
    if (lp && lp.to === pl.id && this.time - lp.time < 3.5 && lp.from !== pl.id) return lp.from;
    return -1;
  }

  // result arrives: points, misses carom off the rim
  shotLands() {
    const b = this.ball, s = b.shot, pl = this.ps[s.by];
    const hx = this.hoopX(s.side), sgn = Math.sign(hx);
    if (s.made) {
      pl.stats.fgm++; if (s.three) pl.stats.tpm++;
      if (s.assist >= 0) this.ps[s.assist].stats.ast++;
      this.lastPass = null;
      this.emit({ t: 'score', who: pl.id, side: s.side, pts: s.value, kind: s.kind, three: s.three, assist: s.assist, oop: s.oop, buzzer: s.buzzer || (this.clock === 0 && this.rules.periodMinutes > 0) });
      this.addPoints(s.side, s.value, pl);
      if (this.over) return;
      if (s.fouled >= 0) { this.freeThrows(pl, 1); return; } // and-one
      if (this.ffa && this.rules.tipFreeThrows) { this.freeThrows(pl, this.rules.tipFreeThrows, false, 'twentyOne'); return; }
      const nextSide = this.rules.makeItTakeIt ? s.side : this.otherSide(s.side);
      this.startPossession(nextSide, this.half ? 'check' : 'made');
      return;
    }
    if (s.fouled >= 0) { this.freeThrows(pl, s.value); return; }
    // miss: the ball comes off the rim
    this.emit({ t: 'miss', who: pl.id, kind: s.kind });
    b.state = 'loose'; b.shot = null; b.rimHit = true;
    b.x = hx - sgn * 0.15; b.y = COURT.rimY + 0.05; b.z = 0;
    const long = s.three ? 1.4 : 1;
    const a = (this.R() - 0.5) * 2.6;
    const sp = (1.8 + this.R() * 2.2) * long;
    b.vx = -sgn * Math.cos(a) * sp; b.vz = Math.sin(a) * sp; b.vy = 1.5 + this.R() * 2.5;
  }

  dribbleMove(pl, it) {
    const def = this.opponents(pl).reduce((a, o) => (!a || hyp(o.x - pl.x, o.z - pl.z) < hyp(a.x - pl.x, a.z - pl.z) ? o : a), null);
    // burst direction: the stick, or away from the defender toward the basket
    let dx = it.mx ?? 0, dz = it.mz ?? 0, kind = it.moveKind, K = SKILL_MOVES[kind];
    if (K) { // a chosen move goes its own way: across the defender, at the rim, or back for space
      const hx = this.hoopX(pl.side), tx = hx - pl.x, tz = -pl.z, tl = hyp(tx, tz) || 1, ux = tx / tl, uz = tz / tl;
      let side = Math.sign(-uz * dx + ux * dz) || (def ? -Math.sign(-uz * (def.x - pl.x) + ux * (def.z - pl.z)) || 1 : 1);
      const d = K.dir === 'euro' && tl > 6 ? 'side' : K.dir;
      if (d === 'side') { dx = -uz * side + ux * 0.35; dz = ux * side + uz * 0.35; }
      else if (d === 'hoop') { dx = ux; dz = uz; }
      else if (d === 'back') { dx = -ux; dz = -uz; }
      else { dx = ux + -uz * side * 0.8; dz = uz + ux * side * 0.8; } // euro: forward and across
    } else if (hyp(dx, dz) < 0.3) { const hx = this.hoopX(pl.side); dx = hx - pl.x; dz = -pl.z + (this.R() - 0.5) * 6; }
    const l = hyp(dx, dz) || 1, sp = M.maxSpeed(pl.p, true, pl.stamina) * (K?.dir === 'back' ? 0.8 : 1.05);
    if (!K) kind = ['crossover', 'behindBack', 'spin', 'stepBack', 'hesitation'][Math.floor(this.R() * 5)];
    pl.act = { type: 'move', t: 0, vx: (dx / l) * sp, vz: (dz / l) * sp, kind };
    this.emit({ t: 'move', who: pl.id, kind, chosen: !!K });
    if (def && hyp(def.x - pl.x, def.z - pl.z) < 2.6) {
      if (this.R() < M.moveShake(pl.p, def.p) * (K?.shake ?? 1)) { def.shook = 0.35 + 0.5 * this.R(); this.emit({ t: 'shook', who: def.id, by: pl.id }); }
      else if (this.R() < M.looseBallChance(pl.p) * (K?.loose ?? 1)) { this.loseBall(pl, def); }
    }
  }

  loseBall(pl, by) {
    const b = this.ball;
    b.state = 'loose'; b.owner = -1; b.lastTouch = pl.side;
    b.x = pl.x; b.y = 0.6; b.z = pl.z; const a = this.R() * 6.28; b.vx = Math.sin(a) * 3; b.vz = Math.cos(a) * 3; b.vy = 1;
    pl.stats.tov++;
    if (by) { by.stats.stl++; this.emit({ t: 'steal', who: by.id, from: pl.id }); }
    this.emit({ t: 'loose', who: pl.id });
  }

  trySteal(def) {
    const h = this.holder();
    if (!h || h.side === def.side || def.stealCD > 0 || h.act?.type === 'jumper') return;
    def.stealCD = 0.7;
    const d = hyp(h.x - def.x, h.z - def.z);
    if (d > 1.5) return;
    this.emit({ t: 'stealTry', who: def.id });
    if (this.R() < M.reachFoulChance(def.p) * (this.sides[def.side].human ? 1 : 0.6)) { this.foul(def, h); return; }
    if (this.R() < M.stealChance(def.p, h.p)) {
      h.stats.tov++; def.stats.stl++;
      this.emit({ t: 'steal', who: def.id, from: h.id });
      this.give(def);
      this.lastPass = null;
      this.sides[h.side].needClear = false;
    }
  }

  releasePass(pl, toId) {
    const b = this.ball;
    if (b.owner !== pl.id || b.state !== 'held') return;
    const to = this.ps[toId];
    if (!to || !to.onCourt) return;
    // lead the receiver by the flight time (two refinement passes), staying in bounds
    const sp = M.passSpeed(pl.p);
    let tx = to.x, tz = to.z, T = 0.2;
    for (let i = 0; i < 2; i++) { T = Math.max(0.15, hyp(tx - pl.x, tz - pl.z) / sp); tx = to.x + to.vx * T * 0.8; tz = to.z + to.vz * T * 0.8; }
    tx = this.half ? clamp(tx, 0, L2 - 0.6) : clamp(tx, -L2 + 0.6, L2 - 0.6); tz = clamp(tz, -W2 + 0.6, W2 - 0.6);
    const d = hyp(tx - pl.x, tz - pl.z); T = Math.max(0.15, d / sp);
    // interception decided now: the defender closest to the lane
    let thief = null, tt = 1;
    for (const o of this.opponents(pl)) {
      const ax = tx - pl.x, az = tz - pl.z, L = ax * ax + az * az || 1;
      const u = clamp(((o.x - pl.x) * ax + (o.z - pl.z) * az) / L, 0, 1);
      if (u < 0.15) continue;
      const dd = hyp(pl.x + ax * u - o.x, pl.z + az * u - o.z);
      if (this.R() < M.interceptChance(o.p, pl.p, dd) * (o.shook > 0 ? 0.2 : 1)) { thief = o; tt = u; break; }
    }
    // alley-oop: a lob to a teammate cutting hard at the rim who can finish above it
    const hx = this.hoopX(pl.side), cut = (hx - to.x) * to.vx + (0 - to.z) * to.vz > 0;
    const oop = !thief && !this.sides[pl.side].needClear && hyp(tx - hx, tz) < 2.6 && hyp(to.vx, to.vz) > 3 && cut
      && M.canDunk(to.p, 1.4) && to.p.a.vertical >= 60 && to.p.a.drivingDunk >= 60
      && Math.min(...this.opponents(pl).map((o) => hyp(o.x - to.x, o.z - to.z))) > 1.1 && this.R() < OOP_CHANCE;
    if (oop) { tx = hx - Math.sign(hx) * 0.8; tz = clamp(to.z * 0.3, -0.6, 0.6); T = Math.max(0.45, hyp(tx - pl.x, tz - pl.z) / (sp * 0.8)); }
    b.state = 'pass'; b.owner = -1; b.lastTouch = pl.side;
    b.pass = { from: pl.id, to: thief ? thief.id : to.id, t: 0, T: T * tt, sx: pl.x, sz: pl.z, tx: pl.x + (tx - pl.x) * tt, tz: pl.z + (tz - pl.z) * tt, thief: !!thief, oop };
    this.lastPass = { from: pl.id, to: to.id, time: this.time };
    if (pl.p.style === 'playmaker') { to.boost = 0.04; to.boostT = 2.5; }
    this.emit({ t: 'pass', who: pl.id, to: to.id, stolen: !!thief });
  }

  // ---------------------------------------------------------------- ball
  updateBall(dt) {
    const b = this.ball;
    if (b.state === 'held') {
      const h = this.ps[b.owner];
      const bounce = Math.abs(Math.sin(this.time * 9)) * 0.75;
      b.x = h.x + Math.sin(h.face + 0.6) * 0.35; b.z = h.z + Math.cos(h.face + 0.6) * 0.35;
      b.y = h.act ? h.p.height * 0.75 + h.y : 0.25 + bounce;
      if (h.act?.type === 'jumper' || h.act?.type === 'finish') b.y = h.p.height + 0.2 + h.y;
      if (h.act?.type === 'finish') { h.vx = h.act.vx; h.vz = h.act.vz; }
      return;
    }
    if (b.state === 'shot') {
      const s = b.shot; s.t += dt;
      const k = Math.min(1, s.t / s.T), hx = this.hoopX(s.side);
      const tx = s.made ? hx : hx - Math.sign(hx) * 0.15, ty = COURT.rimY + 0.1;
      b.x = s.from.x + (tx - s.from.x) * k; b.z = s.from.z + (0 - s.from.z) * k;
      const apex = Math.max(s.from.y, ty) + (s.kind.includes('Dunk') ? 0.2 : 0.8 + hyp(s.from.x - hx, s.from.z) * 0.12);
      b.y = (1 - k) * (1 - k) * s.from.y + 2 * (1 - k) * k * (2 * apex - (s.from.y + ty) / 2) + k * k * ty;
      if (k >= 1) this.shotLands();
      return;
    }
    if (b.state === 'pass') {
      const p = b.pass; p.t += dt;
      const k = Math.min(1, p.t / p.T);
      b.x = p.sx + (p.tx - p.sx) * k; b.z = p.sz + (p.tz - p.sz) * k;
      b.y = p.oop ? 1.4 + (COURT.rimY + 0.4 - 1.4) * k + Math.sin(k * Math.PI) * 1.6 : 1.2 + Math.sin(k * Math.PI) * 0.4;
      const r0 = this.ps[p.to];
      if (p.oop && !r0.act && r0.y <= 0 && p.T - p.t < 0.42) { // leave the floor to meet the lob
        r0.vy = 4.4 + 1.2 * ((r0.p.a.vertical - 25) / 74); r0.y = 0.001; r0.act = { type: 'jump', t: 0, oop: true };
        r0.vx = (b.x + (p.tx - b.x) - r0.x) * 2.2; r0.vz = (p.tz - r0.z) * 2.2;
      }
      if (k >= 1) {
        const r = this.ps[p.to];
        if (p.oop && hyp(r.x - b.x, r.z - b.z) < 1.8) { // caught in the air: straight into the slam
          this.give(r); const hx = this.hoopX(r.side), d = hyp(hx - r.x, r.z) || 1;
          r.act = { type: 'finish', t: 0, dur: 0.22, kind: 'drivingDunk', oop: true, vx: ((hx - r.x) / d) * 3, vz: (-r.z / d) * 3, human: false };
          r.y = Math.max(r.y, 0.6); r.vy = Math.max(r.vy, 1.5);
          this.emit({ t: 'oop', who: r.id, from: p.from });
          return;
        }
        if (hyp(r.x - b.x, r.z - b.z) < 2.8 || p.thief) {
          if (p.thief) { r.stats.stl++; this.ps[p.from].stats.tov++; this.emit({ t: 'steal', who: r.id, from: p.from }); this.lastPass = null; }
          this.give(r);
        } else { b.state = 'loose'; b.vx = (p.tx - p.sx) / p.T * 0.5; b.vz = (p.tz - p.sz) / p.T * 0.5; b.vy = 0; }
      }
      return;
    }
    if (b.state === 'loose') {
      b.vy -= G * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      if (b.y < 0.12) { b.y = 0.12; b.vy = Math.abs(b.vy) * 0.55; b.vx *= 0.85; b.vz *= 0.85; if (b.vy < 0.6) b.vy = 0; }
      if (b.y <= 0.121 && b.vy === 0) { const f = Math.max(0, 1 - 2.2 * dt); b.vx *= f; b.vz *= f; } // rolling friction
      if (!this.inBounds(b.x, b.z)) { // out of bounds: last to touch loses it
        const to = this.otherSide(b.lastTouch);
        this.emit({ t: 'outOfBounds', side: b.lastTouch });
        this.startPossession(to, this.half ? 'check' : 'side', { x: b.x, z: b.z });
        return;
      }
      // grab: anyone who can reach it; rebounds are contested by weight
      const cands = [];
      for (const pl of this.ps) {
        if (!pl.onCourt || pl.act?.type === 'jumper') continue;
        const d = hyp(pl.x - b.x, pl.z - b.z);
        if (d < 0.95 && b.y < M.reboundReach(pl.p) + pl.y && !(b.vy > 1 && b.y > 2.6)) cands.push([pl, d]);
      }
      if (!cands.length) return;
      const off = (pl) => pl.side === b.lastTouch;
      let tot = 0; const w = cands.map(([pl, d]) => { const v = M.reboundWeight(pl.p, off(pl), d); tot += v; return v; });
      let r = this.R() * tot, k = 0; while (r > w[k]) r -= w[k++];
      const pl = cands[Math.min(k, cands.length - 1)][0];
      if (b.rimHit) { if (off(pl)) pl.stats.oreb++; else pl.stats.dreb++; this.emit({ t: 'rebound', who: pl.id, off: off(pl) }); }
      const keep = this.poss === pl.side;
      this.give(pl);
      if (keep && b.rimHit) this.shotClock = Math.max(this.shotClock, this.rules.offRebReset);
      if (this.half && this.rules.checkBall) this.sides[pl.side].needClear = !this.isThree(pl.x, pl.z, pl.side) && !(keep && b.rimHit && !this.ffa);
      if (this.ffa && this.rules.checkBall) this.sides[pl.side].needClear = !this.isThree(pl.x, pl.z, pl.side);
    }
  }

  checkViolations() {
    const h = this.holder();
    if (this.phase !== 'live') return;
    if (h) {
      if (!this.inBounds(h.x, h.z)) { this.turnover(h, 'out of bounds'); return; }
      const s = this.sides[h.side];
      if (s.needClear && this.isThree(h.x, h.z, h.side)) s.needClear = false; // took it back
    }
    if (this.shotClock <= 0 && (this.ball.state === 'held' || this.ball.state === 'pass')) {
      const pl = h || this.ps[this.ball.pass?.from ?? 0];
      this.emit({ t: 'shotClock', side: this.poss });
      this.turnover(pl, 'shot clock');
    }
  }

  endPeriod() {
    const r = this.rules;
    const [a, b] = this.sides;
    this.emit({ t: 'periodEnd', period: this.period });
    if (this.period >= r.periods && a.score !== b.score) { this.end(a.score > b.score ? 0 : 1); return; }
    this.period++;
    const ot = this.period > r.periods;
    this.clock = (ot ? r.otMinutes : r.periodMinutes) * 60;
    if (this.period === Math.floor(r.periods / 2) + 1 && !ot) this.flip = !this.flip; // halftime
    for (const s of this.sides) s.teamFouls = 0;
    this.arrow = 1 - this.arrow;
    for (const pl of this.ps) pl.stamina = Math.min(1, pl.stamina + (this.period === Math.floor(r.periods / 2) + 1 ? 0.5 : 0.2));
    this.emit({ t: 'period', period: this.period, ot });
    this.startPossession(this.arrow, 'period');
  }

  // ---------------------------------------------------------------- outputs
  boxScore(side) {
    return this.sides[side].roster.map((id) => { const pl = this.ps[id]; return { id, name: pl.p.name, pos: pl.p.pos, num: pl.p.number, ...pl.stats, min: Math.round(pl.stats.sec / 60) }; });
  }
  teamStats(side) {
    const t = blankStats();
    for (const id of this.sides[side].roster) for (const k of Object.keys(t)) t[k] += this.ps[id].stats[k];
    return t;
  }
}
