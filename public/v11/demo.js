/* Demo mode (/demo). Loads last on every demo page. The v11 page scripts run unchanged on the demo trip; this file
   answers the calls they would send to the server (saving a ranking, advancing, refreshing, inviting) from the
   browser, keeps the demo state in one cookie the server reads, and adds the persona switcher and Reset.
   Nothing here calls anything outside this site. */
(function (g) {
  'use strict';
  var doc = document, D = g.LAYOVER_DEMO;
  if (!D) return;
  var COOKIE = D.cookie || 'layover_demo';
  var state = D.state;

  function writeCookie() {
    doc.cookie = COOKIE + '=' + encodeURIComponent(JSON.stringify(state)) + '; path=/; max-age=31536000; samesite=lax';
  }
  function clearCookie() { doc.cookie = COOKIE + '=; path=/; max-age=0; samesite=lax'; }
  g.LayoverDemo = {
    state: function () { return state; },
    save: function (fn) { fn(state); writeCookie(); }
  };

  var realFetch = g.fetch.bind(g);
  function reply(body, status) {
    return Promise.resolve(new Response(JSON.stringify(body), { status: status || 200, headers: { 'content-type': 'application/json' } }));
  }
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (_) {} return null; }
  var NAMES = ['Tokyo', 'Seoul', 'Beijing', 'Chongqing', 'Shenzhen', 'Hong Kong'];

  function trip(path, method, opts) {
    var body = {};
    try { body = opts && opts.body ? JSON.parse(opts.body) : {}; } catch (_) {}
    if (path === 'rank') {
      ss('layover-demo-prev-order', JSON.stringify(D.order));
      state.boards[state.who] = { loveIt: body.loveIt || [], sure: body.sure || [], pass: body.pass || [] };
      writeCookie();
      return reply({ ok: true });
    }
    if (path === 'advance') { state.advanced = true; writeCookie(); return reply({ ok: true, stage: 'compare_routes' }); }
    if (path === 'voting') { state.advanced = false; delete state.boards.sam; writeCookie(); return reply({ ok: true }); }
    if (path === 'lab') return realFetch('/api/demo/lab', opts);
    if (path === 'invite') return reply({ ok: true, inviteLink: g.location.origin + '/demo?join=demo-invite' });
    if (path === 'refresh') {
      if (method === 'POST') { ss('layover-demo-refresh', JSON.stringify({ id: 'r' + Date.now(), t: Date.now() })); return reply({ ok: true }, 202); }
      var r = null; try { r = JSON.parse(ss('layover-demo-refresh') || 'null'); } catch (_) {}
      return reply({ run: r ? { id: r.id, status: Date.now() - r.t > 2500 ? 'succeeded' : 'running' } : null });
    }
    if (path === 'pricing-progress') {
      var t0 = Number(ss('layover-demo-pricing') || 0);
      if (!t0) { t0 = Date.now(); ss('layover-demo-pricing', String(t0)); }
      var el = Date.now() - t0;
      var cities = NAMES.map(function (n, i) { return { name: n, state: el > 700 * (i + 1) ? 'priced' : 'pending' }; });
      var done = el > 5000;
      return reply({ state: done ? 'done' : 'running', proceed: done, reason: 'done', flights: done ? 'done' : 'pending', cities: cities });
    }
    return reply({ error: 'Not part of the demo.' }, 400);
  }

  g.fetch = function (url, opts) {
    var u = typeof url === 'string' ? url : (url && url.url) || '';
    var method = ((opts && opts.method) || 'GET').toUpperCase();
    var m = /^\/api\/v11\/trips\/demo\/([a-z-]+)/.exec(u);
    if (m) return trip(m[1], method, opts);
    if (u === '/api/v11/trips' && method === 'POST') {
      /* Setup submit: nothing is saved. A fresh demo starts, with a short fake pricing wait. */
      clearCookie(); state = null; ss('layover-demo-pricing', null); ss('layover-demo-prev-order', null);
      return new Promise(function (ok) { setTimeout(function () { ok(new Response(JSON.stringify({ tripId: 'demo', inviteLink: g.location.origin + '/demo?join=demo-invite' }), { status: 200, headers: { 'content-type': 'application/json' } })); }, 1200); });
    }
    if (u === '/api/v11/price-alerts/read') return reply({ ok: true });
    return realFetch(url, opts);
  };

  /* ---------- controls ---------- */
  var css = doc.createElement('style');
  css.textContent =
    '#demo-bar{position:fixed;top:10px;left:10px;z-index:60;display:flex;align-items:center;gap:6px;padding:4px;border:1px solid var(--border,#ddd);border-radius:10px;background:var(--bg,#faf9f6);font-size:12px;color:var(--muted-fg,#666)}' +
    '#demo-bar select,#demo-bar button{font:inherit;font-size:12px;height:26px;border:1px solid var(--border,#ddd);border-radius:6px;background:var(--card,#fff);color:var(--fg,#111);padding:0 8px}' +
    '#demo-bar button{cursor:pointer;width:auto}#demo-bar select{width:auto;min-width:0;margin:0}#demo-bar label{display:flex;align-items:center;gap:6px;padding-left:6px;white-space:nowrap;margin:0}' +
    '#lab-ask .ai-e__eg{position:static!important;display:flex!important;padding:0!important;border:0!important;box-shadow:none!important;background:none!important}#new-leg-note[hidden],#lab-extra[hidden]{display:none!important}' +
    '[data-add-price]{display:none!important}' +
    '#demo-tag2{position:fixed;left:12px;bottom:10px;z-index:50;font-size:11px;color:var(--muted-fg,#666);pointer-events:none}' +
    '@media (max-width:1100px){#demo-bar{top:auto;bottom:8px;left:auto;right:8px}#demo-tag2{display:none}}';
  doc.head.appendChild(css);
  var bar = doc.createElement('div');
  bar.id = 'demo-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Demo controls');
  bar.innerHTML = '<label>Viewing as <select id="demo-who" aria-label="View as">' + D.members.map(function (m) {
      return '<option value="' + m.id + '"' + (m.id === D.who ? ' selected' : '') + '>' + m.name + (m.coordinator ? ' (coordinator)' : '') + '</option>';
    }).join('') + '</select></label><button type="button" id="demo-reset">Reset demo</button>';
  doc.body.appendChild(bar);
  var tag2 = doc.createElement('p'); tag2.id = 'demo-tag2'; tag2.textContent = 'Demo data. Every price is invented.'; doc.body.appendChild(tag2);
  bar.querySelector('#demo-who').addEventListener('change', function (e) {
    if (!state) return;
    state.who = e.target.value; writeCookie(); g.location.reload();
  });
  bar.querySelector('#demo-reset').addEventListener('click', function () {
    clearCookie(); ss('layover-demo-pricing', null); ss('layover-demo-prev-order', null); ss('layover-demo-refresh', null);
    g.location.href = '/demo';
  });

  /* ---------- everything stays inside /demo ---------- */
  Array.prototype.forEach.call(doc.querySelectorAll('form[action="/auth/sign-out"]'), function (f) { f.remove(); });
  doc.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.getAttribute('href');
    if (/^(\/trips|\/auth|\/sign-in|\/join|https?:)/.test(h)) { e.preventDefault(); g.location.href = '/demo'; }
  }, true);

  /* ---------- setup page: the trip opens on the demo trip's own loading screen ---------- */
  var see = doc.getElementById('see-trip');
  if (see) {
    var fix = function () { if (see.getAttribute('href') !== '/demo/pricing') see.setAttribute('href', '/demo/pricing'); };
    fix();
    new MutationObserver(fix).observe(see, { attributes: true, attributeFilter: ['href'] });
  }

  /* ---------- the group order settling after the last ranking ---------- */
  var prevRaw = ss('layover-demo-prev-order');
  var grid = doc.querySelector('.pc-grid');
  if (prevRaw && grid) {
    ss('layover-demo-prev-order', null);
    var prev = []; try { prev = JSON.parse(prevRaw); } catch (_) {}
    var cur = D.order;
    var reduce = g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prev.length && prev.join() !== cur.join() && !reduce) {
      var byId = {};
      Array.prototype.forEach.call(grid.children, function (li) { byId[li.getAttribute('data-pc')] = li; });
      var codeOf = {}; Object.keys(g.TRIP.cities).forEach(function (c) { codeOf[g.TRIP.cities[c].destId] = c; });
      var order = function (ids) { ids.forEach(function (id) { var li = byId[codeOf[id]]; if (li) grid.appendChild(li); }); };
      var open = function () {
        var cl = doc.querySelector('.nav__link[data-spy="cities"]'); if (cl) cl.click();
        requestAnimationFrame(function () {
          order(prev);
          var first = {}; Object.keys(byId).forEach(function (k) { first[k] = byId[k].getBoundingClientRect(); });
          order(cur);
          Object.keys(byId).forEach(function (k) {
            var a = first[k], b = byId[k].getBoundingClientRect();
            var dx = a.left - b.left, dy = a.top - b.top;
            if (!dx && !dy) return;
            byId[k].animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(0.16,1,0.3,1)', delay: 250 });
          });
          var cs = doc.getElementById('cities'); if (cs) cs.scrollIntoView({ block: 'start' });
        });
      };
      setTimeout(open, 300);
    }
  }
})(window);
