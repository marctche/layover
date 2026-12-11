/* PARKED, NOT WIRED (see README.md). "Alex and Casey have ranked. You haven't yet." line, plus the matching progress
   bar and "2 of 3 have ranked" counters on the trip page, rank page and cities summary. Extracted from the removed
   demo script.
   Input: window.LAYOVER_RANK_PROGRESS = {
     who: '<viewer member id>', stage: 'rank_cities',
     members: [{ id, name, coordinator, ranked }],      // members who rank; the coordinator may be listed with ranked:false
     proposals: [{ name }],                              // cities waiting on the coordinator
     coordinatorName: 'Maya' }
   TODO(live): fill that object on the server from the real rank state (trip_members plus saved boards; see
   buildLiveRank in src/ui/v11/live-routes.ts / live.ts). Note the live pages already show their own count in some
   places; reconcile so one source of truth sets every one of these elements. */
(function (g) {
  'use strict';
  var doc = document, D = g.LAYOVER_RANK_PROGRESS;
  if (!D) return;
  var mem = D.members || [];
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
      var isC = !!(me && me.coordinator);
      rc.textContent = (isC ? 'Members rank the cities. ' : me ? 'Put the cities you want most at the top. ' : '') + line();
    }
    var c1 = doc.getElementById('step1-count'); if (c1) c1.textContent = of;
    var mt = doc.querySelector('#step-meter .meter__track');
    if (mt) { mt.setAttribute('aria-label', 'Members who have ranked'); mt.setAttribute('aria-valuemax', String(mem.length)); mt.setAttribute('aria-valuenow', String(done.length)); mt.setAttribute('aria-valuetext', of); var f = mt.querySelector('.meter__fill'); if (f) f.style.width = pct + '%'; }
    var mx = doc.querySelector('#step-meter .meter__text'); if (mx) mx.innerHTML = '<b>' + done.length + '</b> of ' + mem.length + ' have ranked';
    var sum = doc.getElementById('cities-sum');
    if (sum) {
      var prop = D.proposals || [];
      sum.textContent = prop.length ? prop.map(function (p) { return p.name; }).join(' and ') + (prop.length === 1 ? ' is' : ' are') + ' waiting on ' + (D.coordinatorName || 'the coordinator') + '.' : 'Every city is in the plan.';
    }
  }
  /* The page scripts re-render their own DOM, so reapply after changes settle. */
  var mo = new MutationObserver(function () { clearTimeout(mo.t); mo.t = setTimeout(run, 50); });
  function run() { mo.disconnect(); apply(); mo.observe(doc.body, { childList: true, subtree: true }); }
  run();
})(window);
