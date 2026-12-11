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
  if (!P || !meta) return;
  var when = function (iso) {
    return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };
  var box = doc.createElement('span');
  box.id = 'priced-at';
  box.textContent = P.lastPricedAt ? 'Priced ' + when(P.lastPricedAt) : 'Not priced yet';
  meta.appendChild(box);

  if (P.canRefresh || P.availableAt) {
    var btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--ghost btn--xs';
    btn.id = 'refresh-prices';
    btn.textContent = 'Refresh prices';
    var note = doc.createElement('span');
    note.id = 'refresh-note';
    note.setAttribute('role', 'status');
    if (!P.canRefresh) {
      btn.disabled = true;
      note.textContent = 'Again at ' + new Date(P.availableAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    }
    btn.addEventListener('click', function () {
      btn.disabled = true;
      note.textContent = 'Starting';
      fetch('/api/v11/trips/' + encodeURIComponent((g.LAYOVER_URLS.trip.split('/').pop())) + '/refresh', { method: 'POST', credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) { note.textContent = res.ok ? 'Refreshing, new prices in a few minutes' : (res.body.error || 'Could not refresh'); })
        .catch(function () { btn.disabled = false; note.textContent = 'Could not refresh'; });
    });
    meta.appendChild(btn);
    meta.appendChild(note);
  }
})(window);
