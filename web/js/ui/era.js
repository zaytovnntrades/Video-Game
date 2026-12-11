// THE ERA screens: player creator, career hub (play / sim / train / standings / career),
// decision pop-ups (recruiting, draft, free agency, retirement), interviews and All-Star news.
// Installed onto the App class (main.js) like ui/meta.js.
import { mulberry32 } from '../sim/rng.js';
import { makeRules } from '../sim/rules.js';
import { PLAYSTYLES, POSITIONS, LOOK, ATTRS, ATTR_NAMES } from '../sim/players.js';
import { STAGES, PERSONALITIES, newCareer, myTeam, simGame, recordGame, standings, perGame, decide, train, trainCost, checkAllStar, legacyTier, INTERVIEW, answerInterview, draftProjection, teamOvr, blankLine } from '../meta/era.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rnd = () => (Math.random() * 2 ** 31) | 0;
const ft = (m) => { const i = Math.round(m / 0.0254); return `${Math.floor(i / 12)}'${i % 12}"`; };
const money = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);
const f1 = (v) => v.toFixed(1);
const pct = (v) => (v ? (v * 100).toFixed(0) + '%' : '—');
// height range per position, in metres (the creator slider)
const HEIGHTS = { PG: [1.78, 1.98], SG: [1.88, 2.03], SF: [1.96, 2.08], PF: [2.01, 2.13], C: [2.06, 2.21] };
const MOUTHS = ['Grin', 'Smirk', 'Calm', 'Shout'];
const SHAPES = ['Round', 'Long', 'Wide'];

const methods = {
  // ---------------------------------------------------------------- entry
  openEra() {
    if (this.save.era) return this.renderEraHub();
    this.newSpec();
    this.show('era-new');
    this.renderCreator();
  },

  // ---------------------------------------------------------------- creator
  newSpec() {
    this.spec = { first: 'Jordan', last: 'Rivers', pos: 'SG', style: 'threeLevel', height: 1.96, weight: 90, wingspan: 2.03, hand: 'R', number: 3, personality: 'competitor', look: { skin: LOOK.skin[4], hair: 3, hairColor: LOOK.hairColor[0], facial: 0, accessory: 1, shoes: LOOK.shoes[2], face: { eye: 1, mouth: 0, shape: 0 } } };
  },
  renderCreator() {
    const S = this.spec, L = S.look, [hMin, hMax] = HEIGHTS[S.pos];
    S.height = Math.min(hMax, Math.max(hMin, S.height));
    const chips = (key, opts, cur) => opts.map(([v, n]) => `<button class="chip${String(cur) === String(v) ? ' sel' : ''}" data-k="${key}" data-v="${v}">${n}</button>`).join('');
    const sw = (key, list, cur) => list.map((c) => `<button class="sw${c === cur ? ' sel' : ''}" data-k="${key}" data-v="${c}" style="--c:${c}" aria-label="${c}"></button>`).join('');
    const sel = (key, list, cur) => `<select data-k="${key}">${list.map((n, i) => `<option value="${i}"${+cur === i ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
    $('#cr-form').innerHTML = `
      <div class="field two"><label>First name<input data-k="first" maxlength="14" value="${esc(S.first)}"></label><label>Last name<input data-k="last" maxlength="16" value="${esc(S.last)}"></label></div>
      <div class="field"><b>Position</b><div class="chips">${chips('pos', POSITIONS.map((p) => [p, p]), S.pos)}</div></div>
      <div class="field"><b>Height <em>${ft(S.height)}</em></b><input type="range" data-k="height" min="${hMin}" max="${hMax}" step="0.01" value="${S.height}"></div>
      <div class="field two"><label>Weight <em>${Math.round(S.weight * 2.2)} lb</em><input type="range" data-k="weight" min="72" max="130" step="1" value="${S.weight}"></label><label>Wingspan <em>${ft(S.wingspan)}</em><input type="range" data-k="wingspan" min="${(S.height - 0.04).toFixed(2)}" max="${(S.height + 0.16).toFixed(2)}" step="0.01" value="${S.wingspan}"></label></div>
      <div class="field two"><div><b>Shooting hand</b><div class="chips">${chips('hand', [['R', 'Right'], ['L', 'Left']], S.hand)}</div></div><label>Jersey number<input data-k="number" type="number" min="0" max="99" value="${S.number}"></label></div>
      <div class="field"><b>Playstyle</b><div class="chips">${chips('style', Object.entries(PLAYSTYLES).map(([k, v]) => [k, v.name]), S.style)}</div><small class="dim">${esc(PLAYSTYLES[S.style].perk || '')}</small></div>
      <div class="field"><b>Personality</b><div class="chips">${chips('personality', Object.entries(PERSONALITIES).map(([k, v]) => [k, v.name]), S.personality)}</div><small class="dim">${esc(PERSONALITIES[S.personality].note)}</small></div>
      <div class="field"><b>Skin tone</b><div class="sws">${sw('look.skin', LOOK.skin, L.skin)}</div></div>
      <div class="field two"><label>Hair${sel('look.hair', LOOK.hair, L.hair)}</label><label>Facial hair${sel('look.facial', LOOK.facial, L.facial)}</label></div>
      <div class="field"><b>Hair colour</b><div class="sws">${sw('look.hairColor', LOOK.hairColor, L.hairColor)}</div></div>
      <div class="field two"><label>Accessory${sel('look.accessory', LOOK.accessory, L.accessory)}</label><label>Face shape${sel('face.shape', SHAPES, L.face.shape)}</label></div>
      <div class="field two"><label>Expression${sel('face.mouth', MOUTHS, L.face.mouth)}</label><label>Eye size<input type="range" data-k="face.eye" min="0.8" max="1.25" step="0.05" value="${L.face.eye}"></label></div>
      <div class="field"><b>Shoes</b><div class="sws">${sw('look.shoes', LOOK.shoes, L.shoes)}</div></div>`;
    const set = (k, v) => {
      if (k.startsWith('look.')) L[k.slice(5)] = v;
      else if (k.startsWith('face.')) L.face[k.slice(5)] = v;
      else S[k] = v;
    };
    const num = (k, v) => (['height', 'weight', 'wingspan', 'number', 'look.hair', 'look.facial', 'look.accessory', 'face.shape', 'face.mouth', 'face.eye'].includes(k) ? +v : v);
    for (const b of $$('#cr-form [data-k]')) {
      const k = b.dataset.k;
      if (b.tagName === 'BUTTON') b.onclick = () => { set(k, num(k, b.dataset.v)); this.sfx.play('ui'); this.renderCreator(); };
      else if (b.type === 'range') { b.oninput = () => { set(k, num(k, b.value)); const em = b.closest('label,.field')?.querySelector('em'); if (em) em.textContent = k === 'weight' ? `${Math.round(S.weight * 2.2)} lb` : k === 'face.eye' ? '' : ft(+b.value); }; b.onchange = () => this.renderCreator(); }
      else b.onchange = () => { set(k, num(k, k === 'number' ? Math.max(0, Math.min(99, +b.value || 0)) : b.value)); this.renderCreator(); };
    }
    this.creatorPreview();
  },
  creatorPreview() {
    const S = this.spec, p = { name: `${S.first} ${S.last}`, number: S.number, pos: S.pos, height: S.height, weight: S.weight, wingspan: S.wingspan, hand: S.hand, look: S.look };
    const key = 'era-prev-' + JSON.stringify([S.first, S.last, S.number, S.height, S.weight, S.look]);
    const img = $('#cr-portrait');
    const url = this.portraits.get(key, p, { jersey: '#c8102e', trim: '#ffffff', shorts: '#c8102e', style: 'pro' }, (u) => { if (this.mode === 'era-new') img.src = u; });
    if (url) img.src = url;
    $('#cr-tag').innerHTML = `<b>${esc(S.first)} ${esc(S.last)}</b><small>#${S.number} · ${S.pos} · ${ft(S.height)} · ${Math.round(S.weight * 2.2)} lb · ${PLAYSTYLES[S.style].name}</small>`;
  },
  startCareer() {
    const S = this.spec;
    if (!S.first.trim() || !S.last.trim()) return this.pop('Enter a first and last name');
    this.save.era = newCareer(structuredClone(S), rnd());
    this.persist();
    this.sfx.play('cheer');
    this.renderEraHub();
    this.eraModal(`<h2>Welcome to ${esc(myTeam(this.save.era).name)}</h2><p>You made the varsity team as a junior. Two high-school seasons to earn college offers, then college, the draft and the pros.</p><ul class="tips"><li><b>Play</b> a game to control only your player. <b>Sim</b> it for a quick result (less XP than a big game played yourself).</li><li>Spend <b>XP</b> in Training. Ratings get pricier as they rise, so spread it early.</li><li>Your <b>role</b> depends on beating the best teammate at your position.</li></ul>`, [['Let’s go', null]]);
  },

  // ---------------------------------------------------------------- hub
  renderEraHub(tab = this.eraTab || 'season') {
    const era = this.save.era; if (!era) return this.openEra();
    this.eraTab = tab;
    this.show('era');
    const S = STAGES[era.stage], me = era.player, t = era.done ? null : myTeam(era);
    const year = era.done ? 'Retired' : era.stage === 'pro' ? `Season ${era.seasonNo + 1} · Age ${era.age}` : `${S.years[era.seasonNo]} · Age ${era.age}`;
    const img = $('#era-portrait');
    const kit = t ? { jersey: t.color, trim: t.color2, shorts: t.color, style: 'pro' } : { jersey: '#333', trim: '#d4af37', shorts: '#333', style: 'pro' };
    const key = `era-me-${era.seed}-${t?.id ?? 'ret'}-${era.history.length}`;
    const url = this.portraits.get(key, me, kit, (u) => { if (this.mode === 'era') img.src = u; }); if (url) img.src = url;
    $('#era-head').innerHTML = `<div class="who"><small>${esc(S.name)} · ${esc(year)}</small><h2>${esc(me.name)}</h2><p>#${me.number} · ${me.pos} · ${ft(me.height)} · ${PLAYSTYLES[me.style].name}</p>${t ? `<p class="team" style="--c:${t.color};--c2:${t.color2}"><i></i>${esc(t.name)} · <b>${era.role}</b></p>` : ''}</div><div class="ovr"><b>${me.ovr}</b><small>OVR</small></div>`;
    $('#era-meters').innerHTML = [['XP', era.xp], ['Rep', era.rep], ['Chemistry', era.chemistry + '%'], ['Legacy', `${era.legacy} · ${legacyTier(era)}`], ...(era.stage === 'pro' ? [['Earnings', money(era.money)], ['Contract', era.contract ? `${money(era.contract.salary)}/yr · ${era.contract.years}y` : '—']] : era.stage === 'college' ? [['Draft stock', draftLabel(draftProjection(era))]] : [])].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('');
    $$('#era-tabs .chip').forEach((b) => { b.classList.toggle('sel', b.dataset.tab === tab); b.onclick = () => { this.sfx.play('ui'); this.renderEraHub(b.dataset.tab); }; });
    const body = $('#era-body');
    if (era.done) body.innerHTML = this.eraRetired();
    else if (tab === 'season') body.innerHTML = this.eraSeason();
    else if (tab === 'train') body.innerHTML = this.eraTrain();
    else if (tab === 'table') body.innerHTML = this.eraTable();
    else body.innerHTML = this.eraCareer();
    // actions
    for (const b of $$('#era-body [data-act]')) b.onclick = () => this.eraAction(b.dataset.act);
    for (const b of $$('#era-body [data-train]')) b.onclick = () => { if (train(era, b.dataset.train)) { this.sfx.play('ui'); this.persist(); this.renderEraHub('train'); } };
    if (era.decision && !era.done && !this.eraModalOpen) this.showDecision();
  },
  eraSeason() {
    const era = this.save.era, s = era.season, S = STAGES[era.stage], t = myTeam(era), pg = perGame(s.stats);
    const next = this.eraNext();
    const nextCard = next ? `<div class="nextgame" style="--c:${next.opp.color};--c2:${next.opp.color2}"><small>${esc(next.label)}</small><h3>${next.home ? 'vs' : '@'} ${esc(next.opp.name)}</h3><p>Their OVR ${Math.round(teamOvr(next.opp))} · Yours ${Math.round(teamOvr(t))} · ${next.opp.w}-${next.opp.l}</p>
      <div class="row2"><button class="big accent" data-act="play">▶ Play game</button><button class="big" data-act="sim">Sim game</button></div>${s.phase === 'regular' ? `<button class="chip" data-act="simall">Sim rest of regular season</button>` : ''}</div>` : '<p class="dim">Season complete.</p>';
    const last = s.games.slice(-5).reverse().map((g) => { const o = s.league.find((x) => x.id === g.opp); return `<tr class="${g.won ? 'w' : 'l'}"><td>${g.won ? 'W' : 'L'} ${g.sa}-${g.sb}</td><td>${esc(o?.name || '')}${g.phase === 'playoffs' ? ` <small>${esc(S.rounds[g.round])}</small>` : ''}</td><td>${g.line.pts} pts · ${g.line.reb} reb · ${g.line.ast} ast${g.played ? ' <small class="tag">played</small>' : ''}</td></tr>`; }).join('');
    return `${nextCard}
      <div class="statline">${[['Record', `${t.w}-${t.l}`], ['PPG', f1(pg.ppg)], ['RPG', f1(pg.rpg)], ['APG', f1(pg.apg)], ['SPG', f1(pg.spg)], ['BPG', f1(pg.bpg)], ['FG%', pct(pg.fg)], ['3P%', pct(pg.tp)], ['FT%', pct(pg.ft)], ['MIN', f1(pg.mpg)]].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>
      ${last ? `<h3>Recent games</h3><table class="box">${last}</table>` : ''}`;
  },
  eraNext() {
    const era = this.save.era, s = era.season, S = STAGES[era.stage];
    if (era.done || era.decision || s.phase === 'done') return null;
    if (s.phase === 'regular') { const g = s.schedule[s.game]; return { opp: s.league.find((x) => x.id === g.opp), home: g.home, label: `Game ${s.game + 1} of ${s.schedule.length}` }; }
    return { opp: s.league.find((x) => x.id === s.playoffs.opp), home: true, label: `Playoffs · ${S.rounds[s.playoffs.round]} · seed #${s.playoffs.seed}` };
  },
  eraTrain() {
    const era = this.save.era, a = era.player.a;
    return `<p class="dim">You have <b>${era.xp} XP</b>. Each point costs more as the rating climbs (shown on the button). Ratings also grow a little each off-season.</p>` + Object.entries(ATTRS).map(([group, keys]) => `<h3>${group[0].toUpperCase() + group.slice(1)}</h3><div class="traingrid">${keys.map((k) => { const c = trainCost(a[k]); return `<div class="tr"><span>${esc(ATTR_NAMES[k])}</span><i class="bar"><em style="width:${((a[k] - 25) / 74) * 100}%"></em></i><b>${a[k]}</b><button class="chip" data-train="${k}" ${a[k] >= 99 || era.xp < c ? 'disabled' : ''}>+1 · ${c}</button></div>`; }).join('')}</div>`).join('');
  },
  eraTable() {
    const era = this.save.era, rows = standings(era);
    return `<table class="box"><tr><th>#</th><th>Team</th><th>W</th><th>L</th><th>OVR</th></tr>${rows.map((t, i) => `<tr${t.id === era.teamId ? ' class="me"' : ''}><td>${i + 1}</td><td><i class="dot" style="--c:${t.color}"></i>${esc(t.name)}</td><td>${t.w}</td><td>${t.l}</td><td>${Math.round(teamOvr(t))}</td></tr>`).join('')}</table><p class="dim">Top 8 make the playoffs.</p>`;
  },
  eraCareer() {
    const era = this.save.era;
    const rows = era.history.map((h) => { const pg = perGame(h.stats); return `<tr><td>${esc(h.label)}</td><td>${esc(h.team)}</td><td>${h.w}-${h.l}</td><td>${h.ovr}</td><td>${f1(pg.ppg)}</td><td>${f1(pg.rpg)}</td><td>${f1(pg.apg)}</td><td>${pct(pg.fg)}</td><td>${esc(h.playoffs)}</td></tr>`; }).join('');
    const tot = era.history.reduce((L, h) => { for (const k in h.stats) L[k] = (L[k] || 0) + h.stats[k]; return L; }, blankLine());
    return `${rows ? `<table class="box"><tr><th>Season</th><th>Team</th><th>Rec</th><th>OVR</th><th>PPG</th><th>RPG</th><th>APG</th><th>FG%</th><th>Playoffs</th></tr>${rows}</table><p class="dim">Career: ${tot.g} games · ${tot.pts} pts · ${tot.reb} reb · ${tot.ast} ast</p>` : '<p class="dim">No completed seasons yet.</p>'}
      <h3>Awards &amp; milestones</h3>${era.awards.length ? `<ul class="awards">${era.awards.map((a) => `<li>🏅 ${esc(a)}</li>`).join('')}</ul>` : '<p class="dim">None yet. Win games and post big numbers.</p>'}
      <button class="chip danger" data-act="abandon">Delete this career</button>`;
  },
  eraRetired() {
    const era = this.save.era;
    return `<div class="retired"><h2>${era.hallOfFame ? '🏛️ Hall of Fame' : 'Career over'}</h2><p>Legacy <b>${era.legacy}</b> · <b>${legacyTier(era)}</b>${era.money ? ` · Earned ${money(era.money)}` : ''}</p></div>${this.eraCareer()}<button class="big accent" data-act="new">Start a new career</button>`;
  },

  // ---------------------------------------------------------------- actions
  eraAction(act) {
    const era = this.save.era;
    if (act === 'play') return this.startEraGame();
    if (act === 'sim') { const r = this.simEraGame(); this.persist(); this.afterEraGame(r); return; }
    if (act === 'simall') { let r; while (!era.decision && era.season.phase === 'regular') r = this.simEraGame(); this.persist(); this.pop('Regular season simmed'); this.renderEraHub('season'); return; }
    if (act === 'abandon') return this.eraModal('<h2>Delete this career?</h2><p>This can’t be undone.</p>', [['Delete', () => { this.save.era = null; this.persist(); this.openEra(); }], ['Keep it', null]]);
    if (act === 'new') { this.save.era = null; this.persist(); this.openEra(); }
  },
  simEraGame() {
    const era = this.save.era, n = this.eraNext(); if (!n) return null;
    const R = mulberry32(rnd());
    const r = simGame(R, myTeam(era), n.opp, { me: era.player, role: era.role, minutes: STAGES[era.stage].minutes, chem: era.chemistry });
    const res = recordGame(era, r);
    res.allStar = checkAllStar(era);
    return res;
  },
  afterEraGame(res, played = false) {
    const era = this.save.era;
    this.renderEraHub('season');
    if (!res) return;
    const queue = [];
    if (res.allStar) queue.push(() => this.eraModal(`<h2>⭐ All-Star!</h2><p>${esc(era.player.name)} was voted an All-Star this season. +50 rep at season’s end.</p>`, [['Nice', null]], next));
    if (played && Math.random() < 0.6) {
      const q = INTERVIEW[res.won && res.line.pts >= 12 ? 0 : !res.won ? 1 : 2];
      queue.push(() => this.eraModal(`<small class="dim">Postgame interview</small><h2>“${esc(q.q)}”</h2>`, q.a.map(([txt, tone]) => [txt, () => { answerInterview(era, tone); this.persist(); this.pop(tone === 'team' ? '+Chemistry' : tone === 'brash' ? '+Rep · −Chemistry' : '+Rep · +Chemistry · +20 XP'); }]), next, true));
    }
    const next = () => { const f = queue.shift(); if (f) f(); else this.renderEraHub(); };
    next();
  },

  // a played game: only your player, the stage's rules, shortened periods
  startEraGame() {
    const era = this.save.era, n = this.eraNext(); if (!n) return;
    this.endGame(true);
    const t = myTeam(era), S = STAGES[era.stage];
    const meIdx = t.players.findIndex((p) => p.me);
    const rules = makeRules(S.rules, { periodMinutes: this.save.settings.minutes });
    const side = (x) => ({ ...x, players: x.players, lineup: x.lineup });
    this.ctx = { mode: 'era', side: 0, difficulty: this.save.settings.difficulty, eraOpp: n.opp.id, eraFull: S.minutes, eraPlayed: rules.periods * rules.periodMinutes };
    this.launch([side(t), side(n.opp)], rules, { humans: [0], venue: era.stage === 'hs' ? 'rec' : 'arena', kitStyle: era.stage === 'hs' ? 'pro' : null, lock: { 0: meIdx }, cards: false });
    this.intro(t, n.opp);
  },
  // the played game's result, projected to a full-length game for season stats
  finishEraGame() {
    const g = this.game, ctx = this.ctx, era = this.save.era; if (!g || ctx.paid) return '';
    ctx.paid = true;
    const k = ctx.eraFull / Math.max(1, ctx.eraPlayed);
    const meId = g.sides[0].lockId, st = g.ps[meId].stats;
    const line = { min: Math.round((st.sec / 60) * k), gs: 1 };
    for (const key of ['pts', 'stl', 'blk', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'ast']) line[key] = Math.round(st[key] * k);
    line.reb = Math.round((st.oreb + st.dreb) * k);
    line.tpm = Math.min(line.tpm, line.tpa, line.fgm); line.fgm = Math.min(line.fgm, line.fga); line.ftm = Math.min(line.ftm, line.fta);
    let sa = Math.round(g.sides[0].score * k), sb = Math.round(g.sides[1].score * k);
    const won = g.winner === 0;
    if (won && sa <= sb) sa = sb + 1; if (!won && sb <= sa) sb = sa + 1;
    line.pts = Math.min(line.pts, sa);
    const res = recordGame(era, { sa, sb, line, played: true });
    res.allStar = checkAllStar(era);
    this.persist();
    ctx.eraRes = res;
    return `<span class="${won ? 'win' : 'loss'}">${won ? 'WIN' : 'LOSS'}</span><span>+${res.xp} XP</span><span>+${res.rep} rep</span><span class="dim">Your line (projected to a full ${ctx.eraFull}-minute game): ${line.pts} pts · ${line.reb} reb · ${line.ast} ast · ${line.fgm}-${line.fga} FG</span>`;
  },

  // back to the hub. Quitting mid-game sims the rest so a bad start can't be thrown away.
  leaveEra() {
    const ctx = this.ctx, done = ctx?.paid;
    this.endGame(true);
    if (done) return this.afterEraGame(ctx.eraRes, true);
    const r = this.simEraGame(); this.persist();
    this.pop('Game simmed to the final buzzer');
    this.afterEraGame(r);
  },
  randomSpec() {
    const R = Math.random, pick = (a) => a[Math.floor(R() * a.length)];
    const FIRST = ['Marcus', 'Dante', 'Eli', 'Theo', 'Kofi', 'Mateo', 'Andre', 'Jalen', 'Rio', 'Nico', 'Isaiah', 'Omar', 'Ty', 'Malik', 'Luca'];
    const LAST = ['Rivers', 'Okafor', 'Banks', 'Vance', 'Holloway', 'Reyes', 'Brooks', 'Mensah', 'Calloway', 'Pryor', 'Sato', 'Whitfield', 'Duarte', 'Kane'];
    const pos = pick(POSITIONS), [a, b] = HEIGHTS[pos], h = +(a + R() * (b - a)).toFixed(2);
    this.spec = { first: pick(FIRST), last: pick(LAST), pos, style: pick(Object.keys(PLAYSTYLES)), height: h, weight: Math.round(78 + (h - 1.78) * 90 + R() * 8), wingspan: +(h + R() * 0.12).toFixed(2), hand: R() < 0.85 ? 'R' : 'L', number: Math.floor(R() * 100), personality: pick(Object.keys(PERSONALITIES)),
      look: { skin: pick(LOOK.skin), hair: Math.floor(R() * LOOK.hair.length), hairColor: pick(LOOK.hairColor), facial: Math.floor(R() * LOOK.facial.length), accessory: Math.floor(R() * LOOK.accessory.length), shoes: pick(LOOK.shoes), face: { eye: +(0.85 + R() * 0.35).toFixed(2), mouth: Math.floor(R() * 4), shape: Math.floor(R() * 3) } } };
  },

  // ---------------------------------------------------------------- decisions
  showDecision() {
    const era = this.save.era, d = era.decision; if (!d || era.done) return;
    const h = era.history.at(-1);
    const summary = h ? `<div class="seasonend"><small>${esc(h.label)} · ${esc(h.team)}</small><p><b>${h.w}-${h.l}</b>${h.playoffs ? ` · ${esc(h.playoffs)}` : ''} · ${f1(perGame(h.stats).ppg)} ppg</p>${h.awards.length ? `<p>${h.awards.map((a) => `🏅 ${esc(a)}`).join(' · ')}</p>` : ''}</div>` : '';
    const go = (choice) => () => { decide(era, choice); this.persist(); this.eraTab = 'season'; this.renderEraHub(); };
    if (d.type === 'nextSeason') {
      const nxt = era.stage === 'pro' ? `Season ${era.seasonNo + 2}` : STAGES[era.stage].years[era.seasonNo + 1];
      return this.eraModal(`<h2>Season over</h2>${summary}<p>Off-season growth applied: you’re now <b>${era.player.ovr} OVR</b>.</p>`, [[`Start ${nxt}`, go({})], ...(d.retireOk ? [['Retire', go({ retire: true })]] : [])]);
    }
    if (d.type === 'recruit') {
      return this.eraModal(`<h2>Recruiting: ${'★'.repeat(d.stars)}${'☆'.repeat(5 - d.stars)} prospect</h2>${summary}<p>Choose your college. Prestige makes the team stronger, but a strong team means more competition for your spot.</p><div class="offers">${d.offers.map((o, i) => `<button class="offer" data-i="${i}"><b>${esc(o.name)}</b><small>Prestige ${'★'.repeat(o.prestige)}</small><em>Coach’s promise: ${o.promise}</em></button>`).join('')}</div>`, [], null, false, (el) => { for (const b of $$('.offer', el)) b.onclick = () => { this.closeEraModal(); go({ offer: +b.dataset.i })(); this.pop(`Committed to ${d.offers[+b.dataset.i].name}!`); }; });
    }
    if (d.type === 'draftChoice') return this.eraModal(`<h2>Declare for the draft?</h2>${summary}<p>Projected pick: <b>${draftLabel(d.projection)}</b>. Another college year can raise your stock, but scouts also prefer younger players.</p>`, [['Declare for the draft', () => this.eraDraft({ declare: true })], ['Return to college', go({ declare: false })]]);
    if (d.type === 'draftForced') return this.eraModal(`<h2>Draft night</h2>${summary}<p>Your college career is over. Projected: <b>${draftLabel(d.projection)}</b>.</p>`, [['Enter the draft', () => this.eraDraft({})]]);
    if (d.type === 'freeAgency') {
      return this.eraModal(`<h2>Free agency</h2>${summary}<p>Your contract is up. Pick an offer.</p><div class="offers">${d.offers.map((o, i) => `<button class="offer" data-i="${i}"><b>${money(o.salary)}/yr</b><small>${o.years} year${o.years > 1 ? 's' : ''}${o.contender ? ' · 🏆 contender' : ''}</small><em>${o.contender ? 'Stronger team, fewer minutes' : 'Bigger role'}</em></button>`).join('')}</div>`, d.retireOk ? [['Retire instead', go({ retire: true })]] : [], null, false, (el) => { for (const b of $$('.offer', el)) b.onclick = () => { this.closeEraModal(); go({ offer: +b.dataset.i })(); }; });
    }
    if (d.type === 'retireForced') return this.eraModal(`<h2>Time to hang them up</h2>${summary}<p>Teams have stopped calling. Your career is complete.</p>`, [['Retire', go({})]]);
  },
  eraDraft(choice) {
    const era = this.save.era;
    decide(era, choice); this.persist();
    const team = myTeam(era);
    this.sfx.play('cheer');
    this.eraModal(`<small class="dim">Draft night</small><h2>${era.draft.pick ? `Pick #${era.draft.pick} (round ${era.draft.round})` : 'Undrafted'}</h2><p>${era.draft.pick ? `The <b>${esc(team.name)}</b> select ${esc(era.player.name)}.` : `${esc(era.player.name)} signs with the <b>${esc(team.name)}</b> as a free agent.`}</p><p>Rookie contract: ${money(era.contract.salary)}/yr for ${era.contract.years} year${era.contract.years > 1 ? 's' : ''}.</p>`, [['Start your pro career', () => { this.eraTab = 'season'; this.renderEraHub(); }]]);
  },

  // ---------------------------------------------------------------- modal
  eraModal(html, buttons = [], after = null, noClose = false, wire = null) {
    const m = $('#era-modal');
    $('#em-body').innerHTML = html;
    $('#em-btns').innerHTML = buttons.map(([t], i) => `<button class="big${i === 0 ? ' accent' : ''}" data-i="${i}">${esc(t)}</button>`).join('');
    $('#em-btns').classList.toggle('stack', noClose);
    this.eraModalOpen = true; m.hidden = false;
    for (const b of $$('#em-btns button')) b.onclick = () => { this.sfx.play('ui'); this.closeEraModal(); const f = buttons[+b.dataset.i][1]; if (f) f(); if (after) after(); else if (!f) this.renderEraHub(); };
    if (wire) wire(m);
  },
  closeEraModal() { $('#era-modal').hidden = true; this.eraModalOpen = false; },
};
const draftLabel = (p) => (p > 60 ? 'Undrafted' : p <= 3 ? `Top 3 (#${p})` : p <= 14 ? `Lottery (#${p})` : p <= 30 ? `1st round (#${p})` : `2nd round (#${p})`);

export function installEra(App) { Object.assign(App.prototype, methods); }
