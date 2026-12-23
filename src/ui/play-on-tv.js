/* Mirroring is a system choice. Only a real display.changed from a capable app can offer
   separate controls. A browser never has to guess whether the player connected a TV. */
import { locale, t } from '../i18n/index.js';
import P from '../platform/platform.js';
import { connectButton } from './phone-rows.js';
import { startFriends } from '../platform/go.js';
import { h, icon, selected, padGuide, padPicture, canBeController } from './menus.js';
import { roomKind } from './private.js';
import { track } from '../core/tally.js';
import { guideTally, tvAsked, tvGaveUp, tvCalledOff } from '../game/tv-tally.js';

export function tvDevice() {
  if (P.os === 'android') return ['phone', 'tablet'].includes(P.form) ? P.form : null;
  if (P.has('externalDisplay') || P.os === 'ios' || P.os === 'ipados') {
    return P.form === 'tablet' || P.os === 'ipados' || (!P.native && /iPad|Macintosh/.test(navigator.userAgent)) ? 'iPad' : 'iPhone';
  }
  if (P.os === 'macos' || (!P.native && /Mac/.test(navigator.platform))) return 'Mac';
  return null;
}

const bold = (...kids) => h('strong', {}, kids);

// A sentence can put its controls in any order. Only these locally built
// elements get inserted into the instructions, never HTML from a pack.
function line(source, controls) {
  const translated = t(source);
  const parts = translated.split(/(\{\w+\})/).map(part =>
    part.startsWith('{') ? controls[part.slice(1,-1)] : part);
  if (locale !== 'en' && translated !== source) {
    const names = systemControls(controls);
    if (names) parts.push(h('small', { class:'tv-os', lang:'en', dir:'ltr', translate:'no' }, names));
  }
  return parts;
}

// Read these English controls before the DOM translator runs. A translated
// step can move them around, but the path through the OS stays the same.
function systemControls({ center, mirror, stop, input, source, gaming, move, plus, add, settings, home, airplay, access, cast, smart, entire, share, castScreen }) {
  const label = node => node === mirror ? 'Screen Mirroring' : node.textContent.trim();
  if (settings && access) return [settings,airplay,access].map(label).join(' → ');
  if (settings && home) return [label(settings), label(home), 'Allow Access'].join(' → ');
  if (mirror && plus && add) return ['Control Center', label(add), label(mirror)].join(' → ');
  if (input && source) return [label(input),label(source)].join(' or ');
  return [center,mirror,stop,gaming,move,cast,entire,share,castScreen].filter(Boolean).map(label).filter(name=>t(name)!==name).join(' → ');
}

const android = device => device === 'phone' || device === 'tablet';
const deviceWord = device => android(device) ? t(device) : device === 'Mac' ? t('Mac') : device === 'iPhone' ? t('iPhone') : device === 'iPad' ? t('iPad') : t('device');

/* Android's makers each have their own name for casting. Cast is Google's, on a Pixel and the phones close to it, and
   Smart View is on every Samsung in every language. A connected TV gets the game by itself, except over Google Cast,
   where the game stays in the player's hands until they choose. */
function androidSteps(tab, unit) {
  const device = { device: unit }, cast = bold('Cast'), smart = bold('Smart View');
  const disconnect = () => line('To disconnect, tap {cast} or {smart} again, or unplug the cable.', { cast: bold('Cast'), smart: bold('Smart View') });
  if (tab === 'disconnect') return disconnect();
  const moves = () => P.has('display.automatic')
    ? line('Return to the game. When it moves to the TV, your {device} becomes the controller. If both screens match, play as usual.', device)
    : line('Turn your {device} sideways. Drive as usual.', device);
  if (tab === 'help') return ['TV help',
    line('No {cast} button? Your {device} may call it screen casting, mirroring, or projection. Search for it in {settings}.', { cast, settings: bold(locale === 'en' ? 'Settings' : t('Settings on this device')), ...device }),
    line('No TV listed? Wake it up and check the Wi-Fi. For Google TV or Chromecast, open {home}, hold your TV, and choose {castScreen}.', { home: bold('Google Home'), castScreen: bold('Cast my screen') }),
    line('TV a beat behind? Watch your own screen while mirroring, try {gaming} on the TV, or use HDMI.', { gaming: bold('Game Mode') }),
    disconnect()];
  if (tab === 'hdmi') return ['Connect a cable',
    line('Connect your {device} directly to the {tv} with an HDMI cable. You may need a video adapter.', { ...device, tv: bold('TV') }),
    line('On the TV remote, press {input} or {source}. Choose the HDMI port you plugged into.', { input: bold('Input'), source: bold('Source') }),
    line('If your {device} asks what to show, choose {share}.', { ...device, share: bold('Mirror') }),
    moves(),
    line('No picture? Check that your {device} and adapter support video output.', device)];
  return [P.has('display.automatic') ? 'Play on TV' : t('Mirror your {device}', device),
    line('Put your {device} and TV on the {wifi}.', { ...device, wifi: bold('same Wi-Fi') }),
    line('Swipe down from the top of the screen and tap {cast}. On a Samsung Galaxy, tap {smart}.', { cast, smart }),
    line('Choose your TV, then {entire} if asked. Your TV may ask you to allow it.', { entire: bold('Cast entire screen') }),
    moves()];
}

function steps(tab, device) {
  if (android(device) && (tab !== 'help' || !P.display.external)) return androidSteps(tab, deviceWord(device));
  const mac = device === 'Mac', phone = device === 'iPhone', pad = device === 'iPad';
  // Apple uses different names on macOS and iOS in some languages.
  const mirror = () => bold(icon('mirror'), ' ' + (mac && locale !== 'en' ? t('Screen Mirroring on a computer') : 'Screen Mirroring'));
  const unit = deviceWord(device);
  const automatic = P.has('display.automatic');
  const controller = () => line('The game moves to the TV automatically. Your {device} becomes the controller.', { device: unit });
  const disconnect = () => line('To disconnect, open {center} → {mirror} → {stop}, or unplug the cable.',
    { center: bold('Control Center'), mirror: mirror(), stop: bold(mac ? 'Stop' : 'Stop Mirroring') });
  if (tab === 'help' && !device) return ['TV help',
    line('No picture? Select the matching {input} on the TV and check both ends of the cable.', { input: bold('HDMI input') }),
    ['Seeing a desktop? Move the game window to the TV. Click the game to use the keyboard.'],
    line('Slow response? Try {gaming} on your TV.', { gaming: bold('Game Mode') })];
  if (tab === 'help' && P.display.external) return ['TV help',
    P.display.using === 'device' && line('Choose {keep} to watch both screens and play as usual.', { keep: bold('Keep mirroring') }),
    P.has('display.controller') && (P.display.using === 'device' || P.display.handset) &&
      line('Using this {device} as a controller? Use the arrows and {ok} to choose a race.', { device: unit, ok: bold('OK') }),
    P.display.handset && line('Slide to steer. Hold {go} to drive, pull down to brake, and tap your item to use it.', { go: bold('GO') }),
    P.display.using === 'external' && line('Want the game back on your {device}? Tap {play}. Your TV may still show your screen.', { device: unit, play: bold('Play here') }),
    !P.display.handset && line('TV a beat behind? Try {gaming} on your TV or connect with HDMI.', { gaming: bold('Game Mode') }),
    android(device) ? androidSteps('disconnect') : disconnect()];
  if (tab === 'help') return ['TV help',
    !mac && line('Missing {mirror}? In Control Center, tap {plus}, then {add}.', { mirror: mirror(), plus: bold('+'), add: bold('Add a Control') }),
    line('No TV listed? Wake it up and check the Wi-Fi. On Apple TV, open {settings} → {home} and check AirPlay and Allow Access.',
      { settings: bold('Settings'), home: bold('AirPlay and Apple Home') }),
    line('TV a beat behind? Watch your own screen while mirroring, try {gaming} on the TV, or use HDMI.', { gaming: bold('Game Mode') }),
    disconnect()];
  if (tab === 'hdmi') return ['Connect a cable',
    line('Connect your {device} directly to the {tv} with an HDMI cable. You may need a video adapter.', { device: unit, tv: bold('TV') }),
    line('On the TV remote, press {input} or {source}. Choose the HDMI port you plugged into.', { input: bold('Input'), source: bold('Source') }),
    mac ? ['If you see an empty desktop, drag the game window onto the TV. Click the game and drive with your keys or a controller.']
      : automatic ? controller()
      : pad ? line('Seeing a second desktop? Open the game’s window menu and choose {move} to play there with a gamepad.', { move: bold('Move to Display') })
      : ['If the game appears on both screens, play as usual. Turn your device sideways for a wider view.'],
    line('No picture? Check that your {device} and adapter support video output.', { device: unit })];
  return [mac ? 'Share your Mac' : automatic ? 'Play on TV' : t('Mirror your {device}', { device: unit }),
    line('Put your {device} and Apple TV or AirPlay TV on the {wifi}.', { device: unit, wifi: bold('same Wi-Fi') }),
    mac ? line('Click {center} in the menu bar at the top right.', { center: bold(icon('controlCenter'), ' Control Center') })
      : [line('Open {center}. Swipe down from the top right.', { center: bold('Control Center') }), phone && ' With a Home button, swipe up from the bottom.'],
    line(mac ? 'Click {mirror} and choose your TV. If the TV shows a code, enter it on your {device}.'
      : 'Tap {mirror} and choose your TV. If the TV shows a code, enter it on your {device}.', { mirror: mirror(), device: unit }),
    mac ? ['Share the game window or mirror your screen. If you extend the desktop, drag the game onto the TV.']
      : automatic ? controller()
      : line(P.has('display.controller') ? 'Turn your {device} sideways. Drive as usual or choose a controller.' : 'Turn your {device} sideways. Drive as usual.', { device: unit })];
}

// Play on TV and Play together use the same panel and steps. How to play opens both.
export function tvGuide(M, params, together = false) {
  const A = M.app, device = tvDevice(), large = device === 'iPad' || device === 'tablet', first = device ? 'airplay' : 'hdmi';
  const attached = () => P.has('externalDisplay') && !!P.display.external;
  const away = () => P.display.using === 'external';
  const hasPad = () => A.input.pads().length > 0;
  const title = M.header(together ? 'Play together' : 'Play on TV'), content = h('div', { class: 'tv-content' });
  const el = h('div', { class: together && 'screen-tv together-guide' }, title, content);
  const art = h('div', { class: 'tv-art', 'aria-hidden': true }, h('div', { class: 'tv-picture' }, h('span', { class: 'tv-handset' })));
  const tip = h('p', { role: 'status', class: 'tv-status' });
  let ready = attached(), gamepad = hasPad(), timer, waiting = false;
  const tally = guideTally(together ? 'together' : 'tv', M.stack.at(-1)?.name), chose = to => track('tv_choice', { to });
  const home = (!A.session || A.attract) && !A.online?.room && M.stack.every(s => ['main','howto','options','tv','together'].includes(s.name));
  const canInvite = home && !P.multiplayerRestricted;
  const done = () => M.back();
  const switchTo = tab => { params.tab = tab; draw(); };
  const failure = () => {
    clearTimeout(timer);
    waiting = false;
    tip.textContent = 'Couldn’t move the game. Keep playing here or try again.';
    draw();
  };
  const use = (pad, friends = false) => {
    if (waiting || !attached() || (pad ? !hasPad() : !P.has('display.controller'))) return;
    waiting = friends ? 'friends' : pad ? 'gamepad' : 'handset';
    chose(friends ? 'friends' : pad ? 'pad' : 'handset');
    draw();
    // Older apps silently abandon an unanswered request after five seconds.
    timer = setTimeout(giveUp, 6000);
    tvAsked();
    P.display.use('external', pad);
  };
  const giveUp = () => { tvGaveUp(); P.display.use('device'); failure(); };
  const friendsHere = () => { tally.did('add_players'); startFriends(M); };
  const onDisplay = data => {
    const auto = P.has('display.automatic') && !wasAway;
    if (away() && (auto || waiting)) {
      const friends = waiting === 'friends';
      // Until the first button press, hints and disconnect handling still need to know who is driving.
      A.input.lastDevice = waiting === 'gamepad' ? (A.input.pads()[0] || A.input.lastDevice) : 'touch';
      waiting = false;
      clearTimeout(timer);
      tally.did('moved');
      // Create the room only once the host is a TV. Scanning a phone's QR puts guests on their own screens.
      if (friends) return startFriends(M);
      if (auto && A.session?.paused && !A.session.net && M.stack.some(s => s.name === 'pause')) return M.reset('pause');
      return auto && home ? M.reset('main') : done();
    }
    const changed = ready !== attached();
    ready = attached();
    if (changed && !together) params.tab = null;
    if (waiting && (data.failed || !ready)) return failure();
    if (changed || away() !== wasAway) { tip.textContent = ''; draw(); }
  };
  let wasAway = away();
  const button = (label, fn, cls = '', def = false) => M.btn(label, fn, { cls, def });
  const choice = (name, label, sub, fn, cls, def) => M.btn(label, fn, { icon: icon(name), cls: 'tv-choice ' + cls, sub, def });
  const footer = (...buttons) => h('div', { class: 'tv-actions' }, buttons);
  const help = () => switchTo('help');
  const controllers = () => { tally.did('controllers'); M.open('together', { tab:'pads' }); };
  const share = () => { if (ready && !away() && P.has('display.controller')) return use(false, true); chose('friends'); friendsHere(); };

  function connected() {
    const here = to => { chose(to); P.display.use('device'); done(); };
    const pads = () => { chose('controllers'); controllers(); };
    // Never offer a handoff that would leave a split-screen driver without their assigned input.
    const race = A.attract ? null : A.session;
    const handset = P.has('display.controller') && (!race || race.touch);
    const pad = gamepad && (!race || !A.input.assign.includes('touch'));
    const drive = handset
      ? choice(large ? 'tablet' : 'phone', t('Use {device} as controller', { device: t(device) }), 'Watch the race on TV. Steer and use items here.', () => use(false), 'go', true)
      : pad
        ? choice('pad', 'Use gamepad', 'Put the race on TV and drive with your gamepad.', () => use(true), 'go', true)
        : choice('pad', 'Controller setup', race ? 'Check the controls for each driver.' : 'Connect a gamepad for a full TV view.', pads, 'go');
    const friends = canInvite
      ? choice('people', 'With friends', !away() && handset ? 'Start a Quick Race on TV for up to four players.' : 'Start a Quick Race and add players.', share, 'c3')
      : choice('people', 'Play together', 'See how to play together on one TV.', () => { chose('friends'); M.open('together'); }, 'c3');
    const choices = h('div', { class: 'tv-choices' },
      away() ? choice('tv', 'Keep playing on TV', 'Return to the game.', () => { chose('keep'); done(); }, 'go', true)
        : choice('mirror', 'Keep mirroring', 'Play on both screens with your usual controls.', () => here('keep'), 'c1', !handset && !pad),
      away() ? choice(large ? 'tablet' : 'phone', 'Play here', android(device) ? 'Bring the game back. The TV may still show your screen.' : 'Bring the game back. AirPlay may still mirror your screen.', () => here('here'), 'c1') : drive,
      !away() && handset && pad ? choice('pad', 'Use gamepad', 'Drive with your connected gamepad.', () => use(true), 'c3') : friends);
    return [h('div', { class:'tv-ready' }, h('div', { class:'tv-preview' }, art,
      h('h2', {}, away() ? 'Playing on TV' : 'TV connected'), tip), choices),
      footer(button('Need help?', () => { chose('help'); help(); }), canInvite || (handset && pad && !away()) ? button('Controllers', pads) : button('Done', done))];
  }

  function tabs(tab, choices) {
    return h('div', { class: 'chips tv-tabs' }, choices.map(([id, label, symbol]) => {
      const b = h('button', { class:'chip', 'data-f':true, 'data-tab':id, 'data-default':tab === id, onclick:() => switchTo(id) }, icon(symbol), label);
      selected(b, tab === id);
      return b;
    }));
  }

  function panel(name, ...lines) {
    const list = h('ol', { class:'tv-steps' }, lines.filter(Boolean).map(line => {
      const step = h('p', {}, line);
      // A phone may add one more sentence for devices with a Home button.
      const labels = step.querySelector('.tv-os');
      if (labels && labels.nextSibling) step.append(labels);
      return h('li', {}, step);
    }));
    return h('div', { class:'panel tv-instructions' }, h('div', { class:'tv-preview' }, art, h('h2', {}, name), tip), list);
  }

  function instructions(tab) {
    const guide = panel(...steps(tab, device));
    const leave = button('Done', done, 'go', tab !== 'help' && !device);
    if (tab === 'help') return [guide, footer(button('Back to setup', () => switchTo(null), '', true), leave)];
    // A cable is the only way to connect some computers. One choice needs no tabs.
    return [device && tabs(tab, [android(device) ? ['airplay', 'Wireless', 'cast'] : ['airplay', 'AirPlay', 'mirror'], ['hdmi', 'HDMI', 'cable']]), guide,
      footer(button('Need help?', help), button('Controllers', controllers), leave)].filter(Boolean);
  }

  // Update just the diagram and text on hotplug, retaining focus and scroll position.
  const padCount = h('p', { class:'tv-status', role:'status' });
  const padArt = h('div', { class:'tv-art tv-pad', 'aria-hidden':true }), padJoin = h('span');
  function showPads() {
    const pads = A.input.pads().map(id => padGuide(A.input, Number(id.slice(3)))), count = pads.length, pad = pads.at(-1);
    padArt.replaceChildren(padPicture(pad?.family || 'xb', A.input.padBinds.accelerate[0]));
    // Name the button when every connected gamepad calls it the same thing.
    padJoin.replaceChildren(...(count && pads.every(p => p.confirm === pad.confirm)
      ? line('Press {confirm} on each extra gamepad. Up to four can play.', { confirm: bold(pad.confirm) })
      : [t('Press the accelerate button on each extra gamepad. Up to four can play.')]));
    padCount.textContent = count ? t(count === 1 ? '{count} gamepad connected' : '{count} gamepads connected', { count }) : t('Press a button to connect.');
  }

  function playTogether() {
    const local = P.multiplayerRestricted;
    const tab = local ? 'pads' : params.tab || 'friends';
    const pick = local ? null : tabs(tab, [['friends','Friends','people'], ['pads','Gamepads','pad'], ['pair','Phone','phone']]);
    const leave = button('Done', done, 'go');
    const invite = home && button('Add players', friendsHere, 'go');
    const add = M.stack.some(s => s.name === 'pause') && A.canManagePlayers()
      ? line('Go back to the pause menu and choose {players}.', { players: bold(M.racePlayersLabel()) })
      : line(invite ? 'Choose {add} here, or in Quick Race or Grand Prix.' : 'In Quick Race or Grand Prix, choose {add}.', { add: bold('Add players') });
    const code = () => bold('QR code'), phones = () => bold('Phone controllers');
    if (tab === 'pads') {
      showPads();
      const guide = panel('Split screen',
        line('Plug in each gamepad, or pair it with your {device} over {bluetooth}.', { device: deviceWord(device), bluetooth: bold('Bluetooth') }),
        add, [padJoin],
        line('Missing a driver? Choose {here} and pick their gamepad.', { here: bold('Add a player here') }));
      art.replaceWith(padArt);
      tip.after(padCount);
      const connect = connectButton(M);
      if (connect) connect.addEventListener('click', () => tally.did('controllers'));
      return [pick, guide, footer(connect, invite || leave)].filter(Boolean);
    }
    if (tab === 'pair') {
      const paired = A.input.phones?.ids().length, either = canBeController();
      const pair = home && (paired || A.canPair()) && button(paired || either ? 'Phone controllers' : 'Pair a phone', () => { tally.did('pair'); M.open(paired || either ? 'phoneOptions' : 'pair'); }, 'go');
      const guide = paired ? panel('Phone connected',
        ['Watch the race here. Steer with your phone.'],
        // Only the main menu has Phone controllers, so a paused race doesn't send anyone looking for it.
        home && line('To stop, open {phones} and choose {disconnect}.', { phones: phones(), disconnect: bold(paired === 1 ? 'Disconnect phone' : 'Disconnect phones') }))
        : panel('Steer with a phone',
          ['Connect both devices to the internet.'],
          pair && !either ? line('Choose {pair} here.', { pair: bold('Pair a phone') })
            : line('On the screen you’ll watch, go to the main menu and open {options} → {phones}.', { options: bold('Options'), phones: phones() }),
          line('Scan the {code} with the phone you’ll steer with.', { code: code() }),
          [either ? 'Watch that screen. Steer, accelerate, and use items on the phone.' : 'Watch this screen. Steer, accelerate, and use items on the phone.']);
      return [pick, guide, footer(pair || leave)];
    }
    // A guest's kart goes to a TV, computer, or tablet that shows the code. A phone keeps its own screen.
    const guide = panel('Invite friends', add,
      line(['phone','handheld'].includes(roomKind()) ? 'Together? Have friends scan the {code} with their phones. Everyone races on their own screen.'
        : 'Together? Have friends scan the {code} with their phones. Up to four karts fit on this screen.', { code: code() }),
      P.form === 'tv' ? line('Apart? Have them enter the four-letter code in {join}.', { join: bold('Join a race') })
        : line('Apart? Send the {link}, or have them enter the four-letter code in {join}.', { link: bold(t('race link')), join: bold('Join a race') }),
      P.has('display.controller') && !away() ? line('Sharing a TV? Start with {tv}, then add players.', { tv: bold('Play on TV') })
        : line('Wrong screen? Open {players}, then {change}.', { players: bold('Players'), change: bold('Change screen') }));
    tip.after(h('p', { class:'tv-status' }, 'Up to eight can race. Everyone needs internet.'));
    return [pick, guide, footer(invite && A.canPair() && button('Join a race', () => { tally.did('join'); A.goOnline({ go:'join' }); }), invite || leave)];
  }

  function draw() {
    wasAway = away();
    const tab = together ? P.multiplayerRestricted ? 'pads' : params.tab || 'friends' : params.tab || (ready ? 'ready' : first);
    if (!waiting) tally.tab(tab);
    if (waiting) {
      content.replaceChildren(h('div', { class:'panel tv-preview', role:'status' }, art, h('h2', {}, 'Moving to TV…'),
        button('Cancel', done, '', true)));
    } else content.replaceChildren(...(together ? playTogether() : tab === 'ready' && ready ? connected() : instructions(tab)));
    el.scrollTop = 0;
    if (el.isConnected && !el.contains(M.focusEl)) M.focus(content.querySelector('[data-default]'), false);
  }

  draw();
  const offDisplay = P.on('display', onDisplay);
  const offHeld = M._onHeld(() => {
    if (together) { if (padArt.isConnected) showPads(); return; }
    if (gamepad !== hasPad() && el.isConnected) {
      gamepad = hasPad();
      if (waiting === 'gamepad' && !gamepad) giveUp();
      else if (ready && !waiting) draw();
    }
  });
  if (together && canInvite && !A.canPair()) A.checkOnline().then(() => {
    if (el.isConnected && !waiting && params.tab !== 'pads' && A.canPair()) draw();
  });
  return { el, onClose() {
    clearTimeout(timer);
    if (waiting) { tvCalledOff(); P.display.use('device'); }
    offDisplay(); offHeld(); tally.close();
  } };
}
