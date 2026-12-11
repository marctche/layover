/* Layover v10: the demo trip the trip page renders. Demo data, not live.
   Copied from v9 and extended with answers (Love it / Sure / Pass), home airports, fixed dates,
   notifications and other trips for the switcher. No budgets anywhere on this page by design. */
(function (g) {
  'use strict';
  var ALL = ['M', 'J', 'A', 'S'];
  var TRIP = {
    name: 'Asia ’27',
    start: 'Apr 6', end: 'Apr 24', year: 2027, nights: 18,
    startISO: '2027-04-06', endISO: '2027-04-24',
    origin: { code: 'YOW', city: 'Ottawa', lng: -75.669, lat: 45.322 },
    viewer: 'J',
    people: [
      { id: 'M', name: 'Maya', coordinator: true, home: 'YOW', homeCity: 'Ottawa', hue: 25 },
      { id: 'J', name: 'Jin', home: 'YOW', homeCity: 'Ottawa', hue: 250 },
      { id: 'A', name: 'Alex', home: 'YOW', homeCity: 'Ottawa', hue: 165 },
      { id: 'S', name: 'Sam', home: 'YOW', homeCity: 'Ottawa', hue: 80 }
    ],
    countries: [
      { cc: 'JP', name: 'Japan', cities: ['TYO'] },
      { cc: 'KR', name: 'South Korea', cities: ['SEL'] },
      { cc: 'CN', name: 'China', cities: ['PEK', 'CKG', 'SZX', 'HKG'] }
    ],
    /* answers: love | sure | pass, keyed by person. A missing key means not answered yet. */
    cities: {
      TYO: { code: 'TYO', name: 'Tokyo', cc: 'JP', lng: 139.69, lat: 35.69, state: 'must',
        answers: { M: 'love', J: 'love', A: 'sure', S: 'love' } },
      SEL: { code: 'SEL', name: 'Seoul', cc: 'KR', lng: 126.98, lat: 37.57, state: 'accepted',
        answers: { M: 'love', J: 'sure', A: 'love', S: 'sure' } },
      PEK: { code: 'PEK', name: 'Beijing', cc: 'CN', lng: 116.41, lat: 39.90, state: 'accepted',
        answers: { M: 'sure', J: 'love', A: 'pass', S: 'sure' } },
      CKG: { code: 'CKG', name: 'Chongqing', cc: 'CN', lng: 106.55, lat: 29.56, state: 'suggested', by: 'A',
        answers: { M: 'sure', A: 'love' } },
      SZX: { code: 'SZX', name: 'Shenzhen', cc: 'CN', lng: 114.06, lat: 22.54, state: 'suggested', by: 'S',
        answers: { S: 'love' } },
      HKG: { code: 'HKG', name: 'Hong Kong', cc: 'HK', lng: 114.17, lat: 22.30, state: 'fixed',
        event: { what: 'Concert', date: '2027-04-20', label: 'Apr 20', by: 'M' },
        answers: { M: 'love', J: 'love', A: 'love', S: 'sure' } }
    },
    order: ['TYO', 'SEL', 'PEK', 'CKG', 'SZX', 'HKG'],
    notifications: [
      { who: 'S', text: 'Sam suggested Shenzhen', city: 'SZX', when: '2 h ago', unread: true },
      { who: 'A', text: 'Alex suggested Chongqing', city: 'CKG', when: 'Yesterday', unread: true },
      { who: 'M', text: 'Maya accepted Seoul and Beijing', city: 'SEL', when: 'Mon', unread: false }
    ],
    otherTrips: [
      { name: 'Montréal weekend', when: 'Feb 12 – 14, 2027', people: 3 },
      { name: 'Lisbon and Porto', when: 'Dates open', people: 5 }
    ]
  };

  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /* "Apr 6 – 24", or "Apr 28 – May 4" across a month; "Dates open" when the trip has no dates */
  TRIP.range = function () {
    if (!TRIP.startISO || !TRIP.endISO) return 'Dates open';
    var a = TRIP.startISO.split('-'), b = TRIP.endISO.split('-');
    var first = MON[+a[1] - 1] + ' ' + (+a[2]);
    return first + ' – ' + (a[1] === b[1] ? '' : MON[+b[1] - 1] + ' ') + (+b[2]);
  };
  TRIP.coordinatorName = function () {
    var c = TRIP.people.filter(function (p) { return p.coordinator; })[0];
    return c ? c.name : 'The coordinator';
  };
  /* 0 to 2: suggest and rank, compare routes, approved */
  TRIP.stageIndex = function () {
    var s = TRIP.live && TRIP.live.stage;
    return s === 'compare_routes' ? 1 : s === 'approved' ? 2 : 0;
  };

  TRIP.ANSWERS = [
    { id: 'love', label: 'Love it' },
    { id: 'sure', label: 'Sure' },
    { id: 'pass', label: 'Pass' }
  ];
  TRIP.answerLabel = function (a) { return a === 'love' ? 'Love it' : a === 'sure' ? 'Sure' : a === 'pass' ? 'Pass' : ''; };
  TRIP.person = function (id) { return TRIP.people.filter(function (p) { return p.id === id; })[0]; };
  TRIP.city = function (id) { return TRIP.cities[id]; };
  TRIP.rated = function (c) { return ALL.filter(function (id) { return !!c.answers[id]; }); };
  TRIP.pending = function (c) { return ALL.filter(function (id) { return !c.answers[id]; }); };
  TRIP.counts = function (c) {
    var n = { love: 0, sure: 0, pass: 0 };
    for (var k in c.answers) n[c.answers[k]]++;
    return n;
  };
  TRIP.who = function (c, a) { return ALL.filter(function (id) { return c.answers[id] === a; }); };
  TRIP.stateLabel = function (c) {
    if (c.state === 'must') return 'Must-visit';
    if (c.state === 'accepted') return 'In plan';
    if (c.state === 'fixed') return 'Fixed: ' + c.event.what.toLowerCase() + ' ' + c.event.label;
    var by = TRIP.person(c.by);
    return 'Suggested by ' + (by ? by.name : 'a traveler');
  };
  TRIP.isSuggested = function (c) { return c.state === 'suggested'; };
  TRIP.countryOf = function (id) { return TRIP.countries.filter(function (co) { return co.cities.indexOf(id) >= 0; })[0]; };
  /* "Maya, Jin, Alex and Sam"; the viewer reads as "you" when you = true */
  TRIP.names = function (ids, you) {
    var n = ids.map(function (id) { return you && id === TRIP.viewer ? 'you' : TRIP.person(id).name; });
    if (n.length < 2) return n.join('');
    return n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
  };
  /* how many of the cities a person has answered */
  TRIP.progress = function (pid) {
    return TRIP.order.filter(function (id) { return !!TRIP.cities[id].answers[pid]; }).length;
  };
  TRIP.totals = function () {
    var done = 0;
    TRIP.order.forEach(function (id) { done += TRIP.rated(TRIP.cities[id]).length; });
    return { done: done, all: TRIP.order.length * ALL.length };
  };
  /* what the viewer has not placed yet (live: the server's list of rankable cities) */
  TRIP.toRate = function () { return TRIP.order.filter(function (id) { return !TRIP.cities[id].answers[TRIP.viewer]; }); };

  /* Live seam: the server sets window.LAYOVER_LIVE. Where it carries a field, that field replaces the demo
     value; anything it leaves out stays demo. Budgets are never part of it. */
  var LIVE = g.LAYOVER_LIVE || {};
  if (LIVE.trip) {
    var L = LIVE.trip;
    ['name', 'start', 'end', 'year', 'nights', 'startISO', 'endISO', 'origin', 'viewer', 'people', 'countries',
      'cities', 'order', 'notifications', 'otherTrips'].forEach(function (k) { if (L[k] !== undefined) TRIP[k] = L[k]; });
    /* Only members rank: the coordinator is not waited on and their answers are not counted. */
    ALL = TRIP.people.filter(function (p) { return !p.coordinator; }).map(function (p) { return p.id; });
    TRIP.live = L;
    if (L.toRank) TRIP.toRate = function () { return L.toRank.slice(); };
    /* Pinned cities (must-visit, fixed event) are never ranked, so they are not part of "answers in". */
    if (typeof L.rankableCount === 'number') {
      TRIP.totals = function () {
        var done = 0;
        TRIP.order.forEach(function (id) { done += TRIP.rated(TRIP.cities[id]).length; });
        var all = L.rankableCount * ALL.length;
        return { done: Math.min(done, all), all: all };
      };
    }
  } else if (LIVE.tripName) {
    /* Pages that still run on demo data (rank, routes, lab) keep the real trip name in the header. */
    TRIP.name = LIVE.tripName;
  }
  TRIP.isLive = !!LIVE.trip;

  /* Price alerts for the bell: one entry per refresh, newest first, ahead of the workspace notes. On pages
     that still run on demo data the demo notes give way to the viewer's real alerts. */
  var ALERTS = g.LAYOVER_ALERTS;
  if (ALERTS) {
    var mine = ALERTS.map(function (a) { return { who: TRIP.viewer, city: '', text: a.text, when: a.when, unread: a.unread, priceIds: a.ids }; });
    TRIP.notifications = mine.concat(LIVE.trip ? TRIP.notifications : []);
  }

  /* Page links: the server gives real routes in window.LAYOVER_URLS; the mockup file names are the fallback. */
  g.LURL = function (k, fallback) { return (g.LAYOVER_URLS && g.LAYOVER_URLS[k]) || fallback; };

  g.TRIP = TRIP;
})(window);
