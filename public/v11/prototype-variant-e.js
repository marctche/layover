/* PROTOTYPE variant E "Ask + changes" (throwaway): C's structured ask bar plus B's readout.
   Apply runs the actions in the lab first, then a flag stamp lifts out of the input and unfurls a one-line note.
   Clicking the note opens the Baseline vs Your version readout. Parse is keyword matching, not a model. */
(function (g) {
  'use strict';
  var F = g.AIFacts, L = g.LabAPI, T = g.TRIP, C = g.LChrome;
  var root = null, pending = null, note = null, waiting = false, open = false, emergeTimer = 0;

  var CITY = 'tokyo|seoul|beijing|chongqing|shenzhen|hong kong|hongkong';
  var CODE = { tokyo: 'TYO', seoul: 'SEL', beijing: 'PEK', chongqing: 'CKG', shenzhen: 'SZX', 'hong kong': 'HKG', hongkong: 'HKG' };
  var EXAMPLES = ['Remove Beijing and add Shenzhen', 'Swap Tokyo and Seoul', 'Shorten the trip by 2 days'];
  var N = { one: 1, two: 2, three: 3 };
  function nm(c) { return F.name(c); }
  function cleanLabel(s) { return s.replace(/\s+/g, ' ').trim(); }

  /* ---------- parse ---------- */
  function parse(raw, snap) {
    var text = ' ' + raw.toLowerCase() + ' ', st = snap.state, route = snap.route;
    var acts = [], notes = [];
    var sim = st.order.slice();
    function simAdd(c) { if (sim.indexOf(c) > -1) return; var last = sim.length - 1; if (last >= 0 && snap.route.stops.some(function (s) { return s.code === sim[last] && s.fixed; })) sim.splice(last, 0, c); else sim.push(c); }
    function move(a, label) {
      var r = L.moveOrder(sim, a);
      if (r.reason) { notes.push({ label: r.reason }); return; }
      if (r.noop) { notes.push({ label: label + ': already that way' }); return; }
      sim = r.order; a.type = 'move'; a.label = label; acts.push(a);
    }
    var m;
    var rxSwap = new RegExp('swap\\s+(' + CITY + ')\\s+(?:and|with)\\s+(' + CITY + ')');
    if ((m = rxSwap.exec(text))) { move({ kind: 'swap', code: CODE[m[1]], ref: CODE[m[2]] }, 'Swap ' + nm(CODE[m[1]]) + ' and ' + nm(CODE[m[2]])); text = text.replace(m[0], ' '); }
    var rxMove = new RegExp('(?:move|put|place)\\s+(' + CITY + ')\\s+(before|ahead of|after|behind)\\s+(' + CITY + ')');
    if ((m = rxMove.exec(text))) {
      var kind = /before|ahead/.test(m[2]) ? 'before' : 'after';
      move({ kind: kind, code: CODE[m[1]], ref: CODE[m[3]] }, 'Move ' + nm(CODE[m[1]]) + ' ' + kind + ' ' + nm(CODE[m[3]]));
      text = text.replace(m[0], ' ');
    }
    var rxEnd = new RegExp('(?:end|finish)\\s+(?:in|at|with|on)\\s+(' + CITY + ')|(' + CITY + ')\\s+last');
    if ((m = rxEnd.exec(text))) {
      var ec = CODE[m[1] || m[2]];
      move({ kind: 'end', code: ec }, 'End in ' + nm(ec));
      text = text.replace(m[0], ' ');
    }

    text.split(/\band\b|,|;|\bthen\b|\bplus\b/).forEach(function (clause) {
      clause = clause.trim(); if (!clause) return;
      var shorten = /shorten|shorter|fewer (?:days|nights)|less time|trim|cut (?:\d+|one|two|three) (?:days?|nights?)/.test(clause);
      var add = /\b(add|include|restore|bring|visit|put back|back)\b/.test(clause);
      var rem = !shorten || /\b(skip|drop|remove)\b/.test(clause) ? /\b(skip|cut|drop|remove|without|ditch|lose|axe|no)\b/.test(clause) : false;
      var cs = []; Object.keys(CODE).forEach(function (k) { if (clause.indexOf(k) > -1 && cs.indexOf(CODE[k]) < 0) cs.push(CODE[k]); });
      if (shorten) {
        var mm = /(\d+|one|two|three)\s*(?:more\s*)?(?:days?|nights?)/.exec(clause);
        var n = Math.max(1, Math.min(mm ? (N[mm[1]] || parseInt(mm[1], 10)) : 2, 6));
        var pool = {};
        sim.forEach(function (c) {
          var stp = L.snapshot().cur.nightsBy[c];
          if (st.removed[c] || stp === undefined || route.stops.some(function (s) { return s.code === c && s.fixed; })) return;
          if (cs.length && cs.indexOf(c) < 0) return;
          acts.forEach(function (a) { if (a.type === 'remove' && a.code === c) stp = undefined; });
          if (stp !== undefined) pool[c] = { now: stp, cut: 0 };
        });
        var done = 0;
        while (done < n) {
          var best = null;
          Object.keys(pool).forEach(function (k) { if (pool[k].now > L.MIN_NIGHTS && (!best || pool[k].now > pool[best].now)) best = k; });
          if (!best) break; pool[best].now--; pool[best].cut++; done++;
        }
        Object.keys(pool).forEach(function (k) { if (pool[k].cut) acts.push({ type: 'trim', code: k, n: pool[k].cut, label: 'Trim ' + nm(k) + ' by ' + F.nights(pool[k].cut) }); });
        if (done < n) notes.push({ label: 'Only ' + F.nights(done) + ' can be trimmed (minimum stay ' + L.MIN_NIGHTS + ' nights)' });
        return;
      }
      if ((add || rem) && !cs.length) {
        var um = /(?:add|include|restore|bring(?: back)?|visit|put back|skip|cut|drop|remove|without|ditch|lose|axe|no)\s+(?:in\s+)?([a-z][a-z .'-]*?)\s*$/.exec(clause);
        var word = um ? cleanLabel(um[1]) : '';
        if (word && !/^(the|a|trip|route|days?|nights?|stop|city|one)\b/.test(word)) {
          var shown = word.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
          notes.push({ label: shown + ' is not a candidate in this trip' });
        }
        return;
      }
      cs.forEach(function (c) {
        var inRoute = sim.indexOf(c) > -1, stop = route.stops.filter(function (s) { return s.code === c; })[0];
        if (add && !rem) {
          if (inRoute && st.removed[c]) acts.push({ type: 'restore', code: c, label: 'Restore ' + nm(c) });
          else if (inRoute) notes.push({ label: nm(c) + ' is already in the route' });
          else if (L.candidates().indexOf(c) > -1 || !inRoute) { simAdd(c); acts.push({ type: 'add', code: c, label: 'Add ' + nm(c) }); }
        } else if (rem) {
          if (stop && stop.fixed) notes.push({ label: nm(c) + ' is fixed (' + T.city(c).event.label + ' concert), not changed' });
          else if (!inRoute) notes.push({ label: nm(c) + ' is not in this route' });
          else if (st.removed[c]) notes.push({ label: nm(c) + ' is already removed' });
          else {
            if (c === 'TYO' && st.mustLocked.TYO) acts.push({ type: 'unlock', code: c, label: 'Unlock ' + nm(c) });
            acts.push({ type: 'remove', code: c, label: 'Remove ' + nm(c) });
            sim = L.isExtra(c) ? sim.filter(function (x) { return x !== c; }) : sim;
          }
        }
      });
    });
    /* date-window dry run: drop actions the Apr 6 to Apr 24 window and the Apr 20 concert would reject, with the reason */
    var bad = {};
    L.dryRun(acts).forEach(function (b) { bad[b.i] = b.reason; });
    acts = acts.filter(function (x, i) { if (bad[i]) { notes.push({ label: bad[i] }); return false; } return true; });
    return (acts.length || notes.length) ? { actions: acts, notes: notes } : null;
  }

  /* ---------- note text, all numbers from facts ---------- */
  function longest(m) {
    var best = null, tie = false;
    Object.keys(m.nightsBy).forEach(function (k) {
      if (!best || m.nightsBy[k] > m.nightsBy[best]) { best = k; tie = false; } else if (m.nightsBy[k] === m.nightsBy[best]) tie = true;
    });
    return tie ? null : best;
  }
  function subject(acts) {
    var parts = acts.filter(function (a) { return a.type !== 'unlock'; }).map(function (a) {
      if (a.type === 'remove') return 'No ' + nm(a.code);
      if (a.type === 'restore') return nm(a.code) + ' back';
      if (a.type === 'add') return 'Plus ' + nm(a.code);
      if (a.type === 'trim') return nm(a.code) + ' shortened';
      if (a.kind === 'swap') return nm(a.code) + ' and ' + nm(a.ref) + ' swapped';
      if (a.kind === 'end') return nm(a.code) + ' last';
      return nm(a.code) + ' ' + a.kind + ' ' + nm(a.ref);
    });
    return parts.length > 2 ? parts.length + ' changes' : parts.join(', ');
  }
  function oneLiner(subj, before, after, longBefore, longAfter) {
    var d = F.diff(before, after), bits = [];
    if (d.nights) bits.push(F.nights(d.nights) + (d.nights < 0 ? ' shorter' : ' longer') + ', starts ' + F.dateLabel(after.startOff));
    bits.push(d.cost === 0 ? 'cost unchanged' : F.approx(d.cost) + (d.cost < 0 ? ' less' : ' more') + ' each');
    if (longAfter && longAfter !== longBefore) bits.push(nm(longAfter) + ' now the longest stop');
    else if (d.mins) bits.push(F.hrs(d.mins) + (d.mins < 0 ? ' less' : ' more') + ' in transit');
    return subj + ': ' + bits.slice(0, 3).join(', ') + '.';
  }
  function cumulative(c) {
    var bits = [];
    if (c.d.nights) bits.push(F.nights(c.d.nights) + (c.d.nights < 0 ? ' shorter' : ' longer'));
    bits.push(c.d.cost === 0 ? 'cost unchanged' : F.approx(c.d.cost) + (c.d.cost < 0 ? ' less' : ' more') + ' each');
    if (c.d.mins) bits.push(F.hrs(c.d.mins) + (c.d.mins < 0 ? ' less' : ' more') + ' in transit');
    return 'Your version vs baseline: ' + bits.join(', ') + '.';
  }
  function sig(snap) { return JSON.stringify([snap.state.removed, snap.state.trim, snap.state.order, snap.state.mustLocked]); }

  /* ---------- readout (B, expanded) ---------- */
  function chip(d, fmt) {
    var cls = d < 0 ? 'is-save' : d > 0 ? 'is-higher' : '';
    return '<span class="ai-chip ' + cls + '">' + (d === 0 ? 'No change' : (d < 0 ? '-' : '+') + fmt(d)) + '</span>';
  }
  function readout(snap) {
    var c = F.compare(snap), rows = [];
    rows.push('<span class="ai-b__h">Measure</span><span class="ai-b__h">Baseline</span><span class="ai-b__h">Your version</span><span class="ai-b__h">Change</span>');
    function row(k, a, b, d, fmt) { rows.push('<span class="ai-b__k">' + k + '</span><span class="ai-num">' + a + '</span><span class="ai-num">' + b + '</span><span>' + chip(d, fmt) + '</span>'); }
    row('Cost per person', '~' + F.money(c.base.cost), '~' + F.money(c.cur.cost), c.d.cost, function (d) { return F.money(Math.round(d / 10) * 10); });
    row('Time in transit', F.hrs(c.base.legMins), F.hrs(c.cur.legMins), c.d.mins, function (d) { return F.hrs(d); });
    row('Nights', c.base.nights, c.cur.nights, c.d.nights, function (d) { return Math.abs(d); });
    var dh = c.headroomCur - c.headroomBase;
    rows.push('<span class="ai-b__k">Budget headroom</span><span class="ai-num">' + F.money(c.headroomBase) + '</span><span class="ai-num">' + (c.headroomCur < 0 ? '-' : '') + F.money(c.headroomCur) + '</span><span>' +
      (dh === 0 ? '<span class="ai-chip">No change</span>' : '<span class="ai-chip ' + (dh > 0 ? 'is-save' : 'is-higher') + '">' + (dh > 0 ? '+' : '-') + F.money(Math.round(dh / 10) * 10) + '</span>') + '</span>');
    var codes = snap.route.stops.map(function (s) { return s.code; });
    snap.state.order.forEach(function (k) { if (codes.indexOf(k) < 0) codes.push(k); });
    var nc = codes.map(function (k) {
      var was = snap.base.nightsBy[k] || 0, now = snap.state.removed[k] || snap.state.order.indexOf(k) < 0 ? 0 : snap.cur.nightsBy[k];
      var ch = was !== now;
      return '<span class="ai-b__nc' + (ch ? ' is-changed' : '') + '">' + nm(k) + ' ' + (ch ? was + ' to ' + now : now) + '</span>';
    }).join('');
    rows.push('<span class="ai-b__k">Nights per city</span><div class="ai-b__nights">' + nc + '</div>');
    var seqNow = snap.cur.active.map(function (s) { return s.code; }), seqBase = snap.base.active.map(function (s) { return s.code; });
    if (seqNow.join() !== seqBase.join()) rows.push('<span class="ai-b__k">Order</span><div class="ai-b__nights"><span class="ai-b__nc">' + seqBase.join(' ') + '</span><span class="ai-b__nc is-changed">' + seqNow.join(' ') + '</span></div>');
    var sum = [];
    if (!c.modified) {
      sum.push('No changes yet. The baseline runs ' + F.nights(c.base.nights) + ' across ' + c.base.active + ' cities at about ' + F.money(c.base.cost) + ' pp with ' + F.hrs(c.base.legMins) + ' in transit.');
      sum.push('That leaves ' + F.money(c.headroomBase) + ' of headroom against your demo budget of ' + F.money(F.DEMO_BUDGET) + '.');
    } else {
      var what = [];
      var rm = c.changes.filter(function (x) { return x.now === 0; }).map(function (x) { return nm(x.code); });
      var ad = c.changes.filter(function (x) { return x.added; }).map(function (x) { return nm(x.code); });
      var tr = c.changes.filter(function (x) { return x.now > 0 && !x.added; }).map(function (x) { return nm(x.code) + ' by ' + F.nights(x.was - x.now); });
      if (rm.length) what.push('cutting ' + rm.join(' and '));
      if (ad.length) what.push('adding ' + ad.join(' and '));
      if (tr.length) what.push('shortening ' + tr.join(' and '));
      if (c.reordered) what.push('reordering stops');
      sum.push('Your version, ' + what.join(', ') + ', ' + F.costPhrase(c.d.cost) + ' and ' + (c.d.mins === 0 ? 'leaves transit unchanged' : F.travelPhrase(c.d.mins)) + '.');
      sum.push('The trip is ' + F.nightsPhrase(c.d.nights) + ', starting ' + F.dateLabel(c.cur.startOff) + ' and ending ' + F.dateLabel(c.cur.endOff) + '.');
      sum.push(c.headroomCur >= 0 ? 'Headroom against your demo budget moves from ' + F.money(c.headroomBase) + ' to ' + F.money(c.headroomCur) + '.' : 'This is ' + F.money(c.headroomCur) + ' over your demo budget, which the lab flags but does not block.');
      if (c.cur.hasNewLeg) sum.push('One leg is a new direct hop with an estimate range, so treat the cost as approximate.');
    }
    return { grid: rows.join(''), sum: sum.join(' '), modified: c.modified, c: c };
  }

  /* ---------- drawing ---------- */
  function q(s) { return root.querySelector(s); }

  function drawParse() {
    var box = q('.ai-e__parse');
    q('.ai-e__eg').hidden = !!pending && !pending.none ? true : q('.ai-e__eg').hidden;
    if (!pending) { box.hidden = true; return; }
    box.hidden = false;
    var chips = q('.ai-e__chips'); chips.innerHTML = '';
    pending.actions.forEach(function (a) { var c = document.createElement('span'); c.className = 'ai-c__chip'; c.textContent = a.label; chips.appendChild(c); });
    pending.notes.forEach(function (n) { var c = document.createElement('span'); c.className = 'ai-c__chip is-blocked'; c.textContent = n.label; chips.appendChild(c); });
    q('.ai-e__asread').textContent = pending.none ? 'This does not map to a lab action. Try Swap Tokyo and Seoul, or Remove Beijing.' :
      pending.actions.length ? 'Read as ' + F.plural(pending.actions.length, 'lab action') + '. Nothing changes until you apply.' : 'Nothing to apply.';
    q('[data-act="apply"]').hidden = !pending.actions.length;
  }

  function drawNote(snap) {
    var btn = q('.ai-e__note');
    var ro = readout(snap);
    var show = !waiting && (note || ro.modified);
    q('.ai-e__eg').hidden = !!pending || show;
    btn.hidden = !show;
    if (!show) { q('.ai-e__read').hidden = true; open = false; return; }
    var stale = note && note.sig !== sig(snap);
    var isAsk = !!note;
    btn.classList.toggle('is-stale', !!stale);
    btn.classList.toggle('is-ask', isAsk);
    if (!btn.classList.contains('is-emerging') || btn.getAttribute('data-k') !== (note ? note.id : 'm')) {
      btn.querySelector('.ai-e__text').textContent = note ? note.text : cumulative(ro.c);
    }
    btn.querySelector('.ai-e__stale').hidden = !stale;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    var rd = q('.ai-e__read');
    rd.hidden = !open;
    if (open) { rd.querySelector('.ai-b__grid').innerHTML = ro.grid; rd.querySelector('.ai-b__sum').textContent = ro.sum; }
  }

  function render(snap) { if (root) { drawParse(); drawNote(snap); } }

  function submit(text) {
    if (!text.trim()) return;
    var p = parse(text, L.snapshot());
    pending = p || { actions: [], notes: [], none: true };
    q('.ai-e__eg').hidden = !!pending && !pending.none;
    drawParse();
  }

  function emerge(snap, firstCode) {
    var btn = q('.ai-e__note'), id = note.id;
    waiting = false;
    var cc = T.city(firstCode).cc;
    q('.ai-e__stampslot').innerHTML = C.stamp(cc);
    btn.setAttribute('data-k', id);
    btn.querySelector('.ai-e__text').textContent = note.text;
    btn.style.setProperty('--sx', Math.max(120, q('.ai-e__form').offsetWidth - 110) + 'px');
    btn.classList.remove('is-emerging'); void btn.offsetWidth;
    btn.classList.add('is-emerging');
    drawNote(L.snapshot());
    clearTimeout(emergeTimer);
    emergeTimer = setTimeout(function () { btn.classList.remove('is-emerging'); }, 1300);
  }

  function apply() {
    if (!pending || !pending.actions.length) return;
    var snap = L.snapshot(), before = F.snapOf(snap.cur), lb = longest(snap.cur);
    var acts = pending.actions, first = acts.filter(function (a) { return a.type !== 'unlock'; })[0] || acts[0];
    var subj = subject(acts);
    pending = null; note = null; waiting = true; open = false;
    q('.ai-e__in').value = '';
    q('.ai-e__note').hidden = true; q('.ai-e__read').hidden = true;
    drawParse();
    var blocked = L.apply(acts);
    var snap2 = L.snapshot();
    note = { id: String(Date.now()), sig: sig(snap2), text: oneLiner(subj, before, F.snapOf(snap2.cur), lb, longest(snap2.cur)) };
    if (blocked.length) C.toast(blocked[0]);
    /* let the stops list, map, legs and cost roll finish first, then the stamp lifts out of the bar */
    setTimeout(function () { if (root) emerge(snap2, first.code); }, 650);
  }

  g.ProtoVariants = g.ProtoVariants || {};
  g.ProtoVariants.E = {
    label: 'Ask + changes',
    mount: function () {
      pending = null; note = null; waiting = false; open = false;
      root = document.createElement('section');
      root.className = 'ai-e';
      root.setAttribute('aria-label', 'Ask the lab');
      root.innerHTML =
        '<form class="ai-e__form" autocomplete="off"><label class="sr" for="ai-e-in">Describe a what-if</label>' +
        '<input class="ai-c__in ai-e__in" id="ai-e-in" type="text" placeholder="What if we remove Beijing and add Shenzhen?" maxlength="140">' +
        '<button class="btn btn--primary btn--sm" type="submit" style="height:36px">Read it</button></form>' +
        '<div class="ai-c__eg ai-e__eg">' + EXAMPLES.map(function (e) { return '<button type="button" data-eg="' + e + '">' + e + '</button>'; }).join('') + '</div>' +
        '<div class="ai-e__parse" hidden><p class="ai-label ai-e__asread"></p><div class="ai-c__chips ai-e__chips"></div>' +
        '<div class="ai-c__row"><button class="btn btn--primary btn--sm" type="button" data-act="apply">Apply to lab</button><button class="btn btn--ghost btn--sm" type="button" data-act="dismiss">Dismiss</button></div></div>' +
        '<button class="ai-e__note" type="button" hidden aria-expanded="false" aria-controls="ai-e-read" title="Summary (demo, templated from engine numbers)">' +
          '<span class="ai-e__stampslot" aria-hidden="true"></span><span class="ai-e__text"></span>' +
          '<span class="ai-e__stale" hidden>out of date</span><span class="ai-tag ai-e__demo">DEMO</span>' +
          '<svg class="i ai-e__chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>' +
        '<div class="ai-e__read postcard" id="ai-e-read" hidden><div class="ai-b__head"><h2 class="ai-b__title">Baseline vs your version</h2><span class="ai-label">' + F.LABEL + '</span></div><div class="ai-b__grid"></div><p class="ai-copy ai-b__sum" aria-live="polite"></p></div>';
      var side = document.querySelector('.lab-side-col');
      side.insertBefore(root, side.firstChild);
      root.querySelector('form').addEventListener('submit', function (e) { e.preventDefault(); submit(q('.ai-e__in').value); });
      root.addEventListener('click', function (e) {
        var eg = e.target.closest('[data-eg]');
        if (eg) { q('.ai-e__in').value = eg.getAttribute('data-eg'); submit(eg.getAttribute('data-eg')); return; }
        var act = e.target.closest('[data-act]');
        if (act) { if (act.getAttribute('data-act') === 'apply') apply(); else { pending = null; drawParse(); drawNote(L.snapshot()); } return; }
        if (e.target.closest('.ai-e__note')) { open = !open; drawNote(L.snapshot()); }
      });
      root.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && pending) { pending = null; drawParse(); drawNote(L.snapshot()); }
      });
    },
    unmount: function () { clearTimeout(emergeTimer); if (root) root.remove(); root = null; },
    render: render
  };
})(window);
