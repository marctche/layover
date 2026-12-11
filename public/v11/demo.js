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
  if (state && state.proposals && state.proposals.taipei === 'accepted') NAMES.push('Taipei');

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
    '#demo-bar,#demo-bar *{box-sizing:border-box}' +
    '#demo-bar{position:fixed;top:10px;left:10px;z-index:60;display:flex;align-items:center;gap:6px;padding:4px;margin:0;height:36px;border:1px solid var(--border,var(--line,#ddd));border-radius:10px;background:var(--bg,#faf9f6);font:400 12px/1.2 Archivo,ui-sans-serif,system-ui,sans-serif;letter-spacing:0;color:var(--muted-fg,var(--muted,#666))}' +
    '#demo-bar select,#demo-bar button{font:inherit;font-size:12px;line-height:1.2;height:26px;min-height:0;width:auto;min-width:0;margin:0;border:1px solid var(--border,var(--line,#ddd));border-radius:6px;background-color:var(--card,#fff);background-image:none;color:var(--fg,var(--ink,#111));padding:0 8px;box-shadow:none;transform:none}' +
    '#demo-bar select{appearance:auto;-webkit-appearance:menulist;padding-right:4px}#demo-bar button{cursor:pointer}' +
    '#demo-bar label{display:flex;align-items:center;gap:6px;padding:0 0 0 6px;white-space:nowrap;margin:0;font:inherit;color:inherit}' +
    '.setup-top{padding-top:12px!important}.setup-nav{width:clamp(464px,34vw,520px)!important;height:48px!important;justify-content:space-between;margin:0!important}' +
    '@media (max-width:680px){.setup-nav{width:calc(100vw - 24px)!important;gap:12px!important;padding:0 12px!important}.setup-nav span{padding-left:12px!important}}' +
    '#lab-ask .ai-e__eg{position:static!important;display:flex!important;padding:0!important;border:0!important;box-shadow:none!important;background:none!important}#new-leg-note[hidden],#lab-extra[hidden]{display:none!important}' +
    '[data-add-price]{display:none!important}' +
    '.demo-prop{display:flex;gap:6px;flex-wrap:wrap}.demo-wait{font-size:var(--t-sm,13px);color:var(--muted-fg,#666)}' +
    '#demo-tag2{position:absolute;top:100%;left:8px;margin:4px 0 0;font-size:11px;color:var(--muted-fg,#666);white-space:nowrap}' +
    '@media (max-width:1160px){#demo-bar{top:auto;bottom:8px;left:auto;right:8px}#demo-tag2{display:none}}';
  doc.head.appendChild(css);
  var bar = doc.createElement('div');
  bar.id = 'demo-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Demo controls');
  bar.innerHTML = '<label>Viewing as <select id="demo-who" aria-label="View as">' + D.members.map(function (m) {
      return '<option value="' + m.id + '"' + (m.id === D.who ? ' selected' : '') + '>' + m.name + (m.coordinator ? ' (coordinator)' : '') + '</option>';
    }).join('') + '</select></label><button type="button" id="demo-reset">Reset demo</button>';
  doc.body.appendChild(bar);
  var tag2 = doc.createElement('p'); tag2.id = 'demo-tag2'; tag2.textContent = 'Demo data, invented prices'; bar.appendChild(tag2);
  bar.querySelector('#demo-who').addEventListener('change', function (e) {
    if (!state) return;
    state.who = e.target.value; writeCookie(); g.location.reload();
  });
  bar.querySelector('#demo-reset').addEventListener('click', function () {
    clearCookie(); ss('layover-demo-pricing', null); ss('layover-demo-prev-order', null); ss('layover-demo-refresh', null);
    g.location.href = '/demo/sign-in';
  });

  /* ---------- proposed cities: the coordinator accepts or declines, everyone else sees who is waiting ---------- */
  function answerProposal(id, answer) {
    if (!state) return;
    state.proposals = state.proposals || {};
    state.proposals[id] = answer; writeCookie();
    ss('layover-demo-toast', answer === 'accepted' ? 'Accepted. Alex and Casey have answered; Sam has one more city to rank.' : 'Declined. The city is off the map.');
    if (/\/demo\/cities\//.test(g.location.pathname) && answer === 'declined') g.location.href = '/demo#cities'; else g.location.reload();
  }
  g.LayoverDemo.proposalControls = function (id, name, canAnswer, coordinator) {
    if (!canAnswer) return '<span class="demo-wait">Waiting on ' + coordinator + '</span>';
    return '<span class="demo-prop"><button type="button" class="btn btn--accent btn--sm" data-prop="accepted" data-prop-id="' + id + '">Accept<span class="sr"> ' + name + '</span></button>' +
      '<button type="button" class="btn btn--outline btn--sm" data-prop="declined" data-prop-id="' + id + '">Decline<span class="sr"> ' + name + '</span></button></span>';
  };
  doc.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-prop]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    answerProposal(b.getAttribute('data-prop-id'), b.getAttribute('data-prop'));
  }, true);
  (D.proposals || []).forEach(function (p) {
    var act = doc.querySelector('#pc-' + p.code + ' .pc__act');
    if (!act) return;
    var coord = D.members.filter(function (m) { return m.coordinator; })[0];
    var me = D.members.filter(function (m) { return m.id === D.who; })[0];
    act.innerHTML = g.LayoverDemo.proposalControls(p.id, p.name, !!(me && me.coordinator), coord ? coord.name : 'the coordinator');
  });
  var pendingToast = ss('layover-demo-toast');
  if (pendingToast) { ss('layover-demo-toast', null); setTimeout(function () { var t = doc.getElementById('toast'); if (t) { t.textContent = pendingToast; t.classList.add('is-open'); setTimeout(function () { t.classList.remove('is-open'); }, 3600); } }, 400); }

  /* ---------- one word for it: rank. Who has ranked comes straight from the fixture ---------- */
  (function () {
    var mem = D.members_ranked || [];
    if (!mem.length) return;
    var done = mem.filter(function (m) { return m.ranked; }), todo = mem.filter(function (m) { return !m.ranked; });
    var names = function (a) { var n = a.map(function (m) { return m.name; }); return n.length < 2 ? n.join('') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]; };
    var me = mem.filter(function (m) { return m.id === D.who; })[0];
    function line() {
      if (!todo.length) return 'Everyone has ranked.';
      if (me && !me.ranked) {
        var others = done.filter(function (m) { return m.id !== D.who; });
        return (others.length ? names(others) + (others.length === 1 ? ' has' : ' have') + ' ranked. ' : '') + 'You haven’t yet.';
      }
      return 'Waiting on ' + names(todo) + '.';
    }
    var pct = Math.round(done.length / mem.length * 100), of = done.length + ' of ' + mem.length + ' have ranked';
    function apply() {
      var note = doc.getElementById('stage-note');
      if (note && D.stage === 'rank_cities') note.textContent = line();
      var bar = doc.getElementById('stage-bar');
      if (bar && D.stage === 'rank_cities') {
        bar.setAttribute('aria-label', 'Suggest and rank, members who have ranked'); bar.setAttribute('aria-valuemax', String(mem.length));
        bar.setAttribute('aria-valuenow', String(done.length)); bar.setAttribute('aria-valuetext', of);
        var fill = bar.querySelector('.is-now i'); if (fill) fill.style.width = pct + '%';
      }
      var rc = doc.querySelector('.rank-head__copy');
      if (rc && D.stage === 'rank_cities') {
        var isC = (D.members.filter(function (m) { return m.id === D.who; })[0] || {}).coordinator;
        rc.textContent = (isC ? 'Members rank the cities. ' : me ? 'Put the cities you want most at the top. ' : '') + line();
      }
      var c1 = doc.getElementById('step1-count'); if (c1) c1.textContent = of;
      var mt = doc.querySelector('#step-meter .meter__track');
      if (mt) { mt.setAttribute('aria-label', 'Members who have ranked'); mt.setAttribute('aria-valuemax', String(mem.length)); mt.setAttribute('aria-valuenow', String(done.length)); mt.setAttribute('aria-valuetext', of); var f = mt.querySelector('.meter__fill'); if (f) f.style.width = pct + '%'; }
      var mx = doc.querySelector('#step-meter .meter__text'); if (mx) mx.innerHTML = '<b>' + done.length + '</b> of ' + mem.length + ' have ranked';
      var sum = doc.getElementById('cities-sum');
      if (sum) {
        var prop = D.proposals || [];
        sum.textContent = prop.length ? prop.map(function (p) { return p.name; }).join(' and ') + (prop.length === 1 ? ' is' : ' are') + ' waiting on ' + (D.members.filter(function (m) { return m.coordinator; })[0] || {}).name + '.' : 'Every city is in the plan.';
      }
      /* Per-city answer rows: drop the "waiting" half, and the whole row where nobody answered (must-visit, fixed, proposed). */
      Array.prototype.forEach.call(doc.querySelectorAll('.ans'), function (a) {
        if (!a.querySelector('.split-bar span:not(.wait)')) { a.remove(); return; }
        Array.prototype.forEach.call(a.querySelectorAll('.ans__wait, .split-bar .wait'), function (x) { x.remove(); });
        var sb = a.querySelector('.split-bar');
        ['data-tip', 'aria-label'].forEach(function (k) { var v = sb && sb.getAttribute(k); if (v) sb.setAttribute(k, v.replace(/\.?\s*Not yet: [^.]*\.?/, '')); });
      });
    }
    var mo = new MutationObserver(function () { clearTimeout(mo.t); mo.t = setTimeout(run, 50); });
    function run() { mo.disconnect(); apply(); mo.observe(doc.body, { childList: true, subtree: true }); }
    run();
  })();

  /* ---------- sample trips on the home page do not open ---------- */
  doc.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#sample-"]');
    if (!a) return;
    e.preventDefault(); e.stopPropagation();
    var t = doc.getElementById('toast');
    if (t) { t.textContent = 'Sample trip. Only Asia \u201927 opens in this demo.'; t.classList.add('is-open'); setTimeout(function () { t.classList.remove('is-open'); }, 3200); }
  }, true);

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
