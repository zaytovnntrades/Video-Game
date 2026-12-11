# All-Star Basketball Universe

A customizable 3D basketball game for iOS and the web: **Exhibition**, **Streetball** (1v1, 3v3, 5v5, 21) and **The Era** (high school → college → pro career). All teams, players and schools are fictional.

## Status (stage 2 of 5)

**Exhibition** is now complete for this stage:
- **Setup:** any of the 20 teams, a random matchup, or a brand-new league of 20.
- **Rosters:** full rosters with player cards showing all 26 ratings, size, wingspan, hand and playstyle perk. Set your starting lineup, which is saved per team.
- **Rules and formats:** 5v5 (Pro, College or High School rules), or 3v3 / 1v1 half court.
- **Custom rules:** shot clock on/off, foul-outs, overtime length, target score, 1s & 2s or 2s & 3s, and make-it-take-it.
- **Players:** 1 player, 2P versus or 2P co-op with two controllers.
- **Game:** pregame introductions with both starting fives, then tip-off. Substitutions are automatic and also manual from the pause menu (auto can be switched off). Final box score with team totals and player of the game.

## Stage 1

- **Engine (done, tested):** one 60 Hz simulation for every mode. It covers:
  - ball states, with each shot decided at release from attributes, distance, contest, fatigue and timing
  - passes and interceptions, steals, blocks, rebounds and dribble moves
  - fouls, team-foul bonus and free throws
  - the shot clock, with its offensive-rebound reset
  - out of bounds and fouling out
  - periods, halftime and overtime
  - automatic substitutions
  - half-court check ball and make-it-take-it
  - 21, with the exact-score bust rule
- **CPU:**
  - offense: spacing, cuts, pick-and-roll, fast breaks and expected-points shot selection
  - defense: man-to-man, help rotations, contests and rebounding
  - six difficulty levels
- **Players:** 26 attributes (25–99), 10 playstyles and 20 generated teams of 12 (2 per position plus 2 utility).
- **Playable now:** Exhibition 5v5 (Pro / College / High School rules), 3v3 and 1v1 half-court, on a grey-box court with broadcast and behind-the-play cameras.
- **Next:**
  - Exhibition depth: lineups, substitutions, rosters, settings, presentation.
  - Streetball and 21 with venues and rankings.
  - The Era career.
  - Graphics and presentation.

## Rules enforced

| | Pro | College | High School | Streetball | 21 |
|---|---|---|---|---|---|
| Periods | 4 quarters | 2 halves | 4 quarters | to a score | to exactly 21 |
| Shot clock / off. rebound reset | 24 / 14 | 30 / 20 | 35 / 35 | 24 | 24 |
| Three-point line | 23' 9" | 22' 1.75" | 19' 9" | 22' | 22' |
| Foul out | 6 | 5 | 5 | — | — |
| Team-foul bonus | 5th, 2 FTs | 7th one-and-one, 10th 2 FTs | 5th, 2 FTs | — | — |

Also enforced: out of bounds, shooting fouls and and-ones, overtime, and taking the ball back past the arc after a change of possession (half court).

Not yet enforced: backcourt, three-second, goaltending and timeouts.

Every value is configurable. Real games are shortened for phones; quarter length is chosen per game (default 3 real minutes).

## Controls

Stick or WASD moves. SHOOT (J): hold, then release at the green line. PASS (K) goes in the stick direction. MOVE (L) is a dribble move. SPRINT is Shift.

On defense: BLOCK (J or Space), STEAL (L), SWITCH (Q). C changes the camera.

## Run

```bash
npm install
npm start      # http://localhost:8080
npm test       # engine tests
npx cap sync ios && npx cap open ios   # iPhone build (needs a Mac + Xcode)
```
