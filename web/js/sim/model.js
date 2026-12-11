// The basketball model: every probability and speed the engine uses, as pure
// functions of player attributes. Kept separate so each attribute's effect can be
// tested on its own (no attribute is decorative).
import { COURT } from './rules.js';

const n = (v) => (v - 25) / 74; // 25..99 -> 0..1
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Difficulty: CPU skill multiplier and help for the human (wider timing window).
export const DIFFICULTY = {
  rookie: { name: 'Rookie', cpu: 0.8, help: 1.3, react: 0.45 },
  semipro: { name: 'Semi-Pro', cpu: 0.86, help: 1.18, react: 0.55 },
  pro: { name: 'Pro', cpu: 0.92, help: 1.08, react: 0.68 },
  allstar: { name: 'All-Star', cpu: 0.98, help: 1.0, react: 0.78 },
  superstar: { name: 'Superstar', cpu: 1.04, help: 0.92, react: 0.88 },
  hof: { name: 'Hall of Fame', cpu: 1.1, help: 0.85, react: 0.97 },
};
export const DIFFICULTY_KEYS = Object.keys(DIFFICULTY);

// effective attribute: rating x skill multiplier (CPU difficulty), fatigue applied by callers
// boost cards add a temporary flat bonus (p.bst) on top
export const att = (p, k) => clamp(p.a[k] * (p.mult || 1) + (p.bst ? p.bst[k] || 0 : 0), 25, 115);

// ---- movement
export function maxSpeed(p, sprint, stamina = 1) {
  const base = 4.2 + 2.2 * n(att(p, 'speed'));
  return (sprint ? base * 1.22 : base) * (0.82 + 0.18 * stamina);
}
export const accel = (p) => 9 + 9 * n(att(p, 'acceleration'));
// lateral/defensive slide quickness
export const lateral = (p) => 0.72 + 0.22 * n(att(p, 'agility'));

// ---- fatigue: stamina 0..1 drains while playing (faster sprinting), recovers on the bench
export function drain(p, sprint, dt) { return dt * (sprint ? 0.0055 : 0.0018) * (1.45 - 0.9 * n(att(p, 'stamina'))); }
export function recover(p, dt) { return dt * (p.style === 'superstar' ? 0.03 : 0.022); }

// ---- shot types by distance and situation
export function shotKind(dist, moving, canDunk, three) {
  if (dist < 1.6 && canDunk) return moving ? 'drivingDunk' : 'standingDunk';
  if (dist < 1.9) return 'layup';
  if (dist < 4.3) return 'closeShot';
  if (dist < three) return 'midRange';
  return 'threePoint';
}
// can this player dunk from here? (height + vertical + rating)
export function canDunk(p, dist) {
  const reach = p.height * 1.33 + 0.25 + 0.55 * n(att(p, 'vertical'));
  return dist < 1.6 && reach > COURT.rimY + 0.12 && att(p, 'drivingDunk') + att(p, 'standingDunk') > 110;
}

// contest 0..1 from the closest defender in front of the shooter
export function contest(defender, dist, kind) {
  if (!defender || dist > 2.4) return 0;
  const inside = kind === 'layup' || kind === 'closeShot' || kind.includes('Dunk');
  const d = att(defender, inside ? 'interiorD' : 'perimeterD');
  const style = defender.style === 'twoWay' || defender.style === 'lockdown' ? 1.12 : 1;
  return clamp((1 - dist / 2.4) * (0.3 + 0.5 * n(d)) * style * (0.9 + 0.1 * (defender.height / 2)), 0, 1);
}

// probability a shot goes in, decided at release
// timing: 0..1 release quality (1 = perfect), c: contest 0..1, stamina 0..1, clutch: late & close game
export function shotChance(p, kind, { dist = 5, timing = 0.8, c = 0, stamina = 1, clutch = false, boost = 0, team = 0 } = {}) {
  const base = { drivingDunk: [0.88, 0.1], standingDunk: [0.86, 0.11], layup: [0.58, 0.3], closeShot: [0.46, 0.28], midRange: [0.37, 0.24], threePoint: [0.27, 0.22] }[kind];
  const r = att(p, kind);
  let pr = base[0] + base[1] * n(r);
  if (kind === 'threePoint') pr -= Math.max(0, dist - 7.3) * 0.045; // deep threes
  if (kind === 'midRange') pr -= Math.max(0, dist - 5.5) * 0.015;
  if (kind === 'closeShot' && p.style === 'post') pr += 0.05;
  if ((kind === 'layup' || kind === 'drivingDunk') && p.style === 'slasher') c *= 0.7; // finishes through contact
  const strength = n(att(p, 'strength'));
  if (kind === 'layup' || kind === 'closeShot' || kind.includes('Dunk')) c *= 1.1 - 0.35 * strength; // power through contact
  pr *= 1 - 0.42 * c;
  pr *= 0.8 + 0.2 * stamina;
  if (!kind.includes('Dunk')) pr *= 0.55 + 0.5 * timing; // release timing matters for every non-dunk shot
  if (clutch) pr *= 0.88 + 0.2 * n(att(p, 'clutch'));
  pr += boost + team;
  return clamp(pr, 0.01, kind.includes('Dunk') ? 0.97 : 0.92);
}

// free throws (timing as above)
export const ftChance = (p, timing = 0.85, stamina = 1) => clamp((0.45 + 0.45 * n(att(p, 'freeThrow'))) * (0.75 + 0.3 * timing) * (0.9 + 0.1 * stamina), 0.05, 0.97);

// perfect-release window half-width in seconds (wider for sharpshooters / easier difficulty)
export const releaseWindow = (p, help = 1) => 0.05 * help * (p.style === 'sharpshooter' ? 1.4 : 1) * (0.8 + 0.4 * n(att(p, 'threePoint')));
export const releaseTime = (p) => 0.62 - 0.12 * n(att(p, 'midRange')); // seconds from gather to ideal release

// block chance when a defender is in the air near the release point
export function blockChance(def, shooter, kind, dist) {
  if (dist > 1.6) return 0;
  const reachD = def.height * 1.33 + 0.55 * n(att(def, 'vertical'));
  const reachS = shooter.height * 1.33 + (kind.includes('Dunk') ? 0.6 : 0.3) * n(att(shooter, 'vertical'));
  const style = def.style === 'rimProtector' ? 1.35 : 1;
  const inside = kind === 'layup' || kind === 'closeShot' || kind.includes('Dunk');
  return clamp((0.03 + 0.24 * n(att(def, 'block'))) * (1 - dist / 1.6) * (1 + (reachD - reachS) * 1.8) * style * (inside ? 1.1 : 0.55), 0, 0.6);
}

// on-ball steal attempt: chance to strip, and chance of a reach-in foul
export function stealChance(def, handler) {
  return clamp(0.07 + 0.26 * n(att(def, 'steal')) - 0.2 * n(att(handler, 'ballHandle')) + 0.04 * n(att(def, 'awareness')), 0.01, 0.4);
}
export const reachFoulChance = (def) => clamp(0.2 - 0.12 * n(att(def, 'steal')) - 0.05 * n(att(def, 'iq')), 0.04, 0.25);

// pass interception: a defender at distance d (m) from the passing lane
export function interceptChance(def, passer, d) {
  if (d > 0.9) return 0;
  return clamp((1 - d / 0.9) * (0.08 + 0.4 * n(att(def, 'steal'))) * (1.25 - 0.6 * n(att(passer, 'passAccuracy'))) * (0.8 + 0.3 * n(att(def, 'awareness'))), 0, 0.55);
}
export const passSpeed = (p) => 10 + 5 * n(att(p, 'passAccuracy'));
// court vision: how far (in "openness" error) the passer misjudges teammates
export const visionError = (p) => 0.6 * (1 - n(att(p, 'vision')));

// rebounding: weight for a player near the ball (offensive or defensive)
export function reboundWeight(p, offense, distToBall) {
  const r = att(p, offense ? 'offRebound' : 'defRebound');
  const reach = p.height + 0.5 * n(att(p, 'vertical'));
  return Math.max(0.02, (0.3 + n(r)) * (0.6 + 0.4 * n(att(p, 'strength'))) * reach * (1.4 - Math.min(1.3, distToBall)));
}
export const reboundReach = (p) => p.height * 1.33 + 0.25 + 0.6 * n(att(p, 'vertical'));

// dribble move (crossover/spin/step-back): does it shake the defender, and for how long?
export function moveShake(handler, def) {
  const off = 0.55 * n(att(handler, 'ballHandle')) + 0.35 * n(att(handler, 'agility')) + 0.1 * n(att(handler, 'acceleration'));
  const dd = 0.6 * n(att(def, 'perimeterD')) + 0.3 * n(att(def, 'agility')) + 0.1 * n(att(def, 'awareness'));
  const lock = def.style === 'lockdown' ? 0.12 : 0;
  return clamp(0.35 + off - dd - lock, 0.05, 0.85);
}
export const looseBallChance = (handler) => clamp(0.08 - 0.07 * n(att(handler, 'ballHandle')), 0.005, 0.08);

// shooting foul: a contested shot sometimes draws contact
export const shootingFoulChance = (def, c, kind) => clamp(c * (kind === 'threePoint' ? 0.06 : 0.22) * (1.15 - 0.4 * n(att(def, 'iq'))), 0, 0.3);

// on-court leadership lifts teammates a little (team chemistry)
export const leadershipBonus = (players) => Math.max(...players.map((p) => n(att(p, 'leadership')))) * 0.02;
// basketball IQ: shot selection threshold (how open a shot must be before taking it)
export const shotSelectivity = (p) => 0.3 + 0.35 * n(att(p, 'iq'));
// awareness: how quickly a defender rotates to help (seconds of delay)
export const helpDelay = (p) => 0.55 - 0.4 * n(att(p, 'awareness'));
