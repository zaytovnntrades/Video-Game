import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../web/js/sim/game.js';
import { makeRules } from '../web/js/sim/rules.js';
import { generateTeams } from '../web/js/sim/teams.js';
import { mulberry32 } from '../web/js/sim/rng.js';
import * as M from '../web/js/sim/model.js';
import { BOOSTS } from '../web/js/sim/boosts.js';
import { rankRarity, cardPool, openPack, cardPlayer, applyUpgrade, upgradeCost, canUpgrade, crewTeam, bestLineup, gameReward, repTier, RARITY } from '../web/js/meta/collection.js';
import { generateCrews, CUPS, makeBracket, advanceBracket, userMatch, featuredCup } from '../web/js/meta/street.js';
import { migrate, freshSave, SAVE_VERSION } from '../web/js/meta/save.js';

const teams = generateTeams(1);
const pool = cardPool(teams);
function play(g, max = 60 * 60 * 40) { let t = 0; while (!g.over && t < max) { g.step({}); g.events.length = 0; t++; } return t; }

test('rarity follows league rank: ~5% legend, ~12% epic, ~28% rare', () => {
  const rr = rankRarity(teams), c = {};
  for (const r of rr.values()) c[r] = (c[r] || 0) + 1;
  assert.equal(c.legend, 12); assert.equal(c.epic, 29); assert.equal(c.rare, 67); assert.equal(c.common, 132);
  const ovr = (r) => pool.filter((e) => e.rarity === r).map((e) => e.p.ovr);
  assert.ok(Math.min(...ovr('legend')) >= Math.max(...ovr('epic')), 'every legend rates at least as high as every epic');
});

test('packs: starter gives one player per position, guarantees, duplicates turn into coins', () => {
  const R = mulberry32(5);
  const st = openPack('starter', R, pool, []);
  assert.deepEqual(st.cards.map((c) => c.p.pos), ['PG', 'SG', 'SF', 'PF', 'C']);
  assert.ok(st.cards.some((c) => ['rare', 'epic', 'legend'].includes(c.rarity)));
  assert.equal(st.boosts.length, 3); for (const b of st.boosts) assert.ok(BOOSTS[b]);
  for (let i = 0; i < 30; i++) assert.ok(openPack('premium', R, pool, []).cards.some((c) => ['epic', 'legend'].includes(c.rarity)), 'premium guarantees an epic');
  // a pack opened when you own everything converts every card to coins
  const owned = pool.map((e) => ({ from: 0, p: e.p }));
  const all = openPack('standard', R, pool, owned);
  assert.equal(all.cards.length, 0); assert.equal(all.dupes.length, 4); assert.ok(all.coins >= 4 * RARITY.common.sell);
});

test('training: upgrades raise ratings, cost more each level and stop at the rarity cap', () => {
  const R = mulberry32(9);
  const card = openPack('standard', R, pool, []).cards[0];
  const before = cardPlayer(card).ovr, costs = [];
  while (canUpgrade(card)) { costs.push(upgradeCost(card)); applyUpgrade(card, R); }
  assert.equal(card.lvl, RARITY[card.rarity].maxLvl);
  assert.ok(cardPlayer(card).ovr > before, 'overall goes up');
  for (let i = 1; i < costs.length; i++) assert.ok(costs[i] > costs[i - 1]);
  assert.equal(applyUpgrade(card, R), null);
  assert.ok(Object.values(cardPlayer(card).a).every((v) => v <= 99));
});

test('crew: cards become a playable team, padded with walk-ons; best lineup covers positions', () => {
  const s = freshSave(), R = mulberry32(3);
  const { cards } = openPack('starter', R, pool, []);
  s.cards = cards.slice(0, 3); s.crew.cards = s.cards.map((c) => c.uid);
  const t = crewTeam(s);
  assert.equal(t.players.length, 5); assert.equal(t.players.filter((p) => p.walkOn).length, 2);
  const lu = bestLineup(t, 5);
  assert.deepEqual(lu.map((k) => t.players[k].pos).sort(), ['C', 'PF', 'PG', 'SF', 'SG']);
  const g = new Game({ sides: [{ ...t, lineup: lu }, teams[4]], rules: makeRules('street', { teamSize: 5, winScore: 11 }), seed: 2 });
  play(g); assert.ok(g.over);
});

test('boost cards: bonuses apply to ratings, expire, respect the cooldown, refill energy', () => {
  const g = new Game({ sides: [teams[0], teams[1]], rules: makeRules('pro', { periodMinutes: 2 }), seed: 4, cards: true, decks: { 0: ['heatCheck', 'secondWind', 'clamps'] }, manualCards: [0] });
  while (g.phase !== 'live') g.step({});
  const pl = g.onCourt(0)[0], base = M.att(pl.p, 'threePoint');
  assert.ok(g.useBoost(0, 0));
  assert.equal(M.att(pl.p, 'threePoint'), Math.min(115, base + BOOSTS.heatCheck.bonus.threePoint));
  assert.equal(g.useBoost(0, 1), false, 'cooldown blocks a second card');
  assert.equal(g.useBoost(0, 0), false, 'a card is single use');
  for (let i = 0; i < 60 * 21; i++) g.step({});
  assert.equal(M.att(pl.p, 'threePoint'), base, 'the boost wore off');
  for (const p of g.onCourt(0)) p.stamina = 0.3;
  assert.ok(g.useBoost(0, 1));
  assert.ok(g.onCourt(0).every((p) => p.stamina >= 0.74));
});

test('boost cards: the CPU plays its deck, and boosts make a real difference', () => {
  let used = 0;
  for (let s = 0; s < 6; s++) {
    const g = new Game({ sides: [teams[2], teams[3]], rules: makeRules('pro', { periodMinutes: 2 }), seed: 100 + s, cards: true, difficulty: 'hof' });
    while (!g.over) { g.step({}); used += g.events.filter((e) => e.t === 'boost').length; g.events.length = 0; }
  }
  assert.ok(used >= 12, `CPU used ${used} boost cards in 6 games`);
  const base = { ...teams[0].players[0], a: { ...teams[0].players[0].a } };
  const boosted = { ...base, bst: BOOSTS.heatCheck.bonus };
  assert.ok(M.shotChance(boosted, 'threePoint', { dist: 7.3 }) > M.shotChance(base, 'threePoint', { dist: 7.3 }) + 0.03);
});

test('rewards & reputation: winning pays more, harder pays more, tiers climb', () => {
  const w = gameReward({ won: true, margin: 8, difficulty: 'allstar', mode: 'street' }), l = gameReward({ won: false, difficulty: 'allstar', mode: 'street' });
  assert.ok(w.coins > l.coins && w.rep > l.rep);
  assert.ok(gameReward({ won: true, difficulty: 'hof', mode: 'street' }).coins > gameReward({ won: true, difficulty: 'rookie', mode: 'street' }).coins);
  assert.equal(repTier(0).name, 'Unknown'); assert.equal(repTier(60).name, 'Hooper'); assert.equal(repTier(5000).name, 'Playground Legend');
  assert.ok(repTier(100).progress > 0 && repTier(100).progress < 1);
});

test('streetball: crews, cups and brackets play out to one champion', () => {
  const crews = generateCrews(7);
  assert.equal(crews.length, 16);
  assert.ok(crews[15].players[0].ovr > crews[0].players[0].ovr);
  assert.equal(new Set(crews.map((c) => c.name)).size, 16);
  assert.ok(CUPS.some((c) => c.id === featuredCup(new Date('2026-12-11'))));
  const teamOf = (id) => (id === 'crew' ? user : crews.find((c) => c.id === id));
  const user = { ...crews[8], id: 'crew' };
  for (const cup of CUPS) {
    const R = mulberry32(cup.teams);
    const br = makeBracket(R, cup, user, crews);
    assert.equal(br.teams.length, cup.teams);
    let guard = 0;
    while (!br.done && guard++ < 5) { const m = userMatch(br); advanceBracket(br, R, teamOf, cup.format, 21, m ? [21, 15] : null); }
    assert.ok(br.done); assert.equal(br.champion, 0, 'the user won every game, so is champion');
  }
  const br = makeBracket(mulberry32(1), CUPS[3], user, crews);
  advanceBracket(br, mulberry32(2), teamOf, 3, 21, [10, 21]);
  assert.ok(br.done && !br.alive && br.champion !== 0, 'a loss knocks you out and the rest is simulated');
});

test('save: v1 saves migrate (settings and lineups kept), fresh saves are current', () => {
  const old = { v: 1, leagueSeed: 99, lineups: { t1: [0, 1] }, settings: { volume: 0.2, difficulty: 'pro', minutes: 5, camera: 'behind', autoSubs: false } };
  const m = migrate(old);
  assert.equal(m.v, SAVE_VERSION); assert.equal(m.leagueSeed, 99); assert.deepEqual(m.lineups, { t1: [0, 1] });
  assert.equal(m.settings.volume, 0.2); assert.equal(m.coins, 1000); assert.deepEqual(m.cards, []);
  assert.equal(migrate(null).v, SAVE_VERSION); assert.equal(migrate({ v: 99 }).coins, 1000);
});
