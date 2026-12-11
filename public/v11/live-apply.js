/* Trip page: puts the live trip's facts into the static strings of trip.html that the mockup wrote by hand
   (title, dates, names, stage). Runs after trip.js. A no-op on the demo trip. */
(function (g) {
  'use strict';
  var T = g.TRIP;
  if (!T || !T.isLive) return;
  var L = T.live, doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  function text(sel, v) { var n = $(sel); if (n) n.textContent = v; }

  var open = !T.startISO;
  var STEPS = ['Suggest and rate', 'Rank favourites', 'Compare routes', T.coordinatorName() + ' approves'];
  var idx = T.stageIndex();

  /* header */
  text('#trip-btn > span:first-child', T.name);
  text('#trip-title', T.name);
  var dates = $('.trip-head__dates');
  if (dates) {
    dates.innerHTML = open ? 'Dates open' : '<time datetime="' + T.startISO + '"></time> – <time datetime="' + T.endISO + '"></time>';
    if (!open) { var ts = dates.querySelectorAll('time'); ts[0].textContent = T.start; ts[1].textContent = T.end + ', ' + T.year; }
  }
  var meta = $('.trip-head__meta');
  if (meta) {
    meta.innerHTML = '';
    if (T.nights !== null && T.nights !== undefined) { var n = doc.createElement('span'); n.textContent = T.nights + (T.nights === 1 ? ' night' : ' nights'); meta.appendChild(n); }
    if (T.origin) {
      var o = doc.createElement('span'); o.appendChild(doc.createTextNode('Flies out of '));
      var code = doc.createElement('span'); code.className = 'code'; code.textContent = T.origin.code; o.appendChild(code); meta.appendChild(o);
    }
  }
  /* prices still on their way for some cities */
  var still = (g.LAYOVER_LIVE.pricing && g.LAYOVER_LIVE.pricing.stillPricing) || [];
  if (still.length && meta) {
    var sp = doc.createElement('span'); sp.id = 'still-pricing';
    sp.textContent = 'Still pricing: ' + still.join(', ');
    meta.appendChild(sp);
  }
  /* the viewer's own cost for the Most Wanted route, from the same data as the Routes page */
  var head = g.LAYOVER_LIVE.pricing && g.LAYOVER_LIVE.pricing.headline;
  if (head && meta) {
    var hc = doc.createElement('span'); hc.id = 'headline-cost';
    hc.textContent = head.price + ' on the Most Wanted route';
    if (head.sources) hc.setAttribute('title', 'Prices from: ' + head.sources);
    meta.appendChild(hc);
  }
  var map = $('#map');
  if (map) map.setAttribute('data-label', 'Map of the trip cities. Everyone flies from ' + (T.origin ? T.origin.city : 'their home airport') + '.');

  /* account */
  var me = T.person(T.viewer), meBtn = $('#me-btn');
  if (me && meBtn) {
    meBtn.setAttribute('aria-label', 'Your account, ' + me.name);
    var av = $('.avatar', meBtn); if (av) { av.textContent = me.name.charAt(0); av.style.setProperty('--h', me.hue); }
  }
  text('#me-menu .menu__strong', L.viewerName || (me && me.name) || '');
  var mm = $('#me-menu .menu__label span:last-child'); if (mm) mm.textContent = (me && me.coordinator ? 'Coordinator of ' : 'Member of ') + T.name;

  /* stage */
  var step = $('.stage__head .stage__step'); if (step) step.textContent = 'Step ' + (idx + 1) + ' of 4';
  var sh = $('.stage__head p'); if (sh && step) { sh.innerHTML = ''; sh.appendChild(step); sh.appendChild(doc.createTextNode(' ' + STEPS[idx])); }
  var bar = $('#stage-bar'); if (bar) bar.setAttribute('aria-label', STEPS[idx] + (idx === 0 ? ', answers in' : ''));
  if (idx > 0) {
    var wait = L.waitingOn || [];
    text('#stage-note', idx === 1
      ? (wait.length ? 'Waiting on ' + wait.join(', ') + ' to rank their favourites.' : 'Everyone has ranked. ' + T.coordinatorName() + ' can move on to routes.')
      : 'The group is comparing routes.');
  }

  /* dates and crew copy */
  text('#dates .sec-head__text p', open ? 'Dates are open. ' + T.coordinatorName() + ' sets them.' : T.start + ' to ' + T.end + ', ' + T.year + ', set by ' + T.coordinatorName() + '.');
  var req = $('#dates [data-tip]'); if (req) req.setAttribute('data-tip', 'Requests go to ' + T.coordinatorName());
  var sug = $('#cities .sec-head__actions [data-tip]'); if (sug) sug.setAttribute('data-tip', T.coordinatorName() + ' accepts suggestions');
  var waiting = T.order.filter(function (id) { return T.isSuggested(T.city(id)); }).length;
  text('#cities-sum', T.order.length === 0 ? 'No cities yet. Suggest the first one.' :
    waiting ? waiting + (waiting === 1 ? ' suggestion is' : ' suggestions are') + ' waiting for answers.' : 'Every city is in the plan.');

  /* how it works */
  text('#how .sec-head__text p', T.coordinatorName() + ' makes the final call.');
  var steps = doc.querySelectorAll('#steps .step');
  if (steps.length === 4) {
    var h4 = steps[3].querySelector('h3'); if (h4) h4.textContent = STEPS[3];
    var c3 = steps[2].querySelector('.step__copy');
    if (c3) c3.textContent = 'Routes that fit the dates' + (L.fixedEvents.length ? ' and the fixed events' : '') + ', with cost and travel time.';
    var c4 = steps[3].querySelector('.step__copy'); if (c4) c4.textContent = 'Everyone votes. ' + T.coordinatorName() + ' approves one route.';
    Array.prototype.forEach.call(steps, function (li, i) {
      li.classList.toggle('is-current', i === idx);
      li.classList.toggle('is-locked', i > idx);
      var st = li.querySelector('.step__state');
      if (st && i < idx) st.innerHTML = '<span class="badge badge--secondary">Done</span>';
      else if (st && i === idx && i > 0) st.innerHTML = '<span class="badge badge--accent">Now</span>';
    });
    var meterHost = $('#step-meter'); if (meterHost && idx > 0) meterHost.hidden = true;
  }


  /* next step: follows the stage. Suggest and rate keeps trip.js's rating postcard and adds the way on. */
  (function () {
    var stack = $('#next-stack'), U = g.LAYOVER_URLS || {};
    if (!stack) return;
    var stage = L.stage, coord = L.viewerRole === 'coordinator';
    var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    function card(title, lines, link, label) {
      stack.classList.remove('is-stacked');
      stack.innerHTML = '<article class="postcard" data-pos="0" aria-labelledby="next-h"><div class="postcard__msg">' +
        '<div class="postcard__top"><p class="postcard__for">Your next step</p></div>' +
        '<h2 id="next-h">' + esc(title) + '</h2>' +
        (lines.length ? '<ul class="postcard__list">' + lines.map(function (l) { return '<li><span>' + esc(l) + '</span></li>'; }).join('') + '</ul>' : '') +
        (link ? '<a class="btn btn--primary" id="next-go" href="' + esc(link) + '">' + esc(label) + '</a>' : '') +
        '</div></article>';
    }
    if (stage === 'rank_cities') {
      if (!L.rankableCount) card('Nothing to rank yet', [], '', '');
      else if (L.viewerRanked) card('Waiting for others', (L.waitingOn || []).length ? ['Still ranking: ' + L.waitingOn.join(', ')] : ['Everyone has ranked.'], U.rank, 'Review your ranking');
      else card('Rank your favourites', [], U.rank, 'Rank cities');
    } else if (stage === 'compare_routes') {
      card('Compare routes', [], U.routes, 'Go to routes');
    } else if (stage === 'approved') {
      card('Trip approved', [], U.routes, 'See the route');
    } else if (stage === 'suggest_and_rate') {
      var box = doc.createElement('div');
      box.id = 'start-ranking';
      stack.parentNode.insertBefore(box, stack.nextSibling);
      if (coord) {
        var b = doc.createElement('button'); b.type = 'button'; b.className = 'btn btn--outline'; b.textContent = 'Start ranking';
        var msg = doc.createElement('span'); msg.setAttribute('role', 'status');
        b.addEventListener('click', function () {
          var left = T.order.filter(function (id) { return T.isSuggested(T.city(id)); }).length;
          if (!g.confirm(left ? left + (left === 1 ? ' suggestion is' : ' suggestions are') + ' still open. Start ranking anyway?' : 'Start ranking? Everyone ranks their favourite cities next.')) return;
          b.disabled = true; msg.textContent = 'Starting';
          fetch('/api/v11/trips/' + encodeURIComponent(L.tripId) + '/advance', { method: 'POST', credentials: 'same-origin' })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not start ranking.'); }); })
            .then(function () { g.location.href = U.rank; })
            .catch(function (e) { b.disabled = false; msg.textContent = e.message || 'Could not start ranking.'; });
        });
        box.appendChild(b); box.appendChild(msg);
      } else {
        box.textContent = 'Ranking has not started. ' + T.coordinatorName() + ' starts it.';
      }
    }
  })();

  /* nothing here is made up any more */
  var tag = $('#demo-tag'); if (tag && tag.parentNode && tag.parentNode.parentNode) tag.parentNode.parentNode.remove();
  var foot = $('.foot__demo'); if (foot) foot.remove();
})(window);
