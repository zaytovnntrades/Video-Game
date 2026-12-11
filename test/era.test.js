import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../web/js/sim/rng.js';
import { newCareer, simGame, recordGame, myTeam, decide, train, checkAllStar, STAGES, perGame, legacyTier, trainCost } from '../web/js/meta/era.js';

const spec = { first: 'Test', last: 'Hooper', pos: 'SG', style: 'sharpshooter', height: 1.96, weight: 92, wingspan: 2.03, hand: 'R', number: 7, personality: 'competitor' };

function simCareer(seed, trainEvery = true) {
  const era = newCareer(spec, seed), R = mulberry32(seed), seen = new Set();
  for (let step = 0; step < 4000 && !era.done; step++) {
    seen.add(era.stage);
    if (era.decision) {
      const d = era.decision;
      decide(era, d.type === 'recruit' ? { offer: 0 } : d.type === 'draftChoice' ? { declare: era.seasonNo >= 1 } : d.type === 'freeAgency' ? { offer: 0, retire: era.age >= 35 } : d.type === 'nextSeason' ? { retire: era.age >= 35 } : {});
      continue;
    }
    const s = era.season, oppId = s.phase === 'regular' ? s.schedule[s.game].opp : s.playoffs.opp;
    const opp = s.league.find((t) => t.id === oppId);
    const r = simGame(R, myTeam(era), opp, { me: era.player, role: era.role, minutes: STAGES[era.stage].minutes, chem: era.chemistry });
    recordGame(era, r); checkAllStar(era);
    if (trainEvery) { const keys = ['threePoint', 'midRange', 'ballHandle', 'speed']; let k = 0; while (train(era, keys[k % 4]) && k < 40) k++; }
  }
  return { era, seen };
}

test('a whole career runs from high school to retirement', () => {
  const { era, seen } = simCareer(11);
  assert.ok(era.done, 'career ends');
  assert.deepEqual([...seen], ['hs', 'college', 'pro']);
  assert.equal(era.history.filter((h) => h.stage === 'hs').length, 2);
  assert.ok(era.history.some((h) => h.stage === 'college'));
  assert.ok(era.history.filter((h) => h.stage === 'pro').length >= 3);
  const peak = Math.max(...era.history.map((h) => h.ovr));
  assert.ok(peak > 70, 'player develops: peak ' + peak);
  assert.ok(era.awards.some((a) => /Drafted|undrafted/.test(a)));
  assert.ok(legacyTier(era));
});

test('season stats add up and the player is always on their team', () => {
  const era = newCareer(spec, 3), R = mulberry32(3);
  for (let i = 0; i < 5; i++) { const s = era.season; const r = simGame(R, myTeam(era), s.league.find((t) => t.id === s.schedule[s.game].opp), { me: era.player, role: era.role, minutes: 32 }); recordGame(era, r); }
  const L = era.season.stats, pg = perGame(L);
  assert.equal(L.g, 5); assert.equal(L.w + L.l, 5);
  assert.ok(pg.ppg > 0 && pg.ppg < 60);
  assert.ok(myTeam(era).players.some((p) => p.me));
  assert.ok(['Starter', 'Sixth man', 'Bench'].includes(era.role));
});

test('training spends XP and raises one rating', () => {
  const era = newCareer(spec, 5); era.xp = 10000;
  const before = era.player.a.threePoint, c = trainCost(before);
  assert.ok(train(era, 'threePoint'));
  assert.equal(era.player.a.threePoint, before + 1); assert.equal(era.xp, 10000 - c);
  era.xp = 0; assert.ok(!train(era, 'threePoint'), 'no XP, no training');
});

test('better players get more college offers and earlier draft picks', () => {
  const lo = simCareer(21, false).era, hi = simCareer(21, true).era;
  const pick = (e) => { const a = e.awards.find((x) => /Drafted #(\d+)/.test(x)); return a ? +a.match(/#(\d+)/)[1] : 61; };
  assert.ok(pick(hi) <= pick(lo), `trained ${pick(hi)} vs untrained ${pick(lo)}`);
});
