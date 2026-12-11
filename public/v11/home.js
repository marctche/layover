/* Layover v11 "quiet": App Home (/trips).
   Renders the interactive 3D dotted globe (d3.geoOrthographic), floating ticket popover,
   ticket-stub trip cards grid, bidirectional globe-to-card hover/click highlights,
   and Light/Dark map toggle. */
(function () {
  'use strict';
  var doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var C = window.LChrome;
  var T = window.TRIP;
  var esc = C.esc;

  C.initChrome();

  /* Live seam: the viewer's real trips replace the three demo trips. */
  var LIVE_HOME = window.LAYOVER_LIVE && window.LAYOVER_LIVE.home;
  var TRIPS = LIVE_HOME ? LIVE_HOME.trips.map(function (t) {
    return {
      id: t.id, title: t.title, href: t.href, ctaLabel: t.ctaLabel, dates: t.dates, length: t.length, origin: t.origin,
      stamps: t.stamps, members: t.members, stage: t.stage, stepCode: t.stepCode, action: t.action,
      countryIds: t.countryIds, targetRot: t.anchor ? [-t.anchor[0], -t.anchor[1]] : [-45, -28], anchor: t.anchor || [0, 0]
    };
  }) : [
    {
      id: 'asia',
      title: 'Asia ’27',
      href: LURL('trip', 'trip.html'),
      ctaLabel: 'Open trip',
      dates: 'Apr 6 to Apr 24, 2027',
      length: '18 nights',
      origin: 'YOW',
      stamps: ['JP', 'KR', 'CN', 'HK'],
      members: [{ id: 'M' }, { id: 'J' }, { id: 'A' }, { id: 'S' }],
      stage: 'Step 1 of 3: Suggest and rank',
      stepCode: '1 / 3',
      action: 'Rate 2 cities',
      countryIds: [392, 410, 156, 344],
      targetRot: [-122, -32],
      anchor: [139.69, 35.69]
    },
    {
      id: 'montreal',
      title: 'Montréal weekend',
      demo: 'Montréal weekend trip',
      ctaLabel: 'View trip',
      dates: 'Feb 12 to Feb 14, 2027',
      length: '2 nights',
      origin: 'YOW',
      stamps: ['CA'],
      members: [{ id: 'M' }, { id: 'J' }, { id: 'A' }],
      stage: 'Step 2 of 3: Compare routes',
      stepCode: '2 / 3',
      countryIds: [124],
      targetRot: [74, -45],
      anchor: [-73.567, 45.502]
    },
    {
      id: 'portugal',
      title: 'Lisbon and Porto',
      demo: 'Lisbon and Porto trip',
      ctaLabel: 'View trip',
      dates: 'Dates open',
      length: 'Flexible length',
      origin: 'YOW',
      stamps: ['PT'],
      members: [{ id: 'M' }, { id: 'J' }, { id: 'A' }, { id: 'S' }, { name: 'Elena', hue: 35 }],
      stage: 'Step 1 of 3: Suggest and rank',
      stepCode: '1 / 3',
      countryIds: [620],
      targetRot: [9, -39],
      anchor: [-9.139, 38.722]
    }
  ];

  var TRIP_BY_ID = {};
  var COUNTRY_TO_TRIP = {};
  TRIPS.forEach(function (tr) {
    TRIP_BY_ID[tr.id] = tr;
    tr.countryIds.forEach(function (cid) { COUNTRY_TO_TRIP[cid] = tr.id; });
  });

  function renderAvatar(m) {
    if (m.id) {
      var p = T && T.person(m.id);
      return C.avatar(m.id, 'avatar--sm', p ? p.name : '');
    }
    return '<span class="avatar avatar--sm" style="--h:' + (m.hue || 35) + '" data-tip="' + esc(m.name) + '" aria-hidden="true">' + esc(m.name.charAt(0)) + '</span>';
  }

  /* ---------- ticket-stub trip cards grid ---------- */
  var grid = $('#home-grid');
  grid.innerHTML = TRIPS.map(function (tr) {
    var tag = tr.href
      ? '<a class="trip-card" id="trip-card-' + tr.id + '" data-trip-card="' + tr.id + '" href="' + tr.href + '">'
      : '<a class="trip-card" id="trip-card-' + tr.id + '" data-trip-card="' + tr.id + '" href="#' + tr.id + '" data-demo="' + esc(tr.demo) + '">';
    var stamps = tr.stamps.map(function (cc) { return C.stamp(cc, 'stamp--sm'); }).join('');
    var stampsCls = 'trip-card__stamps' + (tr.stamps.length > 2 ? ' trip-card__stamps--grid' : '');
    var avatars = tr.members.map(renderAvatar).join('');
    return '<li>' + tag +
      '<div class="trip-card__main">' +
        '<h2 class="trip-card__title">' + esc(tr.title) + '</h2>' +
        '<p class="trip-card__dates"><span>' + esc(tr.dates) + '</span><span>' + esc(tr.length) + '</span></p>' +
        '<p class="trip-card__meta">Flies out of <span class="code">' + esc(tr.origin) + '</span></p>' +
        '<div class="trip-card__foot">' +
          '<span class="stack" aria-label="' + tr.members.length + ' travellers">' + avatars + '</span>' +
          '<div class="trip-card__status">' +
            '<span class="badge badge--secondary">' + esc(tr.stage) + '</span>' +
            (tr.action ? '<span class="trip-card__action">' + esc(tr.action) + '</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="trip-card__stub">' +
        '<div class="' + stampsCls + '">' + stamps + '</div>' +
        '<span class="trip-card__arrow" aria-hidden="true">' + C.icon('arrow') + '</span>' +
      '</div>' +
    '</a></li>';
  }).join('');

  /* ---------- interactive 3D dotted globe ---------- */
  var panel = $('#map-panel');
  var stage = $('#home-map');
  var canvas = $('#globe-canvas');
  var svg = $('#globe-svg');
  var popEl = $('#globe-pop');
  var ctx = canvas ? canvas.getContext('2d') : null;

  var NS = 'http://www.w3.org/2000/svg';
  function svgEl(name, attrs, parent) {
    var e = doc.createElementNS(NS, name);
    if (attrs) for (var k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function svgTspan(parent, cls, text) {
    var t = svgEl('tspan', cls ? { 'class': cls } : null, parent);
    t.textContent = text;
    return t;
  }

  /* Pre-sample land points once using an offscreen equirectangular canvas mask */
  function buildLandDots() {
    if (!window.LayoverWorld || !window.topojson || !window.d3) return [];
    var topo = window.LayoverWorld;
    var features = topojson.feature(topo, topo.objects.countries).features.filter(function (f) {
      return +f.id !== 10;
    });

    var mw = 2160, mh = 1080;
    var eq = d3.geoEquirectangular().fitSize([mw, mh], { type: 'Sphere' });

    var landCv = doc.createElement('canvas');
    landCv.width = mw;
    landCv.height = mh;
    var landCx = landCv.getContext('2d');
    var landPath = d3.geoPath(eq, landCx);
    landCx.fillStyle = '#000';
    landCx.beginPath();
    features.forEach(function (f) { landPath(f); });
    landCx.fill();
    var landData = landCx.getImageData(0, 0, mw, mh).data;

    var tripCv = doc.createElement('canvas');
    tripCv.width = mw;
    tripCv.height = mh;
    var tripCx = tripCv.getContext('2d');
    var tripPath = d3.geoPath(eq, tripCx);
    var TRIP_RGB = { asia: '#ff0000', montreal: '#00ff00', portugal: '#0000ff' };
    TRIPS.forEach(function (tr, ti) {
      tripCx.fillStyle = LIVE_HOME ? 'rgb(' + (ti + 1) + ',0,0)' : TRIP_RGB[tr.id];
      tripCx.beginPath();
      features.forEach(function (f) {
        if (COUNTRY_TO_TRIP[+f.id] === tr.id) tripPath(f);
      });
      tripCx.fill();
    });
    var tripData = tripCx.getImageData(0, 0, mw, mh).data;

    /* Spherical Fibonacci lattice (~5600 points => ~2.7 deg uniform spacing) */
    var N = 5600;
    var goldenAngle = Math.PI * (3 - Math.sqrt(5));
    var dots = [];
    for (var i = 0; i < N; i++) {
      var y = 1 - (i / (N - 1)) * 2;
      var rad = Math.sqrt(1 - y * y);
      var theta = goldenAngle * i;
      var x = Math.cos(theta) * rad;
      var z = Math.sin(theta) * rad;
      var lat = Math.asin(y) * 180 / Math.PI;
      var lng = Math.atan2(z, x) * 180 / Math.PI;
      var p = eq([lng, lat]);
      if (!p) continue;
      var px = Math.round(p[0]), py = Math.round(p[1]);
      if (px < 0 || px >= mw || py < 0 || py >= mh) continue;
      var idx = (py * mw + px) * 4;
      if (landData[idx + 3] <= 127) continue;

      var tripId = null;
      if (tripData[idx + 3] > 127 && LIVE_HOME) {
        tripId = tripData[idx] > 0 && TRIPS[tripData[idx] - 1] ? TRIPS[tripData[idx] - 1].id : null;
      } else if (tripData[idx + 3] > 127) {
        if (tripData[idx] > 127) tripId = 'asia';
        else if (tripData[idx + 1] > 127) tripId = 'montreal';
        else if (tripData[idx + 2] > 127) tripId = 'portugal';
      }
      dots.push({ lng: lng, lat: lat, trip: tripId });
    }
    return dots;
  }

  var landDots = buildLandDots();
  var proj = d3.geoOrthographic().clipAngle(90);

  var state = {
    w: 0,
    h: 0,
    dpr: 1,
    R: 150,
    rot: [-45, -28, 0],
    targetRot: null,
    activeTripId: null,
    popTripId: null,
    isGlobeHover: false,
    isPopHover: false,
    isCardHover: false,
    isDragging: false,
    dragMoved: false,
    dragStartX: 0,
    dragStartY: 0,
    dragStartRot: [0, 0, 0],
    reducedMotion: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    palette: {
      dot0: '#cccccc',
      dot1: '#888888',
      ink: '#1f1f1f',
      acc: '#4d6b2a',
      sphere: '#dcdad4'
    }
  };

  function readPalette() {
    if (!panel) return;
    var cs = getComputedStyle(panel);
    var isDark = panel.getAttribute('data-style') === 'dark';
    state.palette = {
      dot0: cs.getPropertyValue('--m-dot0').trim() || '#cccccc',
      dot1: cs.getPropertyValue('--m-dot1').trim() || '#888888',
      ink: cs.getPropertyValue('--m-ink').trim() || '#1f1f1f',
      acc: cs.getPropertyValue('--m-acc').trim() || '#4d6b2a',
      sphere: isDark
        ? (cs.getPropertyValue('--m-border').trim() || '#3a3c42')
        : (cs.getPropertyValue('--border').trim() || '#dfddd7')
    };
  }

  /* ---------- persistent SVG markers ---------- */
  var markersG = svg ? svgEl('g', null, svg) : null;
  var markerRefs = {};

  function buildMarkers() {
    if (!markersG) return;
    markersG.textContent = '';
    if (LIVE_HOME) {
      /* one marker per real trip, at its first city */
      TRIPS.forEach(function (tr) {
        var g = svgEl('g', { 'class': 'trip-cluster', 'data-trip-marker': tr.id, tabindex: '0', role: 'button', 'aria-label': tr.title + ', ' + tr.dates }, markersG);
        var dot = svgEl('circle', { 'class': 'pt', r: 4.5 }, g);
        var nm = svgEl('text', { 'text-anchor': 'start', 'class': 'trip-label halo nm' }, g);
        nm.textContent = tr.title;
        var sub = svgEl('text', { 'text-anchor': 'start', 'class': 'trip-sub halo' }, g);
        if (tr.origin) svgTspan(sub, 'cd', tr.origin);
        svgTspan(sub, null, tr.length).setAttribute('dx', tr.origin ? '7' : '0');
        markerRefs[tr.id] = { g: g, dot: dot, nm: nm, sub: sub };
      });
      bindMarkers();
      return;
    }

    /* Origin: Ottawa YOW (label offset bottom-left so it never overlaps YUL) */
    var og = svgEl('g', { 'class': 'origin-marker' }, markersG);
    var yowDot = svgEl('circle', { 'class': 'origin-dot', r: 3.2 }, og);
    var yowTxt = svgEl('text', { 'text-anchor': 'end', 'class': 'ref-cd halo' }, og);
    yowTxt.textContent = 'YOW';
    markerRefs.yow = { g: og, dot: yowDot, txt: yowTxt };

    /* Trip 2: Montréal weekend YUL (label offset top-right) */
    var gMtl = svgEl('g', {
      'class': 'trip-cluster',
      'data-trip-marker': 'montreal',
      tabindex: '0',
      role: 'button',
      'aria-label': 'Montréal weekend, Feb 12 to Feb 14, 2027'
    }, markersG);
    var mtlDot = svgEl('circle', { 'class': 'pt', r: 4.5 }, gMtl);
    var mtlNm = svgEl('text', { 'text-anchor': 'start', 'class': 'trip-label halo nm' }, gMtl);
    mtlNm.textContent = 'Montréal';
    var mtlSub = svgEl('text', { 'text-anchor': 'start', 'class': 'trip-sub halo' }, gMtl);
    svgTspan(mtlSub, 'cd', 'YUL');
    var mtlSubExtra = svgTspan(mtlSub, null, '2 nights');
    mtlSubExtra.setAttribute('dx', '7');
    markerRefs.montreal = { g: gMtl, dot: mtlDot, nm: mtlNm, sub: mtlSub, extra: mtlSubExtra };

    /* Trip 3: Lisbon and Porto (LIS, OPO) */
    var gPt = svgEl('g', {
      'class': 'trip-cluster',
      'data-trip-marker': 'portugal',
      tabindex: '0',
      role: 'button',
      'aria-label': 'Lisbon and Porto, dates open'
    }, markersG);
    var opoDot = svgEl('circle', { 'class': 'pt', r: 4.0 }, gPt);
    var lisDot = svgEl('circle', { 'class': 'pt', r: 4.5 }, gPt);
    var ptNm = svgEl('text', { 'text-anchor': 'end', 'class': 'trip-label halo nm' }, gPt);
    ptNm.textContent = 'Lisbon & Porto';
    var ptSub = svgEl('text', { 'text-anchor': 'end', 'class': 'trip-sub halo' }, gPt);
    svgTspan(ptSub, 'cd', 'LIS');
    svgTspan(ptSub, 'cd', 'OPO').setAttribute('dx', '7');
    markerRefs.portugal = { g: gPt, opo: opoDot, lis: lisDot, nm: ptNm, sub: ptSub };

    /* Trip 1: Asia ’27 (TYO, SEL, PEK, CKG, SZX, HKG) */
    var gAsia = svgEl('g', {
      'class': 'trip-cluster',
      'data-trip-marker': 'asia',
      tabindex: '0',
      role: 'button',
      'aria-label': 'Asia ’27, 6 cities, Rate 2 cities'
    }, markersG);
    var asiaCityEls = {};
    if (T && T.order) {
      T.order.forEach(function (id) {
        var c = T.city(id);
        var fixedRing = c.state === 'fixed' ? svgEl('circle', { 'class': 'fixed-ring', r: 7.5 }, gAsia) : null;
        var cls = T.isSuggested(c) ? 'ring' : 'pt';
        var r = T.isSuggested(c) ? 4.4 : 4.0;
        var dot = svgEl('circle', { 'class': cls, r: r }, gAsia);
        asiaCityEls[id] = { dot: dot, fixedRing: fixedRing, lng: c.lng, lat: c.lat };
      });
    }
    var asiaNm = svgEl('text', { 'text-anchor': 'start', 'class': 'trip-label halo nm' }, gAsia);
    asiaNm.textContent = 'Asia ’27';
    var asiaSub = svgEl('text', { 'text-anchor': 'start', 'class': 'trip-sub acc halo' }, gAsia);
    svgTspan(asiaSub, 'cd', '6 cities');
    svgTspan(asiaSub, null, 'Rate 2').setAttribute('dx', '7');
    markerRefs.asia = { g: gAsia, cities: asiaCityEls, nm: asiaNm, sub: asiaSub };

    bindMarkers();
  }

  /* Bind marker hover, focus, and click */
  function bindMarkers() {
    $$('.trip-cluster', markersG).forEach(function (g) {
      var id = g.getAttribute('data-trip-marker');
      g.addEventListener('pointerenter', function () {
        cancelPopHide();
        setHover(id, false);
        showPopover(id);
      });
      g.addEventListener('pointerleave', function () {
        schedulePopHide();
      });
      g.addEventListener('focusin', function () {
        cancelPopHide();
        setHover(id, false);
        showPopover(id);
      });
      g.addEventListener('focusout', function () {
        schedulePopHide();
      });
      g.addEventListener('click', function (e) {
        if (state.dragMoved) return;
        e.stopPropagation();
        jumpToCard(id);
      });
      g.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          jumpToCard(id);
        }
      });
    });
  }

  /* ---------- floating clickable ticket popover ---------- */
  var hidePopTimer = 0;

  function cancelPopHide() {
    clearTimeout(hidePopTimer);
    hidePopTimer = 0;
  }

  function schedulePopHide() {
    cancelPopHide();
    hidePopTimer = setTimeout(function () {
      if (!state.isPopHover) {
        hidePopover();
        if (!state.isCardHover) setHover(null, false);
      }
    }, 150);
  }

  function showPopover(tripId) {
    if (!popEl || !stage) return;
    var tr = TRIP_BY_ID[tripId];
    if (!tr) return;

    if (state.popTripId !== tripId) {
      state.popTripId = tripId;
      var stamps = tr.stamps.map(function (cc) { return C.stamp(cc, 'stamp--sm'); }).join('');
      var ctaAttrs = tr.href
        ? 'href="' + tr.href + '"'
        : 'href="#' + tr.id + '" data-demo="' + esc(tr.demo) + '"';
      popEl.innerHTML =
        '<a class="globe-pop__link" ' + ctaAttrs + '>' +
          '<div class="globe-pop__main">' +
            '<div class="globe-pop__title">' + esc(tr.title) + '</div>' +
            '<div class="globe-pop__dates">' + esc(tr.dates) + '</div>' +
            '<span class="globe-pop__cta">' +
              '<span>' + esc(tr.ctaLabel || 'Open trip') + '</span>' +
              C.icon('arrow') +
            '</span>' +
          '</div>' +
          '<div class="globe-pop__stub" aria-hidden="true">' +
            '<div class="globe-pop__stamps">' + stamps + '</div>' +
          '</div>' +
        '</a>';
    }
    popEl.hidden = false;
    positionPopover();
  }

  function hidePopover() {
    if (!popEl) return;
    state.popTripId = null;
    popEl.hidden = true;
  }

  function positionPopover() {
    if (!popEl || popEl.hidden || !state.popTripId || !state.w || !state.h) return;
    var tr = TRIP_BY_ID[state.popTripId];
    if (!tr) return;

    var center = [-state.rot[0], -state.rot[1]];
    var dist = d3.geoDistance(center, tr.anchor);
    if (dist >= Math.PI / 2 - 0.02) {
      popEl.style.opacity = '0';
      popEl.style.pointerEvents = 'none';
      return;
    }

    var p = proj(tr.anchor);
    if (!p) return;

    popEl.style.opacity = '1';
    popEl.style.pointerEvents = 'auto';

    var popW = popEl.offsetWidth || 248;
    var popH = popEl.offsetHeight || 128;
    var pad = 12;

    var left = p[0] + 18;
    if (left + popW > state.w - pad) {
      left = p[0] - popW - 18;
    }
    left = Math.max(pad, Math.min(state.w - popW - pad, left));

    var top = p[1] - popH * 0.55;
    top = Math.max(pad, Math.min(state.h - popH - pad, top));

    popEl.style.left = Math.round(left) + 'px';
    popEl.style.top = Math.round(top) + 'px';
  }

  if (popEl) {
    popEl.addEventListener('pointerenter', function () {
      state.isPopHover = true;
      cancelPopHide();
    });
    popEl.addEventListener('pointerleave', function () {
      state.isPopHover = false;
      schedulePopHide();
    });
    popEl.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
    });
  }

  /* ---------- frame projection & rendering ---------- */
  function projectPoint(lng, lat, center, maxDist) {
    var d = d3.geoDistance(center, [lng, lat]);
    if (d >= (maxDist || (Math.PI / 2 - 0.03))) return null;
    var p = proj([lng, lat]);
    if (!p) return null;
    var fade = d > 1.32 ? Math.max(0.15, 1 - (d - 1.32) / 0.22) : 1;
    return { x: p[0], y: p[1], opacity: fade };
  }

  function renderFrame() {
    if (!ctx || !state.w || !state.h) return;
    proj.rotate(state.rot);

    var w = state.w, h = state.h, dpr = state.dpr, R = state.R;
    var center = [-state.rot[0], -state.rot[1]];
    var horizon = Math.PI / 2 - 0.015;
    var pal = state.palette;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    /* Clean subtle sphere outline (no graticule lines) */
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, R, 0, Math.PI * 2);
    ctx.strokeStyle = pal.sphere;
    ctx.lineWidth = 1;
    ctx.stroke();

    /* Dot-matrix land: 3 batched fills for 60fps */
    var b0 = [], b1 = [], bActive = [];
    for (var i = 0; i < landDots.length; i++) {
      var pt = landDots[i];
      if (d3.geoDistance(center, [pt.lng, pt.lat]) >= horizon) continue;
      var p = proj([pt.lng, pt.lat]);
      if (!p) continue;
      if (!pt.trip) {
        b0.push(p[0], p[1]);
      } else if (pt.trip === state.activeTripId) {
        bActive.push(p[0], p[1]);
      } else {
        b1.push(p[0], p[1]);
      }
    }

    drawDotBatch(b0, 1.15, pal.dot0);
    drawDotBatch(b1, 1.55, pal.dot1);
    drawDotBatch(bActive, 1.95, pal.ink);

    updateMarkers(center);
    positionPopover();
  }

  function drawDotBatch(coords, r, color) {
    if (!coords.length) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (var i = 0; i < coords.length; i += 2) {
      var x = coords[i], y = coords[i + 1];
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  function setHidden(el, hide, opacity) {
    if (!el) return;
    el.style.display = hide ? 'none' : '';
    if (!hide && opacity != null) el.style.opacity = opacity.toFixed(2);
  }

  function updateMarkers(center) {
    if (LIVE_HOME) {
      TRIPS.forEach(function (tr) {
        var ref = markerRefs[tr.id], pp = tr.anchor && projectPoint(tr.anchor[0], tr.anchor[1], center);
        if (!ref) return;
        if (!pp) { setHidden(ref.g, true); return; }
        setHidden(ref.g, false, pp.opacity);
        ref.dot.setAttribute('cx', pp.x.toFixed(1)); ref.dot.setAttribute('cy', pp.y.toFixed(1));
        ref.nm.setAttribute('x', (pp.x + 10).toFixed(1)); ref.nm.setAttribute('y', (pp.y - 7).toFixed(1));
        ref.sub.setAttribute('x', (pp.x + 10).toFixed(1)); ref.sub.setAttribute('y', (pp.y + 7).toFixed(1));
      });
      return;
    }
    if (!markerRefs.yow) return;
    var narrow = state.w < 580;

    /* YOW: Ottawa origin (label bottom-left) */
    var yow = projectPoint(-75.669, 45.322, center);
    if (!yow) {
      setHidden(markerRefs.yow.g, true);
    } else {
      setHidden(markerRefs.yow.g, false, yow.opacity);
      markerRefs.yow.dot.setAttribute('cx', yow.x.toFixed(1));
      markerRefs.yow.dot.setAttribute('cy', yow.y.toFixed(1));
      markerRefs.yow.txt.setAttribute('x', (yow.x - 9).toFixed(1));
      markerRefs.yow.txt.setAttribute('y', (yow.y + 13).toFixed(1));
    }

    /* YUL: Montréal (label top-right, guaranteed separated from YOW) */
    var yul = projectPoint(-73.567, 45.502, center);
    if (!yul) {
      setHidden(markerRefs.montreal.g, true);
    } else {
      setHidden(markerRefs.montreal.g, false, yul.opacity);
      var mx = yul.x, my = yul.y;
      if (yow) {
        var dx = mx - yow.x, dy = my - yow.y;
        if (Math.hypot(dx, dy) < 8) {
          mx = yow.x + 8;
          my = yow.y - 4;
        }
      }
      markerRefs.montreal.dot.setAttribute('cx', mx.toFixed(1));
      markerRefs.montreal.dot.setAttribute('cy', my.toFixed(1));
      markerRefs.montreal.nm.setAttribute('x', (mx + 10).toFixed(1));
      markerRefs.montreal.nm.setAttribute('y', (my - 7).toFixed(1));
      markerRefs.montreal.sub.setAttribute('x', (mx + 10).toFixed(1));
      markerRefs.montreal.sub.setAttribute('y', (my + 7).toFixed(1));
      markerRefs.montreal.extra.style.display = narrow ? 'none' : '';
    }

    /* Portugal: LIS & OPO */
    var lis = projectPoint(-9.139, 38.722, center);
    var opo = projectPoint(-8.629, 41.158, center);
    if (!lis && !opo) {
      setHidden(markerRefs.portugal.g, true);
    } else {
      var refPt = lis || opo;
      setHidden(markerRefs.portugal.g, false, refPt.opacity);
      if (lis) {
        markerRefs.portugal.lis.style.display = '';
        markerRefs.portugal.lis.setAttribute('cx', lis.x.toFixed(1));
        markerRefs.portugal.lis.setAttribute('cy', lis.y.toFixed(1));
      } else {
        markerRefs.portugal.lis.style.display = 'none';
      }
      if (opo) {
        var opoY = lis ? Math.min(opo.y, lis.y - 7) : opo.y;
        markerRefs.portugal.opo.style.display = '';
        markerRefs.portugal.opo.setAttribute('cx', opo.x.toFixed(1));
        markerRefs.portugal.opo.setAttribute('cy', opoY.toFixed(1));
      } else {
        markerRefs.portugal.opo.style.display = 'none';
      }
      /* Collision detection: flip Lisbon & Porto to the right if Montréal or YOW sits to its left */
      var ptAnchorLeft = refPt.x > state.w * 0.36;
      var mtlOverlap = yul && Math.abs(ptLy - my) < 52 && mx < refPt.x && (refPt.x - mx) < 175;
      var yowOverlap = yow && Math.abs(ptLy - yow.y) < 42 && yow.x < refPt.x && (refPt.x - yow.x) < 155;
      if (mtlOverlap || yowOverlap) ptAnchorLeft = false;
      var ptAnc = ptAnchorLeft ? 'end' : 'start';
      var ptLx = ptAnchorLeft ? refPt.x - 12 : refPt.x + 12;
      var ptLy = (opo ? Math.min(opo.y, (lis ? lis.y - 7 : opo.y)) : refPt.y);
      markerRefs.portugal.nm.setAttribute('text-anchor', ptAnc);
      markerRefs.portugal.nm.setAttribute('x', ptLx.toFixed(1));
      markerRefs.portugal.nm.setAttribute('y', ptLy.toFixed(1));
      markerRefs.portugal.sub.setAttribute('text-anchor', ptAnc);
      markerRefs.portugal.sub.setAttribute('x', ptLx.toFixed(1));
      markerRefs.portugal.sub.setAttribute('y', (ptLy + 14).toFixed(1));
    }

    /* Asia ’27: 6 cities */
    var anyAsia = false;
    var asiaVis = {};
    var minOp = 1;
    for (var cid in markerRefs.asia.cities) {
      var cInfo = markerRefs.asia.cities[cid];
      var cp = projectPoint(cInfo.lng, cInfo.lat, center);
      asiaVis[cid] = cp;
      if (cp) {
        anyAsia = true;
        if (cp.opacity < minOp) minOp = cp.opacity;
      }
    }
    if (!anyAsia) {
      setHidden(markerRefs.asia.g, true);
    } else {
      setHidden(markerRefs.asia.g, false, minOp);
      if (asiaVis.SZX && asiaVis.HKG) {
        var midX = (asiaVis.SZX.x + asiaVis.HKG.x) / 2;
        var midY = (asiaVis.SZX.y + asiaVis.HKG.y) / 2;
        asiaVis.SZX.x = midX - 4; asiaVis.SZX.y = midY - 4;
        asiaVis.HKG.x = midX + 4; asiaVis.HKG.y = midY + 4;
      }
      for (var id in markerRefs.asia.cities) {
        var elObj = markerRefs.asia.cities[id];
        var vp = asiaVis[id];
        if (!vp) {
          elObj.dot.style.display = 'none';
          if (elObj.fixedRing) elObj.fixedRing.style.display = 'none';
        } else {
          elObj.dot.style.display = '';
          elObj.dot.setAttribute('cx', vp.x.toFixed(1));
          elObj.dot.setAttribute('cy', vp.y.toFixed(1));
          if (elObj.fixedRing) {
            elObj.fixedRing.style.display = '';
            elObj.fixedRing.setAttribute('cx', vp.x.toFixed(1));
            elObj.fixedRing.setAttribute('cy', vp.y.toFixed(1));
          }
        }
      }
      var lblAnchor = asiaVis.TYO || asiaVis.SEL || asiaVis.PEK || asiaVis.HKG || asiaVis.CKG;
      if (lblAnchor) {
        var rightFits = lblAnchor.x + 12 + 100 < state.w;
        var ax = rightFits ? lblAnchor.x + 12 : lblAnchor.x - 12;
        var ay = lblAnchor.y - 4;
        var anc = rightFits ? 'start' : 'end';
        markerRefs.asia.nm.setAttribute('text-anchor', anc);
        markerRefs.asia.nm.setAttribute('x', ax.toFixed(1));
        markerRefs.asia.nm.setAttribute('y', ay.toFixed(1));
        markerRefs.asia.sub.setAttribute('text-anchor', anc);
        markerRefs.asia.sub.setAttribute('x', ax.toFixed(1));
        markerRefs.asia.sub.setAttribute('y', (ay + 14).toFixed(1));
      }
    }
  }

  /* ---------- bidirectional hover & card-to-globe rotation ---------- */
  function setHover(tripId, rotateToTrip) {
    state.activeTripId = tripId;
    $$('[data-trip-card]').forEach(function (el) {
      el.classList.toggle('is-map-hover', !!tripId && el.getAttribute('data-trip-card') === tripId);
    });
    if (markersG) {
      $$('[data-trip-marker]', markersG).forEach(function (el) {
        el.classList.toggle('is-active', !!tripId && el.getAttribute('data-trip-marker') === tripId);
      });
    }
    if (rotateToTrip && tripId && TRIP_BY_ID[tripId]) {
      state.targetRot = TRIP_BY_ID[tripId].targetRot.slice();
    } else if (!tripId) {
      state.targetRot = null;
    }
    renderFrame();
  }

  function jumpToCard(tripId) {
    var card = $('#trip-card-' + tripId);
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.remove('is-flash');
    void card.offsetWidth;
    card.classList.add('is-flash');
    setTimeout(function () { card.focus({ preventScroll: true }); }, 280);
  }

  $$('[data-trip-card]').forEach(function (card) {
    var id = card.getAttribute('data-trip-card');
    card.addEventListener('pointerenter', function () {
      state.isCardHover = true;
      hidePopover();
      setHover(id, true);
    });
    card.addEventListener('pointerleave', function () {
      state.isCardHover = false;
      setHover(null, false);
    });
    card.addEventListener('focusin', function () {
      state.isCardHover = true;
      setHover(id, true);
    });
    card.addEventListener('focusout', function () {
      state.isCardHover = false;
      setHover(null, false);
    });
  });

  /* ---------- drag & hover interactions on globe ---------- */
  if (stage) {
    stage.addEventListener('pointerenter', function () {
      state.isGlobeHover = true;
    });
    stage.addEventListener('pointerleave', function () {
      state.isGlobeHover = false;
      if (!state.isPopHover) schedulePopHide();
    });
    stage.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (popEl && popEl.contains(e.target)) return;
      state.isDragging = true;
      state.dragMoved = false;
      state.targetRot = null;
      state.dragStartX = e.clientX;
      state.dragStartY = e.clientY;
      state.dragStartRot = state.rot.slice();
      stage.classList.add('is-dragging');
      if (stage.setPointerCapture) {
        try { stage.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });
    stage.addEventListener('pointermove', function (e) {
      if (!state.isDragging) return;
      var dx = e.clientX - state.dragStartX;
      var dy = e.clientY - state.dragStartY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        state.dragMoved = true;
        hidePopover();
      }
      state.rot[0] = state.dragStartRot[0] + dx * 0.36;
      state.rot[1] = Math.max(-65, Math.min(65, state.dragStartRot[1] - dy * 0.36));
      renderFrame();
    });
    var endDrag = function (e) {
      if (!state.isDragging) return;
      state.isDragging = false;
      stage.classList.remove('is-dragging');
      if (stage.releasePointerCapture) {
        try { stage.releasePointerCapture(e.pointerId); } catch (_) {}
      }
      setTimeout(function () { state.dragMoved = false; }, 0);
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
  }

  /* ---------- resize & animation loop ---------- */
  function resizeGlobe() {
    if (!stage || !canvas || !svg) return;
    var w = Math.round(stage.clientWidth);
    var h = Math.round(stage.clientHeight);
    if (!w || !h) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.w = w;
    state.h = h;
    state.dpr = dpr;
    state.R = Math.min(w, h) * 0.43;

    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';

    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.setAttribute('width', w);
    svg.setAttribute('height', h);

    proj.translate([w / 2, h / 2]).scale(state.R);
    readPalette();
    renderFrame();
  }

  buildMarkers();
  readPalette();
  resizeGlobe();

  if (window.ResizeObserver && stage) {
    new ResizeObserver(resizeGlobe).observe(stage);
  }

  var lastTs = 0;
  function tick(ts) {
    if (!lastTs) lastTs = ts;
    var dt = Math.min(ts - lastTs, 48);
    lastTs = ts;

    var needsRender = false;
    if (state.targetRot && !state.isDragging) {
      var dLng = ((state.targetRot[0] - state.rot[0] + 540) % 360) - 180;
      var dLat = state.targetRot[1] - state.rot[1];
      if (Math.abs(dLng) < 0.15 && Math.abs(dLat) < 0.15) {
        state.rot[0] = state.targetRot[0];
        state.rot[1] = state.targetRot[1];
      } else {
        var ease = state.reducedMotion ? 1 : Math.min(1, dt * 0.0085);
        state.rot[0] += dLng * ease;
        state.rot[1] += dLat * ease;
      }
      needsRender = true;
    } else if (
      !state.reducedMotion &&
      !state.isDragging &&
      !state.isPopHover &&
      !state.isCardHover &&
      !state.activeTripId
    ) {
      state.rot[0] += 0.12 * (dt / 16.67);
      needsRender = true;
    }

    if (needsRender) renderFrame();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  /* ---------- mockup control: map style (Light / Dark) ---------- */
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
    readPalette();
    renderFrame();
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

  /* Live seam: header strings the mockup wrote by hand, and the empty state */
  if (LIVE_HOME) {
    var first = TRIPS[0], navTrip = $('.nav__links a[href]:not([aria-current])');
    if (navTrip) { if (first) { navTrip.textContent = first.title; navTrip.setAttribute('href', first.href); } else navTrip.parentNode.remove(); }
    var meName = $('#me-menu .menu__strong'); if (meName) meName.textContent = LIVE_HOME.viewerName;
    var meLetter = $('#me-btn .avatar'); if (meLetter && LIVE_HOME.viewerName) meLetter.textContent = LIVE_HOME.viewerName.charAt(0).toUpperCase();
    var meSub = $('#me-menu .menu__label span:last-child'); if (meSub) meSub.textContent = TRIPS.length + (TRIPS.length === 1 ? ' trip' : ' trips');
    if (!TRIPS.length) grid.innerHTML = '<li><p style="color:var(--muted-fg);font-size:var(--t-sm)">No trips yet. Plan one to get started.</p></li>';
    var region = $('#home-map'); if (region) region.setAttribute('aria-label', 'Interactive 3D globe showing your trips');
    var tag = $('#demo-tag'); if (tag && tag.parentNode && tag.parentNode.parentNode) tag.parentNode.parentNode.remove();
  }
})();
