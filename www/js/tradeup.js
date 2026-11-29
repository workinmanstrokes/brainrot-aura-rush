// Trade-Up: after a run, Rigirino Affaroni offers to swap one owned aura for another.
// Sometimes the swap is worth more, sometimes it is an even trade, sometimes it is a trap.
// The stamp and the percents always match aura worth (rarity value × mutation). No cash, no payout.
// Optional rewarded ad (existing AdMob / portal / ?adsim=1 path) rerolls a lucky offer. Counter once.
// Events go out through window.TM (the game's existing analytics). Firebase is used only if a host
// already exposed firebase.analytics(); this file does not load any SDK.
(function (root) {
  'use strict';
  const AB = root.AuraBox || (typeof require === 'function' ? require('./aurabox.js') : null);
  const TRADER = { id: 'rigirino', name: 'Rigirino Affaroni', title: 'TRADE-UP' };
  const NORMAL = [['better', 42], ['even', 23], ['trap', 35]];
  const LUCKY = [['better', 72], ['even', 20], ['trap', 8]];
  const COUNTER = [['sweeten', 50], ['hold', 30], ['sour', 20]];
  const EVENTS = ['offered', 'accepted', 'declined', 'countered', 'lucky'];
  const KIND_LABEL = { better: 'BETTER', even: 'EVEN', trap: 'TRAP' };
  const FALLBACK = {
    better: ['better', 'even', 'trap'],
    even: ['even', 'better', 'trap'],
    trap: ['trap', 'even', 'better'],
  };

  function describe(key) {
    if (typeof key !== 'string') return null;
    const parts = key.split('|');
    if (parts.length !== 2) return null;
    const it = AB.ITEMS.find(i => i.id === parts[0]);
    const mut = AB.MUTS.find(m => m.id === parts[1]);
    if (!it || !mut) return null;
    const tier = AB.TIERS[it.t];
    return { key, it, mut, tier, worth: tier.dupe * mut.mul };
  }
  const worth = key => { const d = describe(key); return d ? d.worth : 0; };
  function allKeys() {
    if (allKeys.cache) return allKeys.cache;
    const out = [];
    for (const it of AB.ITEMS) for (const m of AB.MUTS) out.push(it.id + '|' + m.id);
    allKeys.cache = out;
    return out;
  }
  function ownedList(owned) {
    if (!owned || typeof owned !== 'object') return [];
    return Object.keys(owned).filter(k => owned[k] > 0 && worth(k) > 0);
  }
  function pickGive(owned, rng) {
    const list = ownedList(owned);
    if (!list.length) return null;
    let total = 0;
    for (const k of list) total += owned[k];
    let r = (rng || Math.random)() * total;
    for (const k of list) { r -= owned[k]; if (r < 0) return k; }
    return list[list.length - 1];
  }
  function poolsFor(give) {
    const w = worth(give), better = [], even = [], trap = [];
    for (const k of allKeys()) {
      if (k === give) continue;
      const v = worth(k);
      if (v > w) better.push(k); else if (v < w) trap.push(k); else even.push(k);
    }
    return { better, even, trap };
  }
  function rollTable(table, rng) {
    const total = table.reduce((s, row) => s + row[1], 0);
    let r = rng() * total;
    for (const [k, w] of table) { r -= w; if (r < 0) return k; }
    return table[table.length - 1][0];
  }
  function resolveKind(want, pools) {
    for (const k of FALLBACK[want] || FALLBACK.even) if (pools[k] && pools[k].length) return k;
    return null;
  }
  function effectiveOdds(give, table) {
    table = table || NORMAL;
    const pools = poolsFor(give);
    const total = table.reduce((s, row) => s + row[1], 0);
    const w = { better: 0, even: 0, trap: 0 };
    for (const [want, weight] of table) {
      const landed = resolveKind(want, pools);
      if (landed) w[landed] += weight;
    }
    return {
      w, total,
      empty: { better: !pools.better.length, even: !pools.even.length, trap: !pools.trap.length },
    };
  }
  function compare(give, get) {
    const giveWorth = worth(give), getWorth = worth(get);
    const kind = getWorth > giveWorth ? 'better' : getWorth < giveWorth ? 'trap' : 'even';
    return { giveWorth, getWorth, kind };
  }
  function makeOffer(owned, rng, opt) {
    rng = rng || Math.random; opt = opt || {};
    const list = ownedList(owned);
    if (!list.length) return null;
    const give = opt.give && list.indexOf(opt.give) >= 0 ? opt.give : pickGive(owned, rng);
    if (!give) return null;
    const table = opt.lucky ? LUCKY : NORMAL;
    const want = rollTable(table, rng);
    const pools = poolsFor(give);
    const landed = resolveKind(want, pools);
    if (!landed) return null;
    const bucket = pools[landed];
    const get = bucket[Math.min(bucket.length - 1, Math.floor(rng() * bucket.length))];
    const cmp = compare(give, get);
    return {
      give, get, want, lucky: !!opt.lucky, countered: false, counter: null,
      fallback: cmp.kind !== want,
      giveWorth: cmp.giveWorth, getWorth: cmp.getWorth, kind: cmp.kind,
    };
  }
  function counterOdds(offer) {
    const gw = offer && (offer.getWorth || worth(offer.get));
    const give = offer && offer.give;
    const canS = allKeys().some(k => k !== give && worth(k) > gw);
    const canR = allKeys().some(k => k !== give && worth(k) < gw);
    return {
      w: { sweeten: canS ? 50 : 0, sour: canR ? 20 : 0, hold: 30 + (canS ? 0 : 50) + (canR ? 0 : 20) },
      total: 100,
    };
  }
  function counter(offer, rng) {
    rng = rng || Math.random;
    if (!offer || offer.countered) return { ok: false, offer, why: 'used' };
    const want = rollTable(COUNTER, rng);
    let get = offer.get, result = want;
    if (want === 'sweeten' || want === 'sour') {
      const cands = allKeys().filter(k => k !== offer.give && (want === 'sweeten' ? worth(k) > worth(offer.get) : worth(k) < worth(offer.get)));
      if (!cands.length) result = 'hold';
      else get = cands[Math.min(cands.length - 1, Math.floor(rng() * cands.length))];
    }
    const cmp = compare(offer.give, get);
    return {
      ok: true,
      offer: {
        give: offer.give, get, want: offer.want, lucky: !!offer.lucky,
        countered: true, counter: result, counterWant: want,
        fallback: result === 'hold' ? !!offer.fallback : false,
        giveWorth: cmp.giveWorth, getWorth: cmp.getWorth, kind: cmp.kind,
      },
    };
  }
  function luckyOffer(owned, rng, prev) {
    const next = makeOffer(owned, rng, { lucky: true, give: prev && prev.give });
    if (!next || !prev) return next;
    next.countered = !!prev.countered; // the one counter is spent; the new roll replaces that deal
    next.counter = null;
    return next;
  }
  function apply(state, offer) {
    if (!offer || !AB.swap) return { ok: false };
    return { ok: !!AB.swap(state, offer.give, offer.get) };
  }
  function say(offer) {
    if (!offer) return '';
    let line;
    if (offer.counter === 'sweeten') line = 'Fine. I sweetened it. Read the stamp.';
    else if (offer.counter === 'hold') line = 'I held. Same deal as before.';
    else if (offer.counter === 'sour') line = 'You pushed, so I soured it. The stamp is honest.';
    else if (offer.kind === 'better') line = 'This one is worth more. The stamp agrees.';
    else if (offer.kind === 'even') line = 'Same worth, different aura. Even trade.';
    else line = 'Looks loud. Worth less. This one is a trap.';
    if (offer.lucky && !offer.counter) line = 'Lucky roll. ' + line;
    return line;
  }
  function poolNote(empty) {
    if (!empty) return '';
    if (empty.trap) return 'Nothing cheaper exists, so a trap roll becomes an even trade.';
    if (empty.better) return 'Nothing richer exists, so a better roll becomes an even trade.';
    if (empty.even) return 'No equal aura exists, so an even roll moves to the nearest real pool.';
    return '';
  }
  const eventName = type => 'trade_' + type;
  function eventProps(offer, extra) {
    const o = offer || {};
    const props = {
      kind: o.kind || '',
      give: o.give || '',
      get: o.get || '',
      give_worth: o.giveWorth || 0,
      get_worth: o.getWorth || 0,
      lucky: o.lucky ? 1 : 0,
      countered: o.countered ? 1 : 0,
      counter: o.counter || '',
    };
    if (extra) for (const k of Object.keys(extra)) {
      const v = extra[k];
      if (typeof v === 'string' || typeof v === 'number') props[k] = v;
    }
    return props;
  }
  function emit(type, offer, extra, sink) {
    const ev = { name: eventName(type), props: eventProps(offer, extra) };
    if (typeof sink === 'function') sink(ev.name, ev.props);
    return ev;
  }

  const api = {
    TRADER, NORMAL, LUCKY, COUNTER, EVENTS, KIND_LABEL,
    describe, worth, ownedList, pickGive, poolsFor, effectiveOdds, counterOdds,
    makeOffer, counter, luckyOffer, apply, say, poolNote, eventName, eventProps, emit,
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // ----- Runtime (browser) -----
  const doc = root.document;
  const FONT = 'GameFont, "Arial Black", Impact, Roboto, Arial, sans-serif';
  let hooks = {}, screen = null, hero = null, oddsEl = null, session = null, lastRun = 0;
  let raf = 0, lastT = 0, T = 0, mood = 'idle', busy = false, resolved = false, reduced = false;
  try { reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { /* no matchMedia */ }

  function log(type, offer, extra) {
    emit(type, offer, extra, (name, props) => {
      try { if (root.TM && root.TM.event) root.TM.event(name, props); } catch (e) { /* analytics unavailable */ }
      try {
        const analytics = root.firebase && typeof root.firebase.analytics === 'function' && root.firebase.analytics();
        if (analytics && analytics.logEvent) analytics.logEvent(name, props);
      } catch (e) { /* firebase not wired */ }
    });
  }
  function stinger(kind) {
    const a = hooks.audio && hooks.audio();
    if (!a || !a.actx || !a.master || a.muted || a.actx.state === 'closed') return;
    const c = a.actx, t0 = c.currentTime;
    const notes = kind === 'trap' ? [392, 311] : kind === 'better' || kind === 'accept' ? [523, 659, 784] : kind === 'decline' ? [349, 294] : [494, 587];
    notes.forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain(), t = t0 + i * 0.07;
      o.type = kind === 'trap' ? 'triangle' : 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.07, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g).connect(a.master); o.start(t); o.stop(t + 0.26);
    });
  }
  const buzz = k => { try { hooks.buzz && hooks.buzz(k); } catch (e) { /* haptics unavailable */ } };

  function css() {
    if (doc.getElementById('tuCss')) return;
    const st = doc.createElement('style'); st.id = 'tuCss';
    st.textContent = `
.tu{position:fixed;inset:0;z-index:250;display:none;flex-direction:column;color:#fff;overflow:hidden;
  background:radial-gradient(90% 42% at 50% 16%,rgba(244,114,182,.32),transparent 62%),radial-gradient(80% 36% at 50% 100%,rgba(250,204,21,.14),transparent 60%),linear-gradient(180deg,#3a1860 0%,#1a0d36 46%,#070512 100%);
  font-family:${FONT};touch-action:pan-y}
.tu *{touch-action:manipulation}
.tu-in{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;width:100%;max-width:480px;margin:0 auto;
  padding:calc(max(env(safe-area-inset-top,0px),12px)) 16px 0;-webkit-overflow-scrolling:touch}
.tu-kicker{font-family:Roboto,Arial,sans-serif;font-weight:bold;font-size:11px;letter-spacing:2px;color:#f9a8d4}
.tu-in h2{font-size:clamp(20px,5.4vw,28px);font-weight:normal;letter-spacing:.4px;line-height:1.05;color:#fff;text-shadow:0 3px 0 #6b2150}
.tu-role{display:inline-block;margin-top:4px;font-size:12px;letter-spacing:2px;color:#1e1033;background:#facc15;border-radius:999px;padding:3px 8px}
.tu-hero{width:100%;height:clamp(168px,28vh,250px);display:block;margin-top:2px}
.tu-say{font-family:Roboto,Arial,sans-serif;font-weight:bold;font-size:14px;line-height:1.35;color:#fae8ff;background:rgba(15,8,32,.72);border:2px solid #f0abfc;border-radius:16px;padding:10px 12px;margin:0 0 10px}
.tu-deal{display:flex;align-items:stretch;gap:8px}
.tu-card{flex:1;min-width:0;border-radius:16px;border:2px solid var(--tc,#a855f7);background:radial-gradient(circle at 50% 30%,var(--tg,rgba(168,85,247,.35)),rgba(10,6,24,.92) 72%);padding:6px 6px 8px;text-align:center;display:flex;flex-direction:column;align-items:center}
.tu-card canvas{width:min(28vw,104px);height:min(28vw,104px);display:block}
.tu-card b{font-size:12px;font-weight:normal;line-height:1.15;min-height:2.4em;display:flex;align-items:center}
.tu-card i{font-style:normal;font-family:Roboto,Arial,sans-serif;font-weight:bold;font-size:10px;letter-spacing:.6px;color:var(--tc,#e9d5ff)}
.tu-card em{font-style:normal;font-size:13px;margin-top:2px}
.tu-card small{font-family:Roboto,Arial,sans-serif;font-weight:bold;font-size:10px;color:#fde68a;min-height:1.2em}
.tu-mid{width:64px;flex:0 0 64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}
.tu-arrow{font-size:22px;color:#fde68a}
.tu-stamp{font-size:11px;letter-spacing:.6px;padding:4px 6px;border-radius:999px;border:2px solid;text-align:center;line-height:1.1}
.tu-stamp.better{color:#052e16;background:#4ade80;border-color:#bbf7d0}
.tu-stamp.even{color:#1e1033;background:#facc15;border-color:#fef08a}
.tu-stamp.trap{color:#fff;background:#e11d48;border-color:#fecdd3}
.tu-tag{font-size:9px;letter-spacing:1px;color:#fef9c3;min-height:1em}
.tu-odds,.tu-counterline{font-family:Roboto,Arial,sans-serif;font-weight:bold;font-size:11px;line-height:1.35;color:#e9d5ff;margin:8px 0 0;text-align:center}
.tu-odds{background:none;border:none;color:#fde68a;text-decoration:underline;cursor:pointer;padding:6px;width:100%}
.tu-note{font-family:Roboto,Arial,sans-serif;font-weight:bold;font-size:11px;color:#fda4af;text-align:center;margin:4px 0 0;min-height:1em}
.tu-actions{position:sticky;bottom:0;margin-top:auto;display:flex;flex-direction:column;gap:8px;padding:12px 0 calc(max(env(safe-area-inset-bottom,0px),12px));background:linear-gradient(180deg,rgba(7,5,18,0),#070512 26%)}
.tu .btn{margin:0;font-size:16px;padding:12px 14px;min-height:48px}
.tu .btn.ghost{font-size:15px;padding:12px;min-height:48px;margin-top:0}
.tu .btn:disabled{opacity:.45}
.tu-fine{font-family:Roboto,Arial,sans-serif;font-weight:bold;font-size:11px;color:#c4b5fd;text-align:center;margin:0}
.tu-pop{animation:tuPop .35s ease}
@keyframes tuPop{from{transform:scale(.92)}to{transform:scale(1)}}
.tu-m{position:fixed;inset:0;z-index:280;display:none;align-items:center;justify-content:center;background:rgba(2,0,12,.82);padding:16px}
.tu-cardm{width:100%;max-width:420px;max-height:88vh;overflow-y:auto;background:linear-gradient(180deg,#24124f,#0d0a26);border:3px solid #facc15;border-radius:22px;padding:18px 16px;color:#fff;font-family:${FONT};text-align:center}
.tu-cardm h3{font-size:22px;font-weight:normal;color:#fde047;letter-spacing:1px}
.tu-cardm p,.tu-cardm li{font-family:Roboto,Arial,sans-serif;font-weight:bold;font-size:13px;color:#e9d5ff;line-height:1.45;text-align:left}
.tu-cardm ul{margin:8px 0 8px 18px}
.tu-cardm .btn{margin-top:10px}
@media (prefers-reduced-motion: reduce){.tu-pop{animation:none}}
`;
    doc.head.appendChild(st);
  }
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function build() {
    if (screen) return; css();
    screen = el('div', 'tu'); screen.id = 'tuScreen'; screen.setAttribute('role', 'dialog'); screen.setAttribute('aria-modal', 'true'); screen.setAttribute('aria-labelledby', 'tuTitle');
    const inn = el('div', 'tu-in');
    const head = el('div', 'tu-head');
    head.appendChild(el('div', 'tu-kicker', 'AFTER THIS RUN'));
    const h2 = el('h2', null, TRADER.name.toUpperCase()); h2.id = 'tuTitle'; head.appendChild(h2);
    head.appendChild(el('div', 'tu-role', TRADER.title));
    inn.appendChild(head);
    hero = el('canvas', 'tu-hero'); hero.id = 'tuHero'; hero.setAttribute('aria-hidden', 'true'); inn.appendChild(hero);
    const sayEl = el('p', 'tu-say'); sayEl.id = 'tuSay'; inn.appendChild(sayEl);
    const deal = el('div', 'tu-deal');
    deal.appendChild(cardEl('give'));
    const mid = el('div', 'tu-mid');
    mid.appendChild(el('span', 'tu-tag', '')); mid.lastChild.id = 'tuTag';
    mid.appendChild(el('span', 'tu-stamp', '')); mid.lastChild.id = 'tuStamp';
    mid.appendChild(el('span', 'tu-arrow', '→'));
    deal.appendChild(mid);
    deal.appendChild(cardEl('get'));
    inn.appendChild(deal);
    const note = el('p', 'tu-note'); note.id = 'tuNote'; inn.appendChild(note);
    const oddsBtn = el('button', 'tu-odds'); oddsBtn.id = 'tuOdds'; oddsBtn.type = 'button'; oddsBtn.onclick = openOdds; inn.appendChild(oddsBtn);
    const cLine = el('p', 'tu-counterline'); cLine.id = 'tuCounterLine'; inn.appendChild(cLine);
    const actions = el('div', 'tu-actions');
    actions.appendChild(el('p', 'tu-fine', 'In-game auras only. No money, no cash-out. Walk away anytime.'));
    const lucky = el('button', 'btn ad', '▶ LUCKY OFFER (WATCH AD)'); lucky.id = 'tuLucky'; lucky.type = 'button'; lucky.onclick = onLucky;
    const accept = el('button', 'btn gold', 'ACCEPT TRADE'); accept.id = 'tuAccept'; accept.type = 'button'; accept.onclick = onAccept;
    const counterBtn = el('button', 'btn', 'COUNTER ONCE'); counterBtn.id = 'tuCounter'; counterBtn.type = 'button'; counterBtn.onclick = onCounter;
    const decline = el('button', 'btn ghost', 'NO THANKS'); decline.id = 'tuDecline'; decline.type = 'button'; decline.onclick = onDecline;
    actions.append(lucky, accept, counterBtn, decline);
    inn.appendChild(actions);
    screen.appendChild(inn);
    const stop = e => e.stopPropagation();
    screen.addEventListener('pointerdown', stop); screen.addEventListener('touchstart', stop, { passive: true });
    doc.body.appendChild(screen);
    root.addEventListener('resize', () => { if (isOpen()) paint(T); });
    root.addEventListener('keydown', e => {
      if (!isOpen()) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); back(); }
    });
  }
  function cardEl(side) {
    const b = el('div', 'tu-card'); b.id = 'tuCard' + side;
    const cv = el('canvas'); cv.id = 'tuCv' + side; b.appendChild(cv);
    const name = el('b'); name.id = 'tuName' + side; b.appendChild(name);
    const meta = el('i'); meta.id = 'tuMeta' + side; b.appendChild(meta);
    const w = el('em'); w.id = 'tuWorth' + side; b.appendChild(w);
    const own = el('small'); own.id = 'tuOwn' + side; b.appendChild(own);
    return b;
  }
  const $ = id => doc.getElementById(id);
  function pct(part, total) { return Math.round(part / total * 100) + '%'; }
  function fillCard(side, key) {
    const d = describe(key); if (!d) return;
    const card = $('tuCard' + side);
    card.style.setProperty('--tc', d.tier.col);
    card.style.setProperty('--tg', d.tier.col + '66');
    $('tuName' + side).textContent = d.it.n;
    $('tuMeta' + side).textContent = d.tier.n + (d.mut.id === 'n' ? '' : ' · ' + d.mut.n);
    $('tuWorth' + side).textContent = 'WORTH ' + d.worth;
    const n = (root.AuraBox.state().owned[key] || 0);
    $('tuOwn' + side).textContent = side === 'give' ? (n <= 1 ? 'YOUR ONLY COPY' : 'ONE OF ×' + n) : (n <= 0 ? 'NEW TO YOU' : 'YOU OWN ×' + n);
  }
  function render() {
    if (!session) return;
    const o = session.offer;
    fillCard('give', o.give); fillCard('get', o.get);
    const stamp = $('tuStamp');
    stamp.textContent = KIND_LABEL[o.kind] || '';
    stamp.className = 'tu-stamp ' + (o.kind || '');
    const tags = [];
    if (o.lucky) tags.push('LUCKY');
    if (o.counter === 'sweeten') tags.push('SWEETENED');
    else if (o.counter === 'hold') tags.push('HELD');
    else if (o.counter === 'sour') tags.push('SOURED');
    $('tuTag').textContent = tags.join(' · ');
    $('tuSay').textContent = mood === 'accept' ? 'Done. It is in your index.' : mood === 'decline' ? 'Walk away. Your aura stays.' : say(o);
    const table = o.lucky ? LUCKY : NORMAL;
    const eff = effectiveOdds(o.give, table);
    const visit = o.lucky ? 'LUCKY VISIT' : 'THIS VISIT';
    $('tuOdds').textContent = `${visit}: BETTER ${pct(eff.w.better, eff.total)} · EVEN ${pct(eff.w.even, eff.total)} · TRAP ${pct(eff.w.trap, eff.total)} · FULL ODDS`;
    const note = (o.fallback ? `Rolled ${KIND_LABEL[o.want] || o.want}, landed ${KIND_LABEL[o.kind]}. ` : '') + poolNote(eff.empty);
    $('tuNote').textContent = note;
    $('tuCounterLine').textContent = counterLine(o);
    const luckyBtn = $('tuLucky');
    const adsOn = !!(hooks.ads && hooks.ads.can && hooks.ads.can());
    luckyBtn.style.display = !session.luckyUsed && adsOn ? '' : 'none';
    luckyBtn.disabled = busy;
    const cb = $('tuCounter');
    cb.disabled = busy || o.countered;
    cb.textContent = o.countered ? 'COUNTER USED' : 'COUNTER ONCE';
    $('tuAccept').disabled = busy || resolved;
    $('tuDecline').disabled = busy || resolved;
    const getCard = $('tuCardget');
    getCard.classList.remove('tu-pop'); void getCard.offsetWidth; getCard.classList.add('tu-pop');
  }
  function counterLine(o) {
    if (o.countered) {
      const word = { sweeten: 'SWEETENED', hold: 'HELD', sour: 'SOURED' }[o.counter];
      return word ? 'COUNTER USED · ' + word : 'COUNTER USED';
    }
    const odds = counterOdds(o);
    return `COUNTER ONCE: SWEETEN ${pct(odds.w.sweeten, odds.total)} · HOLD ${pct(odds.w.hold, odds.total)} · SOUR ${pct(odds.w.sour, odds.total)}`;
  }
  function ownedNow() { return root.AuraBox.state().owned; }
  async function onLucky() {
    if (busy || !session || session.luckyUsed || resolved) return;
    if (!hooks.ads || !hooks.ads.can()) return;
    busy = true; render();
    let ok = false;
    try { ok = await hooks.ads.show(); } catch (e) { ok = false; }
    if (!session) return;
    if (ok) {
      session.luckyUsed = true;
      session.offer = luckyOffer(ownedNow(), Math.random, session.offer) || session.offer;
      log('lucky', session.offer);
      mood = 'lucky'; stinger('better'); buzz('success');
    }
    busy = false; render();
  }
  function onCounter() {
    if (busy || !session || session.offer.countered || resolved) return;
    const res = counter(session.offer, Math.random);
    if (!res.ok) return;
    session.offer = res.offer;
    log('countered', session.offer);
    mood = 'counter'; stinger(session.offer.kind); buzz(session.offer.kind === 'trap' ? 'heavy' : 'light');
    render();
  }
  function onAccept() {
    if (busy || !session || resolved) return;
    const offer = session.offer;
    const ok = root.AuraBox.swapOwned(offer.give, offer.get);
    if (!ok) { $('tuSay').textContent = 'That aura is not in your index anymore.'; return; }
    busy = true; resolved = true;
    log('accepted', offer);
    mood = 'accept'; stinger('accept'); buzz('success');
    try { hooks.onChange && hooks.onChange(); } catch (e) { /* ui refresh */ }
    render();
    setTimeout(hide, reduced ? 200 : 900);
  }
  function onDecline() {
    if (busy || !session || resolved) return;
    busy = true; resolved = true;
    log('declined', session.offer);
    mood = 'decline'; stinger('decline'); buzz('light');
    render();
    setTimeout(hide, reduced ? 120 : 420);
  }
  function show(offer, run) {
    build();
    if (hooks.initAudio) try { hooks.initAudio(); } catch (e) { /* audio optional */ }
    session = { offer, run, luckyUsed: !!offer.lucky };
    resolved = false; busy = false; mood = offer.kind || 'idle'; T = reduced ? 0.8 : 0;
    screen.style.display = 'flex';
    render();
    if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(frame); }
  }
  function hide() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (screen) screen.style.display = 'none';
    if (oddsEl) oddsEl.style.display = 'none';
    session = null; busy = false; resolved = false;
  }
  const isOpen = () => !!(screen && screen.style.display === 'flex' && session);
  function back() {
    if (!isOpen()) return false;
    if (oddsEl && oddsEl.style.display === 'flex') { oddsEl.style.display = 'none'; return true; }
    onDecline();
    return true;
  }
  function dismiss() {
    if (!isOpen()) return;
    if (!resolved && session) log('declined', session.offer);
    resolved = true; hide();
  }
  function onRunEnd() {
    const s = root.AuraBox && root.AuraBox.state && root.AuraBox.state();
    if (!s || lastRun === s.run) return false;
    const offer = makeOffer(s.owned, Math.random, {});
    if (!offer) return false;
    lastRun = s.run;
    show(offer, s.run);
    log('offered', offer);
    stinger(offer.kind);
    return true;
  }
  function debugOpen(opts) {
    opts = opts || {};
    const cmp = compare(opts.give, opts.get);
    const offer = {
      give: opts.give, get: opts.get, want: cmp.kind, lucky: !!opts.lucky,
      countered: !!opts.counter, counter: opts.counter || null, fallback: false,
      giveWorth: cmp.giveWorth, getWorth: cmp.getWorth, kind: cmp.kind,
    };
    show(offer, -1);
    return offer;
  }
  function openOdds() {
    if (!session) return;
    css();
    if (!oddsEl) {
      oddsEl = el('div', 'tu-m'); oddsEl.id = 'tuOddsPanel';
      oddsEl.onclick = e => { if (e.target === oddsEl) oddsEl.style.display = 'none'; };
      doc.body.appendChild(oddsEl);
    }
    const o = session.offer, d = describe(o.give);
    const eff = effectiveOdds(o.give, NORMAL), luck = effectiveOdds(o.give, LUCKY), co = counterOdds(o);
    const row = (label, table, weights) => `${label}: better ${pct(weights.better, 100)}, even ${pct(weights.even, 100)}, trap ${pct(weights.trap, 100)}.`;
    oddsEl.innerHTML = '';
    const card = el('div', 'tu-cardm');
    card.appendChild(el('h3', null, 'TRADE-UP ODDS'));
    const p1 = el('p'); p1.textContent = `Rigirino offers one of your auras. Worth is rarity value × mutation (gold ×3, rainbow ×6). A flashier lower rarity can be worth less. That deal is stamped TRAP.`;
    const p2 = el('p'); p2.textContent = `Putting up ${d ? d.it.n : 'this aura'}:`;
    const ul = doc.createElement('ul');
    ul.appendChild(el('li', null, 'Normal visit — ' + row('rolled', NORMAL, { better: 42, even: 23, trap: 35 }) + ' For this aura it lands better ' + pct(eff.w.better, eff.total) + ', even ' + pct(eff.w.even, eff.total) + ', trap ' + pct(eff.w.trap, eff.total) + '.'));
    ul.appendChild(el('li', null, 'Lucky offer (optional ad) — better ' + pct(luck.w.better, luck.total) + ', even ' + pct(luck.w.even, luck.total) + ', trap ' + pct(luck.w.trap, luck.total) + '. The stamp still matches worth.'));
    ul.appendChild(el('li', null, 'Counter once — sweeten ' + pct(co.w.sweeten, co.total) + ', hold ' + pct(co.w.hold, co.total) + ', sour ' + pct(co.w.sour, co.total) + '. Then you can only accept or walk away.'));
    const note = poolNote(eff.empty);
    const p3 = el('p'); p3.textContent = (note ? note + ' ' : '') + 'One copy changes hands. Duplicates stay duplicates. Nothing here costs money or pays cash.';
    const btn = el('button', 'btn gold', 'GOT IT'); btn.id = 'tuOddsClose'; btn.type = 'button'; btn.onclick = () => { oddsEl.style.display = 'none'; };
    card.append(p1, p2, ul, p3, btn); oddsEl.appendChild(card); oddsEl.style.display = 'flex';
  }

  // ----- Rigirino, drawn in the game's glossy toy style (code sprite, animated) -----
  const OUT = '#1a1033';
  const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const mix = (h, t) => { const [r, g, b] = hex(h), f = c => Math.round(t >= 0 ? c + (255 - c) * t : c * (1 + t)); return `rgb(${f(r)},${f(g)},${f(b)})`; };
  function gloss(c, x, y, rx, ry, base) {
    const g = c.createRadialGradient(x - rx * 0.34, y - ry * 0.42, Math.min(rx, ry) * 0.08, x, y, Math.max(rx, ry) * 1.15);
    g.addColorStop(0, mix(base, 0.58)); g.addColorStop(0.48, base); g.addColorStop(1, mix(base, -0.38)); return g;
  }
  function blob(c, x, y, rx, ry, base, lw) {
    c.beginPath(); c.ellipse(x, y, Math.max(0.4, rx), Math.max(0.4, ry), 0, 0, Math.PI * 2);
    c.fillStyle = gloss(c, x, y, rx, ry, base); c.fill();
    if (lw) { c.lineWidth = lw; c.strokeStyle = OUT; c.stroke(); }
  }
  function rr(c, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function eye(c, x, y, r, shut) {
    if (shut) {
      c.beginPath(); c.moveTo(x - r, y); c.quadraticCurveTo(x, y + r * 0.85, x + r, y);
      c.lineWidth = Math.max(1.4, r * 0.28); c.strokeStyle = OUT; c.lineCap = 'round'; c.stroke();
      return;
    }
    blob(c, x, y, r, r * 1.08, '#ffffff', r * 0.18);
    c.beginPath(); c.ellipse(x + r * 0.08, y + r * 0.12, r * 0.5, r * 0.56, 0, 0, Math.PI * 2); c.fillStyle = '#1a1033'; c.fill();
    c.beginPath(); c.arc(x - r * 0.18, y - r * 0.16, r * 0.22, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
  }
  function star4(c, x, y, r, rot) {
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = rot + i * Math.PI / 4, rr2 = i & 1 ? r * 0.38 : r;
      const px = x + Math.cos(a) * rr2, py = y + Math.sin(a) * rr2;
      i ? c.lineTo(px, py) : c.moveTo(px, py);
    }
    c.closePath();
  }
  function drawScene(c, W, H, t, moodNow, offer, still) {
    const sway = still ? 0 : Math.sin(t * 1.6);
    // lanterns
    [[W * 0.14, 18, '#fb7185'], [W * 0.86, 26, '#facc15'], [W * 0.5, 8, '#c4b5fd']].forEach((p, i) => {
      c.save(); c.translate(p[0], p[1]); c.rotate(still ? 0 : Math.sin(t * 1.3 + i) * 0.12);
      c.strokeStyle = '#7c5a20'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 16); c.stroke();
      const g = c.createRadialGradient(0, 28, 2, 0, 28, 26); g.addColorStop(0, p[2]); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 28, 26, 0, Math.PI * 2); c.fill();
      c.fillStyle = gloss(c, 0, 28, 8, 10, i === 1 ? '#fde68a' : '#f472b6'); rr(c, -7, 18, 14, 18, 4); c.fill(); c.lineWidth = 1.4; c.strokeStyle = OUT; c.stroke();
      c.restore();
    });
    const u = Math.min(W / 340, H / 188);
    const feetY = H * 0.8;
    c.save(); c.translate(W / 2, feetY); c.scale(u, u);
    const bob = still ? 0 : Math.sin(t * 2.4) * 2.4;
    const hop = (!still && moodNow === 'accept') ? Math.abs(Math.sin(t * 7)) * 8 : 0;
    c.translate(0, -bob - hop);
    const lean = moodNow === 'decline' ? 0.1 : moodNow === 'trap' ? 0.06 : (moodNow === 'better' || moodNow === 'lucky') ? -0.04 : 0;
    c.rotate(lean);
    // shadow
    c.beginPath(); c.ellipse(0, 6, 40, 8, 0, 0, Math.PI * 2); c.fillStyle = 'rgba(0,0,0,0.35)'; c.fill();
    // cape
    c.save(); c.translate(0, -36); c.rotate(sway * 0.05);
    c.beginPath(); c.moveTo(-16, -48); c.quadraticCurveTo(-40, -10, -28, 18); c.quadraticCurveTo(0, 8, 28, 18); c.quadraticCurveTo(40, -10, 16, -48); c.closePath();
    c.fillStyle = gloss(c, 0, -10, 30, 36, '#5b21b6'); c.fill(); c.lineWidth = 1.6; c.strokeStyle = OUT; c.stroke();
    c.beginPath(); c.moveTo(-8, -40); c.quadraticCurveTo(0, -6, 0, 10); c.quadraticCurveTo(6, -8, 10, -40); c.fillStyle = '#f9a8d4'; c.fill();
    c.restore();
    // satchel of auras
    blob(c, -32, -40, 12, 11, '#7c2d12', 1.5);
    blob(c, -36, -48, 4, 4, '#38bdf8', 1); blob(c, -28, -50, 3.4, 3.4, '#f472b6', 1);
    // legs + shoes (mostly behind the counter)
    rr(c, -16, -34, 12, 28, 4); c.fillStyle = '#1e1b4b'; c.fill(); c.strokeStyle = OUT; c.lineWidth = 1.3; c.stroke();
    rr(c, 4, -34, 12, 28, 4); c.fill(); c.stroke();
    blob(c, -10, -4, 9, 5, '#facc15', 1.2); blob(c, 10, -4, 9, 5, '#facc15', 1.2);
    // torso / vest
    blob(c, 0, -62, 26, 30, '#0f766e', 1.8);
    blob(c, 0, -58, 14, 18, '#fef3c7', 0);
    c.strokeStyle = '#fbbf24'; c.lineWidth = 3; c.beginPath(); c.moveTo(-8, -86); c.quadraticCurveTo(0, -70, -6, -40); c.moveTo(8, -86); c.quadraticCurveTo(0, -70, 6, -40); c.stroke();
    [[0, -74], [0, -60], [0, -46]].forEach(([x, y]) => blob(c, x, y, 2.3, 2.3, '#fbbf24', 0.8));
    // arms
    const wave = still ? 0 : Math.sin(t * 3) * 6;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(16, -74); c.quadraticCurveTo(42, -64 + wave * 0.2, 48, -46 + wave);
    c.lineWidth = 9; c.strokeStyle = OUT; c.stroke(); c.lineWidth = 6; c.strokeStyle = '#0f766e'; c.stroke();
    blob(c, 50, -44 + wave, 5.5, 4.6, '#f6c7a1', 1.2);
    // pointing finger
    c.beginPath(); c.moveTo(54, -44 + wave); c.lineTo(64, -38 + wave * 0.4); c.lineWidth = 3.2; c.strokeStyle = '#f6c7a1'; c.stroke();
    c.lineWidth = 1.3; c.strokeStyle = OUT; c.stroke();
    // scale arm + scale
    c.beginPath(); c.moveTo(-16, -74); c.quadraticCurveTo(-36, -70, -40, -64);
    c.lineWidth = 9; c.strokeStyle = OUT; c.stroke(); c.lineWidth = 6; c.strokeStyle = '#0f766e'; c.stroke();
    blob(c, -42, -62, 5, 4.4, '#f6c7a1', 1.2);
    const gw = offer ? offer.giveWorth : 1, hw = offer ? offer.getWorth : 1;
    const tilt = Math.max(-0.55, Math.min(0.55, (hw - gw) / Math.max(gw, hw, 1))) + (still ? 0 : sway * 0.04);
    c.save(); c.translate(-46, -78); c.rotate(tilt);
    c.strokeStyle = '#fbbf24'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, 16); c.lineTo(0, 0); c.moveTo(-24, 0); c.lineTo(24, 0); c.stroke();
    blob(c, 0, -2, 3, 3, '#fde68a', 0.8);
    const pan = (x, col) => {
      c.strokeStyle = '#e7c27a'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 12); c.stroke();
      c.beginPath(); c.ellipse(x, 16, 10, 4.2, 0, 0, Math.PI * 2); c.fillStyle = '#f8e7b0'; c.fill(); c.strokeStyle = OUT; c.stroke();
      c.beginPath(); c.arc(x, 14, 4, 0, Math.PI * 2); c.fillStyle = col; c.fill();
    };
    const giveCol = offer && describe(offer.give) ? describe(offer.give).tier.col : '#38bdf8';
    const getCol = offer && describe(offer.get) ? describe(offer.get).tier.col : '#f472b6';
    pan(-24, giveCol);
    pan(24, getCol);
    c.restore();
    // head
    blob(c, 0, -108, 24, 25, '#f6c7a1', 1.7);
    // ears
    blob(c, -24, -108, 5, 6, '#f6c7a1', 1.2); blob(c, 24, -108, 5, 6, '#f6c7a1', 1.2);
    // hair
    blob(c, -2, -126, 22, 12, '#241433', 1.4);
    blob(c, 14, -124, 10, 8, '#241433', 1.2);
    c.beginPath(); c.moveTo(-6, -132); c.quadraticCurveTo(2, -142, 8, -128); c.lineWidth = 4; c.strokeStyle = '#fb7185'; c.lineCap = 'round'; c.stroke();
    // awning hat
    c.save(); c.translate(0, -138 + (still ? 0 : Math.sin(t * 2) * 1.2));
    c.save(); rr(c, -30, -8, 60, 16, 3); c.clip();
    for (let i = -4; i < 8; i++) { c.fillStyle = i & 1 ? '#facc15' : '#fb7185'; c.fillRect(-32 + i * 8, -10, 8, 20); }
    c.restore();
    rr(c, -30, -8, 60, 16, 3); c.lineWidth = 1.6; c.strokeStyle = OUT; c.stroke();
    c.fillStyle = '#fde68a'; c.fillRect(-2, -16, 4, 10);
    c.beginPath(); c.moveTo(2, -16); c.lineTo(14, -12); c.lineTo(2, -8); c.closePath(); c.fillStyle = '#f472b6'; c.fill(); c.stroke();
    c.restore();
    // face
    const blink = !still && ((t % 3.5) < 0.12);
    const wink = moodNow === 'trap' && !blink;
    eye(c, -9, -112, 5.6, blink || wink);
    eye(c, 10, -112, 5.6, blink);
    // monocle over the right eye
    c.beginPath(); c.arc(10, -112, 8.2, 0, Math.PI * 2); c.strokeStyle = '#fbbf24'; c.lineWidth = 1.8; c.stroke();
    c.beginPath(); c.moveTo(17, -108); c.quadraticCurveTo(26, -100, 22, -92); c.strokeStyle = '#d6d3d1'; c.lineWidth = 1; c.stroke();
    // brows
    c.lineCap = 'round'; c.strokeStyle = '#3b2448'; c.lineWidth = 2;
    const cock = moodNow === 'trap' ? 4 : moodNow === 'decline' ? -2 : 1;
    c.beginPath(); c.moveTo(-16, -122); c.quadraticCurveTo(-9, -124 - cock, -3, -120); c.stroke();
    c.beginPath(); c.moveTo(4, -121); c.quadraticCurveTo(11, -125, 17, -120 + (moodNow === 'decline' ? 2 : 0)); c.stroke();
    // nose + blush
    blob(c, 1, -104, 2.2, 1.6, '#f0b48a', 0);
    c.fillStyle = 'rgba(251,113,133,0.45)';
    c.beginPath(); c.ellipse(-16, -100, 4, 2.2, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(16, -100, 4, 2.2, 0, 0, Math.PI * 2); c.fill();
    // smile + gold tooth
    const open = !still && moodNow !== 'decline' && Math.sin(t * 7) > 0.35;
    c.beginPath(); c.moveTo(-8, -96); c.quadraticCurveTo(0, open ? -88 : -90, 9, -96);
    c.lineWidth = 1.6; c.strokeStyle = OUT; c.stroke();
    if (moodNow !== 'decline') { rr(c, 1, -96, 3.2, 3.4, 0.6); c.fillStyle = '#fbbf24'; c.fill(); c.strokeStyle = '#92400e'; c.lineWidth = 0.6; c.stroke(); }
    c.restore();
    // sparkles
    if (!still && (moodNow === 'better' || moodNow === 'lucky' || moodNow === 'accept')) {
      const cols = moodNow === 'lucky' ? ['#f472b6', '#facc15', '#38bdf8', '#4ade80'] : ['#fde68a', '#fff'];
      for (let i = 0; i < 6; i++) {
        const a = t * 1.4 + i * Math.PI / 3, rad = 70 + (i % 3) * 10, x = W / 2 + Math.cos(a) * rad * (W / 340), y = feetY - 100 * u + Math.sin(a) * 28;
        c.fillStyle = cols[i % cols.length]; c.globalAlpha = 0.75; star4(c, x, y, 4 + (i % 2), t); c.fill(); c.globalAlpha = 1;
      }
    }
    // stall counter in front of his shoes
    const top = feetY - 6 * u;
    const wood = c.createLinearGradient(0, top, 0, H);
    wood.addColorStop(0, '#f6d7a2'); wood.addColorStop(0.25, '#c2410c'); wood.addColorStop(1, '#7c2d12');
    c.fillStyle = wood; c.fillRect(0, top, W, H - top);
    c.fillStyle = '#fde68a'; c.fillRect(0, top, W, 6 * u);
    c.fillStyle = OUT; c.fillRect(0, top, W, 2);
    c.font = `${Math.max(12, 13 * u)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 3; c.strokeStyle = '#431407'; c.strokeText('AURA SWAP', W / 2, top + (H - top) * 0.42);
    c.fillStyle = '#fff7ed'; c.fillText('AURA SWAP', W / 2, top + (H - top) * 0.42);
    c.font = `${Math.max(9, 10 * u)}px Roboto, Arial, sans-serif`; c.fillStyle = '#ffedd5';
    c.fillText('one copy  ·  worth on the stamp', W / 2, top + (H - top) * 0.72);
  }
  function paint(t) {
    if (!hero || !session) return;
    const w = hero.clientWidth, h = hero.clientHeight;
    if (w < 2 || h < 2) return;
    const dpr = Math.min(root.devicePixelRatio || 1, 3);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (hero.width !== pw || hero.height !== ph) { hero.width = pw; hero.height = ph; }
    const c = hero.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    drawScene(c, w, h, t, mood, session.offer, reduced);
    for (const side of ['give', 'get']) {
      const cv = $('tuCv' + side), key = session.offer[side], d = describe(key);
      if (!cv || !d || !root.AuraBox.drawAura) continue;
      const s = cv.clientWidth || 90;
      const px = Math.round(s * dpr);
      if (cv.width !== px) { cv.width = cv.height = px; }
      const g = cv.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, s, s); g.translate(s / 2, s / 2 + 2);
      root.AuraBox.drawAura(g, d.it, d.mut.id, t, s * 0.4);
    }
  }
  function frame(now) {
    if (!isOpen()) { raf = 0; return; }
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000)); lastT = now;
    if (!reduced) T += dt;
    try { paint(T); } catch (e) { console.error('[tradeup]', e); }
  }

  root.TradeUp = Object.assign({}, api, {
    init(h) { hooks = h || {}; css(); },
    onRunEnd, debugOpen, back, dismiss, isOpen, openOdds,
    current: () => session && session.offer,
  });
})(typeof window !== 'undefined' ? window : globalThis);
