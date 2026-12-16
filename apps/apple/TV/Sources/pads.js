/* What the game sees of the Apple TV's controllers. GameController.m runs this in the game's page before any of the
   game's own code. tvOS counts the Siri Remote as a game controller, and WebKit hands every one of those to the page, the
   remote too (as a pad with an empty `mapping`, because it has no sticks). The game would then take the remote for a
   controller: no automatic gas, and a click that counts twice, since its presses already arrive as keys. So here:
   - a pad without the standard mapping is not there at all, and neither are its connected and disconnected events;
   - the real controllers take places 0 to 3 with no gap where the remote was, in the order they connected. The app counts
     them the same way (Pads.swift), so two controllers of the same make rumble and light up each for its own player.
   Every change goes to the app's log (tv.pads). tools/platform-cases/apple-tv.mjs runs this file in a browser. */
(function () {
  'use strict';
  var proto = window.Navigator && Navigator.prototype, all = navigator.getGamepads;
  if (!proto || !all) return;
  var SETTLE = 60;                                // ms: pads that appear together are placed in the order they connected, not the order WebKit tells of them
  var place = {}, views = new WeakMap(), timer = 0, ours = new WeakSet();
  var pretend = window.bkPretendPad;             // the Simulator's own pad, which is in nobody's hands (GameController.m)
  var real = function (gp) { return !!gp && gp.connected && gp.mapping === 'standard' && gp.id !== pretend; };
  var list = function () { return Array.prototype.slice.call(all.call(navigator) || []); };

  /** The pad as the game sees it: itself, but with its place for an index. */
  function view(gp, at) {
    var v = views.get(gp);
    if (v && v.at === at) return v.pad;
    var pad = new Proxy(gp, { get: function (t, k) { if (k === 'index') return at; var x = t[k]; return typeof x === 'function' ? x.bind(t) : x; } });
    views.set(gp, { at: at, pad: pad });
    return pad;
  }
  function tell(type, pad) {
    var e = new Event(type);
    Object.defineProperty(e, 'gamepad', { value: pad });
    ours.add(e);
    window.dispatchEvent(e);
  }
  function log() {
    var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bk;
    if (!h) return;
    var pads = list().filter(Boolean).map(function (gp) { return { id: String(gp.id), mapping: String(gp.mapping), place: place[gp.index] === undefined ? null : place[gp.index] }; });
    h.postMessage(JSON.stringify({ v: 1, cmd: 'tv.pads', args: { pads: pads } }));
  }
  function settle() {
    timer = 0;
    var gps = list();
    gps.forEach(function (gp) {
      if (!real(gp) || place[gp.index] !== undefined) return;
      var taken = {};
      for (var i in place) if (real(gps[i])) taken[place[i]] = true; else delete place[i];
      for (var at = 0; at < 4; at++) if (!taken[at]) break;
      if (at === 4) return;                       // a fifth controller: the game has four players
      place[gp.index] = at;
      tell('gamepadconnected', view(gp, at));
    });
    log();
  }
  function soon() { if (!timer) timer = setTimeout(settle, SETTLE); }

  Object.defineProperty(proto, 'getGamepads', { configurable: true, writable: true, value: function getGamepads() {
    var out = [null, null, null, null];
    list().forEach(function (gp) {
      if (!real(gp)) return;
      var at = place[gp.index];
      if (at !== undefined) out[at] = view(gp, at); else soon();
    });
    return out;
  } });
  // registered before any listener of the game's, so that the game hears only of what it can see
  window.addEventListener('gamepadconnected', function (e) { if (!ours.has(e)) { e.stopImmediatePropagation(); soon(); } }, true);
  window.addEventListener('gamepaddisconnected', function (e) {
    if (ours.has(e)) return;
    e.stopImmediatePropagation();
    var gp = e.gamepad, at = gp && place[gp.index];
    if (at !== undefined) { delete place[gp.index]; tell('gamepaddisconnected', view(gp, at)); }
    log();
  }, true);
})();
