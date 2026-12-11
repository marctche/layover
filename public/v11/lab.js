/* Layover v11 "quiet" - Private Hypothesis Lab (/trips/[id]/routes/[routeId]/lab).
   Interactive route sandbox: toggle stops, lock/unlock Tokyo as Must-visit,
   redraw d3-geo SVG route map, and compute live date/cost/breakdown deltas. */
(function (g) {
  'use strict';

  var doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };

  var T = g.TRIP;
  var C = g.LChrome;
  var TRIP_CC = [392, 410, 156, 344];

  /* Per-night hotel & lodging estimate ranges [low, high] per city */
  var HOTEL_NIGHTLY = {
    TYO: [48, 54],
    SEL: [39, 42],
    PEK: [30, 33],
    CKG: [48, 54],
    SZX: [36, 42],
    HKG: [50, 52]
  };

  /* Per-night daily spend (food & local transit) estimate ranges [low, high] per city */
  var DAILY_NIGHTLY = {
    TYO: [32, 36],
    SEL: [26, 28],
    PEK: [20, 22],
    CKG: [32, 36],
    SZX: [24, 28],
    HKG: [30, 31.33]
  };

  /* Transit mode and typical duration per intercity leg */
  var LEG_META = {
    'TYO-SEL': { mode: 'plane', dur: '2h 30m' },
    'SEL-PEK': { mode: 'plane', dur: '2h 10m' },
    'PEK-CKG': { mode: 'plane', dur: '2h 45m' },
    'CKG-HKG': { mode: 'train', dur: '7h 10m' },
    'PEK-HKG': { mode: 'plane', dur: '3h 30m' },
    'TYO-PEK': { mode: 'plane', dur: '3h 55m' },
    'TYO-CKG': { mode: 'plane', dur: '5h 10m' },
    'CKG-SZX': { mode: 'plane', dur: '2h 20m' },
    'SZX-HKG': { mode: 'train', dur: '15m' },
    'SEL-CKG': { mode: 'plane', dur: '3h 50m' },
    'SEL-HKG': { mode: 'plane', dur: '3h 45m' },
    'TYO-HKG': { mode: 'plane', dur: '4h 40m' },
    'TYO-SZX': { mode: 'plane', dur: '4h 35m' },
    'PEK-SZX': { mode: 'plane', dur: '3h 15m' }
  };

  var LEG_ICONS = {
    plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    train: '<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>'
  };

  function legModeIcon(mode) {
    return '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + (LEG_ICONS[mode] || LEG_ICONS.plane) + '</svg>';
  }

  /* Priced intercity legs [low, high]; pairs not listed here are unpriced new direct legs */
  var PRICED_LEGS = {
    'TYO-SEL': [140, 170],
    'SEL-PEK': [150, 180],
    'PEK-CKG': [130, 160],
    'CKG-HKG': [120, 150],
    'PEK-HKG': [150, 180],
    'TYO-PEK': [240, 290],
    'TYO-CKG': [310, 380],
    'CKG-SZX': [110, 140],
    'SZX-HKG': [20, 30]
  };

  /* Unpriced new direct leg fallback estimates when a stop removal creates an unquoted hop */
  var NEW_LEG_ESTIMATES = {
    'SEL-CKG': [660, 740],
    'SEL-HKG': [290, 350],
    'TYO-HKG': [320, 390],
    'TYO-SZX': [350, 430],
    'PEK-SZX': [190, 240]
  };

  var MIN_NIGHTS = 2;

  /* Nights before Hong Kong always sum to 14, so Hong Kong is entered on Apr 20 (the concert) and the 18-night
     trip ends Apr 24. routes.js uses the same stops and nights. */
  var ROUTES = {
    1: {
      id: 1,
      name: 'Coastal Express',
      flights: [980, 1120],
      stops: [
        { code: 'TYO', nights: 5, mustVisit: true },
        { code: 'SEL', nights: 4 },
        { code: 'PEK', nights: 5 },
        { code: 'HKG', nights: 4, fixed: true }
      ]
    },
    2: {
      id: 2,
      name: 'Five-City Loop',
      flights: [960, 1100],
      stops: [
        { code: 'TYO', nights: 4, mustVisit: true },
        { code: 'SEL', nights: 4 },
        { code: 'PEK', nights: 3 },
        { code: 'CKG', nights: 3 },
        { code: 'HKG', nights: 4, fixed: true }
      ]
    },
    3: {
      id: 3,
      name: 'Shortest Transit',
      flights: [1010, 1160],
      stops: [
        { code: 'TYO', nights: 7, mustVisit: true },
        { code: 'PEK', nights: 7 },
        { code: 'HKG', nights: 4, fixed: true }
      ]
    }
  };

  var state = {
    routeId: 2,
    removed: {},
    trim: {},
    order: null,
    mustLocked: { TYO: true }
  };

  var mapInstance = null;
  var displayedCost = null;
  var costAnimRaf = null;
  var costFlashTimer = null;

  function parseRouteParam() {
    try {
      var sp = new URLSearchParams(location.search);
      var r = parseInt(sp.get('route'), 10);
      if (ROUTES[r]) return r;
    } catch (e) { /* ignore */ }
    return 2;
  }

  var EXTRA_NIGHTS = 3;

  function origOrder(route) { return route.stops.map(function (s) { return s.code; }); }
  function isExtra(route, code) { return !route.stops.some(function (s) { return s.code === code; }); }
  function stopOf(route, code) {
    var s = route.stops.filter(function (x) { return x.code === code; })[0];
    return s || { code: code, nights: EXTRA_NIGHTS, added: true };
  }
  function stopsFor(route) { return state.order.map(function (c) { return stopOf(route, c); }); }
  function resetEdits() {
    state.removed = {};
    state.trim = {};
    state.mustLocked = { TYO: true };
    state.order = origOrder(ROUTES[state.routeId]);
  }
  /* trip cities that are not in this route and could be added */
  function candidates(route) {
    return T.order.filter(function (c) { return state.order.indexOf(c) < 0 && T.city(c); });
  }
  /* ---------- date window: Hong Kong is entered on the concert date and the trip stays inside Apr 6 to Apr 24 ----------
     Stops before the fixed stop are packed backwards from the event date, stops after it forwards from its checkout.
     Cutting or trimming therefore moves the trip START later (the end and the event stay put). */
  function dayOff(iso) {
    var p = iso.split('-');
    return Math.round((Date.UTC(+p[0], +p[1] - 1, +p[2]) - Date.UTC(2027, 3, 6)) / 86400000);
  }
  function fmtOff(off) {
    var d = new Date(2027, 3, 6 + off);
    return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + ' ' + d.getDate();
  }
  function buildSchedule(active, nightsBy) {
    var fi = -1;
    active.forEach(function (s, i) { if (s.fixed) fi = i; });
    var anchor = fi >= 0 ? dayOff(T.city(active[fi].code).event.date) : 0;
    var before = 0;
    for (var i = 0; i < fi; i++) before += nightsBy[active[i].code];
    var start = fi >= 0 ? anchor - before : 0, t = start, stops = {};
    active.forEach(function (s, j) {
      if (j === fi) t = anchor;
      stops[s.code] = { inOff: t, outOff: t + nightsBy[s.code] };
      t += nightsBy[s.code];
    });
    return { start: start, end: t, stops: stops, anchor: anchor, fixedIdx: fi };
  }
  function fitReason(sc, route) {
    var fixed = route.stops.filter(function (s) { return s.fixed; })[0];
    var hk = fixed && sc.stops[fixed.code];
    var nm = fixed ? T.city(fixed.code).name : '';
    var ev = fixed ? T.city(fixed.code).event.label : '';
    if (sc.start < 0) return 'Hong Kong stays on ' + ev + ' for the concert, so this would start the trip ' + fmtOff(sc.start) + ', before ' + T.start + '.';
    if (sc.end > T.nights) return nm + ' stays ' + fmtOff(hk.inOff) + ' to ' + fmtOff(hk.outOff) + ' for the concert, so a stop after it would end the trip ' + fmtOff(sc.end) + ', after ' + T.end + '.';
    return null;
  }
  function fitCheck(route, removed, trim, order) {
    return fitReason(computeMetrics(route, removed, trim, order).sched, route);
  }
  /* pure: returns {order, reason, noop}. a = {kind:'before'|'after'|'swap'|'end'|'step', code, ref, dir} */
  function moveOrder(order, a, route, st) {
    var o = order.slice(), i = o.indexOf(a.code);
    if (i < 0) return { order: order, reason: T.city(a.code).name + ' is not in this route.' };
    if ((a.kind === 'before' || a.kind === 'after' || a.kind === 'swap') && o.indexOf(a.ref) < 0) return { order: order, reason: T.city(a.ref).name + ' is not in this route.' };
    if (a.kind === 'swap') { var j = o.indexOf(a.ref); o[i] = a.ref; o[j] = a.code; }
    else if (a.kind === 'end') { o.splice(i, 1); o.push(a.code); }
    else if (a.kind === 'step') {
      var k = i + a.dir;
      if (k < 0 || k >= o.length) return { order: order, noop: true };
      o[i] = o[k]; o[k] = a.code;
    } else {
      o.splice(i, 1);
      var r = o.indexOf(a.ref);
      o.splice(a.kind === 'before' ? r : r + 1, 0, a.code);
    }
    if (o.join() === order.join()) return { order: order, noop: true };
    var why = fitCheck(route, st.removed, st.trim, o);
    return { order: why ? order : o, reason: why };
  }

  function loadRoute(id) {
    state.routeId = ROUTES[id] ? id : 2;
    resetEdits();
    displayedCost = null;
    try {
      var url = new URL(location.href);
      url.searchParams.set('route', String(state.routeId));
      history.replaceState(null, '', url.toString());
    } catch (e) { /* ignore */ }
    renderAll();
  }

  function getLegPrice(fromCode, toCode) {
    var key = fromCode + '-' + toCode;
    if (PRICED_LEGS[key]) {
      return { low: PRICED_LEGS[key][0], high: PRICED_LEGS[key][1], isNew: false };
    }
    if (NEW_LEG_ESTIMATES[key]) {
      return { low: NEW_LEG_ESTIMATES[key][0], high: NEW_LEG_ESTIMATES[key][1], isNew: true };
    }
    /* Geographic fallback for any other unpriced hop */
    var a = T.city(fromCode), b = T.city(toCode);
    var km = d3.geoDistance([a.lng, a.lat], [b.lng, b.lat]) * 6371;
    var low = Math.round((140 + km * 0.14) / 10) * 10;
    var high = Math.round((low * 1.18) / 10) * 10;
    return { low: low, high: high, isNew: true };
  }

  function getLegMeta(fromCode, toCode) {
    var key = fromCode + '-' + toCode;
    if (LEG_META[key]) return LEG_META[key];
    var a = T.city(fromCode), b = T.city(toCode);
    var km = d3.geoDistance([a.lng, a.lat], [b.lng, b.lat]) * 6371;
    var hrs = Math.max(1, Math.round((1 + km / 750) * 2) / 2);
    var whole = Math.floor(hrs);
    var mins = hrs % 1 ? ' 30m' : '';
    return { mode: 'plane', dur: whole + 'h' + mins };
  }

  function durMinutes(dur) {
    var h = /(\d+)h/.exec(dur), m = /(\d+)m/.exec(dur);
    return (h ? parseInt(h[1], 10) * 60 : 0) + (m ? parseInt(m[1], 10) : 0);
  }

  function nightsOf(s, trimMap) {
    return Math.max(MIN_NIGHTS, s.nights - ((trimMap && trimMap[s.code]) || 0));
  }

  function computeMetrics(route, removedMap, trimMap, order) {
    var seq = order || origOrder(route);
    var active = seq.map(function (c) { return stopOf(route, c); }).filter(function (s) { return !removedMap[s.code]; });
    var flightsLow = route.flights[0], flightsHigh = route.flights[1];
    var legsLow = 0, legsHigh = 0, hasNewLeg = false, legMins = 0;
    var legs = [];

    for (var i = 0; i < active.length - 1; i++) {
      var from = active[i].code, to = active[i + 1].code;
      var p = getLegPrice(from, to);
      var meta = getLegMeta(from, to);
      legsLow += p.low;
      legsHigh += p.high;
      if (p.isNew) hasNewLeg = true;
      legs.push({ from: from, to: to, low: p.low, high: p.high, isNew: p.isNew, mode: meta.mode, dur: meta.dur, mins: durMinutes(meta.dur) });
      legMins += durMinutes(meta.dur);
    }

    var nightsCount = 0, hotelsLow = 0, hotelsHigh = 0, dailyLow = 0, dailyHigh = 0;
    var nightsBy = {};
    active.forEach(function (s) {
      var n = nightsOf(s, trimMap);
      nightsBy[s.code] = n;
      var h = HOTEL_NIGHTLY[s.code] || [45, 54];
      var d = DAILY_NIGHTLY[s.code] || [30, 36];
      nightsCount += n;
      hotelsLow += Math.round(h[0] * n);
      hotelsHigh += Math.round(h[1] * n);
      dailyLow += Math.round(d[0] * n);
      dailyHigh += Math.round(d[1] * n);
    });

    var totalLow = Math.round((flightsLow + legsLow + hotelsLow + dailyLow) / 10) * 10;
    var totalHigh = Math.round((flightsHigh + legsHigh + hotelsHigh + dailyHigh) / 10) * 10;
    var mid = Math.round((totalLow + totalHigh) / 2);

    return {
      active: active,
      legs: legs,
      hasNewLeg: hasNewLeg,
      nightsCount: nightsCount,
      nightsBy: nightsBy,
      sched: buildSchedule(active, nightsBy),
      legMins: legMins,
      flights: [flightsLow, flightsHigh],
      legsCost: [legsLow, legsHigh],
      hotelsCost: [hotelsLow, hotelsHigh],
      dailyCost: [dailyLow, dailyHigh],
      total: [totalLow, totalHigh],
      mid: mid
    };
  }

  function formatEndDate(nightsCount) {
    var start = new Date(2027, 3, 6); /* Apr 6, 2027 */
    var end = new Date(start.getTime() + nightsCount * 86400000);
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return 'Apr 6 to ' + months[end.getMonth()] + ' ' + end.getDate() + ', 2027';
  }

  function fmtMoney(n) {
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function fmtRange(low, high) {
    return fmtMoney(low) + ' to ' + fmtMoney(high);
  }

  function renderHeader() {
    var route = ROUTES[state.routeId];
    $('#lab-title').textContent = 'Test changes to Route ' + route.id + ' (' + route.name + ')';
    $$('#route-switch [role="radio"]').forEach(function (btn) {
      var on = parseInt(btn.getAttribute('data-route'), 10) === state.routeId;
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      btn.setAttribute('tabindex', on ? '0' : '-1');
    });
  }

  function animateCostRange(costNode, toLow, toHigh) {
    if (costAnimRaf) {
      g.cancelAnimationFrame(costAnimRaf);
      costAnimRaf = null;
    }
    if (costFlashTimer) {
      g.clearTimeout(costFlashTimer);
      costFlashTimer = null;
    }

    var fromLow = displayedCost ? displayedCost[0] : toLow;
    var fromHigh = displayedCost ? displayedCost[1] : toHigh;
    var changed = fromLow !== toLow || fromHigh !== toHigh;

    if (!displayedCost || !changed) {
      costNode.classList.remove('is-dropping', 'is-rising');
      costNode.textContent = fmtRange(toLow, toHigh) + ' est. per person';
      displayedCost = [toLow, toHigh];
      return;
    }

    var prevMid = (fromLow + fromHigh) / 2;
    var nextMid = (toLow + toHigh) / 2;
    costNode.classList.remove('is-dropping', 'is-rising');
    if (nextMid < prevMid) {
      costNode.classList.add('is-dropping');
    } else if (nextMid > prevMid) {
      costNode.classList.add('is-rising');
    }

    costFlashTimer = g.setTimeout(function () {
      costNode.classList.remove('is-dropping', 'is-rising');
      costFlashTimer = null;
    }, 750);

    var reducedMotion = g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || typeof g.requestAnimationFrame !== 'function') {
      costNode.textContent = fmtRange(toLow, toHigh) + ' est. per person';
      displayedCost = [toLow, toHigh];
      return;
    }

    var duration = 380;
    var startTime = null;

    function tick(now) {
      if (startTime === null) startTime = now;
      var t = Math.min(1, (now - startTime) / duration);
      var eased = 1 - Math.pow(1 - t, 3);
      var curLow = Math.round(fromLow + (toLow - fromLow) * eased);
      var curHigh = Math.round(fromHigh + (toHigh - fromHigh) * eased);

      displayedCost = [curLow, curHigh];
      costNode.textContent = fmtRange(curLow, curHigh) + ' est. per person';

      if (t < 1) {
        costAnimRaf = g.requestAnimationFrame(tick);
      } else {
        costAnimRaf = null;
        displayedCost = [toLow, toHigh];
        costNode.textContent = fmtRange(toLow, toHigh) + ' est. per person';
      }
    }

    costAnimRaf = g.requestAnimationFrame(tick);
  }

  function renderDeltaCard(base, cur, route) {
    var nightsDiff = cur.nightsCount - base.nightsCount;
    var costDiff = cur.mid - base.mid;
    var removedCount = state.order.filter(function (c) { return state.removed[c]; }).length;
    var addedCount = state.order.filter(function (c) { return isExtra(route, c) && !state.removed[c]; }).length;
    var reordered = state.order.filter(function (c) { return !isExtra(route, c); }).join() !== origOrder(route).join();
    var trimCount = Object.keys(state.trim).filter(function (k) { return state.trim[k] > 0 && !state.removed[k]; }).length;
    var changed = removedCount > 0 || trimCount > 0 || addedCount > 0 || reordered;

    $('#delta-dates').innerHTML = '<span>' + fmtOff(cur.sched.start) + ' to ' + fmtOff(cur.sched.end) + ', 2027</span><span class="delta-card__nights">' + cur.nightsCount + (cur.nightsCount === 1 ? ' night' : ' nights') + '</span>';

    var nightsEl = $('#delta-nights');
    if (nightsDiff < 0) {
      var savedN = Math.abs(nightsDiff);
      nightsEl.textContent = savedN + (savedN === 1 ? ' night shorter' : ' nights shorter');
      nightsEl.className = 'delta-card__time-delta is-save';
      nightsEl.hidden = false;
    } else {
      nightsEl.hidden = true;
    }

    animateCostRange($('#delta-cost'), cur.total[0], cur.total[1]);

    var costEl = $('#delta-cost-diff');
    if (!changed) {
      costEl.hidden = true;
    } else if (costDiff <= 0) {
      costEl.textContent = '-' + fmtMoney(Math.abs(costDiff)) + ' est. saved';
      costEl.className = 'delta-card__cost-delta is-save';
      costEl.hidden = false;
    } else {
      costEl.textContent = '+' + fmtMoney(costDiff) + ' est. higher';
      costEl.className = 'delta-card__cost-delta is-higher';
      costEl.hidden = false;
    }

    $('#new-leg-note').hidden = !cur.hasNewLeg;

    /* Breakdown stacked bar + 4 distinct rows */
    var fMid = (cur.flights[0] + cur.flights[1]) / 2;
    var lMid = (cur.legsCost[0] + cur.legsCost[1]) / 2;
    var hMid = (cur.hotelsCost[0] + cur.hotelsCost[1]) / 2;
    var dMid = (cur.dailyCost[0] + cur.dailyCost[1]) / 2;
    var sum = fMid + lMid + hMid + dMid || 1;

    $('#bar-flights').style.width = ((fMid / sum) * 100).toFixed(1) + '%';
    $('#bar-legs').style.width = ((lMid / sum) * 100).toFixed(1) + '%';
    $('#bar-hotels').style.width = ((hMid / sum) * 100).toFixed(1) + '%';
    $('#bar-daily').style.width = ((dMid / sum) * 100).toFixed(1) + '%';

    $('#bd-flights').textContent = fmtRange(cur.flights[0], cur.flights[1]) + ' est.';
    $('#bd-legs').textContent = fmtRange(cur.legsCost[0], cur.legsCost[1]) + ' est.';
    $('#bd-hotels').textContent = fmtRange(cur.hotelsCost[0], cur.hotelsCost[1]) + ' est.';
    $('#bd-daily').textContent = fmtRange(cur.dailyCost[0], cur.dailyCost[1]) + ' est.';

    var isModified = changed || !state.mustLocked.TYO;
    $('#reset-btn').disabled = !isModified;
    var bits = [];
    if (removedCount) bits.push(removedCount + (removedCount === 1 ? ' stop removed' : ' stops removed'));
    if (addedCount) bits.push(addedCount + (addedCount === 1 ? ' stop added' : ' stops added'));
    if (reordered) bits.push('order changed');
    if (trimCount) bits.push(trimCount + (trimCount === 1 ? ' stay shortened' : ' stays shortened'));
    $('#delta-status').textContent = bits.length ? bits.join(', ') : 'Original route';
  }

  function renderStops(route, cur) {
    var list = $('#stop-list');
    var activeSeq = {};
    cur.active.forEach(function (s, idx) { activeSeq[s.code] = idx + 1; });

    var legAfter = {};
    cur.legs.forEach(function (lg) { legAfter[lg.from] = lg; });

    $('#stops-count').textContent = cur.active.length + ' of ' + state.order.length + ' active';

    var html = [];
    stopsFor(route).forEach(function (s) {
      var city = T.city(s.code);
      var co = T.countryOf(s.code);
      var cc = city.cc;
      var removed = !!state.removed[s.code];
      var isFixed = !!s.fixed;
      var isMustCity = s.code === 'TYO';
      var isMustLocked = isMustCity && !!state.mustLocked[s.code];

      var badgeHTML = '';
      if (isFixed) {
        badgeHTML = '<span class="badge badge--ink">' + C.icon('lock') + 'Fixed: concert Apr 20</span>';
      } else if (isMustCity) {
        badgeHTML = isMustLocked
          ? '<span class="badge badge--secondary">' + C.icon('lock') + 'Must-visit</span>'
          : '<span class="badge badge--outline">Must-visit unlocked</span>';
      } else if (s.added) {
        badgeHTML = '<span class="badge badge--outline">Added in lab</span>';
      } else if (removed) {
        badgeHTML = '<span class="badge badge--locked">Removed</span>';
      }

      var actionsHTML = '';
      if (isFixed) {
        actionsHTML = '<span class="badge badge--locked">' + C.icon('lock') + 'Locked</span>';
      } else if (isMustCity) {
        var lockBtn = '<button class="btn btn--outline btn--sm" type="button" data-action="toggle-must" data-city="' + s.code + '">' +
          C.icon(isMustLocked ? 'lock' : 'star') +
          '<span>' + (isMustLocked ? 'Unlock' : 'Must-visit') + '</span></button>';
        var remBtn = '';
        if (!isMustLocked) {
          remBtn = '<button class="btn btn--outline btn--sm" type="button" data-action="toggle-stop" data-city="' + s.code + '">' +
            C.icon(removed ? 'rotateCcw' : 'x') +
            '<span>' + (removed ? 'Restore' : 'Remove') + '</span></button>';
        }
        actionsHTML = lockBtn + remBtn;
      } else {
        actionsHTML = '<button class="btn btn--outline btn--sm" type="button" data-action="toggle-stop" data-city="' + s.code + '">' +
          C.icon(removed ? 'rotateCcw' : 'x') +
          '<span>' + (removed ? 'Restore' : 'Remove') + '</span></button>';
      }

      var nightsNow = nightsOf(s, state.trim);
      var stepper = '';
      if (!removed && !isFixed) {
        stepper = '<span class="stepper" role="group" aria-label="Nights in ' + C.esc(city.name) + '">' +
          '<button class="stepper__btn" type="button" data-action="trim" data-dir="-1" data-city="' + s.code + '" aria-label="One fewer night in ' + C.esc(city.name) + '"' + (nightsNow <= MIN_NIGHTS ? ' disabled' : '') + '>&minus;</button>' +
          '<button class="stepper__btn" type="button" data-action="trim" data-dir="1" data-city="' + s.code + '" aria-label="One more night in ' + C.esc(city.name) + '"' + (!state.trim[s.code] ? ' disabled' : '') + '>+</button>' +
          '</span>';
      }
      var mover = '';
      if (!removed) {
        mover = '<span class="mover" role="group" aria-label="Move ' + C.esc(city.name) + '">' +
          '<button class="stepper__btn mover__btn" type="button" data-action="move" data-dir="-1" data-city="' + s.code + '" aria-label="Move ' + C.esc(city.name) + ' earlier">' + C.icon('arrowUp') + '</button>' +
          '<button class="stepper__btn mover__btn" type="button" data-action="move" data-dir="1" data-city="' + s.code + '" aria-label="Move ' + C.esc(city.name) + ' later">' + C.icon('arrowDown') + '</button></span>';
      }
      actionsHTML = mover + stepper + actionsHTML;

      html.push(
        '<li class="stop-row' + (removed ? ' is-removed' : '') + '" id="stop-' + s.code + '" data-city="' + s.code + '"' + (removed ? '' : ' draggable="true"') + '>' +
          (removed ? '' : '<span class="stop-row__grip" aria-hidden="true">' + C.icon('grip') + '</span>') +
          '<span class="stop-row__num">' + (removed ? '--' : activeSeq[s.code]) + '</span>' +
          C.stamp(cc) +
          '<div class="stop-row__info">' +
            '<div class="stop-row__title">' +
              '<span class="stop-row__city">' + C.esc(city.name) + '</span>' +
              '<span class="stop-row__code code">' + s.code + '</span>' +
              '<span class="stop-row__nights">' + nightsNow + (nightsNow === 1 ? ' night' : ' nights') + (nightsNow !== s.nights ? ' (was ' + s.nights + ')' : '') + '</span>' +
              (removed || !cur.sched.stops[s.code] ? '' : '<span class="stop-row__dates">' + fmtOff(cur.sched.stops[s.code].inOff) + ' to ' + fmtOff(cur.sched.stops[s.code].outOff) + '</span>') +
            '</div>' +
            '<div class="stop-row__meta">' +
              '<span>' + C.esc(co ? co.name : '') + '</span>' +
              badgeHTML +
            '</div>' +
          '</div>' +
          '<div class="stop-row__actions">' + actionsHTML + '</div>' +
        '</li>'
      );

      if (!removed && legAfter[s.code]) {
        var lg = legAfter[s.code];
        var toCity = T.city(lg.to);
        html.push(
          '<li class="leg-row' + (lg.isNew ? ' is-new' : '') + '" aria-label="Leg from ' + C.esc(city.name) + ' to ' + C.esc(toCity.name) + ', ' + C.esc(lg.dur) + '">' +
            '<span class="leg-row__label">' +
              legModeIcon(lg.mode) +
              '<span>' + C.esc(city.name) + ' to ' + C.esc(toCity.name) + '</span><span class="leg-row__dur">' + C.esc(lg.dur) + '</span>' +
              (lg.isNew ? '<span class="leg-row__badge">Estimate</span>' : '') +
            '</span>' +
            '<span class="leg-row__cost">Est. ' + fmtRange(lg.low, lg.high) + '</span>' +
          '</li>'
        );
      }
    });

    list.innerHTML = html.join('');
    C.hydrateIcons(list);

    var cand = candidates(route);
    var addRow = $('#add-row');
    addRow.hidden = !cand.length;
    addRow.innerHTML = cand.length ? '<span class="add-row__l">Not in this route</span>' + cand.map(function (c) {
      return '<button class="btn btn--outline btn--xs" type="button" data-action="add" data-city="' + c + '">+ ' + C.esc(T.city(c).name) + '</button>';
    }).join('') : '';
  }

  /* ---------- d3-geo SVG route map ---------- */
  function dotLayer(m, parent, step, r0, r1) {
    var on = {}, d0 = [], d1 = [];
    m.dots(step, step / 2, TRIP_CC).forEach(function (p) { on[p[0] + ',' + p[1]] = 1; });
    m.dots(step, step / 2).forEach(function (p) {
      var k = on[p[0] + ',' + p[1]], r = k ? r1 : r0;
      var s = 'M' + (p[0] - r).toFixed(1) + ' ' + p[1].toFixed(1) + 'a' + r + ' ' + r + ' 0 1 0 ' + (2 * r) + ' 0a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0';
      (k ? d1 : d0).push(s);
    });
    m.el('path', { 'class': 'd0', d: d0.join('') }, parent);
    m.el('path', { 'class': 'd1', d: d1.join('') }, parent);
  }

  function tspan(m, parent, cls, text) {
    var t = m.el('tspan', cls ? { 'class': cls } : null, parent);
    t.textContent = text;
    return t;
  }

  function drawLabMap(m) {
    var route = ROUTES[state.routeId];
    var cur = computeMetrics(route, state.removed, state.trim, state.order);
    var routeIds = state.order.slice();

    var el = m.el, svg = m.svg, w = m.w, h = m.h;
    svg.textContent = '';
    svg.setAttribute('class', 'map');

    m.fit(routeIds, {
      t: Math.round(h * 0.17),
      r: Math.max(120, Math.round(w * 0.22)),
      b: Math.round(h * 0.17),
      l: Math.max(110, Math.round(w * 0.14))
    });

    el('path', { 'class': 'grat', d: m.graticule(10) }, svg);
    dotLayer(m, el('g', null, svg), 7, 1.2, 1.5);

    /* degree labels */
    for (var lo = 80; lo <= 160; lo += 10) {
      var a = m.at(lo, 30);
      if (a.x > 52 && a.x < w - 52) {
        var t = el('text', { x: a.x, y: h - 14, 'text-anchor': 'middle', 'class': 'deg halo' }, svg);
        t.textContent = lo + '°E';
      }
    }
    for (var la = 10; la <= 60; la += 10) {
      var b = m.at(120, la);
      if (b.y > 40 && b.y < h - 44) {
        var u = el('text', { x: 16, y: b.y + 4, 'class': 'deg halo' }, svg);
        u.textContent = la + '°N';
      }
    }

    /* scale bar */
    var km = 500, px = km / m.kmPer(1), sx = w - 24 - px, sy = h - 42;
    var sc = el('g', { 'class': 'scale', transform: 'translate(' + sx.toFixed(1) + ',' + sy + ')' }, svg);
    el('line', { x1: 0, y1: 0, x2: px, y2: 0 }, sc);
    el('line', { x1: 0, y1: -4, x2: 0, y2: 4 }, sc);
    el('line', { x1: px, y1: -4, x2: px, y2: 4 }, sc);
    var st = el('text', { x: px / 2, y: -9, 'text-anchor': 'middle', 'class': 'halo' }, sc);
    st.textContent = km + ' km';

    /* origin pointer */
    var o = T.origin, ang = m.bearingTo(o.lng, o.lat) * Math.PI / 180, dx = Math.cos(ang), dy = -Math.sin(ang);
    var cx = w / 2, cy = h / 2, ins = 34, tt = Infinity;
    if (dx > 0) tt = Math.min(tt, (w - ins - cx) / dx);
    if (dx < 0) tt = Math.min(tt, (ins - cx) / dx);
    if (dy > 0) tt = Math.min(tt, (h - ins - cy) / dy);
    if (dy < 0) tt = Math.min(tt, (ins - cy) / dy);
    var ox = cx + dx * tt, oy = cy + dy * tt, deg = Math.atan2(dy, dx) * 180 / Math.PI, toLeft = ox > w * 0.7;
    var og = el('g', { transform: 'translate(' + ox.toFixed(1) + ',' + oy.toFixed(1) + ')' }, svg);
    el('path', { d: 'M8 0L-6 -6L-3 0L-6 6Z', 'class': 'origin', transform: 'rotate(' + deg.toFixed(1) + ')' }, og);
    var o1 = el('text', { x: toLeft ? -14 : 14, y: 0, 'text-anchor': toLeft ? 'end' : 'start', 'class': 'sub halo' }, og);
    tspan(m, o1, null, 'Flies out of '); tspan(m, o1, 'cd', 'YOW');

    /* compute projected positions with Shenzhen/Hong Kong nudge */
    var P = {};
    routeIds.forEach(function (id) { P[id] = m.pos(id); });
    if (P.SZX && P.HKG) {
      var mid = { x: (P.SZX.x + P.HKG.x) / 2, y: (P.SZX.y + P.HKG.y) / 2 };
      P.SZX = { x: mid.x - 7, y: mid.y - 9 };
      P.HKG = { x: mid.x + 6, y: mid.y + 8 };
    }

    /* route legs between active stops */
    var legsLayer = el('g', { 'class': 'route-legs' }, svg);
    cur.legs.forEach(function (lg) {
      var p1 = P[lg.from], p2 = P[lg.to];
      if (!p1 || !p2) return;
      var vx = p2.x - p1.x, vy = p2.y - p1.y;
      var len = Math.hypot(vx, vy) || 1;
      var nx = -vy / len, ny = vx / len;
      var bend = Math.min(28, len * 0.16);
      var qx = (p1.x + p2.x) / 2 + nx * bend;
      var qy = (p1.y + p2.y) / 2 + ny * bend;
      el('path', {
        'class': 'route-leg' + (lg.isNew ? ' route-leg--new' : ''),
        d: 'M' + p1.x.toFixed(1) + ' ' + p1.y.toFixed(1) + ' Q' + qx.toFixed(1) + ' ' + qy.toFixed(1) + ' ' + p2.x.toFixed(1) + ' ' + p2.y.toFixed(1)
      }, legsLayer);

      /* midpoint directional chevron */
      var mx = 0.25 * p1.x + 0.5 * qx + 0.25 * p2.x;
      var my = 0.25 * p1.y + 0.5 * qy + 0.25 * p2.y;
      var tx = p2.x - p1.x, ty = p2.y - p1.y;
      var adeg = Math.atan2(ty, tx) * 180 / Math.PI;
      el('path', {
        'class': 'leg-arrow',
        d: 'M4 0L-3 -3.5L-1.5 0L-3 3.5Z',
        transform: 'translate(' + mx.toFixed(1) + ',' + my.toFixed(1) + ') rotate(' + adeg.toFixed(1) + ')'
      }, legsLayer);
    });

    /* city markers */
    var SIDE = { TYO: 'r', SEL: 'r', PEK: 'r', CKG: 'l', SZX: 'l', HKG: 'r' };
    var cityLayer = el('g', null, svg);
    stopsFor(route).forEach(function (s) {
      var id = s.code, c = T.city(id), p = P[id];
      var removed = !!state.removed[id];
      var isFixed = !!s.fixed;
      var isMust = id === 'TYO' && !!state.mustLocked.TYO;

      var cg = el('g', { 'data-city': id, 'class': removed ? 'city-removed' : '' }, cityLayer);
      if (isFixed) {
        el('circle', { 'class': 'fixed-ring', cx: p.x, cy: p.y, r: 9.5 }, cg);
      } else if (isMust && !removed) {
        el('circle', { 'class': 'must-ring', cx: p.x, cy: p.y, r: 8.5 }, cg);
      }

      if (removed) {
        el('circle', { 'class': 'pt-removed', cx: p.x, cy: p.y, r: 5 }, cg);
      } else {
        el('circle', { 'class': 'pt', cx: p.x, cy: p.y, r: 5 }, cg);
      }

      var left = SIDE[id] === 'l', gap = isFixed ? 16 : 12, x = p.x + (left ? -gap : gap), anc = left ? 'end' : 'start';
      var nm = el('text', { x: x, y: p.y - 2, 'text-anchor': anc, 'class': 'nm halo' }, cg);
      nm.textContent = c.name;

      if (isFixed) {
        var tag = el('g', { 'class': 'tag' }, cg);
        el('rect', { x: x - 1, y: p.y + 7, width: 148, height: 22, rx: 5 }, tag);
        var tt2 = el('text', { x: x + 7, y: p.y + 22 }, tag);
        tspan(m, tt2, 'cd', c.code); tspan(m, tt2, null, 'Apr 20 concert').setAttribute('dx', '8');
      } else {
        var sub = el('text', { x: x, y: p.y + 14, 'text-anchor': anc, 'class': 'sub halo' }, cg);
        tspan(m, sub, 'cd', c.code);
        tspan(m, sub, null, (removed ? 'Removed' : nightsOf(s, state.trim) + ' nights')).setAttribute('dx', '7');
      }
    });

    setTimeout(function () {
      $$('.tag', svg).forEach(function (tag) {
        var tx = tag.querySelector('text'), r = tag.querySelector('rect');
        try {
          var bb = tx.getBBox();
          if (bb.width) r.setAttribute('width', Math.ceil(bb.width + 16));
        } catch (e) { /* ignore */ }
      });
    }, 0);
  }

  /* ---------- prototype hook: lets the AI-layer variants read lab state and drive tweaks ---------- */
  var renderListeners = [];
  function emitRender() {
    var snap = api.snapshot();
    renderListeners.forEach(function (fn) { fn(snap); });
  }
  var api = g.LabAPI = {
    onRender: function (fn) { renderListeners.push(fn); },
    snapshot: function () {
      var route = ROUTES[state.routeId];
      return {
        route: route,
        state: state,
        base: computeMetrics(route, {}, {}, null),
        cur: computeMetrics(route, state.removed, state.trim, state.order)
      };
    },
    metrics: function (removed, trim, order) { return computeMetrics(ROUTES[state.routeId], removed || {}, trim || {}, order || state.order); },
    metricsFor: function (route) { return computeMetrics(route, {}, {}, null); },
    candidates: function () { return candidates(ROUTES[state.routeId]); },
    isExtra: function (c) { return isExtra(ROUTES[state.routeId], c); },
    moveOrder: function (order, a) { return moveOrder(order, a, ROUTES[state.routeId], state); },
    fmtOff: fmtOff,
    stopNights: function (c) { return stopOf(ROUTES[state.routeId], c).nights; },
    routes: ROUTES,
    legPrice: getLegPrice,
    legMeta: getLegMeta,
    durMinutes: durMinutes,
    fmtMoney: fmtMoney,
    MIN_NIGHTS: MIN_NIGHTS,
    /* actions: {type:'remove'|'restore'|'unlock'|'trim', code, n} */
    apply: function (actions) {
      var blocked = runActions(state, actions, ROUTES[state.routeId]);
      renderAll();
      return blocked.map(function (x) { return x.reason; });
    },
    /* dry run on a copy of the state: [{i, reason}] for actions that the date window would reject */
    dryRun: function (actions) {
      var copy = { removed: JSON.parse(JSON.stringify(state.removed)), trim: JSON.parse(JSON.stringify(state.trim)),
        order: state.order.slice(), mustLocked: JSON.parse(JSON.stringify(state.mustLocked)) };
      return runActions(copy, actions, ROUTES[state.routeId]);
    }
  };

  /* shared by the real state and dry runs. Cut, trim and unlock run first (they only shorten the trip from the front),
     then restore, add and move, each checked against the date window and reverted with a reason if it does not fit. */
  function runActions(st, actions, route) {
    var blocked = [], pri = { unlock: 0, remove: 1, trim: 2, restore: 3, add: 3, move: 4 };
    actions.map(function (a, i) { return { a: a, i: i }; })
      .sort(function (x, y) { return pri[x.a.type] - pri[y.a.type] || x.i - y.i; })
      .forEach(function (it) {
        var a = it.a, saved = JSON.stringify([st.removed, st.trim, st.order]);
        if (a.type === 'remove') {
          if (isExtra(route, a.code)) { st.order = st.order.filter(function (c) { return c !== a.code; }); delete st.trim[a.code]; delete st.removed[a.code]; }
          else st.removed[a.code] = true;
        }
        else if (a.type === 'restore') st.removed[a.code] = false;
        else if (a.type === 'unlock') st.mustLocked[a.code] = false;
        else if (a.type === 'add') addStop(st, a.code);
        else if (a.type === 'trim') {
          var rs = stopOf(route, a.code);
          st.trim[a.code] = Math.min(rs.nights - MIN_NIGHTS, (st.trim[a.code] || 0) + (a.n || 1));
        }
        else if (a.type === 'move') {
          var r = moveOrder(st.order, a, route, st);
          if (r.reason) { blocked.push({ i: it.i, reason: r.reason }); return; }
          st.order = r.order;
        }
        if (a.type === 'restore' || a.type === 'add') {
          var why = fitCheck(route, st.removed, st.trim, st.order);
          if (why) { var o = JSON.parse(saved); st.removed = o[0]; st.trim = o[1]; st.order = o[2]; blocked.push({ i: it.i, reason: why }); }
        }
      });
    return blocked;
  }

  function addStop(st, code) {
    var route = ROUTES[state.routeId];
    if (st.order.indexOf(code) > -1) return;
    var fixedIdx = -1;
    st.order.forEach(function (c, i) { if (stopOf(route, c).fixed) fixedIdx = i; });
    if (fixedIdx < 0) st.order.push(code); else st.order.splice(fixedIdx, 0, code);
  }

  function renderAll() {
    var route = ROUTES[state.routeId];
    var base = computeMetrics(route, {}, {}, null);
    var cur = computeMetrics(route, state.removed, state.trim, state.order);

    renderHeader();
    renderDeltaCard(base, cur, route);
    renderStops(route, cur);
    if (mapInstance) drawLabMap(mapInstance);
    emitRender();
  }

  /* ---------- event wiring ---------- */
  $('#route-switch').addEventListener('click', function (e) {
    var btn = e.target.closest('[data-route]');
    if (!btn) return;
    loadRoute(parseInt(btn.getAttribute('data-route'), 10));
  });

  $('#stop-list').addEventListener('click', function (e) {
    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    var act = btn.getAttribute('data-action');
    var code = btn.getAttribute('data-city');
    if (act === 'trim') {
      var dir = parseInt(btn.getAttribute('data-dir'), 10);
      var rs = stopOf(ROUTES[state.routeId], code);
      var cutNow = state.trim[code] || 0;
      var next = cutNow - dir;
      if (next < 0 || rs.nights - next < MIN_NIGHTS) return;
      var tmap = JSON.parse(JSON.stringify(state.trim)); tmap[code] = next;
      var whyT = fitCheck(ROUTES[state.routeId], state.removed, tmap, state.order);
      if (whyT) { C.toast(whyT); return; }
      state.trim[code] = next;
      renderAll();
    } else if (act === 'toggle-stop') {
      if (isExtra(ROUTES[state.routeId], code)) api.apply([{ type: 'remove', code: code }]);
      else {
        if (state.removed[code]) {
          var rmap = JSON.parse(JSON.stringify(state.removed)); rmap[code] = false;
          var whyR = fitCheck(ROUTES[state.routeId], rmap, state.trim, state.order);
          if (whyR) { C.toast(whyR); return; }
        }
        state.removed[code] = !state.removed[code]; renderAll();
      }
    } else if (act === 'move') {
      var dir2 = parseInt(btn.getAttribute('data-dir'), 10);
      /* step over removed rows so a press always moves relative to visible stops */
      var o = state.order, i0 = o.indexOf(code), k = i0 + dir2;
      while (k >= 0 && k < o.length && state.removed[o[k]]) k += dir2;
      if (k < 0 || k >= o.length) return;
      var res = moveOrder(o, { kind: dir2 < 0 ? 'before' : 'after', code: code, ref: o[k] }, ROUTES[state.routeId], state);
      if (res.reason) { C.toast(res.reason); return; }
      state.order = res.order;
      renderAll();
      var again = $('#stop-' + code + ' [data-action="move"][data-dir="' + dir2 + '"]');
      if (again) again.focus();
    } else if (act === 'toggle-must') {
      state.mustLocked[code] = !state.mustLocked[code];
      if (state.mustLocked[code] && state.removed[code]) {
        state.removed[code] = false;
      }
      renderAll();
    }
  });

  $('#add-row').addEventListener('click', function (e) {
    var btn = e.target.closest('[data-action="add"]');
    if (!btn) return;
    var bl = api.apply([{ type: 'add', code: btn.getAttribute('data-city') }]);
    if (bl.length) C.toast(bl[0]);
  });

  /* drag a stop row to reorder (same lab state as the Up/Down buttons) */
  var dragCode = null;
  function dropTarget(e) {
    var row = e.target.closest('.stop-row, .leg-row');
    if (!row) return null;
    if (row.classList.contains('leg-row')) {
      var prev = row.previousElementSibling;
      while (prev && !prev.classList.contains('stop-row')) prev = prev.previousElementSibling;
      return prev ? { row: prev, kind: 'after' } : null;
    }
    var r = row.getBoundingClientRect();
    return { row: row, kind: (e.clientY - r.top) < r.height / 2 ? 'before' : 'after' };
  }
  function clearDrop() { $$('.is-drop-before, .is-drop-after, .is-dragging').forEach(function (x) { x.classList.remove('is-drop-before', 'is-drop-after', 'is-dragging'); }); }
  var sl = $('#stop-list');
  sl.addEventListener('dragstart', function (e) {
    var row = e.target.closest && e.target.closest('.stop-row[draggable="true"]');
    if (!row) return;
    dragCode = row.getAttribute('data-city');
    if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragCode); }
    requestAnimationFrame(function () { row.classList.add('is-dragging'); });
  });
  sl.addEventListener('dragover', function (e) {
    if (!dragCode) return;
    var t = dropTarget(e);
    if (!t || t.row.getAttribute('data-city') === dragCode) return;
    e.preventDefault();
    $$('.is-drop-before, .is-drop-after').forEach(function (x) { x.classList.remove('is-drop-before', 'is-drop-after'); });
    t.row.classList.add(t.kind === 'before' ? 'is-drop-before' : 'is-drop-after');
  });
  sl.addEventListener('drop', function (e) {
    if (!dragCode) return;
    e.preventDefault();
    var t = dropTarget(e), code = dragCode;
    clearDrop(); dragCode = null;
    if (!t || t.row.getAttribute('data-city') === code) return;
    var res = moveOrder(state.order, { kind: t.kind, code: code, ref: t.row.getAttribute('data-city') }, ROUTES[state.routeId], state);
    if (res.reason) { C.toast(res.reason); return; }
    if (res.noop) return;
    state.order = res.order;
    renderAll();
  });
  sl.addEventListener('dragend', function () { clearDrop(); dragCode = null; });

  $('#reset-btn').addEventListener('click', function () {
    resetEdits();
    renderAll();
    C.toast('Reset to original Route ' + state.routeId);
  });

  $('#map').addEventListener('click', function (e) {
    var cg = e.target.closest('[data-city]');
    if (!cg) return;
    var row = $('#stop-' + cg.getAttribute('data-city'));
    if (row) {
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  /* ---------- init ---------- */
  C.initChrome();
  state.routeId = parseRouteParam();
  resetEdits();
  LMap.mount($('#map'), function (m) {
    mapInstance = m;
    drawLabMap(m);
  });
  if (doc.fonts && doc.fonts.ready) {
    doc.fonts.ready.then(function () {
      if (mapInstance) drawLabMap(mapInstance);
    });
  }
  renderAll();
})(window);
