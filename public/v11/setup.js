(function () {
  'use strict';
  var $ = UI.$, $$ = UI.$$, M = LayoverMap;
  UI.slideIn = function(node,dir) {
    if (!node || UI.reduced()) return;
    node.animate([{opacity:0,transform:'translateX('+(dir<0?-36:36)+'px)'},{opacity:1,transform:'translateX('+(dir<0?3:-3)+'px)',offset:.75},{opacity:1,transform:'none'}],{duration:420,easing:'cubic-bezier(.2,.7,.2,1)'});
  };


  /* ---------- reference data ---------- */
  var TODAY = new Date(2026, 11, 10);
  var MAX_CITIES = 8;
  var CHIPS_PER_COUNTRY = 7, GRID_MAX = 24;
  /* full catalog from vendor/airports-lite.js (src/data/airports.json), largest first; fold() once so search stays instant */
  function foldText(t) { return String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  var AIRPORTS = (window.AIRPORTS_LITE || []).map(function (r) {
    return { id: r[0], name: r[1], city: r[2], country: r[3], hay: foldText(r[0] + ' ' + r[2] + ' ' + r[1] + ' ' + r[3]) };
  });
  if (!AIRPORTS.some(function (a) { return a.id === 'YOW'; })) AIRPORTS.unshift({ id: 'YOW', name: 'Ottawa Macdonald-Cartier International Airport', city: 'Ottawa', country: 'Canada', hay: 'yow ottawa canada' });
  var STAGES = ['where', 'when', 'from', 'invite'], STAGE_NAMES = ['Where', 'When', 'From', 'Invite'];

  /* ---------- state ---------- */
  var S = {
    stage: 0, countries: [], cities: [],
    dates: { start: new Date(2027, 3, 9), end: new Date(2027, 3, 23) }, datesOk: false,
    pending: null, view: { y: 2027, m: 3 },
    airport: 'YOW', airportOk: false, changing: false,
    pop: null, popChip: null, evSeq: 0, more: {},
    lastAdded: null, expand: null, tileRect: null, justPicked: null
  };
  function city(name) { return S.cities.filter(function (c) { return c.name === name; })[0]; }
  function allEvents() {
    var out = [];
    S.cities.forEach(function (c) { c.events.forEach(function (e) { out.push({ id: e.id, label: e.label, start: e.start, end: e.end, city: c.name }); }); });
    return out;
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  var DRAFT_KEY = 'layover-v11-setup';
  var saveTimer;
  function touch() {
    var s = $('#save-status'); s.textContent = 'Saving draft';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ countries:S.countries, cities:S.cities, dates:S.dates, datesOk:S.datesOk, airport:S.airport, airportOk:S.airportOk, evSeq:S.evSeq, name:$('#trip-name').value, currency:$('#trip-currency').value }));
        s.innerHTML = UI.CHECK_SVG + '<span>Draft saved here</span>';
      } catch (_) { s.textContent = 'Draft stays in this tab'; }
    }, 220);
  }
  try {
    var saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (saved) {
      S.countries = saved.countries; S.cities = saved.cities;
      S.cities.forEach(function(c){c.events.forEach(function(e){e.start=new Date(e.start);e.end=new Date(e.end);});});
      S.dates = {start:new Date(saved.dates.start),end:new Date(saved.dates.end)};
      S.datesOk=saved.datesOk;S.airport=saved.airport;S.airportOk=saved.airportOk;S.evSeq=saved.evSeq;
      $('#trip-name').value=saved.name;$('#trip-currency').value=saved.currency;
    }
  } catch (_) {}
  $('#trip-name').addEventListener('input',touch);
  $('#trip-currency').addEventListener('change',touch);
  /* Demo tools menu: closes after a choice and on Escape or an outside click. */
  var demoTools = $('#demo-tools');
  function closeDemoTools(refocus) { if (demoTools && demoTools.open) { demoTools.open = false; if (refocus) demoTools.querySelector('summary').focus(); } }
  if (demoTools) {
  demoTools.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); closeDemoTools(true); } });
  document.addEventListener('pointerdown', function (e) { if (!demoTools.contains(e.target)) closeDemoTools(false); });
  $('#reset-draft').addEventListener('click',function(){clearTimeout(saveTimer);try{localStorage.removeItem(DRAFT_KEY);}catch(_){}location.href=((window.LAYOVER_URLS || {}).setup || 'setup.html');});
  }

  /* ---------- map and flags ---------- */
  var map = M.create($('#map'), {
    label: 'World map with the countries and cities you picked', editable: true,
    onToggle: function (name, what, val) {
      var c = city(name); if (!c || what !== 'must') return;
      c.must = val; touch(); if (S.pop === name) refreshPop(); refreshWhere();
      UI.toast(c.name + (c.must ? ' is now must visit' : ' is no longer must visit'), { ms: 1800 });
    },
    onEdit: function (name) {
      var chip = $('.chip[data-city="' + name.replace(/"/g, '\\"') + '"]'); if (chip) openPop(name, chip);
    }
  });
  /* Trip strip (below 1024px, every step): one line that opens the map inline. Closed by default. */
  var stripMq = window.matchMedia('(max-width: 1023.98px)');
  function stripSummary() {
    var n = S.cities.length, parts = [];
    if (!S.countries.length) parts.push('No places picked yet');
    else parts.push(S.countries.length + (S.countries.length === 1 ? ' country' : ' countries') + (n ? ', ' + n + (n === 1 ? ' city' : ' cities') : ''));
    if (S.datesOk) parts.push(UI.fmt(S.dates.start) + ' to ' + UI.fmt(S.dates.end));
    if (S.airportOk) parts.push('from ' + S.airport);
    return parts.join(', ');
  }
  function renderStrip() {
    var host = $('#canvas-map'), btn = $('#map-strip'), open = host.classList.contains('is-open');
    $('#strip-flags').innerHTML = S.countries.map(function (c) { return M.flag(c, { label: false }); }).join('');
    $('#strip-text').textContent = stripSummary();
    $('#strip-act').textContent = open ? 'Hide map' : 'Show map';
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', (open ? 'Hide map. ' : 'Show map. ') + stripSummary());
    var chev = btn.querySelector('.ms-chev'); if (!chev.firstChild) chev.innerHTML = UI.icon('chevron');
  }
  function closeStrip() { $('#canvas-map').classList.remove('is-open'); renderStrip(); }
  $('#map-strip').addEventListener('click', function () {
    var host = $('#canvas-map'); host.classList.toggle('is-open'); renderStrip();
  });
  stripMq.addEventListener('change', renderStrip);
  function renderMap() {
    map.setCountries(S.countries);
    map.setCities(S.cities.map(function (c) { return { name: c.name, must: c.must, events: c.events.length, eventText: c.events.map(function (e) { return e.label + ', ' + UI.fmtEvent(e); }) }; }));
    renderStrip();
  }

  /* ---------- 1 where ---------- */
  var coQuery = '';
  function cityCount(code) { return S.cities.filter(function (c) { return c.country === code; }).length; }
  function renderCountries() {
    var box = $('#co-grid'), q = coQuery.trim(), list = [], msg = '';
    /* With no query the picked countries live in their city groups below; the grid only shows search matches. */
    if (q) {
      var all = M.searchCountries(q); list = all.slice(0, GRID_MAX);
      msg = all.length ? (all.length > GRID_MAX ? 'Showing ' + GRID_MAX + ' of ' + all.length + ' countries. Keep typing to narrow it down.' : all.length + (all.length === 1 ? ' country found.' : ' countries found.')) : 'No country matches "' + q + '". Check the spelling.';
    } else if (!S.countries.length) msg = 'Search for a country to add it. Try Italy or Peru.';
    var had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.c : null;
    box.textContent = '';
    list.forEach(function (c) {
      var code = c.code, picked = S.countries.indexOf(code) !== -1, n = cityCount(code);
      var b = document.createElement('button'); b.type = 'button'; b.className = 'tile' + (S.justPicked === code ? ' is-picked-now' : ''); b.setAttribute('aria-pressed', String(picked)); b.dataset.c = code; b.setAttribute('data-flip', 't' + code);
      b.innerHTML = M.flag(code, { label: false }) + '<span class="tile-text"><span class="tile-name">' + esc(c.name) + '</span><span class="tile-sub">' + (picked ? (n ? n + (n === 1 ? ' city' : ' cities') : 'Added') : 'Add') + '</span></span>';
      b.addEventListener('click', function () { S.tileRect = b.getBoundingClientRect(); toggleCountry(code); var nb = $('.tile[data-c="' + code + '"]'); if (nb) nb.focus(); });
      box.appendChild(b);
    });
    box.hidden = !list.length;
    var cm = $('#co-msg'); cm.textContent = msg; cm.classList.toggle('sr-only', !q);
    if (had) { var f = $('.tile[data-c="' + had + '"]'); if (f && document.activeElement === document.body) f.focus(); }
  }
  $('#co-input').addEventListener('input', function (e) { coQuery = e.target.value; renderCountries(); });
  $('#co-input').addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && coQuery) { e.preventDefault(); e.target.value = coQuery = ''; renderCountries(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      var all = M.searchCountries(coQuery);
      if (all.length === 1 && S.countries.indexOf(all[0].code) === -1) { toggleCountry(all[0].code); e.target.value = coQuery = ''; renderCountries(); }
      else if (all.length > 1) { var f = $('.tile', $('#co-grid')); if (f) f.focus(); }
    }
  });
  function chipLabel(c) {
    var t = c.name + ', added';
    if (c.must) t += ', must visit';
    if (c.events.length) t += ', ' + c.events.length + (c.events.length === 1 ? ' event' : ' events');
    return t + '. Open options';
  }
  var STAR = UI.icon('star', 'chip-ind');
  var DIAMOND = UI.icon('diamond', 'chip-ind');
  var DOTS = UI.icon('chevron', 'chip-ind chip-chev');
  function renderGroups() {
    var box = $('#groups'); box.textContent = '';
    var full = S.cities.length >= MAX_CITIES;
    S.countries.forEach(function (code) {
      var names = (M.TOP[code] || []).slice(0, CHIPS_PER_COUNTRY);
      S.cities.forEach(function (c) { if (c.country === code && names.indexOf(c.name) === -1) names.push(c.name); });
      var g = document.createElement('div'); g.className = 'cgroup'; g.dataset.c = code; g.setAttribute('data-flip-group', code);
      var n = cityCount(code), cname = M.COUNTRIES[code].name, open = !!S.more[code];
      g.innerHTML = '<div class="cgroup-head">' + M.flag(code, { label: false }) + '<h2 class="h3">' + esc(cname) + '</h2><button type="button" class="btn btn-quiet btn-sm cgroup-remove" aria-label="Remove ' + esc(cname) + (n ? ' and its ' + n + (n === 1 ? ' city' : ' cities') : '') + '">Remove</button></div>';
      g.querySelector('.cgroup-remove').addEventListener('click', function () { S.tileRect = g.getBoundingClientRect(); toggleCountry(code); var ci = $('#co-input'); if (ci) ci.focus(); });
      var list = document.createElement('div'); list.className = 'chip-list';
      names.forEach(function (name) {
        var c = city(name), b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.dataset.city = name; b.setAttribute('data-flip', code + ':' + name);
        if (c) {
          b.classList.add('is-selected'); if (S.lastAdded === name) b.classList.add('is-new'); b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', String(S.pop === name)); b.setAttribute('aria-label', chipLabel(c));
          b.innerHTML = '<span>' + esc(name) + '</span>' + (c.must ? STAR : '') + (c.events.length ? DIAMOND : '') + DOTS;
          b.addEventListener('click', function () { if (S.pop === name) closePop(true); else openPop(name, b); });
        } else {
          b.textContent = name; b.disabled = full; b.setAttribute('aria-label', 'Add ' + name);
          b.addEventListener('click', function () { addCity(name, b.getBoundingClientRect()); var nb = $('.chip[data-city="' + name.replace(/"/g, '\\"') + '"]'); if (nb) nb.focus(); });
        }
        list.appendChild(b);
      });
      g.appendChild(list);
      if (!n) {
        var pv = document.createElement('div'); pv.className = 'notice suggest-note';
        pv.innerHTML = '<span>No cities picked. ' + esc(cname) + ' still counts.</span>';
        g.appendChild(pv);
      }
      var row = document.createElement('div'); row.className = 'more-row';
      var mb = document.createElement('button'); mb.type = 'button'; mb.className = 'btn btn-quiet btn-sm'; mb.setAttribute('aria-expanded', String(open)); mb.setAttribute('aria-controls', 'mc-' + code + '-wrap');
      mb.innerHTML = UI.icon(open ? 'close' : 'plus') + '<span>' + (open ? 'Hide search' : 'Find more cities in ' + esc(cname)) + '</span>';
      mb.addEventListener('click', function () { S.more[code] = !S.more[code]; renderGroups(); if (S.more[code]) { var i = $('#mc-' + code + '-input'); if (i) i.focus(); } else { var b2 = $('.cgroup [aria-controls="mc-' + code + '-wrap"]'); if (b2) b2.focus(); } });
      row.appendChild(mb); g.appendChild(row);
      var wrap = document.createElement('div'); wrap.id = 'mc-' + code + '-wrap'; wrap.className = 'field more-field'; wrap.hidden = !open;
      wrap.innerHTML = '<label class="label" for="mc-' + code + '-input">Search cities in ' + esc(cname) + '</label><div class="combo"><input id="mc-' + code + '-input" type="text" role="combobox" aria-expanded="false" aria-controls="mc-' + code + '-list" aria-autocomplete="list" aria-haspopup="listbox" autocomplete="off" placeholder="City name"><ul class="combo-list" id="mc-' + code + '-list" role="listbox" aria-label="Cities in ' + esc(cname) + '" hidden></ul></div>';
      g.appendChild(wrap); box.appendChild(g);
      if (S.expand === code && !UI.reduced()) {
        g.classList.add('is-expanding'); g.setAttribute('data-flip-skip', '');
        var from = S.tileRect, to = g.getBoundingClientRect();
        if (from && g.animate) g.animate([{ transform: 'translateY(' + Math.round(from.top - to.top) + 'px) scale(0.97)' }, { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.2,.7,.2,1)' });
      }
      if (open) cityCombo('#mc-' + code + '-input', '#mc-' + code + '-list', code);
    });
  }
  function renderCounter() {
    var n = S.cities.length, c = $('#counter');
    c.textContent = n + ' of ' + MAX_CITIES + ' cities added' + (n >= MAX_CITIES ? '. That is the limit, remove one to add another.' : '');
    c.classList.toggle('is-full', n >= MAX_CITIES);
    $('#go-when').disabled = S.countries.length < 1;
    $('#go-when-h').textContent = S.countries.length < 1 ? 'Pick at least one country to continue.' : '';
  }
  function renderEventSummary() {
    var evs = allEvents(), wrap = $('#ev-summary'), box = $('#ev-sum'); wrap.hidden = !evs.length; box.textContent = '';
    evs.forEach(function (e) {
      var r = document.createElement('div'); r.className = 'list-row'; r.setAttribute('role', 'listitem');
      r.innerHTML = '<span class="list-main"><span class="list-title">' + esc(e.label) + '</span><span class="list-sub">' + esc(e.city) + ', ' + esc(UI.fmtEvent(e)) + '</span></span>';
      var x = document.createElement('button'); x.type = 'button'; x.className = 'btn btn-quiet btn-sm'; x.textContent = 'Remove'; x.setAttribute('aria-label', 'Remove ' + e.label + ' in ' + e.city);
      x.addEventListener('click', function () { removeEvent(e.city, e.id); }); r.appendChild(x); box.appendChild(r);
    });
  }
  function refreshWhere() {
    UI.flip($('#where-area'), function () { renderCountries(); renderGroups(); renderCounter(); renderEventSummary(); });
    renderMap(); renderStageNav(); renderWhenBits();
    S.lastAdded = S.expand = S.justPicked = null;
  }

  /* Cities are only reachable through a picked country. rect is the chip the traveler tapped (it flies to its pin). */
  function addCity(name, rect) {
    if (city(name) || S.cities.length >= MAX_CITIES || !M.CITY_DB[name]) return;
    var code = M.CITY_DB[name].country;
    if (S.countries.indexOf(code) === -1) return;
    S.cities.push({ name: name, country: code, must: false, events: [] });
    S.lastAdded = name;
    if (rect) map.expectFrom(name, rect, name);
    touch(); refreshWhere();
  }
  function removeCity(name) {
    var idx = S.cities.map(function (c) { return c.name; }).indexOf(name); if (idx < 0) return;
    var c = S.cities[idx]; S.cities.splice(idx, 1);
    if (S.pop === name) closePop(false);
    touch(); refreshWhere();
    UI.toast('Removed ' + name + (c.events.length ? ' and its ' + (c.events.length === 1 ? 'event' : 'events') : ''), { undo: function () {
      if (city(name) || S.cities.length >= MAX_CITIES) return;
      S.cities.splice(Math.min(idx, S.cities.length), 0, c);
      if (S.countries.indexOf(c.country) === -1) S.countries.push(c.country);
      touch(); refreshWhere();
    } });
  }
  function toggleCountry(code) {
    var i = S.countries.indexOf(code);
    if (i === -1) { S.countries.push(code); S.expand = S.justPicked = code; touch(); refreshWhere(); return; }
    var removed = S.cities.filter(function (c) { return c.country === code; });
    var cityIdx = removed.map(function (c) { return S.cities.indexOf(c); });
    closePop(false);
    S.countries.splice(i, 1); S.cities = S.cities.filter(function (c) { return c.country !== code; });
    touch(); refreshWhere();
    UI.toast('Removed ' + M.COUNTRIES[code].name + (removed.length ? ' and ' + removed.length + (removed.length === 1 ? ' city' : ' cities') : ''), { undo: function () {
      if (S.countries.indexOf(code) === -1) S.countries.splice(Math.min(i, S.countries.length), 0, code);
      removed.forEach(function (c, k) { if (!city(c.name) && S.cities.length < MAX_CITIES) S.cities.splice(Math.min(cityIdx[k], S.cities.length), 0, c); });
      touch(); refreshWhere();
    } });
  }

  /* ---------- popover: must visit, events ---------- */
  var pop = $('#pop'), backdrop = $('#sheet-backdrop'), narrow = window.matchMedia('(max-width: 639.98px)');
  var draft = { label: '', start: '', end: '' };
  function setSwitch(btn, on) { btn.setAttribute('aria-checked', String(on)); }
  function evErr(msg) { var e = $('#ev-err'); e.hidden = !msg; e.textContent = msg || ''; }
  function refreshPop() {
    var c = city(S.pop); if (!c) return;
    $('#pop-title').textContent = c.name;
    setSwitch($('#sw-must'), c.must);
    var hasEv = c.events.length > 0 || S.evOpen;
    setSwitch($('#sw-ev'), hasEv); $('#pop-events').hidden = !hasEv;
    var lst = $('#ev-list'); lst.textContent = '';
    c.events.forEach(function (e) {
      var r = document.createElement('div'); r.className = 'ev-row';
      r.innerHTML = '<span class="grow"><strong>' + esc(e.label) + '</strong><span class="muted text-sm tabular"> ' + UI.fmtEvent(e) + '</span></span>';
      var x = document.createElement('button'); x.type = 'button'; x.className = 'btn btn-quiet btn-sm'; x.textContent = 'Remove'; x.setAttribute('aria-label', 'Remove ' + e.label);
      x.addEventListener('click', function () { removeEvent(c.name, e.id); }); r.appendChild(x); lst.appendChild(r);
    });
    $('#pop-remove').textContent = 'Remove ' + c.name;
    $('#ev-start').min = $('#ev-end').min = UI.iso(S.dates.start); $('#ev-start').max = $('#ev-end').max = UI.iso(S.dates.end);
  }
  function placePop() {
    if (narrow.matches) { pop.style.left = pop.style.top = ''; return; }
    var area = $('#where-area').getBoundingClientRect(), r = S.popChip.getBoundingClientRect(), pw = Math.min(360, area.width);
    pop.style.left = Math.max(0, Math.min(r.left - area.left, area.width - pw)) + 'px';
    pop.style.top = (r.bottom - area.top + 8) + 'px';
  }
  function openPop(name, chip) {
    S.pop = name; S.popChip = chip; S.evOpen = false; draft = { label: '', start: '', end: '' };
    $('#ev-label').value = $('#ev-start').value = $('#ev-end').value = ''; evErr('');
    $$('.chip[data-city]').forEach(function (b) { if (b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', String(b.dataset.city === name)); });
    refreshPop(); pop.hidden = false; backdrop.hidden = !narrow.matches; placePop();
    $('#sw-must').focus();
  }
  function closePop(refocus) {
    if (!S.pop) return;
    var chip = S.popChip, name = S.pop; S.pop = null; S.popChip = null; pop.hidden = true; backdrop.hidden = true;
    $$('.chip[aria-expanded]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    if (refocus) { var b = $('.chip[data-city="' + name + '"]') || chip; if (b) b.focus(); }
  }
  $('#pop-close').addEventListener('click', function () { closePop(true); });
  backdrop.addEventListener('click', function () { closePop(true); });
  pop.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); closePop(true); } });
  document.addEventListener('pointerdown', function (e) {
    if (!S.pop || pop.contains(e.target) || e.target.closest('.chip[data-city="' + S.pop + '"]')) return;
    closePop(false);
  });
  pop.addEventListener('focusout', function () {
    setTimeout(function () { if (S.pop && !pop.contains(document.activeElement) && document.activeElement !== S.popChip && document.activeElement !== document.body) closePop(false); }, 0);
  });
  window.addEventListener('resize', function () { if (S.pop) closePop(false); });

  $('#sw-must').addEventListener('click', function () {
    var c = city(S.pop); c.must = !c.must; touch(); refreshPop(); refreshWhere();
    UI.toast(c.name + (c.must ? ' is now must visit' : ' is no longer must visit'), { ms: 1800 });
  });
  $('#sw-ev').addEventListener('click', function () {
    var c = city(S.pop);
    if (c.events.length) {   /* turning it off removes the events, with Undo */
      var gone = c.events.slice(), name = c.name; c.events = []; S.evOpen = false; touch(); refreshPop(); refreshWhere();
      UI.toast('Removed ' + gone.length + (gone.length === 1 ? ' event' : ' events') + ' from ' + name, { undo: function () { var cc = city(name); if (cc) { cc.events = gone; touch(); if (S.pop === name) refreshPop(); refreshWhere(); } } });
    } else { S.evOpen = !S.evOpen; refreshPop(); if (S.evOpen) $('#ev-label').focus(); }
  });
  ['label', 'start', 'end'].forEach(function (k) { $('#ev-' + k).addEventListener('input', function (e) { draft[k] = e.target.value; evErr(''); }); });
  $('#ev-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var label = $('#ev-label').value.trim(), s = UI.parseIso($('#ev-start').value), en = UI.parseIso($('#ev-end').value) || s;
    var a = S.dates.start, b = S.dates.end, range = UI.fmt(a) + ' to ' + UI.fmt(b);
    if (!label) { evErr('Add a name for the event, like Concert.'); $('#ev-label').focus(); return; }
    if (!s) { evErr('Pick a date for the event.'); $('#ev-start').focus(); return; }
    if (en < s) { evErr('The end date is before the start date. Pick the same day or later.'); $('#ev-end').focus(); return; }
    if (s < a || en > b) { evErr(UI.fmt(s < a ? s : en) + ' is outside your trip dates (' + range + '). Pick a day inside them, or change the trip dates first.'); $('#ev-start').focus(); return; }
    var c = city(S.pop); c.events.push({ id: 'ev' + (++S.evSeq), label: label, start: s, end: en });
    $('#ev-label').value = $('#ev-start').value = $('#ev-end').value = ''; draft = { label: '', start: '', end: '' }; evErr('');
    touch(); refreshPop(); refreshWhere(); $('#ev-label').focus();
    UI.toast('Added ' + label + ' in ' + c.name, { ms: 1800 });
  });
  function removeEvent(cityName, id) {
    var c = city(cityName), i = c.events.map(function (e) { return e.id; }).indexOf(id), ev = c.events[i];
    c.events.splice(i, 1); if (!c.events.length && S.pop === cityName) S.evOpen = false;
    touch(); if (S.pop === cityName) refreshPop(); refreshWhere();
    UI.toast('Removed ' + ev.label, { undo: function () { var cc = city(cityName); if (cc) { cc.events.splice(Math.min(i, cc.events.length), 0, ev); touch(); if (S.pop === cityName) refreshPop(); refreshWhere(); } } });
  }
  $('#pop-remove').addEventListener('click', function () { var n = S.pop; closePop(false); removeCity(n); });

  /* ---------- combobox (from v1) ---------- */
  function Combo(o) {
    var input = $(o.input), list = $(o.list), items = o.items, active = -1, shown = [];
    function fold(t) { return String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
    function matches(q) {
      q = fold(q.trim());
      if (o.minChars && q.length < o.minChars) return null;
      var hits = items().filter(function (it) { return !q || fold(o.haystack(it)).indexOf(q) !== -1; });
      if (o.rank && q) { /* name starts with the text first, then other matches; the data is already largest first */
        var a = [], b = []; hits.forEach(function (it) { (fold(o.rank(it)).indexOf(q) === 0 ? a : b).push(it); }); hits = a.concat(b);
      }
      if (o.score && q) hits = hits.map(function (it, n) { return { it: it, n: n, s: o.score(it, q) }; }).sort(function (x, y) { return x.s - y.s || x.n - y.n; }).map(function (x) { return x.it; });
      return o.max ? hits.slice(0, o.max) : hits;
    }
    function isDis(it) { return o.disabled ? o.disabled(it) : false; }
    function render() {
      var m = matches(input.value); shown = m || []; list.textContent = '';
      if (!shown.length) { var li = document.createElement('li'); li.className = 'combo-empty'; li.setAttribute('role', 'presentation'); li.textContent = m === null ? o.hint : o.empty(input.value.trim()); list.appendChild(li); }
      shown.forEach(function (it, i) {
        var li = document.createElement('li'); li.className = 'combo-opt'; li.id = o.list.slice(1) + '-o' + i; li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', o.selected(it) ? 'true' : 'false'); if (isDis(it)) li.setAttribute('aria-disabled', 'true');
        li.innerHTML = o.row(it);
        li.addEventListener('mousedown', function (e) { e.preventDefault(); });
        li.addEventListener('click', function () { pick(i); });
        list.appendChild(li);
      });
      active = -1; input.removeAttribute('aria-activedescendant');
    }
    function open() { render(); list.hidden = false; input.setAttribute('aria-expanded', 'true'); }
    function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; }
    function setActive(i) {
      var opts = $$('.combo-opt', list); opts.forEach(function (n) { n.classList.remove('is-active'); }); active = i;
      if (i >= 0 && opts[i]) { opts[i].classList.add('is-active'); input.setAttribute('aria-activedescendant', opts[i].id); opts[i].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
    }
    function move(dir) {
      if (list.hidden) open(); var n = shown.length; if (!n) return; var i = active;
      for (var c = 0; c < n; c++) { i += dir; if (i >= n) i = 0; if (i < 0) i = n - 1; if (!isDis(shown[i])) { setActive(i); return; } }
    }
    function pick(i) { var it = shown[i]; if (!it || isDis(it)) return; input.value = ''; close(); o.onPick(it); input.focus(); }
    input.addEventListener('input', open);
    input.addEventListener('focus', open);
    input.addEventListener('click', function () { if (list.hidden) open(); });
    input.addEventListener('blur', close);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (!list.hidden && active >= 0) pick(active); else if (!list.hidden && shown.length === 1 && !isDis(shown[0])) pick(0); }
      else if (e.key === 'Escape') { if (!list.hidden) { e.preventDefault(); close(); } else input.value = ''; }
    });
  }
  function cityCombo(input, list, only) {
    Combo({
      input: input, list: list, minChars: 1, max: 40,
      hint: 'Type part of a city name. This only searches ' + M.COUNTRIES[only].name + '.',
      items: function () { return M.CITIES_BY_COUNTRY[only].map(function (k) { return { id: k, name: k, country: M.COUNTRIES[M.CITY_DB[k].country].name }; }); },
      haystack: function (c) { return c.name + ' ' + c.country; }, rank: function (c) { return c.name; },
      selected: function (c) { return !!city(c.id); },
      disabled: function (c) { return !!city(c.id) || S.cities.length >= MAX_CITIES; },
      row: function (c) { return '<span class="meta"><span>' + esc(c.name) + '</span><span class="sub">' + esc(c.country) + '</span></span>' + (city(c.id) ? '<span class="badge">Added</span>' : ''); },
      empty: function (q) { return 'No match for "' + q + '" in ' + M.COUNTRIES[only].name + '. This list covers cities with 100,000 people or more.'; },
      onPick: function (c) { var ir = $(input).getBoundingClientRect(); addCity(c.id, { left: ir.left + 12, top: ir.top + 6, width: 120, height: 36 }); $('#ct-live').textContent = c.name + ' added.'; var ni = $('#mc-' + only + '-input'); if (ni) ni.focus(); }
    });
  }

  /* ---------- 2 when ---------- */
  function reasonFor(start, end) {
    var out = null;
    allEvents().forEach(function (e) {
      if (out) return;
      if (e.start < start) out = 'That start is after ' + e.label + ' in ' + e.city + ' (' + UI.fmtEvent(e) + '). Pick a start on or before ' + UI.fmt(e.start) + ', or remove the event.';
      else if (end && e.end > end) out = 'That end is before ' + e.label + ' in ' + e.city + ' (' + UI.fmtEvent(e) + '). Pick ' + UI.fmt(e.end) + ' or later, or remove the event.';
    });
    return out;
  }
  function dateMsg(text) { var m = $('#date-msg'); m.hidden = !text; m.textContent = text || ''; }
  function commitDates(a, b) { S.dates = { start: a, end: b }; S.pending = null; S.datesOk = true; dateMsg(''); touch(); refreshWhere(); }
  function applyNights(n) {
    n = Math.max(1, Math.min(30, n));
    var end = UI.addDays(S.dates.start, n), r = reasonFor(S.dates.start, end);
    if (r) { dateMsg(r); return; }
    commitDates(S.dates.start, end);
  }
  function renderWhenBits() {
    var n = UI.nightsBetween(S.dates.start, S.dates.end);
    $$('#presets button').forEach(function (b) { b.setAttribute('aria-checked', String(+b.dataset.n === n)); b.tabIndex = (+b.dataset.n === n || (![14, 10, 3].includes(n) && b.dataset.n === '14')) ? 0 : -1; });
    var sum = $('#date-summary');
    if (S.pending) { sum.textContent = 'Start ' + UI.fmt(S.pending, true) + '. Pick an end day.'; sum.classList.add('is-empty'); }
    else { sum.textContent = UI.fmtRange(S.dates.start, S.dates.end) + (S.datesOk ? '' : ' (suggested)'); sum.classList.remove('is-empty'); }
    UI.roll($('#nights-roll'), n, n >= (S.lastNights || n) ? 1 : -1); S.lastNights = n;
    $('#nights-val').textContent = n + (n === 1 ? ' night' : ' nights');
    $('#n-minus').disabled = n <= 1; $('#n-plus').disabled = n >= 30;
    renderCal();
    var coarse = window.matchMedia('(pointer: coarse)').matches;
    $('#cal-help').textContent = S.pending ? (allEvents().length ? 'Hatched days would cut off an event.' : '') : (coarse ? 'Pick a start day, then an end day, or drag across the days.' : '');
  }
  function renderCal() {
    var y = S.view.y, m = S.view.m, grid = $('#cal-grid'), evs = allEvents(); grid.textContent = '';
    $('#cal-mname').textContent = new Date(y, m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    for (var i = 0; i < 7; i++) { var h = document.createElement('div'); h.className = 'cal-dow'; h.setAttribute('aria-hidden', 'true'); h.textContent = new Date(2023, 0, 1 + i).toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 2); grid.appendChild(h); }
    var lead = new Date(y, m, 1).getDay(), count = new Date(y, m + 1, 0).getDate();
    for (var k = 0; k < lead; k++) grid.appendChild(document.createElement('div'));
    var s = S.pending || S.dates.start, e = S.pending ? null : S.dates.end;
    for (var d = 1; d <= count; d++) {
      var date = new Date(y, m, d), b = document.createElement('button'); b.type = 'button'; b.className = 'cal-day'; b.textContent = d; b.dataset.iso = UI.iso(date);
      var label = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      if (date < TODAY) b.disabled = true;
      var here = evs.filter(function (ev) { return date >= ev.start && date <= ev.end; });
      if (here.length) {
        b.classList.add('has-event'); label += ', event: ' + here.map(function (x) { return x.label + ' in ' + x.city; }).join(', ');
        var ev0 = here[0], band = document.createElement('span'); band.className = 'cal-ev' + (UI.sameDay(date, ev0.start) || date.getDay() === 0 ? ' is-first' : '') + (UI.sameDay(date, ev0.end) || date.getDay() === 6 ? ' is-last' : '');
        band.setAttribute('aria-hidden', 'true'); if (UI.sameDay(date, ev0.start) || date.getDay() === 0 || d === 1) band.textContent = ev0.label; b.appendChild(band);
      }
      if (UI.sameDay(date, s)) { b.classList.add('is-start'); b.setAttribute('aria-pressed', 'true'); if (S.pending) b.classList.add('pending'); label += ', trip start'; }
      if (e && UI.sameDay(date, e)) { b.classList.add('is-end'); b.setAttribute('aria-pressed', 'true'); label += ', trip end'; }
      if (s && e && date > s && date < e) b.classList.add('is-range');
      var blocked = !b.disabled && (S.pending ? (date > S.pending && reasonFor(S.pending, date)) : reasonFor(date, null));
      if (blocked) { b.classList.add('is-blocked'); b.setAttribute('aria-disabled', 'true'); label += ', blocked, it would cut off an event'; }
      b.setAttribute('aria-label', label);
      b.tabIndex = (S.pending ? UI.sameDay(date, S.pending) : UI.sameDay(date, S.dates.start)) ? 0 : -1;
      grid.appendChild(b);
    }
    if (!grid.querySelector('[tabindex="0"]')) { var f = grid.querySelector('.cal-day:not(:disabled)'); if (f) f.tabIndex = 0; }
    var monthEvs = evs.filter(function (ev) { return (ev.start.getFullYear() * 12 + ev.start.getMonth() <= y * 12 + m) && (ev.end.getFullYear() * 12 + ev.end.getMonth() >= y * 12 + m); });
    $('#cal-events').innerHTML = monthEvs.map(function (ev) { return '<li><i></i><strong>' + esc(ev.label) + '</strong>, ' + esc(ev.city) + ', ' + UI.fmtEvent(ev) + '</li>'; }).join('');
    $('#cal-prev').disabled = (y * 12 + m) <= (TODAY.getFullYear() * 12 + TODAY.getMonth());
  }
  function pickDay(date) {
    if (date < TODAY) return;
    if (S.pending && date > S.pending) {
      var r = reasonFor(S.pending, date); if (r) { dateMsg(r); return; }
      commitDates(S.pending, date); return;
    }
    var r2 = reasonFor(date, null); if (r2) { dateMsg(r2); return; }
    S.pending = date; dateMsg(''); renderWhenBits();
    var again = $('.cal-day[data-iso="' + UI.iso(date) + '"]'); if (again) again.focus();
  }
  $('#cal-grid').addEventListener('click', function (e) { if (suppressClick) return; var b = e.target.closest('.cal-day'); if (!b || b.disabled) return; pickDay(UI.parseIso(b.dataset.iso)); var again = $('.cal-day[data-iso="' + b.dataset.iso + '"]'); if (again) again.focus(); });
  /* Touch only: press a day and drag across the days to select a range. Mouse keeps the two clicks. */
  var cdrag = null, suppressClick = false;
  function dayAt(x, y) { var el = document.elementFromPoint(x, y); el = el && el.closest ? el.closest('.cal-day') : null; return el && !el.disabled ? el : null; }
  function paintDrag(a, b) {
    var lo = a < b ? a : b, hi = a < b ? b : a;
    $$('.cal-day', $('#cal-grid')).forEach(function (n) {
      var d = UI.parseIso(n.dataset.iso);
      n.classList.remove('is-start', 'is-end', 'is-range', 'pending');
      if (UI.sameDay(d, lo)) n.classList.add('is-start');
      if (UI.sameDay(d, hi)) n.classList.add('is-end');
      if (d > lo && d < hi) n.classList.add('is-range');
    });
    var n = UI.nightsBetween(lo, hi); $('#date-summary').textContent = UI.fmtRange(lo, hi) + ', ' + n + (n === 1 ? ' night' : ' nights'); $('#date-summary').classList.remove('is-empty');
  }
  $('#cal-grid').addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'touch') return;
    var b = e.target.closest('.cal-day'); if (!b || b.disabled) return;
    cdrag = { id: e.pointerId, from: UI.parseIso(b.dataset.iso), to: null, engaged: false };
  });
  $('#cal-grid').addEventListener('pointermove', function (e) {
    if (!cdrag || e.pointerId !== cdrag.id) return;
    var b = dayAt(e.clientX, e.clientY); if (!b) return;
    var d = UI.parseIso(b.dataset.iso);
    if (!cdrag.engaged && UI.sameDay(d, cdrag.from)) return;
    cdrag.engaged = true; cdrag.to = d; S.pending = null; paintDrag(cdrag.from, d);
  });
  function endCalDrag(e, cancel) {
    if (!cdrag || e.pointerId !== cdrag.id) return;
    var c = cdrag; cdrag = null;
    if (!c.engaged) return;               /* a plain tap: the click handler does the normal two-click flow */
    suppressClick = true; setTimeout(function () { suppressClick = false; }, 400);
    if (cancel) { renderWhenBits(); return; }
    var lo = c.from < c.to ? c.from : c.to, hi = c.from < c.to ? c.to : c.from, r = reasonFor(lo, hi);
    if (r) { dateMsg(r); renderWhenBits(); return; }
    commitDates(lo, hi);
  }
  $('#cal-grid').addEventListener('pointerup', function (e) { endCalDrag(e, false); });
  $('#cal-grid').addEventListener('pointercancel', function (e) { endCalDrag(e, true); });
  $('#cal-grid').addEventListener('keydown', function (e) {
    var b = e.target.closest('.cal-day'); if (!b) return;
    var delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]; if (!delta) return;
    e.preventDefault();
    var t = UI.addDays(UI.parseIso(b.dataset.iso), delta);
    if (t.getMonth() !== S.view.m || t.getFullYear() !== S.view.y) { S.view = { y: t.getFullYear(), m: t.getMonth() }; renderCal(); }
    var n = $('.cal-day[data-iso="' + UI.iso(t) + '"]'); if (n && !n.disabled) { $$('.cal-day', $('#cal-grid')).forEach(function (x) { x.tabIndex = -1; }); n.tabIndex = 0; n.focus(); }
  });
  $('#cal-prev').addEventListener('click', function () { S.view.m--; if (S.view.m < 0) { S.view.m = 11; S.view.y--; } renderCal(); });
  $('#cal-next').addEventListener('click', function () { S.view.m++; if (S.view.m > 11) { S.view.m = 0; S.view.y++; } renderCal(); });
  $('#presets').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) applyNights(+b.dataset.n); });
  $('#presets').addEventListener('keydown', function (e) {
    var bs = $$('#presets button'), i = bs.indexOf(document.activeElement);
    if (i < 0 || ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].indexOf(e.key) < 0) return;
    e.preventDefault(); var j = (i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length; bs[j].focus(); applyNights(+bs[j].dataset.n);
  });
  /* Stepper: tap or Enter steps once; press and hold repeats, faster the longer you hold (350 ms wait, then 200 ms down to 55 ms). */
  function holdStepper(btn, dir) {
    var timer = 0, count = 0, fired = false;
    function step() {
      var before = UI.nightsBetween(S.dates.start, S.dates.end);
      applyNights(before + dir);
      return UI.nightsBetween(S.dates.start, S.dates.end) !== before;
    }
    function stop() { clearTimeout(timer); timer = 0; }
    function loop() {
      if (!step()) { stop(); return; }
      count++;
      timer = setTimeout(loop, Math.max(55, 200 - count * 14));
    }
    btn.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || btn.disabled) return;
      fired = true; count = 0; stop();
      if (!step()) return;
      timer = setTimeout(loop, 350);
    });
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(function (ev) { btn.addEventListener(ev, stop); });
    btn.addEventListener('click', function (e) {
      if (e.detail === 0) { step(); return; }   /* keyboard and assistive tech */
      if (fired) fired = false;                   /* the pointer press already stepped */
    });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  holdStepper($('#n-minus'), -1); holdStepper($('#n-plus'), 1);

  /* ---------- 3 from ---------- */
  function airport(id) { return AIRPORTS.filter(function (a) { return a.id === id; })[0]; }
  function renderFrom() {
    var a = airport(S.airport);
    $('#ap-card').innerHTML = '<span class="airport-code">' + esc(a.id) + '</span><span class="grow"><span class="list-title" style="display:block">' + esc(a.name) + '</span><span class="muted text-sm">' + esc(a.city) + (S.airportOk ? '' : ', from your last trip') + '</span></span>' +
      (S.airportOk ? '<span class="badge badge-accent">Confirmed</span>' : '');
    var act = $('#ap-actions'); act.textContent = '';
    if (!S.airportOk) {
      var yes = document.createElement('button'); yes.type = 'button'; yes.className = 'btn btn-primary'; yes.textContent = 'Yes, fly from ' + a.id;
      yes.addEventListener('click', function () { S.airportOk = true; touch(); renderFrom(); renderStageNav(); $('#go-invite').focus(); }); act.appendChild(yes);
    }
    var ch = document.createElement('button'); ch.type = 'button'; ch.className = 'btn btn-quiet'; ch.textContent = 'Pick another airport'; ch.setAttribute('aria-expanded', String(S.changing));
    ch.addEventListener('click', function () { S.changing = !S.changing; renderFrom(); if (S.changing) $('#ap-input').focus(); }); act.appendChild(ch);
    $('#ap-field').hidden = !S.changing;
    $('#go-invite').disabled = !S.airportOk;
  }
  Combo({
    input: '#ap-input', list: '#ap-list', items: function () { return AIRPORTS; },
    max: 30, haystack: function (a) { return a.hay; }, selected: function (a) { return a.id === S.airport; },
    score: function (a, q) { return foldText(a.id) === q ? 0 : foldText(a.city).indexOf(q) === 0 ? 1 : foldText(a.name).indexOf(q) === 0 ? 2 : 3; },
    row: function (a) { return '<span class="code">' + a.id + '</span><span class="meta"><span>' + a.name + '</span><span class="sub">' + a.city + ', ' + a.country + '</span></span>' + (a.id === S.airport ? '<span class="badge badge-accent">Chosen</span>' : ''); },
    empty: function (q) { return 'No match for "' + q + '". Check the spelling or try the city name.'; },
    onPick: function (a) { S.airport = a.id; S.airportOk = true; S.changing = false; touch(); renderFrom(); renderStageNav(); UI.toast('Departing from ' + a.id, { ms: 1800 }); }
  });

  /* ---------- 4 invite postcard ---------- */
  function initialsOf(n) { var p = String(n).trim().split(/\s+/).filter(Boolean); return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase(); }
  function renderInvite() {
    var host = $('#postcard-host');
    if (S.pcMap && S.pcMap.destroy) S.pcMap.destroy();   /* free the previous WebGL map */
    S.pcMap = null;
    if (!S.countries.length) { host.innerHTML = '<div class="notice">Pick at least one country to see the invite.</div>'; return; }
    var pc = UI.renderPostcard(host, {
      title: esc($('#trip-name').value.trim() || 'Our next trip'), inviter: (window.LAYOVER_LIVE && window.LAYOVER_LIVE.viewerName) || 'Maya', start: S.dates.start, end: S.dates.end, countries: S.countries.slice(),
      cities: S.cities.map(function (c) { return { name: c.name, must: c.must, events: c.events }; }),
      members: [{ name: (window.LAYOVER_LIVE && window.LAYOVER_LIVE.viewerName) || 'Maya', initials: initialsOf((window.LAYOVER_LIVE && window.LAYOVER_LIVE.viewerName) || 'Maya'), cls: 'avatar-a' }]
    }, { stacked: true });
    S.pcMap = pc.map;
    pc.title.removeAttribute('tabindex');
    var people=host.querySelector('[data-pc-who]'); if(people) people.textContent='1 traveler, flies out of '+S.airport+', '+$('#trip-currency').value;
    var h1 = host.querySelector('h1'); var h = document.createElement('p'); h.className = h1.className; h.textContent = h1.textContent; h1.replaceWith(h);
    pc.cta.innerHTML = '<button type="button" class="btn btn-primary btn-block" disabled>Join trip (preview only)</button>';
  }
  $('#copy-btn').addEventListener('click', function () {
    var btn = $('#copy-btn'), url = $('#link-input').value;
    function done() { btn.textContent = 'Copied'; $('#copy-live').textContent = 'Invite link copied'; UI.toast('Link copied'); setTimeout(function () { btn.textContent = 'Copy link'; $('#copy-live').textContent = ''; }, 2400); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { $('#link-input').select(); document.execCommand('copy'); done(); });
    else { $('#link-input').select(); try { document.execCommand('copy'); } catch (e) { /* ignore */ } done(); }
  });
  $('#share-btn').addEventListener('click', function () {
    if (navigator.share) navigator.share({ title: $('#trip-name').value.trim() || 'Our next trip', text: ((window.LAYOVER_LIVE && window.LAYOVER_LIVE.viewerName) || 'Someone') + ' invited you to plan a trip', url: $('#link-input').value }).catch(function () { /* cancelled */ });
    else $('#copy-btn').click();
  });

  /* ---------- stages ---------- */
  function done(i) { return i === 0 ? S.countries.length >= 1 : i === 1 ? S.datesOk : i === 2 ? S.airportOk : false; }
  /* A stage is open only when every stage before it is done (same checks as the Continue buttons). */
  function blockedBy(i) { for (var j = 0; j < i; j++) if (!done(j)) return STAGE_NAMES[j]; return null; }
  function renderStageNav() {
    var nav = $('#stage-nav'); nav.textContent = '';
    $('#wiz-fill').parentNode.style.setProperty('--p', (S.stage + 1) / STAGES.length);
    STAGE_NAMES.forEach(function (n, i) {
      var li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.className = 'stage-btn' + (i === S.stage ? ' is-current' : '');
      if (i === S.stage) b.setAttribute('aria-current', 'step');
      var blk = i > S.stage ? blockedBy(i) : null;
      if (blk) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); b.title = 'Finish ' + blk + ' first'; }
      b.innerHTML = (done(i) && i !== S.stage ? UI.CHECK_SVG : '') + '<span>' + n + '</span>' + (done(i) && i !== S.stage ? '<span class="sr-only"> (done)</span>' : '');
      b.setAttribute('aria-label', 'Stage ' + (i + 1) + ' of 4: ' + n + (i === S.stage ? ', current' : blk ? ', locked, finish ' + blk + ' first' : done(i) ? ', done' : ''));
      b.addEventListener('click', function () { go(i); }); li.appendChild(b); nav.appendChild(li);
    });
    renderStrip();
  }
  function go(i) {
    if (i === S.stage || (i > S.stage && blockedBy(i))) return;
    closePop(false); UI.hideToast(); map.closePopup();
    var dir = i > S.stage ? 1 : -1;
    var vt = (function (update) { update(); return false; })(function () {
      S.stage = i;
      $$('[data-stage]').forEach(function (s) { s.hidden = s.dataset.stage !== STAGES[i]; });
      if (i === 1) { S.view = { y: S.dates.start.getFullYear(), m: S.dates.start.getMonth() }; S.pending = null; dateMsg(''); renderWhenBits(); }
      if (i === 2) renderFrom();
      if (i === 3) renderInvite();
      renderStageNav(); renderStrip();
      closeStrip();
      var h = $('[data-stage="' + STAGES[i] + '"] .stage-h');
      if (h) {
        h.focus({ preventScroll: true });
        /* Scroll only when the new heading starts outside the visible viewport; a screen that fits never jumps. */
        var r = h.getBoundingClientRect();
        if (r.top < 0 || r.top > window.innerHeight - 80) h.scrollIntoView({ block: 'start', behavior: UI.reduced() ? 'instant' : 'smooth' });
      }
    }, dir);
    if (!vt) UI.slideIn($('[data-stage="' + STAGES[i] + '"]'), dir);
  }
  $('#go-when').addEventListener('click', function () { go(1); });
  $('#go-from').addEventListener('click', function () { S.datesOk = true; touch(); go(2); });
  /* Continue on the last stage creates the real trip and its invite link, then shows the invite. */
  var created = null, creating = false;
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function tripPayload() {
    return {
      name: $('#trip-name').value.trim() || undefined,
      baseCurrency: $('#trip-currency').value,
      startDate: iso(S.dates.start), endDate: iso(S.dates.end),
      departureAirport: S.airport,
      skipVoting: !!($('#skip-voting') && $('#skip-voting').checked),
      countries: S.countries.map(function (code) {
        return { code: code, cities: S.cities.filter(function (c) { return c.country === code; }).map(function (c) {
          return { name: c.name, mustVisit: !!c.must, events: c.events.map(function (e) { return { label: e.label, date: iso(new Date(e.start)) }; }) };
        }) };
      })
    };
  }
  $('#go-invite').addEventListener('click', function () {
    if (created) { go(3); return; }
    if (creating) return;
    var btn = $('#go-invite'), label = btn.textContent;
    creating = true; btn.disabled = true; btn.textContent = 'Creating the trip';
    fetch('/api/v11/trips', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(tripPayload()) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.'); return j; }); })
      .then(function (j) {
        created = j;
        $('#link-input').value = j.inviteLink;
        $('#see-trip').setAttribute('href', '/trips/' + encodeURIComponent(j.tripId) + '/pricing');
        var back = $('[data-stage="invite"] [data-go="2"]'); if (back) back.hidden = true;
        try { localStorage.removeItem(DRAFT_KEY); } catch (_) {}
        go(3);
      })
      .catch(function (err) { UI.toast(err.message, { ms: 4200 }); })
      .then(function () { creating = false; btn.disabled = !S.airportOk; btn.textContent = label; });
  });
  $$('[data-go]').forEach(function (b) { b.addEventListener('click', function () { go(+b.dataset.go); }); });

  /* ---------- demo fill ---------- */
  function demo() {
    closePop(false);
    S.countries = UI.DEMO.countries.slice();
    S.cities = UI.DEMO.cities.map(function (c) { return { name: c.name, country: c.country, must: c.must, events: c.events.map(function (e) { return { id: e.id, label: e.label, start: e.start, end: e.end }; }) }; });
    $('#trip-name').value = 'Asia ’27'; S.evSeq = 10; S.dates = { start: new Date(2027, 3, 9), end: new Date(2027, 3, 23) }; S.datesOk = true; S.airportOk = true; S.pending = null;
    touch(); refreshWhere(); renderFrom();
    UI.toast('Demo trip filled in', { ms: 1800 });
  }
  if ($('#demo-btn')) $('#demo-btn').addEventListener('click', function () { closeDemoTools(true); demo(); });

  /* ---------- init ---------- */
  $('#save-status').innerHTML = UI.CHECK_SVG + '<span>Your draft</span>';
  refreshWhere(); renderFrom();
  var hash = location.hash.replace('#', '');
  var m = /stage-(\d)/.exec(hash); if (m) { S.datesOk = S.datesOk || false; go(+m[1]); }
})();
