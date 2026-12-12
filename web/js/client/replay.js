// Instant replay: a ring buffer of what the 3D view needs from each sim tick (player
// positions and poses, the ball), and a stand-in game object to play a clip back through
// the normal CourtView, so the replay draws exactly what happened.

const KEEP = 60 * 12; // twelve seconds of ticks

export class Recorder {
  constructor(game) { this.g = game; this.buf = new Array(KEEP); this.n = 0; }

  record() {
    const g = this.g, b = g.ball;
    const ps = g.ps.map((pl) => pl.onCourt ? {
      x: pl.x, y: pl.y, z: pl.z, vx: pl.vx, vz: pl.vz, face: pl.face, shook: pl.shook, onCourt: true,
      act: pl.act ? { type: pl.act.type, t: pl.act.t, rel: pl.act.rel, kind: pl.act.kind, dur: pl.act.dur } : null,
    } : null);
    this.buf[this.n % KEEP] = { tick: g.tick, time: g.time, poss: g.poss, ps, ball: { x: b.x, y: b.y, z: b.z, state: b.state, owner: b.owner } };
    this.n++;
  }

  // is the run-up to this tick still in the buffer?
  covers(eventTick, secsBefore = 2.6) { return this.n > 0 && this.buf[Math.max(0, this.n - KEEP) % KEEP].tick <= eventTick - secsBefore * 60; }
  // frames from `before` seconds ahead of the event tick to `after` seconds past it
  clip(eventTick, before = 2.6, after = 2.0) {
    const out = [], start = Math.max(0, this.n - KEEP);
    for (let i = start; i < this.n; i++) { const f = this.buf[i % KEEP]; if (f.tick >= eventTick - before * 60 && f.tick <= eventTick + after * 60) out.push(f); }
    return out;
  }
}

// a game look-alike for the view: real sides, rules and helpers, recorded bodies and ball
export function replayGame(game, f) {
  const proxy = Object.create(game);
  proxy.time = f.time; proxy.poss = f.poss; proxy.ball = f.ball;
  proxy.ps = game.ps.map((pl, i) => {
    const r = f.ps[i];
    if (!r) return { id: pl.id, side: pl.side, p: pl.p, onCourt: false };
    return { ...r, id: pl.id, side: pl.side, p: pl.p };
  });
  proxy.replay = true;
  return proxy;
}
