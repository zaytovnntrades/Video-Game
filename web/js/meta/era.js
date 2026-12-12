// THE ERA — single-player career: high school -> college -> pro.
// Pure data + rules (no DOM), so the whole career can be tested headless.
import { mulberry32 } from '../sim/rng.js';
import { generateTeams } from '../sim/teams.js';
import { ATTR_KEYS, PLAYSTYLES, POSITIONS, overall, clampAttr } from '../sim/players.js';

export const STAGES = {
  hs: { name: 'High School', rules: 'highschool', seasons: 2, games: 10, teams: 12, shift: -17, years: ['Junior year', 'Senior year'], rounds: ['Regional Semifinal', 'Regional Final', 'State Championship'], minutes: 32 },
  college: { name: 'College', rules: 'college', seasons: 4, games: 12, teams: 12, shift: -5, years: ['Freshman', 'Sophomore', 'Junior', 'Senior'], rounds: ['Conference Semifinal', 'Conference Final', 'National Championship'], minutes: 40 },
  pro: { name: 'Pro', rules: 'pro', seasons: 99, games: 16, teams: 12, shift: 2, years: [], rounds: ['First Round', 'Conference Finals', 'The Finals'], minutes: 48 },
};
export const PERSONALITIES = {
  leader: { name: 'Leader', note: 'Teammates follow you: chemistry grows faster.' },
  competitor: { name: 'Competitor', note: 'Raises your game in big moments: more rep from wins.' },
  showman: { name: 'Showman', note: 'Fans love you: more rep and endorsement money.' },
  quiet: { name: 'Quiet Worker', note: 'Trains harder: 15% more XP.' },
};
const SUFFIX = { hs: (c) => `${c} High`, college: (c, i) => (i % 2 ? `${c} State` : `University of ${c}`), pro: (c, i, m) => `${c} ${m}` };

// --------------------------------------------------------------- creation
// spec: { first, last, pos, style, height, weight, wingspan, hand, number, look, personality }
export function createPlayer(spec) {
  const st = PLAYSTYLES[spec.style] ? spec.style : 'threeLevel';
  const a = {};
  // a raw high-school prospect: ~50s overall, the position's strengths a bit higher
  const up = { PG: ['ballHandle', 'passAccuracy', 'vision', 'speed', 'threePoint'], SG: ['threePoint', 'midRange', 'freeThrow', 'speed'], SF: ['layup', 'drivingDunk', 'perimeterD', 'agility'], PF: ['standingDunk', 'interiorD', 'strength', 'defRebound', 'offRebound'], C: ['block', 'interiorD', 'defRebound', 'offRebound', 'strength', 'standingDunk'] }[spec.pos] || [];
  for (const k of ATTR_KEYS) a[k] = clampAttr(46 + (up.includes(k) ? 9 : 0));
  for (const [k, v] of Object.entries(PLAYSTYLES[st].boost)) a[k] = clampAttr(a[k] + Math.round(v * 0.7));
  // body shapes ratings: tall = rebounds/blocks, light = speed
  const h = spec.height, w = spec.weight;
  const tall = (h - 1.95) * 40, heavy = (w - 95) / 3;
  for (const k of ['block', 'defRebound', 'offRebound', 'standingDunk', 'interiorD']) a[k] = clampAttr(a[k] + tall);
  for (const k of ['speed', 'acceleration', 'agility', 'ballHandle']) a[k] = clampAttr(a[k] - tall * 0.6 - heavy * 0.5);
  a.strength = clampAttr(a.strength + heavy);
  if ((spec.wingspan || h) - h > 0.05) { a.steal = clampAttr(a.steal + 3); a.block = clampAttr(a.block + 3); }
  const p = { id: 'me', name: `${spec.first} ${spec.last}`.trim(), pos: spec.pos, style: st, a, height: h, weight: w, wingspan: spec.wingspan || h, hand: spec.hand || 'R', number: spec.number ?? 23, look: spec.look || {}, me: true };
  p.ovr = overall(p);
  return p;
}

export function newCareer(spec, seed = Date.now() % 2147483647) {
  const player = createPlayer(spec);
  const era = { v: 1, seed, player, personality: spec.personality || 'leader', stage: 'hs', seasonNo: 0, age: 16, xp: 0, rep: 0, chemistry: 50, money: 0, endorse: 0, history: [], awards: [], decision: null, contract: null, legacy: 0, done: false, log: [] };
  startStage(era, 'hs');
  return era;
}

// --------------------------------------------------------------- leagues
export function buildLeague(era, stage, seasonSeed) {
  const S = STAGES[stage], R = mulberry32(seasonSeed);
  const teams = generateTeams(seasonSeed, S.teams).map((t, i) => {
    const spread = stage === 'pro' ? 0 : Math.round((R() - 0.5) * 8); // programs differ in strength
    for (const p of t.players) { for (const k of ATTR_KEYS) p.a[k] = clampAttr(p.a[k] + S.shift + spread); p.ovr = overall(p); }
    const name = SUFFIX[stage](t.city, i, t.mascot);
    return { ...t, name, abbr: (t.city.replace(/[^A-Z]/g, '') + t.mascot[0]).slice(0, 3).padEnd(3, 'X'), w: 0, l: 0 };
  });
  if (stage === 'pro') { // pro parity: pull every roster halfway toward the league average, so nobody runs the table
    const mean = teams.reduce((a, t) => a + teamOvr(t), 0) / teams.length;
    for (const t of teams) { const d = Math.round((mean - teamOvr(t)) * 0.55); for (const p of t.players) { for (const k of ATTR_KEYS) p.a[k] = clampAttr(p.a[k] + d); p.ovr = overall(p); } }
  }
  return teams;
}
export const teamOvr = (t) => { const top = t.players.map((p) => p.ovr).sort((a, b) => b - a).slice(0, 8); return top.reduce((s, v) => s + v, 0) / top.length; };

// put the player on a team: replaces a bench player at the same position
export function joinTeam(era, team) {
  const me = era.player;
  team.players = team.players.filter((p) => !p.me);
  let k = team.players.findIndex((p, i) => i >= 5 && p.pos === me.pos);
  if (k < 0) k = team.players.length - 1;
  team.players[k] = me;
  era.teamId = team.id;
  updateRole(era);
}
export function myTeam(era) { return era.season.league.find((t) => t.id === era.teamId); }
// starter if you rate at least as well as the best teammate at your position
export function updateRole(era) {
  const t = myTeam(era), me = era.player;
  if (!t) return;
  const rival = t.players.filter((p) => !p.me && p.pos === me.pos).sort((a, b) => b.ovr - a.ovr)[0];
  // pros also earn minutes with status: All-Star seasons and team chemistry count
  const status = era.stage === 'pro' ? 5 + Math.min(4, era.awards.filter((a) => a.startsWith('All-Star')).length) : 0;
  const give = status + (era.chemistry > 70 ? 2 : 0);
  era.role = !rival || me.ovr >= rival.ovr - give ? 'Starter' : me.ovr >= rival.ovr - give - 6 ? 'Sixth man' : 'Bench';
  // lineup indexes for a played game: your starters, with you in it
  const idx = t.players.map((p, i) => ({ p, i }));
  const starters = POSITIONS.map((pos) => idx.filter((x) => x.p.pos === pos).sort((a, b) => b.p.ovr - a.p.ovr)[0]).filter(Boolean).map((x) => x.i);
  t.lineup = starters;
}

function startStage(era, stage, teamPick = null) {
  era.stage = stage; era.seasonNo = 0;
  newSeason(era, teamPick);
}
export function newSeason(era, teamPick = null) {
  const S = STAGES[era.stage], R = mulberry32(era.seed + era.history.length * 977);
  const league = buildLeague(era, era.stage, (era.seed + { hs: 1, college: 2, pro: 3 }[era.stage] * 7919) >>> 0);
  era.season = { league, game: 0, schedule: [], games: [], stats: blankLine(), playoffs: null, phase: 'regular', allStar: false };
  // schedule: every other team once, then random repeats up to the game count
  const others = () => league.filter((t) => t.id !== era.teamId);
  const pick = teamPick != null ? league[teamPick % league.length] : league[Math.floor(R() * league.length)];
  joinTeam(era, pick);
  const opp = others().map((t) => t.id);
  for (let i = opp.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [opp[i], opp[j]] = [opp[j], opp[i]]; }
  while (opp.length < S.games) opp.push(others()[Math.floor(R() * others().length)].id);
  era.season.schedule = opp.slice(0, S.games).map((id, i) => ({ opp: id, home: i % 2 === 0 }));
  era.decision = null;
  return era.season;
}

// --------------------------------------------------------------- games
export const blankLine = () => ({ g: 0, gs: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, w: 0, l: 0 });
export const n01 = (v) => (v - 25) / 74;
const avgA = (p, ks) => ks.reduce((s, k) => s + p.a[k], 0) / ks.length;

// quick statistical sim of one game (used for "Sim" and for every other game in the league)
export function simGame(R, A, B, { me = null, role = 'Starter', minutes = 48, chem = 50 } = {}) {
  const pace = minutes / 48;
  const ra = teamOvr(A) + (me ? (chem - 50) / 25 : 0), rb = teamOvr(B);
  const base = 100 * pace;
  let sa = Math.round(base + (ra - rb) * 1.0 * pace + (R() - 0.5) * 26 * pace);
  let sb = Math.round(base + (rb - ra) * 1.0 * pace + (R() - 0.5) * 26 * pace);
  if (sa === sb) R() < 0.5 + (ra - rb) / 40 ? sa++ : sb++;
  let line = null;
  if (me) line = myLine(R, me, role, minutes, sa);
  return { sa, sb, line };
}
function myLine(R, p, role, minutes, teamPts) {
  const share = { Starter: 0.72, 'Sixth man': 0.52, Bench: 0.28 }[role] ?? 0.6;
  const min = Math.round(minutes * share * (0.88 + R() * 0.2));
  const f = min / 36;
  const shoot = n01(avgA(p, ['closeShot', 'layup', 'midRange', 'threePoint', 'drivingDunk'])), usage = 0.75 + n01(p.ovr) * 0.9;
  const fga = Math.max(1, Math.round((7 + 13 * usage) * f * (0.8 + R() * 0.4)));
  const tpa = Math.round(fga * (0.15 + 0.4 * n01(p.a.threePoint)) * (p.pos === 'C' ? 0.3 : 1));
  const fgPct = 0.36 + 0.2 * shoot + (R() - 0.5) * 0.12, tpPct = 0.24 + 0.2 * n01(p.a.threePoint) + (R() - 0.5) * 0.14;
  const tpm = Math.min(tpa, Math.round(tpa * tpPct)), fgm = Math.min(fga, Math.max(tpm, Math.round((fga - tpa) * fgPct) + tpm));
  const fta = Math.round((1 + 5 * n01(avgA(p, ['drivingDunk', 'layup', 'strength']))) * f * (0.6 + R() * 0.8)), ftm = Math.round(fta * (0.5 + 0.4 * n01(p.a.freeThrow)));
  const pts = Math.min(teamPts, 2 * (fgm - tpm) + 3 * tpm + ftm);
  const reb = Math.round((1.5 + 9 * n01(avgA(p, ['defRebound', 'offRebound'])) + (p.height - 1.95) * 6) * f * (0.6 + R() * 0.8));
  const ast = Math.round((0.8 + 8 * n01(avgA(p, ['passAccuracy', 'vision']))) * f * (0.6 + R() * 0.8));
  const stl = Math.round((0.3 + 2 * n01(p.a.steal)) * f * R() * 1.6), blk = Math.round((0.2 + 2.6 * n01(p.a.block)) * f * R() * 1.6);
  return { min, pts, reb: Math.max(0, reb), ast: Math.max(0, ast), stl, blk, fgm, fga, tpm, tpa, ftm, fta, gs: role === 'Starter' ? 1 : 0 };
}

// XP for a game line
export function gameXP(era, line, won) {
  const x = 30 + line.pts * 2 + line.reb * 2 + line.ast * 3 + (line.stl + line.blk) * 4 + (won ? 35 : 0);
  return Math.round(x * (era.personality === 'quiet' ? 1.15 : 1));
}

// record a finished game (played or simmed). line: your stat line. Returns a summary.
export function recordGame(era, { sa, sb, line, played = false }) {
  const s = era.season, me = myTeam(era), g = s.schedule[s.game];
  const won = sa > sb;
  const R = mulberry32(era.seed + era.history.length * 31 + s.game * 131);
  if (s.phase === 'regular') {
    const opp = s.league.find((t) => t.id === g.opp);
    if (won) { me.w++; opp.l++; } else { me.l++; opp.w++; }
    // the rest of the league plays too
    const rest = s.league.filter((t) => t !== me && t !== opp);
    for (let i = 0; i + 1 < rest.length; i += 2) { const r = simGame(R, rest[i], rest[i + 1]); if (r.sa > r.sb) { rest[i].w++; rest[i + 1].l++; } else { rest[i].l++; rest[i + 1].w++; } }
  }
  const L = s.stats;
  L.g++; L[won ? 'w' : 'l']++;
  for (const k of ['gs', 'min', 'pts', 'reb', 'ast', 'stl', 'blk', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta']) L[k] += line[k] || 0;
  const xp = gameXP(era, line, won); era.xp += xp;
  const rep = Math.round((won ? 4 : 1) * (era.personality === 'competitor' ? 1.4 : 1) * (era.personality === 'showman' ? 1.25 : 1) + line.pts / 6);
  era.rep += rep;
  era.chemistry = Math.max(0, Math.min(100, era.chemistry + (won ? 2 : -1) + (line.ast >= 5 ? 2 : 0) + (era.personality === 'leader' ? 1 : 0) - (line.fga > 22 && line.ast < 2 ? 2 : 0)));
  const entry = { opp: s.phase === 'regular' ? g.opp : s.playoffs.opp, sa, sb, won, line, played, phase: s.phase, round: s.phase === 'playoffs' ? s.playoffs.round : null };
  s.games.push(entry);
  if (s.phase === 'regular') { s.game++; if (s.game >= s.schedule.length) startPlayoffs(era); }
  else advancePlayoffs(era, won);
  updateRole(era);
  return { ...entry, xp, rep };
}

export function standings(era) { return era.season.league.slice().sort((a, b) => b.w - a.w || a.l - b.l || teamOvr(b) - teamOvr(a)); }

function startPlayoffs(era) {
  const s = era.season, seeds = standings(era).slice(0, 8);
  const mySeed = seeds.findIndex((t) => t.id === era.teamId);
  if (mySeed < 0) { s.phase = 'done'; s.playoffs = { missed: true }; return endSeason(era); }
  s.phase = 'playoffs';
  s.playoffs = { round: 0, seed: mySeed + 1, alive: true, opp: seeds[7 - mySeed].id, field: seeds.map((t) => t.id), champion: null };
}
function advancePlayoffs(era, won) {
  const s = era.season, P = s.playoffs, S = STAGES[era.stage];
  if (!won) { P.alive = false; P.lostIn = P.round; s.phase = 'done'; return endSeason(era); }
  P.round++;
  if (P.round >= S.rounds.length) { P.champion = era.teamId; s.phase = 'done'; return endSeason(era); }
  // next opponent: a surviving seed, stronger as rounds go on
  const R = mulberry32(era.seed + P.round * 17 + era.history.length);
  const pool = P.field.filter((id) => id !== era.teamId).map((id) => s.league.find((t) => t.id === id)).sort((a, b) => teamOvr(b) - teamOvr(a));
  P.opp = pool[Math.min(pool.length - 1, Math.floor(R() * Math.max(1, 4 - P.round * 1.5)))].id;
}

export const perGame = (L) => { const g = Math.max(1, L.g); return { ppg: L.pts / g, rpg: L.reb / g, apg: L.ast / g, spg: L.stl / g, bpg: L.blk / g, mpg: L.min / g, fg: L.fga ? L.fgm / L.fga : 0, tp: L.tpa ? L.tpm / L.tpa : 0, ft: L.fta ? L.ftm / L.fta : 0 }; };

// --------------------------------------------------------------- season end: awards, growth, decisions
function endSeason(era) {
  const s = era.season, S = STAGES[era.stage], pg = perGame(s.stats), me = myTeam(era);
  const winPct = me.w / Math.max(1, me.w + me.l), champ = s.playoffs?.champion === era.teamId;
  const aw = [];
  const yearLabel = era.stage === 'pro' ? `Season ${era.seasonNo + 1}` : S.years[era.seasonNo];
  const A = (name, rep, legacy) => { aw.push(name); era.rep += rep; era.legacy += legacy; };
  const score = pg.ppg + pg.rpg * 0.7 + pg.apg * 0.9 + (pg.spg + pg.bpg) * 1.5;
  if (era.stage === 'hs') {
    if (champ) A('State Champion', 40, 4);
    if (score > 18) A('All-Region Team', 15, 1);
    if (score > 27 && winPct > 0.55) A('State Player of the Year', 35, 3);
  } else if (era.stage === 'college') {
    if (champ) A('National Champion', 70, 10);
    if (score > 17) A('All-Conference', 20, 2);
    if (score > 24 && winPct > 0.5) A('All-American', 45, 5);
    if (score > 29 && winPct > 0.6) A('National Player of the Year', 70, 8);
  } else {
    if (champ) A('Champion', 120, 18);
    if (champ && score > 24) A('Finals MVP', 80, 10);
    if (s.allStar) A('All-Star', 50, 8);
    if (score > 36 && winPct > 0.6) A('MVP', 150, 25);
    if (era.seasonNo === 0 && score > 18) A('Rookie of the Year', 60, 6);
  }
  era.awards.push(...aw.map((a) => `${a} (${yearLabel})`));
  era.legacy += Math.round(s.stats.pts / 120);
  if (era.stage === 'pro') {
    const pay = (era.contract?.salary || 0) + era.endorse;
    era.money += pay;
  }
  era.history.push({ stage: era.stage, label: yearLabel, team: me.name, color: me.color, stats: { ...s.stats }, w: me.w, l: me.l, playoffs: s.playoffs?.missed ? 'Missed' : champ ? 'Champion' : S.rounds[s.playoffs?.lostIn ?? 0] ? `Lost in ${S.rounds[s.playoffs.lostIn]}` : '', awards: aw, ovr: era.player.ovr, role: era.role });
  // natural growth with age
  const R = mulberry32(era.seed + era.history.length * 101);
  const grow = era.stage === 'hs' ? 3 : era.stage === 'college' ? 2 : era.age < 26 ? 1 : era.age < 30 ? 0 : era.age < 33 ? -1 : -2;
  for (const k of ATTR_KEYS) era.player.a[k] = clampAttr(era.player.a[k] + grow + Math.round((R() - 0.5) * 2));
  era.player.ovr = overall(era.player);
  era.age++;
  era.endorse = endorsementOf(era);
  era.decision = nextDecision(era);
}

export const stars = (era) => { const pg = perGame(era.history.filter((h) => h.stage === 'hs').reduce((L, h) => { for (const k in h.stats) L[k] = (L[k] || 0) + h.stats[k]; return L; }, blankLine())); const v = era.player.ovr + pg.ppg * 0.6 + era.awards.length * 2; return Math.max(1, Math.min(5, Math.round((v - 48) / 6))); };
export function draftProjection(era) {
  const last = era.history.at(-1), pg = last ? perGame(last.stats) : { ppg: 0 };
  const v = era.player.ovr * 1.6 + pg.ppg * 1.2 + era.awards.filter((a) => /All-American|Player of the Year|National Champion/.test(a)).length * 6 - (era.age - 19) * 3;
  return Math.max(1, Math.min(61, Math.round(150 - v))); // 61 = undrafted
}
export const endorsementOf = (era) => (era.stage !== 'pro' ? 0 : Math.round(Math.max(0, era.rep - 300) * 120 * (era.personality === 'showman' ? 1.4 : 1) / 1e4) * 1e4);
export const rookieSalary = (pick) => (pick > 60 ? 750000 : pick > 30 ? 1200000 : Math.round(11000000 - (pick - 1) * 290000));
// rookie minimum for fringe players, a steep curve for stars, capped at a max contract
export function marketSalary(era) {
  const pg = perGame(era.history.at(-1)?.stats || blankLine()), over = Math.max(0, era.player.ovr - 70);
  return Math.round(Math.min(52e6, 1.1e6 + over * over * 1.1e5 + pg.ppg * 4e5) / 1e5) * 1e5;
}

function nextDecision(era) {
  const S = STAGES[era.stage], R = mulberry32(era.seed + era.history.length * 53);
  if (era.stage === 'hs') {
    if (era.seasonNo + 1 < S.seasons) return { type: 'nextSeason' };
    // recruiting: offers from college programs, more and better with more stars
    const st = stars(era), n = Math.max(2, Math.min(6, st + 1));
    const offers = Array.from({ length: n }, (_, i) => ({ id: i, name: `${['North', 'South', 'East', 'West', 'Central', 'Coastal', 'Mountain', 'Lake'][Math.floor(R() * 8)]} ${['Tech', 'State', 'University', 'A&M', 'College'][Math.floor(R() * 5)]}`, prestige: Math.max(1, Math.min(5, st - 1 + Math.floor(R() * 3))), promise: ['Starter', 'Rotation', 'Develop'][Math.floor(R() * 3)], team: Math.floor(R() * 12) }));
    return { type: 'recruit', stars: st, offers };
  }
  if (era.stage === 'college') {
    const pick = draftProjection(era), last = era.seasonNo + 1 >= S.seasons;
    return { type: last ? 'draftForced' : 'draftChoice', projection: pick };
  }
  if (era.age >= 38 || era.player.ovr < 64) return { type: 'retireForced' };
  if (era.contract && era.contract.years > 1) return { type: 'nextSeason', retireOk: era.age >= 32 };
  // free agency
  const base = marketSalary(era);
  const offers = Array.from({ length: 3 }, (_, i) => ({ id: i, team: Math.floor(R() * 12), years: 1 + Math.floor(R() * 4), salary: Math.round(base * (0.85 + R() * 0.35) / 1e5) * 1e5, contender: R() < 0.4 }));
  return { type: 'freeAgency', offers, retireOk: era.age >= 32 };
}

// apply a decision. choice depends on the type
export function decide(era, choice = {}) {
  const d = era.decision; if (!d) return;
  if (d.type === 'nextSeason') { if (choice.retire && d.retireOk) return retire(era); era.seasonNo++; if (era.contract) era.contract.years--; newSeason(era, era.stage === 'pro' ? era.contract?.team : teamIndex(era)); return; }
  if (d.type === 'recruit') {
    const o = d.offers[choice.offer ?? 0];
    era.college = { name: o.name, prestige: o.prestige };
    era.stage = 'college'; era.seasonNo = 0;
    newSeason(era, o.team);
    // the program you chose takes your school's name and colours stay; prestige lifts the roster
    const t = myTeam(era); t.name = o.name; t.abbr = o.name.split(' ').map((w) => w[0]).join('').slice(0, 3).toUpperCase();
    for (const p of t.players) if (!p.me) { for (const k of ATTR_KEYS) p.a[k] = clampAttr(p.a[k] + (o.prestige - 3) * 2); p.ovr = overall(p); }
    era.collegeTeam = o.team; updateRole(era); return;
  }
  if (d.type === 'draftChoice' && !choice.declare) { era.seasonNo++; newSeason(era, era.collegeTeam); renameCollege(era); return; }
  if (d.type === 'draftChoice' || d.type === 'draftForced') {
    const R = mulberry32(era.seed + 4242), proj = d.projection;
    const pick = Math.max(1, Math.min(61, proj + Math.round((R() - 0.5) * 8)));
    era.stage = 'pro'; era.seasonNo = 0; era.age = Math.max(era.age, 19);
    const team = Math.floor(R() * 12);
    era.draft = { pick: pick > 60 ? null : pick, round: pick > 60 ? null : pick > 30 ? 2 : 1 };
    era.contract = { team, years: pick > 60 ? 1 : 3, salary: rookieSalary(pick), rookie: true };
    newSeason(era, team);
    era.awards.push(pick > 60 ? 'Signed as an undrafted free agent' : `Drafted #${pick} overall`);
    return;
  }
  if (d.type === 'freeAgency') {
    if (choice.retire && d.retireOk) return retire(era);
    const o = d.offers[choice.offer ?? 0];
    era.contract = { team: o.team, years: o.years, salary: o.salary };
    era.seasonNo++; newSeason(era, o.team);
    if (o.contender) { const t = myTeam(era); for (const p of t.players) if (!p.me && p.pos !== era.player.pos) { for (const k of ATTR_KEYS) p.a[k] = clampAttr(p.a[k] + 2); p.ovr = overall(p); } updateRole(era); }
    return;
  }
  if (d.type === 'retireForced') return retire(era);
}
const teamIndex = (era) => era.season.league.findIndex((t) => t.id === era.teamId);
function renameCollege(era) { const t = myTeam(era); if (era.college) { t.name = era.college.name; t.abbr = era.college.name.split(' ').map((w) => w[0]).join('').slice(0, 3).toUpperCase(); } }

export function retire(era) {
  era.done = true; era.decision = { type: 'retired' };
  era.hallOfFame = era.legacy >= 260;
  if (era.hallOfFame) era.awards.push('Hall of Fame');
}
export function legacyTier(era) {
  const L = era.legacy;
  return L >= 420 ? 'All-Time Great' : L >= 260 ? 'Hall of Famer' : L >= 140 ? 'Star' : L >= 60 ? 'Solid Pro' : L >= 12 ? 'Role Player' : 'Prospect';
}

// mid-season All-Star selection (pro)
export function checkAllStar(era) {
  const s = era.season;
  if (era.stage !== 'pro' || s.allStar || s.game !== Math.floor(s.schedule.length / 2)) return false;
  const pg = perGame(s.stats);
  if (pg.ppg + pg.rpg * 0.7 + pg.apg * 0.9 > 27 || era.player.ovr >= 86) { s.allStar = true; return true; }
  return false;
}

// --------------------------------------------------------------- training
export const trainCost = (v) => Math.round(140 + Math.max(0, v - 40) * 16);
export function train(era, key) {
  const v = era.player.a[key], c = trainCost(v);
  if (v >= 99 || era.xp < c) return false;
  era.xp -= c; era.player.a[key] = v + 1; era.player.ovr = overall(era.player);
  if (era.season) updateRole(era);
  return true;
}

// postgame interview: answers move chemistry and rep
export const INTERVIEW = [
  { q: 'Big night out there. What was working for you?', a: [['Credit to my teammates, they found me.', 'team'], ['I told everyone I was coming. Nobody can guard me.', 'brash'], ['Just stuck to the game plan and kept working.', 'humble']] },
  { q: 'Tough one tonight. What happens next?', a: [['We stick together and learn from it.', 'team'], ['I need the ball more in those moments.', 'brash'], ['Back in the gym tomorrow morning.', 'humble']] },
  { q: 'People are starting to talk about you. Does it get to you?', a: [['It is about the team, not me.', 'team'], ['They should talk. I am just getting started.', 'brash'], ['I try not to read it. Just hoop.', 'humble']] },
];
export function answerInterview(era, tone) {
  if (tone === 'team') era.chemistry = Math.min(100, era.chemistry + 4);
  if (tone === 'brash') { era.rep += 8; era.chemistry = Math.max(0, era.chemistry - 3); }
  if (tone === 'humble') { era.rep += 3; era.chemistry = Math.min(100, era.chemistry + 2); era.xp += 20; }
}
