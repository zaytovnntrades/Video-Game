// Play-by-play captions. Turns engine events into short broadcast lines.
// Uses its own random source (never the game's), so captions never change a result.

export function lastName(name) {
  const parts = String(name || '').trim().split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : parts[0] || 'Player';
}

const pick = (R, arr) => arr[Math.floor(R() * arr.length)];

const LINES = {
  dunk: ['{n} THROWS IT DOWN!', '{n} with the hammer!', 'Oh, {n} put that one in the rafters!', '{n} rises... and SLAMS it home!', 'Posterized! {n} finishes with authority!'],
  layup: ['{n} lays it in.', '{n} gets to the rim and finishes.', 'Easy two for {n}.', '{n} kisses it off the glass.'],
  close: ['{n} with the soft touch inside.', '{n} hits the floater.', '{n} scores in the paint.'],
  mid: ['{n} pulls up... good!', '{n} buries the jumper.', 'Mid-range money from {n}.', '{n} from the elbow, nothing but net.'],
  three: ['{n} FROM DOWNTOWN... BANG!', '{n} lets it fly... GOT IT!', 'Splash! {n} from deep!', '{n} is heating up from three!', 'Three ball, {n}, count it!'],
  assist: [' Great dish from {a}.', ' {a} with the assist.', ' Beautiful feed by {a}.'],
  andOne: ['And one! {n} draws the contact and scores.'],
  missThree: ['{n} for three... off the rim.', '{n} launches from deep, no good.'],
  miss: ['{n} misses.', '{n} can’t get it to fall.', 'Off the iron from {n}.'],
  oop: ['ALLEY-OOP! {a} lobs, {n} throws it down!', 'Off the lob from {a} — {n} SLAMS it!', '{a} to {n}... ALLEY-OOP!', 'Up top! {n} finishes the oop from {a}!'],
  block: ['REJECTED by {n}!', '{n} sends it back!', 'Get that outta here! {n} with the block!', '{n} swats it away!'],
  steal: ['{n} picks the pocket!', 'Stolen by {n}!', '{n} jumps the lane!', 'Turnover! {n} with the steal.'],
  shook: ['{b} breaks {n}’s ankles!', 'Oh! {n} is on the floor! {b} with the handle!', '{b} shakes {n} loose!'],
  oreb: ['{n} crashes the glass for the offensive board.', 'Second chance: {n} grabs the offensive rebound.'],
  dreb: ['{n} cleans it up.', 'Rebound, {n}.'],
  foul: ['Whistle. Foul on {n}.', '{n} is called for the foul.'],
  shootingFoul: ['Foul on {n}. Shooter goes to the line.', '{n} fouls the shooter.'],
  ftMade: ['{n} knocks down the free throw.'],
  ftMiss: ['{n} misses from the line.'],
  shotClock: ['Shot clock violation!', 'They couldn’t get a shot up in time.'],
  oob: ['Out of bounds. Turnover.'],
  fouledOut: ['{n} has fouled out of this game.'],
  buzzer: ['AT THE BUZZER! {n} BEATS THE CLOCK!'],
  run: ['{t} on a {r}-0 run!', 'That’s a {r}-0 run for {t}. Somebody call timeout!'],
  hot: ['{n} has {p} points tonight!', '{n} is on fire: {p} points and counting.'],
  lead: ['{t} take the lead!', 'Lead change! {t} in front.'],
  tie: ['We’re all tied up at {s}!'],
  half: ['That’s halftime.'],
  quarter: ['End of the quarter.'],
  ot: ['We’re going to overtime!'],
  final: ['That’s the ballgame! {t} win it {w}-{l}.'],
};

function fill(s, v) { return s.replace(/\{(\w)\}/g, (_, k) => v[k] ?? ''); }

export class Commentator {
  constructor(game, R = Math.random) {
    this.g = game; this.R = R;
    this.run = { side: -1, pts: 0 };
    this.lastLead = 0; this.hotCalled = {};
  }

  // returns { text, big } or null
  line(e) {
    const g = this.g, R = this.R;
    const nm = (id) => lastName(g.ps[id]?.p.name);
    const n = e.who != null ? nm(e.who) : '';
    switch (e.t) {
      case 'score': {
        const k = e.kind;
        if (e.oop) { const extra = this.afterScore(e), t = fill(pick(R, LINES.oop), { n, a: nm(e.assist >= 0 ? e.assist : e.who) }); return { text: extra ? t + ' ' + extra : t, big: true }; }
        let t = fill(pick(R, e.buzzer ? LINES.buzzer : k.includes('Dunk') ? LINES.dunk : e.three ? LINES.three : k === 'layup' ? LINES.layup : k === 'closeShot' ? LINES.close : LINES.mid), { n });
        if (e.assist >= 0 && R() < 0.7) t += fill(pick(R, LINES.assist), { a: nm(e.assist) });
        const extra = this.afterScore(e);
        return { text: extra ? t + ' ' + extra : t, big: k.includes('Dunk') || e.three || !!e.buzzer };
      }
      case 'miss': return R() < 0.5 ? { text: fill(pick(R, e.kind === 'threePoint' ? LINES.missThree : LINES.miss), { n }) } : null;
      case 'block': return { text: fill(pick(R, LINES.block), { n }), big: true };
      case 'steal': return { text: fill(pick(R, LINES.steal), { n }), big: false };
      case 'shook': return { text: fill(pick(R, LINES.shook), { n, b: nm(e.by) }), big: true };
      case 'rebound': return R() < (e.off ? 0.8 : 0.25) ? { text: fill(pick(R, e.off ? LINES.oreb : LINES.dreb), { n }) } : null;
      case 'foul': return { text: fill(pick(R, e.shooting ? LINES.shootingFoul : LINES.foul), { n }) };
      case 'ft': return R() < 0.4 ? { text: fill(pick(R, e.made ? LINES.ftMade : LINES.ftMiss), { n }) } : null;
      case 'shotClock': return { text: pick(R, LINES.shotClock) };
      case 'turnover': return e.why === 'out of bounds' ? { text: pick(R, LINES.oob) } : null;
      case 'fouledOut': return { text: fill(pick(R, LINES.fouledOut), { n }) };
      case 'periodEnd': {
        const r = g.rules;
        if (g.clock === Infinity) return null;
        if (e.period >= r.periods) { const [a, b] = g.sides; return a.score === b.score ? { text: pick(R, LINES.ot), big: true } : null; }
        return { text: pick(R, e.period === r.periods / 2 ? LINES.half : LINES.quarter) };
      }
      case 'final': {
        const w = g.sides[e.winner]; if (!w) return null;
        const l = Math.max(...g.sides.filter((s) => s !== w).map((s) => s.score));
        return { text: fill(pick(R, LINES.final), { t: w.name, w: w.score, l }), big: true };
      }
    }
    return null;
  }

  // runs, hot hands, lead changes and ties (two-team games only)
  afterScore(e) {
    const g = this.g, R = this.R;
    if (g.sides.length !== 2) return '';
    if (this.run.side === e.side) this.run.pts += e.pts; else this.run = { side: e.side, pts: e.pts };
    // events are read after the step, so scores and stats already include this basket
    const pl = g.ps[e.who], pts = pl.stats.pts;
    const [a, b] = g.sides, sa = a.score, sb = b.score;
    const lead = Math.sign(sa - sb), prev = this.lastLead; this.lastLead = lead;
    if (lead === 0) return fill(pick(R, LINES.tie), { s: sa });
    if (prev !== 0 && lead !== prev) return fill(pick(R, LINES.lead), { t: g.sides[e.side].name });
    if (this.run.pts >= 8 && this.run.pts - e.pts < 8) return fill(pick(R, LINES.run), { t: g.sides[e.side].name, r: this.run.pts });
    const mark = pts >= 30 ? 30 : pts >= 20 ? 20 : 0;
    if (mark && !this.hotCalled[e.who + ':' + mark]) { this.hotCalled[e.who + ':' + mark] = 1; return fill(pick(R, LINES.hot), { n: lastName(pl.p.name), p: pts }); }
    return '';
  }
}
