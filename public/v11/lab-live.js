/* Layover v11 "quiet" - Private Hypothesis Lab on real prices (replaces lab.js and the demo ask bar when the
   server sends window.LAYOVER_LIVE.lab). Every change is sent to /api/v11/trips/[id]/lab, where the engine
   prices it against the chosen route; this script only places what comes back. Nothing is saved. */
(function (g) {
  'use strict';
  var doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var T = g.TRIP, C = g.LChrome, LAB = g.LAYOVER_LIVE.lab;
  var esc = C.esc;

  var base = LAB.baseline;
  var cur = base;
  var diff = null;
  var note = '';
  var suggestions = LAB.suggestions;
  var busy = false;
  var mapInstance = null;
  var cityByCode = {};
  var cityByDest = {};
  LAB.cities.forEach(function (c) { cityByCode[c.code] = c; cityByDest[c.destId] = c; });

  var LEG_ICON = {
    flight: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    train: '<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>',
    bus: '<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/>'
  };
  function modeIcon(mode) { return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + (LEG_ICON[mode] || LEG_ICON.flight) + '</svg>'; }

  function unavailable() {
    var main = $('#main');
    main.innerHTML = '<section class="lab-head"><div class="lab-head__top"><a class="lab-back" href="' + g.LURL('routes', 'routes.html') + '">' + C.icon('arrowLeft') + '<span>Back to routes</span></a></div>' +
      '<h1 id="lab-title">Private Hypothesis Lab</h1>' +
      (LAB.explain ? C.emptyHTML(LAB.explain) : '<p>' + esc(LAB.message || 'The Lab is not available yet.') + '</p>') + '</section>';
    C.initChrome();
    if (LAB.explain && LAB.explain.running) {
      C.watchPricing(C.tripIdOfPage(), function (view) {
        var list = $('#pricing-cities');
        if (list) list.innerHTML = C.pricingRows(view.cities, view.flights === 'pending');
      });
    }
  }

  function removeDemoNotes() {
    var tag = $('#demo-tag');
    if (tag && tag.parentNode && tag.parentNode.parentNode) tag.parentNode.parentNode.remove();
    var foot = $('.foot__demo'); if (foot) foot.remove();
  }

  function renderHeader() {
    $('#lab-title').textContent = 'Test changes to Route ' + LAB.routeN;
    var sw = $('#route-switch');
    var html = '';
    for (var n = 1; n <= LAB.routeCount; n++) {
      var on = n === LAB.routeN;
      html += '<button type="button" role="radio" aria-checked="' + on + '" tabindex="' + (on ? 0 : -1) + '" data-route="' + n + '">Route ' + n + '</button>';
    }
    sw.innerHTML = html;
    sw.addEventListener('click', function (e) {
      var b = e.target.closest('[data-route]');
      if (!b) return;
      var n = parseInt(b.getAttribute('data-route'), 10);
      if (n !== LAB.routeN) location.href = g.LURL('lab', 'lab.html?route=') + n;
    });
  }

  function part(key) { return cur.parts.filter(function (p) { return p.key === key; })[0]; }

  function renderDelta() {
    var changed = cur !== base;
    $('#delta-dates').innerHTML = '<span>' + esc(cur.dates) + (T.year ? ', ' + T.year : '') + '</span><span class="delta-card__nights">' + cur.nights + (cur.nights === 1 ? ' night' : ' nights') + '</span>';
    var dn = $('#delta-nights');
    dn.hidden = !(changed && diff && diff.nights);
    if (!dn.hidden) dn.textContent = diff.nights;
    $('#delta-cost').innerHTML = C.costHTML(cur.price, cur.priceTiers);
    var dc = $('#delta-cost-diff');
    var bits = changed && diff ? [diff.cost, diff.travel].filter(Boolean) : [];
    dc.hidden = !bits.length;
    dc.textContent = bits.join(', ');
    dc.className = 'delta-card__cost-delta' + (diff && diff.costMinor < 0 ? ' is-save' : diff && diff.costMinor > 0 ? ' is-higher' : '');

    var est = cur.legs.filter(function (l) { return l.estimated; });
    var nl = $('#new-leg-note');
    nl.hidden = !est.length;
    if (est.length) nl.querySelector('span').textContent = est.length === 1 ? 'One leg has no saved price, so it uses a distance estimate.' : est.length + ' legs have no saved price, so they use a distance estimate.';

    var total = cur.parts.reduce(function (n, p) { return n + p.minor; }, 0) || 1;
    var map = { flights: 'bar-flights', legs: 'bar-legs', lodging: 'bar-hotels', daily: 'bar-daily' };
    cur.parts.forEach(function (p) { var el = $('#' + map[p.key]); if (el) el.style.width = (p.minor / total * 100).toFixed(1) + '%'; });
    var rows = { flights: 'bd-flights', legs: 'bd-legs', lodging: 'bd-hotels', daily: 'bd-daily' };
    cur.parts.forEach(function (p) {
      var el = $('#' + rows[p.key]);
      if (el) el.parentNode.classList.toggle('breakdown__row--tiers', !!p.tiers);
      if (el) el.innerHTML = (p.tiers ? C.tiersHTML(p.tiers) : esc(p.text)) + (p.source ? '<span style="display:block;font-size:11px;opacity:.7">' + esc(p.source) + '</span>' : '');
    });

    var extra = $('#lab-extra');
    if (!extra) {
      extra = doc.createElement('div'); extra.id = 'lab-extra'; extra.className = 'delta-card__leg-note delta-card__leg-note--stack';
      $('#new-leg-note').insertAdjacentElement('afterend', extra);
    }
    var lines = [];
    var bud = diff && changed && diff.budget ? diff.budget : cur.budget;
    if (bud) lines.push('<strong>Private to you:</strong> ' + esc(bud.text));
    cur.fx.forEach(function (f) { lines.push(esc(f)); });
    if (cur.stale) lines.push(esc(cur.stale));
    if (LAB.stillPricing.length) lines.push('Still pricing: ' + esc(LAB.stillPricing.join(', ')));
    if (cur.sources) lines.push('Prices from: ' + esc(cur.sources));
    extra.innerHTML = lines.map(function (l) { return '<span style="display:block">' + l + '</span>'; }).join('');
    extra.hidden = !lines.length;

    $('#reset-btn').disabled = !changed;
    $('#delta-status').textContent = changed ? 'Your version' : 'Original route';
  }

  function nightsRange(code) { var c = cityByCode[code]; return { min: c ? c.minNights : 1, max: c && c.maxNights ? c.maxNights : 60 }; }

  function renderStops() {
    var list = $('#stop-list');
    var inRoute = {};
    cur.stops.forEach(function (s) { inRoute[s.destId] = true; });
    $('#stops-count').textContent = cur.stops.length + ' of ' + LAB.cities.length + ' active';
    var html = [];
    cur.stops.forEach(function (s, i) {
      var meta = cityByDest[s.destId] || {};
      var city = T.city(s.code);
      var cc = city ? city.cc : '';
      var rng = nightsRange(s.code);
      var badge = meta.reason ? '<span class="badge badge--ink">' + C.icon('lock') + esc(meta.reason) + '</span>' : '';
      var remove = meta.required ? '<span class="badge badge--locked">' + C.icon('lock') + 'Locked</span>'
        : '<button class="btn btn--outline btn--sm" type="button" data-action="remove" data-city="' + esc(s.destId) + '">' + C.icon('x') + '<span>Remove</span></button>';
      var stepper = '<span class="stepper" role="group" aria-label="Nights in ' + esc(s.name) + '">' +
        '<button class="stepper__btn" type="button" data-action="nights" data-dir="-1" data-city="' + esc(s.destId) + '" aria-label="One fewer night in ' + esc(s.name) + '"' + (s.nights <= rng.min ? ' disabled' : '') + '>&minus;</button>' +
        '<button class="stepper__btn" type="button" data-action="nights" data-dir="1" data-city="' + esc(s.destId) + '" aria-label="One more night in ' + esc(s.name) + '"' + (s.nights >= rng.max ? ' disabled' : '') + '>+</button></span>';
      var mover = '<span class="mover" role="group" aria-label="Move ' + esc(s.name) + '">' +
        '<button class="stepper__btn mover__btn" type="button" data-action="move" data-dir="-1" data-index="' + i + '" data-city="' + esc(s.destId) + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move ' + esc(s.name) + ' earlier">' + C.icon('arrowUp') + '</button>' +
        '<button class="stepper__btn mover__btn" type="button" data-action="move" data-dir="1" data-index="' + i + '" data-city="' + esc(s.destId) + '"' + (i === cur.stops.length - 1 ? ' disabled' : '') + ' aria-label="Move ' + esc(s.name) + ' later">' + C.icon('arrowDown') + '</button></span>';
      html.push('<li class="stop-row" id="stop-' + esc(s.code) + '" data-city="' + esc(s.code) + '">' +
        '<span class="stop-row__num">' + (i + 1) + '</span>' + C.stamp(cc) +
        '<div class="stop-row__info"><div class="stop-row__title"><span class="stop-row__city">' + esc(s.name) + '</span><span class="stop-row__code code">' + esc(s.code) + '</span>' +
        '<span class="stop-row__nights">' + s.nights + (s.nights === 1 ? ' night' : ' nights') + '</span></div>' +
        '<div class="stop-row__meta">' + badge + '</div></div>' +
        '<div class="stop-row__actions">' + mover + stepper + remove + '</div></li>');
      var leg = cur.legs[i];
      if (leg) {
        html.push('<li class="leg-row' + (leg.estimated ? ' is-new' : '') + '" aria-label="Leg from ' + esc(s.name) + ' to ' + esc(cur.stops[i + 1].name) + ', ' + esc(leg.duration) + '">' +
          '<span class="leg-row__label">' + modeIcon(leg.mode) + '<span>' + esc(s.name) + ' to ' + esc(cur.stops[i + 1].name) + '</span><span class="leg-row__dur">' + esc(leg.duration) + '</span>' +
          '<span class="leg-row__badge"' + (leg.estimated ? '' : ' style="opacity:.7"') + '>' + esc(leg.estimated ? 'Estimate' : leg.source) + '</span></span></li>');
      }
    });
    list.innerHTML = html.join('');
    C.hydrateIcons(list);
    var cand = LAB.cities.filter(function (c) { return !inRoute[c.destId]; });
    var addRow = $('#add-row');
    addRow.hidden = !cand.length;
    addRow.innerHTML = cand.length ? '<span class="add-row__l">Not in this route</span>' + cand.map(function (c) {
      return '<button class="btn btn--outline btn--xs" type="button" data-action="add" data-city="' + esc(c.destId) + '">+ ' + esc(c.name) + '</button>';
    }).join('') : '';
  }

  function renderAsk() {
    var root = $('#lab-ask');
    if (!root) {
      root = doc.createElement('section'); root.id = 'lab-ask'; root.className = 'ai-e'; root.setAttribute('aria-label', 'Suggested changes');
      if (!LAB.askText) root.classList.add('ai-e--chips-open');
      root.innerHTML = '<p class="ai-label">Try a change</p>' +
        (LAB.askText ? '<form id="ask-form" class="ask-form" style="display:flex;gap:8px;margin-bottom:10px"><input id="ask-text" type="text" maxlength="200" autocomplete="off" aria-label="Describe a change" placeholder="Drop Beijing, or add a night in Seoul" style="flex:1;height:36px;padding:0 10px;border:1px solid var(--border);border-radius:var(--r-md);background:var(--card);color:var(--fg);font:inherit"><button class="btn btn--primary btn--sm" type="submit">Ask</button></form>' : '') +
        '<div class="ai-c__eg ai-e__eg" id="ask-chips"></div><p class="ai-copy" id="ask-note" aria-live="polite"></p>';
      var form = root.querySelector('#ask-form');
      if (form) form.addEventListener('submit', function (e) {
        e.preventDefault();
        var t = root.querySelector('#ask-text').value.trim();
        if (t && !busy) send(null, t);
      });
      var side = $('.lab-side-col'); side.insertBefore(root, side.firstChild);
      root.addEventListener('click', function (e) {
        var b = e.target.closest('[data-ask]');
        if (!b || busy) return;
        var s = suggestions[parseInt(b.getAttribute('data-ask'), 10)];
        if (s) send(s.edits);
      });
    }
    $('#ask-chips').innerHTML = suggestions.map(function (s, i) { return '<button type="button" data-ask="' + i + '">' + esc(s.label) + '</button>'; }).join('');
    $('#ask-note').textContent = note;
  }

  /* ---------- map ---------- */
  function dotLayer(m, parent, step, r0, r1) {
    var d0 = [];
    m.dots(step, step / 2).forEach(function (p) {
      var r = r0;
      d0.push('M' + (p[0] - r).toFixed(1) + ' ' + p[1].toFixed(1) + 'a' + r + ' ' + r + ' 0 1 0 ' + (2 * r) + ' 0a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0');
    });
    m.el('path', { 'class': 'd0', d: d0.join('') }, parent);
  }
  function drawMap(m) {
    var el = m.el, svg = m.svg, w = m.w, h = m.h;
    svg.textContent = '';
    svg.setAttribute('class', 'map');
    var codes = cur.stops.map(function (s) { return s.code; }).filter(function (c) { return T.cities[c]; });
    if (!codes.length) return;
    m.fit(codes, { t: Math.round(h * 0.17), r: Math.max(90, Math.round(w * 0.16)), b: Math.round(h * 0.17), l: Math.max(90, Math.round(w * 0.12)) });
    el('path', { 'class': 'grat', d: m.graticule(10) }, svg);
    dotLayer(m, el('g', null, svg), 7, 1.2, 1.5);
    var P = {};
    codes.forEach(function (c) { P[c] = m.pos(c); });
    var legs = el('g', { 'class': 'route-legs' }, svg);
    cur.legs.forEach(function (lg) {
      var a = P[lg.from], b = P[lg.to];
      if (!a || !b) return;
      var vx = b.x - a.x, vy = b.y - a.y, len = Math.hypot(vx, vy) || 1, bend = Math.min(28, len * 0.16);
      var qx = (a.x + b.x) / 2 - vy / len * bend, qy = (a.y + b.y) / 2 + vx / len * bend;
      el('path', { 'class': 'route-leg' + (lg.estimated ? ' route-leg--new' : ''), d: 'M' + a.x.toFixed(1) + ' ' + a.y.toFixed(1) + ' Q' + qx.toFixed(1) + ' ' + qy.toFixed(1) + ' ' + b.x.toFixed(1) + ' ' + b.y.toFixed(1) }, legs);
    });
    var layer = el('g', null, svg);
    cur.stops.forEach(function (s, si) {
      var p = P[s.code]; if (!p) return;
      var end = si === 0 ? ' pt--start' : si === cur.stops.length - 1 ? ' pt--finish' : '';
      var meta = cityByDest[s.destId] || {};
      var cg = el('g', { 'data-city': s.code }, layer);
      if (meta.reason && /^Fixed/.test(meta.reason)) el('circle', { 'class': 'fixed-ring', cx: p.x, cy: p.y, r: 9.5 }, cg);
      else if (meta.required) el('circle', { 'class': 'must-ring', cx: p.x, cy: p.y, r: 8.5 }, cg);
      el('circle', { 'class': 'pt' + end, cx: p.x, cy: p.y, r: end ? 6 : 5 }, cg);
      var nm = el('text', { x: p.x + 12, y: p.y - 2, 'class': 'nm halo' }, cg); nm.textContent = s.name;
      var sub = el('text', { x: p.x + 12, y: p.y + 14, 'class': 'sub halo' }, cg); sub.textContent = s.code + ' ' + s.nights + ' nights';
    });
  }

  function renderAll() {
    renderDelta(); renderStops(); renderAsk();
    if (mapInstance) drawMap(mapInstance);
  }

  /* ---------- talking to the server ---------- */
  function send(edits, text) {
    busy = true;
    $('#delta-card').setAttribute('aria-busy', 'true');
    fetch('/api/v11/trips/' + encodeURIComponent(T.live.tripId) + '/lab', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ routeId: base.id, routeN: LAB.routeN, stops: cur.stops.map(function (s) { return { cityId: s.destId, nights: s.nights }; }), edits: edits || undefined, text: text || undefined })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, json: j }; }); })
      .then(function (res) {
        busy = false; $('#delta-card').removeAttribute('aria-busy');
        if (!res.ok) { C.toast(res.json.error || 'That change could not be priced.', 'info'); return; }
        var o = res.json;
        if (!o.ok) { C.toast(o.reasons[0] || 'That change does not fit the dates.', 'info'); return; }
        cur = o.evaluation; diff = o.diff; suggestions = o.suggestions; note = o.note || '';
        renderAll();
      })
      .catch(function () { busy = false; $('#delta-card').removeAttribute('aria-busy'); C.toast('That change could not be priced. Try again.', 'info'); });
  }

  function bind() {
    $('#stop-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b || busy) return;
      var act = b.getAttribute('data-action'), id = b.getAttribute('data-city');
      if (act === 'remove') send([{ type: 'remove', cityId: id }]);
      else if (act === 'nights') {
        var s = cur.stops.filter(function (x) { return x.destId === id; })[0];
        send([{ type: 'nights', cityId: id, nights: s.nights + parseInt(b.getAttribute('data-dir'), 10) }]);
      } else if (act === 'move') send([{ type: 'move', cityId: id, toIndex: parseInt(b.getAttribute('data-index'), 10) + parseInt(b.getAttribute('data-dir'), 10) }]);
    });
    $('#add-row').addEventListener('click', function (e) {
      var b = e.target.closest('[data-action="add"]');
      if (b && !busy) send([{ type: 'add', cityId: b.getAttribute('data-city') }]);
    });
    $('#reset-btn').addEventListener('click', function () {
      cur = base; diff = null; note = ''; suggestions = LAB.suggestions;
      renderAll(); C.toast('Reset to the original route.');
    });
    $('#map').addEventListener('click', function (e) {
      var cg = e.target.closest('[data-city]'); if (!cg) return;
      var row = $('#stop-' + cg.getAttribute('data-city')); if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  /* ---------- init ---------- */
  if (LAB.state !== 'ready' || !base) { unavailable(); removeDemoNotes(); return; }
  C.initChrome();
  removeDemoNotes();
  renderHeader();
  bind();
  LMap.mount($('#map'), function (m) { mapInstance = m; drawMap(m); });
  if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(function () { if (mapInstance) drawMap(mapInstance); });
  renderAll();
})(window);
