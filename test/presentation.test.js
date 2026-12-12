import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../web/js/sim/game.js';
import { makeRules } from '../web/js/sim/rules.js';
import { generateTeams } from '../web/js/sim/teams.js';
import { mulberry32 } from '../web/js/sim/rng.js';
import { Commentator, lastName } from '../web/js/client/commentary.js';
import { Recorder, replayGame } from '../web/js/client/replay.js';

const teams = generateTeams(1);
const mk = () => new Game({ sides: [teams[0], teams[1]], rules: makeRules('pro', { periodMinutes: 2 }), seed: 11 });

test('lastName copes with one-word, padded and empty names', () => {
  assert.equal(lastName('Ty Okafor'), 'Okafor');
  assert.equal(lastName('Zion'), 'Zion');
  assert.equal(lastName('  Ana  de  Vries '), 'Vries');
  assert.equal(lastName(''), 'Player');
});

test('commentary reads a whole game, never prints undefined, and never changes the result', () => {
  const plain = mk(); while (!plain.over) { plain.step({}); plain.events.length = 0; }
  const g = mk(), C = new Commentator(g, mulberry32(3)), R = new Recorder(g);
  const lines = [];
  let halves = 0, finals = 0;
  while (!g.over) {
    g.step({}); R.record();
    for (const e of g.events) {
      const l = C.line(e); if (l) lines.push(l.text);
      if (e.t === 'periodEnd' && e.period === g.rules.periods / 2) halves++;
      if (e.t === 'final') finals++;
    }
    g.events.length = 0;
  }
  assert.deepEqual([g.sides[0].score, g.sides[1].score], [plain.sides[0].score, plain.sides[1].score], 'same seed, same score');
  assert.ok(lines.length > 20, 'plenty of lines: ' + lines.length);
  for (const t of lines) assert.ok(!/undefined|NaN|\{|\}/.test(t), 'bad line: ' + t);
  assert.equal(halves, 1, 'one halftime trigger');
  assert.equal(finals, 1);
  // replay buffer: a clip of recorded frames plays back through a stand-in game
  const clip = R.clip(g.tick, 2);
  assert.ok(clip.length >= 100 && clip.length <= 125, 'clip length ' + clip.length);
  const proxy = replayGame(g, clip[0]);
  assert.equal(proxy.sides, g.sides); assert.equal(proxy.rules, g.rules);
  assert.equal(proxy.ps.length, g.ps.length);
  assert.equal(proxy.ps.filter((p) => p.onCourt).length, 10);
  assert.notEqual(proxy.ball, g.ball);
});
