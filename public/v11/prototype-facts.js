/* PROTOTYPE (throwaway): shared "engine numbers" for the AI Lab variants.
   Everything an AI summary says is computed here from the lab's own demo data via LabAPI.
   No prose is hardcoded with numbers; sentences are templates filled from these facts. */
(function (g) {
  'use strict';
  var T = g.TRIP;
  var L = g.LabAPI;
  var DEMO_BUDGET = 3300; /* demo private ceiling for the viewer, per person, estimate-mid basis */

  function r10(n) { return Math.round(n / 10) * 10; }
  function money(n) { return '$' + Math.round(Math.abs(n)).toLocaleString('en-US'); }
  function approx(n) { return '~$' + Math.abs(r10(n)).toLocaleString('en-US'); }
  function hrs(mins) {
    mins = Math.abs(Math.round(mins));
    var h = Math.floor(mins / 60), m = mins % 60;
    if (!h) return m + 'm';
    return h + 'h' + (m ? ' ' + m + 'm' : '');
  }
  function nights(n) { n = Math.abs(n); return n + (n === 1 ? ' night' : ' nights'); }
  function name(code) { return T.city(code).name; }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  function love(code) {
    var a = T.city(code).answers, n = 0, rated = 0;
    Object.keys(a).forEach(function (k) { rated++; if (a[k] === 'love') n++; });
    return { love: n, rated: rated, total: T.people.length };
  }

  /* total of a metrics object, shape the sentences need */
  function snapOf(m) {
    return { cost: m.mid, legMins: m.legMins, nights: m.nightsCount, active: m.active.length, startOff: m.sched.start, endOff: m.sched.end,
      nightsBy: m.nightsBy, hasNewLeg: m.hasNewLeg, legs: m.legs, codes: m.active.map(function (s) { return s.code; }) };
  }

  /* difference after minus before (negative = saves) */
  function diff(a, b) {
    return { cost: b.cost - a.cost, mins: b.legMins - a.legMins, nights: b.nights - a.nights };
  }

  /* what removing (or restoring) one city does to the CURRENT lab state */
  function cityImpact(snap, code) {
    var st = snap.state;
    var removed = !!st.removed[code];
    var cur = snapOf(snap.cur);
    var rm = {}; Object.keys(st.removed).forEach(function (k) { rm[k] = st.removed[k]; });
    rm[code] = !removed;
    var alt = snapOf(L.metrics(rm, st.trim));
    var d = diff(cur, alt); /* change if the user flips this city */
    return { removed: removed, flip: d, altNew: alt.hasNewLeg, alt: alt };
  }

  function legFor(snap, code, dir) {
    var legs = snap.cur.legs;
    for (var i = 0; i < legs.length; i++) {
      if (dir === 'out' && legs[i].from === code) return legs[i];
      if (dir === 'in' && legs[i].to === code) return legs[i];
    }
    return null;
  }

  /* baseline vs current headline numbers (handles added stops and reordering) */
  function compare(snap) {
    var b = snapOf(snap.base), c = snapOf(snap.cur);
    var d = diff(b, c);
    var changes = [];
    var codes = snap.route.stops.map(function (s) { return s.code; });
    snap.state.order.forEach(function (k) { if (codes.indexOf(k) < 0) codes.push(k); });
    codes.forEach(function (code) {
      var was = snap.base.nightsBy[code] || 0;
      var now = snap.state.removed[code] || snap.state.order.indexOf(code) < 0 ? 0 : (snap.cur.nightsBy[code] || 0);
      if (was !== now) changes.push({ code: code, was: was, now: now, added: !was });
    });
    var orig = snap.route.stops.map(function (s) { return s.code; }).join();
    var reordered = snap.state.order.filter(function (k) { return !L.isExtra(k); }).join() !== orig;
    return { base: b, cur: c, d: d, changes: changes, reordered: reordered,
      headroomBase: DEMO_BUDGET - b.cost, headroomCur: DEMO_BUDGET - c.cost,
      modified: changes.length > 0 || reordered };
  }

  /* does the end date move? */
  function endLabel(n) {
    var end = new Date(new Date(2027, 3, 6).getTime() + n * 86400000);
    return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][end.getMonth()] + ' ' + end.getDate();
  }

  /* signed phrase helpers */
  function costPhrase(d) { return d === 0 ? 'no cost change' : (d < 0 ? 'saves ' : 'adds ') + approx(d) + ' pp'; }
  function travelPhrase(m) { return m === 0 ? 'no change in travel time' : hrs(m) + (m < 0 ? ' less' : ' more') + ' in transit'; }
  function nightsPhrase(n) { return n === 0 ? 'the same trip length' : nights(n) + (n < 0 ? ' shorter' : ' longer'); }

  /* permutations of the movable (non-fixed) cities, fixed city pinned last; bounded (<= 4! = 24) */
  function orderings(snap) {
    var stops = snap.route.stops, fixed = stops.filter(function (s) { return s.fixed; });
    var free = stops.filter(function (s) { return !s.fixed; }).map(function (s) { return s.code; });
    var out = [];
    (function perm(arr, rest) {
      if (!rest.length) { out.push(arr.slice()); return; }
      rest.forEach(function (c, i) {
        perm(arr.concat(c), rest.slice(0, i).concat(rest.slice(i + 1)));
      });
    })([], free);
    var tail = fixed.map(function (s) { return s.code; });
    return out.map(function (o) {
      var seq = o.concat(tail), cost = 0, mins = 0;
      for (var i = 0; i < seq.length - 1; i++) {
        var p = L.legPrice(seq[i], seq[i + 1]);
        cost += (p.low + p.high) / 2;
        mins += L.durMinutes(L.legMeta(seq[i], seq[i + 1]).dur);
      }
      return { seq: seq, legCost: cost, mins: mins };
    });
  }

  g.AIFacts = {
    DEMO_BUDGET: DEMO_BUDGET,
    money: money, approx: approx, hrs: hrs, nights: nights, name: name, plural: plural,
    love: love, snapOf: snapOf, diff: diff, cityImpact: cityImpact, legFor: legFor,
    compare: compare, endLabel: endLabel, dateLabel: function (o) { return L.fmtOff(o); }, costPhrase: costPhrase, travelPhrase: travelPhrase,
    nightsPhrase: nightsPhrase, orderings: orderings,
    LABEL: 'Summary (demo, templated from engine numbers)'
  };
})(window);
