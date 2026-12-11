/* Mounts Lab variant E (the chosen one) permanently. Replaces the prototype variant switcher. */
(function (g) {
  'use strict';
  var V = g.ProtoVariants, L = g.LabAPI;
  document.body.setAttribute('data-variant', 'E');
  V.E.mount();
  V.E.render(L.snapshot());
  L.onRender(function (snap) { V.E.render(snap); });
})(window);
