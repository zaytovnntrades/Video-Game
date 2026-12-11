// Streetball world: venues (unlocked by reputation), rival crews, cups (bracket
// tournaments with prizes, one featured each week) and quick results for the
// matches you don't play.
import { mulberry32 } from '../sim/rng.js';
import { makePlayer, POSITIONS } from '../sim/players.js';

export const VENUES = {
  playground: { name: 'Neighborhood Park', rep: 0, desc: 'Cracked asphalt, chain-link and the whole block watching.' },
  school: { name: 'Schoolyard', rep: 0, desc: 'Painted blacktop behind the brick school, after the bell.' },
  rec: { name: 'Rec Center', rep: 60, desc: 'Indoor gym, pull-out bleachers, squeaky floor.' },
  beach: { name: 'Boardwalk Beach', rep: 180, desc: 'Sun, sand on the court and the ocean behind the hoop.' },
  rooftop: { name: 'Skyline Rooftop', rep: 400, desc: 'A caged court on top of the city at sunset.' },
  night: { name: 'Midnight Cage', rep: 600, desc: 'Under the floodlights after dark. Only the best get next.' },
  champ: { name: 'The Pit', rep: 800, desc: 'The championship stage: an asphalt court in a packed arena.' },
};
export const VENUE_KEYS = Object.keys(VENUES);
export const OUTFITS = { playground: 'tank', school: 'tee', rec: 'pro', beach: 'shirtless', rooftop: 'hoodie', night: 'tee', champ: 'tank' };

// original crew names and nicknames (no real streetball tour names)
const CREW_A = ['Concrete', 'Blacktop', 'Southside', 'East End', 'Cage', 'Asphalt', 'Night Shift', 'Iron Gate', 'Corner Store', 'Uptown', 'Bridge', 'Rail Yard', 'Riverside', 'Hilltop', 'Boardwalk', 'Block Party'];
const CREW_B = ['Kings', 'Wolves', 'Hustlers', 'Bandits', 'Saints', 'Ghosts', 'Royals', 'Rebels', 'Crew', 'Syndicate', 'Squad', 'Ballers', 'Outlaws', 'Phantoms', 'Hawks', 'Dynasty'];
const NICKS = ['Jet', 'Hammer', 'Smooth', 'Ghost', 'Ice', 'Boogie', 'Flash', 'Tank', 'Bounce', 'Stretch', 'Lefty', 'Silk', 'Rocket', 'Showtime', 'Glide', 'Wheels', 'Shadow', 'Truth', 'Buckets', 'Highrise', 'Dime', 'Pepper', 'Smoke', 'Butter', 'Snipes', 'Mayor', 'Deacon', 'Sarge', 'Slim', 'Breeze', 'Tricks', 'Bishop', 'Junior', 'Cash', 'Velvet', 'Thunder'];
const PAL = [['#ff6b1a', '#1b1f2a'], ['#00d1b2', '#101820'], ['#ffd400', '#111111'], ['#ff3d7f', '#14213d'], ['#7b2ff7', '#f1f1f1'], ['#2ec4b6', '#ff9f1c'], ['#e63946', '#f1faee'], ['#3a86ff', '#ffbe0b'], ['#06d6a0', '#073b4c'], ['#f72585', '#4cc9f0'], ['#8ac926', '#1d3557'], ['#fb5607', '#ffffff']];

// rival crews, weakest to strongest; 8 players each (one per position + bench)
export function generateCrews(seed = 7, n = 16) {
  const R = mulberry32(seed >>> 0);
  const a = CREW_A.slice(), b = CREW_B.slice(), nick = NICKS.slice();
  const take = (arr) => arr.splice(Math.floor(R() * arr.length), 1)[0] ?? 'X';
  return Array.from({ length: n }, (_, i) => {
    const q = 56 + (i / (n - 1)) * 26; // 56..82
    const venue = ['playground', 'school', 'rec', 'beach', 'rooftop', 'night', 'champ'][Math.min(6, Math.floor((i / n) * 7))];
    const [c1, c2] = PAL[i % PAL.length];
    const players = [...POSITIONS, 'PG', 'SF', 'PF'].map((pos, k) => {
      const p = makePlayer(R, pos, { quality: q + (k < 5 ? 3 : -3) + (R() - 0.5) * 6, id: `s${i}p${k}` });
      if (!nick.length) nick.push(...NICKS);
      p.nick = take(nick); p.name = `"${p.nick}" ${p.name.split(' ')[1]}`;
      return p;
    });
    const name = `${take(a)} ${take(b)}`;
    return { id: `s${i}`, name, abbr: name.split(' ').map((w) => w[0]).join('').slice(0, 3).toUpperCase(), color: c1, color2: c2, players, tier: i, home: venue, identity: 'athletic', street: true };
  });
}

// cups: bracket events. teams = bracket size; tier = which crews you meet
export const CUPS = [
  { id: 'parkOpen', name: 'Park Open', venue: 'playground', format: 3, teams: 4, rep: 0, entry: 0, tier: [0, 5], prize: { coins: 500, rep: 50, pack: null } },
  { id: 'schoolKing', name: 'King of the Schoolyard', venue: 'school', format: 1, teams: 4, rep: 0, entry: 0, tier: [0, 6], prize: { coins: 450, rep: 45, pack: null } },
  { id: 'recLeague', name: 'Rec League Cup', venue: 'rec', format: 5, teams: 4, rep: 60, entry: 150, tier: [3, 9], prize: { coins: 1100, rep: 80, pack: 'standard' } },
  { id: 'beachBash', name: 'Beach Bash', venue: 'beach', format: 3, teams: 8, rep: 180, entry: 250, tier: [4, 11], prize: { coins: 1600, rep: 110, pack: 'standard' } },
  { id: 'rooftopRumble', name: 'Rooftop Rumble', venue: 'rooftop', format: 3, teams: 8, rep: 400, entry: 400, tier: [7, 13], prize: { coins: 2400, rep: 150, pack: 'premium' } },
  { id: 'midnightRun', name: 'Midnight Run', venue: 'night', format: 5, teams: 8, rep: 600, entry: 500, tier: [9, 15], prize: { coins: 3000, rep: 180, pack: 'premium' } },
  { id: 'thePit', name: 'The Pit Championship', venue: 'champ', format: 5, teams: 8, rep: 800, entry: 800, tier: [11, 16], prize: { coins: 5000, rep: 300, pack: 'premium' } },
];
// the featured cup rotates every week and pays 1.5x
export function featuredCup(date = new Date()) {
  const week = Math.floor(date.getTime() / (7 * 86400e3));
  return CUPS[week % CUPS.length].id;
}
export function cupPrize(cup, featured) {
  const m = featured ? 1.5 : 1;
  return { coins: Math.round(cup.prize.coins * m), rep: Math.round(cup.prize.rep * m), pack: cup.prize.pack };
}

export const teamStrength = (t, n) => { const top = t.players.map((p) => p.ovr).sort((a, b) => b - a).slice(0, n); return top.reduce((s, v) => s + v, 0) / top.length; };

// a quick result for matches the user doesn't play
export function simMatch(R, A, B, n, target = 21) {
  const d = teamStrength(A, n) - teamStrength(B, n);
  const aWins = R() < 1 / (1 + Math.exp(-d / 3.5));
  const lose = Math.max(2, target - 2 - Math.floor(R() * 9));
  return aWins ? { sa: target, sb: lose, w: 0 } : { sa: lose, sb: target, w: 1 };
}

// single elimination. teams[0] is the user's crew. rounds[r] = [{ a, b, sa, sb, w }] (team indexes)
export function makeBracket(R, cup, user, crews) {
  const pool = crews.filter((c) => c.tier >= cup.tier[0] && c.tier < cup.tier[1]);
  // not enough crews in the band: add the nearest tiers
  const near = crews.filter((c) => !pool.includes(c)).sort((x, y) => Math.abs(x.tier - cup.tier[1]) - Math.abs(y.tier - cup.tier[1]));
  while (pool.length < cup.teams - 1 && near.length) pool.push(near.shift());
  const opp = [];
  while (opp.length < cup.teams - 1 && pool.length) opp.push(pool.splice(Math.floor(R() * pool.length), 1)[0]);
  const teams = [user, ...opp];
  const seeds = teams.map((_, i) => i);
  for (let i = seeds.length - 1; i > 1; i--) { const j = 1 + Math.floor(R() * i); [seeds[i], seeds[j]] = [seeds[j], seeds[i]]; }
  const first = [];
  for (let i = 0; i < seeds.length; i += 2) first.push({ a: seeds[i], b: seeds[i + 1], sa: null, sb: null, w: null });
  return { cup: cup.id, teams: teams.map((t) => t.id), rounds: [first], done: false, champion: null, alive: true };
}
// the user's match in the current round (or null if out / finished)
export function userMatch(br) { if (br.done || !br.alive) return null; return br.rounds.at(-1).find((m) => m.a === 0 || m.b === 0) || null; }
// record the user's result, sim the rest of the round, build the next round
export function advanceBracket(br, R, teamOf, n, target, userScore = null) {
  const round = br.rounds.at(-1);
  for (const m of round) {
    if (m.w != null) continue;
    if ((m.a === 0 || m.b === 0) && userScore) {
      const [mine, theirs] = userScore; const userIsA = m.a === 0;
      m.sa = userIsA ? mine : theirs; m.sb = userIsA ? theirs : mine; m.w = m.sa > m.sb ? 0 : 1;
    } else Object.assign(m, simMatch(R, teamOf(br.teams[m.a]), teamOf(br.teams[m.b]), n, target));
  }
  const winners = round.map((m) => (m.w === 0 ? m.a : m.b));
  if (!winners.includes(0)) br.alive = false;
  if (winners.length === 1) { br.done = true; br.champion = winners[0]; return br; }
  const next = [];
  for (let i = 0; i < winners.length; i += 2) next.push({ a: winners[i], b: winners[i + 1], sa: null, sb: null, w: null });
  br.rounds.push(next);
  if (!br.alive) return advanceBracket(br, R, teamOf, n, target); // play it out without the user
  return br;
}
