// Players: 26 attributes (25-99), positions, playstyles, overall rating and a
// generator for fictional players. Every attribute feeds the engine somewhere
// (see sim/model.js) so none is decorative.
import { mulberry32 } from './rng.js';

export const ATTRS = {
  offense: ['closeShot', 'layup', 'drivingDunk', 'standingDunk', 'midRange', 'threePoint', 'freeThrow', 'ballHandle', 'passAccuracy', 'offRebound'],
  defense: ['perimeterD', 'interiorD', 'steal', 'block', 'defRebound'],
  physical: ['speed', 'acceleration', 'strength', 'vertical', 'stamina', 'agility'],
  mental: ['iq', 'vision', 'clutch', 'awareness', 'leadership'],
};
export const ATTR_KEYS = Object.values(ATTRS).flat();
export const ATTR_NAMES = {
  closeShot: 'Close Shot', layup: 'Layup', drivingDunk: 'Driving Dunk', standingDunk: 'Standing Dunk', midRange: 'Mid-Range Shot',
  threePoint: 'Three-Point Shot', freeThrow: 'Free Throw', ballHandle: 'Ball Handling', passAccuracy: 'Passing Accuracy', offRebound: 'Offensive Rebounding',
  perimeterD: 'Perimeter Defense', interiorD: 'Interior Defense', steal: 'Stealing', block: 'Blocking', defRebound: 'Defensive Rebounding',
  speed: 'Speed', acceleration: 'Acceleration', strength: 'Strength', vertical: 'Vertical', stamina: 'Stamina', agility: 'Agility',
  iq: 'Basketball IQ', vision: 'Court Vision', clutch: 'Clutch Performance', awareness: 'Awareness', leadership: 'Leadership',
};
export const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];

// Position templates: typical height (m) and attribute leanings (+/-)
const POS = {
  PG: { h: [1.83, 1.93], w: [80, 92], up: ['ballHandle', 'passAccuracy', 'vision', 'speed', 'acceleration', 'threePoint', 'steal', 'agility'], down: ['block', 'offRebound', 'defRebound', 'standingDunk', 'interiorD', 'strength'] },
  SG: { h: [1.91, 2.0], w: [86, 98], up: ['threePoint', 'midRange', 'freeThrow', 'perimeterD', 'speed', 'agility'], down: ['block', 'standingDunk', 'interiorD', 'offRebound'] },
  SF: { h: [1.98, 2.06], w: [95, 106], up: ['midRange', 'drivingDunk', 'perimeterD', 'layup', 'vertical'], down: [] },
  PF: { h: [2.03, 2.10], w: [104, 115], up: ['closeShot', 'strength', 'defRebound', 'offRebound', 'interiorD', 'standingDunk'], down: ['ballHandle', 'speed', 'threePoint'] },
  C: { h: [2.08, 2.18], w: [110, 125], up: ['closeShot', 'block', 'interiorD', 'defRebound', 'offRebound', 'standingDunk', 'strength'], down: ['ballHandle', 'threePoint', 'speed', 'agility', 'passAccuracy', 'perimeterD'] },
};

export const PLAYSTYLES = {
  sharpshooter: { name: 'Sharpshooter', boost: { threePoint: 8, midRange: 6, freeThrow: 6 }, perk: 'Wider perfect-release window' },
  slasher: { name: 'Slashing Finisher', boost: { layup: 8, drivingDunk: 6, speed: 4, acceleration: 4 }, perk: 'Finishes through contact' },
  playmaker: { name: 'Playmaker', boost: { passAccuracy: 8, vision: 8, ballHandle: 6 }, perk: 'Passes boost the receiver\'s next shot' },
  twoWay: { name: 'Two-Way Defender', boost: { perimeterD: 6, interiorD: 6, steal: 4, midRange: 3 }, perk: 'Tighter contests' },
  lockdown: { name: 'Lockdown Defender', boost: { perimeterD: 10, agility: 6, steal: 4 }, perk: 'Hard to shake with dribble moves' },
  post: { name: 'Post Scorer', boost: { closeShot: 10, strength: 6, standingDunk: 4 }, perk: 'Better close shots' },
  rimProtector: { name: 'Rim Protector', boost: { block: 10, interiorD: 8, vertical: 4 }, perk: 'More blocks' },
  athletic: { name: 'Athletic Finisher', boost: { vertical: 8, drivingDunk: 8, speed: 4 }, perk: 'Dunks more often' },
  threeLevel: { name: 'Three-Level Scorer', boost: { closeShot: 5, midRange: 5, threePoint: 5, clutch: 6 }, perk: 'Clutch shooting' },
  superstar: { name: 'All-Around Superstar', boost: Object.fromEntries(ATTR_KEYS.map((k) => [k, 2])), perk: 'Recovers stamina faster' },
};
export const PLAYSTYLE_KEYS = Object.keys(PLAYSTYLES);

export const clampAttr = (v) => Math.max(25, Math.min(99, Math.round(v)));

// overall: weighted by what matters for the position
const OVR_W = {
  PG: { ballHandle: 3, passAccuracy: 3, vision: 2, threePoint: 2, midRange: 1, speed: 2, perimeterD: 1, steal: 1, layup: 1, iq: 1 },
  SG: { threePoint: 3, midRange: 2, ballHandle: 1, perimeterD: 2, speed: 1, layup: 1, freeThrow: 1, iq: 1 },
  SF: { midRange: 2, threePoint: 1, layup: 2, drivingDunk: 1, perimeterD: 2, defRebound: 1, vertical: 1, iq: 1 },
  PF: { closeShot: 2, defRebound: 2, offRebound: 1, interiorD: 2, strength: 2, block: 1, midRange: 1, iq: 1 },
  C: { closeShot: 2, interiorD: 3, block: 2, defRebound: 2, offRebound: 1, strength: 2, standingDunk: 1, iq: 1 },
};
export function overall(p) {
  const w = OVR_W[p.pos] || OVR_W.SF;
  let s = 0, t = 0;
  for (const [k, v] of Object.entries(w)) { s += p.a[k] * v; t += v; }
  return Math.max(40, Math.min(99, Math.round(s / t)));
}

// ---------------------------------------------------------------- names
const FIRST = ['Marcus', 'Darius', 'Jalen', 'Andre', 'Tyrell', 'Elijah', 'Isaiah', 'Malik', 'Devon', 'Xavier', 'Caleb', 'Jordan', 'Trey', 'Quinton', 'Omar', 'Mateo', 'Luka', 'Nikolai', 'Rafael', 'Kenji', 'Tobias', 'Felix', 'Ronan', 'Dante', 'Cyrus', 'Amari', 'Jaylen', 'Kofi', 'Emeka', 'Theo', 'Brandon', 'Corey', 'Desmond', 'Gavin', 'Hector', 'Ivan', 'Jasper', 'Keon', 'Landon', 'Micah', 'Nolan', 'Owen', 'Paolo', 'Reggie', 'Silas', 'Terrence', 'Victor', 'Wesley', 'Yusuf', 'Zion', 'Aaron', 'Bryce', 'Cedric', 'Dorian', 'Ezra', 'Garrett', 'Hakeem', 'Jamal', 'Kendrick', 'Lamar'];
const LAST = ['Okafor', 'Whitfield', 'Castellanos', 'Brennan', 'Holloway', 'Adeyemi', 'Lindqvist', 'Moreau', 'Ashworth', 'Kowalski', 'Delacroix', 'Fairbanks', 'Greer', 'Hadley', 'Ibarra', 'Jefferies', 'Kincaid', 'Lockhart', 'Mbeki', 'Navarro', 'Oduya', 'Pemberton', 'Quarles', 'Redding', 'Sorensen', 'Thorne', 'Underwood', 'Vasquez', 'Wakefield', 'Yarbrough', 'Zeller', 'Abernathy', 'Bellamy', 'Crowder', 'Dawkins', 'Ellison', 'Fontaine', 'Gaines', 'Hargrove', 'Iwobi', 'Jansen', 'Kessler', 'Langford', 'Merritt', 'Nwosu', 'Osei', 'Prescott', 'Rasmussen', 'Strickland', 'Tillman', 'Vance', 'Winslow', 'Achebe', 'Barlow', 'Calloway', 'Dukes', 'Easley', 'Franklin', 'Hollins', 'Mercer'];
// never generate a famous real player's full name
export const NAME_BLOCKLIST = new Set(['Michael Jordan', 'Jordan Clarkson', 'Jalen Green', 'Jalen Brunson', 'Jalen Williams', 'Jalen Johnson', 'Jalen Suggs', 'Jalen Duren', 'Jaylen Brown', 'Zion Williamson', 'Luka Doncic', 'Elijah Bryant', 'Marcus Smart', 'Marcus Morris', 'Isaiah Thomas', 'Isaiah Stewart', 'Darius Garland', 'Andre Iguodala', 'Andre Drummond', 'Malik Monk', 'Malik Beasley', 'Devon Booker', 'Caleb Martin', 'Trey Murphy', 'Paolo Banchero', 'Jamal Murray', 'Lamar Stevens', 'Hakeem Olajuwon', 'Reggie Miller', 'Kendrick Nunn', 'Jasper Okafor', 'Aaron Gordon', 'Aaron Holiday', 'Bryce McGowens', 'Cedric Maxwell', 'Victor Oladipo', 'Wesley Matthews', 'Nikolai Vasquez', 'Owen Strickland', 'Elijah Franklin']);

export function makeName(R) {
  for (let i = 0; i < 50; i++) {
    const n = `${FIRST[Math.floor(R() * FIRST.length)]} ${LAST[Math.floor(R() * LAST.length)]}`;
    if (!NAME_BLOCKLIST.has(n)) return n;
  }
  return 'Sam Mercer';
}

// ---------------------------------------------------------------- generation
// look: cosmetic only (skin, hair, accessories) - read by the renderer
export const LOOK = {
  skin: ['#f3d3bd', '#e8b996', '#d49a6a', '#b07a4f', '#8a5a38', '#5e3c26', '#3d2718'],
  hair: ['Bald', 'Buzz', 'Short', 'Afro', 'Braids', 'Locs', 'Flat Top', 'Mohawk', 'Waves', 'Man Bun', 'Curly'],
  hairColor: ['#1a1412', '#3b2617', '#6b4226', '#a0522d', '#d8b46a', '#e8e2d6', '#8e44ad', '#c0392b'],
  facial: ['None', 'Stubble', 'Goatee', 'Full Beard', 'Mustache'],
  accessory: ['None', 'Headband', 'Wristbands', 'Arm Sleeve', 'Leg Sleeve', 'Goggles', 'Knee Pads'],
  shoes: ['#ffffff', '#111111', '#c0392b', '#2980b9', '#f1c40f', '#27ae60', '#8e44ad', '#e67e22'],
};

export function makePlayer(R, pos, { quality = 70, spread = 9, style = null, id = '' } = {}) {
  const t = POS[pos];
  const a = {};
  for (const k of ATTR_KEYS) {
    let v = quality - 8 + (R() - 0.5) * 2 * spread;
    if (t.up.includes(k)) v += 9 + R() * 8;
    if (t.down.includes(k)) v -= 14 + R() * 10;
    a[k] = clampAttr(v);
  }
  const pick = (arr) => arr[Math.floor(R() * arr.length)];
  const sk = style || pickStyle(R, pos);
  for (const [k, v] of Object.entries(PLAYSTYLES[sk].boost)) a[k] = clampAttr(a[k] + v);
  const height = t.h[0] + R() * (t.h[1] - t.h[0]);
  const p = {
    id, name: makeName(R), pos, style: sk, a,
    height: Math.round(height * 100) / 100, weight: Math.round(t.w[0] + R() * (t.w[1] - t.w[0])),
    wingspan: Math.round((height * (1.0 + R() * 0.08)) * 100) / 100, hand: R() < 0.12 ? 'L' : 'R',
    number: Math.floor(R() * 55),
    look: { skin: pick(LOOK.skin), hair: Math.floor(R() * LOOK.hair.length), hairColor: pick(LOOK.hairColor.slice(0, 5)), facial: R() < 0.5 ? 0 : Math.floor(R() * LOOK.facial.length), accessory: R() < 0.5 ? 0 : Math.floor(R() * LOOK.accessory.length), shoes: pick(LOOK.shoes) },
  };
  p.ovr = overall(p);
  return p;
}

function pickStyle(R, pos) {
  const by = { PG: ['playmaker', 'sharpshooter', 'slasher', 'lockdown', 'threeLevel'], SG: ['sharpshooter', 'threeLevel', 'slasher', 'twoWay', 'lockdown'], SF: ['twoWay', 'athletic', 'threeLevel', 'slasher', 'superstar'], PF: ['post', 'athletic', 'twoWay', 'rimProtector'], C: ['rimProtector', 'post', 'athletic'] };
  const list = by[pos];
  return list[Math.floor(R() * list.length)];
}

export function randomPlayer(seed, pos = null, opts = {}) {
  const R = mulberry32(seed >>> 0);
  return makePlayer(R, pos || POSITIONS[Math.floor(R() * 5)], opts);
}
