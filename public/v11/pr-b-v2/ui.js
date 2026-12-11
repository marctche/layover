/* Layover PR B mockup v3: small shared helpers (not part of the real app).
   Band function, number tweens, toast with Undo, View Transitions wrapper, the budget picker,
   the invite postcard. Demo data for the whole mockup lives in UI.DEMO.

   PRIVACY RULE FOR THIS FILE: only the viewer's own amount (Alex) exists as a number.
   Every other member is stored as a band index and nothing else. */
(function (g) {
  'use strict';
  var UI = {};
  UI.$ = function (s, r) { return (r || document).querySelector(s); };
  UI.$$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  UI.reduced = function () { return !!(g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches); };

  /* ---------- bands (one place) ---------- */
  UI.BANDS = ['Under $2,000', '$2,000 to $3,000', '$3,000 to $4,000', '$4,000 or more'];
  UI.bandOf = function (n) { return n < 2000 ? 0 : n < 3000 ? 1 : n < 4000 ? 2 : 3; };
  UI.money = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };

  /* ---------- dates ---------- */
  UI.DAY = 86400000;
  UI.nightsBetween = function (a, b) { return Math.round((b - a) / UI.DAY); };
  UI.addDays = function (d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); };
  UI.sameDay = function (a, b) { return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); };
  UI.fmt = function (d, withYear) { return d.toLocaleDateString('en-US', withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' }); };
  UI.iso = function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  UI.parseIso = function (s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  UI.fmtRange = function (a, b) { return UI.fmt(a) + ' to ' + UI.fmt(b, true); };
  UI.fmtEvent = function (e) { return UI.sameDay(e.start, e.end) ? UI.fmt(e.start) : UI.fmt(e.start) + ' to ' + UI.fmt(e.end); };

  /* ---------- motion ---------- */
  /* View transition with a direction (1 forward, -1 back) that the CSS reads from html[data-dir]. */
  UI.vt = function (fn, dir) {
    var root = document.documentElement;
    if (document.startViewTransition && !UI.reduced()) {
      try {
        root.dataset.dir = dir < 0 ? 'back' : 'fwd';
        var t = document.startViewTransition(fn);
        var clear = function () { delete root.dataset.dir; };
        if (t && t.finished) t.finished.then(clear, clear);
        return t;
      } catch (e) { /* fall through */ }
    }
    fn();
    return null;
  };
  /* Fallback for browsers without View Transitions: slide the new section in. */
  UI.slideIn = function (node, dir) {
    if (!node || UI.reduced() || !node.animate) return;
    node.animate([{ opacity: 0, transform: 'translateX(' + (dir < 0 ? -28 : 28) + 'px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)' });
  };

  /* FLIP: run fn (which changes the DOM), then glide every keyed element from its old place to its new one.
     [data-flip-group] elements move on their own; [data-flip] elements inside one move relative to it, so the two never double up. */
  function flipKey(el) { return el.getAttribute('data-flip-group') != null ? 'g' + el.getAttribute('data-flip-group') : 'c' + el.getAttribute('data-flip'); }
  UI.flip = function (root, fn) {
    var keyed = function () { return UI.$$('[data-flip-group],[data-flip]', root); };
    var first = {};
    function rel(el) {
      var r = el.getBoundingClientRect(), gp = el.hasAttribute('data-flip') ? el.closest('[data-flip-group]') : null;
      if (gp) { var gr = gp.getBoundingClientRect(); return { x: r.left - gr.left, y: r.top - gr.top }; }
      return { x: r.left, y: r.top };
    }
    keyed().forEach(function (el) { first[flipKey(el)] = rel(el); });
    var had = Object.keys(first).length > 0;
    fn();
    if (UI.reduced() || !had || !Element.prototype.animate) return;
    keyed().forEach(function (el) {
      var f = first[flipKey(el)], l = rel(el);
      if (!f) { if (el.hasAttribute('data-flip-skip')) return; el.animate([{ opacity: 0, transform: 'scale(0.94)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.7,.2,1)' }); return; }
      var dx = f.x - l.x, dy = f.y - l.y; if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.7,.2,1)' });
    });
  };

  /* Number roll: the old value slides out, the new one slides in. node is an aria-hidden container. dir 1 = up. */
  UI.roll = function (node, text, dir) {
    text = String(text);
    var cur = UI.$$('.roll-i', node).pop();
    if (!cur) { node.innerHTML = '<span class="roll-i">' + text + '</span>'; return; }
    if (cur.textContent === text) return;
    UI.$$('.roll-i', node).forEach(function (n) { if (n !== cur) n.remove(); });
    if (UI.reduced() || !cur.animate) { cur.textContent = text; return; }
    var nx = document.createElement('span'); nx.className = 'roll-i'; nx.textContent = text; node.appendChild(nx);
    var d = dir < 0 ? -1 : 1, ease = { duration: 200, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'forwards' };
    cur.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(' + (-60 * d) + '%)', opacity: 0 }], ease).onfinish = function () { cur.remove(); };
    nx.animate([{ transform: 'translateY(' + (60 * d) + '%)', opacity: 0 }, { transform: 'none', opacity: 1 }], ease);
  };
  /* Count to a number in about 200 ms. Writes to value for inputs, textContent otherwise. */
  UI.tween = function (node, to, o) {
    o = o || {};
    var fmt = o.fmt || String, isInput = 'value' in node && node.tagName === 'INPUT';
    function write(v) { if (isInput) node.value = fmt(v); else node.textContent = fmt(v); }
    var from = node._tv != null ? node._tv : (o.from != null ? o.from : to);
    node._tv = to; cancelAnimationFrame(node._raf);
    if (UI.reduced() || from === to) { write(to); return; }
    var t0 = performance.now(), dur = o.dur || 200;
    (function step(t) {
      var p = Math.min(1, (t - t0) / dur); p = 1 - Math.pow(1 - p, 3);
      write(Math.round(from + (to - from) * p));
      if (p < 1) node._raf = requestAnimationFrame(step);
    })(t0);
  };

  /* ---------- toast with Undo ---------- */
  var toastEl, toastTimer, undoFn = null;
  function ensureToast() {
    if (toastEl) return toastEl;
    toastEl = document.createElement('div');
    toastEl.className = 'toast toast-action'; toastEl.setAttribute('role', 'status'); toastEl.setAttribute('aria-live', 'polite');
    toastEl.innerHTML = '<span class="toast-msg"></span><button type="button" class="toast-undo" hidden>Undo</button>';
    document.body.appendChild(toastEl);
    toastEl.querySelector('.toast-undo').addEventListener('click', function () { var f = undoFn; UI.hideToast(); if (f) f(); });
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && undoFn && tag !== 'input' && tag !== 'textarea') { e.preventDefault(); var f = undoFn; UI.hideToast(); f(); }
    });
    return toastEl;
  }
  UI.toast = function (msg, o) {
    o = o || {}; var t = ensureToast();
    t.querySelector('.toast-msg').textContent = msg;
    var b = t.querySelector('.toast-undo'); b.hidden = !o.undo; undoFn = o.undo || null;
    t.classList.add('is-visible'); clearTimeout(toastTimer);
    toastTimer = setTimeout(UI.hideToast, o.ms || (o.undo ? 7000 : 2600));
  };
  UI.hideToast = function () { if (toastEl) toastEl.classList.remove('is-visible'); undoFn = null; clearTimeout(toastTimer); };

  /* ---------- demo data ---------- */
  var IC = g.LayoverIcons || { svg: function () { return ''; } };
  var LOCK = IC.svg('lock');
  UI.icon = IC.svg;
  UI.LOCK_SVG = LOCK;
  UI.CHECK_SVG = IC.svg('check');
  UI.DEMO = {
    title: 'Asia 2027',
    inviter: 'Maya',
    start: new Date(2027, 3, 9), end: new Date(2027, 3, 23),
    countries: ['JP', 'KR', 'CN', 'HK'],
    cities: [
      { name: 'Tokyo', country: 'JP', must: true, events: [{ id: 'e1', label: "Friend's wedding", start: new Date(2027, 3, 10), end: new Date(2027, 3, 10) }] },
      { name: 'Seoul', country: 'KR', must: false, events: [] },
      { name: 'Beijing', country: 'CN', must: false, events: [] },
      { name: 'Chongqing', country: 'CN', must: false, events: [] },
      { name: 'Shenzhen', country: 'CN', must: false, events: [] },
      { name: 'Hong Kong', country: 'HK', must: true, events: [{ id: 'e2', label: 'Concert', start: new Date(2027, 3, 20), end: new Date(2027, 3, 20) }] }
    ],
    /* Others are stored as a band index only. Alex is the viewer, so his own exact amount is known on his screens. */
    members: [
      { name: 'Maya', initials: 'MA', cls: 'avatar-a', role: 'Coordinator', band: 2 },
      { name: 'Jin', initials: 'JI', cls: 'avatar-b', role: 'Member', band: 1 },
      { name: 'Sam', initials: 'SA', cls: 'avatar-c', role: 'Member', band: null },
      { name: 'Alex', initials: 'AL', cls: 'avatar-d', role: 'Member', band: 1, you: true }
    ]
  };
  UI.VIEWER_EXACT = 2750; /* Alex's own amount, shown only to Alex */
  UI.viewerAmount = function () {
    try { var v = parseInt(localStorage.getItem('layover-v2-alex'), 10); if (v >= 0) return v; } catch (e) { /* ignore */ }
    return UI.VIEWER_EXACT;
  };
  UI.saveViewerAmount = function (v) { try { localStorage.setItem('layover-v2-alex', String(v)); } catch (e) { /* ignore */ } };

  /* ---------- header ---------- */
  UI.header = function (current) {
    var h = document.querySelector('.site-header'); if (!h) return;
    h.innerHTML = '<a class="wordmark" href="index.html">Layover</a>' +
      '<nav class="site-nav" aria-label="Main"><a href="trip.html"' + (current === 'trip' ? ' aria-current="page"' : '') + '>Trips</a></nav>' +
      '<span class="tag">Demo</span>' +
      (function () {
        /* setup is Maya (coordinator), the trip pages are Jin, the invite and budget flow is Alex (the friend joining) */
        var w = current === 'setup' ? ['avatar-a', 'Maya', 'MA'] : current === 'trip' ? ['avatar-b', 'Jin', 'JI'] : ['avatar-d', 'Alex', 'AL'];
        return '<span class="avatar avatar-sm ' + w[0] + '" role="img" aria-label="' + w[1] + '">' + w[2] + '</span>';
      })();
  };

  /* ---------- postcard (invite landing, also the setup preview) ---------- */
  /* d: { title, inviter, start, end, countries, cities:[{name,must,events:[]}], members:[{name,initials,cls}] } */
  UI.renderPostcard = function (host, d, o) {
    o = o || {};
    var M = g.LayoverMap, nights = UI.nightsBetween(d.start, d.end);
    var names = d.cities.map(function (c) { return c.name; });
    var who = d.members.map(function (m) { return m.name; });
    host.innerHTML =
      '<article class="postcard' + (o.stacked ? '' : ' is-wide') + '" aria-label="Trip invitation">' +
        '<div class="postcard-map"><div class="map-host" data-pc-map></div></div>' +
        '<div class="postcard-body">' +
          '<p class="postcard-from">' + d.inviter + ' invited you</p>' +
          '<h1 class="postcard-title" tabindex="-1" data-pc-title>' + d.title + '</h1>' +
          '<div class="flag-row" data-pc-flags></div>' +
          '<div><p class="postcard-dates"><span>' + UI.fmtRange(d.start, d.end) + '</span></p><p class="muted tabular"><span data-pc-nights>' + nights + '</span> nights</p></div>' +
          '<p class="postcard-cities">' + (names.length ? names.length + (names.length === 1 ? ' city: ' : ' cities: ') + names.join(', ') : 'No cities yet. Layover will suggest cities (preview only).') + '</p>' +
          '<div class="row" data-pc-who>' +
            '<div class="avatars" role="img" aria-label="' + who.join(', ') + (who.length === 1 ? ' is' : ' are') + ' in">' +
              d.members.map(function (m) { return '<span class="avatar ' + m.cls + '" aria-hidden="true">' + m.initials + '</span>'; }).join('') + '</div>' +
            '<p class="text-sm muted">' + (who.length === 1 ? who[0] + ' is in' : who.slice(0, -1).join(', ') + ' and ' + who[who.length - 1] + ' are in') + '</p>' +
          '</div>' +
          '<div data-pc-cta></div>' +
        '</div>' +
      '</article>';
    var flags = host.querySelector('[data-pc-flags]');
    d.countries.forEach(function (c, i) {
      var s = document.createElement('span'); s.className = 'flag-in'; s.style.animationDelay = (i * 80) + 'ms';
      s.innerHTML = M.flag(c, { big: true }); s.title = M.COUNTRIES[c].name; flags.appendChild(s);
      var t = document.createElement('span'); t.className = 'text-sm'; t.textContent = M.COUNTRIES[c].name; t.style.marginRight = '8px';
      s.appendChild(t); s.style.display = 'inline-flex'; s.style.alignItems = 'center'; s.style.gap = '6px';
    });
    var map = M.create(host.querySelector('[data-pc-map]'), { stagger: true, label: 'Map of the trip', editable: false });
    map.setCountries(d.countries);
    map.setCities(d.cities.map(function (c) { return { name: c.name, must: c.must, events: c.events.length, eventText: c.events.map(function (e) { return e.label + ', ' + UI.fmtEvent(e); }) }; }));
    return { map: map, cta: host.querySelector('[data-pc-cta]'), title: host.querySelector('[data-pc-title]') };
  };

  /* ---------- budget picker: slider and exact field in sync, dot glides into its band ---------- */
  var bpN = 0;
  /* o: { value: number|null, others: [bandIndex,...] (anonymous, no amounts), onChange(value|null, bandIdx|null) } */
  UI.BudgetPicker = function (root, o) {
    var SMIN = 500, SMAX = 5500, STEP = 50, id = 'bp' + (++bpN);
    var value = o.value == null ? null : o.value;
    root.classList.add('bp');
    root.innerHTML =
      '<p class="lock-note bp-privacy">' + LOCK + '<span>Only you see the amount. Others see the band.</span></p>' +
      '<div class="field"><label class="label" for="' + id + '-n">Your budget for this trip, in USD</label>' +
        '<div class="input-prefix" style="max-width:240px"><span>$</span><input id="' + id + '-n" type="text" inputmode="numeric" autocomplete="off" placeholder="2,750" aria-describedby="' + id + '-h ' + id + '-e"></div>' +
        '<p class="help" id="' + id + '-h">Soft target: routes over it are flagged, not hidden. Only you can raise it.</p>' +
        '<p class="error" id="' + id + '-e" role="alert" hidden></p></div>' +
      '<div class="field"><label class="label" for="' + id + '-s">Or slide to a band</label>' +
        '<div class="bp-slider"><input id="' + id + '-s" class="slider is-untouched" type="range" min="' + SMIN + '" max="' + SMAX + '" step="' + STEP + '" value="2500" aria-describedby="' + id + '-sh">' +
          '<div class="bp-thumb" aria-hidden="true"><span class="bp-bubble tabular"></span><span class="bp-knob"></span></div>' +
          '<div class="ticks" aria-hidden="true">' +
            [2000, 3000, 4000].map(function (b) { return '<span class="tick" data-b="' + b + '" style="--at:calc(' + ((b - SMIN) / (SMAX - SMIN)) + ' * 100%)">' + UI.money(b) + '</span>'; }).join('') +
          '</div></div>' +
        '<p class="sr-only" id="' + id + '-sh">Drag and it snaps to a band edge. Arrow keys move by $50. Page Up and Page Down jump between bands.</p></div>' +
      '<div class="stack-sm"><p class="label" id="' + id + '-rl">What the group sees</p>' +
        '<div class="ramp" role="group" aria-labelledby="' + id + '-rl">' +
          '<div class="ramp-cols">' +
            UI.BANDS.map(function (b, i) { return '<div class="ramp-col band-' + (i + 1) + '" data-b="' + i + '"><span>' + b.replace(' to ', '<br>to ').replace('Under ', 'Under<br>').replace(' or more', '<br>or more') + '</span></div>'; }).join('') +
          '</div>' +
          '<div class="ramp-dots" aria-hidden="true"></div>' +
        '</div>' +
        '<p class="bp-status" id="' + id + '-st" aria-live="polite"></p></div>';

    var num = root.querySelector('#' + id + '-n'), sl = root.querySelector('#' + id + '-s'),
        err = root.querySelector('#' + id + '-e'), st = root.querySelector('#' + id + '-st'),
        dots = root.querySelector('.ramp-dots'), cols = UI.$$('.ramp-col', root);
    var other = (o.others || []).map(function (b) { var d = document.createElement('span'); d.className = 'dot dot-other'; dots.appendChild(d); return { band: b, el: d }; });
    var you = document.createElement('span'); you.className = 'dot dot-you'; you.textContent = 'You'; dots.appendChild(you);

    function clamp(v) { return Math.max(SMIN, Math.min(SMAX, v)); }

    /* Thumb: a visual knob that follows the value on a damped spring, so a snap settles instead of jumping. */
    var thumb = root.querySelector('.bp-thumb'), bubble = root.querySelector('.bp-bubble'), BOUNDS = [2000, 3000, 4000], SNAP = 140;
    var spr = { x: (2500 - SMIN) / (SMAX - SMIN), v: 0, t: (2500 - SMIN) / (SMAX - SMIN), raf: 0, last: 0 };
    function paintThumb() { thumb.style.setProperty('--f', spr.x.toFixed(4)); }
    function springStep(now) {
      var dt = Math.min(0.034, Math.max(0.001, (now - spr.last) / 1000)); spr.last = now;
      var a = -300 * (spr.x - spr.t) - 21 * spr.v; spr.v += a * dt; spr.x += spr.v * dt; paintThumb();
      if (Math.abs(spr.x - spr.t) < 0.0003 && Math.abs(spr.v) < 0.005) { spr.x = spr.t; spr.v = 0; spr.raf = 0; paintThumb(); return; }
      spr.raf = requestAnimationFrame(springStep);
    }
    function moveThumb(v, instant) {
      spr.t = (clamp(v) - SMIN) / (SMAX - SMIN);
      if (instant || UI.reduced()) { cancelAnimationFrame(spr.raf); spr.raf = 0; spr.x = spr.t; spr.v = 0; paintThumb(); return; }
      if (!spr.raf) { spr.last = performance.now(); spr.raf = requestAnimationFrame(springStep); }
    }
    var dragging = false, snapped = null;
    function tick(b) {
      var t = root.querySelector('.tick[data-b="' + b + '"]');
      if (UI.reduced()) return;
      if (t && t.animate) t.animate([{ transform: 'translateX(-50%) scale(1)' }, { transform: 'translateX(-50%) scale(1.3)', offset: 0.35 }, { transform: 'translateX(-50%) scale(1)' }], { duration: 300, easing: 'cubic-bezier(.34,1.56,.64,1)' });
      if (thumb.animate) thumb.querySelector('.bp-knob').animate([{ transform: 'scale(1.12)' }, { transform: 'scale(0.92)', offset: 0.4 }, { transform: 'scale(1.12)' }], { duration: 260, easing: 'ease-out' });
    }
    function snapDrag(v) {
      var hit = null; BOUNDS.forEach(function (b) { if (Math.abs(v - b) <= SNAP) hit = b; });
      if (hit !== null) { if (snapped !== hit) { snapped = hit; tick(hit); } return hit; }
      snapped = null; return v;
    }
    function setBubble(v) { if (bubble) UI.tween(bubble, v, { fmt: UI.money, dur: 140, from: v }); }
    function layout() {
      var lists = [[], [], [], []];
      other.forEach(function (d) { lists[d.band].push(d.el); });
      if (value != null) lists[UI.bandOf(value)].push(you);
      lists.forEach(function (arr, b) {
        arr.forEach(function (n, j) {
          var left = 'calc(' + (b * 25 + 12.5) + '% + ' + ((j - (arr.length - 1) / 2) * 30) + 'px)';
          if (n === you && !you.classList.contains('is-set')) { you.style.transition = 'none'; you.style.left = left; void you.offsetWidth; you.style.transition = ''; }
          else n.style.left = left;
        });
      });
      you.classList.toggle('is-set', value != null);
      cols.forEach(function (c, i) { c.classList.toggle('is-mine', value != null && UI.bandOf(value) === i); });
    }
    function status() {
      if (value == null) { st.textContent = 'Your dot appears once you set an amount.'; return; }
      var b = UI.bandOf(value), same = other.filter(function (d) { return d.band === b; }).length;
      st.textContent = 'Others see: ' + UI.BANDS[b] + (same ? '. ' + same + (same === 1 ? ' other member is' : ' other members are') + ' in this band.' : '.');
    }
    function sync(fromField, snapTween) {
      if (value != null) {
        sl.value = String(clamp(Math.round(value / STEP) * STEP)); sl.classList.remove('is-untouched');
        moveThumb(value, !!o.instant); setBubble(value);
        sl.setAttribute('aria-valuetext', UI.money(value) + ', band ' + UI.BANDS[UI.bandOf(value)]);
        if (!fromField) { if (snapTween) UI.tween(num, value, { fmt: function (v) { return v.toLocaleString('en-US'); } }); else { num.value = value.toLocaleString('en-US'); num._tv = value; } }
      } else sl.removeAttribute('aria-valuetext');
      layout(); status();
      if (o.onChange) o.onChange(value, value == null ? null : UI.bandOf(value));
    }
    function showErr(msg) { err.hidden = !msg; err.textContent = msg || ''; num.setAttribute('aria-invalid', msg ? 'true' : 'false'); }

    num.addEventListener('input', function () {
      var raw = num.value.trim();
      if (!raw) { value = null; showErr(''); sync(true); return; }
      if (/[^\d,\s]/.test(raw)) { value = null; showErr('Enter a whole number, like 2,750.'); sync(true); return; }
      var n = parseInt(raw.replace(/[^\d]/g, ''), 10);
      if (!(n >= 0) || n > 99999) { value = null; showErr('Enter an amount under $100,000.'); sync(true); return; }
      value = n; showErr(''); sync(true);
    });
    num.addEventListener('blur', function () { if (value != null) { num.value = value.toLocaleString('en-US'); num._tv = value; } });
    sl.addEventListener('pointerdown', function () { dragging = true; thumb.classList.add('is-drag'); });
    function endDrag() { dragging = false; snapped = null; thumb.classList.remove('is-drag'); }
    sl.addEventListener('pointerup', function () { endDrag(); if (value == null) { value = parseInt(sl.value, 10); showErr(''); sync(false); } });
    sl.addEventListener('pointercancel', endDrag); sl.addEventListener('blur', endDrag);
    sl.addEventListener('input', function () {
      var v = parseInt(sl.value, 10);
      if (dragging) { v = snapDrag(v); sl.value = String(clamp(Math.round(v / STEP) * STEP)); }
      value = v; showErr(''); sync(false);
    });
    sl.addEventListener('keydown', function (e) {
      if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
      e.preventDefault();
      var cur = value == null ? parseInt(sl.value, 10) : value, bounds = [2000, 3000, 4000], t;
      if (e.key === 'PageUp') { t = SMAX; bounds.slice().reverse().forEach(function (b) { if (b > cur) t = b; }); }
      else { t = SMIN; bounds.forEach(function (b) { if (b < cur) t = b; }); }
      value = t; showErr(''); sync(false, true); tick(t);
    });

    moveThumb(value == null ? 2500 : value, true);
    sync(false);
    if (value == null) { num.value = ''; }
    return {
      get: function () { return value; },
      band: function () { return value == null ? null : UI.bandOf(value); },
      focus: function () { num.focus(); }
    };
  };

  /* Inline flag from window.LayoverFlags. Flag SVGs reuse <defs> ids, so every instance gets its own ids. */
  var flagN = 0;
  UI.flag = function (cc, o) {
    o = o || {}; var cls = 'flag' + (o.big ? ' flag-lg' : ''), body = (g.LayoverFlags || {})[cc];
    if (!body) return '<svg class="' + cls + '" viewBox="0 0 640 480" aria-hidden="true"><rect width="640" height="480" fill="#d9dde3"/></svg>';
    var n = ++flagN;
    (body.match(/\bid="[^"]+"/g) || []).map(function (x) { return x.slice(4, -1); }).forEach(function (id) {
      body = body.split('id="' + id + '"').join('id="' + id + '-u' + n + '"').split('#' + id + ')').join('#' + id + '-u' + n + ')').split('href="#' + id + '"').join('href="#' + id + '-u' + n + '"');
    });
    return '<svg class="' + cls + '" viewBox="0 0 640 480" aria-hidden="true">' + body + '</svg>';
  };

  g.UI = UI;
})(window);
