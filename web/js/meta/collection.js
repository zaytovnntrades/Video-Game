// Player collection: every league player can be pulled as a card. Rarity comes from
// league rank (top 5% Legend, next 12% Epic, next 28% Rare, the rest Common). Owned
// cards are snapshots (league player ids repeat across leagues), and training is
// stored as deltas on top. Coins come from games and events (in-game only: there is
// no way to buy them). Packs give player cards and boost cards.
import { ATTR_KEYS, PLAYSTYLES, overall, clampAttr, makePlayer, POSITIONS } from '../sim/players.js';
import { mulberry32 } from '../sim/rng.js';
import { BOOSTS, BOOST_KEYS } from '../sim/boosts.js';

export const RARITY = {
  common: { name: 'Common', maxLvl: 3, sell: 40, cost: 1 },
  rare: { name: 'Rare', maxLvl: 4, sell: 120, cost: 1.3 },
  epic: { name: 'Epic', maxLvl: 5, sell: 350, cost: 1.7 },
  legend: { name: 'Legend', maxLvl: 6, sell: 1000, cost: 2.2 },
};
export const RARITY_KEYS = Object.keys(RARITY);

// id -> rarity for one league, by overall rank
export function rankRarity(teams) {
  const all = teams.flatMap((t) => t.players).slice().sort((a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
  const map = new Map(), n = all.length;
  all.forEach((p, i) => map.set(p.id, i < n * 0.05 ? 'legend' : i < n * 0.17 ? 'epic' : i < n * 0.45 ? 'rare' : 'common'));
  return map;
}

// the pool packs draw from: [{ p, rarity, team }]
export function cardPool(teams) {
  const rr = rankRarity(teams);
  return teams.flatMap((t) => t.players.map((p) => ({ p, rarity: rr.get(p.id), team: { name: t.name, abbr: t.abbr, color: t.color, color2: t.color2 } })));
}

export function makeCard(entry, R, from = 0) {
  return { uid: Math.floor(R() * 2 ** 31).toString(36) + Math.floor(R() * 2 ** 31).toString(36), rarity: entry.rarity, lvl: 1, up: {}, p: JSON.parse(JSON.stringify(entry.p)), team: { ...entry.team }, from };
}

// the card as a playable player: snapshot + training
export function cardPlayer(card) {
  const p = { ...card.p, a: { ...card.p.a } };
  for (const [k, v] of Object.entries(card.up)) p.a[k] = clampAttr(p.a[k] + v);
  p.ovr = overall(p); p.card = card.uid; p.rarity = card.rarity;
  return p;
}

// ---------------------------------------------------------------- training
export const upgradeCost = (card) => Math.round([150, 300, 600, 1000, 1600][card.lvl - 1] * RARITY[card.rarity].cost) || Infinity;
export const canUpgrade = (card) => card.lvl < RARITY[card.rarity].maxLvl;
// +2 to four attributes, weighted toward the card's playstyle, then +1 overall feel
export function applyUpgrade(card, R) {
  if (!canUpgrade(card)) return null;
  const style = Object.keys(PLAYSTYLES[card.p.style].boost);
  const picks = new Set();
  while (picks.size < 4) picks.add(R() < 0.7 && style.length ? style[Math.floor(R() * style.length)] : ATTR_KEYS[Math.floor(R() * ATTR_KEYS.length)]);
  if (picks.size < 4) for (const k of ATTR_KEYS) if (picks.size < 4) picks.add(k);
  const gained = {};
  for (const k of picks) { const room = 99 - (card.p.a[k] + (card.up[k] || 0)); const v = Math.max(0, Math.min(2, room)); card.up[k] = (card.up[k] || 0) + v; gained[k] = v; }
  card.lvl++;
  return gained;
}

// ---------------------------------------------------------------- packs
export const PACKS = {
  starter: { name: 'Starter Crate', cost: 0, cards: 5, odds: { common: 0.62, rare: 0.3, epic: 0.07, legend: 0.01 }, guarantee: 'rare', boosts: 3, once: true, positions: true, desc: 'Free: one player at every position plus 3 boost cards.' },
  standard: { name: 'Street Pack', cost: 600, cards: 4, odds: { common: 0.6, rare: 0.3, epic: 0.08, legend: 0.02 }, boosts: 1, desc: '4 players + 1 boost card.' },
  premium: { name: 'All-Star Pack', cost: 1800, cards: 4, odds: { common: 0.15, rare: 0.52, epic: 0.26, legend: 0.07 }, guarantee: 'epic', boosts: 1, desc: '4 players, at least one Epic, + 1 boost card.' },
  boosts: { name: 'Boost Box', cost: 350, cards: 0, boosts: 3, desc: '3 boost cards.' },
};
const BOOST_ODDS = { common: 0.55, rare: 0.3, epic: 0.12, legend: 0.03 };
const roll = (R, odds) => { let x = R(); for (const k of RARITY_KEYS) { x -= odds[k] || 0; if (x < 0) return k; } return 'common'; };
const rank = (r) => RARITY_KEYS.indexOf(r);

// owned: existing cards (duplicates of the same league player convert to coins)
export function openPack(key, R, pool, owned = [], from = 0) {
  const P = PACKS[key], cards = [], dupes = [];
  const have = new Set(owned.map((c) => c.from + ':' + c.p.id));
  const drawn = new Set(); // never the same player twice in one pack
  const take = (rarity, pos) => {
    let cand = pool.filter((e) => e.rarity === rarity && (!pos || e.p.pos === pos) && !drawn.has(e));
    if (!cand.length) cand = pool.filter((e) => (!pos || e.p.pos === pos) && !drawn.has(e));
    return cand[Math.floor(R() * cand.length)];
  };
  const rars = Array.from({ length: P.cards }, () => roll(R, P.odds));
  if (P.guarantee && rars.length && !rars.some((r) => rank(r) >= rank(P.guarantee))) rars[Math.floor(R() * rars.length)] = P.guarantee;
  rars.forEach((r, i) => {
    const e = take(r, P.positions ? POSITIONS[i % 5] : null);
    drawn.add(e);
    const key2 = from + ':' + e.p.id;
    if (have.has(key2)) dupes.push({ name: e.p.name, rarity: e.rarity, coins: RARITY[e.rarity].sell });
    else { have.add(key2); cards.push(makeCard(e, R, from)); }
  });
  const boosts = Array.from({ length: P.boosts }, () => { const r = roll(R, BOOST_ODDS); const ks = BOOST_KEYS.filter((k) => BOOSTS[k].rarity === r); return ks[Math.floor(R() * ks.length)]; });
  return { cards, dupes, boosts, coins: dupes.reduce((s, d) => s + d.coins, 0) };
}

// ---------------------------------------------------------------- crew (your dream team)
// players for a game: the crew's chosen cards (best first), padded with walk-ons
export function crewTeam(save, size = 12) {
  const byId = new Map(save.cards.map((c) => [c.uid, c]));
  const players = save.crew.cards.map((u) => byId.get(u)).filter(Boolean).map(cardPlayer);
  const R = mulberry32(4242);
  for (let k = 0; players.length < 5; k++) {
    const p = makePlayer(R, POSITIONS[players.length % 5], { quality: 58, id: 'walkon' + k }); p.walkOn = true; p.name = 'Walk-on ' + p.name.split(' ')[1]; players.push(p);
  }
  const c = save.crew;
  return { id: 'crew', name: c.name, abbr: c.name.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 3).toUpperCase() || 'YOU', color: c.color, color2: c.color2, players: players.slice(0, size), identity: 'playmaking', street: true };
}
// best lineup of n from a team: top overall, one per position where possible
export function bestLineup(team, n) {
  const idx = team.players.map((_, k) => k).sort((a, b) => team.players[b].ovr - team.players[a].ovr);
  if (n < 5) return idx.slice(0, n);
  const out = [];
  for (const pos of POSITIONS) { const k = idx.find((i) => !out.includes(i) && team.players[i].pos === pos); if (k != null) out.push(k); }
  for (const k of idx) if (out.length < n && !out.includes(k)) out.push(k);
  return out.slice(0, n);
}

// ---------------------------------------------------------------- rewards & reputation
const DIFF_MULT = { rookie: 0.6, semipro: 0.8, pro: 1, allstar: 1.2, superstar: 1.5, hof: 1.9 };
export function gameReward({ won, margin = 0, difficulty = 'allstar', mode = 'exhibition' }) {
  const m = DIFF_MULT[difficulty] ?? 1, street = mode === 'street';
  const coins = Math.round(((won ? 150 + Math.min(15, Math.max(0, margin)) * 6 : 50) * m * (street ? 1 : 0.8)) / 5) * 5;
  const rep = street ? Math.round((won ? 30 : 6) * m) : 0;
  return { coins, rep };
}
export const REP_TIERS = [
  { name: 'Unknown', at: 0 }, { name: 'Hooper', at: 60 }, { name: 'Local Legend', at: 180 },
  { name: 'City Star', at: 400 }, { name: 'Street King', at: 800 }, { name: 'Playground Legend', at: 1500 },
];
export function repTier(rep) {
  let i = 0; while (i + 1 < REP_TIERS.length && rep >= REP_TIERS[i + 1].at) i++;
  const next = REP_TIERS[i + 1];
  return { i, name: REP_TIERS[i].name, next: next?.name || null, need: next ? next.at - rep : 0, progress: next ? (rep - REP_TIERS[i].at) / (next.at - REP_TIERS[i].at) : 1 };
}
