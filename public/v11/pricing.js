/* Loading screen after setup. Polls the per-city pricing progress and moves on to the trip page when the
   server says so. The server decides on "done" and on its own 30 second limit; the timer below is a backstop for
   a run that never starts, so nobody is trapped here. */
(function () {
  'use strict';
  var URLS = window.LAYOVER_URLS || {}, LIVE = window.LAYOVER_LIVE || {};
  var TRIP_URL = URLS.trip || 'trip.html';
  var WAIT_MS = 30000, POLL_MS = 2000;
  var list = document.getElementById('city-list');
  var copy = document.getElementById('wait-copy');
  var title = document.getElementById('wait-title');
  var go = document.getElementById('go-trip');
  go.setAttribute('href', TRIP_URL);
  var left = false;
  function leave() { if (left) return; left = true; window.location.href = TRIP_URL; }
  var LABEL = { pending: 'Pricing', priced: 'Priced', missing: 'No price yet' };
  function render(view) {
    list.textContent = '';
    view.cities.forEach(function (c) {
      var li = document.createElement('li');
      var name = document.createElement('span'); name.textContent = c.name;
      var st = document.createElement('span'); st.className = 'state'; st.setAttribute('data-state', c.state); st.textContent = LABEL[c.state] || c.state;
      li.appendChild(name); li.appendChild(st); list.appendChild(li);
    });
  }
  // Rotating copy while the run goes. City names come from the latest progress; cities still being priced come first.
  var cityNames = [], tick = 0, finished = false;
  function lines() {
    var out = ['Lining up the cities'];
    cityNames.forEach(function (n) {
      out.push('Checking flights to ' + n);
      out.push('Asking hotels in ' + n + ' nicely');
      out.push('Counting what a day in ' + n + ' costs');
    });
    out.push('Comparing the orders', 'Working out the night splits');
    return out;
  }
  function rotate() {
    if (finished) return;
    var all = lines();
    copy.textContent = all[tick % all.length];
    tick += 1;
  }
  var pending = false;
  function poll() {
    if (left || pending) return;
    pending = true;
    fetch('/api/v11/trips/' + encodeURIComponent(LIVE.tripId) + '/pricing-progress', { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('poll'); return r.json(); })
      .then(function (view) {
        render(view);
        var open = view.cities.filter(function (c) { return c.state === 'pending'; });
        cityNames = (open.length ? open : view.cities).map(function (c) { return c.name; });
        if (view.proceed) {
          finished = true;
          title.textContent = view.reason === 'done' ? 'Prices are in' : 'Still pricing in the background';
          copy.textContent = 'Opening the trip.';
          setTimeout(leave, 600);
        }
      })
      .catch(function () { /* keep trying until the backstop */ })
      .then(function () { pending = false; });
  }
  rotate();
  setInterval(rotate, 2200);
  poll();
  setInterval(poll, POLL_MS);
  setTimeout(leave, WAIT_MS + 2500);
})();
