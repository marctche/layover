/* Invite button in the trip nav, for the coordinator only (the server decides: LAYOVER_INVITE is set only
   for them, and the invite route checks the role again). Opening the panel asks the server for a link.
   Tokens are stored hashed, so every open makes a new multi-use invite. Loads after the page's own scripts. */
(function (g) {
  'use strict';
  var doc = document;
  if (!g.LAYOVER_INVITE) return;
  var end = doc.querySelector('.nav__end');
  if (!end) return;
  var tripId = g.LAYOVER_URLS.trip.split('/').pop();

  var btn = doc.createElement('button');
  btn.type = 'button'; btn.className = 'btn btn--ghost btn--xs'; btn.id = 'invite-btn';
  btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'invite-pop');
  btn.textContent = 'Invite';
  end.insertBefore(btn, end.firstChild);

  var pop = doc.createElement('div');
  pop.className = 'popover'; pop.id = 'invite-pop'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-labelledby', 'invite-h'); pop.hidden = true;
  pop.innerHTML =
    '<div class="popover__head"><h2 id="invite-h">Invite someone</h2></div>' +
    '<div style="padding:12px 16px 16px;display:grid;gap:10px">' +
    '<input id="invite-link" type="text" readonly aria-label="Invite link" style="width:100%;height:34px;padding:0 10px;border:1px solid var(--border);border-radius:8px;background:var(--muted-2);font:inherit;font-size:var(--t-sm)">' +
    '<div style="display:flex;gap:8px"><button type="button" class="btn btn--primary btn--xs" id="invite-copy" disabled>Copy link</button>' +
    '<button type="button" class="btn btn--ghost btn--xs" id="invite-share" disabled hidden>Share</button></div>' +
    '<p id="invite-note" role="status" style="font-size:var(--t-xs);color:var(--muted-fg)"></p></div>';
  doc.body.appendChild(pop);

  var input = pop.querySelector('#invite-link'), copy = pop.querySelector('#invite-copy'), share = pop.querySelector('#invite-share'), note = pop.querySelector('#invite-note');
  if (navigator.share) share.hidden = false;
  var open = false, seq = 0;

  function place() {
    var r = btn.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8)) + 'px';
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    pop.style.setProperty('--origin', 'top right');
  }
  function close(restore) {
    if (!open) return;
    open = false; seq++;
    pop.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false');
    setTimeout(function () { if (!open) pop.hidden = true; }, 160);
    if (restore) btn.focus();
  }
  function load() {
    var mine = ++seq;
    input.value = ''; copy.disabled = true; share.disabled = true; note.textContent = 'Making a link';
    fetch('/api/v11/trips/' + encodeURIComponent(tripId) + '/invite', { method: 'POST', credentials: 'same-origin' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (mine !== seq) return;
        if (!res.ok || !res.body.inviteLink) { note.textContent = res.body.error || 'Could not make a link. Try again.'; return; }
        input.value = res.body.inviteLink; copy.disabled = false; share.disabled = false;
        note.textContent = 'Anyone with this link can join. It works for 14 days.';
        input.select();
      })
      .catch(function () { if (mine === seq) note.textContent = 'Could not make a link. Try again.'; });
  }
  btn.addEventListener('click', function () {
    if (open) return close(true);
    open = true; pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); place();
    requestAnimationFrame(function () { if (open) pop.classList.add('is-open'); });
    load();
  });
  doc.addEventListener('pointerdown', function (e) { if (open && !pop.contains(e.target) && !btn.contains(e.target)) close(false); });
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && open) { e.preventDefault(); close(true); } });
  addEventListener('resize', function () { if (open) place(); });

  function said(msg) { if (g.LChrome && g.LChrome.toast) g.LChrome.toast(msg); note.textContent = msg; }
  copy.addEventListener('click', function () {
    var url = input.value; if (!url) return;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { said('Link copied'); }, function () { input.select(); doc.execCommand('copy'); said('Link copied'); });
    else { input.select(); doc.execCommand('copy'); said('Link copied'); }
  });
  share.addEventListener('click', function () {
    if (!input.value || !navigator.share) return;
    navigator.share({ title: (g.TRIP && g.TRIP.name) || 'Our next trip', text: 'Join me in planning a trip', url: input.value }).catch(function () { /* cancelled */ });
  });
})(window);
