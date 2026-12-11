/* Layover v11 "quiet" - Stage 3: Routes Comparison (routes.html) */
(function (g) {
  'use strict';
  var doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };

  var ROUTES = [
    {
      id: 1,
      badge: 'Best overall match',
      badgeClass: 'badge--ink',
      stops: [
        { code: 'TYO', nights: 5 },
        { code: 'SEL', nights: 4 },
        { code: 'PEK', nights: 5 },
        { code: 'HKG', nights: 4 }
      ],
      nights: 18,
      price: '$2,450 to $2,780 est. per person',
      topCities: '4 of 4',
      budgetNote: null
    },
    {
      id: 2,
      badge: 'Most cities',
      badgeClass: 'badge--secondary',
      stops: [
        { code: 'TYO', nights: 4 },
        { code: 'SEL', nights: 4 },
        { code: 'PEK', nights: 3 },
        { code: 'CKG', nights: 3 },
        { code: 'HKG', nights: 4 }
      ],
      nights: 18,
      price: '$2,790 to $3,140 est. per person',
      topCities: '4 of 4',
      budgetNote: 'Above your $2,800 budget by about $160'
    },
    {
      id: 3,
      badge: 'Lowest travel time',
      badgeClass: 'badge--secondary',
      stops: [
        { code: 'TYO', nights: 7 },
        { code: 'PEK', nights: 7 },
        { code: 'HKG', nights: 4 }
      ],
      nights: 18,
      price: '$2,180 to $2,460 est. per person',
      topCities: '3 of 4',
      budgetNote: null
    }
  ];

  var LEGS = { 'TYO-SEL': '2h 30m', 'SEL-PEK': '2h 10m', 'PEK-CKG': '2h 45m', 'CKG-HKG': '7h 10m', 'PEK-HKG': '3h 30m', 'TYO-PEK': '3h 55m' };
  function legDur(a, b) { return LEGS[a + '-' + b] || LEGS[b + '-' + a] || ''; }

  var LABEL_OFFSETS = {
    TYO: { dx: 9, dy: 4, anchor: 'start' },
    SEL: { dx: 8, dy: -8, anchor: 'start' },
    PEK: { dx: -9, dy: -8, anchor: 'end' },
    CKG: { dx: -9, dy: 4, anchor: 'end' },
    HKG: { dx: 9, dy: 6, anchor: 'start' }
  };

  var BASE_VOTERS = ['M', 'A'];
  var pickedRouteId = null;

  function renderCards() {
    var grid = $('#routes-grid');
    if (!grid) return;

    grid.innerHTML = ROUTES.map(function (r) {
      var seqHTML = r.stops.map(function (s, idx) {
        var next = r.stops[idx + 1];
        var dur = next ? '<span class="rt-dur" aria-hidden="true">' + legDur(s.code, next.code) + '</span>' : '';
        return '<li class="rt-stop' + (next ? ' has-next' : '') + '"' +
          (next ? ' aria-label="' + s.code + ', ' + s.nights + ' nights, then ' + legDur(s.code, next.code) + ' to ' + next.code + '"' : '') + '>' +
          dur + '<span class="rt-dot" aria-hidden="true"></span>' +
          '<span class="code">' + LChrome.esc(s.code) + '</span>' +
          '<span class="rt-nights">' + s.nights + ' nights</span></li>';
      }).join('');

      var mapLabel = 'Schematic route map for Route ' + r.id + ': ' +
        r.stops.map(function (s) { return s.code; }).join(' to ');

      var budgetHTML = r.budgetNote
        ? '<div class="route-budget" role="note">' +
            LChrome.icon('eyeOff') +
            '<div><span class="route-budget__tag">Private to you</span>' +
            '<span>' + LChrome.esc(r.budgetNote) + '</span></div>' +
          '</div>'
        : '';

      return '<li class="route-card" data-route-card="' + r.id + '">' +
        '<div class="route-card__top">' +
          '<span class="route-card__num">Route ' + r.id + '</span>' +
          '<span class="badge ' + r.badgeClass + '">' + LChrome.esc(r.badge) + '</span>' +
        '</div>' +
        '<ol class="rt" style="--n:' + r.stops.length + '" aria-label="Route ' + r.id + ' stops in order">' + seqHTML + '</ol>' +
        '<div class="route-map" id="route-map-' + r.id + '" data-label="' + LChrome.esc(mapLabel) + '"></div>' +
        '<dl class="route-facts">' +
          '<div class="route-facts__row"><dt class="route-facts__k">Duration</dt><dd class="route-facts__v">' + r.nights + ' nights</dd></div>' +
          '<div class="route-facts__row"><dt class="route-facts__k">Estimated cost</dt><dd class="route-facts__v">' + LChrome.esc(r.price) + '</dd></div>' +
          '<div class="route-facts__row"><dt class="route-facts__k">Your top cities</dt><dd class="route-facts__v">' + LChrome.esc(r.topCities) + '</dd></div>' +
        '</dl>' +
        budgetHTML +
        '<div class="route-card__actions">' +
          '<a class="btn btn--outline btn--sm" href="' + g.LURL('lab', 'lab.html?route=') + r.id + '">Try changes</a>' +
          '<button type="button" class="btn btn--outline btn--sm" data-pick="' + r.id + '" aria-pressed="false">Pick this route</button>' +
        '</div>' +
      '</li>';
    }).join('');
  }

  function mountMaps() {
    ROUTES.forEach(function (r) {
      var host = $('#route-map-' + r.id);
      if (!host || !g.LMap) return;

      LMap.mount(host, function (m) {
        m.fit(['TYO', 'SEL', 'PEK', 'CKG', 'HKG'], { t: 24, r: 36, b: 24, l: 36 });

        var root = m.el('g', { 'class': 'map' }, m.svg);

        m.el('path', { d: m.graticule(10), 'class': 'grat' }, root);

        var dotsG = m.el('g', null, root);
        m.dots(6, 3).forEach(function (pt) {
          m.el('circle', { cx: pt[0], cy: pt[1], r: 1, 'class': 'd0' }, dotsG);
        });

        m.el('path', { d: m.coast(), 'class': 'coast' }, root);
        m.el('path', { d: m.borders(), 'class': 'bdr' }, root);

        var legsG = m.el('g', null, root);
        for (var i = 0; i < r.stops.length - 1; i++) {
          var a = m.pos(r.stops[i].code);
          var b = m.pos(r.stops[i + 1].code);
          var dx = b.x - a.x;
          var dy = b.y - a.y;
          var len = Math.hypot(dx, dy);
          if (len > 14) {
            var ux = dx / len;
            var uy = dy / len;
            m.el('line', {
              x1: (a.x + ux * 4).toFixed(1),
              y1: (a.y + uy * 4).toFixed(1),
              x2: (b.x - ux * 4).toFixed(1),
              y2: (b.y - uy * 4).toFixed(1),
              'class': 'route-leg'
            }, legsG);
          }
        }

        var stopsG = m.el('g', null, root);
        r.stops.forEach(function (s) {
          var p = m.pos(s.code);
          var off = LABEL_OFFSETS[s.code] || { dx: 8, dy: 4, anchor: 'start' };
          m.el('circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 4, 'class': 'pt' }, stopsG);
          var txt = m.el('text', {
            x: (p.x + off.dx).toFixed(1),
            y: (p.y + off.dy).toFixed(1),
            'text-anchor': off.anchor,
            'class': 'route-code halo'
          }, stopsG);
          txt.textContent = s.code;
        });
      });
    });
  }

  function syncVoteState() {
    $$('[data-route-card]').forEach(function (card) {
      var id = Number(card.getAttribute('data-route-card'));
      var picked = pickedRouteId === id;
      card.classList.toggle('is-picked', picked);

      var btn = $('[data-pick]', card);
      if (!btn) return;
      btn.setAttribute('aria-pressed', picked ? 'true' : 'false');
      if (picked) {
        btn.className = 'btn btn--picked btn--sm';
        btn.innerHTML = LChrome.icon('check') + '<span>Picked</span>';
      } else {
        btn.className = 'btn btn--outline btn--sm';
        btn.textContent = 'Pick this route';
      }
    });

    var voters = pickedRouteId ? BASE_VOTERS.concat(['J']) : BASE_VOTERS.slice();
    var avatarsEl = $('#vote-avatars');
    var countEl = $('#vote-count');
    var noteEl = $('#vote-note');

    if (avatarsEl) {
      avatarsEl.innerHTML = voters.map(function (pid) {
        var person = g.TRIP && g.TRIP.person(pid);
        var tip = person ? (pid === 'J' ? person.name + ' (you)' : person.name) : '';
        return LChrome.avatar(pid, 'avatar--sm', tip);
      }).join('');
    }
    if (countEl) {
      countEl.textContent = voters.length + ' of 4 have picked';
    }
    if (noteEl) {
      noteEl.innerHTML = LChrome.icon('lock') + '<span>' +
        (pickedRouteId
          ? 'Your pick is sealed until Maya closes voting.'
          : 'Picks stay sealed until Maya closes voting.') +
        '</span>';
    }
  }

  function bindEvents() {
    var grid = $('#routes-grid');
    if (!grid) return;

    grid.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-pick]');
      if (!btn) return;
      var id = Number(btn.getAttribute('data-pick'));
      if (pickedRouteId === id) {
        pickedRouteId = null;
        syncVoteState();
        LChrome.toast('Pick cleared.', 'info');
      } else {
        pickedRouteId = id;
        syncVoteState();
        LChrome.toast('Route ' + id + ' picked. Your pick is sealed.', 'check');
      }
    });
  }

  /* ---------- live trip: routes from the engine on the saved prices ---------- */
  var LR = g.TRIP && g.TRIP.isLive && g.LAYOVER_LIVE && g.LAYOVER_LIVE.routes;

  function liveNotes(r) {
    var out = [];
    if (r.stale) out.push(r.stale);
    r.fx.forEach(function (f) { out.push(f); });
    return out.map(function (n) { return '<p class="route-note">' + LChrome.esc(n) + '</p>'; }).join('');
  }

  function liveLegsHTML(r) {
    if (!r.legs.length) return '';
    return '<ul class="route-legs-list" aria-label="Legs of route ' + r.n + '">' + r.legs.map(function (l, i) {
      var a = g.TRIP.city(l.from), b = g.TRIP.city(l.to);
      return '<li class="route-leg-row" data-leg="' + r.n + '-' + i + '"><span>' + LChrome.esc(a ? a.name : l.from) + ' to ' + LChrome.esc(b ? b.name : l.to) + ', ' + LChrome.esc(l.duration) + '</span>' +
        '<span class="badge ' + (l.estimated ? 'badge--outline' : 'badge--secondary') + '">' + LChrome.esc(l.estimated ? 'Estimate' : l.source) + '</span>' +
        '<button type="button" class="btn btn--ghost btn--xs" data-add-price="' + r.n + '-' + i + '">Add price</button></li>';
    }).join('') + '</ul>';
  }

  function livePartsHTML(r) {
    return '<details class="route-parts"><summary>What is in this number</summary><dl class="route-facts">' + r.parts.map(function (p) {
      var src = p.source ? ' <span class="route-src">' + LChrome.esc(p.source) + '</span>' : '';
      if (p.tiers) return '<div class="route-facts__row route-facts__row--tiers"><dt class="route-facts__k">' + LChrome.esc(p.label) + '</dt><dd class="route-facts__v">' + LChrome.tiersHTML(p.tiers) + src + '</dd></div>';
      return '<div class="route-facts__row"><dt class="route-facts__k">' + LChrome.esc(p.label) + '</dt><dd class="route-facts__v">' + LChrome.esc(p.text) + src + '</dd></div>';
    }).join('') + '</dl></details>';
  }

  function liveCardsHTML() {
    return LR.routes.map(function (r) {
      var seqHTML = r.stops.map(function (s, idx) {
        var next = r.legs[idx];
        var dur = next ? '<span class="rt-dur" aria-hidden="true">' + LChrome.esc(next.duration) + '</span>' : '';
        return '<li class="rt-stop' + (next ? ' has-next' : '') + '">' + dur + '<span class="rt-dot" aria-hidden="true"></span>' +
          '<span class="code">' + LChrome.esc(s.code) + '</span><span class="rt-nights">' + s.nights + (s.nights === 1 ? ' night' : ' nights') + '</span></li>';
      }).join('');
      var budget = r.budget ? '<div class="route-budget" role="note">' + LChrome.icon('eyeOff') + '<div><span class="route-budget__tag">Private to you</span><span>' + LChrome.esc(r.budget.text) + '</span></div></div>' : '';
      return '<li class="route-card" data-route-card="' + r.n + '">' +
        '<div class="route-card__top"><span class="route-card__num">Route ' + r.n + '</span><span class="badge ' + r.badgeClass + '">' + LChrome.esc(r.badge) + '</span></div>' +
        '<ol class="rt" style="--n:' + r.stops.length + '" aria-label="Route ' + r.n + ' stops in order">' + seqHTML + '</ol>' +
        '<div class="route-map" id="route-map-' + r.n + '" data-label="Schematic route map for Route ' + r.n + '"></div>' +
        '<dl class="route-facts">' +
          '<div class="route-facts__row"><dt class="route-facts__k">Dates</dt><dd class="route-facts__v">' + LChrome.esc(r.dates) + ', ' + r.nights + ' nights</dd></div>' +
          '<div class="route-facts__row"><dt class="route-facts__k">Estimated cost</dt><dd class="route-facts__v">' + LChrome.costHTML(r.price, r.priceTiers) + '</dd></div>' +
          '<div class="route-facts__row"><dt class="route-facts__k">In transit</dt><dd class="route-facts__v">' + LChrome.esc(r.travel) + '</dd></div>' +
          (r.topCities ? '<div class="route-facts__row"><dt class="route-facts__k">Your top cities</dt><dd class="route-facts__v">' + LChrome.esc(r.topCities) + '</dd></div>' : '') +
        '</dl>' + (r.tradeoff ? '<p class="route-note">' + LChrome.esc(r.tradeoff) + '</p>' : '') + livePartsHTML(r) + liveNotes(r) + budget + liveLegsHTML(r) +
        '<div class="route-card__actions"><a class="btn btn--outline btn--sm" href="' + g.LURL('lab', 'lab.html?route=') + r.n + '">Try changes</a></div>' +
      '</li>';
    }).join('');
  }

  function liveEmptyHTML() {
    return '<li class="route-card route-empty">' + LChrome.emptyHTML(LR) + '</li>';
  }

  function livePost(url, body) {
    return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'That price could not be saved.'); return j; }); });
  }

  function bindLive() {
    var grid = $('#routes-grid');
    grid.addEventListener('click', function (e) {
      var add = e.target.closest('[data-add-price]');
      if (add) {
        var row = add.closest('.route-leg-row');
        if ($('form', row)) return;
        var form = doc.createElement('form');
        form.className = 'route-price-form';
        form.innerHTML = '<label class="sr" for="p-' + add.getAttribute('data-add-price') + '">Price per person in ' + LChrome.esc(LR.currency) + '</label>' +
          '<input id="p-' + add.getAttribute('data-add-price') + '" type="text" inputmode="decimal" maxlength="12" placeholder="Price in ' + LChrome.esc(LR.currency) + '" required> ' +
          '<button class="btn btn--outline btn--xs" type="submit">Save</button> <button class="btn btn--ghost btn--xs" type="button" data-cancel-price>Cancel</button>';
        row.appendChild(form);
        $('input', form).focus();
        return;
      }
      if (e.target.closest('[data-cancel-price]')) { var f = e.target.closest('form'); if (f) f.remove(); }
    });
    grid.addEventListener('submit', function (e) {
      var form = e.target.closest('.route-price-form');
      if (!form) return;
      e.preventDefault();
      var key = form.closest('.route-leg-row').getAttribute('data-leg').split('-');
      var leg = LR.routes[Number(key[0]) - 1].legs[Number(key[1])];
      var btn = $('button[type="submit"]', form); btn.disabled = true;
      livePost('/api/v11/trips/' + encodeURIComponent(g.TRIP.live.tripId) + '/prices', {
        target: 'leg', mode: leg.mode, fromDestinationId: leg.fromId, toDestinationId: leg.toId, durationMinutes: leg.minutes, amount: $('input', form).value.trim()
      }).then(function () { location.reload(); })
        .catch(function (err) { btn.disabled = false; LChrome.toast(err.message, 'info'); });
    });
  }

  function mountLiveMaps() {
    var all = [];
    LR.routes.forEach(function (r) { r.stops.forEach(function (s) { if (all.indexOf(s.code) < 0 && g.TRIP.cities[s.code]) all.push(s.code); }); });
    LR.routes.forEach(function (r) {
      var host = $('#route-map-' + r.n);
      if (!host || !g.LMap || !all.length) return;
      LMap.mount(host, function (m) {
        m.fit(all, { t: 24, r: 36, b: 24, l: 36 });
        var root = m.el('g', { 'class': 'map' }, m.svg);
        m.el('path', { d: m.graticule(10), 'class': 'grat' }, root);
        var dotsG = m.el('g', null, root);
        m.dots(6, 3).forEach(function (pt) { m.el('circle', { cx: pt[0], cy: pt[1], r: 1, 'class': 'd0' }, dotsG); });
        m.el('path', { d: m.coast(), 'class': 'coast' }, root);
        m.el('path', { d: m.borders(), 'class': 'bdr' }, root);
        var legsG = m.el('g', null, root);
        for (var i = 0; i < r.stops.length - 1; i++) {
          var a = m.pos(r.stops[i].code), b = m.pos(r.stops[i + 1].code);
          var dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
          if (len > 14) {
            /* A gentle arc, always bending the same way relative to travel direction, so a route reads as a flight path. */
            var ax = a.x + dx / len * 4, ay = a.y + dy / len * 4, bx = b.x - dx / len * 4, by = b.y - dy / len * 4;
            var bend = Math.min(26, len * 0.2), qx = (ax + bx) / 2 - dy / len * bend, qy = (ay + by) / 2 + dx / len * bend;
            m.el('path', { d: 'M' + ax.toFixed(1) + ' ' + ay.toFixed(1) + ' Q' + qx.toFixed(1) + ' ' + qy.toFixed(1) + ' ' + bx.toFixed(1) + ' ' + by.toFixed(1), 'class': 'route-leg', fill: 'none' }, legsG);
          }
        }
        var stopsG = m.el('g', null, root);
        r.stops.forEach(function (s, si) {
          var p = m.pos(s.code);
          var end = si === 0 ? ' pt--start' : si === r.stops.length - 1 ? ' pt--finish' : '';
          m.el('circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: end ? 5 : 4, 'class': 'pt' + end }, stopsG);
          var txt = m.el('text', { x: (p.x + 9).toFixed(1), y: (p.y + 4).toFixed(1), 'text-anchor': 'start', 'class': 'route-code halo' }, stopsG);
          txt.textContent = s.code;
        });
      });
    });
  }

  function initLive() {
    var T = g.TRIP;
    var sub = $('.routes-head__sub');
    if (sub && T.startISO) sub.innerHTML = '<time datetime="' + T.startISO + '">' + LChrome.esc(T.start) + '</time> to <time datetime="' + T.endISO + '">' + LChrome.esc(T.end + ', ' + T.year) + '</time>';
    var step = $('.stage__step'); if (step) step.textContent = 'Step 2 of 3';
    /* Ranking is only a step while the trip is in it: past that there is no Rank link. */
    var back = $('.routes-head__back'); if (back && T.live.stage !== 'rank_cities') back.remove();
    var copy = $('.tradeoff__copy');
    var tr = $('.tradeoff');
    var ready = LR.state === 'ready';
    if (tr) {
      if (ready) {
        copy.textContent = LR.routes.map(function (r) { return 'Route ' + r.n + '. ' + r.summary.join(' '); }).join(' ');
        var meta = doc.createElement('p'); meta.className = 'route-note';
        meta.textContent = [LR.oldest, LR.lodgingIncluded ? null : 'Lodging and daily spend are placeholders.', LR.stillPricing.length ? 'Still pricing: ' + LR.stillPricing.join(', ') : null].concat(LR.notes || []).filter(Boolean).join('. ');
        if (LR.running) meta.textContent = ['Refreshing prices. This page updates when it finishes.', meta.textContent].filter(Boolean).join(' ');
        if (meta.textContent) tr.appendChild(meta);
      } else { tr.hidden = true; tr.style.display = 'none'; }
    }
    var grid = $('#routes-grid');
    grid.innerHTML = ready ? liveCardsHTML() + (LR.onlyOne ? '<li class="route-note route-only">' + LChrome.esc(LR.onlyOne) + '</li>' : '') : liveEmptyHTML();
    /* picking and voting arrive with approval, so the demo vote bar and Pick buttons are not shown */
    var vb = $('#vote-bar'); if (vb) vb.remove();
    var tag = $('#demo-tag'); if (tag && tag.parentNode && tag.parentNode.parentNode) tag.parentNode.parentNode.remove();
    var foot = $('.foot__demo'); if (foot) foot.remove();
    LChrome.initChrome();
    if (ready) { mountLiveMaps(); bindLive(); }
    /* A pricing run is going: show its progress and reload into the routes when it ends. Nothing here asks to refresh. */
    if (LR.running) {
      LChrome.watchPricing(LChrome.tripIdOfPage(), function (view) {
        var list = $('#pricing-cities');
        if (list) list.innerHTML = LChrome.pricingRows(view.cities, view.flights === 'pending');
      });
    }
  }

  if (LR) { initLive(); return; }

  LChrome.initChrome();
  renderCards();
  mountMaps();
  syncVoteState();
  bindEvents();
})(window);
