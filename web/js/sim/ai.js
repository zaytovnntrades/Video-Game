// CPU basketball brain: returns an intent { tx, tz, sprint, shoot, pass, move, jump, steal }
// for one player per tick. Offense spaces the floor, cuts, screens and rolls, runs the
// break and weighs shot vs drive vs pass by expected points. Defense plays man-to-man,
// sags to help, rotates on drives, contests, rebounds and gets back in transition.
import * as M from './model.js';

const hyp = Math.hypot;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// spacing spots: [distance from hoop, angle] (angle 0 = straight out toward centre court)
const SPOTS5 = { PG: [7.9, 0], SG: [7.6, 0.9], SF: [6.8, -1.35], PF: [4.6, -0.55], C: [2.3, 1.15] };
const SPOTS3 = [[7.8, 0], [7.4, 1.05], [3.0, -0.9]];

function spot(g, pl, k, team) {
  const hx = g.hoopX(pl.side), sgn = Math.sign(hx);
  let [r, a] = team.length >= 4 ? SPOTS5[pl.p.pos] || [6.5, (k - 2) * 0.6] : SPOTS3[k % 3];
  if (team.length >= 4) { // two players with the same position: mirror the second one
    const same = team.filter((t) => t.p.pos === pl.p.pos);
    const i = same.indexOf(pl); // 2nd mirrors, 3rd+ fan out (crews can stack a position)
    if (i === 1) a = -a; else if (i > 1) a = clamp(a + (i % 2 ? 0.75 : -0.75) * Math.ceil(i / 2), -1.45, 1.45);
  }
  r = Math.max(r, a !== 0 && Math.abs(a) > 1.2 ? 6.6 : r);
  return { x: hx - sgn * Math.cos(a) * r, z: Math.sin(a) * r };
}

export function think(g, pl) {
  const b = g.ball, br = pl.brain, R = g.R;
  const hold = g.holder();
  const side = pl.side;
  br.t = (br.t || 0) + 1 / 60;
  if (b.state === 'loose') return chase(g, pl);
  if (b.state === 'pass' && b.pass.to === pl.id) return { tx: b.pass.tx, tz: b.pass.tz, sprint: true }; // meet the pass
  if (g.ffa) return hold === pl ? withBall(g, pl) : ffaDefense(g, pl, hold);
  const offense = g.poss === side;
  if (offense) return hold === pl ? withBall(g, pl) : offBall(g, pl, hold);
  return defend(g, pl, hold);
}

// ---------------------------------------------------------------- loose balls / rebounds
function chase(g, pl) {
  const b = g.ball;
  const d = hyp(b.x - pl.x, b.z - pl.z);
  // predict where it comes down
  const tLand = b.vy > 0 ? (b.vy + Math.sqrt(b.vy * b.vy + 2 * 9.8 * Math.max(0, b.y - 1.6))) / 9.8 : 0.2;
  const px = b.x + b.vx * Math.min(tLand, 1), pz = b.z + b.vz * Math.min(tLand, 1);
  const near = d < 9 || pl.p.pos === 'C' || pl.p.pos === 'PF';
  const it = near ? { tx: px, tz: pz, sprint: true } : { tx: pl.x, tz: pl.z };
  if (d < 1.3 && b.y > 1.7 && b.y < M.reboundReach(pl.p) + 0.6 && b.vy < 0.5) it.jump = true;
  return it;
}

// ---------------------------------------------------------------- the ball handler
function withBall(g, pl) {
  const br = pl.brain, R = g.R, side = pl.side;
  const hx = g.hoopX(side), sgn = Math.sign(hx);
  const dist = g.hoopDist(pl);
  const it = { tx: pl.x, tz: pl.z };
  br.holdT = br.ball === g.tick - 1 ? (br.holdT || 0) + 1 / 60 : 0;
  br.ball = g.tick;
  // streetball: take it back past the arc first
  if (g.sides[side].needClear) {
    const a = Math.atan2(pl.z, -(pl.x - hx) * sgn) || 0;
    const r = g.rules.three + 1.3;
    return { tx: hx - sgn * Math.cos(a) * r, tz: clamp(Math.sin(a) * r, -6.5, 6.5), sprint: true };
  }
  const opp = g.opponents(pl);
  const near = opp.reduce((a, o) => (!a || hyp(o.x - pl.x, o.z - pl.z) < hyp(a.x - pl.x, a.z - pl.z) ? o : a), null);
  const nd = near ? hyp(near.x - pl.x, near.z - pl.z) : 9;
  // full court: bring it up (or push the break)
  const inBack = !g.half && (pl.x * sgn) < 0.5;
  const ahead = opp.filter((o) => hyp(o.x - hx, o.z) < dist - 0.5).length; // defenders between me and the rim
  if (inBack) {
    const fast = ahead <= 1;
    if (!fast && br.holdT > 1.5 && R() < 0.03) { const m = bestPass(g, pl); if (m) it.pass = m.id; }
    return { ...it, tx: fast ? hx - sgn * 1 : hx - sgn * 7.5, tz: fast ? 0 : pl.z * 0.6, sprint: fast || br.holdT > 2 };
  }
  // decide a few times per second (smarter players decide faster)
  br.decide = (br.decide ?? 0) - 1 / 60;
  const clock = g.shotClock;
  const moving = hyp(pl.vx, pl.vz) > 2.5;
  const kind = M.shotKind(dist, moving, M.canDunk(pl.p, dist), g.rules.three);
  const three = g.isThree(pl.x, pl.z, side);
  const value = g.rules.scoring[three ? 1 : 0];
  const c = near ? M.contest(near.p, nd, kind) : 0;
  const ev = M.shotChance(pl.p, kind, { dist, timing: 0.85, c, stamina: pl.stamina }) * value;
  // finishing a drive
  if (br.plan === 'drive') {
    if (dist < 1.9 || (dist < 2.6 && ahead === 0)) return { ...it, shoot: true };
    const blocked = opp.some((o) => hyp(o.x - hx, o.z) < dist && hyp(o.x - pl.x, o.z - pl.z) < 1.1);
    if (blocked && R() < 0.08) br.plan = null;
    return { tx: hx - sgn * 0.6, tz: 0, sprint: true };
  }
  if (br.decide <= 0) {
    br.decide = 0.38 - 0.18 * ((pl.p.a.iq - 25) / 74) + R() * 0.15;
    const sel = M.shotSelectivity(pl.p); // smarter players want better shots
    const pressure = clock < 5 ? 0.5 : clock < 9 ? 0.2 : 0;
    const ppp = value === 1 ? 0.5 : 0.92; // points per shot the team expects
    if (clock < 2.2) return { ...it, shoot: true };
    // drive when the lane is open and the player can finish
    const lane = !opp.some((o) => { const od = hyp(o.x - hx, o.z); const dd = hyp(o.x - pl.x, o.z - pl.z); return od < dist - 0.3 && dd < 3.2 && od < dist; });
    const finisher = (pl.p.a.layup + pl.p.a.drivingDunk + pl.p.a.speed) / 3;
    if (dist < 9.5 && dist > 2.2 && (lane || (near && near.shook > 0)) && R() < 0.25 + finisher / 200) { br.plan = 'drive'; return { tx: hx - sgn, tz: 0, sprint: true }; }
    const early = clamp((clock - 7) / 14, 0, 1) * 0.3; // patient early in the shot clock: work for a good look
    if (ev > ppp * (0.78 + sel * 0.45) + early - pressure + (R() - 0.5) * 0.12) return { ...it, shoot: true };
    const mate = bestPass(g, pl);
    if (mate && (mate.ev > ev * 1.05 || br.holdT > 2.6) && R() < 0.8) return { ...it, pass: mate.id };
    if (near && nd < 1.4 && R() < 0.05 + 0.15 * ((pl.p.a.ballHandle - 25) / 74)) return { ...it, move: true };
  }
  // probe: drift toward a scoring spot near the top
  const target = spot(g, pl, 0, g.onCourt(side));
  const k = 0.6 + Math.sin(g.time * 0.7 + pl.id) * 0.25;
  return { tx: target.x * k + pl.x * (1 - k), tz: target.z * 0.5 + Math.sin(g.time * 0.5 + pl.id) * 3 };
}

// expected value of passing to each teammate (court vision adds noise)
function bestPass(g, pl) {
  let best = null;
  const err = M.visionError(pl.p);
  for (const m of g.teammates(pl)) {
    const dist = g.hoopDist(m), op = g.openness(m);
    if (g.sides[pl.side].needClear) continue;
    const kind = M.shotKind(dist, false, M.canDunk(m.p, dist), g.rules.three);
    const three = g.isThree(m.x, m.z, m.side);
    const opp = g.opponents(m).reduce((a, o) => Math.min(a, hyp(o.x - m.x, o.z - m.z)), 9);
    const c = opp < 2.4 ? (1 - opp / 2.4) * 0.8 : 0;
    // the lane: is a defender sitting on it?
    let laneRisk = 0;
    for (const o of g.opponents(pl)) {
      const ax = m.x - pl.x, az = m.z - pl.z, L = ax * ax + az * az || 1;
      const u = clamp(((o.x - pl.x) * ax + (o.z - pl.z) * az) / L, 0, 1);
      if (u > 0.15) laneRisk = Math.max(laneRisk, 1 - hyp(pl.x + ax * u - o.x, pl.z + az * u - o.z) / 1.2);
    }
    const ev = M.shotChance(m.p, kind, { dist, timing: 0.85, c, stamina: m.stamina }) * g.rules.scoring[three ? 1 : 0] * (1 - Math.max(0, laneRisk) * 0.8) + (g.R() - 0.5) * err + op * 0.01;
    if (!best || ev > best.ev) best = { id: m.id, ev };
  }
  return best;
}

// ---------------------------------------------------------------- offense without the ball
function offBall(g, pl, hold) {
  const br = pl.brain, R = g.R, side = pl.side;
  const hx = g.hoopX(side), sgn = Math.sign(hx);
  const team = g.onCourt(side);
  const k = team.indexOf(pl);
  const sp = spot(g, pl, k, team);
  const b = g.ball;
  // shot in the air: bigs crash the glass, guards get back
  if (b.state === 'shot') {
    if (pl.p.pos === 'C' || pl.p.pos === 'PF' || R() < 0.002 * pl.p.a.offRebound) return { tx: hx - sgn * 1.6, tz: (k % 2 ? 1 : -1) * 1.2, sprint: true };
    return { tx: g.half ? sp.x : hx - sgn * 13, tz: sp.z * 0.5 };
  }
  // full court: running the floor ahead of the ball
  if (!g.half && hold && hold.x * sgn < 0) return { tx: hx - sgn * (6 + k), tz: sp.z * 0.9, sprint: hold.x * sgn > -6 };
  // pick and roll: a big sets a screen on the handler's defender, then rolls
  if (hold && (pl.p.pos === 'C' || pl.p.pos === 'PF') && g.hoopDist(hold) < 9.5) {
    if (!br.screen && R() < 0.004) br.screen = { t: 0 };
    if (br.screen) {
      br.screen.t += 1 / 60;
      const def = g.opponents(pl).reduce((a, o) => (!a || hyp(o.x - hold.x, o.z - hold.z) < hyp(a.x - hold.x, a.z - hold.z) ? o : a), null);
      if (br.screen.t < 1.6 && def) {
        const dx = def.x - hold.x, dz = def.z - hold.z, d = hyp(dx, dz) || 1;
        return { tx: def.x - (dz / d) * 0.6 * (k % 2 ? 1 : -1), tz: def.z + (dx / d) * 0.6 * (k % 2 ? 1 : -1), screen: true };
      }
      if (br.screen.t < 3) return { tx: hx - sgn * 1.5, tz: 0.5, sprint: true }; // roll
      br.screen = null;
    }
  }
  // backdoor cut when my defender is out of position
  const myDef = g.opponents(pl).reduce((a, o) => (!a || hyp(o.x - pl.x, o.z - pl.z) < hyp(a.x - pl.x, a.z - pl.z) ? o : a), null);
  if (!br.cut && myDef && hyp(myDef.x - pl.x, myDef.z - pl.z) > 2.2 && R() < 0.003 + 0.004 * ((pl.p.a.iq - 25) / 74)) br.cut = { t: 0 };
  if (br.cut) {
    br.cut.t += 1 / 60;
    if (br.cut.t < 1.4) return { tx: hx - sgn * 1.2, tz: sp.z * 0.2, sprint: true };
    br.cut = null;
  }
  // otherwise space the floor, drifting a little
  const wob = Math.sin(g.time * 0.6 + pl.id * 1.7) * 0.8;
  return { tx: sp.x + wob * 0.3, tz: sp.z + wob };
}

// ---------------------------------------------------------------- defense
function defend(g, pl, hold) {
  const br = pl.brain, R = g.R;
  const atk = g.poss;
  const hx = g.hoopX(atk), sgn = Math.sign(hx);
  const mine = g.onCourt(pl.side), theirs = g.onCourt(atk);
  const k = mine.indexOf(pl);
  // assignment: same slot in the lineup (lineups are ordered by position)
  let man = theirs[k] || theirs[0];
  // switch on screens: if a teammate is closer to my man than I am and I'm stuck, swap
  if (br.switchT > 0) br.switchT -= 1 / 60;
  const it = {};
  const b = g.ball;
  // transition: sprint back if I'm behind the ball
  const behind = !g.half && hold && (pl.x - hx) * sgn < -(hold.x - hx) * sgn * -1 && Math.abs(pl.x - hx) > Math.abs(hold.x - hx) + 3;
  // where to stand relative to my man
  const mx = man.x, mz = man.z;
  const toHoopX = hx - mx, toHoopZ = -mz, dh = hyp(toHoopX, toHoopZ) || 1;
  const onBall = hold === man;
  let gap;
  if (onBall) gap = 1.05 + (1 - (pl.p.a.perimeterD - 25) / 74) * 0.4 + (g.hoopDist(man) > 9 ? 1.2 : 0);
  else {
    // sag toward the rim the farther my man is from the ball (help side)
    const fromBall = hold ? hyp(hold.x - mx, hold.z - mz) : 6;
    gap = 1.3 + Math.min(3.2, fromBall * 0.32);
  }
  let tx = mx + (toHoopX / dh) * Math.min(gap, dh - 0.5), tz = mz + (toHoopZ / dh) * Math.min(gap, dh - 0.5);
  // help: the handler beat his man on a drive - the defender nearest the rim steps up
  if (hold && !onBall && g.hoopDist(hold) < 5) {
    const hd = theirs.indexOf(hold) >= 0 ? mine[theirs.indexOf(hold)] : null;
    const beaten = hd && hyp(hd.x - hx, hd.z) > g.hoopDist(hold) + 0.3;
    const helper = mine.filter((m) => m !== hd).reduce((a, m) => (!a || hyp(m.x - hx, m.z) < hyp(a.x - hx, a.z) ? m : a), null);
    if (beaten && helper === pl) {
      br.help = (br.help || 0) + 1 / 60;
      if (br.help > M.helpDelay(pl.p)) { tx = hold.x + (hx - hold.x) * 0.35; tz = hold.z * 0.65; it.sprint = true; }
    } else br.help = 0;
  }
  // shot in the air: box out, bigs go for the board
  if (b.state === 'shot') { tx = mx + (toHoopX / dh) * 0.9; tz = mz + (toHoopZ / dh) * 0.9; }
  // contest jump shots and challenge at the rim
  if (hold && hold.act) {
    const d = hyp(hold.x - pl.x, hold.z - pl.z);
    const sk = hold.act.type === 'jumper' ? 2.6 : 1.9;
    if (d < sk && (onBall || d < 1.5)) {
      tx = hold.x + (hx - hold.x) * 0.1; tz = hold.z;
      const willJump = R() < (0.04 + 0.06 * ((pl.p.a.block - 25) / 74)) * g.diff.react * 3;
      if (willJump && pl.y <= 0 && (hold.act.type === 'finish' || hold.act.t > 0.12)) it.jump = true;
    }
  }
  // gamble for a steal
  if (onBall && hold && !hold.act && hyp(hold.x - pl.x, hold.z - pl.z) < 1.4 && R() < 0.0035 * (0.5 + (pl.p.a.steal - 25) / 74) * g.diff.react) it.steal = true;
  if (behind) { tx = hx - sgn * 3; tz = 0; it.sprint = true; }
  it.tx = tx; it.tz = tz;
  if (!it.sprint) it.sprint = hyp(tx - pl.x, tz - pl.z) > 3;
  return it;
}

// 21: the nearest player guards the ball, everyone else waits for the rebound
function ffaDefense(g, pl, hold) {
  const hx = g.hoopX(pl.side);
  if (!hold) return { tx: hx - 3, tz: (pl.id % 3 - 1) * 2 };
  const others = g.ps.filter((o) => o.onCourt && o !== hold);
  const guard = others.reduce((a, o) => (!a || hyp(o.x - hold.x, o.z - hold.z) < hyp(a.x - hold.x, a.z - hold.z) ? o : a), null);
  if (guard === pl) {
    const save = g.poss; g.poss = hold.side; // reuse the man-to-man logic with the holder as my man
    const sidesOn = [g.sides[pl.side].onCourt, g.sides[hold.side].onCourt];
    const it = defend({ ...g, poss: hold.side, onCourt: (s) => (s === hold.side ? [hold] : [pl]), opponents: g.opponents.bind(g), hoopX: g.hoopX.bind(g), hoopDist: g.hoopDist.bind(g), holder: () => hold, ball: g.ball, R: g.R, diff: g.diff, half: true }, pl, hold);
    g.poss = save; void sidesOn;
    return it;
  }
  // rebound position near the rim, spread out
  const a = (pl.id * 1.3) % (Math.PI * 1.2) - Math.PI * 0.6;
  return { tx: hx - Math.cos(a) * 3.2, tz: Math.sin(a) * 3.2 };
}
