/* PARKED, NOT WIRED (see README.md). Coordinator Accept / Decline for a city a traveler proposed. Everyone else sees
   "Waiting on <coordinator>". Extracted from the removed demo script.
   Usage: window.LayoverProposals.controls(id, name, canAnswer, coordinatorName) returns the button markup (put it in
   .pc__act on a city card or .cc-prop on the city page). Set window.LayoverProposals.onAnswer(id, 'accepted' |
   'declined') to handle a click.
   TODO(live): onAnswer must call a real API, for example POST /api/v11/trips/[id]/proposals/[cityId] with
   { answer }, which does not exist yet. The route must check the caller is the trip coordinator on the server, record
   the decision, and add or drop the city. The page then reloads or re-renders. The demo version wrote a cookie. */
(function (g) {
  'use strict';
  var doc = document;
  var P = g.LayoverProposals = g.LayoverProposals || {};
  P.onAnswer = P.onAnswer || function () { /* TODO(live): see header */ };

  P.controls = function (id, name, canAnswer, coordinator) {
    if (!canAnswer) return '<span class="prop-wait">Waiting on ' + coordinator + '</span>';
    return '<span class="prop-actions"><button type="button" class="btn btn--accent btn--sm" data-prop="accepted" data-prop-id="' + id + '">Accept<span class="sr"> ' + name + '</span></button>' +
      '<button type="button" class="btn btn--outline btn--sm" data-prop="declined" data-prop-id="' + id + '">Decline<span class="sr"> ' + name + '</span></button></span>';
  };

  /* Fill the action slot of each proposed city card. proposals: [{ code, id, name }], viewerIsCoordinator, coordinatorName. */
  P.mount = function (proposals, viewerIsCoordinator, coordinatorName) {
    (proposals || []).forEach(function (p) {
      var act = doc.querySelector('#pc-' + p.code + ' .pc__act');
      if (act) act.innerHTML = P.controls(p.id, p.name, !!viewerIsCoordinator, coordinatorName || 'the coordinator');
    });
  };

  doc.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-prop]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    P.onAnswer(b.getAttribute('data-prop-id'), b.getAttribute('data-prop'));
  }, true);
})(window);
