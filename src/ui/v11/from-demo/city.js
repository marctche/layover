/* PARKED, NOT WIRED (see README.md). City detail page: header, cost split, day band and things to do, from
   window.LAYOVER_CITY. Prices and activities are sample data, labelled as such.
   TODO(live): day plans and dismissed suggestions are kept in memory below and are lost on reload. Persist them per
   traveler (a trip_day_plans style table plus an API route) and seed `store` from the server. Cost tiers and
   activities need live lodging, daily-spend and activity data. Needs proposals.js loaded first for the proposal
   buttons (window.LayoverProposals). */
(function (g) {
  'use strict';
  var doc = document, M = g.LAYOVER_CITY, C = g.LChrome, host = doc.getElementById('main');
  if (!M || !host) return;
  var esc = C.esc;
  var cur = 0;                         /* selected day index */
  var store = { plans: JSON.parse(JSON.stringify(M.plans || {})), dismissed: (M.dismissed || []).slice() };
  var money = function (n) { return '$' + Math.round(n).toLocaleString('en-CA'); };
  var actById = {}; M.activities.forEach(function (a) { actById[a.id] = a; });
  var key = function (i) { return M.city.id + '|' + M.days[i].iso; };
  var plan = function (i) { return M.days[i] ? (store.plans[key(i)] || []).slice() : []; };
  var dismissed = function () { return store.dismissed || []; };

  function activitiesTotal() {
    var n = 0, plans = store.plans;
    M.days.forEach(function (d, i) { (plans[key(i)] || []).forEach(function (id) { if (actById[id]) n += actById[id].cost; }); });
    return n;
  }
  function perUnit(t, n) { return n ? money(Math.round(t[0] / n)) + ' to ' + money(Math.round(t[2] / n)) : ''; }
  function tier(t) { return '<span class="cc-tiers"><span><i>Low</i>' + money(t[0]) + '</span><span class="is-typ"><i>Typical</i>' + money(t[1]) + '</span><span><i>High</i>' + money(t[2]) + '</span></span>'; }

  function header() {
    var hue = M.city.hues;
    var r = M.route;
    return '<header class="cc-head" style="--h1:' + hue[0] + ';--h2:' + hue[1] + '">' +
      '<a class="cc-back" href="' + g.LURL('cities', '#cities') + '">' + C.icon('arrowLeft') + '<span>Back to cities</span></a>' +
      '<div class="cc-head__art" aria-hidden="true"></div>' +
      '<div class="cc-head__body"><div class="cc-flag">' + C.stamp(M.city.cc) + '<span class="code">' + esc(M.city.code) + '</span></div>' +
      '<h1>' + esc(M.city.name) + '</h1><p class="cc-blurb">' + esc(M.city.blurb) + '</p>' +
      (M.proposal ? '<p class="cc-facts"><b>Suggested by ' + esc(M.proposal.by) + '</b><span>Not in the plan yet. Estimates below use ' + M.cost.nights + ' nights.</span></p><div class="cc-prop">' + g.LayoverProposals.controls(M.city.id, M.city.name, M.proposal.canAnswer, esc(M.proposal.coordinator)) + '</div>' : r ? '<p class="cc-facts"><b>' + r.nights + (r.nights === 1 ? ' night' : ' nights') + '</b><span>' + esc(r.dates) + '</span><span>On Route ' + r.n + '</span></p>'
         : '<p class="cc-facts"><span>' + (M.stage === 'rank_cities' ? 'Routes open once everyone has ranked. Estimates below use the shortest stay of ' + M.cost.nights + ' nights.' : 'No route includes ' + esc(M.city.name) + ' right now. Estimates below use ' + M.cost.nights + ' nights.') + '</span></p>') +
      '</div></header>';
  }

  function costPanel() {
    var c = M.cost, act = activitiesTotal();
    var typ = c.lodging[1] + c.daily[1] + act + c.transport.amount;
    return '<section class="cc-card" aria-labelledby="cc-cost-h"><div class="cc-card__top"><h2 id="cc-cost-h">Cost per person</h2><span class="badge badge--outline">Sample prices</span></div>' +
      '<dl class="cc-rows">' +
      '<div><dt>Lodging<small>' + c.nights + ' nights, per night ' + perUnit(c.lodging, c.nights) + '</small></dt><dd>' + tier(c.lodging) + '</dd></div>' +
      '<div><dt>Daily spend<small>' + c.nights + ' days, per day ' + perUnit(c.daily, c.nights) + '</small></dt><dd>' + tier(c.daily) + '</dd></div>' +
      '<div><dt>Activities<small>' + (act ? 'what you planned' : 'none planned yet') + '</small></dt><dd><span class="cc-one">' + money(act) + '</span></dd></div>' +
      '<div><dt>Getting here<small>' + esc(c.transport.text) + '</small></dt><dd><span class="cc-one">' + money(c.transport.amount) + '</span></dd></div>' +
      '</dl><p class="cc-total"><span>Typical total for this city</span><b id="cc-total">' + money(typ) + '</b></p></section>';
  }

  function band() {
    if (!M.days.length) return '';
    return '<section class="cc-band" aria-label="Days in ' + esc(M.city.name) + '"><ol class="cc-days" role="tablist">' + M.days.map(function (d, i) {
      var n = plan(i).length;
      return '<li><button type="button" role="tab" class="cc-day' + (i === cur ? ' is-on' : '') + '" aria-selected="' + (i === cur) + '" data-day="' + i + '">' +
        '<span class="cc-day__wd">' + d.weekday + '</span><span class="cc-day__d">' + esc(d.label) + '</span>' +
        '<span class="cc-day__n">' + (d.fixed ? 'Fixed' : n ? n + (n === 1 ? ' plan' : ' plans') : 'Open') + '</span></button></li>';
    }).join('') + '</ol></section>';
  }

  function dayPanel() {
    if (!M.days.length) return '';
    var d = M.days[cur], ids = plan(cur);
    var items = ids.map(function (id) {
      var a = actById[id]; if (!a) return '';
      return '<li class="cc-item"><div><b>' + esc(a.name) + '</b><span>' + esc(a.category) + ', ' + a.hours + ' h, ' + esc(a.area) + '</span></div><span class="cc-item__cost">' + money(a.cost) + '</span>' +
        '<button type="button" class="btn btn--ghost btn--xs" data-remove="' + esc(id) + '" aria-label="Remove ' + esc(a.name) + '">Remove</button></li>';
    }).join('');
    var fixed = d.fixed ? '<li class="cc-item cc-item--fixed"><div><b>' + esc(d.fixed) + '</b><span>Fixed event, set by the coordinator</span></div><span class="badge badge--ink">' + C.icon('lock') + 'Fixed</span></li>' : '';
    var sug = M.suggestions.filter(function (s, k) {
      return ids.indexOf(s.activityId) < 0 && dismissed().indexOf(key(cur) + '|' + s.id) < 0 && (k + cur) % 3 !== 2;
    }).slice(0, 2).map(function (s) {
      var a = actById[s.activityId];
      return '<div class="cc-sug"><span class="cc-sug__tag">Suggestion</span><p>' + esc(s.text) + '</p>' +
        '<span class="cc-sug__act"><button type="button" class="btn btn--outline btn--xs" data-sug-add="' + esc(s.id) + '">Add ' + esc(a.name) + '</button>' +
        '<button type="button" class="btn btn--ghost btn--xs" data-sug-no="' + esc(s.id) + '">Dismiss</button></span></div>';
    }).join('');
    return '<section class="cc-card cc-dayplan" aria-labelledby="cc-day-h" aria-live="polite"><div class="cc-card__top"><h2 id="cc-day-h">' + d.weekday + ', ' + esc(d.label) + '</h2><span class="cc-count">Night ' + (cur + 1) + ' of ' + M.days.length + '</span></div>' +
      (fixed || items ? '<ul class="cc-items">' + fixed + items + '</ul>' : '<p class="cc-empty">Nothing planned for this day. Add something below.</p>') +
      (sug ? '<div class="cc-sugs">' + sug + '</div>' : '') + '</section>';
  }

  function activities() {
    var inDay = plan(cur);
    return '<section aria-labelledby="cc-act-h" class="cc-acts"><div class="cc-card__top"><h2 id="cc-act-h">Things to do</h2><span class="cc-count">Sample ideas, rough prices</span></div><ul class="cc-grid">' + M.activities.map(function (a) {
      var on = inDay.indexOf(a.id) >= 0;
      return '<li class="cc-act" style="--ah:' + a.hue + '"><div class="cc-act__art" aria-hidden="true"><span class="badge badge--secondary">' + esc(a.category) + '</span></div>' +
        '<div class="cc-act__body"><h3>' + esc(a.name) + '</h3><p>' + a.hours + ' h, ' + esc(a.area) + '</p><p class="cc-act__cost">' + (a.cost ? money(a.cost) + ' per person' : 'Free') + '</p></div>' +
        (M.days.length ? '<button type="button" class="btn ' + (on ? 'btn--outline' : 'btn--primary') + ' btn--sm" data-' + (on ? 'remove' : 'add') + '="' + esc(a.id) + '">' + (on ? 'Remove from this day' : 'Add to ' + esc(M.days[cur].label)) + '</button>' : '') + '</li>';
    }).join('') + '</ul></section>';
  }

  function render() {
    var keep = g.scrollY;
    host.innerHTML = header() + '<div class="cc-top">' + costPanel() + '<div class="cc-col">' + band() + dayPanel() + '</div></div>' + activities();
    C.hydrateIcons(host);
    g.scrollTo(0, keep);
  }

  function save(fn) { fn(store); render(); }
  host.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var k = key(cur);
    if (b.hasAttribute('data-day')) { cur = Number(b.getAttribute('data-day')); render(); return; }
    var add = b.getAttribute('data-add'), rem = b.getAttribute('data-remove'), sa = b.getAttribute('data-sug-add'), sn = b.getAttribute('data-sug-no');
    if (add) save(function (s) { var l = s.plans[k] || (s.plans[k] = []); if (l.indexOf(add) < 0) l.push(add); C.toast('Added to ' + M.days[cur].label); });
    else if (rem) save(function (s) { s.plans[k] = (s.plans[k] || []).filter(function (x) { return x !== rem; }); if (!s.plans[k].length) delete s.plans[k]; C.toast('Removed', 'info'); });
    else if (sa) save(function (s) {
      var sug = M.suggestions.filter(function (x) { return x.id === sa; })[0];
      var l = s.plans[k] || (s.plans[k] = []); if (l.indexOf(sug.activityId) < 0) l.push(sug.activityId);
      C.toast('Added to ' + M.days[cur].label);
    });
    else if (sn) save(function (s) { s.dismissed.push(k + '|' + sn); });
  });

  C.initChrome();
  render();
})(window);
