/* Layover v9 directions: shared map plumbing. Each direction draws its own look on top.
   Needs d3-array, d3-geo, topojson-client, vendor/world-data.js (Natural Earth 50m) and vendor/flags-lite.js.

   LMap.mount(host, draw)        draws an <svg> sized to the host box, redraws on resize.
                                 draw(m) gets m = { w, h, svg, proj, path, pos(id), ... } after m.fit().
   m.fit(ids, pad)               Mercator fitted to the given city ids, pad = {t, r, b, l} in px.
   m.land() / m.countries(ids)   path data for all land or for chosen ISO numeric ids.
   m.coast() / m.borders()       coastline-only mesh / internal borders mesh (no fill needed).
   m.graticule(step)             path data for a lat/long grid.
   m.dots(step, inset)           dot-matrix sample of land: [[x, y], ...] (offscreen canvas test).
   m.flag(parent, cc, x, y, r)   round flag clipped to a circle.
   m.kmPer(px)                   real km covered by px pixels at the map centre (for scale bars).
   m.bearingTo(lng, lat)         screen angle (deg, 0 = east, counter-clockwise up) from the map centre
                                 along the great circle towards a point (for off-map markers). */
(function (g) {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', uid = 0, WORLD = null;

  function el(name, attrs, parent) {
    var e = document.createElementNS(NS, name);
    if (attrs) for (var k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function world() {
    if (!WORLD) {
      var topo = g.LayoverWorld, obj = topo.objects.countries;
      WORLD = {
        topo: topo,
        feats: topojson.feature(topo, obj).features.filter(function (f) { return +f.id !== 10; }),
        coast: topojson.mesh(topo, obj, function (a, b) { return a === b; }),
        borders: topojson.mesh(topo, obj, function (a, b) { return a !== b; })
      };
    }
    return WORLD;
  }

  function mount(host, draw) {
    var last = '';
    function run() {
      var w = Math.round(host.clientWidth), h = Math.round(host.clientHeight);
      if (!w || !h) return;
      var key = w + 'x' + h;
      if (key === last) return;
      last = key;
      host.textContent = '';
      var svg = el('svg', { viewBox: '0 0 ' + w + ' ' + h, width: w, height: h, role: 'img',
        'aria-label': host.getAttribute('data-label') || 'Map' });
      var m = { w: w, h: h, svg: svg, el: el };
      m.fit = function (ids, pad) {
        var T = g.TRIP, pts = (ids || T.order).map(function (id) { var c = T.cities[id]; return [c.lng, c.lat]; });
        pad = pad || { t: 40, r: 40, b: 40, l: 40 };
        m.proj = d3.geoMercator().fitExtent([[pad.l, pad.t], [w - pad.r, h - pad.b]], { type: 'MultiPoint', coordinates: pts });
        m.proj.clipExtent([[-4, -4], [w + 4, h + 4]]);
        m.path = d3.geoPath(m.proj);
        return m;
      };
      m.pos = function (id) { var c = g.TRIP.cities[id]; var p = m.proj([c.lng, c.lat]); return { x: p[0], y: p[1] }; };
      m.at = function (lng, lat) { var p = m.proj([lng, lat]); return { x: p[0], y: p[1] }; };
      m.land = function () { return world().feats.map(function (f) { return m.path(f) || ''; }).join(''); };
      m.countries = function (ids) {
        return world().feats.filter(function (f) { return ids.indexOf(+f.id) >= 0; }).map(function (f) { return m.path(f) || ''; }).join('');
      };
      m.except = function (ids) {
        return world().feats.filter(function (f) { return ids.indexOf(+f.id) < 0; }).map(function (f) { return m.path(f) || ''; }).join('');
      };
      m.coast = function () { return m.path(world().coast) || ''; };
      m.borders = function () { return m.path(world().borders) || ''; };
      m.graticule = function (step) { return m.path(d3.geoGraticule().step([step || 5, step || 5])()) || ''; };
      m.dots = function (step, inset, only) {
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        var cx = cv.getContext('2d'), p = d3.geoPath(m.proj, cx), out = [];
        cx.fillStyle = '#000'; cx.beginPath();
        world().feats.forEach(function (f) { if (!only || only.indexOf(+f.id) >= 0) p(f); });
        cx.fill();
        var data = cx.getImageData(0, 0, w, h).data, s = step || 8, o = inset == null ? s / 2 : inset;
        for (var y = o; y < h; y += s) for (var x = o; x < w; x += s) {
          if (data[(Math.round(y) * w + Math.round(x)) * 4 + 3] > 127) out.push([x, y]);
        }
        return out;
      };
      m.flag = function (parent, cc, x, y, r) {
        var id = 'lf' + (++uid), gg = el('g', { 'class': 'flag' }, parent), par = cc === 'CN' ? 'xMinYMid slice' : 'xMidYMid slice';
        var cp = el('clipPath', { id: id }, gg); el('circle', { cx: x, cy: y, r: r }, cp);
        var inner = el('g', { 'clip-path': 'url(#' + id + ')' }, gg);
        var f = el('svg', { x: x - r, y: y - r, width: 2 * r, height: 2 * r, viewBox: '0 0 640 480', preserveAspectRatio: par }, inner);
        f.innerHTML = (g.LayoverFlags && g.LayoverFlags[cc]) || '';
        return gg;
      };
      m.kmPer = function (px) {
        var a = m.proj.invert([w / 2, h / 2]), b = m.proj.invert([w / 2 + px, h / 2]);
        return d3.geoDistance(a, b) * 6371;
      };
      m.bearingTo = function (lng, lat) {
        var c = m.proj.invert([w / 2, h / 2]);
        var step = d3.geoInterpolate(c, [lng, lat])(0.02);
        var p = m.proj(step);
        return Math.atan2(-(p[1] - h / 2), p[0] - w / 2) * 180 / Math.PI;
      };
      draw(m);
      host.appendChild(svg);
    }
    run();
    if (g.ResizeObserver) {
      var t;
      new ResizeObserver(function () {
        if (!last) { run(); return; }
        clearTimeout(t); t = setTimeout(run, 80);
      }).observe(host);
    }
  }

  /* round flag for HTML lists */
  function flagHTML(cc, cls) {
    var par = cc === 'CN' ? 'xMinYMid slice' : 'xMidYMid slice';
    return '<span class="flag' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><svg viewBox="0 0 640 480" preserveAspectRatio="' + par + '">' +
      ((g.LayoverFlags && g.LayoverFlags[cc]) || '') + '</svg></span>';
  }

  g.LMap = { mount: mount, el: el, flag: flagHTML };
})(window);
