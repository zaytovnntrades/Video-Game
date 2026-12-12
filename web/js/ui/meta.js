// Collection, packs, crew & boost deck, Streetball hub, cups, rewards and the in-game
// boost tray. Installed onto the App class (main.js) so it shares its state.
import { mulberry32 } from '../sim/rng.js';
import { makeRules } from '../sim/rules.js';
import { DIFFICULTY, DIFFICULTY_KEYS } from '../sim/model.js';
import { PLAYSTYLES, POSITIONS } from '../sim/players.js';
import { BOOSTS, BOOST_KEYS } from '../sim/boosts.js';
import { RARITY, RARITY_KEYS, cardPool, openPack, PACKS, cardPlayer, applyUpgrade, upgradeCost, canUpgrade, crewTeam, bestLineup, gameReward, repTier } from '../meta/collection.js';
import { VENUES, VENUE_KEYS, OUTFITS, CUPS, featuredCup, cupPrize, generateCrews, makeBracket, advanceBracket, userMatch } from '../meta/street.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rnd = () => (Math.random() * 2 ** 31) | 0;
const CREW_COLORS = [['#ff6b1a', '#1b1f2a'], ['#00d1b2', '#101820'], ['#ffd400', '#111111'], ['#ff3d7f', '#14213d'], ['#7b2ff7', '#f1f1f1'], ['#e63946', '#f1faee'], ['#3a86ff', '#ffbe0b'], ['#06d6a0', '#073b4c'], ['#111111', '#d4af37'], ['#f1f1f1', '#c0392b']];
const TRASH = ['Too small!', 'Get that outta here!', "You can't guard me!", 'Count it!', 'Next!', 'Cash!', "Who's got him?", 'All day!', 'My court!', 'Too easy!', 'Check the scoreboard!', 'Bring a friend next time!'];
const FORMAT_NAMES = { 1: '1v1', 3: '3v3', 5: '5v5', 21: '21' };

const methods = {
  // ---------------------------------------------------------------- wallet & helpers
  wallet() {
    const s = this.save, t = repTier(s.rep);
    for (const el of $$('[data-coins]')) el.textContent = `🪙 ${s.coins.toLocaleString()}`;
    $('#wallet').innerHTML = `<b>🪙 ${s.coins.toLocaleString()}</b><span>⭐ ${esc(t.name)} · ${s.rep} rep</span><small>${s.cards.length} cards · ${Object.values(s.boosts).reduce((a, b) => a + b, 0)} boosts</small>`;
    $('#btn-starter').hidden = !!s.opened.starter;
  },
  earn(coins = 0, rep = 0) { this.save.coins += coins; this.save.rep += rep; this.persist(); this.wallet(); },
  pool() { return (this._pool ||= cardPool(this.teams)); },
  crews() { return (this._crews ||= generateCrews(7)); },
  crew() { return crewTeam(this.save); },
  deckIds() { return this.save.deck.filter((id) => (this.save.boosts[id] || 0) > 0).slice(0, 3); },

  cardEl(card, { cls = '', tag = '' } = {}) {
    const p = cardPlayer(card), inCrew = this.save.crew.cards.includes(card.uid);
    return `<button class="pc r-${card.rarity} ${cls}" data-uid="${card.uid}" style="--c:${card.team.color};--c2:${card.team.color2}">
      <span class="pc-ovr">${p.ovr}<small>${p.pos}</small></span>${inCrew ? '<span class="pc-crew">CREW</span>' : ''}
      <img class="pc-img" data-pk="${card.uid}" alt="">
      <b class="pc-name">${esc(p.name)}</b><small class="pc-meta">${PLAYSTYLES[p.style].name}</small>
      <span class="pc-foot"><i>${RARITY[card.rarity].name}</i><i>Lv ${card.lvl}/${RARITY[card.rarity].maxLvl}</i></span>${tag}</button>`;
  },
  fillPortraits(root) {
    const byId = new Map(this.save.cards.map((c) => [c.uid, c]));
    for (const img of $$('img[data-pk]', root)) {
      const c = (this._revealCards && this._revealCards.get(img.dataset.pk)) || byId.get(img.dataset.pk); if (!c) continue;
      const url = this.portraits.get(c.uid, c.p, { jersey: c.team.color, trim: c.team.color2, shorts: c.team.color, style: 'tank' }, (u) => { img.src = u; });
      if (url) img.src = url;
    }
  },

  // ---------------------------------------------------------------- collection
  renderCollection() {
    const f = (this.colFilter ||= { pos: 'all', rar: 'all' });
    const chip = (k, v, n) => `<button class="chip${f[k] === v ? ' sel' : ''}" data-f="${k}" data-v="${v}">${n}</button>`;
    $('#col-filter').innerHTML = [chip('pos', 'all', 'All'), ...POSITIONS.map((p) => chip('pos', p, p)), chip('pos', 'crew', 'In crew'), '<span class="gap"></span>', chip('rar', 'all', 'Any rarity'), ...RARITY_KEYS.map((r) => chip('rar', r, RARITY[r].name))].join('');
    for (const b of $$('#col-filter [data-f]')) b.onclick = () => { f[b.dataset.f] = b.dataset.v; this.renderCollection(); };
    const cards = this.save.cards.filter((c) => (f.pos === 'all' || (f.pos === 'crew' ? this.save.crew.cards.includes(c.uid) : c.p.pos === f.pos)) && (f.rar === 'all' || c.rarity === f.rar))
      .sort((a, b) => cardPlayer(b).ovr - cardPlayer(a).ovr);
    $('#col-count').textContent = `${this.save.cards.length} cards`;
    $('#col-grid').innerHTML = cards.length ? cards.map((c) => this.cardEl(c)).join('') : `<p class="dim empty">No cards here yet. Open packs to collect players: <button class="accent" data-go2="packs">Card Packs</button></p>`;
    for (const b of $$('#col-grid .pc')) b.onclick = () => this.openCard(b.dataset.uid);
    for (const b of $$('[data-go2]')) b.onclick = () => this.show(b.dataset.go2);
    this.fillPortraits($('#col-grid'));
  },
  openCard(uid) {
    const s = this.save, card = s.cards.find((c) => c.uid === uid); if (!card) return;
    const p = cardPlayer(card), inCrew = s.crew.cards.includes(uid), cost = upgradeCost(card);
    this.playerCard(p, { ...card.team, name: card.team.name });
    const body = $('#card-body');
    body.insertAdjacentHTML('afterbegin', `<div class="cardtop">${this.cardEl(card, { cls: 'big' })}<div class="cardacts">
      <h3>Training</h3><p class="dim">Each level adds +2 to four ratings, mostly the ones its playstyle uses. ${RARITY[card.rarity].name} cards train to level ${RARITY[card.rarity].maxLvl}.</p>
      <button class="accent" id="ca-train" ${canUpgrade(card) && s.coins >= cost ? '' : 'disabled'}>${canUpgrade(card) ? `Train to Lv ${card.lvl + 1} · 🪙 ${cost}` : 'Max level'}</button>
      <h3>Crew</h3><button id="ca-crew" ${!inCrew && s.crew.cards.length >= 12 ? 'disabled' : ''}>${inCrew ? 'Remove from crew' : s.crew.cards.length >= 12 ? 'Crew is full (12)' : 'Add to crew'}</button>
      <h3>Quick sell</h3><button id="ca-sell" ${inCrew ? 'disabled' : ''}>Sell for 🪙 ${RARITY[card.rarity].sell}${inCrew ? ' (in crew)' : ''}</button><p id="ca-msg" class="pog"></p></div></div>`);
    this.fillPortraits(body);
    $('#ca-train').onclick = () => {
      if (s.coins < cost || !canUpgrade(card)) return;
      s.coins -= cost; const got = applyUpgrade(card, mulberry32(rnd())); this.persist(); this.sfx.play('big');
      this.portraits.cache.delete(card.uid); this.openCard(uid);
      $('#ca-msg').textContent = 'Trained: ' + Object.entries(got).filter(([, v]) => v).map(([k, v]) => `+${v} ${k}`).join(', ');
      this.refreshMeta();
    };
    $('#ca-crew').onclick = () => {
      const c = s.crew.cards; if (inCrew) c.splice(c.indexOf(uid), 1); else if (c.length < 12) c.push(uid);
      this.persist(); this.sfx.play('ui'); this.openCard(uid); this.refreshMeta();
    };
    $('#ca-sell').onclick = () => {
      if (inCrew || !confirm(`Sell ${p.name} for ${RARITY[card.rarity].sell} coins?`)) return;
      s.cards = s.cards.filter((c) => c.uid !== uid); this.earn(RARITY[card.rarity].sell); $('#card').hidden = true; this.refreshMeta();
    };
  },
  refreshMeta() { this.wallet(); if (this.mode === 'collection') this.renderCollection(); if (this.mode === 'crew') this.renderCrew(); },

  // ---------------------------------------------------------------- packs
  renderPacks() {
    const s = this.save;
    $('#pk-list').innerHTML = Object.entries(PACKS).filter(([k, P]) => !(P.once && s.opened[k])).map(([k, P]) => `<div class="pack pk-${k}"><div class="pk-art"><b>${esc(P.name)}</b><span>${P.cards ? P.cards + ' players' : ''}${P.cards && P.boosts ? ' + ' : ''}${P.boosts ? P.boosts + ' boost' + (P.boosts > 1 ? 's' : '') : ''}</span></div><p>${esc(P.desc)}</p>
      ${P.odds ? `<small class="dim">Odds: ${RARITY_KEYS.map((r) => `${RARITY[r].name} ${Math.round((P.odds[r] || 0) * 100)}%`).join(' · ')}</small>` : ''}
      <button class="accent" data-open="${k}" ${s.coins >= P.cost ? '' : 'disabled'}>${P.cost ? `Open · 🪙 ${P.cost}` : 'Open free'}</button></div>`).join('');
    for (const b of $$('#pk-list [data-open]')) b.onclick = () => this.openPackUI(b.dataset.open);
  },
  openPackUI(key) {
    const s = this.save, P = PACKS[key];
    if (s.coins < P.cost || (P.once && s.opened[key])) return;
    s.coins -= P.cost; if (P.once) s.opened[key] = true;
    const res = openPack(key, mulberry32(rnd()), this.pool(), s.cards, s.leagueSeed);
    s.cards.push(...res.cards); s.coins += res.coins;
    for (const b of res.boosts) s.boosts[b] = (s.boosts[b] || 0) + 1;
    // new players fill the crew; the first boosts fill the deck
    for (const c of res.cards) if (s.crew.cards.length < 12) s.crew.cards.push(c.uid);
    for (const b of res.boosts) if (s.deck.length < 3 && !s.deck.includes(b)) s.deck.push(b);
    this.persist(); this.sfx.play('big');
    this.reveal(P.name, res);
  },
  reveal(title, res) {
    this._revealCards = new Map(res.cards.map((c) => [c.uid, c]));
    $('#rv-title').textContent = title;
    const best = res.cards.reduce((m, c) => Math.max(m, RARITY_KEYS.indexOf(c.rarity)), 0);
    $('#rv-cards').innerHTML = res.cards.map((c, i) => this.cardEl(c, { cls: 'flip', tag: '' }).replace('class="pc', `style="animation-delay:${0.35 * i}s" class="pc`)).join('');
    $('#rv-extra').innerHTML = (res.boosts.length ? `<h3>Boost cards</h3><div class="boostlist">${res.boosts.map((b) => this.boostEl(b)).join('')}</div>` : '') + (res.dupes.length ? `<p class="dim">Duplicates converted: ${res.dupes.map((d) => `${esc(d.name)} (+${d.coins})`).join(', ')} = 🪙 ${res.coins}</p>` : '');
    $('#reveal').hidden = false; $('#reveal').classList.toggle('legend', best >= 3); $('#reveal').classList.toggle('epic', best === 2);
    this.fillPortraits($('#rv-cards'));
    $('#btn-rv-done').onclick = () => { $('#reveal').hidden = true; this._revealCards = null; this.refreshMeta(); if (this.mode === 'packs') this.renderPacks(); };
  },
  boostEl(id, { count = null, on = false, btn = false } = {}) {
    const B = BOOSTS[id];
    return `<${btn ? 'button' : 'div'} class="bc r-${B.rarity}${on ? ' sel' : ''}" data-boost="${id}"><span>${B.icon}</span><b>${esc(B.name)}</b><small>${esc(B.desc)}</small>${count != null ? `<em>×${count}</em>` : ''}</${btn ? 'button' : 'div'}>`;
  },

  // ---------------------------------------------------------------- crew & deck
  renderCrew() {
    const s = this.save, c = s.crew;
    $('#crew-name').value = c.name;
    $('#crew-name').onchange = (e) => { c.name = e.target.value.trim().slice(0, 22) || 'My Crew'; this.persist(); };
    $('#crew-colors').innerHTML = CREW_COLORS.map(([a, b], i) => `<button class="swatch${c.color === a && c.color2 === b ? ' sel' : ''}" data-i="${i}" style="--a:${a};--b:${b}"></button>`).join('');
    for (const b of $$('#crew-colors .swatch')) b.onclick = () => { [c.color, c.color2] = CREW_COLORS[+b.dataset.i]; this.persist(); this.renderCrew(); };
    const owned = BOOST_KEYS.filter((k) => s.boosts[k] > 0);
    $('#crew-deck').innerHTML = owned.length ? owned.map((k) => this.boostEl(k, { count: s.boosts[k], on: s.deck.includes(k), btn: true })).join('') : '<p class="dim">No boost cards yet: packs and cup prizes give them.</p>';
    for (const b of $$('#crew-deck [data-boost]')) b.onclick = () => {
      const id = b.dataset.boost, i = s.deck.indexOf(id);
      if (i >= 0) s.deck.splice(i, 1); else if (s.deck.length < 3) s.deck.push(id); else return this.pop('Deck is full (3)');
      this.persist(); this.renderCrew();
    };
    const byId = new Map(s.cards.map((x) => [x.uid, x]));
    const cards = c.cards.map((u) => byId.get(u)).filter(Boolean);
    $('#crew-count').textContent = `${cards.length}/12 · OVR ${cards.length ? Math.round(cards.map(cardPlayer).map((p) => p.ovr).sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0) / Math.min(5, cards.length)) : '—'}`;
    $('#crew-cards').innerHTML = cards.map((x) => this.cardEl(x)).join('') + `<button class="pc add" data-go2="collection">＋<small>Add players</small></button>`;
    for (const b of $$('#crew-cards .pc[data-uid]')) b.onclick = () => this.openCard(b.dataset.uid);
    for (const b of $$('#crew-cards [data-go2]')) b.onclick = () => this.show('collection');
    this.fillPortraits($('#crew-cards'));
  },

  // ---------------------------------------------------------------- streetball hub
  renderStreet() {
    const s = this.save, st = (this.st ||= { format: 3, court: 'half', n: 4, target: 11, ctrl: 'play', opp: 'random', venue: 'playground' });
    const t = repTier(s.rep);
    $('#st-rep').innerHTML = `<b>⭐ ${esc(t.name)}</b><i><em style="width:${Math.round(t.progress * 100)}%"></em></i><small>${s.rep} rep${t.next ? ` · ${t.need} to ${esc(t.next)}` : ''} · ${s.street.w}-${s.street.l}</small>`;
    const chips = (id, opts, cur, key) => { $(id).innerHTML = opts.map(([v, n]) => `<button class="chip${String(cur) === String(v) ? ' sel' : ''}" data-k="${key}" data-v="${v}">${n}</button>`).join(''); };
    chips('#st-format', [[1, '1v1'], [3, '3v3'], [5, '5v5'], [21, '21']], st.format, 'format');
    chips('#st-court', [['half', 'Half court'], ['full', 'Full court']], st.court, 'court');
    chips('#st-n', [[3, '3 players'], [4, '4'], [5, '5']], st.n, 'n');
    chips('#st-target', [[11, '11'], [15, '15'], [21, '21']], st.target, 'target');
    chips('#st-diff', DIFFICULTY_KEYS.map((k) => [k, DIFFICULTY[k].name]), s.settings.difficulty, 'difficulty');
    chips('#st-ctrl', [['play', 'Play'], ['manage', 'Manage (watch + boosts)']], st.ctrl, 'ctrl');
    const crews = this.crews();
    chips('#st-opp', [['random', '🎲 Random'], ...crews.map((c, i) => [i, `${esc(c.name)} <small>${Math.round(c.players.slice(0, 5).reduce((a, p) => a + p.ovr, 0) / 5)}</small>`])], st.opp, 'opp');
    $('#st-court-row').hidden = st.format !== 5; $('#st-n-row').hidden = st.format !== 21; $('#st-target-row').hidden = st.format === 21 || (st.format === 5 && st.court === 'full');
    $('#st-opp').parentElement.querySelector('h3:last-of-type').textContent = st.format === 21 ? 'Opponents come from' : 'Opponent crew';
    if (!this.venueOpen(st.venue)) st.venue = 'playground';
    $('#st-venues').innerHTML = VENUE_KEYS.map((k) => { const V = VENUES[k], open = this.venueOpen(k); return `<button class="venue v-${k}${st.venue === k ? ' sel' : ''}" data-venue="${k}" ${open ? '' : 'disabled'}><b>${esc(V.name)}</b><small>${open ? esc(V.desc) : `🔒 ${V.rep} rep`}</small></button>`; }).join('');
    for (const b of $$('#street .chip[data-k]')) b.onclick = () => {
      const k = b.dataset.k, v = b.dataset.v;
      if (k === 'difficulty') { s.settings.difficulty = v; this.persist(); } else st[k] = isNaN(+v) ? v : +v;
      this.sfx.play('ui'); this.renderStreet();
    };
    for (const b of $$('#st-venues .venue')) b.onclick = () => { st.venue = b.dataset.venue; this.sfx.play('ui'); this.renderStreet(); };
    $('#btn-st-play').onclick = () => this.startStreet({ ...st, difficulty: s.settings.difficulty });
    // cups
    const feat = featuredCup(), br = s.street.bracket;
    $('#st-cups').innerHTML = (br ? `<button class="cup live" id="btn-cup-cont"><b>▶ Continue: ${esc(CUPS.find((c) => c.id === br.cup).name)}</b><small>Round ${br.rounds.length}</small></button>` : '') + CUPS.map((c) => {
      const open = s.rep >= c.rep, P = cupPrize(c, c.id === feat), won = s.street.cupsWon[c.id] || 0;
      return `<button class="cup v-${c.venue}" data-cup="${c.id}" ${open && !br ? '' : 'disabled'}>${c.id === feat ? '<span class="feat">FEATURED ×1.5</span>' : ''}<b>${esc(c.name)}</b><small>${FORMAT_NAMES[c.format]} · ${c.teams} crews · ${esc(VENUES[c.venue].name)}${won ? ` · won ×${won}` : ''}</small><small>${open ? `Entry 🪙 ${c.entry} · Prize 🪙 ${P.coins} + ${P.rep} rep${P.pack ? ' + ' + PACKS[P.pack].name : ''}` : `🔒 needs ${c.rep} rep`}</small></button>`;
    }).join('');
    for (const b of $$('#st-cups [data-cup]')) b.onclick = () => this.enterCup(b.dataset.cup);
    if (br) $('#btn-cup-cont').onclick = () => this.renderBracket();
    this.wallet();
  },
  venueOpen(k) { return this.save.rep >= VENUES[k].rep; },

  // ---------------------------------------------------------------- street games
  streetRules(format, court, target) {
    if (format === 21) return makeRules('twentyOne');
    if (format === 5 && court === 'full') return makeRules('street', { teamSize: 5, court: 'full', checkBall: false, winScore: 21, scoring: [2, 3], shotClock: 24, offRebReset: 14 });
    return makeRules('street', { teamSize: format, winScore: target });
  },
  // opts: { format, court, n, target, ctrl, opp, venue, difficulty, oppTeam?, cup? }
  startStreet(opts) {
    this.endGame(true);
    const crews = this.crews(), mine = this.crew();
    const opp = opts.oppTeam || (opts.opp === 'random' || opts.opp == null ? crews[Math.floor(Math.random() * crews.length)] : crews[+opts.opp]);
    const R = mulberry32(rnd());
    let sides;
    if (opts.format === 21) {
      const me = mine.players[bestLineup(mine, 1)[0]];
      const others = []; const pool = opts.opp === 'random' ? crews : [opp, ...crews.filter((c) => c !== opp)];
      for (const c of pool) { if (others.length >= opts.n - 1) break; others.push({ c, p: c.players[Math.floor(R() * 5)] }); }
      sides = [{ name: me.name, abbr: 'YOU', color: mine.color, color2: mine.color2, players: [me] }, ...others.map(({ c, p }) => ({ name: p.name, abbr: (p.nick || p.name).replace(/"/g, '').slice(0, 3).toUpperCase(), color: c.color, color2: c.color2, players: [p] }))];
    } else {
      const size = opts.format;
      const side = (t) => ({ ...t, lineup: bestLineup(t, size) });
      sides = [side(mine), side(opp)];
    }
    const manage = opts.ctrl === 'manage';
    this.ctx = { mode: opts.cup ? 'cup' : 'street', opts, side: 0, manage, venue: opts.venue, difficulty: opts.difficulty };
    this.launch(sides, this.streetRules(opts.format, opts.court, opts.target), { humans: manage ? [] : [0], venue: opts.venue, kitStyle: OUTFITS[opts.venue] });
    if (opts.format === 21) this.tipOff(); else this.intro(sides[0], sides[1]);
  },
  // shared game start for every mode
  launch(sides, rules, { humans = [], controllers = {}, venue = 'arena', kitStyle = null, lock = {}, cards = true }) {
    const ctx = this.ctx, deck = this.deckIds();
    this.game = new this.GameClass({ sides, rules, seed: rnd(), difficulty: ctx.difficulty, humans, controllers, cards, decks: { [ctx.side]: deck }, manualCards: [ctx.side], lock });
    const kit = kitStyle ? (si) => { const sd = this.game.sides[si]; return { jersey: sd.color, trim: sd.color2, shorts: si % 2 ? sd.color : sd.color2, style: kitStyle, abbr: sd.abbr }; } : null;
    this.view = new this.ViewClass(this.renderer, this.game, { venue, pmrem: this.pmrem, kit, quality: this.quality.q, weather: this.save.settings.weather });
    this.resize();
    const [a, b] = this.game.sides;
    $('#hud-a').textContent = a.abbr; $('#hud-b').textContent = b.abbr;
    $('#hud-a').style.background = a.color; $('#hud-b').style.background = b.color;
    document.querySelector('.score').classList.toggle('is-ffa', this.game.ffa);
    this.camLabel(); this.renderTray();
    this.talkT = 0;
  },

  // ---------------------------------------------------------------- boost tray
  renderTray() {
    const g = this.game, s = g?.sides[this.ctx?.side ?? 0];
    const tray = $('#tray');
    if (!g || !s?.deck.length) { tray.hidden = true; return; }
    tray.hidden = false;
    tray.innerHTML = s.deck.map((c, i) => `<button class="tb r-${BOOSTS[c.id].rarity}" data-slot="${i}"><span>${BOOSTS[c.id].icon}</span><b>${esc(BOOSTS[c.id].name)}</b><i></i></button>`).join('');
    for (const b of $$('#tray .tb')) b.onpointerdown = (e) => { e.stopPropagation(); e.preventDefault(); if (this.game?.useBoost(this.ctx.side, +b.dataset.slot)) this.updateTray(); };
    this.updateTray();
  },
  updateTray() {
    const g = this.game; if (!g || $('#tray').hidden) return;
    const s = g.sides[this.ctx.side];
    $$('#tray .tb').forEach((b, i) => {
      const c = s.deck[i]; b.classList.toggle('used', c.used); b.disabled = !g.canBoost(this.ctx.side, i);
      const act = s.active.find((e) => e.id === c.id);
      b.classList.toggle('active', !!act);
      b.querySelector('i').style.width = act ? `${(act.t / BOOSTS[c.id].secs) * 100}%` : !c.used && s.boostCD > 0 ? `${(1 - s.boostCD / 12) * 100}%` : '0';
    });
  },
  trashTalk(side) {
    if (this.ctx?.mode === 'exhibition' || this.ctx?.mode === 'era' || Math.random() > 0.35 || this.game.time - (this.talkT || -9) < 6) return;
    this.talkT = this.game.time;
    const el = $('#talk'), s = this.game.sides[side];
    el.innerHTML = `<b style="--c:${s.color}">${esc(s.abbr)}</b> ${TRASH[Math.floor(Math.random() * TRASH.length)]}`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  },

  // ---------------------------------------------------------------- results & rewards
  applyRewards() {
    const g = this.game, ctx = this.ctx, s = this.save; if (!g || !ctx || ctx.paid) return '';
    ctx.paid = true;
    const me = g.sides[ctx.side], won = g.winner === ctx.side;
    const best = Math.max(...g.sides.filter((o) => o !== me).map((o) => o.score));
    const rw = gameReward({ won, margin: me.score - best, difficulty: ctx.difficulty, mode: ctx.mode === 'exhibition' ? 'exhibition' : 'street' });
    if (ctx.manage) { rw.coins = Math.round(rw.coins * 0.6 / 5) * 5; rw.rep = Math.round(rw.rep * 0.6); }
    const used = me.deck.filter((c) => c.used).map((c) => c.id);
    for (const id of used) { s.boosts[id] = Math.max(0, (s.boosts[id] || 0) - 1); if (!s.boosts[id]) s.deck = s.deck.filter((d) => d !== id); }
    if (ctx.mode !== 'exhibition') { if (won) s.street.w++; else s.street.l++; } else if (won) s.record.w++; else s.record.l++;
    const before = repTier(s.rep).i;
    this.earn(rw.coins, rw.rep);
    const up = repTier(s.rep).i > before ? `<b class="up">NEW REPUTATION: ${esc(repTier(s.rep).name)}!</b>` : '';
    return `<span class="${won ? 'win' : 'loss'}">${won ? 'WIN' : 'LOSS'}</span><span>+🪙 ${rw.coins}</span>${rw.rep ? `<span>+⭐ ${rw.rep} rep</span>` : ''}${used.length ? `<span class="dim">Boosts spent: ${used.map((id) => BOOSTS[id].icon + ' ' + esc(BOOSTS[id].name)).join(', ')}</span>` : ''}${ctx.manage ? '<span class="dim">Manage mode pays 60%</span>' : ''}${up}`;
  },
  ffaTable() {
    const g = this.game;
    const rows = g.sides.map((s) => ({ s, pl: g.ps[s.onCourt[0] ?? s.roster[0]] })).sort((a, b) => b.s.score - a.s.score);
    return `<table class="box"><tr><th>#</th><th>Player</th><th>PTS</th><th>FG</th><th>3P</th><th>FT</th><th>REB</th><th>STL</th><th>BLK</th></tr>${rows.map(({ s, pl }, i) => `<tr${s.i === this.ctx.side ? ' class="me"' : ''}><td>${i + 1}</td><td><i class="dot" style="--c:${s.color}"></i>${esc(pl.p.name)}</td><td><b>${s.score}</b></td><td>${pl.stats.fgm}-${pl.stats.fga}</td><td>${pl.stats.tpm}-${pl.stats.tpa}</td><td>${pl.stats.ftm}-${pl.stats.fta}</td><td>${pl.stats.oreb + pl.stats.dreb}</td><td>${pl.stats.stl}</td><td>${pl.stats.blk}</td></tr>`).join('')}</table>`;
  },

  // ---------------------------------------------------------------- cups
  enterCup(id) {
    const s = this.save, cup = CUPS.find((c) => c.id === id);
    if (s.street.bracket || s.rep < cup.rep || s.coins < cup.entry) { if (s.coins < cup.entry) this.pop('Not enough coins for the entry fee'); return; }
    s.coins -= cup.entry;
    const br = makeBracket(mulberry32(rnd()), cup, { ...this.crew(), id: 'crew' }, this.crews());
    br.featured = featuredCup() === id;
    s.street.bracket = br; this.persist(); this.sfx.play('cheer');
    this.renderBracket();
  },
  teamOf(id) { return id === 'crew' ? { ...this.crew(), id: 'crew' } : this.crews().find((c) => c.id === id); },
  renderBracket() {
    const s = this.save, br = s.street.bracket; if (!br) return this.show('street');
    const cup = CUPS.find((c) => c.id === br.cup), P = cupPrize(cup, br.featured);
    $('#br-title').textContent = cup.name + (br.featured ? ' · Featured' : '');
    const names = ['Quarterfinal', 'Semifinal', 'Final'], rounds = Math.log2(cup.teams);
    const label = (r) => names[names.length - (rounds - r)] || `Round ${r + 1}`;
    const tm = (i, score, win) => { const t = this.teamOf(br.teams[i]); return `<div class="bt${win ? ' w' : ''}${i === 0 ? ' me' : ''}" style="--c:${t.color}"><b>${esc(i === 0 ? s.crew.name : t.name)}</b><em>${score ?? ''}</em></div>`; };
    $('#br-body').innerHTML = Array.from({ length: rounds }, (_, r) => `<div class="bround"><h3>${label(r)}</h3>${(br.rounds[r] || Array.from({ length: cup.teams / 2 ** (r + 1) }, () => null)).map((m) => m ? `<div class="bm">${tm(m.a, m.sa, m.w === 0)}${tm(m.b, m.sb, m.w === 1)}</div>` : '<div class="bm tbd"><div class="bt">TBD</div><div class="bt">TBD</div></div>').join('')}</div>`).join('') + `<div class="bround champ"><h3>Champion</h3><div class="bm">${br.done ? tm(br.champion, '🏆', true) : '<div class="bt">?</div>'}</div></div>`;
    const m = userMatch(br);
    $('#br-info').textContent = `${FORMAT_NAMES[cup.format]} at ${VENUES[cup.venue].name}, first to ${cup.format === 21 ? 21 : 11}. Prize: 🪙 ${P.coins} + ${P.rep} rep${P.pack ? ' + ' + PACKS[P.pack].name : ''}.`;
    const play = $('#btn-br-play'), quit = $('#btn-br-quit');
    if (br.done) {
      const champ = br.champion === 0;
      play.textContent = champ ? `Collect prize 🏆` : 'Done'; quit.hidden = true;
      play.onclick = () => {
        if (champ) {
          this.earn(P.coins, P.rep); s.street.cupsWon[cup.id] = (s.street.cupsWon[cup.id] || 0) + 1;
          if (P.pack) { s.street.bracket = null; this.persist(); const pk = P.pack; this.show('street'); this.openFreePack(pk, `${cup.name} prize: ${PACKS[pk].name}`); return; }
        }
        s.street.bracket = null; this.persist(); this.show('street');
      };
    } else {
      play.textContent = m ? `Play the ${label(br.rounds.length - 1).toLowerCase()} ▶` : 'Continue'; quit.hidden = false;
      play.onclick = () => {
        const opp = this.teamOf(br.teams[m.a === 0 ? m.b : m.a]);
        this.startStreet({ format: cup.format, court: 'half', n: 4, target: 11, ctrl: 'play', venue: cup.venue, difficulty: s.settings.difficulty, oppTeam: opp, cup: cup.id });
      };
      quit.onclick = () => { if (!confirm('Forfeit this cup? The entry fee is not refunded.')) return; s.street.bracket = null; this.persist(); this.show('street'); };
    }
    this.show('bracket');
  },
  cupResult() { // after a cup game
    const g = this.game, br = this.save.street.bracket; if (!br) return;
    const cup = CUPS.find((c) => c.id === br.cup);
    advanceBracket(br, mulberry32(rnd()), (id) => this.teamOf(id), cup.format, 11, [g.sides[0].score, g.sides[1].score]);
    this.persist();
  },
  openFreePack(key, title) {
    const s = this.save, res = openPack(key, mulberry32(rnd()), this.pool(), s.cards, s.leagueSeed);
    s.cards.push(...res.cards); s.coins += res.coins;
    for (const b of res.boosts) s.boosts[b] = (s.boosts[b] || 0) + 1;
    this.persist(); this.reveal(title, res);
  },
};

export function installMeta(App) { Object.assign(App.prototype, methods); }
