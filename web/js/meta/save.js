// Save data: defaults and migrations. v1 (stages 1-2) only had settings and lineups.
export const SAVE_VERSION = 2;
export function freshSave() {
  return {
    v: SAVE_VERSION, leagueSeed: 2026, lineups: {},
    settings: { volume: 0.7, difficulty: 'allstar', minutes: 3, camera: 'tv', autoSubs: true, charStyle: 'cartoon' },
    coins: 1000, cards: [], boosts: {}, deck: [], opened: {},
    crew: { name: 'My Crew', color: '#ff6b1a', color2: '#1b1f2a', cards: [] },
    rep: 0, street: { w: 0, l: 0, cupsWon: {}, bracket: null },
    record: { w: 0, l: 0 },
    era: null,
  };
}
export function migrate(s) {
  if (!s || typeof s !== 'object') return freshSave();
  if (s.v === SAVE_VERSION) return s;
  if (s.v === 1) {
    const f = freshSave();
    return { ...f, leagueSeed: s.leagueSeed ?? f.leagueSeed, lineups: s.lineups || {}, settings: { ...f.settings, ...s.settings } };
  }
  return freshSave();
}
