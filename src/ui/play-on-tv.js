/* Mirroring is a system choice. Only a real display.changed from a capable app can offer
   separate controls. A browser never has to guess whether the player connected a TV. */
import P from '../platform/platform.js';
import { startFriends } from '../platform/go.js';
import { h, icon, selected } from './menus.js';

export function tvDevice() {
  if (P.has('externalDisplay') || P.os === 'ios' || P.os === 'ipados') {
    return P.form === 'tablet' || P.os === 'ipados' || (!P.native && /iPad|Macintosh/.test(navigator.userAgent)) ? 'iPad' : 'iPhone';
  }
  if (P.os === 'macos' || (!P.native && /Mac/.test(navigator.platform))) return 'Mac';
  return null;
}

const bold = (...kids) => h('strong', {}, kids);
const mirror = () => bold(icon('mirror'), ' Screen Mirroring');

function steps(tab, device, app) {
  const mac = device === 'Mac', phone = device === 'iPhone', pad = device === 'iPad';
  if (tab === 'help' && !device) return ['TV help',
    ['No picture? Select the matching ', bold('HDMI input'), ' on the TV and check both ends of the cable.'],
    ['Seeing a desktop? Move the game window to the TV. Click the game to use the keyboard.'],
    ['Slow response? Try ', bold('Game Mode'), ' on your TV.']];
  if (tab === 'help' && P.display.external) return ['TV help',
    P.display.using === 'device' && ['Choose ', bold('Keep mirroring'), ' to watch both screens and play as usual.'],
    P.has('display.controller') && (P.display.using === 'device' || P.display.handset) &&
      ['Using this ', device, ' as a controller? Use the arrows and ', bold('OK'), ' to choose a race.'],
    P.display.handset && ['Slide to steer. Hold ', bold('GO'), ' to drive, pull down to brake, and tap your item to use it.'],
    P.display.using === 'external' && ['Want the game back on your ', device, '? Tap ', bold('Play here'), '. Your TV may still show your screen.'],
    !P.display.handset && ['TV a beat behind? Try ', bold('Game Mode'), ' on your TV or connect with HDMI.'],
    ['To disconnect, open ', bold('Control Center'), ' → ', mirror(), ' → ', bold('Stop Mirroring'), ', or unplug the cable.']];
  if (tab === 'help') return ['TV help',
    !mac && ['Missing ', mirror(), '? In Control Center, tap ', bold('+'), ', then ', bold('Add a Control'), '.'],
    ['No TV listed? Wake it up and check the Wi-Fi. On Apple TV, open ', bold('Settings'), ' → ', bold('AirPlay and Apple Home'), ' and check AirPlay and Allow Access.'],
    ['TV a beat behind? Watch your own screen while mirroring, try ', bold('Game Mode'), ' on the TV, or use HDMI.'],
    ['To disconnect, open ', bold('Control Center'), ' → ', mirror(), ' → ', bold(mac ? 'Stop' : 'Stop Mirroring'), ', or unplug the cable.']];
  if (tab === 'controllers') return ['Drive on the TV',
    ['Pair a gamepad with ', bold('the device running the game'), ', then press a button.'],
    !P.multiplayerRestricted && (app.canPair()
      ? app.input.phones?.ids().length
        ? ['To disconnect a paired phone, choose ', bold('Phone controllers'), '.']
        : ['For one driver, choose ', bold('Pair a phone'), ' and scan with another phone.']
      : ['Want to use another phone? Connect both devices to the internet for ', bold('Pair a phone'), '.']),
    !P.multiplayerRestricted && ['In Quick Race or Grand Prix, choose ', bold('Add players'), '. Friends can join with gamepads or scan the code online.'],
    !P.multiplayerRestricted && ['Wrong screen? In ', bold('Players'), ', pick ', bold('Change screen'), '. Four karts fit on one TV.']];
  if (tab === 'hdmi') return ['Connect a cable',
    ['Connect your ', device || 'device', ' directly to the ', bold('TV'), ' with an HDMI cable. You may need a video adapter.'],
    ['On the TV remote, press ', bold('Input'), ' or ', bold('Source'), '. Choose the HDMI port you plugged into.'],
    mac ? ['If you see an empty desktop, drag the game window onto the TV. Click the game and drive with your keys or a controller.']
      : pad ? ['Seeing a second desktop? Open the game’s window menu and choose ', bold('Move to Display'), ' to play there with a gamepad.']
      : ['If the game appears on both screens, play as usual. Turn your device sideways for a wider view.'],
    ['No picture? Check that your ', device || 'device', ' and adapter support video output.']];
  return [mac ? 'Share your Mac' : 'Mirror your ' + device,
    ['Put your ', device, ' and Apple TV or AirPlay TV on the ', bold('same Wi-Fi'), '.'],
    mac ? ['Click ', bold(icon('controlCenter'), ' Control Center'), ' in the menu bar at the top right.']
      : ['Open ', bold('Control Center'), '. Swipe down from the top right.', phone && ' With a Home button, swipe up from the bottom.'],
    [mac ? 'Click ' : 'Tap ', mirror(), ' and choose your TV. If the TV shows a code, enter it on your ', device, '.'],
    mac ? ['Share the game window or mirror your screen. If you extend the desktop, drag the game onto the TV.']
      : ['Turn your ', device, ' sideways. Drive as usual', P.has('display.controller') && ' or choose a controller', '.']];
}

export function tvGuide(M, params) {
  const A = M.app, device = tvDevice(), first = device ? 'airplay' : 'hdmi';
  const attached = () => P.has('externalDisplay') && !!P.display.external;
  const away = () => P.display.using === 'external';
  const hasPad = () => A.input.pads().length > 0;
  const title = M.header('Play on TV'), content = h('div', { class: 'tv-content' });
  const el = h('div', {}, title, content);
  const art = h('div', { class: 'tv-art', 'aria-hidden': true }, h('div', { class: 'tv-picture' }, h('span', { class: 'tv-handset' })));
  const tip = h('p', { role: 'status', class: 'tv-status' });
  let ready = attached(), gamepad = hasPad(), timer, waiting = false;
  const home = (!A.session || A.attract) && !A.online?.room && M.stack.every(s => ['main','howto','options'].includes(s.name));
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
    draw();
    // Older apps silently abandon an unanswered request after five seconds.
    timer = setTimeout(() => { P.display.use('device'); failure(); }, 6000);
    P.display.use('external', pad);
  };
  const onDisplay = data => {
    if (waiting && away()) {
      const friends = waiting === 'friends';
      // Until the first button press, hints and disconnect handling still need to know who is driving.
      A.input.lastDevice = waiting === 'gamepad' ? (A.input.pads()[0] || A.input.lastDevice) : 'touch';
      waiting = false;
      clearTimeout(timer);
      // Create the room only once the host is a TV. Scanning a phone's QR puts guests on their own screens.
      return friends ? startFriends(M) : done();
    }
    const changed = ready !== attached();
    ready = attached();
    if (changed) params.tab = null;
    if (waiting && (data.failed || !ready)) return failure();
    if (changed || away() !== wasAway) { tip.textContent = ''; draw(); }
  };
  let wasAway = away();
  const button = (label, fn, cls = '', def = false) => M.btn(label, fn, { cls, def });
  const choice = (name, label, sub, fn, cls, def) => M.btn(label, fn, { icon: icon(name), cls: 'tv-choice ' + cls, sub, def });
  const footer = (...buttons) => h('div', { class: 'tv-actions' }, buttons);
  const help = () => switchTo('help');
  const more = () => switchTo('controllers');
  const share = () => ready && !away() && P.has('display.controller') ? use(false, true) : startFriends(M);

  function connected() {
    const here = () => { P.display.use('device'); done(); };
    // Never offer a handoff that would leave a split-screen driver without their assigned input.
    const race = A.attract ? null : A.session;
    const handset = P.has('display.controller') && (!race || race.touch);
    const pad = gamepad && (!race || !A.input.assign.includes('touch'));
    const drive = handset
      ? choice(device === 'iPad' ? 'tablet' : 'phone', 'Use ' + device + ' as controller', 'Watch the race on TV. Steer and use items here.', () => use(false), 'go', true)
      : pad
        ? choice('pad', 'Use gamepad', 'Put the race on TV and drive with your gamepad.', () => use(true), 'go', true)
        : choice('pad', 'Controller setup', race ? 'Check the controls for each driver.' : 'Connect a gamepad for a full TV view.', more, 'go');
    const friends = canInvite
      ? choice('people', 'With friends', !away() && handset ? 'Start a Quick Race on TV for up to four players.' : 'Start a Quick Race and add players.', share, 'c3')
      : choice('pad', 'Controls', 'See how to play together on one TV.', more, 'c3');
    const choices = h('div', { class: 'tv-choices' },
      away() ? choice('tv', 'Keep playing on TV', 'Return to the game.', done, 'go', true)
        : choice('mirror', 'Keep mirroring', 'Play on both screens with your usual controls.', done, 'c1', !handset && !pad),
      away() ? choice(device === 'iPad' ? 'tablet' : 'phone', 'Play here', 'Bring the game back. AirPlay may still mirror your screen.', here, 'c1') : drive,
      !away() && handset && pad ? choice('pad', 'Use gamepad', 'Drive with your connected gamepad.', () => use(true), 'c3') : friends);
    return [h('div', { class:'tv-ready' }, h('div', { class:'tv-preview' }, art,
      h('h2', {}, away() ? 'Playing on TV' : 'TV connected'), tip), choices),
      footer(button('Need help?', help), canInvite || (handset && pad && !away()) ? button('Controllers', more) : button('Done', done))];
  }

  function instructions(tab) {
    const tabs = [device && ['airplay', 'AirPlay', 'mirror'], ['hdmi', 'HDMI', 'cable'], ['controllers', 'Controllers', 'pad']].filter(Boolean);
    if (ready) tabs.splice(0, tabs.length, ['ready', 'TV connected', 'tv'], ['controllers', 'Controllers', 'pad']);
    const pick = h('div', { class: 'chips tv-tabs' }, tabs.map(([id, label, symbol]) => {
      const b = h('button', { class:'chip', 'data-f':true, 'data-tab':id, 'data-default':tab === id,
        onclick:() => switchTo(id) }, icon(symbol), label);
      selected(b, tab === id);
      return b;
    }));
    const [name, ...lines] = steps(tab, device, A);
    const list = h('ol', { class:'tv-steps' }, lines.filter(Boolean).map(line => h('li', {}, h('p', {}, line))));
    const panel = h('div', { class:'panel tv-instructions' }, h('div', { class:'tv-preview' }, art, h('h2', {}, name), tip), list);
    const leave = button('Done', done, 'go');
    if (tab === 'help') return [panel, footer(button('Back to setup', () => switchTo(null), '', true), leave)];
    if (tab === 'controllers' && home) {
      const paired = A.input.phones?.ids().length;
      const pair = canInvite && A.canPair() && button(paired ? 'Phone controllers' : 'Pair a phone', () => M.open(paired ? 'phoneOptions' : 'pair'));
      const invite = canInvite && button('Add players', share, 'go');
      return [pick, panel, footer(pair, invite || leave)];
    }
    return [pick, panel, footer(button('Need help?', help), leave)];
  }

  function draw() {
    wasAway = away();
    const tab = params.tab || (ready ? 'ready' : first);
    if (waiting) {
      content.replaceChildren(h('div', { class:'panel tv-preview', role:'status' }, art, h('h2', {}, 'Moving to TV…'),
        button('Cancel', done, '', true)));
    } else content.replaceChildren(...(tab === 'ready' && ready ? connected() : instructions(tab)));
    el.scrollTop = 0;
    if (el.isConnected && !el.contains(M.focusEl)) M.focus(content.querySelector('[data-default]'), false);
  }

  draw();
  const offDisplay = P.on('display', onDisplay);
  const offHeld = M._onHeld(() => {
    if (gamepad !== hasPad() && el.isConnected) {
      gamepad = hasPad();
      if (waiting === 'gamepad' && !gamepad) { P.display.use('device'); failure(); }
      else if (ready && !waiting) draw();
    }
  });
  if (!A.canPair()) A.checkOnline().then(() => {
    if (el.isConnected && params.tab === 'controllers' && A.canPair()) draw();
  });
  return { el, onClose() {
    clearTimeout(timer);
    if (waiting) P.display.use('device');
    offDisplay(); offHeld();
  } };
}
