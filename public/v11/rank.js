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
    pass: ['SZX']
  };

  var PINNED = ['HKG', 'TYO'];

  var state = cloneBoard(INITIAL_BOARD);
  var dirty = false;
  var dragCity = null;
  var dropPos = null; // { zoneId, index }

  function cloneBoard(b) {
    return { love: b.love.slice(), sure: b.sure.slice(), pass: b.pass.slice() };
  }

  function zoneMeta(id) {
    for (var i = 0; i < ZONES.length; i++) if (ZONES[i].id === id) return ZONES[i];
    return ZONES[0];
  }

  function findCity(code) {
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
    el.textContent = total + ' optional cities ranked' + (dirty ? ', unsaved changes' : '');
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
    host.innerHTML = ZONES.map(function (z, zIdx) {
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
      if (!zone) return;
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

  function bindFooterActions() {
    var saveBtn = $('#save-btn');
    var resetBtn = $('#reset-btn');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        dirty = false;
        updateStatus();
        C.toast('Ranking saved for ' + T.name, 'check');
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state = cloneBoard(INITIAL_BOARD);
        dirty = false;
        renderZones();
        announce('Ranking reset to initial order');
        C.toast('Ranking reset to initial order', 'rotateCcw');
      });
    }
  }

  renderPinned();
  renderZones();
  bindBoardEvents();
  bindFooterActions();
  C.initChrome();
})(window);
