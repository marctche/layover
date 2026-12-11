/* Layover v11 trip page. Renders the demo trip and wires the interactions (vanilla JS, keyboard friendly).
   Needs shared/trip-data.js (TRIP) and shared/map.js (LMap) plus the vendor map scripts. */
(function () {
  'use strict';
  var T = window.TRIP, doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var TRIP_CC = [392, 410, 156, 344]; /* Japan, South Korea, China, Hong Kong (ISO numeric) */

  /* ---------- icons: Lucide (ISC licence), inline ---------- */
  var ICONS = {
    chevrons: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    cornerRight: '<path d="m15 10 5 5-5 5"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    bell: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
    arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    list: '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
    cards: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    calplus: '<path d="M8 2v4"/><path d="M16 2v4"/><path d="M21 13V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8"/><path d="M3 10h18"/><path d="M16 19h6"/><path d="M19 16v6"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    sliders: '<path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
    logout: '<path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
    pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    grid: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>'
  };
  function icon(name, cls) {
    return '<svg class="i' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>';
  }
  $$('svg.i[data-i]').forEach(function (s) { s.setAttribute('viewBox', '0 0 24 24'); s.innerHTML = ICONS[s.getAttribute('data-i')]; });

  /* ---------- flags and perforated postage stamps ---------- */
  var fid = 0;
  /* Hoist-heavy flags (China) anchor left so all 5 stars stay completely intact; symmetric flags center. */
  var HOIST_LEFT = { CN: 1 };
  var STAMP_BG = { CN: '#ee1c25', HK: '#EC1B2E', JP: '#ffffff', KR: '#ffffff', CA: '#d52b1e' };

  function flagPAR(cc) { return HOIST_LEFT[cc] ? 'xMinYMid slice' : 'xMidYMid slice'; }
  function rawFlag(cc) {
    var n = ++fid, raw = (window.LayoverFlags && window.LayoverFlags[cc]) || '';
    return raw.replace(/id="([^"]+)"/g, 'id="$1-' + n + '"')
      .replace(/url\(#([^)]+)\)/g, 'url(#$1-' + n + ')')
      .replace(/href="#([^"]+)"/g, 'href="#$1-' + n + '"');
  }
  function flagSVG(cc) {
    return '<svg viewBox="0 0 640 480" preserveAspectRatio="' + flagPAR(cc) + '" aria-hidden="true">' + rawFlag(cc) + '</svg>';
  }
  function flag(cc, size) {
    return '<span class="flag" style="--s:' + (size || 20) + 'px" aria-hidden="true">' + flagSVG(cc) + '</span>';
  }

  /* 4:3 horizontal postage stamp (64x48 outer body in 0 0 66 50 viewBox; 8 top/bottom and 6 left/right perforations) */
  var STAMP_PATH = (function () {
    var x0 = 1, y0 = 1, w = 64, h = 48, p = 8, r = 2.0, d = ['M', x0, y0], i, cx, cy;
    for (i = 0; i < 8; i++) { cx = x0 + i * p + 4; d.push('H', cx - r, 'A', r, r, 0, 0, 0, cx + r, y0); }
    d.push('H', x0 + w);
    for (i = 0; i < 6; i++) { cy = y0 + i * p + 4; d.push('V', cy - r, 'A', r, r, 0, 0, 0, x0 + w, cy + r); }
    d.push('V', y0 + h);
    for (i = 7; i >= 0; i--) { cx = x0 + i * p + 4; d.push('H', cx + r, 'A', r, r, 0, 0, 0, cx - r, y0 + h); }
    d.push('H', x0);
    for (i = 5; i >= 0; i--) { cy = y0 + i * p + 4; d.push('V', cy + r, 'A', r, r, 0, 0, 0, x0, cy - r); }
    d.push('V', y0, 'Z');
    return d.join(' ');
  })();

  function stampSVG(cc) {
    var cid = 'st-clip-' + (++fid), bg = STAMP_BG[cc] || '#ffffff';
    return '<svg viewBox="0 0 66 50" aria-hidden="true">' +
      '<defs><clipPath id="' + cid + '"><path d="' + STAMP_PATH + '"/></clipPath></defs>' +
      '<g clip-path="url(#' + cid + ')">' +
      '<rect x="0" y="0" width="66" height="50" fill="' + bg + '"/>' +
      '<svg x="3" y="2.5" width="60" height="45" viewBox="0 0 640 480" preserveAspectRatio="' + flagPAR(cc) + '">' + rawFlag(cc) + '</svg>' +
      '</g>' +
      '<path d="' + STAMP_PATH + '" fill="none" stroke="oklch(0.18 0.005 85 / 0.15)" stroke-width="1"/>' +
      '</svg>';
  }
  function stamp(cc, cls) {
    return '<span class="stamp' + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + stampSVG(cc) + '</span>';
  }

  /* ---------- small builders ---------- */
  function esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }); }
  function role(p) { return p.coordinator ? 'Coordinator' : p.id === T.viewer ? 'You' : ''; }
  function avatar(pid, cls, tip) {
    var p = T.person(pid);
    return '<span class="avatar' + (cls ? ' ' + cls : '') + '" style="--h:' + p.hue + '"' +
      (tip ? ' data-tip="' + esc(tip) + '"' : '') + ' aria-hidden="true">' + esc(p.name.charAt(0)) + '</span>';
  }
  function personTip(p) {
    var r = role(p), n = T.progress(p.id);
    if (T.isLive && p.coordinator) return p.name + ', coordinator, does not rank';
    return p.name + (r ? ', ' + r.toLowerCase() : '') + ', ranked ' + n + ' of ' + (T.isLive ? T.live.rankableCount : T.order.length);
  }
  function badge(c) {
    if (c.state === 'must') return '<span class="badge badge--outline">' + icon('star') + 'Must-visit</span>';
    if (c.state === 'accepted') return '<span class="badge badge--secondary">In plan</span>';
    if (c.state === 'fixed') return '<span class="badge badge--outline">' + icon('calendar') + T.stateLabel(c) + '</span>';
    return '<span class="badge badge--accent">' + T.stateLabel(c) + '</span>';
  }
  function splitBar(c) {
    var n = T.counts(c), pend = T.pending(c), segs = '', parts = [];
    ['love', 'sure', 'pass'].forEach(function (a) {
      for (var i = 0; i < n[a]; i++) segs += '<span class="' + a + '"></span>';
      var who = T.who(c, a);
      if (who.length) parts.push(T.answerLabel(a) + ': ' + T.names(who, true));
    });
    for (var j = 0; j < pend.length; j++) segs += '<span class="wait"></span>';
    if (pend.length) parts.push('Not yet: ' + T.names(pend, true));
    var label = c.name + '. ' + parts.join('. ') + '.';
    return '<span class="split-bar" role="img" tabindex="0" aria-label="' + esc(label) + '" data-tip="' + esc(parts.join('. ')) + '">' + segs + '</span>';
  }
  function legend(c) {
    var n = T.counts(c);
    return '<span class="ans__legend" aria-hidden="true">' + ['love', 'sure', 'pass'].filter(function (a) { return n[a]; }).map(function (a) {
      return '<span><i class="swatch ' + a + '"></i><b>' + n[a] + '</b> ' + T.answerLabel(a) + '</span>';
    }).join('') + '</span>';
  }
  function waiting(c) {
    var pend = T.pending(c);
    if (!pend.length) return '';
    return '<div class="ans__wait"><span class="stack">' + pend.map(function (id) {
      return avatar(id, 'avatar--wait', T.person(id).name + ' has not answered');
    }).join('') + '</span>Waiting on ' + esc(T.names(pend, true)) + '</div>';
  }
  function answers(c) { return '<div class="ans"><div class="ans__line">' + splitBar(c) + legend(c) + '</div>' + waiting(c) + '</div>'; }
  function you(c, withPrefix) {
    var mine = c.answers[T.viewer];
    if (mine) {
      return '<span class="you"><i class="swatch ' + mine + '" aria-hidden="true"></i>' +
        (withPrefix ? '<span class="you__k">You:</span>' : '<span class="sr">Your answer: </span>') +
        T.answerLabel(mine) + '</span>';
    }
    return rankButton(c, '');
  }
  /* Live: a city still to be placed opens the Rank page. Cities that cannot be ranked (suggested, pinned) and the
     coordinator, who never ranks, get no button. Demo: the old rating toast. */
  function rankButton(c, extra) {
    if (T.isLive) {
      if (!rankOpen() || T.live.toRank.indexOf(c.code) < 0) return '';
      return '<a class="btn btn--accent btn--sm' + (extra || '') + '" href="' + rankHref() + '" data-rank-go="1">Rank<span class="sr"> ' + esc(c.name) + '</span></a>';
    }
    return '<a class="btn btn--accent btn--sm' + (extra || '') + '" href="#rate" data-rate="' + c.code + '">Rate<span class="sr"> ' + esc(c.name) + '</span></a>';
  }
  /* Live: ranking exists only while the trip is in the rank stage. After that (skip-voting trips start past it) there is no Rank button, card, menu item or link. */
  function rankOpen() { return !T.isLive || T.live.stage === 'rank_cities'; }
  function rankHref() { return (window.LAYOVER_URLS && window.LAYOVER_URLS.rank) || 'rank.html'; }

  /* ---------- hero: crew, next step, meters ---------- */
  $('#crew-mini').innerHTML = T.people.map(function (p) {
    var r = role(p);
    return '<li>' + avatar(p.id, 'avatar--sm', personTip(p)) + '<span class="crew-mini__name">' + esc(p.name) + '</span>' +
      (r ? '<span class="crew-mini__role">' + r + '</span>' : '') + '</li>';
  }).join('');

  /* ---------- hero: next-step postcard (1 country) or interactive stacked postcards (multiple countries) ---------- */
  var nextStack = $('#next-stack'), deckIdx = 0, deckGroups = [];
  function singleGroups() {
    var byCc = {}, out = [];
    T.toRate().forEach(function (id) {
      var c = T.city(id), co = T.countryOf(id), cc = co ? co.cc : c.cc;
      if (!byCc[cc]) { byCc[cc] = { cc: cc, country: co ? co.name : cc, items: [] }; out.push(byCc[cc]); }
      byCc[cc].items.push({ name: c.name, code: c.code, by: (T.person(c.by) || { name: 'a traveler' }).name });
    });
    return out;
  }
  function multiGroups() {
    var base = singleGroups();
    if (T.isLive) return base;
    return base.concat([
      { cc: 'JP', country: 'Japan', items: [{ name: 'Kyoto', code: 'UKY', by: 'Maya' }] },
      { cc: 'KR', country: 'South Korea', items: [{ name: 'Busan', code: 'PUS', by: 'Alex' }] }
    ]);
  }
  function syncDeckPositions() {
    var K = deckGroups.length, cards = $$('.postcard', nextStack);
    cards.forEach(function (card, i) {
      var pos = (i - deckIdx + K) % K, isFront = pos === 0;
      card.setAttribute('data-pos', String(pos));
      card.setAttribute('aria-hidden', isFront ? 'false' : 'true');
      $$('a, button', card).forEach(function (ctl) { ctl.tabIndex = isFront ? 0 : -1; });
      var pill = card.querySelector('[data-deck-next]');
      if (pill) pill.innerHTML = '<span>' + deckGroups[i].country + '</span><span>' + (i + 1) + '/' + K + '</span>';
    });
  }
  function buildDeck(mode) {
    deckGroups = mode === 'single' ? singleGroups() : multiGroups();
    deckIdx = 0;
    var K = deckGroups.length, stacked = K > 1;
    var maxRows = deckGroups.reduce(function (m, g) { return Math.max(m, g.items.length); }, 2);
    nextStack.classList.toggle('is-stacked', stacked);
    nextStack.innerHTML = deckGroups.map(function (g, i) {
      var n = g.items.length, rows = g.items.map(function (it) {
        return '<li><span>' + esc(it.name) + '</span><span class="code">' + esc(it.code) + '</span><span class="from">from ' + esc(it.by) + '</span></li>';
      });
      while (rows.length < maxRows) rows.push('<li class="is-blank" aria-hidden="true"></li>');
      var hid = 'next-h-' + i;
      return '<article class="postcard" data-idx="' + i + '" data-pos="' + i + '" aria-labelledby="' + hid + '">' +
        (stacked ? '<div class="postcard__peek" aria-hidden="true">' + g.country + '<span>' + n + (n === 1 ? ' city' : ' cities') + '</span></div>' : '') +
        '<div class="postcard__msg">' +
          '<div class="postcard__top"><p class="postcard__for">Your next step</p>' +
          (stacked ? '<button type="button" class="postcard__deck-btn" data-deck-next="1" aria-label="Next country postcard (' + g.country + ', ' + (i + 1) + ' of ' + K + ')"><span>' + g.country + '</span><span>' + (i + 1) + '/' + K + '</span></button>' : '') +
          '</div>' +
          '<h2 id="' + hid + '">' + n + ' ' + (T.isLive ? '' : 'new ') + (n === 1 ? 'city' : 'cities') + ' to ' + (T.isLive ? 'rank' : 'rate') + '</h2>' +
          '<ul class="postcard__list">' + rows.join('') + '</ul>' +
          (T.isLive
            ? '<a class="btn btn--primary" href="' + rankHref() + '" data-rank-go="1">Rank ' + (n === 1 ? esc(g.items[0].name) : 'cities') + icon('arrow') + '</a>'
            : '<a class="btn btn--primary" href="#rate" data-demo="rating ' + esc(g.country) + ' cities">Rate ' + (n === 1 ? esc(g.items[0].name) : 'cities') + icon('arrow') + '</a>') +
        '</div>' +
        '<div class="postcard__addr" aria-hidden="true">' +
          '<span class="stamp">' + stampSVG(g.cc) + '</span>' +
          '<span class="postcard__line postcard__line--to">' + esc(T.person(T.viewer).name) + '</span>' +
          '<span class="postcard__line">' + g.country + '</span>' +
          '<span class="postcard__line">' + T.range() + '</span>' +
        '</div>' +
      '</article>';
    }).join('');
    syncDeckPositions();
  }
  nextStack.addEventListener('click', function (e) {
    var nextBtn = e.target.closest('[data-deck-next]');
    if (nextBtn) {
      e.preventDefault();
      e.stopPropagation();
      deckIdx = (deckIdx + 1) % deckGroups.length;
      syncDeckPositions();
      var frontBtn = nextStack.querySelector('.postcard[data-pos="0"] [data-deck-next]');
      if (frontBtn) frontBtn.focus();
      return;
    }
    var card = e.target.closest('.postcard');
    if (card && card.getAttribute('data-pos') !== '0') {
      e.preventDefault();
      e.stopPropagation();
      deckIdx = +card.getAttribute('data-idx');
      syncDeckPositions();
    }
  });
  buildDeck('multi');

  function meter(host, withText) {
    var t = T.totals(), pct = (t.all ? Math.round(t.done / t.all * 100) : 0);
    host.innerHTML = '<span class="meter__track" role="progressbar" aria-label="Answers in" aria-valuemin="0" aria-valuemax="' + t.all + '" aria-valuenow="' + t.done + '" aria-valuetext="' + t.done + ' of ' + t.all + ' answers in">' +
      '<span class="meter__fill" style="width:' + pct + '%"></span></span>' +
      (withText ? '<span class="meter__text" aria-hidden="true"><b>' + t.done + '</b> of ' + t.all + ' answers in</span>' : '');
  }
  meter($('#step-meter'), false);

  /* stage: four segments, the current one filled by the share of answers in */
  (function () {
    var t = T.totals(), pct = (t.all ? Math.round(t.done / t.all * 100) : 0), names = ['Suggest and rank', 'Compare routes', T.coordinatorName() + ' approves'], now = T.stageIndex();
    $('#stage-bar').innerHTML = names.map(function (n, i) {
      return '<span class="stage__seg' + (i === now ? ' is-now' : '') + '" aria-hidden="true">' + (i < now ? '<i style="width:100%"></i>' : i === now && now === 0 ? '<i style="width:' + pct + '%"></i>' : '') + '</span>';
    }).join('');
    $('#stage-bar').setAttribute('role', 'progressbar');
    $('#stage-bar').setAttribute('aria-label', 'Suggest and rank, answers in');
    $('#stage-bar').setAttribute('aria-valuemin', '0');
    $('#stage-bar').setAttribute('aria-valuemax', String(t.all));
    $('#stage-bar').setAttribute('aria-valuenow', String(t.done));
    $('#stage-bar').setAttribute('aria-valuetext', t.done + ' of ' + t.all + ' answers in');
    $('#stage-note').innerHTML = '<b>' + t.done + '</b> of ' + t.all + ' answers in. Routes unlock when everyone has ranked.';
  })();
  (function () { var t = T.totals(); $('#step1-count').textContent = t.done + ' of ' + t.all + ' answers in'; })();

  /* ---------- cities: standalone country groups + borderless hairline rows ---------- */
  $('#clist').innerHTML = T.countries.map(function (co) {
    var n = co.cities.length, hid = 'cg-' + co.cc;
    return '<section class="cgroup" id="country-' + co.cc + '" aria-labelledby="' + hid + '">' +
      '<header class="cgroup__head">' +
      stamp(co.cc, 'stamp--sm') +
      '<h3 class="cgroup__name" id="' + hid + '">' + esc(co.name) + '</h3>' +
      '<span class="cgroup__count">' + n + (n > 1 ? ' cities' : ' city') + '</span>' +
      '</header>' +
      '<ul class="crows" aria-labelledby="' + hid + '">' +
      co.cities.map(function (id) {
        var c = T.city(id);
        return '<li class="crow" id="city-' + id + '" data-city="' + id + '">' +
          '<div class="city"><a class="city__name city__link" href="#city-page-' + id + '" data-city-open="' + id + '">' + esc(c.name) + '</a><span class="code">' + c.code + '</span></div>' +
          '<div>' + badge(c) + '</div>' +
          '<div>' + answers(c) + '</div>' +
          '<div>' + you(c, true) + '</div>' +
          '<button class="icon-btn more" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="row-menu" aria-label="More actions for ' + esc(c.name) + '" data-row="' + id + '">' + icon('more') + '</button>' +
          '</li>';
      }).join('') +
      '</ul></section>';
  }).join('');

  /* ---------- cities: clickable white postcards (entry into per-city page) ---------- */
  var ordered = [];
  T.countries.forEach(function (co) { co.cities.forEach(function (id) { ordered.push({ id: id, country: co.name }); }); });
  $('#pc-grid').innerHTML = ordered.map(function (o) {
    var c = T.city(o.id), sug = T.isSuggested(c), mine = c.answers[T.viewer];
    return '<li class="pc" id="pc-' + o.id + '" data-pc="' + o.id + '">' +
      '<div class="pc__pic"><div class="pc__map" data-crop="' + o.id + '" data-label="Dot map around ' + esc(c.name) + '"></div>' +
      stamp(c.cc, 'stamp--pc pc__stamp') +
      '<h3 class="pc__name"><a class="pc__open" href="#city-page-' + o.id + '" data-city-open="' + o.id + '">' + esc(c.name) + '<span class="sr"> city page</span></a></h3></div>' +
      '<div class="pc__body">' +
      '<span class="pc__status' + (sug ? ' acc' : '') + '">' + T.stateLabel(c) + '</span>' +
      '<span class="pc__meta"><span>' + o.country + '</span><span class="code">' + c.code + '</span></span>' +
      '<div class="pc__act">' + (mine ? you(c, true) : rankButton(c, ' pc__rate')) + '</div>' +
      '<div class="pc__ans">' + answers(c) + '<span class="pc__more" aria-hidden="true">Details' + icon('arrow') + '</span></div>' +
      '</div></li>';
  }).join('');

  /* ---------- dates: compact 19-day strip with start, end, fixed concert pin, and optional country lines ---------- */
  /* Day keys count from the start day (start day, start day + 1, ...), so a trip that crosses a month still has unique keys.
     new Date(year, month, key) rolls over into the next month by itself. */
  var BASE = T.startISO ? new Date(+T.startISO.slice(0, 4), +T.startISO.slice(5, 7) - 1, +T.startISO.slice(8, 10)) : new Date(2027, 3, 6);
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function keyDate(key) { return new Date(BASE.getFullYear(), BASE.getMonth(), key); }
  function isoKey(iso) { return BASE.getDate() + Math.round((new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - BASE) / 86400000); }
  var LIVE = T.live || null;
  var firstFixed = LIVE && LIVE.fixedEvents && LIVE.fixedEvents[0];
  var calState = {
    mode: LIVE ? (LIVE.routeLines.length ? 'bands' : 'open') : 'bands',
    startDay: BASE.getDate(),
    endDay: BASE.getDate() + (LIVE ? (T.nights || 0) : 18),
    fixedDay: LIVE ? (firstFixed ? isoKey(firstFixed.date) : -1) : 20
  };
  var LINE_VARS = ['--line-jp', '--line-kr', '--line-cn'];
  var CAL_BANDS = LIVE ? LIVE.routeLines.map(function (l, i) {
    return { cc: l.cc, from: isoKey(l.startISO), to: isoKey(l.endISO), name: l.name, v: LINE_VARS[i % 3] };
  }) : [
    { cc: 'JP', from: 6, to: 9 },
    { cc: 'KR', from: 10, to: 13 },
    { cc: 'CN', from: 14, to: 24 }
  ];
  function dayCountry(dt) {
    for (var i = 0; i < CAL_BANDS.length; i++) {
      if (dt >= CAL_BANDS[i].from && dt <= CAL_BANDS[i].to) return CAL_BANDS[i].cc;
    }
    return LIVE ? (CAL_BANDS.length ? CAL_BANDS[CAL_BANDS.length - 1].cc : '') : 'CN';
  }
  function bandVar(cc) { for (var i = 0; i < CAL_BANDS.length; i++) if (CAL_BANDS[i].cc === cc) return CAL_BANDS[i].v; return LINE_VARS[0]; }
  function fixedWhat() { return LIVE ? (firstFixed ? firstFixed.label + ' in ' + T.city(firstFixed.cityCode).name : '') : 'Concert in Hong Kong'; }
  function monthLabel() {
    var a = keyDate(calState.startDay), b = keyDate(calState.endDay);
    return a.getMonth() === b.getMonth() ? MONTH[a.getMonth()] + ' ' + a.getFullYear() : MON[a.getMonth()] + ' to ' + MON[b.getMonth()] + ' ' + b.getFullYear();
  }

  function renderCal() {
    var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var totalCols = calState.endDay - calState.startDay + 1; /* 19 days */
    var nights = calState.endDay - calState.startDay;
    var days = [], fixedIdx = -1;
    for (var day = calState.startDay; day <= calState.endDay; day++) days.push(keyDate(day));
    var calEl = $('#cal');

    var legendHTML = calState.mode === 'bands'
      ? '<span class="cal__legend" aria-label="Countries on calendar">' + (LIVE ? CAL_BANDS.map(function (b) {
          return '<span class="cal__key"><i aria-hidden="true" style="background:var(' + b.v + ')"></i>' + esc(b.name) + '</span>';
        }).join('') : '<span class="cal__key cal__key--JP"><i aria-hidden="true"></i>Japan</span>' +
          '<span class="cal__key cal__key--KR"><i aria-hidden="true"></i>South Korea</span>' +
          '<span class="cal__key cal__key--CN"><i aria-hidden="true"></i>China</span>') +
        '</span><span class="cal__sep" aria-hidden="true"></span>'
      : '';

    var html = '<div class="cal__month"><span>' + monthLabel() + '</span>' +
      '<div class="cal__meta">' + legendHTML + '<span>' + nights + ' nights</span></div></div>' +
      '<ol class="cal__days" aria-label="Trip dates, ' + MONTH[days[0].getMonth()] + ' ' + days[0].getDate() + ' to ' + MONTH[days[days.length - 1].getMonth()] + ' ' + days[days.length - 1].getDate() + ', ' + days[days.length - 1].getFullYear() + '">' +
      days.map(function (d, i) {
        var dt = d.getDate(), key = calState.startDay + i, isStart = i === 0, isEnd = i === days.length - 1, fixed = key === calState.fixedDay;
        var we = d.getDay() === 0 || d.getDay() === 6;
        if (fixed) fixedIdx = i;
        var cls = ['cal__day', isStart ? 'is-start' : '', isEnd ? 'is-end' : '', fixed ? 'is-fixed' : '', we ? 'is-weekend' : ''].join(' ').trim();
        var sr = WD[d.getDay()] + ', ' + MONTH[d.getMonth()] + ' ' + dt + (isStart ? ', trip starts' : '') + (isEnd ? ', trip ends' : '') + (fixed ? ', ' + fixedWhat().toLowerCase() + ', fixed' : '');
        return '<li class="' + cls + '" data-cal-day="' + key + '"' + (fixed ? ' id="day-fixed"' : '') + '>' +
          '<span class="cal__wd" aria-hidden="true">' + WD[d.getDay()] + '</span>' +
          '<span class="cal__cell"><button type="button" class="cal__num" aria-label="' + sr + '"><span aria-hidden="true">' + dt + '</span></button></span></li>';
      }).join('') + '</ol>';

    if (calState.mode === 'bands') {
      var runs = [];
      days.forEach(function (d, i) {
        var cc = dayCountry(calState.startDay + i);
        var lastRun = runs[runs.length - 1];
        if (lastRun && lastRun.cc === cc) lastRun.endCol = i + 2;
        else runs.push({ cc: cc, startCol: i + 1, endCol: i + 2 });
      });
      html += '<div class="cal__lines" aria-hidden="true">' + runs.map(function (r, idx) {
        var span = r.endCol - r.startCol;
        var cls = ['cal__seg', LIVE ? '' : 'cal__seg--' + r.cc, idx === 0 ? 'cal__seg--first' : '', idx === runs.length - 1 ? 'cal__seg--last' : ''].join(' ').trim();
        return '<span class="' + cls + '" style="grid-column:' + r.startCol + ' / ' + r.endCol + ';--seg-span:' + span + (LIVE ? ';background:var(' + bandVar(r.cc) + ')' : '') + '"></span>';
      }).join('') + '</div>';
    }

    var first = days[0], last = days[days.length - 1];
    var left = ((fixedIdx + 0.5) / totalCols * 100).toFixed(3);
    html += '<div class="cal__notes" aria-hidden="true">' +
      '<div class="cal__note cal__note--start"><b>Trip starts</b>' + WD[first.getDay()] + ', ' + MON[first.getMonth()] + ' ' + first.getDate() + '</div>' +
      (fixedIdx < 0 ? '' : '<span class="cal__tick" style="left:' + left + '%"></span>' +
      '<div class="cal__note cal__note--fixed" style="--fixed-pct:' + left + '%"><b>' + icon('music') + esc(fixedWhat()) + '</b>Fixed by ' + esc(T.coordinatorName()) + '</div>') +
      '<div class="cal__note cal__note--end"><b>Trip ends</b>' + WD[last.getDay()] + ', ' + MON[last.getMonth()] + ' ' + last.getDate() + '</div></div>';
    calEl.innerHTML = html;
    if (typeof hideDay === 'function') hideDay(true);
  }

  /* ---------- day card: hover, tap, or scrub across the strip to see that day (demo route preview) ---------- */
  var DAYS = LIVE ? liveDays() : {
    6: [['', 'Fly in from YOW', 'plane'], ['18:00', 'Check in near Shinjuku']],
    7: [['08:30', 'Tsukiji outer market'], ['19:00', 'Shibuya Crossing and dinner']],
    8: [['09:00', 'Day trip to Kamakura by train'], ['16:00', 'Enoshima at sunset']],
    9: [['10:00', 'teamLab Planets'], ['15:00', 'Asakusa and Senso-ji']],
    10: [['', 'Fly Tokyo to Seoul, HND to GMP', 'plane'], ['19:00', 'Myeongdong street food']],
    11: [['10:00', 'Gyeongbokgung Palace'], ['13:30', 'Bukchon Hanok Village']],
    12: [['11:00', 'Hongdae'], ['18:00', 'Han River picnic']],
    13: [['07:30', 'DMZ tour'], ['20:00', 'Gwangjang Market']],
    14: [['', 'Fly Seoul to Beijing, GMP to PEK', 'plane'], ['18:00', 'Wangfujing']],
    15: [['08:30', 'Forbidden City'], ['14:00', 'Jingshan Park']],
    16: [['07:00', 'Mutianyu Great Wall'], ['19:00', 'Peking duck dinner']],
    17: [['09:30', 'Summer Palace'], ['16:00', 'Hutongs by bike']],
    18: [['', 'Fly Beijing to Hong Kong, PEK to HKG', 'plane'], ['20:00', 'Star Ferry']],
    19: [['10:00', 'Victoria Peak'], ['15:00', 'Central and Sheung Wan']],
    20: [['', 'Concert in Hong Kong, fixed by Maya', 'music'], ['13:00', 'Dim sum before the show']],
    21: [['09:00', 'Lantau and the Big Buddha'], ['17:00', 'Tai O fishing village']],
    22: [['08:00', 'Sai Kung hike'], ['18:00', 'Seafood in Sai Kung']],
    23: [['11:00', 'Sham Shui Po'], ['20:00', 'Temple Street night market']],
    24: [['', 'Fly home to YOW', 'plane']]
  };
  var DAY_CITY = function (dt) { return LIVE ? '' : dt <= 9 ? 'Tokyo' : dt <= 13 ? 'Seoul' : dt <= 17 ? 'Beijing' : 'Hong Kong'; };
  var DAY_CC = { JP: ['Japan', '--line-jp'], KR: ['South Korea', '--line-kr'], CN: ['China', '--line-cn'] };
  if (LIVE) { DAY_CC = {}; CAL_BANDS.forEach(function (b) { DAY_CC[b.cc] = [b.name, b.v]; }); }
  /* live day lines: accepted fixed events and the transit legs of the latest saved route, keyed like the strip */
  function liveDays() {
    var out = {};
    LIVE.days.forEach(function (d) {
      var k = isoKey(d.date);
      (out[k] = out[k] || []).push(['', d.title + (d.detail ? ', ' + d.detail : ''), d.kind === 'transit' ? 'plane' : 'music']);
    });
    return out;
  }
  var WDF = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var dayPop = $('#daypop'), popDay = null, pinned = false, scrubbing = false, hideT = 0;

  function dayHTML(dt) {
    var d = keyDate(dt), n = dt - calState.startDay + 1, total = calState.endDay - calState.startDay + 1;
    var html = '<div class="daypop__head"><span class="daypop__date">' + WDF[d.getDay()] + ', ' + MON[d.getMonth()] + ' ' + d.getDate() + '</span>' +
      '<span class="daypop__n">Day ' + n + ' of ' + total + '</span></div>';
    if (calState.mode !== 'bands') {
      return html + '<p class="daypop__note">' + (dt === calState.fixedDay ? fixedWhat() + ', fixed by ' + T.coordinatorName() + '. ' : '') +
        'No route yet. Each day fills in once the group picks a route.</p>';
    }
    var cc = dayCountry(dt), co = DAY_CC[cc] || ['', LINE_VARS[0]];
    html += '<p class="daypop__city"><i style="--c: var(' + co[1] + ')" aria-hidden="true"></i>' + (DAY_CITY(dt) ? DAY_CITY(dt) + ', ' : '') + co[0] + '</p>';
    html += '<ul class="daypop__list">' + (DAYS[dt] || []).map(function (it) {
      return '<li><span class="daypop__t">' + (it[0] || '') + '</span><span class="daypop__x">' + (it[2] ? icon(it[2]) : '') + esc(it[1]) + '</span></li>';
    }).join('') + '</ul>';
    return html + '<p class="daypop__note">' + (LIVE ? 'From the latest saved route.' : 'Preview from a demo route.') + '</p>';
  }
  function placeDay() {
    if (popDay == null || dayPop.hidden) return;
    var cell = $('#cal [data-cal-day="' + popDay + '"] .cal__num');
    if (!cell) return;
    var r = cell.getBoundingClientRect(), w = dayPop.offsetWidth;
    var left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
    dayPop.style.left = Math.round(left) + 'px';
    dayPop.style.top = Math.round(r.bottom + 12) + 'px';
  }
  function showDay(dt, pin) {
    clearTimeout(hideT);
    if (pin !== undefined) pinned = pin;
    popDay = dt;
    $$('#cal .cal__day').forEach(function (li) { li.classList.toggle('is-selected', +li.getAttribute('data-cal-day') === dt); });
    dayPop.innerHTML = dayHTML(dt);
    dayPop.hidden = false;
    placeDay();
    requestAnimationFrame(function () { dayPop.classList.add('is-open'); });
  }
  function hideDay(force) {
    if (!dayPop || (pinned && !force)) return;
    clearTimeout(hideT);
    pinned = false; popDay = null;
    $$('#cal .cal__day.is-selected').forEach(function (li) { li.classList.remove('is-selected'); });
    dayPop.classList.remove('is-open');
    setTimeout(function () { if (popDay == null) dayPop.hidden = true; }, 160);
  }
  function dayFrom(node) { var li = node && node.closest && node.closest('[data-cal-day]'); return li ? +li.getAttribute('data-cal-day') : null; }
  var calHost = $('#cal');
  calHost.addEventListener('pointerover', function (e) {
    var dt = dayFrom(e.target);
    if (dt == null || (pinned && !scrubbing)) return;
    showDay(dt);
  });
  calHost.addEventListener('pointerleave', function () { if (!pinned) hideT = setTimeout(function () { hideDay(); }, 140); });
  calHost.addEventListener('pointerdown', function (e) {
    var dt = dayFrom(e.target);
    if (dt == null) return;
    scrubbing = true;
    showDay(dt, true);
  });
  addEventListener('pointermove', function (e) {
    if (!scrubbing) return;
    var dt = dayFrom(doc.elementFromPoint(e.clientX, e.clientY));
    if (dt != null && dt !== popDay) showDay(dt, true);
  });
  addEventListener('pointerup', function () { scrubbing = false; });
  calHost.addEventListener('focusin', function (e) { var dt = dayFrom(e.target); if (dt != null) showDay(dt, true); });
  calHost.addEventListener('keydown', function (e) {
    var dt = dayFrom(e.target);
    if (dt == null) return;
    if (e.key === 'Escape') { hideDay(true); return; }
    var step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    var nx = $('#cal [data-cal-day="' + Math.max(calState.startDay, Math.min(calState.endDay, dt + step)) + '"] .cal__num');
    if (nx) nx.focus();
  });
  dayPop.addEventListener('pointerenter', function () { clearTimeout(hideT); });
  dayPop.addEventListener('pointerleave', function () { if (!pinned) hideT = setTimeout(function () { hideDay(); }, 140); });
  doc.addEventListener('pointerdown', function (e) {
    if (popDay != null && !calHost.contains(e.target) && !dayPop.contains(e.target)) hideDay(true);
  });
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && popDay != null) hideDay(true); });
  addEventListener('scroll', placeDay, { passive: true });
  addEventListener('resize', placeDay);
  renderCal();

  /* ---------- crew ---------- */
  var crewList = $('#crew-list');
  if (crewList) {
    crewList.innerHTML = T.people.map(function (p) {
      var r = role(p);
      var bdg = r ? '<span class="badge ' + (p.coordinator ? 'badge--ink' : 'badge--secondary') + '">' + r + '</span>' : '';
      return '<li class="crew__row">' + avatar(p.id) +
        '<div class="crew__who"><p class="crew__name">' + esc(p.name) + bdg + '</p>' +
        '<p class="crew__meta">Flies out of <span class="code">' + esc(p.home) + '</span></p></div>' +
        (T.isLive && p.coordinator ? '' : '<div class="crew__right"><b>' + T.progress(p.id) + '</b>/' + (T.isLive ? T.live.rankableCount : T.order.length) + ' ' + (T.isLive ? 'ranked' : 'rated') + '</div>') + '</li>';
    }).join('');
  }

  /* ---------- maps ---------- */
  function dotLayer(m, parent, step, r0, r1, countries) {
    var on = {}, d0 = [];
    if (countries) {
      var byCc = {};
      countries.forEach(function (mc) {
        byCc[mc.cc] = [];
        m.dots(step, step / 2, mc.ids).forEach(function (p) { on[p[0] + ',' + p[1]] = mc.cc; });
      });
      m.dots(step, step / 2).forEach(function (p) {
        var cc = on[p[0] + ',' + p[1]], r = cc ? r1 : r0;
        var s = 'M' + (p[0] - r).toFixed(1) + ' ' + p[1].toFixed(1) + 'a' + r + ' ' + r + ' 0 1 0 ' + (2 * r) + ' 0a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0';
        (cc ? byCc[cc] : d0).push(s);
      });
      m.el('path', { 'class': 'd0', d: d0.join('') }, parent);
      countries.forEach(function (mc) {
        m.el('path', { 'class': 'd1 d1-country', 'data-dot-country': mc.cc, d: byCc[mc.cc].join('') }, parent);
      });
      return;
    }
    var d1 = [];
    m.dots(step, step / 2, TRIP_CC).forEach(function (p) { on[p[0] + ',' + p[1]] = 1; });
    m.dots(step, step / 2).forEach(function (p) {
      var k = on[p[0] + ',' + p[1]], r = k ? r1 : r0;
      var s = 'M' + (p[0] - r).toFixed(1) + ' ' + p[1].toFixed(1) + 'a' + r + ' ' + r + ' 0 1 0 ' + (2 * r) + ' 0a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0';
      (k ? d1 : d0).push(s);
    });
    m.el('path', { 'class': 'd0', d: d0.join('') }, parent);
    m.el('path', { 'class': 'd1', d: d1.join('') }, parent);
  }
  function marker(m, g, c, x, y) {
    var el = m.el;
    el('circle', { 'class': 'hl', cx: x, cy: y, r: 9 }, g);
    if (c.state === 'fixed') el('circle', { 'class': 'fixed-ring', cx: x, cy: y, r: 9.5 }, g);
    if (T.isSuggested(c)) el('circle', { 'class': 'ring', cx: x, cy: y, r: 5.5 }, g);
    else el('circle', { 'class': 'pt', cx: x, cy: y, r: 5 }, g);
  }
  function tspan(m, parent, cls, text) { var t = m.el('tspan', cls ? { 'class': cls } : null, parent); t.textContent = text; return t; }

  var SIDE = { TYO: 'r', SEL: 'r', PEK: 'r', CKG: 'r', SZX: 'l', HKG: 'r' };
  var SUB = { must: 'Must-visit', accepted: 'In plan' };
  var MAP_COUNTRIES = T.isLive ? T.countries.filter(function (co) { return co.num; }).map(function (co) {
    return { cc: co.cc, name: co.name, ids: [co.num] };
  }) : [
    { cc: 'JP', name: 'Japan', ids: [392] },
    { cc: 'KR', name: 'South Korea', ids: [410] },
    { cc: 'CN', name: 'China', ids: [156, 344] }
  ];

  /* live cities: put the label on the left when another city sits just to the right of this one */
  function liveLeft(id, p, P) {
    return T.order.some(function (o) {
      if (o === id) return false;
      var dx = P[o].x - p.x, dy = Math.abs(P[o].y - p.y);
      return dx > 0 && dx < 130 && dy < 26;
    });
  }
  function drawMain(m) {
    var el = m.el, svg = m.svg, w = m.w, h = m.h;
    svg.setAttribute('class', 'map');
    m.fit(T.order, { t: Math.round(h * 0.19), r: Math.max(120, Math.round(w * 0.24)), b: Math.round(h * 0.19), l: Math.max(138, Math.round(w * 0.15)) });
    el('path', { 'class': 'grat', d: m.graticule(10) }, svg);
    dotLayer(m, el('g', null, svg), 7, 1.2, 1.5, MAP_COUNTRIES);

    /* interactive trip country hit areas: hover highlights country, click jumps to that country's section */
    var countryLayer = el('g', { 'class': 'map-countries' }, svg);
    MAP_COUNTRIES.forEach(function (mc) {
      var co = T.countries.filter(function (x) { return x.cc === mc.cc; })[0];
      var cnt = co ? co.cities.length : 0;
      var lbl = mc.name + ', ' + cnt + (cnt === 1 ? ' city' : ' cities');
      var d = m.countries(mc.ids);
      if (!d) return;
      el('path', {
        'class': 'country-hit',
        'data-map-country': mc.cc,
        d: d,
        tabindex: '0',
        role: 'button',
        'aria-label': 'Jump to ' + lbl,
        'data-tip': lbl + '. Click to jump'
      }, countryLayer);
    });

    /* degree labels read from the projection */
    for (var lo = 70; lo <= 170; lo += 10) {
      var a = m.at(lo, 30);
      if (a.x > 56 && a.x < w - 56) { var t = el('text', { x: a.x, y: h - 16, 'text-anchor': 'middle', 'class': 'deg halo' }, svg); t.textContent = lo + '°E'; }
    }
    for (var la = 0; la <= 70; la += 10) {
      var b = m.at(120, la);
      if (b.y > 44 && b.y < h - 48) { var u = el('text', { x: 18, y: b.y + 4, 'class': 'deg halo' }, svg); u.textContent = la + '°N'; }
    }

    /* scale bar, measured from the projection */
    var km = 500, px = km / m.kmPer(1), sx = w - 28 - px, sy = h - 46;
    var sc = el('g', { 'class': 'scale', transform: 'translate(' + sx.toFixed(1) + ',' + sy + ')' }, svg);
    el('line', { x1: 0, y1: 0, x2: px, y2: 0 }, sc);
    el('line', { x1: 0, y1: -4, x2: 0, y2: 4 }, sc);
    el('line', { x1: px, y1: -4, x2: px, y2: 4 }, sc);
    var st = el('text', { x: px / 2, y: -10, 'text-anchor': 'middle', 'class': 'halo' }, sc); st.textContent = km + ' km';

    /* origin: an edge marker pointing along the great circle towards Ottawa; no path drawn */
    var o = T.origin;
    if (o && o.lng) {
    var ang = m.bearingTo(o.lng, o.lat) * Math.PI / 180, dx = Math.cos(ang), dy = -Math.sin(ang);
    var cx = w / 2, cy = h / 2, ins = 38, tt = Infinity;
    if (dx > 0) tt = Math.min(tt, (w - ins - cx) / dx); if (dx < 0) tt = Math.min(tt, (ins - cx) / dx);
    if (dy > 0) tt = Math.min(tt, (h - ins - cy) / dy); if (dy < 0) tt = Math.min(tt, (ins - cy) / dy);
    var ox = cx + dx * tt, oy = cy + dy * tt, deg = Math.atan2(dy, dx) * 180 / Math.PI, toLeft = ox > w * 0.7;
    var og = el('g', { transform: 'translate(' + ox.toFixed(1) + ',' + oy.toFixed(1) + ')' }, svg);
    el('path', { d: 'M8 0L-6 -6L-3 0L-6 6Z', 'class': 'origin', transform: 'rotate(' + deg.toFixed(1) + ')' }, og);
    var o1 = el('text', { x: toLeft ? -16 : 16, y: 0, 'text-anchor': toLeft ? 'end' : 'start', 'class': 'sub halo' }, og);
    tspan(m, o1, null, 'Flies out of '); tspan(m, o1, 'cd', o.code);
    }

    /* cities. Shenzhen and Hong Kong sit about 30 km apart, closer than two markers can be drawn, so both are
       nudged a few pixels apart (Shenzhen up and left, Hong Kong down and right). No line joins them: no route exists yet. */
    var P = {};
    T.order.forEach(function (id) { P[id] = m.pos(id); });
    if (P.SZX && P.HKG && !T.isLive) {
      var mid = { x: (P.SZX.x + P.HKG.x) / 2, y: (P.SZX.y + P.HKG.y) / 2 };
      P.SZX = { x: mid.x - 7, y: mid.y - 9 };
      P.HKG = { x: mid.x + 6, y: mid.y + 8 };
    }
    if (T.isLive) {
      /* live cities can sit closer than two markers can be drawn: push any pair under 20 px apart */
      for (var pass = 0; pass < 3; pass++) {
        T.order.forEach(function (a, ai) {
          T.order.forEach(function (b, bi) {
            if (bi <= ai) return;
            var vx = P[b].x - P[a].x, vy = P[b].y - P[a].y, dd = Math.sqrt(vx * vx + vy * vy);
            if (dd >= 20) return;
            if (dd < 0.5) { vx = 1; vy = 1; dd = 1.4; }
            var push = (20 - dd) / 2, ux = vx / dd, uy = vy / dd;
            P[a] = { x: P[a].x - ux * push, y: P[a].y - uy * push };
            P[b] = { x: P[b].x + ux * push, y: P[b].y + uy * push };
          });
        });
      }
    }

    var layer = el('g', null, svg);
    T.order.forEach(function (id) {
      var c = T.city(id), p = P[id], sug = T.isSuggested(c), fixed = c.state === 'fixed';
      var g = el('g', { 'data-city': id }, layer);
      marker(m, g, c, p.x, p.y);
      var left = T.isLive ? liveLeft(id, p, P) : SIDE[id] === 'l', gap = fixed ? 17 : 13, x = p.x + (left ? -gap : gap), anc = left ? 'end' : 'start';
      var nm = el('text', { x: x, y: p.y - 2, 'text-anchor': anc, 'class': 'nm halo' }, g); nm.textContent = c.name;
      if (fixed) {
        var tag = el('g', { 'class': 'tag' }, g);
        el('rect', { x: x - 1, y: p.y + 7, width: 180, height: 22, rx: 5 }, tag);
        var tt2 = el('text', { x: x + 7, y: p.y + 22 }, tag);
        tspan(m, tt2, 'cd', c.code); tspan(m, tt2, null, T.stateLabel(c)).setAttribute('dx', '8');
      } else {
        var sub = el('text', { x: x, y: p.y + 14, 'text-anchor': anc, 'class': 'sub halo' + (sug ? ' acc' : '') }, g);
        tspan(m, sub, 'cd', c.code); tspan(m, sub, null, (sug ? T.stateLabel(c) : SUB[c.state])).setAttribute('dx', '7');
      }
    });
  }
  function fitTags(root) {
    $$('.tag', root).forEach(function (t) {
      var tx = t.querySelector('text'), r = t.querySelector('rect');
      try { var bb = tx.getBBox(); if (bb.width) r.setAttribute('width', Math.ceil(bb.width + 16)); } catch (e) { /* not rendered yet */ }
    });
  }

  /* Tailored postcard map crops so inland Chongqing, coastal Shenzhen, and maritime Hong Kong each read distinctly */
  var CROP_CFG = {
    TYO: { span: 14.5, tx: 0.58, ty: 0.46, lat: 35 },
    SEL: { span: 13.5, tx: 0.56, ty: 0.45, lat: 35 },
    PEK: { span: 16.5, tx: 0.54, ty: 0.45, lat: 40 },
    CKG: { span: 26.5, tx: 0.35, ty: 0.43, lat: 30 },
    SZX: { span: 8.8,  tx: 0.56, ty: 0.43, lat: 20 },
    HKG: { span: 15.0, tx: 0.50, ty: 0.39, lat: 20 }
  };

  function drawCrop(m, id) {
    var c = T.city(id), cfg = CROP_CFG[id] || { span: 16, tx: 0.58, ty: 0.44, lat: 30 };
    var el = m.el, svg = m.svg, w = m.w, h = m.h;
    svg.setAttribute('class', 'map');
    var k = w / (cfg.span * Math.PI / 180);
    m.proj = d3.geoMercator().center([c.lng, c.lat]).scale(k).translate([w * cfg.tx, h * cfg.ty]).clipExtent([[-4, -4], [w + 4, h + 4]]);
    m.path = d3.geoPath(m.proj);

    el('path', { 'class': 'grat', d: m.graticule(5) }, svg);
    dotLayer(m, el('g', null, svg), 5.5, 1.15, 1.48);
    el('path', { 'class': 'coast', d: m.coast() }, svg);
    el('path', { 'class': 'bdr', d: m.borders() }, svg);

    /* quiet latitude reference tick away from stamp and title */
    var pl = m.at(c.lng, cfg.lat);
    if (pl.y > 22 && pl.y < h - 56) {
      var dl = el('text', { x: 12, y: pl.y - 4, 'class': 'deg deg--sm halo' }, svg);
      dl.textContent = cfg.lat + '°N';
    }

    var p = m.pos(id);
    var refs = el('g', null, svg);
    T.order.forEach(function (oid) {
      if (oid === id) return;
      /* on Chongqing's wide regional crop, skip SZX so SZX+HKG don't double-plot on one spot */
      if (id === 'CKG' && oid === 'SZX') return;
      var q = m.pos(oid);
      /* nudge close SZX/HKG pair apart so neighboring dot and code stay distinct */
      if (id === 'SZX' && oid === 'HKG') { q = { x: Math.max(q.x, p.x + 12), y: Math.max(q.y, p.y + 13) }; }
      if (id === 'HKG' && oid === 'SZX') { q = { x: Math.min(q.x, p.x - 12), y: Math.min(q.y, p.y - 13) }; }
      if (q.x < 22 || q.x > w - 26 || q.y < 18 || q.y > h - 20) return;
      /* keep clear of top-right stamp and bottom-left city display title */
      if (q.x > w - 82 && q.y < 64) return;
      if (q.x < w * 0.56 && q.y > h - 52) return;
      el('circle', { 'class': 'pt-ref', cx: q.x, cy: q.y, r: 2.8 }, refs);
      var left = (id === 'HKG' && oid === 'SZX') || q.x > w - 58;
      var lb = el('text', { x: q.x + (left ? -6 : 6), y: q.y + 3.5, 'text-anchor': left ? 'end' : 'start', 'class': 'ref-cd halo' }, refs);
      lb.textContent = oid;
    });

    marker(m, el('g', null, svg), c, p.x, p.y);
  }

  var mapHost = $('#map');
  LMap.mount(mapHost, function (m) { drawMain(m); setTimeout(function () { fitTags(mapHost); }, 0); });
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(function () { fitTags(mapHost); });
  $$('.pc__map').forEach(function (hst) { LMap.mount(hst, function (m) { drawCrop(m, hst.getAttribute('data-crop')); }); });

  /* ---------- toast and demo navigation ---------- */
  var toastT = 0;
  function toast(msg, ic) {
    var t = $('#toast');
    t.innerHTML = icon(ic || 'check') + '<span></span>';
    t.lastChild.textContent = msg;
    t.classList.add('is-open');
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.classList.remove('is-open'); }, 3200);
  }
  function openCityPage(id) {
    var c = T.city(id);
    Float.close(false);
    if (T.isLive && window.LAYOVER_URLS && window.LAYOVER_URLS.cityBase) { location.href = window.LAYOVER_URLS.cityBase + encodeURIComponent(c.code); return; }
    if (T.isLive) {
      if (rankOpen()) { goRank(); return; }
      /* No Rank page past the rank stage: the city's own page (prices) is the place to go. */
      location.href = '/trips/' + encodeURIComponent(T.live.tripId) + '/cities/' + encodeURIComponent(c.destId);
      return;
    }
    toast('Not in this mockup: ' + c.name + ' city page (who suggested it, group answers, nights in routes, travel time, and cost to keep it)', 'info');
  }

  /* Rate buttons (both in List view and on unrated Postcards) stop propagation so postcard click never hijacks them */
  doc.addEventListener('click', function (e) {
    var rankGo = e.target.closest('[data-rank-go]');
    if (rankGo && !rankOpen()) { e.preventDefault(); return; }
    if (rankGo) {
      e.preventDefault();
      e.stopPropagation();
      goRank();
      return;
    }
    var rateBtn = e.target.closest('[data-rate]');
    if (rateBtn) {
      e.preventDefault();
      e.stopPropagation();
      var rc = T.city(rateBtn.getAttribute('data-rate'));
      Float.close(false);
      toast('Not in this mockup: rating ' + rc.name + ' (Love it, Sure, or Pass)', 'info');
      return;
    }
    var cityLink = e.target.closest('[data-city-open]');
    if (cityLink) {
      e.preventDefault();
      e.stopPropagation();
      openCityPage(cityLink.getAttribute('data-city-open'));
      return;
    }
    var pc = e.target.closest('[data-pc]');
    if (pc && !e.target.closest('button, a, .split-bar')) {
      openCityPage(pc.getAttribute('data-pc'));
      return;
    }
    var a = e.target.closest('[data-demo]');
    if (!a) return;
    e.preventDefault();
    if (T.isLive && a.getAttribute('data-demo') === 'suggesting a city') { openSuggestMenu(a); return; }
    Float.close(false);
    toast('Not in this mockup: ' + a.getAttribute('data-demo'), 'info');
  });

  /* ---------- live writes: suggest a city (menus reuse the .menu look) ---------- */
  function postJson(url, body) {
    return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.'); return j; }); });
  }
  function floatMenu(id, label) {
    var el = $('#' + id);
    if (!el) { el = doc.createElement('div'); el.className = 'menu'; el.id = id; el.setAttribute('role', 'menu'); el.hidden = true; doc.body.appendChild(el); }
    el.setAttribute('aria-label', label);
    return el;
  }
  function openSuggestMenu(trigger) {
    var el = floatMenu('suggest-menu', 'Suggest a city'), timer = 0;
    el.innerHTML = '<div class="menu__label" role="presentation"><span class="menu__strong">Suggest a city</span><span>' +
      (T.live.viewerRole === 'coordinator' ? 'It joins the plan right away' : esc(T.coordinatorName()) + ' accepts suggestions') + '</span></div>' +
      '<div style="padding:4px 8px 6px"><input id="suggest-q" type="search" autocomplete="off" placeholder="Search cities" aria-label="Search cities" style="width:100%;height:36px;padding:0 10px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--card);color:var(--fg);font:inherit"></div>' +
      '<div id="suggest-results" role="presentation"></div>';
    var q = el.querySelector('#suggest-q'), out = el.querySelector('#suggest-results');
    q.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var term = q.value.trim();
        if (!term) { out.innerHTML = ''; return; }
        fetch('/api/cities?q=' + encodeURIComponent(term)).then(function (r) { if (!r.ok) throw new Error('search failed'); return r.json(); }).then(function (j) {
          out.innerHTML = (j.results || []).map(function (c) {
            return '<button type="button" class="menu__item" role="menuitem" tabindex="-1" data-cat="' + esc(c.id) + '">' + esc(c.name) + '<span style="margin-left:auto;padding-left:12px;color:var(--muted-fg);font-size:var(--t-xs)">' + esc(c.country) + '</span></button>';
          }).join('') || '<div class="menu__label" role="presentation"><span>No match</span></div>';
        }).catch(function () {
          out.innerHTML = '<div class="menu__label" role="presentation"><span>Search is unavailable. Try again.</span></div>';
        });
      }, 180);
    });
    el.onclick = function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b) return;
      b.disabled = true;
      postJson('/api/v11/trips/' + T.live.tripId + '/suggest', { catalogId: b.getAttribute('data-cat') })
        .then(function () { location.reload(); })
        .catch(function (err) { b.disabled = false; toast(err.message, 'info'); });
    };
    Float.open(trigger, el, { align: 'end', kind: 'dialog' });
    q.focus();
  }

  /* ---------- tooltips ---------- */
  var Tip = (function () {
    var tip = $('#tip'), timer = 0, owner = null, pending = null, warm = 0;
    function show(t) {
      clearTimeout(timer);
      pending = t;
      var delay = Date.now() - warm < 500 ? 0 : 320;
      timer = setTimeout(function () {
        pending = null;
        owner = t;
        tip.textContent = t.getAttribute('data-tip');
        tip.hidden = false;
        var r = t.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
        var side = t.getAttribute('data-tip-side') || 'top';
        var top = side === 'bottom' ? r.bottom + 8 : r.top - h - 8;
        if (side === 'top' && top < 70) top = r.bottom + 8;
        var left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
        tip.style.left = Math.round(left) + 'px';
        tip.style.top = Math.round(top) + 'px';
        t.setAttribute('aria-describedby', 'tip');
        requestAnimationFrame(function () { tip.classList.add('is-open'); });
      }, delay);
    }
    function hide() {
      clearTimeout(timer);
      pending = null;
      if (owner) { owner.removeAttribute('aria-describedby'); warm = Date.now(); }
      owner = null;
      tip.classList.remove('is-open');
      tip.hidden = true;
    }
    function find(n) { return n && n.closest ? n.closest('[data-tip]') : null; }
    doc.addEventListener('pointerover', function (e) { var t = find(e.target); if (t && t !== owner) show(t); });
    doc.addEventListener('pointerout', function (e) { var t = find(e.target); if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) hide(); });
    doc.addEventListener('focusin', function (e) { var t = find(e.target); if (t && t.matches(':focus-visible')) show(t); });
    doc.addEventListener('focusout', function (e) { var t = find(e.target); if (t && (t === owner || t === pending)) hide(); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && owner) hide(); });
    addEventListener('scroll', hide, { passive: true });
    return { hide: hide };
  })();

  /* ---------- floating layers: menus and the notifications popover ---------- */
  var Float = (function () {
    var cur = null;
    function items(el) { return $$('[role^="menuitem"]:not([aria-disabled="true"])', el); }
    function place() {
      if (!cur) return;
      var r = cur.trigger.getBoundingClientRect(), el = cur.el, w = el.offsetWidth, h = el.offsetHeight;
      var left = cur.align === 'end' ? r.right - w : cur.align === 'center' ? r.left + r.width / 2 - w / 2 : r.left;
      left = Math.max(8, Math.min(left, innerWidth - w - 8));
      var top = r.bottom + 8, up = false;
      if (top + h > innerHeight - 8 && r.top - h - 8 > 8) { top = r.top - h - 8; up = true; }
      el.style.left = Math.round(left) + 'px';
      el.style.top = Math.round(top) + 'px';
      el.style.setProperty('--origin', (up ? 'bottom ' : 'top ') + (cur.align === 'end' ? 'right' : cur.align === 'center' ? 'center' : 'left'));
    }
    function open(trigger, el, opts) {
      opts = opts || {};
      if (cur && cur.el === el && cur.trigger === trigger) { close(true); return; }
      if (cur) close(false, true);
      cur = { trigger: trigger, el: el, align: opts.align || 'start', kind: opts.kind || 'menu' };
      el.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      place();
      requestAnimationFrame(function () { el.classList.add('is-open'); });
      Tip.hide();
      if (cur.kind === 'menu') {
        var list = items(el), f = opts.focus === 'last' ? list[list.length - 1] : list[0];
        if (f) f.focus();
      } else {
        var first = el.querySelector('button, a[href]');
        if (first) first.focus();
      }
    }
    function close(returnFocus, now) {
      if (!cur) return;
      var c = cur;
      cur = null;
      c.trigger.setAttribute('aria-expanded', 'false');
      c.el.classList.remove('is-open');
      if (now) c.el.hidden = true;
      else setTimeout(function () { if (!cur || cur.el !== c.el) c.el.hidden = true; }, 170);
      if (returnFocus) c.trigger.focus();
    }
    doc.addEventListener('pointerdown', function (e) {
      if (cur && !cur.el.contains(e.target) && !cur.trigger.contains(e.target)) close(false);
    });
    doc.addEventListener('keydown', function (e) {
      if (!cur) return;
      if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
      if (!cur.el.contains(doc.activeElement)) return;
      if (cur.kind === 'menu') {
        var list = items(cur.el), i = list.indexOf(doc.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
        else if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
        else if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
        else if (e.key === 'Tab') { close(true); }
      } else if (e.key === 'Tab') {
        var f = $$('button, a[href]', cur.el);
        if (e.shiftKey && doc.activeElement === f[0]) { e.preventDefault(); close(true); }
        else if (!e.shiftKey && doc.activeElement === f[f.length - 1]) { close(true); }
      }
    });
    addEventListener('scroll', place, { passive: true });
    addEventListener('resize', place);
    function wire(trigger, el, opts) {
      trigger.addEventListener('click', function () { open(trigger, el, opts); });
      if ((opts && opts.kind) !== 'dialog') {
        trigger.addEventListener('keydown', function (e) {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          if (!cur || cur.el !== el) open(trigger, el, { align: opts && opts.align, focus: e.key === 'ArrowUp' ? 'last' : 'first' });
        });
      }
    }
    return { open: open, close: close, wire: wire, current: function () { return cur; } };
  })();

  /* trip switcher */
  $('#trip-menu').innerHTML =
    '<div class="menu__label" role="presentation">Your trips</div>' +
    '<a class="menu__item menu__item--trip" role="menuitemradio" aria-checked="true" tabindex="-1" href="#overview">' + icon('map') +
    '<span>' + esc(T.name) + '<small>' + (T.isLive && !T.startISO ? 'Dates open' : T.range() + ', ' + T.year) + '</small></span>' + icon('check', 'menu__check') + '</a>' +
    T.otherTrips.map(function (t) {
      return '<a class="menu__item menu__item--trip" role="menuitemradio" aria-checked="false" tabindex="-1" href="' + (t.href || '#trip') + '"' + (t.href ? '' : ' data-demo="' + esc(t.name) + '"') + '>' + icon('map') +
        '<span>' + esc(t.name) + '<small>' + esc(t.when) + '</small></span></a>';
    }).join('') +
    '<div class="menu__sep" role="separator"></div>' +
    '<a class="menu__item" role="menuitem" tabindex="-1" href="' + LURL('home', 'home.html') + '">' + icon('grid') + 'All trips</a>';
  Float.wire($('#trip-btn'), $('#trip-menu'), { align: 'start' });
  $('#trip-menu').addEventListener('click', function (e) {
    var a = e.target.closest('a[href="#overview"]');
    if (a) { e.preventDefault(); Float.close(true); sweepTo('overview'); }
  });

  /* account */
  Float.wire($('#me-btn'), $('#me-menu'), { align: 'end' });

  /* notifications */
  function renderNotes() {
    $('#notes').innerHTML = !T.notifications.length ? '<li class="note-empty">No price changes yet</li>' : T.notifications.map(function (n, i) {
      return '<li><a class="note' + (n.unread ? ' is-unread' : '') + '" href="#city-' + n.city + '" data-note="' + i + '">' +
        avatar(n.who) + '<span><span class="note__text">' + (n.unread ? '<span class="sr">New: </span>' : '') + esc(n.text) + '</span>' +
        '<span class="note__when">' + esc(n.when) + '</span></span><span class="note__dot" aria-hidden="true"></span></a></li>';
    }).join('');
    var unread = T.notifications.filter(function (n) { return n.unread; }).length;
    $('#bell-btn .icon-btn__dot').hidden = !unread;
    $('#bell-btn').setAttribute('aria-label', unread ? 'Notifications, ' + unread + ' new' : 'Notifications');
    $('#mark-read').hidden = !unread;
  }
  renderNotes();
  Float.wire($('#bell-btn'), $('#bell-pop'), { align: 'end', kind: 'dialog' });
  $('#mark-read').addEventListener('click', function () {
    T.notifications.forEach(function (n) { n.unread = false; });
    renderNotes();
    var first = $('#notes a');
    if (first) first.focus();
  });
  $('#notes').addEventListener('click', function (e) {
    var a = e.target.closest('[data-note]');
    if (!a) return;
    e.preventDefault();
    var n = T.notifications[+a.getAttribute('data-note')];
    n.unread = false;
    renderNotes();
    Float.close(false);
    goToRow(n.city);
  });

  /* ---------- views: Overview (100vh) | Cities (+ Dates, How it works) ---------- */
  var nav = $('#nav'), spyLinks = $$('[data-spy]'), overviewSec = $('#overview'), citiesView = $('#view-cities'), footerEl = $('#page-footer');
  function setView(view, opts) {
    var isCities = view === 'cities';
    if (isCities && !overviewSec.hidden && typeof selectTab === 'function') selectTab($('#tab-cards'));
    overviewSec.hidden = isCities;
    citiesView.hidden = !isCities;
    if (footerEl) footerEl.hidden = !isCities;
    spyLinks.forEach(function (a) {
      var on = a.getAttribute('data-spy') === (isCities ? 'cities' : 'overview');
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
    });
    window.dispatchEvent(new Event('resize'));
    if (!opts || opts.scroll !== false) window.scrollTo({ top: 0, behavior: 'auto' });
    nav.classList.toggle('is-scrolled', scrollY > 8);
  }
  spyLinks.forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      sweepTo(a.getAttribute('data-spy'));
    });
  });

  /* whole-screen sweep between the two views: the current view slides out one way, the next one sweeps in from the other side.
     Overview to Cities travels left (forward), Cities to Overview travels right (back). The nav stays put. */
  var sweeping = false;
  function currentView() { return overviewSec.hidden ? 'cities' : 'overview'; }
  function sweepTo(view, then) {
    if (sweeping) return;
    var from = currentView();
    if (from === view) { if (then) then(); return; }
    var outEl = from === 'cities' ? citiesView : overviewSec, inEl = view === 'cities' ? citiesView : overviewSec;
    if (reduce || !outEl.animate) { setView(view, { scroll: !then }); if (then) then(); return; }
    sweeping = true;
    Tip.hide(); Float.close(false); hideDay(true);
    var dir = view === 'cities' ? 1 : -1;
    var out = outEl.animate([
      { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      { transform: 'translate3d(' + (-dir * 18) + 'vw, 0, 0)', opacity: 0 }
    ], { duration: 280, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' });
    out.onfinish = function () {
      setView(view, { scroll: !then });
      out.cancel();
      var frames = [
        { transform: 'translate3d(' + (dir * 22) + 'vw, 0, 0)', opacity: 0 },
        { transform: 'translate3d(0, 0, 0)', opacity: 1 }
      ], timing = { duration: 620, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' };
      var inn = inEl.animate(frames, timing);
      if (view === 'cities' && footerEl) footerEl.animate(frames, timing);
      inn.onfinish = inn.oncancel = function () { sweeping = false; };
      if (then) setTimeout(then, 220);
    };
  }
  /* Trip page to Rank: the current view sweeps out the same way as Overview to Cities, then the Rank page sweeps in
     (rank.js reads the flag and plays the matching sweep-in). */
  function goRank() {
    var href = rankHref(), cur = currentView() === 'cities' ? citiesView : overviewSec;
    if (sweeping) return;
    if (reduce || !cur.animate) { location.href = href; return; }
    sweeping = true;
    Tip.hide(); Float.close(false); hideDay(true);
    try { sessionStorage.setItem('layover-sweep-in', '1'); } catch (_) {}
    var out = cur.animate([
      { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      { transform: 'translate3d(-18vw, 0, 0)', opacity: 0 }
    ], { duration: 280, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' });
    out.onfinish = function () { location.href = href; };
  }
  addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
  var howLink = $('.stage__link');
  if (howLink) {
    howLink.addEventListener('click', function (e) {
      e.preventDefault();
      sweepTo('cities', function () { scrollToEl($('#how'), 96); });
    });
  }

  /* ---------- rows: show, flash, menus ---------- */
  function scrollToEl(el, offset) {
    var y = el.getBoundingClientRect().top + scrollY - (offset || 96);
    window.scrollTo({ top: y, behavior: reduce ? 'auto' : 'smooth' });
  }
  function flash(el) { el.classList.remove('is-flash'); void el.offsetWidth; el.classList.add('is-flash'); }
  /* map clicks land on the city postcards (not the list): one city flashes its card, a country flashes all of its cards */
  function goToCards(ids) {
    sweepTo('cities', function () {
      selectTab($('#tab-cards'));
      var cards = ids.map(function (id) { return $('#pc-' + id); }).filter(Boolean);
      if (!cards.length) return;
      scrollToEl(cards[0], ids.length === 1 ? Math.round(innerHeight * 0.32) : 120);
      cards.forEach(flash);
      var a = cards[0].querySelector('.pc__open');
      if (a) a.focus({ preventScroll: true });
    });
  }
  function goToRow(id) { goToCards([id]); }
  function goToCountry(cc) {
    var co = T.countries.filter(function (x) { return x.cc === cc; })[0];
    if (co) goToCards(co.cities);
  }
  mapHost.addEventListener('click', function (e) {
    var cityG = e.target.closest('[data-city]');
    if (cityG) {
      e.stopPropagation();
      goToRow(cityG.getAttribute('data-city'));
      return;
    }
    var countryP = e.target.closest('[data-map-country]');
    if (countryP) {
      e.stopPropagation();
      goToCountry(countryP.getAttribute('data-map-country'));
    }
  });
  mapHost.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var countryP = e.target.closest('[data-map-country]');
    if (!countryP) return;
    e.preventDefault();
    goToCountry(countryP.getAttribute('data-map-country'));
  });
  function showOnMap(id) {
    sweepTo('overview', function () {
    window.scrollTo({ top: 0, behavior: 'auto' });
    $('#map-panel').focus({ preventScroll: true });
    setTimeout(function () {
      var g = $('#map [data-city="' + id + '"]');
      if (!g) return;
      g.classList.remove('is-hl'); void g.getBoundingClientRect(); g.classList.add('is-hl');
      setTimeout(function () { g.classList.remove('is-hl'); }, 2400);
    }, reduce ? 0 : 120);
    });
  }
  var rowMenu = $('#row-menu'), clist = $('#clist');
  function rowItems(id) {
    var c = T.city(id), mine = c.answers[T.viewer];
    var list = [['arrow', 'Open ' + c.name + ' page', 'open'], ['map', 'Show on map', 'map']];
    if (rankOpen()) list.push(['pencil', T.isLive ? 'Rank cities' : (mine ? 'Change your answer' : 'Rate ' + c.name), 'rate']);
    if (c.state === 'fixed') list.push(['calendar', 'See the fixed date', 'date']);
    list.push(['link', 'Copy link', 'copy']);
    return list.map(function (it) {
      return '<button type="button" class="menu__item" role="menuitem" tabindex="-1" data-act="' + it[2] + '" data-city="' + id + '">' + icon(it[0]) + it[1] + '</button>';
    }).join('');
  }
  clist.addEventListener('click', function (e) {
    var b = e.target.closest('[data-row]');
    if (!b) return;
    var id = b.getAttribute('data-row');
    if (!(Float.current() && Float.current().trigger === b)) {
      rowMenu.innerHTML = rowItems(id);
      rowMenu.setAttribute('aria-label', 'Actions for ' + T.city(id).name);
    }
    Float.open(b, rowMenu, { align: 'end' });
  });
  clist.addEventListener('keydown', function (e) {
    var b = e.target.closest('[data-row]');
    if (!b || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    var id = b.getAttribute('data-row');
    rowMenu.innerHTML = rowItems(id);
    rowMenu.setAttribute('aria-label', 'Actions for ' + T.city(id).name);
    Float.open(b, rowMenu, { align: 'end', focus: e.key === 'ArrowUp' ? 'last' : 'first' });
  });
  rowMenu.addEventListener('click', function (e) {
    var it = e.target.closest('[data-act]');
    if (!it) return;
    var id = it.getAttribute('data-city'), act = it.getAttribute('data-act'), c = T.city(id);
    if (act === 'open') { Float.close(true); openCityPage(id); }
    else if (act === 'map') { Float.close(false); showOnMap(id); }
    else if (act === 'rate') {
      if (T.isLive) { Float.close(false); goRank(); }
      else { Float.close(true); toast('Not in this mockup: rating ' + c.name + ' (Love it, Sure, or Pass)', 'info'); }
    }
    else if (act === 'date') {
      Float.close(false);
      var day = $('#day-fixed');
      scrollToEl($('#dates'));
      day.classList.remove('is-flash'); void day.offsetWidth; day.classList.add('is-flash');
    } else if (act === 'copy') {
      Float.close(true);
      var url = location.href.split('#')[0] + '#city-' + id;
      var done = function () { toast('Link to ' + c.name + ' copied'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { toast('Could not copy the link', 'info'); });
      else toast('Could not copy the link', 'info');
    }
  });

  /* ---------- tabs: List | Postcards ---------- */
  var tabs = $$('[role="tab"]');
  function selectTab(t, focus) {
    tabs.forEach(function (x) {
      var on = x === t;
      x.setAttribute('aria-selected', on ? 'true' : 'false');
      x.tabIndex = on ? 0 : -1;
      $('#' + x.getAttribute('aria-controls')).hidden = !on;
    });
    if (focus) t.focus();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { selectTab(t); });
    t.addEventListener('keydown', function (e) {
      var j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length :
        e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
      if (j < 0) return;
      e.preventDefault();
      selectTab(tabs[j], true);
    });
  });
  if (new URLSearchParams(location.search).get('view') === 'list') selectTab($('#tab-list'));

  /* ---------- mockup control: map style ---------- */
  var panel = $('#map-panel');
  panel.tabIndex = -1;
  var radios = $$('[data-seg="map-style"] [role="radio"]');
  function setStyle(v, focus) {
    panel.setAttribute('data-style', v);
    radios.forEach(function (r) {
      var on = r.getAttribute('data-value') === v;
      r.setAttribute('aria-checked', on ? 'true' : 'false');
      r.tabIndex = on ? 0 : -1;
      if (on && focus) r.focus();
    });
    var u = new URL(location.href);
    if (v === 'dark') u.searchParams.set('map', 'dark'); else u.searchParams.delete('map');
    history.replaceState(null, '', u);
  }
  radios.forEach(function (r, i) {
    r.addEventListener('click', function () { setStyle(r.getAttribute('data-value')); });
    r.addEventListener('keydown', function (e) {
      if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].indexOf(e.key) < 0) return;
      e.preventDefault();
      setStyle(radios[(i + 1) % radios.length].getAttribute('data-value'), true);
    });
  });
  if (new URLSearchParams(location.search).get('map') === 'dark') setStyle('dark');

  /* ---------- mockup control: next-step stack mode (3 countries vs 1 country) ---------- */
  var stackRadios = $$('[data-seg="stack-mode"] [role="radio"]');
  function setStackMode(v, focus) {
    buildDeck(v);
    stackRadios.forEach(function (r) {
      var on = r.getAttribute('data-value') === v;
      r.setAttribute('aria-checked', on ? 'true' : 'false');
      r.tabIndex = on ? 0 : -1;
      if (on && focus) r.focus();
    });
    var u = new URL(location.href);
    if (v === 'single') u.searchParams.set('stack', 'single'); else u.searchParams.delete('stack');
    history.replaceState(null, '', u);
  }
  stackRadios.forEach(function (r, i) {
    r.addEventListener('click', function () { setStackMode(r.getAttribute('data-value')); });
    r.addEventListener('keydown', function (e) {
      if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].indexOf(e.key) < 0) return;
      e.preventDefault();
      setStackMode(stackRadios[(i + 1) % stackRadios.length].getAttribute('data-value'), true);
    });
  });
  var sp = new URLSearchParams(location.search);
  if (sp.get('stack') === 'single') setStackMode('single');
  if (sp.get('deck')) { deckIdx = (+sp.get('deck')) % deckGroups.length; syncDeckPositions(); }
  if (sp.get('fan') === '1') nextStack.classList.add('is-fanned');

  /* ---------- mockup control: calendar bands mode ---------- */
  var calRadios = $$('[data-seg="cal-mode"] [role="radio"]');
  function setCalMode(v, focus) {
    calState.mode = v;
    renderCal();
    calRadios.forEach(function (r) {
      var on = r.getAttribute('data-value') === v;
      r.setAttribute('aria-checked', on ? 'true' : 'false');
      r.tabIndex = on ? 0 : -1;
      if (on && focus) r.focus();
    });
  }
  calRadios.forEach(function (r, i) {
    r.addEventListener('click', function () { setCalMode(r.getAttribute('data-value')); });
    r.addEventListener('keydown', function (e) {
      if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].indexOf(e.key) < 0) return;
      e.preventDefault();
      setCalMode(calRadios[(i + 1) % calRadios.length].getAttribute('data-value'), true);
    });
  });
  if (sp.get('cal') === 'open') setCalMode('open');

  /* ---------- nav: scrolled state and initial view ---------- */
  var ticking = false;
  function onScroll() {
    ticking = false;
    nav.classList.toggle('is-scrolled', scrollY > 8);
  }
  addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  var h = location.hash;
  if (sp.get('view') === 'postcards' || h === '#cities' || h === '#dates' || h === '#how' || h.indexOf('#city-') === 0 || h.indexOf('#country-') === 0) {
    setView('cities', { scroll: false });
    if (h && $(h)) scrollToEl($(h), 96);
  } else {
    setView('overview', { scroll: false });
  }
})();
