// One ruleset object drives every game mode: league games, streetball and 21.
// Real-world values are defaults only; every field is configurable in Settings.
// Sources checked (Dec 2026): NBA 14-second reset on offensive rebounds (official.nba.com),
// NCAA 20-second reset and 22' 1.75" three-point line (ncaa.org), NFHS optional
// 35-second shot clock (nfhs.org). Other values are common published defaults.

const FT = 0.3048;

// Court geometry (metres). A full court is 94 x 50 ft (28.65 x 15.24 m); the hoop
// centre sits 5.25 ft (1.6 m) in from each baseline, the rim 10 ft (3.05 m) up.
export const COURT = {
  length: 94 * FT, width: 50 * FT,
  hoopX: 47 * FT - 5.25 * FT, // distance of each hoop from centre court
  rimY: 10 * FT, rimR: 0.2286, // 18" rim, radius 9"
  boardX: 47 * FT - 4 * FT, // backboard face
  ftDist: 15 * FT, laneHalf: 8 * FT, // free-throw line from backboard face; lane is 16 ft wide
};

export const RULESETS = {
  pro: {
    name: 'Pro', periods: 4, periodMinutes: 12, otMinutes: 5,
    shotClock: 24, offRebReset: 14, three: 23.75 * FT, corner3: 22 * FT, corner3Z: 22 * FT,
    foulLimit: 6, teamFouls: 'period', bonusAt: 5, oneAndOne: false, doubleBonusAt: 5,
    court: 'full', scoring: [2, 3], makeItTakeIt: false, winScore: 0, winByTwo: false,
  },
  college: {
    name: 'College', periods: 2, periodMinutes: 20, otMinutes: 5,
    shotClock: 30, offRebReset: 20, three: 22.146 * FT, corner3: 21.66 * FT, corner3Z: 21.66 * FT,
    foulLimit: 5, teamFouls: 'period', bonusAt: 7, oneAndOne: true, doubleBonusAt: 10,
    court: 'full', scoring: [2, 3], makeItTakeIt: false, winScore: 0, winByTwo: false,
  },
  highschool: {
    name: 'High School', periods: 4, periodMinutes: 8, otMinutes: 4,
    shotClock: 35, offRebReset: 35, three: 19.75 * FT, corner3: 19.75 * FT, corner3Z: 19.75 * FT,
    foulLimit: 5, teamFouls: 'period', bonusAt: 5, oneAndOne: false, doubleBonusAt: 5,
    court: 'full', scoring: [2, 3], makeItTakeIt: false, winScore: 0, winByTwo: false,
  },
  // half-court streetball: first to a score, 1s and 2s by default, check ball after a change,
  // 12-second shot clock (street pace: games to 11 last about 3-5 minutes)
  street: {
    name: 'Streetball', periods: 1, periodMinutes: 0, otMinutes: 0,
    shotClock: 12, offRebReset: 12, three: 22 * FT, corner3: 22 * FT, corner3Z: 22 * FT,
    foulLimit: 99, teamFouls: 'none', bonusAt: 99, oneAndOne: false, doubleBonusAt: 99,
    court: 'half', scoring: [1, 2], makeItTakeIt: false, winScore: 21, winByTwo: true, checkBall: true,
  },
  // 21: every player for themselves on one basket
  twentyOne: {
    name: '21', periods: 1, periodMinutes: 0, otMinutes: 0,
    shotClock: 12, offRebReset: 12, three: 22 * FT, corner3: 22 * FT, corner3Z: 22 * FT,
    foulLimit: 99, teamFouls: 'none', bonusAt: 99, oneAndOne: false, doubleBonusAt: 99,
    court: 'half', scoring: [2, 3], makeItTakeIt: false, winScore: 21, winByTwo: false, checkBall: true,
    exact: true, bustTo: 13, tipFreeThrows: 3,
  },
};

// A game always runs on a ruleset copy plus overrides (quarter length, score target...).
// timeScale: game-clock seconds per real second. Mobile default: short real games.
export function makeRules(base = 'pro', over = {}) {
  const r = { ...RULESETS[base], ...over, base };
  if (r.periodMinutes > 0 && r.timeScale == null) r.timeScale = 1;
  return r;
}
