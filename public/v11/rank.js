/* Layover v11 "quiet" - Stage 2: Three-Zone Drag-to-Rank controller. */
(function (g) {
  'use strict';
  var doc = document;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };

  var T = g.TRIP;
  var C = g.LChrome;

  var ZONES = [
    { id: 'love', label: 'Love it', desc: 'Top priority' },
    { id: 'sure', label: 'Sure', desc: 'Happy to include' },
    { id: 'pass', label: 'Pass', desc: 'Skip if tight' }
  ];

  var INITIAL_BOARD = {
    love: ['SEL', 'PEK'],
    sure: ['CKG'],
    pass: ['SZX'],
    new: []
  };

  var PINNED = ['HKG', 'TYO'];

  /* Live trip: the server's board, pinned cities and stage replace the demo values. */
  var LR = T.isLive && g.LAYOVER_LIVE && g.LAYOVER_LIVE.rank;
  if (LR) {
    INITIAL_BOARD = { love: LR.board.love.slice(), sure: LR.board.sure.slice(), pass: LR.board.pass.slice(), new: (LR.unplaced || []).slice() };
    PINNED = LR.pinned.slice();
  }
  var SAVED = null;

  var state = cloneBoard(INITIAL_BOARD);
  var dirty = false;
  var dragCity = null;
  var dropPos = null; // { zoneId, index }

  function cloneBoard(b) {
    return { love: b.love.slice(), sure: b.sure.slice(), pass: b.pass.slice(), new: (b.new || []).slice() };
  }

  function zoneMeta(id) {
    for (var i = 0; i < ZONES.length; i++) if (ZONES[i].id === id) return ZONES[i];
    return ZONES[0];
  }

  /* 'new' is the list of cities the member has not placed yet; it is not a zone and nothing can be dropped back into it */
  function findCity(code) {
    var ni = state.new.indexOf(code);
    if (ni >= 0) return { zoneIdx: -1, zoneId: 'new', index: ni };
    for (var i = 0; i < ZONES.length; i++) {
      var zid = ZONES[i].id;
      var idx = state[zid].indexOf(code);
      if (idx >= 0) return { zoneIdx: i, zoneId: zid, index: idx };
    }
    return null;
  }

  function announce(msg) {
    var live = $('#rank-live');
    if (!live) return;
    live.textContent = '';
    requestAnimationFrame(function () { live.textContent = msg; });
  }

  function updateStatus() {
    var el = $('#rank-status');
    if (!el) return;
    var total = state.love.length + state.sure.length + state.pass.length;
    var fresh = state.new.length;
    el.textContent = fresh
      ? fresh + (fresh === 1 ? ' new city to place' : ' new cities to place') + ', then save'
      : total + (total === 1 ? ' optional city ranked' : ' optional cities ranked') + (dirty ? ', unsaved changes' : '');
    var saveBtn = $('#save-btn');
    if (saveBtn && LR) saveBtn.disabled = !LR.open || fresh > 0;
  }

  function renderPinned() {
    var list = $('#pinned-list');
    if (!list) return;
    list.innerHTML = PINNED.map(function (code) {
      var city = T.city(code);
      var country = T.countryOf(code);
      var badgeCls = city.state === 'fixed' ? 'badge--outline' : 'badge--secondary';
      return '<li class="pinned__item">' +
        C.stamp(city.cc, 'stamp--sm') +
        '<div class="pinned__info">' +
          '<div class="pinned__name-row">' +
            '<span class="pinned__name">' + C.esc(city.name) + '</span>' +
            '<span class="code">' + C.esc(city.code) + '</span>' +
          '</div>' +
          '<span class="pinned__country">' + C.esc(country ? country.name : '') + '</span>' +
        '</div>' +
        '<span class="badge ' + badgeCls + '">' + C.esc(T.stateLabel(city)) + '</span>' +
      '</li>';
    }).join('');
  }

  function canMoveUp(zoneIdx, idx) {
    return !(zoneIdx === 0 && idx === 0);
  }

  function canMoveDown(zoneIdx, idx) {
    var zid = ZONES[zoneIdx].id;
    return !(zoneIdx === ZONES.length - 1 && idx === state[zid].length - 1);
  }

  function renderZones(focusTarget) {
    var host = $('#zones');
    if (!host) return;
    var newHTML = !state.new.length ? '' : '<section class="zone zone--new" data-zone="new" aria-labelledby="zone-h-new">' +
      '<div class="zone__head"><div class="zone__title-group">' +
        '<span class="zone__tone zone__tone--new" aria-hidden="true"></span>' +
        '<h3 class="zone__title" id="zone-h-new">New</h3>' +
        '<span class="zone__desc">Place each city in a zone</span></div>' +
        '<span class="zone__count code">' + (state.new.length === 1 ? '1 city' : state.new.length + ' cities') + '</span></div>' +
      '<ul class="zone__list" role="list" aria-label="New cities" data-zone-list="new">' +
      state.new.map(function (code) {
        var city = T.city(code), country = T.countryOf(code);
        return '<li class="rank-card rank-card--new" role="listitem" draggable="true" data-city="' + C.esc(code) + '" data-zone="new">' +
          '<span class="rank-card__grip" aria-hidden="true">' + C.icon('grip') + '</span>' +
          '<span class="rank-card__pos code">New</span>' +
          C.stamp(city.cc, 'stamp--sm') +
          '<div class="rank-card__body"><div class="rank-card__title"><span class="rank-card__name">' + C.esc(city.name) + '</span>' +
            '<span class="code">' + C.esc(city.code) + '</span></div>' +
            '<span class="rank-card__sub">' + C.esc(country ? country.name : '') + '</span></div>' +
          '<div class="rank-card__actions">' + ZONES.map(function (z) {
            return '<button class="rank-card__place" type="button" data-place="' + z.id + '" data-city="' + C.esc(code) + '" aria-label="Put ' + C.esc(city.name) + ' in ' + C.esc(z.label) + '">' + C.esc(z.label) + '</button>';
          }).join('') + '</div></li>';
      }).join('') + '</ul></section>';
    host.innerHTML = newHTML + ZONES.map(function (z, zIdx) {
      var list = state[z.id];
      var countLabel = list.length === 1 ? '1 city' : list.length + ' cities';
      var itemsHTML = list.length ? list.map(function (code, idx) {
        var city = T.city(code);
        var country = T.countryOf(code);
        var upDisabled = !canMoveUp(zIdx, idx);
        var downDisabled = !canMoveDown(zIdx, idx);
        return '<li class="rank-card" role="listitem" draggable="true" data-city="' + C.esc(code) + '" data-zone="' + z.id + '" data-index="' + idx + '">' +
          '<span class="rank-card__grip" aria-hidden="true">' + C.icon('grip') + '</span>' +
          '<span class="rank-card__pos code">#' + (idx + 1) + '</span>' +
          C.stamp(city.cc, 'stamp--sm') +
          '<div class="rank-card__body">' +
            '<div class="rank-card__title">' +
              '<span class="rank-card__name">' + C.esc(city.name) + '</span>' +
              '<span class="code">' + C.esc(city.code) + '</span>' +
            '</div>' +
            '<span class="rank-card__sub">' + C.esc(country ? country.name : '') + '</span>' +
          '</div>' +
          '<div class="rank-card__actions">' +
            '<button class="rank-card__move" type="button" data-move="up" data-city="' + C.esc(code) + '" aria-label="Move ' + C.esc(city.name) + ' up"' + (upDisabled ? ' disabled' : '') + '>' + C.icon('arrowUp') + '</button>' +
            '<button class="rank-card__move" type="button" data-move="down" data-city="' + C.esc(code) + '" aria-label="Move ' + C.esc(city.name) + ' down"' + (downDisabled ? ' disabled' : '') + '>' + C.icon('arrowDown') + '</button>' +
          '</div>' +
        '</li>';
      }).join('') : '<li class="zone__empty">No cities in ' + C.esc(z.label) + '. Drag a city here or use the arrow buttons.</li>';

      return '<section class="zone" data-zone="' + z.id + '" aria-labelledby="zone-h-' + z.id + '">' +
        '<div class="zone__head">' +
          '<div class="zone__title-group">' +
            '<span class="zone__tone zone__tone--' + z.id + '" aria-hidden="true"></span>' +
            '<h3 class="zone__title" id="zone-h-' + z.id + '">' + C.esc(z.label) + '</h3>' +
            '<span class="zone__desc">' + C.esc(z.desc) + '</span>' +
          '</div>' +
          '<span class="zone__count code">' + countLabel + '</span>' +
        '</div>' +
        '<ul class="zone__list" role="list" aria-label="' + C.esc(z.label) + ' cities" data-zone-list="' + z.id + '">' +
          itemsHTML +
        '</ul>' +
      '</section>';
    }).join('');

    updateStatus();

    if (focusTarget) {
      var btn = $('.rank-card__move[data-city="' + focusTarget.city + '"][data-move="' + focusTarget.dir + '"]', host);
      if (btn && !btn.disabled) {
        btn.focus();
      } else {
        var altDir = focusTarget.dir === 'up' ? 'down' : 'up';
        var alt = $('.rank-card__move[data-city="' + focusTarget.city + '"][data-move="' + altDir + '"]', host);
        if (alt && !alt.disabled) alt.focus();
      }
    }
  }

  function moveCityStep(code, dir) {
    var pos = findCity(code);
    if (!pos) return;
    var list = state[pos.zoneId];
    var targetZoneId = pos.zoneId;
    var targetIdx = pos.index;

    if (dir === 'up') {
      if (pos.index > 0) {
        targetIdx = pos.index - 1;
        list.splice(pos.index, 1);
        list.splice(targetIdx, 0, code);
      } else if (pos.zoneIdx > 0) {
        targetZoneId = ZONES[pos.zoneIdx - 1].id;
        list.splice(pos.index, 1);
        state[targetZoneId].push(code);
        targetIdx = state[targetZoneId].length - 1;
      } else {
        return;
      }
    } else {
      if (pos.index < list.length - 1) {
        targetIdx = pos.index + 1;
        list.splice(pos.index, 1);
        list.splice(targetIdx, 0, code);
      } else if (pos.zoneIdx < ZONES.length - 1) {
        targetZoneId = ZONES[pos.zoneIdx + 1].id;
        list.splice(pos.index, 1);
        state[targetZoneId].unshift(code);
        targetIdx = 0;
      } else {
        return;
      }
    }

    dirty = true;
    var city = T.city(code);
    var zm = zoneMeta(targetZoneId);
    renderZones({ city: code, dir: dir });
    announce('Moved ' + city.name + ' to #' + (targetIdx + 1) + ' in ' + zm.label);
  }

  function moveCityTo(code, targetZoneId, targetIndex) {
    var pos = findCity(code);
    if (!pos) return;
    var sourceList = state[pos.zoneId];
    sourceList.splice(pos.index, 1);
    var destList = state[targetZoneId];
    var clamped = Math.max(0, Math.min(targetIndex, destList.length));
    destList.splice(clamped, 0, code);

    dirty = true;
    var city = T.city(code);
    var zm = zoneMeta(targetZoneId);
    renderZones();
    announce('Moved ' + city.name + ' to #' + (clamped + 1) + ' in ' + zm.label);
  }

  function clearDropIndicators() {
    $$('.zone.is-drop-target').forEach(function (z) { z.classList.remove('is-drop-target'); });
    $$('.rank-card.is-drop-before, .rank-card.is-drop-after').forEach(function (c) {
      c.classList.remove('is-drop-before', 'is-drop-after');
    });
  }

  function bindBoardEvents() {
    var host = $('#zones');
    if (!host) return;

    host.addEventListener('click', function (e) {
      var place = e.target.closest('.rank-card__place');
      if (place) { moveCityTo(place.getAttribute('data-city'), place.getAttribute('data-place'), state[place.getAttribute('data-place')].length); return; }
      var btn = e.target.closest('.rank-card__move');
      if (!btn || btn.disabled) return;
      moveCityStep(btn.getAttribute('data-city'), btn.getAttribute('data-move'));
    });

    host.addEventListener('dragstart', function (e) {
      var card = e.target.closest('.rank-card');
      if (!card) return;
      dragCity = card.getAttribute('data-city');
      dropPos = null;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', dragCity);
      }
      requestAnimationFrame(function () { card.classList.add('is-dragging'); });
    });

    host.addEventListener('dragover', function (e) {
      if (!dragCity) return;
      var zone = e.target.closest('.zone');
      if (!zone || zone.getAttribute('data-zone') === 'new') { dropPos = null; return; }
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

      clearDropIndicators();
      zone.classList.add('is-drop-target');

      var zoneId = zone.getAttribute('data-zone');
      var card = e.target.closest('.rank-card');
      if (card && card.getAttribute('data-city') !== dragCity) {
        var r = card.getBoundingClientRect();
        var after = e.clientY > r.top + r.height / 2;
        card.classList.add(after ? 'is-drop-after' : 'is-drop-before');
        var idx = parseInt(card.getAttribute('data-index'), 10);
        var src = findCity(dragCity);
        var rawTarget = after ? idx + 1 : idx;
        if (src && src.zoneId === zoneId && src.index < rawTarget) rawTarget -= 1;
        dropPos = { zoneId: zoneId, index: rawTarget };
      } else {
        var list = state[zoneId];
        var srcSame = findCity(dragCity);
        var endIdx = srcSame && srcSame.zoneId === zoneId ? list.length - 1 : list.length;
        dropPos = { zoneId: zoneId, index: endIdx };
      }
    });

    host.addEventListener('dragleave', function (e) {
      var zone = e.target.closest('.zone');
      if (zone && !zone.contains(e.relatedTarget)) {
        zone.classList.remove('is-drop-target');
      }
    });

    host.addEventListener('drop', function (e) {
      if (!dragCity) return;
      e.preventDefault();
      var code = dragCity;
      var target = dropPos;
      clearDropIndicators();
      dragCity = null;
      dropPos = null;
      if (target) moveCityTo(code, target.zoneId, target.index);
    });

    host.addEventListener('dragend', function () {
      clearDropIndicators();
      $$('.rank-card.is-dragging').forEach(function (c) { c.classList.remove('is-dragging'); });
      dragCity = null;
      dropPos = null;
    });
  }

  var goGate = null;
  function bindFooterActions() {
    var saveBtn = $('#save-btn');
    var resetBtn = $('#reset-btn');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        if (!LR) {
          dirty = false;
          updateStatus();
          C.toast('Ranking saved for ' + T.name, 'check');
          return;
        }
        var ids = function (zone) { return state[zone].map(function (code) { return T.city(code).destId; }); };
        saveBtn.disabled = true;
        post('rank', { loveIt: ids('love'), sure: ids('sure'), pass: ids('pass') }).then(function () {
          SAVED = cloneBoard(state);
          if (goGate) { goGate.hidden = false; goGate.style.display = ''; goGate = null; }
          dirty = false;
          updateStatus();
          C.toast('Ranking saved for ' + T.name, 'check');
        }).catch(function (err) {
          C.toast(err.message, 'info');
        }).then(function () { saveBtn.disabled = !LR.open; });
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state = cloneBoard(SAVED || INITIAL_BOARD);
        dirty = false;
        renderZones();
        updateStatus();
        announce('Ranking reset to initial order');
        C.toast('Ranking reset to initial order', 'rotateCcw');
      });
    }
  }

  function post(path, body) {
    return fetch('/api/v11/trips/' + encodeURIComponent(T.live.tripId) + '/' + path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
        return j;
      });
    });
  }

  /* Live trip: real copy, who has ranked, and the coordinator's way on to routes. */
  function applyLive() {
    var back = $('.back-link span'); if (back) back.textContent = 'Back to ' + T.name;
    var tag = $('#demo-tag'); if (tag && tag.parentNode) tag.remove();
    var foot = $('.foot__demo'); if (foot) foot.remove();
    var step = $('.rank-head__title-row .badge');
    if (step) step.textContent = 'Step ' + (T.stageIndex() + 1) + ' of 3';
    var copy = $('.rank-head__copy');
    var wait = LR.waitingOn;
    var save = $('#save-btn'), reset = $('#reset-btn');
    if (LR.isCoordinator) {
      /* The coordinator never ranks: the page shows who has, read-only. */
      var h1 = $('.rank-head h1'); if (h1) h1.textContent = 'Group ranking';
      if (copy) copy.textContent = !LR.voters.length ? 'No members have joined yet.'
        : wait.length ? 'Members rank the cities. Waiting on ' + wait.join(', ') + '.' : 'Everyone has ranked.';
      var pinned = $('.pinned'); if (pinned) pinned.hidden = true;
      var bh = $('#board-h'); if (bh) bh.textContent = 'Who has ranked';
      var zones = $('#zones');
      if (zones) zones.innerHTML = '<ul class="pinned__list" role="list">' + LR.voters.map(function (v) {
        return '<li class="pinned__item"><div class="pinned__info"><span class="pinned__name">' + C.esc(v.name) + '</span></div>' +
          '<span class="badge ' + (v.ranked ? 'badge--secondary' : 'badge--outline') + '">' + (v.ranked ? 'Ranked' : 'Waiting') + '</span></li>';
      }).join('') + '</ul>';
      var st = $('#rank-status'); if (st) { st.hidden = true; st.style.display = 'none'; }
      if (save) { save.hidden = true; save.style.display = 'none'; }
      if (reset) { reset.hidden = true; reset.style.display = 'none'; }
    } else {
      if (copy) copy.textContent = LR.stage === 'compare_routes' ? 'Voting is closed. ' + T.coordinatorName() + ' can turn it back on.'
        : wait.length ? 'Put the cities you want most at the top. Waiting on ' + wait.join(', ') + '.'
        : 'Everyone has ranked.';
      if (save) save.disabled = !LR.open;
      if (reset) reset.disabled = !LR.open;
    }
    var go = $('.rank-actions__btns a.btn');
    if (!go) return;
    if (LR.isCoordinator && LR.stage === 'rank_cities') {
      go.addEventListener('click', function (e) {
        e.preventDefault();
        var href = go.getAttribute('href');
        var msg = wait.length ? 'Waiting on ' + wait.join(', ') + '. Move on anyway?' : '';
        if (msg && !g.confirm(msg)) return;
        post('advance').then(function () { g.location.href = href; }).catch(function (err) { C.toast(err.message, 'info'); });
      });
    } else if (LR.isCoordinator) {
      /* already past ranking: a plain link to routes */
    } else if (LR.stage === 'rank_cities' && !LR.viewerRanked) {
      /* A member moves on to routes only after saving their own ranking. */
      go.hidden = true; go.style.display = 'none';
      goGate = go;
    } else if (LR.stage === 'rank_cities') {
      /* ranked, but routes wait for the others or the coordinator */
    }
  }

  /* Coming from the trip page: the same sweep-in that Overview to Cities uses there (trip.js plays the sweep-out). */
  function sweepIn() {
    var flag = false;
    try { flag = sessionStorage.getItem('layover-sweep-in') === '1'; sessionStorage.removeItem('layover-sweep-in'); } catch (_) {}
    if (!flag || (g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    var host = $('main#main'), foot = $('footer.page');
    if (!host || !host.animate) return;
    var frames = [
      { transform: 'translate3d(22vw, 0, 0)', opacity: 0 },
      { transform: 'translate3d(0, 0, 0)', opacity: 1 }
    ], timing = { duration: 620, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' };
    host.animate(frames, timing);
    if (foot && foot.animate) foot.animate(frames, timing);
  }

  renderPinned();
  renderZones();
  bindBoardEvents();
  bindFooterActions();
  if (LR) { applyLive(); updateStatus(); sweepIn(); }
  C.initChrome();
})(window);
