/* Price alerts and the refresh panel. Loads after the page's own scripts. The alert entries themselves
   reach the bell through TRIP.notifications (shared/trip-data.js); this file marks them read on the server
   and, on the trip page, shows when prices were last fetched and lets the coordinator refresh them. */
(function (g) {
  'use strict';
  var doc = document;
  var $ = function (s) { return doc.querySelector(s); };
  var alerts = g.LAYOVER_ALERTS || [];
  var unread = [];
  alerts.forEach(function (a) { if (a.unread) unread = unread.concat(a.ids); });

  function markRead() {
    if (!unread.length) return;
    var send = unread;
    unread = [];
    fetch('/api/v11/price-alerts/read', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: send })
    }).then(function (r) { if (!r.ok) unread = unread.concat(send); }).catch(function () { unread = unread.concat(send); });
  }
  var bell = $('#bell-btn'), all = $('#mark-read');
  if (bell) bell.addEventListener('click', markRead);
  if (all) all.addEventListener('click', markRead);

  var P = g.LAYOVER_PRICING, meta = $('.trip-head__meta');
  if (!P) return;
  var when = function (iso) {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };

  /* The coordinator's Refresh prices: one wiring for the trip page and for the "could not price" notices on Routes and Lab. */
  var base = '/api/v11/trips/' + encodeURIComponent(decodeURIComponent(g.LAYOVER_URLS.trip.split('/').pop())) + '/refresh';
  var json = function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); };
  function wireRefresh(btn, note) {
    if (!P.canRefresh) {
      btn.disabled = true;
      if (P.availableAt) note.textContent = 'Again at ' + new Date(P.availableAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    }
    function fail(msg) { btn.disabled = false; note.textContent = msg; }
    /* The run starts after the 202, so a failed start only shows in the run's own status. */
    function watch(before, tries) {
      if (tries > 30) return fail('Refresh did not start. Try again.');
      setTimeout(function () {
        fetch(base, { credentials: 'same-origin' }).then(json).then(function (res) {
          var run = res.ok && res.body.run;
          if (run && run.id !== before) {
            if (run.status === 'failed') return fail(run.limit || 'Refresh failed. Try again.');
            if (run.status === 'succeeded' || run.status === 'partial') { note.textContent = 'Prices updated. Reload to see them.'; return; }
          }
          watch(before, tries + 1);
        }).catch(function () { watch(before, tries + 1); });
      }, 3000);
    }
    btn.addEventListener('click', function () {
      btn.disabled = true;
      note.textContent = 'Starting';
      fetch(base, { credentials: 'same-origin' }).then(json).then(function (cur) {
        var before = cur.ok && cur.body.run ? cur.body.run.id : null;
        return fetch(base, { method: 'POST', credentials: 'same-origin' }).then(json).then(function (res) {
          if (!res.ok) return fail(res.body.error || 'Could not refresh');
          note.textContent = 'Refreshing, new prices in a few minutes';
          watch(before, 0);
        });
      }).catch(function () { fail('Could not refresh'); });
    });
  }
  Array.prototype.forEach.call(doc.querySelectorAll('[data-refresh-prices]'), function (btn) {
    wireRefresh(btn, btn.parentNode.querySelector('[data-refresh-note]'));
  });

  if (!meta) return;
  var box = doc.createElement('span');
  box.id = 'priced-at';
  box.textContent = P.lastPricedAt ? 'Priced ' + when(P.lastPricedAt) : 'Not priced yet';
  meta.appendChild(box);
  /* A run that left something unpriced says so, instead of a quiet "Priced". */
  (P.problems || []).forEach(function (t) {
    var pr = doc.createElement('span'); pr.className = 'price-problem'; pr.textContent = t; meta.appendChild(pr);
  });

  /* A run is going: say so, never offer a refresh, and reload into the new prices when it ends. */
  if (P.running) {
    var going = doc.createElement('span');
    going.id = 'pricing-running';
    going.setAttribute('role', 'status');
    going.textContent = 'Pricing your trip';
    meta.appendChild(going);
    var tid = decodeURIComponent(g.LAYOVER_URLS.trip.split('/').pop()), busy = false;
    setInterval(function () {
      if (busy) return;
      busy = true;
      fetch('/api/v11/trips/' + encodeURIComponent(tid) + '/pricing-progress', { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error('poll'); return r.json(); })
        .then(function (view) { if (view.state === 'done') g.location.reload(); })
        .catch(function () { /* keep trying */ })
        .then(function () { busy = false; });
    }, 2000);
  } else if (P.canRefresh || P.availableAt) {
    var btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--ghost btn--xs';
    btn.id = 'refresh-prices';
    btn.textContent = 'Refresh prices';
    var note = doc.createElement('span');
    note.id = 'refresh-note';
    note.setAttribute('role', 'status');
    wireRefresh(btn, note);
    meta.appendChild(btn);
    meta.appendChild(note);
  }
})(window);
