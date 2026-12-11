// Fictional teams: 20 generated clubs with 12-man rosters (2 PG, 2 SG, 2 SF, 2 PF,
// 2 C, 2 utility), colours, a crest motif and a team identity (strengths/weaknesses).
import { mulberry32 } from './rng.js';
import { makePlayer, POSITIONS } from './players.js';

const CITIES = ['Harbor City', 'Redwater', 'Granite Falls', 'Port Sable', 'Silverlake', 'Ironwood', 'Bayview', 'Crescent Bay', 'Summit Ridge', 'Kingsport', 'Mesa Verde', 'Northgate', 'Stonebridge', 'Westhaven', 'Copper Valley', 'Lakeshore', 'Highland Park', 'Riverbend', 'Sunset Coast', 'Eastport', 'Cedar Hills', 'Blackrock', 'Fairmont', 'Ashford'];
// mascots chosen to avoid real pro team nicknames
const MASCOTS = ['Comets', 'Foxes', 'Titans', 'Vipers', 'Hurricanes', 'Wolves', 'Phantoms', 'Monarchs', 'Ravens', 'Cyclones', 'Stallions', 'Sentinels', 'Barracudas', 'Coyotes', 'Thunderbirds', 'Ironclads', 'Mavens', 'Outlaws', 'Rangers', 'Blaze', 'Tidal', 'Owls', 'Scorpions', 'Bison'];
const COLORS = [['#c0392b', '#f5f5f5'], ['#1f4e9e', '#f2c14e'], ['#0e7c61', '#f5f5f5'], ['#5b2a86', '#f2a541'], ['#111111', '#d4af37'], ['#e67e22', '#1d1d1d'], ['#2c3e50', '#e74c3c'], ['#16a085', '#2c3e50'], ['#8e1b1b', '#f0e6d2'], ['#2980b9', '#ecf0f1'], ['#6d214f', '#fd7272'], ['#3d3d3d', '#7bed9f'], ['#b33771', '#f8efba'], ['#182c61', '#58b19f'], ['#cc8e35', '#2d3436'], ['#227093', '#ffda79'], ['#40407a', '#ff793f'], ['#218c74', '#f7f1e3'], ['#84817a', '#ff5252'], ['#b71540', '#1e272e']];
export const IDENTITIES = {
  shooting: { name: 'Shooting', boost: ['threePoint', 'midRange', 'freeThrow'], weak: ['interiorD', 'block'] },
  defense: { name: 'Lockdown Defense', boost: ['perimeterD', 'interiorD', 'steal'], weak: ['threePoint', 'midRange'] },
  pace: { name: 'Run & Gun', boost: ['speed', 'acceleration', 'stamina', 'layup'], weak: ['strength', 'defRebound'] },
  size: { name: 'Size & Rebounding', boost: ['offRebound', 'defRebound', 'strength', 'block'], weak: ['speed', 'threePoint'] },
  playmaking: { name: 'Ball Movement', boost: ['passAccuracy', 'vision', 'iq'], weak: ['strength', 'block'] },
  athletic: { name: 'Athletic', boost: ['vertical', 'drivingDunk', 'speed'], weak: ['iq', 'freeThrow'] },
};
const MOTIFS = ['star', 'bolt', 'crown', 'shield', 'flame', 'wave', 'peak', 'claw'];

export function generateTeams(seed = 2026, count = 20) {
  const R = mulberry32(seed >>> 0);
  const cities = CITIES.slice(), mascots = MASCOTS.slice();
  const take = (arr) => arr.splice(Math.floor(R() * arr.length), 1)[0];
  const ids = Object.keys(IDENTITIES);
  const used = new Set();
  return Array.from({ length: count }, (_, i) => {
    const city = take(cities), mascot = take(mascots), [c1, c2] = COLORS[i % COLORS.length];
    const identity = ids[Math.floor(R() * ids.length)];
    const quality = 64 + Math.floor(R() * 14); // team strength varies
    const slots = [...POSITIONS, ...POSITIONS, 'UT', 'UT'];
    const nums = new Set();
    const players = slots.map((pos, k) => {
      const real = pos === 'UT' ? POSITIONS[1 + Math.floor(R() * 3)] : pos;
      const starter = k < 5;
      const p = makePlayer(R, real, { quality: quality + (starter ? 4 : -3) + (R() - 0.5) * 8, id: `t${i}p${k}` });
      const idn = IDENTITIES[identity];
      for (const a of idn.boost) p.a[a] = Math.min(99, p.a[a] + 5);
      for (const a of idn.weak) p.a[a] = Math.max(25, p.a[a] - 4);
      p.utility = pos === 'UT';
      // unique jersey numbers within a team, names unique across the league
      while (nums.has(p.number)) p.number = Math.floor(R() * 55);
      nums.add(p.number);
      while (used.has(p.name)) p.name = p.name.split(' ')[0] + ' ' + ['Jr.', 'II', 'III'][Math.floor(R() * 3)];
      used.add(p.name);
      return p;
    });
    return { id: `t${i}`, name: `${city} ${mascot}`, city, mascot, abbr: (city.split(' ').map((w) => w[0]).join('') + mascot[0]).slice(0, 3).toUpperCase(), color: c1, color2: c2, motif: MOTIFS[Math.floor(R() * MOTIFS.length)], identity, players };
  });
}
