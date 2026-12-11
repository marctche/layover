/* FALLBACK, kept unchanged from v3: used only when MapLibre or WebGL is unavailable. Exports LayoverMapD3.
   Layover PR B mockup v3: shared world map and flags.
   Base map: world-atlas countries-50m (world-data.js) drawn with d3-geo (Mercator) and topojson-client,
   both loaded from jsdelivr before this file. Data comes from geo-data.js and flags-data.js.
   The 50m map has outlines for Hong Kong, Singapore and Macao. A few tiny places still have none; their cities
   still get pins, and the map frames them from the pins.
   Demonstration data only. Lines between cities are straight and are not a planned route.

   API (unchanged from v2 where it existed)
     LayoverMap.COUNTRIES          { CC: { code, name, num } }
     LayoverMap.CITY_DB            key -> { country, lat, lng }
     LayoverMap.CITIES_BY_COUNTRY  CC -> [city key, largest first]
     LayoverMap.TOP                CC -> [8 largest city keys]
     LayoverMap.COUNTRY_LIST       [{ code, name }] sorted by name
     LayoverMap.searchCountries(q) -> [{ code, name }] best matches first
     LayoverMap.flag(code, { big, label }) -> svg string
     LayoverMap.create(host, opts) -> { setCountries(codes), setCities(list), pulse(name) }
        list item: { name, must: bool, events: number }
        opts: { labels: true, route: true, stagger: false, label: 'text for assistive tech' }
*/
(function (global) {
  'use strict';

  var GEO = global.LayoverGeo || { countries: {}, cities: {} };
  var FLAGS = global.LayoverFlags || {};
  var WORLD = global.LayoverWorld;
  var W = 800, H = 540, NS = 'http://www.w3.org/2000/svg';
  var PAD_X = 70, PAD_Y = 44;

  /* ---------- data ---------- */
  var COUNTRIES = {}, CITY_DB = {}, CITIES_BY_COUNTRY = {}, TOP = {}, NUM2CC = {}, COUNTRY_LIST = [];
  Object.keys(GEO.countries).forEach(function (cc) {
    var c = GEO.countries[cc];
    COUNTRIES[cc] = { code: cc, name: c.n, num: c.num };
    TOP[cc] = c.top; CITIES_BY_COUNTRY[cc] = []; NUM2CC[c.num] = cc;
    COUNTRY_LIST.push({ code: cc, name: c.n });
  });
  COUNTRY_LIST.sort(function (a, b) { return a.name.localeCompare(b.name, 'en'); });
  Object.keys(GEO.cities).forEach(function (k) {
    var v = GEO.cities[k];
    CITY_DB[k] = { country: v[2], lat: v[0], lng: v[1] };
    if (CITIES_BY_COUNTRY[v[2]]) CITIES_BY_COUNTRY[v[2]].push(k);
  });

  function fold(s) { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").toLowerCase(); }
  var FOLDED = COUNTRY_LIST.map(function (c) { return { c: c, f: fold(c.name) }; });
  /* Name prefix first, then a word that starts with the text, then anywhere in the name. */
  function searchCountries(q) {
    q = fold(q).trim(); if (!q) return [];
    var a = [], b = [], c = [];
    FOLDED.forEach(function (x) {
      var i = x.f.indexOf(q); if (i < 0) return;
      if (i === 0) a.push(x.c); else if (/[\s\-(]/.test(x.f.charAt(i - 1))) b.push(x.c); else c.push(x.c);
    });
    return a.concat(b, c);
  }

  /* ---------- flags (inline svg from flag-icons, 4x3) ---------- */
  var flagIds = {}, flagN = 0;
  function flag(code, o) {
    o = o || {};
    var name = (COUNTRIES[code] || {}).name || code;
    var a11y = o.label === false ? 'aria-hidden="true"' : 'role="img" aria-label="' + (o.label || name + ' flag') + '"';
    var body = FLAGS[code];
    if (!body) return '<svg class="flag' + (o.big ? ' flag-lg' : '') + '" viewBox="0 0 640 480" ' + a11y + '><rect width="640" height="480" fill="#d9dde3"/></svg>';
    var n = ++flagN;
    var ids = flagIds[code] || (flagIds[code] = (body.match(/\bid="[^"]+"/g) || []).map(function (s) { return s.slice(4, -1); }));
    ids.forEach(function (id) {
      body = body.split('id="' + id + '"').join('id="' + id + '-f' + n + '"').split('#' + id + ')').join('#' + id + '-f' + n + ')').split('href="#' + id + '"').join('href="#' + id + '-f' + n + '"');
    });
    return '<svg class="flag' + (o.big ? ' flag-lg' : '') + '" viewBox="0 0 640 480" ' + a11y + '>' + body + '</svg>';
  }

  /* ---------- map ---------- */
  function el(name, attrs, parent) {
    var n = document.createElementNS(NS, name);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(n);
    return n;
  }

  var FEATS = null;
  /* Keep the main land of a country for framing, so far-off islands do not zoom the map out. */
  function mainPart(f) {
    var g = f.geometry;
    if (g.type !== 'MultiPolygon') return f;
    var polys = g.coordinates.map(function (c) { return { c: c, a: d3.geoArea({ type: 'Polygon', coordinates: c }) }; });
    var max = Math.max.apply(null, polys.map(function (p) { return p.a; }));
    return { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polys.filter(function (p) { return p.a >= max * 0.25; }).map(function (p) { return p.c; }) } };
  }
  function features() {
    if (FEATS) return FEATS;
    var fc = topojson.feature(WORLD, WORLD.objects.countries);
    FEATS = [];
    fc.features.forEach(function (f) {
      var num = f.id != null && f.id !== '' ? +f.id : (f.properties && f.properties.name === 'Kosovo' ? 983 : null);
      if (num === 10) return; /* Antarctica */
      FEATS.push({ f: f, num: num, cc: NUM2CC[num] || null, main: mainPart(f) });
    });
    return FEATS;
  }

  var WORLD_PTS = [[-172, -56], [172, -56], [172, 76], [-172, 76]];
  function fitView(pts, padX, padY) {
    var t = d3.geoMercator();
    t.fitExtent([[padX, padY], [W - padX, H - padY]], { type: 'MultiPoint', coordinates: pts });
    return { k: t.scale(), t: t.translate() };
  }
  var WORLD_VIEW = null;

  function create(host, opts) {
    opts = opts || {};
    host.classList.add('map-host');
    host.textContent = '';
    if (!global.d3 || !global.topojson || !WORLD) {
      host.innerHTML = '<p class="help" style="padding:16px">The map libraries did not load. Check the connection and reload the page.</p>';
      return { svg: null, setCountries: function () {}, setCities: function () {}, pulse: function () {} };
    }
    var svg = el('svg', { 'class': 'map-svg', viewBox: '0 0 ' + W + ' ' + H, role: 'img', preserveAspectRatio: 'xMidYMid meet' });
    el('rect', { 'class': 'map-sea', x: -2000, y: -1500, width: 5000, height: 4000 }, svg);
    var landG = el('g', null, svg);
    var proj = d3.geoMercator().precision(0.6), path = d3.geoPath(proj);
    var feats = features(), byCC = {};
    var landEls = feats.map(function (x) {
      var p = el('path', { 'class': 'country' }, landG);
      if (x.cc) byCC[x.cc] = x;
      return p;
    });
    var route = el('path', { 'class': 'route', d: '' }, svg);
    var pinsG = el('g', null, svg);
    host.appendChild(svg);
    if (!WORLD_VIEW) WORLD_VIEW = fitView(WORLD_PTS, 10, 10);

    var pins = {}, order = [], rendered = false, fitted = false;
    var countries = [], cityList = [], sPx = 1, raf = 0;
    var view = { k: WORLD_VIEW.k, t: WORLD_VIEW.t.slice() };

    function applyView() {
      proj.scale(view.k).translate(view.t);
      for (var i = 0; i < feats.length; i++) landEls[i].setAttribute('d', path(feats[i].f) || '');
      order.forEach(function (n) { var g = pins[n], xy = proj([g._ll[1], g._ll[0]]); g._xy = xy; g.style.setProperty('--x', xy[0].toFixed(1) + 'px'); g.style.setProperty('--y', xy[1].toFixed(1) + 'px'); });
      drawRoute();
    }

    function lookup(c) {
      if (c.lat != null && c.lng != null) return { lat: c.lat, lng: c.lng };
      return CITY_DB[c.name] || null;
    }

    function targetView() {
      var fs = [], pts = [];
      countries.forEach(function (cc) {
        if (byCC[cc]) fs.push(byCC[cc].main);
        else if (TOP[cc] && TOP[cc].length) { var d = CITY_DB[TOP[cc][0]]; pts.push([d.lng, d.lat]); }
      });
      cityList.forEach(function (c) { var d = lookup(c); if (d) pts.push([d.lng, d.lat]); });
      if (!fs.length && !pts.length) return WORLD_VIEW;
      var col = { type: 'FeatureCollection', features: fs.concat(pts.map(function (p) { return { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }; })) };
      var b = d3.geoBounds(col), w = b[0][0], s = b[0][1], e = b[1][0], n = b[1][1];
      if (w > e) return WORLD_VIEW; /* crosses the antimeridian: keep the world view in this mockup */
      var cx = (w + e) / 2, cy = (s + n) / 2;
      if (e - w < 12) { w = cx - 6; e = cx + 6; }
      if (n - s < 8) { s = cy - 4; n = cy + 4; }
      s = Math.max(s, -75); n = Math.min(n, 80);
      return fitView([[w, s], [e, s], [e, n], [w, n]], PAD_X, PAD_Y);
    }

    /* Label side: try right, left, above, below and take the one that overlaps least. Works in screen pixels. */
    function placeLabels(tv) {
      if (opts.labels === false) return;
      var t = d3.geoMercator().scale(tv.k).translate(tv.t), items = [];
      order.forEach(function (n) { var g = pins[n], xy = t([g._ll[1], g._ll[0]]); items.push({ n: n, x: xy[0] * sPx, y: xy[1] * sPx, w: n.length * 7 + 8 }); });
      var placed = [], dots = items.map(function (i) { return [i.x - 12, i.y - 12, 24, 24]; }), maxX = W * sPx, maxY = H * sPx;
      function hit(a, b) { return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]; }
      items.forEach(function (it, idx) {
        var h = 16, cand = {
          r: [it.x + 11, it.y - 9, it.w, h], l: [it.x - 11 - it.w, it.y - 9, it.w, h],
          t: [it.x - it.w / 2, it.y - 30, it.w, h], b: [it.x - it.w / 2, it.y + 12, it.w, h]
        }, best = 'r', bestScore = Infinity;
        ['r', 'l', 't', 'b'].forEach(function (side, si) {
          var r = cand[side], score = si * 0.5;
          placed.forEach(function (p) { if (hit(r, p)) score += 100; });
          dots.forEach(function (d, di) { if (di !== idx && hit(r, d)) score += 60; });
          if (r[0] < 0 || r[1] < 0 || r[0] + r[2] > maxX || r[1] + r[3] > maxY) score += 40;
          if (score < bestScore) { bestScore = score; best = side; }
        });
        placed.push(cand[best]);
        var g = pins[it.n], tx = g.querySelector('.pin-label');
        if (tx) { var a = labelAttrs(best); Object.keys(a).forEach(function (k) { tx.setAttribute(k, a[k]); }); }
      });
    }

    function refit() {
      var tv = targetView();
      placeLabels(tv);
      cancelAnimationFrame(raf);
      var same = Math.abs(tv.k - view.k) < 0.01 && Math.abs(tv.t[0] - view.t[0]) < 0.05 && Math.abs(tv.t[1] - view.t[1]) < 0.05;
      if (same) { applyView(); return; }
      if (!fitted || UI_reduced() || (global.document && document.hidden)) { view = { k: tv.k, t: tv.t.slice() }; fitted = true; applyView(); return; }
      var from = { k: view.k, t: view.t.slice() }, t0 = performance.now(), dur = 380;
      (function step(now) {
        var p = Math.min(1, (now - t0) / dur); p = 1 - Math.pow(1 - p, 3);
        view = { k: from.k * Math.pow(tv.k / from.k, p), t: [from.t[0] + (tv.t[0] - from.t[0]) * p, from.t[1] + (tv.t[1] - from.t[1]) * p] };
        applyView();
        if (p < 1) raf = requestAnimationFrame(step);
      })(t0);
    }
    var pending = false;
    function schedule() { if (pending) return; pending = true; Promise.resolve().then(function () { pending = false; refit(); }); }
    function UI_reduced() { return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); }

    function setLabel(names) {
      var base = opts.label || 'World map';
      svg.setAttribute('aria-label', names.length ? base + '. Cities: ' + names.join(', ') + '.' : base + '. No cities yet.');
    }

    /* Inside .pin the unit is one screen pixel, so labels stay readable on a small map. */
    function updateScale() {
      var r = svg.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var s = Math.min(r.width / W, r.height / H);
      if (Math.abs(s - sPx) > 0.001) { sPx = s; svg.style.setProperty('--k', (1 / s).toFixed(4)); if (order.length) placeLabels(targetView()); }
    }
    if (global.ResizeObserver) new ResizeObserver(updateScale).observe(host); else global.addEventListener('resize', updateScale);
    updateScale();

    function labelAttrs(side) {
      var d = { r: [11, 4, 'start'], l: [-11, 4, 'end'], t: [0, -13, 'middle'], b: [0, 22, 'middle'] }[side || 'r'];
      return { x: d[0], y: d[1], 'text-anchor': d[2] };
    }

    function makePin(c) {
      var db = lookup(c);
      var g = el('g', { 'class': 'pin', 'data-city': c.name });
      var body = el('g', { 'class': 'pin-body' }, g);
      el('circle', { 'class': 'pin-ring', r: 12 }, body);
      el('circle', { 'class': 'pin-dot', r: 6.5 }, body);
      var ev = el('g', { 'class': 'pin-ev', transform: 'translate(9,-9)' }, body);
      el('path', { d: 'M0 -6.5 L6.5 0 L0 6.5 L-6.5 0 Z' }, ev);
      if (opts.labels !== false) { var t = el('text', Object.assign({ 'class': 'pin-label' }, labelAttrs('r')), body); t.textContent = c.name; }
      g._ll = [db.lat, db.lng]; g._body = body;
      return g;
    }

    function drawRoute() {
      if (opts.route === false || order.length < 2) { route.setAttribute('d', ''); return; }
      route.setAttribute('d', 'M' + order.map(function (n) { var p = pins[n]._xy; return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L'));
    }

    return {
      svg: svg,
      setCountries: function (codes) {
        countries = codes.slice();
        var nums = {}; codes.forEach(function (cc) { if (COUNTRIES[cc]) nums[COUNTRIES[cc].num] = true; });
        feats.forEach(function (x, i) { landEls[i].classList.toggle('is-on', !!(x.num != null && nums[x.num])); });
        schedule();
      },
      /* list: [{ name, must, events }] in the order the traveler added them */
      setCities: function (list) {
        cityList = list.slice();
        var names = list.map(function (c) { return c.name; });
        Object.keys(pins).forEach(function (n) { if (names.indexOf(n) === -1) { pinsG.removeChild(pins[n]); delete pins[n]; } });
        var fresh = 0;
        list.forEach(function (c) {
          if (!lookup(c)) return;
          var g = pins[c.name];
          if (!g) {
            g = pins[c.name] = makePin(c); pinsG.appendChild(g);
            g._body.classList.add('is-new');
            if (opts.stagger) g._body.style.setProperty('--delay', (fresh++ * 90) + 'ms');
            else if (!rendered) g._body.classList.remove('is-new');
          }
          g.classList.toggle('is-must', !!c.must);
          g.classList.toggle('has-ev', !!(c.events && c.events > 0));
        });
        order = names.filter(function (n) { return pins[n]; });
        rendered = true; setLabel(names); updateScale(); schedule();
      },
      pulse: function (name) {
        var g = pins[name]; if (!g) return;
        g.classList.remove('is-pulse'); void g.getBoundingClientRect(); g.classList.add('is-pulse');
      }
    };
  }

  global.LayoverMapD3 = { COUNTRIES: COUNTRIES, CITY_DB: CITY_DB, CITIES_BY_COUNTRY: CITIES_BY_COUNTRY, TOP: TOP, COUNTRY_LIST: COUNTRY_LIST, searchCountries: searchCountries, flag: flag, create: create };
})(window);
