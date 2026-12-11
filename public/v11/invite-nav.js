/* Invite button in the trip nav, for the coordinator only (the server decides: LAYOVER_INVITE holds the
   postcard facts only for them, and the invite route checks the role again). Hover or focus shows the
   trip's invite postcard; touch taps toggle it. No invite is made until Copy or Share is used, then the
   same link is reused for the rest of the visit (tokens are stored hashed, so a new one is a new row).
   The social row is a placeholder: nothing in it acts. Loads after the page's own scripts. */
(function (g) {
  'use strict';
  var doc = document, C = g.LAYOVER_INVITE;
  if (!C || typeof C !== 'object') return;
  var end = doc.querySelector('.nav__end');
  if (!end) return;
  var tripId = g.LAYOVER_URLS.trip.split('/').pop();

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function parts(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null; }
  function day(p) { return MON[p.m] + ' ' + p.d; }
  function range(a, b) {
    var s = parts(a), e = parts(b);
    if (!s || !e) return 'Dates open';
    return day(s) + (s.y !== e.y ? ', ' + s.y : '') + ' to ' + day(e) + ', ' + e.y;
  }
  function flag(cc) { return g.LMap && g.LMap.flag ? g.LMap.flag(cc) : ''; }

  var ICON = {
    WhatsApp: '<path d="M12 3a9 9 0 0 0-7.7 13.6L3 21l4.5-1.2A9 9 0 1 0 12 3z"/><path d="M9 8.5c.3 2.8 2.7 5.2 6.5 6.5l1.2-1.4-2.2-1.2-1 .8c-1-.4-1.9-1.3-2.3-2.3l.8-1-1.1-2.2z"/>',
    Messenger: '<path d="M12 3a9 9 0 0 0-9 9c0 2.6 1.1 4.8 3 6.3V21l2.8-1.5c.9.3 2 .5 3.2.5a9 9 0 0 0 0-18z"/><path d="m7.5 13.5 3-3.2 2 2 3-2.8-3 3.2-2-2z"/>',
    Messages: '<path d="M4 5h16v11H9l-5 4z"/>',
    Email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
    Instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17" cy="7" r=".6"/>'
  };
  var social = Object.keys(ICON).map(function (n) {
    return '<span class="invite-soc" title="' + n + '"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[n] + '</svg></span>';
  }).join('');

  var style = doc.createElement('style');
  style.textContent =
    '#invite-pop{width:min(360px,calc(100vw - 16px))}' +
    '.invite-card{padding:16px;display:grid;gap:10px}' +
    '.invite-card h2{font-size:28px;font-weight:300;letter-spacing:-.025em;line-height:1.1}' +
    '.invite-from{font-size:var(--t-sm);color:var(--muted-fg)}' +
    '.invite-flags{display:flex;flex-wrap:wrap;gap:6px 12px}.invite-flags span{display:inline-flex;align-items:center;gap:6px;font-size:var(--t-sm)}' +
    '.invite-flags .flag{width:22px;height:22px;flex:none}' +
    '.invite-dates{font-weight:500}.invite-sub{font-size:var(--t-sm);color:var(--muted-fg)}' +
    '.invite-crew{display:flex;align-items:center;gap:8px;font-size:var(--t-xs);color:var(--muted-fg)}' +
    '.invite-crew .avs{display:flex}.invite-crew .avs .avatar{margin-left:-6px}.invite-crew .avs .avatar:first-child{margin-left:0}' +
    '.invite-link{width:100%;height:34px;padding:0 10px;border:1px solid var(--border);border-radius:8px;background:var(--muted-2);font:inherit;font-size:var(--t-sm)}' +
    '.invite-soon{display:flex;align-items:center;gap:8px;color:var(--muted-fg);font-size:var(--t-xs)}' +
    '.invite-soc{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;border:1px solid var(--border);color:var(--muted-fg);opacity:.55;cursor:default}';
  doc.head.appendChild(style);

  var btn = doc.createElement('button');
  btn.type = 'button'; btn.className = 'btn btn--ghost btn--xs'; btn.id = 'invite-btn';
  btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'invite-pop');
  btn.textContent = 'Invite';
  end.insertBefore(btn, end.firstChild);

  var cities = [], mustCount = 0, events = [];
  C.countries.forEach(function (c) { c.cities.forEach(function (x) { cities.push(x.name); if (x.mustVisit) mustCount++; x.events.forEach(function (e) { events.push(e.label + ' in ' + x.name + ', ' + (parts(e.date) ? day(parts(e.date)) : e.date)); }); }); });
  var who = C.members.map(function (m) { return m.name; });
  var cityLine = cities.length ? cities.length + (cities.length === 1 ? ' city: ' : ' cities: ') + cities.join(', ') + (mustCount ? ' (' + mustCount + ' must visit)' : '') : 'No cities yet';

  var pop = doc.createElement('div');
  pop.className = 'popover'; pop.id = 'invite-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Invite postcard'); pop.hidden = true;
  pop.innerHTML =
    '<div class="invite-card">' +
      '<p class="invite-from">' + esc(C.inviter) + ' invites you</p>' +
      '<h2>' + esc(C.title) + '</h2>' +
      (C.countries.length ? '<div class="invite-flags">' + C.countries.map(function (c) { return '<span>' + flag(c.code) + esc(c.name) + '</span>'; }).join('') + '</div>' : '') +
      '<div><p class="invite-dates">' + esc(range(C.startISO, C.endISO)) + '</p>' + (C.nights != null ? '<p class="invite-sub">' + C.nights + ' nights</p>' : '') + '</div>' +
      '<p class="invite-sub">' + esc(cityLine) + '</p>' +
      (events.length ? '<p class="invite-sub">Fixed: ' + esc(events.join('; ')) + '</p>' : '') +
      '<div class="invite-crew"><div class="avs" aria-hidden="true">' + C.members.map(function (m) { return '<span class="avatar avatar--sm">' + esc(m.initials) + '</span>'; }).join('') + '</div>' +
        '<span>' + esc(who.length === 1 ? who[0] + ' is in' : who.slice(0, -1).join(', ') + ' and ' + who[who.length - 1] + ' are in') + (C.airport ? '. Flying from ' + esc(C.airport) : '') + ', ' + esc(C.currency) + '</span></div>' +
      '<input id="invite-link" class="invite-link" type="text" readonly aria-label="Invite link" placeholder="Your link appears when you copy it" hidden>' +
      '<div style="display:flex;gap:8px"><button type="button" class="btn btn--primary btn--xs" id="invite-copy">Copy link</button>' +
      '<button type="button" class="btn btn--ghost btn--xs" id="invite-share" hidden>Share</button></div>' +
      '<div class="invite-soon" aria-disabled="true"><span>Coming soon</span><span style="display:flex;gap:6px">' + social + '</span><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Sharing to WhatsApp, Messenger, Messages, Email and Instagram is coming soon.</span></div>' +
      '<p id="invite-note" role="status" style="font-size:var(--t-xs);color:var(--muted-fg)"></p>' +
    '</div>';
  doc.body.appendChild(pop);

  var input = pop.querySelector('#invite-link'), copy = pop.querySelector('#invite-copy'), share = pop.querySelector('#invite-share'), note = pop.querySelector('#invite-note');
  if (navigator.share) share.hidden = false;
  var open = false, pinned = false, touch = false, timer = 0;

  function place() {
    var r = btn.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8)) + 'px';
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    pop.style.setProperty('--origin', 'top right');
  }
  function show() {
    clearTimeout(timer);
    if (open) return;
    open = true; pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); place();
    requestAnimationFrame(function () { if (open) pop.classList.add('is-open'); });
  }
  function hide(restore) {
    clearTimeout(timer);
    if (!open) return;
    open = false; pinned = false;
    pop.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false');
    setTimeout(function () { if (!open) pop.hidden = true; }, 160);
    if (restore) btn.focus();
  }
  function later() { clearTimeout(timer); timer = setTimeout(function () { if (!pinned) hide(false); }, 220); }
  function inside(n) { return pop.contains(n) || btn.contains(n); }

  [btn, pop].forEach(function (el) {
    el.addEventListener('pointerdown', function (e) { touch = e.pointerType === 'touch'; });
    el.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'touch') show(); });
    el.addEventListener('pointerleave', function (e) { if (e.pointerType !== 'touch') later(); });
    el.addEventListener('focusin', function () { if (!touch) show(); });
    el.addEventListener('focusout', function (e) { if (!e.relatedTarget || !inside(e.relatedTarget)) later(); });
  });
  btn.addEventListener('click', function (e) {
    if (touch) { touch = false; return open ? hide(false) : (pinned = true, show()); }
    pinned = true; show();
    if (e.detail === 0) copy.focus();   /* keyboard activation moves into the card */
  });
  doc.addEventListener('pointerdown', function (e) { if (open && !inside(e.target)) hide(false); });
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && open) { e.preventDefault(); hide(true); } });
  addEventListener('resize', function () { if (open) place(); });

  /* The invite is made once, on the first Copy or Share, and reused. */
  var link = '', making = null;
  function ensureLink() {
    if (link) return Promise.resolve(link);
    if (making) return making;
    note.textContent = 'Making a link';
    making = fetch('/api/v11/trips/' + encodeURIComponent(tripId) + '/invite', { method: 'POST', credentials: 'same-origin' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (!res.ok || !res.body.inviteLink) throw new Error(res.body.error || 'Could not make a link. Try again.');
        link = res.body.inviteLink; input.value = link; input.hidden = false;
        note.textContent = 'Anyone with this link can join. It works for 14 days.';
        return link;
      })
      .catch(function (err) { note.textContent = err.message || 'Could not make a link. Try again.'; throw err; })
      .then(function (v) { making = null; return v; }, function (err) { making = null; throw err; });
    return making;
  }
  function said(msg) { if (g.LChrome && g.LChrome.toast) g.LChrome.toast(msg); note.textContent = msg; }
  copy.addEventListener('click', function () {
    pinned = true;
    ensureLink().then(function (url) {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { said('Link copied'); }, function () { input.select(); doc.execCommand('copy'); said('Link copied'); });
      else { input.select(); doc.execCommand('copy'); said('Link copied'); }
    }, function () { /* note already says why */ });
  });
  share.addEventListener('click', function () {
    if (!navigator.share) return;
    pinned = true;
    ensureLink().then(function (url) {
      return navigator.share({ title: C.title || 'Our next trip', text: 'Join me in planning a trip', url: url });
    }).catch(function () { /* cancelled or failed; the note covers failures */ });
  });
})(window);
