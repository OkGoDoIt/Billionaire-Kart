'use strict';
/* A pretend Steam with the functions of steam-client.js, for the tests and for BK_STEAM=standin. It keeps what it was told
   (`told`), and say(event, value) is Steam speaking up. */
function standin({ id = '76561197960287930', name = 'Sam', launch = '', overlay = false, friends = [], keyboard = true, log = () => {} } = {}) {
  const told = { presence: {}, unlocked: [], scores: [], shown: [], invited: [], keyboards: [], ticks: 0, closed: false }, listeners = {};
  const s = {
    told, overlayOn: overlay,
    id, name,
    launchLine: () => launch,
    presence: (key, value) => { if (value) told.presence[key] = value; else delete told.presence[key]; log('steam stand-in: presence', key, value || '(gone)'); },
    friends: () => friends,
    overlay: () => s.overlayOn,
    show: what => { told.shown.push(what); },
    invite: to => { told.invited.push(to); log('steam stand-in: invite to', to); },
    unlock: async a => { if (!told.unlocked.includes(a)) told.unlocked.push(a); return true; },
    submit: async (board, ms) => { told.scores.push([board, ms]); return true; },
    keyboard: box => { if (keyboard) told.keyboards.push(box); return keyboard; },
    on: (event, fn) => { (listeners[event] ||= []).push(fn); },
    say: (event, value) => { for (const fn of listeners[event] || []) fn(value); },
    tick: () => { told.ticks++; },
    close: () => { told.closed = true; },
  };
  return s;
}
module.exports = { standin };
