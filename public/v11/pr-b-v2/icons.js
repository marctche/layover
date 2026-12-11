/* Layover PR B mockup v4: one consistent inline SVG icon set (24px grid, 2px round stroke, currentColor).
   LayoverIcons.svg(name, cls) -> string. Names: star, diamond, pin, plus, minus, check, chevron, close, lock, unlock, locate. */
(function (g) {
  'use strict';
  var P = {
    star: '<path d="M12 3.2l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.2 6.8 19.1 8 13.3l-4.4-4 5.9-.7z"/>',
    diamond: '<path d="M12 3l9 9-9 9-9-9z"/>',
    pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.4-2"/>',
    locate: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>'
  };
  var FILLED = { star: 1, diamond: 1 };
  g.LayoverIcons = {
    svg: function (name, cls) {
      return '<svg class="icon' + (cls ? ' ' + cls : '') + (FILLED[name] ? ' icon-fill' : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (P[name] || '') + '</svg>';
    },
    names: Object.keys(P)
  };
})(window);
