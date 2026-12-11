/* Shared UI chrome for v11-quiet mockups (home, rank, routes, lab).
   Provides icons, hoist-safe perforated 4:3 flag stamps, avatars, tooltips,
   floating menus/popovers, notifications, toast, and nav scroll state. */
(function (g) {
  'use strict';
  var doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };

  var ICONS = {
    chevrons: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    chevronUp: '<path d="m18 15-6-6-6 6"/>',
    arrowUp: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
    arrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    arrowLeft: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    bell: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
    arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    sliders: '<path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
    logout: '<path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>',
    star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    rotateCcw: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    eyeOff: '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
    grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>'
  };

  function icon(name, cls) {
    return '<svg class="i' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function hydrateIcons(root) {
    $$('svg.i[data-i]', root).forEach(function (s) {
      s.setAttribute('viewBox', '0 0 24 24');
      s.innerHTML = ICONS[s.getAttribute('data-i')] || '';
    });
  }

  var fid = 0;
  var HOIST_LEFT = { CN: 1 };
  var STAMP_BG = { CN: '#ee1c25', HK: '#EC1B2E', JP: '#ffffff', KR: '#ffffff', CA: '#d52b1e', PT: '#ff0000' };
  function flagPAR(cc) { return HOIST_LEFT[cc] ? 'xMinYMid slice' : 'xMidYMid slice'; }
  function rawFlag(cc) {
    var n = ++fid, raw = (g.LayoverFlags && g.LayoverFlags[cc]) || '';
    return raw.replace(/id="([^"]+)"/g, 'id="$1-' + n + '"')
      .replace(/url\(#([^)]+)\)/g, 'url(#$1-' + n + ')')
      .replace(/href="#([^"]+)"/g, 'href="#$1-' + n + '"');
  }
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
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;'); }
  function avatar(pid, cls, tip) {
    var T = g.TRIP, p = T && T.person(pid);
    if (!p) return '';
    return '<span class="avatar' + (cls ? ' ' + cls : '') + '" style="--h:' + p.hue + '"' +
      (tip ? ' data-tip="' + esc(tip) + '"' : '') + ' aria-hidden="true">' + p.name.charAt(0) + '</span>';
  }

  var toastT = 0;
  function toast(msg, ic) {
    var t = $('#toast');
    if (!t) return;
    t.innerHTML = icon(ic || 'check') + '<span></span>';
    t.lastChild.textContent = msg;
    t.classList.add('is-open');
    clearTimeout(toastT);
    toastT = setTimeout(function () { t.classList.remove('is-open'); }, 3200);
  }

  function initChrome() {
    var T = g.TRIP;
    hydrateIcons(doc);

    /* Tooltips */
    var tip = $('#tip');
    if (tip) {
      var timer = 0, owner = null, pending = null, warm = 0;
      var showTip = function (t) {
        clearTimeout(timer); pending = t;
        var delay = Date.now() - warm < 500 ? 0 : 320;
        timer = setTimeout(function () {
          pending = null; owner = t;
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
      };
      var hideTip = function () {
        clearTimeout(timer); pending = null;
        if (owner) { owner.removeAttribute('aria-describedby'); warm = Date.now(); }
        owner = null; tip.classList.remove('is-open'); tip.hidden = true;
      };
      var findTip = function (n) { return n && n.closest ? n.closest('[data-tip]') : null; };
      doc.addEventListener('pointerover', function (e) { var t = findTip(e.target); if (t && t !== owner) showTip(t); });
      doc.addEventListener('pointerout', function (e) { var t = findTip(e.target); if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) hideTip(); });
      doc.addEventListener('focusin', function (e) { var t = findTip(e.target); if (t && t.matches(':focus-visible')) showTip(t); });
      doc.addEventListener('focusout', function (e) { var t = findTip(e.target); if (t && (t === owner || t === pending)) hideTip(); });
      doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && owner) hideTip(); });
      addEventListener('scroll', hideTip, { passive: true });
    }

    /* Floating menus & popovers */
    var cur = null;
    function placeFloat() {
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
    function closeFloat(restore, immediate) {
      if (!cur) return;
      var prev = cur; cur = null;
      prev.el.classList.remove('is-open');
      prev.trigger.setAttribute('aria-expanded', 'false');
      if (immediate) prev.el.hidden = true;
      else setTimeout(function () { if (!cur || cur.el !== prev.el) prev.el.hidden = true; }, 160);
      if (restore) prev.trigger.focus();
    }
    function openFloat(trigger, el, opts) {
      opts = opts || {};
      if (cur && cur.el === el && cur.trigger === trigger) { closeFloat(true); return; }
      if (cur) closeFloat(false, true);
      cur = { trigger: trigger, el: el, align: opts.align || 'start', kind: opts.kind || 'menu' };
      el.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      placeFloat();
      requestAnimationFrame(function () { if (cur && cur.el === el) el.classList.add('is-open'); });
    }

    doc.addEventListener('pointerdown', function (e) {
      if (cur && !cur.el.contains(e.target) && !cur.trigger.contains(e.target)) closeFloat(false);
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && cur) { e.preventDefault(); closeFloat(true); }
    });
    addEventListener('resize', placeFloat);

    /* Trip switcher menu */
    var tripBtn = $('#trip-btn'), tripMenu = $('#trip-menu');
    if (tripBtn && tripMenu && T) {
      if (T.isLive) { var tn = tripBtn.querySelector('span'); if (tn) tn.textContent = T.name; }
      tripMenu.innerHTML =
        '<div class="menu__label" role="presentation"><span class="menu__strong">' + esc(T.name) + '</span><span>Current trip</span></div>' +
        '<a class="menu__item" role="menuitem" href="' + g.LURL('trip', 'trip.html') + '"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + ICONS.check + '</svg>' + esc(T.name) + '</a>' +
        '<div class="menu__sep" role="separator"></div>' +
        T.otherTrips.map(function (ot) {
          return '<a class="menu__item" role="menuitem" href="' + (ot.href || g.LURL('home', 'home.html')) + '"' + (ot.href ? '' : ' data-demo="' + esc(ot.name) + '"') + '>' + esc(ot.name) + '<span class="menu__hint">' + esc(ot.when) + '</span></a>';
        }).join('') +
        '<div class="menu__sep" role="separator"></div>' +
        '<a class="menu__item" role="menuitem" href="' + g.LURL('home', 'home.html') + '">' + icon('arrowLeft') + 'All trips</a>';
      tripBtn.addEventListener('click', function () { openFloat(tripBtn, tripMenu, { align: 'start' }); });
    }

    /* Notifications bell */
    var bellBtn = $('#bell-btn'), bellPop = $('#bell-pop'), notes = $('#notes'), markRead = $('#mark-read');
    if (bellBtn && bellPop && notes && T) {
      var renderNotes = function () {
        notes.innerHTML = !T.notifications.length ? '<li class="note-empty">No price changes yet</li>' : T.notifications.map(function (n) {
          return '<li class="note' + (n.unread ? ' is-unread' : '') + '">' +
            avatar(n.who) + '<div><p>' + esc(n.text) + '</p><p class="note__meta">' + esc(n.when) + '</p></div></li>';
        }).join('');
        var dot = $('.icon-btn__dot', bellBtn);
        var unread = T.notifications.filter(function (n) { return n.unread; }).length;
        if (dot) dot.hidden = !unread;
      };
      renderNotes();
      bellBtn.addEventListener('click', function () { openFloat(bellBtn, bellPop, { align: 'end', kind: 'dialog' }); });
      if (markRead) {
        markRead.addEventListener('click', function () {
          T.notifications.forEach(function (n) { n.unread = false; });
          renderNotes();
        });
      }
    }

    /* Account menu */
    var meBtn = $('#me-btn'), meMenu = $('#me-menu');
    if (meBtn && meMenu) {
      var who = T && T.isLive && T.person(T.viewer);
      if (who) {
        var av = meBtn.querySelector('.avatar'); if (av) { av.textContent = who.name.charAt(0); av.style.setProperty('--h', who.hue); }
        meBtn.setAttribute('aria-label', 'Your account, ' + who.name);
        var strong = meMenu.querySelector('.menu__strong'); if (strong) strong.textContent = who.name;
      }
      meBtn.addEventListener('click', function () { openFloat(meBtn, meMenu, { align: 'end' }); });
    }

    /* Demo links */
    doc.addEventListener('click', function (e) {
      var a = e.target.closest('[data-demo]');
      if (!a) return;
      e.preventDefault();
      closeFloat(false);
      toast('Not in this mockup: ' + a.getAttribute('data-demo'), 'info');
    });

    /* Nav scrolled elevation */
    var nav = $('#nav');
    if (nav) {
      var syncNav = function () { nav.classList.toggle('is-scrolled', scrollY > 10); };
      syncNav();
      addEventListener('scroll', syncNav, { passive: true });
    }
  }

  /* Routes and Lab with nothing to show: what is missing, in plain words. Pricing is automatic, so the one action
     offered is the coordinator's Refresh prices (price-alerts.js wires the button); everyone else is told who to ask. */
  /* While a pricing run is going: its progress, one row per city plus the flights. No refresh is offered. */
  var PRICING_LABEL = { pending: 'Pricing', priced: 'Priced', missing: 'No price yet', done: 'Done' };
  function pricingRows(cities, flightsPending) {
    var row = function (name, state) { return '<li>' + esc(name) + ' <span class="miss__state" data-state="' + state + '">' + (PRICING_LABEL[state] || state) + '</span></li>'; };
    return cities.map(function (c) { return row(c.name, c.state); }).join('') + row('Flights', flightsPending ? 'pending' : 'done');
  }
  /* Polls the run's progress. Calls render(view) while it goes and reloads the page once it ends, so the routes appear by themselves. */
  function watchPricing(tripId, render) {
    var busy = false;
    setInterval(function () {
      if (busy) return;
      busy = true;
      fetch('/api/v11/trips/' + encodeURIComponent(tripId) + '/pricing-progress', { headers: { accept: 'application/json' }, cache: 'no-store', credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) throw new Error('poll'); return r.json(); })
        .then(function (view) {
          if (view.state === 'done') { g.location.reload(); return; }
          if (render) render(view);
        })
        .catch(function () { /* keep trying */ })
        .then(function () { busy = false; });
    }, 2000);
  }
  function tripIdOfPage() { return g.LAYOVER_URLS && g.LAYOVER_URLS.trip ? decodeURIComponent(g.LAYOVER_URLS.trip.split('/').pop()) : ''; }

  function emptyHTML(R) {
    if (R.running) {
      return '<div class="miss" data-pricing-live><p class="miss__lead">' + esc(R.message || 'Pricing your trip') + '</p>' +
        '<ul class="miss__progress" id="pricing-cities" aria-live="polite">' + pricingRows(R.progress || [], R.flightsPending) + '</ul>' +
        '<p class="miss__note">Routes show up here as soon as the prices are in.</p></div>';
    }
    var T = g.TRIP, coord = T && T.live && T.live.viewerRole === 'coordinator';
    var li = function (t) { return '<li>' + esc(t) + '</li>'; };
    var lines = (R.notes || []).map(li).join('');
    var gaps = (R.notes && R.notes.length ? [] : (R.gaps || []).map(function (x) { return x.text + '.'; })).map(li).join('');
    var flights = (R.flightLines || []).length ? '<p class="miss__k">Flights with no price</p><ul>' + R.flightLines.map(li).join('') + '</ul>' : '';
    var details = (R.details || []).map(li).join('');
    var still = (R.stillPricing || []).length ? '<p class="miss__note">Still pricing: ' + esc(R.stillPricing.join(', ')) + '</p>' : '';
    var act = R.state === 'missing_prices' || R.state === 'no_prices'
      ? (coord
        ? '<p class="miss__act"><button type="button" class="btn btn--outline btn--sm" data-refresh-prices="1">Refresh prices</button><span data-refresh-note role="status"></span></p>'
        : '<p class="miss__note">Ask ' + esc(T && T.coordinatorName ? T.coordinatorName() : 'the coordinator') + ' to refresh prices.</p>')
      : '';
    return '<div class="miss"><p class="miss__lead">' + esc(R.message || '') + '</p>' +
      (lines || gaps ? '<ul>' + lines + gaps + '</ul>' : '') + flights + (details ? '<ul>' + details + '</ul>' : '') + still + act + '</div>';
  }

  /* Low, Typical, High from the server's tiers {low, typical, high}. Typical is emphasised. */
  function tiersHTML(t) {
    function cell(k, label, v) { return '<span class="tiers__c tiers__c--' + k + '"><span class="tiers__k">' + label + '</span><span class="tiers__v">' + esc(v) + '</span></span>'; }
    return '<span class="tiers">' + cell('low', 'Low', t.low) + cell('typ', 'Typical', t.typical) + cell('high', 'High', t.high) + '</span>';
  }
  /* A headline cost: the typical figure large, Low and High small under it. */
  function costHTML(text, t) {
    if (!t) return esc(text);
    return '<span class="cost-main">' + esc(t.typical) + ' <span class="cost-per">per person</span></span>' +
      '<span class="cost-range"><span>Low ' + esc(t.low) + '</span><span>High ' + esc(t.high) + '</span></span>';
  }

  g.LChrome = {
    tiersHTML: tiersHTML,
    costHTML: costHTML,
    emptyHTML: emptyHTML,
    pricingRows: pricingRows,
    watchPricing: watchPricing,
    tripIdOfPage: tripIdOfPage,
    icon: icon,
    hydrateIcons: hydrateIcons,
    stamp: stamp,
    esc: esc,
    avatar: avatar,
    toast: toast,
    initChrome: initChrome
  };
})(window);
