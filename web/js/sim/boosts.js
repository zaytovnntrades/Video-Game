// Boost cards: one-use, timed team boosts played during a game (by the human from
// the HUD tray, or by the CPU, which plays more of them on higher difficulties).
// A boost adds a flat bonus to attributes (read by model.att) of every player on
// the floor for `secs` real seconds, or acts instantly (energy refill).
export const BOOSTS = {
  heatCheck: { name: 'Heat Check', icon: '🔥', rarity: 'rare', secs: 20, desc: '+15 jump shooting for 20s', bonus: { threePoint: 15, midRange: 15 } },
  clamps: { name: 'Clamps', icon: '🔒', rarity: 'common', secs: 20, desc: '+10 defense & steals for 20s', bonus: { perimeterD: 10, interiorD: 10, steal: 8 } },
  glassEaters: { name: 'Glass Eaters', icon: '🧱', rarity: 'common', secs: 20, desc: '+12 rebounding for 20s', bonus: { offRebound: 12, defRebound: 12, strength: 6 } },
  secondWind: { name: 'Second Wind', icon: '💨', rarity: 'common', secs: 0, desc: 'Refills 45% energy for the five on the floor', energy: 0.45 },
  skyWalk: { name: 'Sky Walk', icon: '🚀', rarity: 'rare', secs: 20, desc: '+10 dunks, layups & vertical for 20s', bonus: { drivingDunk: 10, standingDunk: 10, layup: 10, vertical: 10 } },
  floorGeneral: { name: 'Floor General', icon: '🧠', rarity: 'common', secs: 20, desc: '+10 passing, vision & handles for 20s', bonus: { passAccuracy: 10, vision: 10, ballHandle: 10, iq: 6 } },
  iceVeins: { name: 'Ice Veins', icon: '🧊', rarity: 'epic', secs: 25, desc: '+12 clutch & free throws, +6 all shots for 25s', bonus: { clutch: 12, freeThrow: 12, threePoint: 6, midRange: 6, closeShot: 6, layup: 6 } },
  turbo: { name: 'Turbo', icon: '⚡', rarity: 'rare', secs: 20, desc: '+10 speed, acceleration & agility for 20s', bonus: { speed: 10, acceleration: 10, agility: 10 } },
  allIn: { name: 'All In', icon: '👑', rarity: 'legend', secs: 15, desc: '+8 to every rating for 15s', all: 8 },
};
export const BOOST_KEYS = Object.keys(BOOSTS);
export const BOOST_COOLDOWN = 12; // seconds between two cards from the same side
// CPU deck size by difficulty
export const CPU_DECK = { rookie: 1, semipro: 1, pro: 2, allstar: 2, superstar: 3, hof: 3 };

export function cpuDeck(R, difficulty) {
  const n = CPU_DECK[difficulty] ?? 2, pool = BOOST_KEYS.filter((k) => BOOSTS[k].rarity !== 'legend');
  return Array.from({ length: n }, () => pool[Math.floor(R() * pool.length)]);
}
