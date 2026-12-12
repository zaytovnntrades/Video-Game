import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, blankInput } from '../web/js/sim/game.js';
import { makeRules, RULESETS } from '../web/js/sim/rules.js';
import { generateTeams } from '../web/js/sim/teams.js';
import { ATTR_KEYS, PLAYSTYLES, PLAYSTYLE_KEYS, NAME_BLOCKLIST, randomPlayer, makePlayer } from '../web/js/sim/players.js';
import * as M from '../web/js/sim/model.js';
import { mulberry32 } from '../web/js/sim/rng.js';

const teams = generateTeams(1);
function play(g, max = 60 * 60 * 40) { let t = 0; while (!g.over && t < max) { g.step({}); g.events.length = 0; t++; } return t; }
const withA = (k, v, base = randomPlayer(7, 'SF')) => ({ ...base, a: { ...base.a, [k]: v } });

test('rulesets carry the key numbers', () => {
  assert.equal(RULESETS.pro.shotClock, 24); assert.equal(RULESETS.pro.offRebReset, 14); assert.equal(RULESETS.pro.foulLimit, 6); assert.equal(RULESETS.pro.periods, 4);
  assert.equal(RULESETS.college.shotClock, 30); assert.equal(RULESETS.college.offRebReset, 20); assert.equal(RULESETS.college.periods, 2); assert.equal(RULESETS.college.foulLimit, 5);
  assert.equal(RULESETS.highschool.periodMinutes, 8); assert.equal(RULESETS.highschool.foulLimit, 5);
  assert.ok(RULESETS.pro.three > RULESETS.college.three && RULESETS.college.three > RULESETS.highschool.three);
  assert.equal(makeRules('pro', { periodMinutes: 3 }).periodMinutes, 3);
});

test('20 teams x 12 players: 2 PG, 2 SG, 2 SF, 2 PF, 2 C and 2 utility; names fictional and unique', () => {
  assert.equal(teams.length, 20);
  const names = new Set();
  for (const t of teams) {
    assert.equal(t.players.length, 12);
    const c = {}; for (const p of t.players.slice(0, 10)) c[p.pos] = (c[p.pos] || 0) + 1;
    assert.deepEqual(c, { PG: 2, SG: 2, SF: 2, PF: 2, C: 2 });
    assert.equal(t.players.filter((p) => p.utility).length, 2);
    assert.equal(new Set(t.players.map((p) => p.number)).size, 12, 'unique jersey numbers');
    for (const p of t.players) {
      assert.ok(!NAME_BLOCKLIST.has(p.name)); assert.ok(!names.has(p.name), p.name); names.add(p.name);
      for (const k of ATTR_KEYS) assert.ok(p.a[k] >= 25 && p.a[k] <= 99);
      assert.ok(p.ovr >= 40 && p.ovr <= 99);
    }
  }
  assert.equal(names.size, 240);
  assert.equal(new Set(teams.map((t) => t.name)).size, 20);
});

test('every one of the 26 attributes changes the thing it names', () => {
  const lo = (k) => withA(k, 25), hi = (k) => withA(k, 99);
  const d = randomPlayer(3, 'SF');
  const up = (k, f) => assert.ok(f(hi(k)) > f(lo(k)), `${k} should raise its stat`);
  const down = (k, f) => assert.ok(f(hi(k)) < f(lo(k)), `${k} should lower its stat`);
  for (const k of ['closeShot', 'layup', 'drivingDunk', 'standingDunk', 'midRange', 'threePoint']) up(k, (p) => M.shotChance(p, k, { dist: 3 }));
  up('freeThrow', (p) => M.ftChance(p));
  down('ballHandle', (p) => M.stealChance(d, p)); up('ballHandle', (p) => M.moveShake(p, d));
  down('passAccuracy', (p) => M.interceptChance(d, p, 0.3)); up('passAccuracy', (p) => M.passSpeed(p));
  up('offRebound', (p) => M.reboundWeight(p, true, 0.5)); up('defRebound', (p) => M.reboundWeight(p, false, 0.5));
  up('perimeterD', (p) => M.contest(p, 1.2, 'threePoint')); up('interiorD', (p) => M.contest(p, 1.2, 'layup'));
  up('steal', (p) => M.stealChance(p, d)); up('block', (p) => M.blockChance(p, d, 'layup', 0.6));
  up('speed', (p) => M.maxSpeed(p, false)); up('acceleration', (p) => M.accel(p));
  up('strength', (p) => M.shotChance(p, 'layup', { c: 0.6 })); up('vertical', (p) => M.reboundReach(p));
  down('stamina', (p) => M.drain(p, true, 1)); up('agility', (p) => M.lateral(p));
  up('iq', (p) => M.shotSelectivity(p)); down('vision', (p) => M.visionError(p));
  up('clutch', (p) => M.shotChance(p, 'midRange', { clutch: true })); down('awareness', (p) => M.helpDelay(p));
  up('leadership', (p) => M.leadershipBonus([p]));
  // every listed attribute was checked
  assert.equal(ATTR_KEYS.length, 26);
});

test('each playstyle boosts its attributes and its perk does something', () => {
  const R = mulberry32(5);
  for (const k of PLAYSTYLE_KEYS) {
    const p = makePlayer(R, 'SF', { style: k, quality: 60, spread: 0 });
    for (const a of Object.keys(PLAYSTYLES[k].boost)) assert.ok(p.a[a] >= 52, `${k} ${a}`);
  }
  const base = randomPlayer(9, 'SG'), def = randomPlayer(10, 'SF');
  const as = (style) => ({ ...base, style });
  assert.ok(M.releaseWindow(as('sharpshooter')) > M.releaseWindow(as('none')));
  assert.ok(M.shotChance(as('slasher'), 'layup', { c: 0.6 }) > M.shotChance(as('none'), 'layup', { c: 0.6 }));
  assert.ok(M.shotChance(as('post'), 'closeShot') > M.shotChance(as('none'), 'closeShot'));
  assert.ok(M.contest({ ...def, style: 'twoWay' }, 1, 'midRange') > M.contest({ ...def, style: 'none' }, 1, 'midRange'));
  assert.ok(M.moveShake(base, { ...def, style: 'lockdown' }) < M.moveShake(base, { ...def, style: 'none' }));
  assert.ok(M.blockChance({ ...def, style: 'rimProtector' }, base, 'layup', 0.5) > M.blockChance({ ...def, style: 'none' }, base, 'layup', 0.5));
  assert.ok(M.recover(as('superstar'), 1) > M.recover(as('none'), 1));
});

test('league batch: games finish with believable box scores', () => {
  const S = { fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, tov: 0, ast: 0, pts: 0 };
  for (let i = 0; i < 16; i++) {
    const g = new Game({ sides: [teams[i], teams[(i + 5) % 20]], rules: makeRules('pro', { periodMinutes: 2 }), seed: i + 1 });
    play(g);
    assert.ok(g.over, `game ${i} ended`);
    assert.notEqual(g.sides[0].score, g.sides[1].score);
    for (const s of [0, 1]) { const t = g.teamStats(s); for (const k of Object.keys(S)) S[k] += t[k]; }
    for (const pl of g.ps) assert.ok(Number.isFinite(pl.x + pl.z + pl.stamina));
  }
  const fg = S.fgm / S.fga, tp = S.tpm / S.tpa;
  assert.ok(fg > 0.38 && fg < 0.53, `FG% ${fg}`);
  assert.ok(tp > 0.26 && tp < 0.44, `3P% ${tp}`);
  assert.ok(S.ast > S.fgm * 0.35, 'teams share the ball');
  assert.ok(S.tpa / S.fga > 0.2 && S.tpa / S.fga < 0.5, 'shot mix');
});

test('no side bias: identical rosters split their games', () => {
  let w0 = 0;
  for (let i = 0; i < 40; i++) {
    const t = teams[i % 20];
    const g = new Game({ sides: [t, { ...t, name: 'Mirror' }], rules: makeRules('pro', { periodMinutes: 1.5 }), seed: 300 + i });
    play(g);
    if (g.winner === 0) w0++;
  }
  assert.ok(w0 >= 12 && w0 <= 28, `side 0 won ${w0}/40`);
});

test('difficulty levels rank in order (Hall of Fame CPU beats Rookie CPU)', () => {
  let hof = 0;
  for (let i = 0; i < 16; i++) {
    const t = teams[i % 20];
    const g = new Game({ sides: [t, { ...t, name: 'Clone' }], rules: makeRules('pro', { periodMinutes: 1.5 }), seed: 500 + i });
    for (const pl of g.ps) pl.p.mult = pl.side === 0 ? M.DIFFICULTY.hof.cpu : M.DIFFICULTY.rookie.cpu;
    play(g);
    if (g.winner === 0) hof++;
  }
  assert.ok(hof >= 12, `HoF won ${hof}/16`);
  const order = M.DIFFICULTY_KEYS.map((k) => M.DIFFICULTY[k].cpu);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test('streetball half-court games end at the target, win by two', () => {
  for (const size of [1, 3]) for (let i = 0; i < 3; i++) {
    const a = teams[i], b = teams[i + 9];
    const pick = (t) => ({ ...t, players: t.players.slice(0, size === 1 ? 1 : 12) });
    const g = new Game({ sides: [pick(a), pick(b)], rules: makeRules('street', { teamSize: size, winScore: 11 }), seed: 70 + i });
    play(g);
    assert.ok(g.over);
    const [x, y] = g.sides.map((s) => s.score), w = Math.max(x, y), l = Math.min(x, y);
    assert.ok(w >= 11 && w - l >= 2, `${x}-${y}`);
  }
});

test('21: 3-5 players, first to exactly 21 wins', () => {
  for (const n of [3, 5]) {
    const sides = Array.from({ length: n }, (_, k) => ({ name: 'P' + k, players: [teams[k].players[k]] }));
    const g = new Game({ sides, rules: makeRules('twentyOne', { teamSize: 1 }), seed: 21 + n });
    play(g);
    assert.ok(g.over);
    assert.equal(g.sides[g.winner].score, 21);
    assert.ok(g.sides.every((s) => s.score <= 21));
  }
});

test('team fouls: the bonus sends the fouled player to the line', () => {
  const g = new Game({ sides: [teams[0], teams[1]], rules: makeRules('pro', { periodMinutes: 2 }), seed: 2 });
  while (g.phase !== 'live') g.step({});
  const def = g.ps.find((p) => p.onCourt && p.side !== g.poss), vic = g.holder();
  g.sides[def.side].teamFouls = 4;
  g.foul(def, vic);
  assert.equal(g.phase, 'ft');
  assert.equal(g.ft.left, 2);
  // below the bonus: side out instead
  const g2 = new Game({ sides: [teams[0], teams[1]], rules: makeRules('pro', { periodMinutes: 2 }), seed: 2 });
  while (g2.phase !== 'live') g2.step({});
  const d2 = g2.ps.find((p) => p.onCourt && p.side !== g2.poss);
  g2.foul(d2, g2.holder());
  assert.equal(g2.phase, 'dead');
});

test('shot clock: a team that never shoots turns it over', () => {
  const g = new Game({ sides: [teams[0], teams[1]], rules: makeRules('pro', { periodMinutes: 5 }), seed: 3, humans: [0, 1] });
  let violation = false;
  for (let t = 0; t < 60 * 40 && !violation; t++) { g.step({ 0: blankInput(), 1: blankInput() }); violation = g.events.some((e) => e.t === 'shotClock'); g.events.length = 0; }
  assert.ok(violation);
});

test('co-op: two controllers on one team drive two different players', () => {
  const g = new Game({ sides: [teams[0], teams[1]], rules: makeRules('pro', { periodMinutes: 2 }), seed: 4, humans: [0], controllers: { 0: 2 } });
  for (let t = 0; t < 200; t++) g.step({ 0: [blankInput(), blankInput()] });
  const s = g.sides[0];
  assert.equal(s.ctrls.length, 2);
  assert.notEqual(s.ctrls[0], s.ctrls[1]);
  // controller 2 moves its own player
  const p2 = g.ps[s.ctrls[1]], x0 = p2.x;
  for (let t = 0; t < 60; t++) g.step({ 0: [blankInput(), { ...blankInput(), mx: 1 }] });
  assert.ok(Math.abs(g.ps[s.ctrls[1]].x - x0) > 1 || g.ps[s.ctrls[1]] !== p2);
});

test('lineups: chosen starters take the floor in position order; manual subs work', () => {
  const t = teams[2];
  const lineup = [9, 8, 5, 1, 7]; // C, PF, PG, SG, SF picked out of order
  const g = new Game({ sides: [{ ...t, lineup }, teams[3]], rules: makeRules('pro', { periodMinutes: 2 }), seed: 5 });
  const pos = g.onCourt(0).map((p) => p.p.pos);
  assert.deepEqual(pos, ['PG', 'SG', 'SF', 'PF', 'C']);
  assert.deepEqual(g.onCourt(0).map((p) => p.p.id).sort(), lineup.map((k) => t.players[k].id).sort());
  const out = g.sides[0].onCourt[0], bench = g.sides[0].roster.find((id) => !g.ps[id].onCourt);
  assert.ok(g.substitute(0, out, bench));
  assert.ok(g.ps[bench].onCourt && !g.ps[out].onCourt);
  assert.ok(!g.substitute(0, out, bench), 'cannot sub a player who is already in');
});

test('career lock: the human only controls their own player, who is never subbed for fatigue', () => {
  const T = generateTeams(5);
  const g = new Game({ sides: [T[0], T[1]], rules: makeRules('highschool', { periodMinutes: 2 }), seed: 9, humans: [0], lock: { 0: 8 } });
  const me = g.sides[0].roster[8];
  assert.ok(g.ps[me].onCourt, 'locked player starts');
  for (let i = 0; i < 60 * 200 && !g.over; i++) { g.step({ 0: blankInput() }); assert.ok([me, -1].includes(g.sides[0].ctrl), "never controls a teammate"); }
  assert.ok(g.ps[me].onCourt || g.ps[me].out, 'still on the floor unless fouled out');
});

test('alley-oops: lobs to cutters get caught in the air and slammed, with an assist', async () => {
  const { setOopChance, OOP_CHANCE } = await import('../web/js/sim/game.js');
  const prev = OOP_CHANCE; setOopChance(1);
  try {
    const teams = generateTeams(3);
    let oops = 0, slams = 0;
    for (let k = 0; k < 2 && slams === 0; k++) {
      const g = new Game({ sides: [teams[k], teams[k + 6]], rules: { ...RULESETS.pro, periodMinutes: 2 }, seed: 11 + k });
      while (!g.over && g.time < 2400) {
        g.step({});
        for (const e of g.events) {
          if (e.t === 'oop') oops++;
          if (e.t === 'score' && e.oop) { slams++; assert.ok(e.kind.includes('Dunk')); assert.ok(e.assist >= 0 && e.assist !== e.who, 'the lob counts as an assist'); }
        }
        g.events.length = 0;
      }
    }
    assert.ok(oops > 0, 'some lobs were caught');
    assert.ok(slams > 0, 'some alley-oops were scored');
  } finally { setOopChance(prev); }
});
