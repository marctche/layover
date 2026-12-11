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

  LChrome.initChrome();
  renderCards();
  mountMaps();
  syncVoteState();
  bindEvents();
})(window);
