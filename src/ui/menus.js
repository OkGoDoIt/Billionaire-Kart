import { trackPicture } from '../i18n/thumbnails.js';
import { locale, languages, points, trackInSentence, t as translate, fmtGap } from '../i18n/index.js';
import { showReel } from './reel.js';
import { languageButton, languageRows, translateTree } from '../i18n/dom.js';
import { automaticSpeedUnit } from '../core/units.js';
import { HANDLING } from '../core/steering.js';
/* Menus: every screen outside the race. DOM over the 3D canvas, fully usable
   with keyboard, controller, mouse, or touch through one spatial focus system. */
import { portraitClips, portraitColors } from './portrait-clips.js';
import { RACERS, RACER_BY_ID } from '../content/racers.js';
import { TRACKS, TRACK_BY_ID } from '../content/tracks.js';
import { CUPS, cupTracks } from '../content/cups.js';
import { CLASSES } from '../race/kart.js';
import { DEVICE_LABEL, PAD_ACTIONS, buttonName, describePadBind, defaultPadBindings, applyPadBind, padFamily, rescueKey, gamepads } from '../core/input.js';
import { handheldWord, TouchControls } from './touch.js';
import { ITEMS } from '../race/items.js';
import { itemIcon } from './hud.js';
import { installButton, installPanel, onInstallChange, autoInstall, ROOM_RE } from './install.js';
import { KEY_LAYOUTS, KEY_ACTIONS, keyLabel, bindKey, resetKeys } from '../core/keyboard.js';
import { trialKey } from '../core/save.js';
import { fmtTime, ordinalSuffix } from '../core/util.js';
import { finishScreen } from './results.js';
import { isChallengeId, loadChallenge, challengeLines, verdict } from './challenge.js';
import { track, sharing } from '../core/tally.js';
import { newCode } from '../core/links.js';
import P from '../platform/platform.js';
import { siteOrigin, SITE } from '../core/server.js';
import { primaryInput, hasKeyboard, hasTouchScreen } from '../platform/device.js';
import { canVibrate } from '../platform/haptics.js';
import { hasOnlineData, deleteOnlineData } from '../core/erase.js';
import { namePicker } from './name-picker.js';
import { localChoice, seatName } from '../game/local-names.js';
import { joinScreen, pairScreen, addPhoneScreen } from './join.js';
import { KINDS } from './symbols.js';
import { PLAYER_COLORS } from '../game/who.js';
import { outputRow, detailsRow } from './system-rows.js';
import { newVersionRow } from './new-version.js';
import { soundOutputRow, homeScreenButton, pinTrack, connectButton } from './phone-rows.js';
import { cupNow, keptCup, forgetRoom } from '../game/resume.js';
import { colors } from './players.js';
import { addInput, beginEvent, groupScreen, playerScreen, privateNameScreen, inputScreen, privateRoom, peopleButton, refreshPeople, settingsScreen, chooseMember, roomPeople, cupTitle, multiScreen } from './private.js';
import { tvGuide, tvDevice } from './play-on-tv.js';
import { trialBoards, recordsBoard } from './boards.js';

const STEERING = {
  classic: {
    name: 'Classic', cue: 'Original controls',
    detail: 'The stick starts under your thumb and follows it. Small slides make gentle turns. Hold a hard turn to drift, then lift to ease back to center.',
  },
  smooth: {
    name: 'Smooth', cue: 'Gentler drifts',
    detail: 'Small slides turn sooner than in Classic. Slide almost all the way to start a wider, gentler drift. Straighten up to release the boost.',
  },
  linear: {
    name: 'Linear', cue: 'Choose when to drift',
    detail: 'The stick stays where you first touch. Slide halfway for half a turn or hold the end for a tight turn. Push past the end to start a drift.',
  },
  fixed: {
    name: 'Fixed', cue: 'One starting point',
    detail: 'The center stays where you see it, even when you lift. Touch to either side to turn. Hold near the end for the same gentle drift as Smooth.',
  },
  instant: {
    name: 'Instant', cue: 'Lift to straighten',
    detail: 'Like Classic, but the wheel responds without waiting to see if you’re tapping to use an item. Lift to center the wheel and end a drift immediately.',
  },
  grip: {
    name: 'No drift', cue: 'Hold a tight turn',
    detail: 'Hold the stick all the way over to keep turning without drifting. You give up drift boosts, but you can still boost with items, ramps, and boost pads.',
  },
};

const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k in attrs) { const v = attrs[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
};
export const canBeController = () => P.display.using !== 'external' && (P.form === 'phone' || P.form === 'tablet');
const count = (count, one, many) => translate(count === 1 ? one : many, { count });
const hex = n => '#' + n.toString(16).padStart(6, '0');

/* The Controller panel's pad picture (issue #194): one generic gamepad, drawn
   once. Every physical button is a [data-btn] group in standard-mapping order;
   pressing it adds .lit. Face buttons carry an Xbox letter (.tx) and a
   PlayStation shape (.sh); CSS shows one set per naming family (.fam-ps). */
const PAD_SVG = `<svg class="pad-svg" viewBox="0 0 360 216" role="img" aria-label="Controller diagram">
  <g class="pb" data-btn="6"><rect x="56" y="12" width="58" height="18" rx="9"/><text data-txt="6" x="85" y="25.5">LT</text></g>
  <g class="pb" data-btn="7"><rect x="246" y="12" width="58" height="18" rx="9"/><text data-txt="7" x="275" y="25.5">RT</text></g>
  <g class="pb" data-btn="4"><rect x="56" y="34" width="58" height="17" rx="8.5"/><text data-txt="4" x="85" y="46.5">LB</text></g>
  <g class="pb" data-btn="5"><rect x="246" y="34" width="58" height="17" rx="8.5"/><text data-txt="5" x="275" y="46.5">RB</text></g>
  <path class="pad-body" d="M104 54h152c30 0 46 16 54 44l12 50c5 21-5 38-24 42-15 3-28-4-37-19l-13-22H112l-13 22c-9 15-22 22-37 19-19-4-29-21-24-42l12-50c8-28 24-44 54-44z"/>
  <g class="pb" data-btn="10"><circle cx="106" cy="100" r="18"/><circle class="inner" cx="106" cy="100" r="8"/></g>
  <g class="pb" data-btn="8"><circle cx="150" cy="74" r="8"/></g>
  <g class="pb" data-btn="9"><circle cx="210" cy="74" r="8"/></g>
  <g class="pb" data-btn="16"><circle cx="180" cy="100" r="10"/></g>
  <g class="pb" data-btn="3"><circle cx="264" cy="76" r="15"/><text class="tx" x="264" y="80.5">Y</text><g class="sh"><path d="M264 69.5 270.5 80.5 257.5 80.5Z"/></g></g>
  <g class="pb" data-btn="2"><circle cx="236" cy="104" r="15"/><text class="tx" x="236" y="108.5">X</text><g class="sh"><rect x="230" y="98" width="12" height="12"/></g></g>
  <g class="pb" data-btn="1"><circle cx="292" cy="104" r="15"/><text class="tx" x="292" y="108.5">B</text><g class="sh"><circle cx="292" cy="104" r="6"/></g></g>
  <g class="pb" data-btn="0"><circle cx="264" cy="132" r="15"/><text class="tx" x="264" y="136.5">A</text><g class="sh"><path d="M258.5 126.5 269.5 137.5M269.5 126.5 258.5 137.5"/></g></g>
  <g class="pb" data-btn="11"><circle cx="214" cy="148" r="16"/><circle class="inner" cx="214" cy="148" r="7"/></g>
  <rect class="pad-deco" x="142" y="139" width="15" height="15"/>
  <g class="pb" data-btn="12"><rect x="142" y="122" width="15" height="17" rx="2"/></g>
  <g class="pb" data-btn="13"><rect x="142" y="154" width="15" height="17" rx="2"/></g>
  <g class="pb" data-btn="14"><rect x="125" y="139" width="17" height="15" rx="2"/></g>
  <g class="pb" data-btn="15"><rect x="157" y="139" width="17" height="15" rx="2"/></g>
</svg>`;
function labelPad(diagram, family) {
  diagram.classList.toggle('fam-ps', family === 'ps');
  for (const el of diagram.querySelectorAll('[data-txt]')) el.textContent = buttonName(+el.dataset.txt, family);
  for (const el of diagram.querySelectorAll('.tx'))
    el.textContent = family === 'ps' ? '' : buttonName(+el.closest('[data-btn]').dataset.btn, family);
}

// Use the same picture as the controller editor, with the actual confirm button lit.
export function padPicture(family, confirm) {
  const art = h('span', { class: 'pr-pad-art fam-' + family, 'aria-hidden': 'true', html: PAD_SVG });
  labelPad(art, family);
  art.querySelector(`[data-btn="${confirm}"]`)?.classList.add('lit');
  return art;
}
const STEER_CHOICES = [['stick', 'Left stick'], ['both', 'Stick + D-pad'], ['dpad', 'D-pad']];
/** Mirroring and handset control both keep the player's touch settings. */
const touchHere = () => P.display.touchAvailable && (P.native ? hasTouchScreen() : matchMedia('(pointer: coarse)').matches);
/* Cup art: a gold, silver, or bronze trophy for a podium finish, and a three-star rating. */
const trophyImg = rank => rank >= 1 && rank <= 3 ? h('img', { class: 'trophy', src: `assets/ui/trophy-${['gold', 'silver', 'bronze'][rank - 1]}.webp`, alt: '' }) : null;
const starRow = n => h('span', { class: 'star-row', role: 'img', 'aria-label': translate('{count} of 3 stars', { count: n }) }, [0, 1, 2].map(i => h('img', { class: i < n ? '' : 'off', src: 'assets/ui/star.webp', alt: '' })));
const LEVELS = [['easy', 'KartGPT Mini', 'Rivals cruise, sit on their items, and stay on the main road.'], ['normal', 'KartGPT Pro', 'Rivals race hard, use their items well, and know a shortcut or two.'], ['hard', 'KartGPT AGI', 'Rivals drive the perfect line, take every shortcut, and fire items the moment they land.']];
const CC_LIST = [50, 100, 150, 200];
// One set of line icons for mode buttons and section headings. All labels remain text.
const icons = {
  play: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM10 9l5 3-5 3Z',
  mirror: 'M6 16H4q-2 0-2-2V5q0-2 2-2h12q2 0 2 2v1M9 9h11q2 0 2 2v8q0 2-2 2H9q-2 0-2-2v-8q0-2 2-2Z',
  cast: 'M2 9V5q0-2 2-2h16q2 0 2 2v13q0 2-2 2h-6M2 12a9 9 0 0 1 9 9M2 16a5 5 0 0 1 5 5M2 20h.1',
  cable: 'M5 3h14v7l-4 4H9l-4-4ZM9 7h6M10 14v4h4v-4m-2 4v4',
  controlCenter: 'M5 3h14a3.5 3.5 0 0 1 0 7H5a3.5 3.5 0 0 1 0-7Zm0 11h14a3.5 3.5 0 0 1 0 7H5a3.5 3.5 0 0 1 0-7ZM6 6.5h.1m11.8 11h.1',
  trophy: 'M6 3h12v5c0 5-3 7-6 7S6 13 6 8ZM6 5H2c0 5 2 7 5 7m11-7h4c0 5-2 7-5 7m-5 3v5m-5 1h10',
  flag: 'M4 21V4m0 1c6-5 9 4 16-1v10c-7 5-10-4-16 1',
  clock: 'M12 6a8 8 0 1 1 0 16 8 8 0 1 1 0-16ZM9 2h6m-3 0v4m6 2 2-2m-8 8 3-4',
  globe: 'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20ZM2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z',
  track: 'M5 5h12a4 4 0 0 1 0 8H7a3 3 0 0 0 0 6h12M5 3v4m14 10v4',
  qr: 'M3 3h6v6H3ZM15 3h6v6h-6ZM3 15h6v6H3ZM15 15h2v2h-2ZM21 15v1m0 4v1h-2m-4 0h-1',
  people: 'M10 4a4 4 0 1 1 0 8 4 4 0 1 1 0-8ZM2 20a8 6 0 0 1 16 0M17 5q5 3 0 6m2 4q3 1 3 5',
  speed: 'M3 18a10 10 0 1 1 18 0M12 15l5-6M6 12l1 1m4-6v1m1 6a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  cpu: 'M5 7h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V9q0-2 2-2ZM12 7V3m-1 0h2M8 12v3m8-3v3',
  sound: 'M3 9h4l6-5v16l-6-5H3ZM17 9q3 3 0 6m3-9q5 6 0 12',
  phone: 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2Zm3 16.5h2',
  tablet: 'M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3Zm5 12.5h4',
  tv: 'M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm3 13-3 4m13-4 3 4',
  display: 'M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm8 13v4m-4 0h8',
  edit: 'M4 16L16 4l4 4L8 20H4v-4ZM13 7l4 4',
  touch: 'M4 10a6 6 0 1 1 11-3M8 13V7a2 2 0 0 1 4 0v4l6 1q3 1 2 5l-1 5H9l-6-7q-1-4 3-3l2 2',
  watch: 'M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 0-6 0a3 3 0 1 0 6 0',
  pad: 'M8 6h8q4 0 5 5l1 6q0 4-4 1l-3-3H9l-3 3q-4 3-4-1l1-6q1-5 5-5ZM6 11h4M8 9v4m7-1h.1m2.8-2h.1',
  keyboard: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M9 15h6',
  remove: 'M5 12h14',
  wheel: 'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20ZM3 10q9-3 18 0M3 13q7 0 7 8m4 0q0-8 7-8M12 12v1',
  info: 'M12 2a10 10 0 1 1 0 20 10 10 0 1 1 0-20ZM12 7v.2M11 11h1v6m-1 0h2',
};
export const icon = id => h('span', { class: 'menu-icon', html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[id]}"/></svg>` });
export const sectionTitle = (id, label) => h('h3', { class: 'section-title' }, icon(id), label);
export function selected(button, on) {
  button.classList.toggle('sel', on);
  button.setAttribute('aria-pressed', String(on));
}

// Keep each label at full size unless a line still overflows after wrapping.
// A centered word can overhang both edges, so measure its full line width.
function fitMenuLabels(el, selector) {
  if (locale === 'en') return;
  const layout = () => {
    const labels = [...el.querySelectorAll(selector)];
    for (const label of labels) label.style.fontSize = '';
    const line = document.createRange();
    const sizes = labels.map(label => {
      const width = label.getBoundingClientRect().width;
      if (!width) return;
      line.selectNodeContents(label);
      const textWidth = line.getBoundingClientRect().width;
      if (textWidth > width) return parseFloat(getComputedStyle(label).fontSize) * (width - 2) / textWidth;
    });
    labels.forEach((label, i) => { if (sizes[i]) label.style.fontSize = sizes[i] + 'px'; });
  };
  if (document.fonts.status === 'loading') document.fonts.ready.then(() => { if (el.isConnected) layout(); });
  return layout;
}

// Shared by How to play and Change controls. Read the current settings each time
// so swapping thumbs or remapping a button updates both guides.
export function touchDiagram(app, preview = false) {
  const S = app.save.settings;
  const tilt = app.flow?.quick ? app.input.tilt.enabled : S.tilt;
  const whole = [tilt && 'Tilt to steer', app.flickChosen() && 'Flick off a ramp to trick'].filter(Boolean);
  const steer = ['Slide to steer', 'Tap to use an item'];
  const pedal = [S.autoGo ? 'Auto gas' : 'Hold to accelerate', 'Pull down to brake and hold to reverse', 'Flick up to use an item'];
  const half = (who, lines) => h('span', { class: 'pd-half' }, h('b', {}, who), lines.map(l => h('span', {}, l)),
    preview && h('span', {class:'pr-thumb', 'aria-hidden':'true'}, lines === steer
      ? h('span', {class:'tc-stick'}, h('span', {class:'tc-knob'}))
      : h('span', {class:'tc-foot'}, h('span', {}, S.autoGo ? 'Auto' : 'Go'))));
  return h('span', { class: 'pad-diagram' },
    half('Left thumb', S.gasLeft ? pedal : steer), half('Right thumb', S.gasLeft ? steer : pedal),
    whole.length > 0 && h('span', { class: 'pd-whole' }, h('b', {}, handheldWord() === 'tablet' ? 'Whole tablet' : 'Whole phone'), whole.map(line => h('span', {}, line))));
}
export function padGuide(input, index) {
  const pads = gamepads(), gp = index == null ? pads.find(Boolean) : pads[index];
  const family = padFamily(gp?.id, gp?.index), B = input.padBinds;
  const button = a => describePadBind(B, a, family);
  const pedal = (a, idx, trigger) => input.pedals[a].includes(idx) && !B[a].includes(idx)
    ? translate('{key} or {other}', { key: translate(button(a)), other: index == null ? trigger : translate(buttonName(idx, family)) }) : button(a);
  return {
    family, confirm: button('accelerate'),
    // The fallback uses Xbox button names even on an unidentified pad.
    name: { ps: 'PlayStation', nin: 'Nintendo', deck: 'Steam Deck' }[family] ||
      (/xbox|xinput|045e:/i.test(gp?.id) ? 'Xbox' : 'Controller'),
    steer: input.padSteer === 'dpad' ? 'D-pad' : input.padSteer === 'stick' ? 'Left stick' : 'Left stick or D-pad',
    gas: pedal('accelerate', 7, translate('right trigger')), brake: pedal('brake', 6, translate('left trigger')),
    drift: button('drift'), item: button('item'), rear: button('rear'), rescue: button('rescue'), pause: button('pause'),
  };
}
export function engineCard(cc, onclick, description = null) {
  return h('button', { class: 'card cc', 'data-f': true, 'data-cc': cc, onclick },
    h('div', { class: 'cc-n' }, CLASSES[cc].label),
    h('div', { class: 'cc-l' }, CLASSES[cc].name),
    description && h('div', { class: 'cc-d' }, description),
    h('span', { class: 'gears', 'aria-hidden': 'true' }, CC_LIST.map(n => h('i', { class: n <= cc ? 'lit' : '' }))));
}
const STAT_LABELS = [['speed', 'Speed'], ['accel', 'Acceleration'], ['handling', 'Handling'], ['weight', 'Weight']];

/* The results screen's record callouts, as saved (App._finishRace): with several players racing, each names who set it.
   One player's new best time covers their best lap too. */
function recordBadges(records, called) {
  if (!records || !(records.newBestRace || records.newBestLap)) return null;
  const by = (p, solo, shared) => records.players > 1 && p != null ? translate(shared, { name: called(p) || `P${p + 1}` }) : translate(solo);
  const lap = records.newBestLap && !(records.newBestRace && records.lapBy === records.raceBy);
  return h('div', { class: 'badges' }, records.newBestRace && h('div', { class: 'badge' }, by(records.raceBy, 'New best time', 'New best time by {name}')), lap && h('div', { class: 'badge' }, by(records.lapBy, 'New best lap', 'New best lap by {name}')));
}

/* Where an arrow goes, on every screen: from `from` to one of the other buttons in `all`, or null to stay put.
   Left and right stay in the row: only a button beside this one, never one above or below it.
   Up and down go to the nearest row straight above or below, and in it to the button nearest the middle; only where
   nothing is straight that way, to one off to the side. A button on a card (your name on the Online card, your racer in
   a room) is straight above or below everything the card is, so no card on the way is passed over.
   Two boxes are in one row (or one column) when they share at least a quarter of the smaller one's height (or width). */
const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };
const shared = (a, b, c, d) => Math.min(b, d) - Math.max(a, c) >= Math.min(b - a, d - c) / 4;
const inRow = (a, b) => shared(a.top, a.bottom, b.top, b.bottom), inColumn = (a, b) => shared(a.left, a.right, b.left, b.right);
export function nextFocus(from, all, dir) {
  const ahead = dir === 'right' || dir === 'down' ? 1 : -1, r = from.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
  const nearest = (list, far) => list.reduce((a, b) => (!a || far(b) < far(a) - 1 ? b : a), null);   // of two as near, the first
  const boxes = all.filter(e => e !== from).map(e => ({ e, q: e.getBoundingClientRect() }));
  if (dir === 'left' || dir === 'right') {
    const along = ({ q }) => ((q.left + q.right) / 2 - cx) * ahead;
    return nearest(boxes.filter(b => inRow(r, b.q) && along(b) >= 4), along)?.e || null;
  }
  const that = boxes.filter(({ q }) => !inRow(r, q) && ((q.top + q.bottom) / 2 - cy) * ahead >= 4);
  const straight = that.filter(({ e, q }) => { const card = e.closest('.panel, .join-slot'); return inColumn(r, card && !card.contains(from) ? card.getBoundingClientRect() : q); });
  const way = straight.length ? straight : that, row = nearest(way, ({ q }) => (ahead > 0 ? q.top - r.bottom : r.top - q.bottom));
  return row && nearest(way.filter(b => inRow(row.q, b.q)), ({ q }) => Math.max(0, q.left - cx, cx - q.right)).e;
}

const WALL_MS = 400, SWIPE_MS = 260;   // presses that come closer together than this are one swipe over a phone

export class Menus {
  constructor(app) {
    this.app = app; this.layer = h('div', { class: 'menu-layer' }); app.ui.appendChild(this.layer);
    // a TV's sizes, also for a phone's game while it plays on one (Play on TV)
    const onTv = () => this.layer.classList.toggle('tv', P.form === 'tv' || P.display.using === 'external');
    onTv(); P.on('display', onTv);
    // A tap already has pressed feedback. Bring the focus outline back on the first key or pad action.
    this.layer.classList.toggle('tapping', primaryInput() === 'touch');
    this.layer.addEventListener('pointerdown', e => this.layer.classList.toggle('tapping', e.pointerType === 'touch'));
    this.layer.addEventListener('keydown', () => this.layer.classList.remove('tapping'));
    this.stack = []; this.screen = null; this.focusEl = null;
    this.layer.addEventListener('focusin', e => {
      const target = e.target.closest('[data-f], button');
      if (target && this.screen?.el.contains(target)) this.focus(target, false);
    });
    // the ring goes to what was tapped: Safari does not focus a button for a tap, as other browsers do, and the ring stayed on the first one, which then looked like the choice
    this.layer.addEventListener('click', e => { const t = e.isTrusted && e.target.closest?.('[data-f]'); if (t && this.screen?.el.contains(t)) this.focus(t, false); }, true);
    this.layer.addEventListener('pointermove', e => { const t = e.target.closest?.('[data-f]'); if (t && t !== this.focusEl && e.pointerType === 'mouse' && !t.hasAttribute('data-nohover')) this.focus(t, false); });
    // inside an app, a touch player feels every choice once as the finger lifts, and a way back (the Back button, or a
    // button marked data-back) as Back and nothing else; a browser sends nothing (src/platform/haptics.js)
    this.layer.addEventListener('click', e => { const b = e.target.closest?.('button'); if (b && !b.disabled) app.haptics?.ui(b.matches('.back, [data-back]') ? 'uiBack' : 'uiConfirm'); }, true);
    // screens that frame the 3D scene (racer select, podium) re-measure when the layout changes
    app.gfx.resizeHooks.add(() => requestAnimationFrame(() => this.screen?.onLayout?.()));
  }

  get visible() { return !!this.screen; }

  /* ---------- screen plumbing ---------- */
  open(name, params = {}, { replace = false } = {}) {
    if (this.screen && !replace) {
      // Back to this screen puts the focus where it was (the button that opened the next one), for every input alike
      // (never moved, the ring still marks the screen's own first choice, which may be another by then: a room's Start)
      const spec = this.screen.spec, at = this.focusEl === this.screen.first ? -1 : [...this.screen.el.querySelectorAll('[data-f]')].indexOf(this.focusEl);
      // While a picker is open, connecting a device or changing a name can move Watch or Remove into this slot.
      if (spec.name === 'privatePlayer') spec.focusCommand = this.focusEl?.dataset.command;
      else if (at >= 0) spec.focusAt = at; else delete spec.focusAt;
      this.stack.push(spec);
    }
    this._mount({ name, params });
  }
  back() {
    const cur = this.screen; if (!cur) return;
    if (cur.onBack) { if (cur.onBack() === false) return; }
    const prev = this.stack.pop();
    this.app.audio?.ui('back');
    if (prev) this._mount(prev); else this.close();
  }
  close() { this.cover?.close(); if (this.screen) { this.screen.stopScan?.(); this.screen.el.remove(); this.screen.onClose?.(); } this.screen = null; this.focusEl = null; this.stack.length = 0; }
  reset(name, params = {}) { this.stack.length = 0; this._mount({ name, params }); }
  _mount(spec) {
    // Screen changes in menu-land wear the checker wipe (#92) as a flourish over the
    // change: the checkerboard sweeps in and out while the mount itself stays
    // synchronous — input and anything sampling screen state never wait on an
    // animation. Scene changes are the ones that swap under full cover, via
    // App.transition. Screens over a live race (pause, results) get no wipe.
    const A = this.app;
    if (A.wipe && this.screen && this.screen.spec.name !== spec.name && (!A.session || A.attract) && !document.querySelector('#boot:not(.out)')) A.wipe.through(null, { cover: 200, reveal: 240 });
    const meter = A.meter, began = meter && performance.now();
    this._doMount(spec);
    A.holdBack?.();   // a screen over the pause menu: a browser's Back closes it (src/platform/browser-back.js)
    if (meter) meter.menu = Math.max(meter.menu, performance.now() - began);
  }
  _doMount(spec) {
    this.cover?.close();
    if (this.screen?.spec.name !== spec.name) track('screen', { name: spec.name, from: this.screen?.spec.name });
    P.state(P.native && this.app.services ? this.app.services.state(spec.name) : { screen: spec.name }); P.backHandling(spec.name !== 'title');   // an app hears which screen is up, and for which way of playing (nothing in a browser; a new screen in a flow joins FLOW_SCREENS in src/platform/services.js)
    if (this.screen) { this.screen.el.remove(); this.screen.onClose?.(); }
    if (spec.name === 'pause' || spec.name === 'results') this.app.savePlayers();
    const def = this['s_' + spec.name](spec.params || {});
    def.spec = spec; def.el.classList.add('menu-screen', 'screen-' + spec.name);
    translateTree(def.el);
    this.layer.appendChild(def.el); this.screen = def; this.focusEl = null;
    this.app.online?.near?.mountRequests(def);
    this._scrollHint(def);
    const was = spec.focusCommand ? def.el.querySelector(`[data-f][data-command="${spec.focusCommand}"]`)
      : spec.focusAt != null ? def.el.querySelectorAll('[data-f]')[spec.focusAt] : null;
    delete spec.focusCommand;
    delete spec.focusAt;
    const first = (was && !was.disabled && !was.hidden ? was : null) || def.el.querySelector('[data-f][data-default]') || def.el.querySelector('[data-f]:not(.back):not(:disabled)') || def.el.querySelector('.back');
    def.first = first === was ? null : first;
    if (first) this.focus(first, false);
    def.onOpen?.(); def.onLayout?.();
    if ((spec.name === 'title' || spec.name === 'main') && !spec.params?.still) this.app.raceBehind();
    this.app.showroom?.setShown(!!def.stage);   // the turntable karts appear only on screens that place them
    if (def.onLayout) requestAnimationFrame(() => { if (this.screen === def) def.onLayout(); });   // again once fonts and images have settled the layout
  }
  /* One scroll check for every screen, run where screens mount: while more content sits below the fold,
     the screen wears a fade at its bottom edge; at the end of the scroll, the fade is gone. */
  _scrollHint(def) {
    const sc = def.el;
    // The pause screen's backdrop blur makes even fixed descendants scroll with it.
    const fade = h('div', { class: 'scroll-fade', 'aria-hidden': 'true' });
    sc.after(fade);
    const check = () => {
      // Don't dim the last row when only the menu's bottom padding is offscreen.
      const remaining = sc.scrollHeight - sc.scrollTop - sc.clientHeight;
      sc.classList.toggle('more-below', remaining > 4 + parseFloat(getComputedStyle(sc).paddingBottom));
    };
    check(); requestAnimationFrame(check);
    sc.addEventListener('scroll', check, { passive: true });
    const observer = new ResizeObserver(check);
    observer.observe(sc);
    for (const child of sc.children) observer.observe(child);
    const prevClose = def.onClose;
    def.onClose = () => { observer.disconnect(); fade.remove(); prevClose?.(); };
  }
  focus(el, sound = true) {
    if (this.focusEl === el) return;
    this.focusEl?.classList.remove('focus'); this.focusEl = el;
    if (el) { el.focus({ preventScroll: true }); el.classList.add('focus'); el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); el.dispatchEvent(new CustomEvent('menufocus')); if (sound) this.app.audio?.ui('move'); }
  }
  /** Input from keyboard or controller. Afterwards `felt` says what it came to, for a player who works these menus from a
      phone and looks elsewhere (src/platform/haptics.js): 'uiMove', 'uiEdge' where there was nothing to move to or to
      choose, or null. OK and Back are felt as the buttons they press. */
  handle(action, device) {
    this.felt = ['up', 'down', 'left', 'right'].includes(action) ? 'uiMove' : null;
    const handled = this._handle(action, device), wall = this.wall, now = performance.now();
    this.wall = this.felt === 'uiEdge' ? { action, at: now } : null;
    if (this.wall && wall?.action === action && now - wall.at < WALL_MS) this.felt = null;   // a long swipe hits the end of a list once
    return handled;
  }
  _handle(action, device) {
    const s = this.screen; if (!s) return false;
    this.layer.classList.remove('tapping');
    if (this.cover?.handle) return this.cover.handle(action);
    if (this.cover) { if (['confirm', 'back', 'pause'].includes(action)) this.cover.close(); return true; }
    // Confirming a nearby request with an unassigned pad must not add a racer.
    const replying = action === 'confirm' && this.focusEl?.closest('.near-requests');
    if (!replying && s.onAction && s.onAction(action, device) === true) return true;
    if (action === 'back' || action === 'pause') {
      if (s.leaveBy) { if (action === 'back') this._leaveBy(s.leaveBy); return true; }
      this.back(); if (this.screen !== s) this.app.haptics?.ui('uiBack');   // (a phone's Back gesture; a pressed Back button is felt in the constructor's click listener)
      return true;
    }
    if (action === 'confirm') { if (!this.focusEl) this.felt = 'uiEdge'; else { this.app.audio?.ui('select'); this.keyClick = true; try { this.focusEl.click(); } finally { this.keyClick = false; } } return true; }
    if (['up', 'down', 'left', 'right'].includes(action)) { this._move(action, device); return true; }
    return false;
  }
  /** Back on a screen of results, which nothing lies behind (def.leaveBy: { button, ask }). It is answered only in the
      apps where Back is the device's own button, the way out of every screen (P.systemBack): it presses the button that
      leaves, or with `ask` only moves the ring there, so one press never loses a cup or a room. Elsewhere it does
      nothing there, and neither does the pause button anywhere. */
  _leaveBy({ button, ask }) {
    if (!P.systemBack || this.app.wipe?.active) return;
    if (ask) return this.focus(button);
    this.app.audio?.ui('back'); button.click();
  }
  _move(dir, device = '') {
    const all = [...this.screen.el.querySelectorAll('[data-f]')].filter(e => e.offsetParent !== null && !e.disabled && !e.closest('[inert]'));
    if (!all.length) { this.felt = 'uiEdge'; return; }
    if (!this.focusEl || !all.includes(this.focusEl)) return this.focus(all[0]);
    // value controls respond to left/right themselves
    if ((dir === 'left' || dir === 'right') && this.focusEl.hasAttribute('data-adjust') && getComputedStyle(this.focusEl.parentElement).display !== 'grid') {
      // one swipe over the phone changes a value once, however far it goes
      const now = performance.now(), swiped = device === 'touch' || device.startsWith('phone'), again = swiped && this.adjusted?.dir === dir && now - this.adjusted.at < SWIPE_MS;
      if (swiped) this.adjusted = { dir, at: now };
      if (again) this.felt = null; else this.focusEl.dispatchEvent(new CustomEvent('adjust', { detail: dir === 'right' ? 1 : -1 }));
      return;
    }
    const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0, from = this.focusEl, r = from.getBoundingClientRect();
    // straight back the way the ring just came: to the button it came from
    const was = this.lastMove?.to === from && this.lastMove.dir === OPPOSITE[dir] && all.includes(this.lastMove.from) ? this.lastMove.from : null;
    const best = was || nextFocus(from, all, dir);
    if (dy && this._scrollFor(dy, r, best)) return;
    if (!best) this.felt = 'uiEdge'; else { this.focus(best); this.lastMove = { from, to: best, dir }; }
  }
  /* Up and down read a list that has nothing to focus in it (Records, How to play, the results, the Rich List) with
     a controller, a D-pad, or the keys: a list with more rows that way scrolls before the focus moves past it, then the
     screen itself scrolls where there is nothing left to move to, or where the move would jump more than a screenful.
     Down scrolls only a list below the focus. Up scrolls any list read down from, on purpose: these lists sit below
     the controls that open them (the Records and Rich List chips), so Up reads back to the first row before the focus
     leaves, and a list is never left scrolled where no press could bring it back. Back (B) leaves at once. */
  _scrollFor(dy, from, best) {
    const sc = this.screen.el, more = e => dy > 0 ? e.scrollTop + e.clientHeight < e.scrollHeight - 1 : e.scrollTop > 0;
    const step = e => this._scrollBy(e, dy * Math.max(40, Math.round(e.clientHeight * 0.6)));
    const to = best?.getBoundingClientRect();
    for (const e of sc.querySelectorAll('*')) {
      if (e.scrollHeight <= e.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(e).overflowY) || !more(e)) continue;
      if ([...e.querySelectorAll('[data-f]')].some(f => f.offsetParent !== null)) continue;   // its rows take the focus themselves
      const q = e.getBoundingClientRect();
      if (dy > 0 ? q.bottom > from.bottom && (!to || to.top >= q.bottom - 1) : !to || to.bottom <= q.top + 1) { step(e); return true; }
    }
    if (!more(sc)) return false;
    if (!to) { step(sc); return true; }
    const view = sc.getBoundingClientRect(), need = dy > 0 ? to.bottom - view.bottom : view.top - to.top;
    if (need > sc.clientHeight * 0.85) { step(sc); return true; }
    return false;
  }
  _scrollBy(e, top) { e.scrollBy({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  btn(label, onClick, { cls = '', def = false, sub = null, icon = null, back = false, command = null } = {}) {   // back: it only leaves what is open (Back, Cancel, Done)
    return h('button', { class: 'btn ' + cls, 'data-f': true, 'data-default': def, 'data-back': back, 'data-command': command, onclick: () => onClick() }, icon && h('span', { class: 'btn-ico' }, icon), h('span', { class: 'btn-label' }, label), sub && h('span', { class: 'btn-sub' }, sub));
  }
  header(title, sub) { return h('header', { class: 'menu-head' }, h('button', { class: 'back', 'data-f': true, 'aria-label': 'Back', onclick: () => this.back(), html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4.5 7.5 12l7.5 7.5" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>' }), h('div', {}, h('h1', {}, title), sub && h('p', {}, sub))); }

  /** Pairing keeps the menu heading. Results have their own title inside a panel. */
  showQr(svg, code = null) {
    this.cover?.close();
    const at = this.focusEl, screen = this.screen.el;
    const title = !code && screen.querySelector('h1')?.textContent;
    const el = h('button', { class: 'qr-big', 'data-back': true, 'aria-label': 'Close', onclick: () => cover.close() },
      title && h('span', { class: 'qr-big-title' }, title),
      h('span', { class: 'qr-big-img', html: svg }),
      code ? h('span', { class: 'qr-big-code' }, code) : h('span', { class: 'qr-big-say' }, 'Point your phone’s camera at the code.'));
    const cover = this.cover = { close: () => { this.cover = null; el.remove(); if (at?.isConnected) at.focus({ preventScroll: true }); this.app.audio?.ui('back'); } };
    (code ? screen : this.layer).appendChild(el); el.focus({ preventScroll: true }); this.app.audio?.ui('select');
  }
  /** A Share button for a result. The words, the link, and the card are made as soon as the screen opens, so the tap
      itself can open the share sheet (Safari only allows that inside the tap). With the race server there, what is
      shared is one link whose preview is the card (see ui/share.js). */
  shareButtons(result, guided = false, reel = null) {
    const A = this.app, ios = P.os === 'ios' || P.os === 'ipados';
    // a TV and a Steam Deck send nothing themselves: the link goes to a phone. With no server there is no link
    const byCode = P.form === 'tv' || P.form === 'handheld';
    const base = (guided && !byCode) || A.onlineState === 'ok' || A.onlineState === 'old' ? siteOrigin() : null;
    if (byCode && !base) return [];
    const reply = result.moment?.target != null && !!base && !byCode;
    // A reply also promises a playable target. The native sheet already
    // checks the upload and falls back to the picture itself.
    const confirmLink = guided || (reply && !P.has('share'));
    // a preparation that failed is tried again by the next tap, which says Try again for as long as it keeps failing
    let mod = null, p = null, pending = null, failed = false;
    const prepare = () => (pending ||= import('./share.js').then(m => { mod = m; p = m.prepareShare(result, { base }); failed = false; }).catch(() => { pending = null; failed = true; }));
    prepare();
    const SAY = { copied: 'Link copied', saved: P.platform === 'desktop' ? 'Saved to Downloads' : 'Picture saved', photos: ios ? 'Saved to Photos' : 'Picture saved', denied: ios ? 'Allow Photos in Settings' : 'Not saved', preparing: 'One moment…', again: 'Tap again to share', failed: 'Try again', picture: 'Picture copied' };
    const button = (word, act, sends = false) => {
      const guide = sends && confirmLink && !byCode;
      let pictureOnly = false, sheetBlocked = false, chosePicture = false;
      const choice = () => {
        const sheet = !sheetBlocked && navigator.share;
        const online = A.canPair() && navigator.onLine !== false;
        if (!online) pictureOnly = false;  // allow a fresh attempt after reconnecting
        if (online && !pictureOnly && !result.estimated && Number.isFinite(result.time)) {
          if (sheet && (navigator.canShare?.({ url: p?.url || base }) ?? true)) return 'challenge';
          if (navigator.clipboard?.writeText) return 'copy';
        }
        return sheet && navigator.canShare && (!p?.ready || navigator.canShare({ files: [p.ready.file] })) ? 'picture' : 'save';
      };
      const b = this.btn(word, async () => {
        if (b.hasAttribute('aria-busy')) return;
        const label = b.querySelector('.btn-label');
        if (!p) { const retry = failed, ask = prepare(); if (retry) await ask; }
        // A challenge is still a link when the optional analytics code is absent.
        const intent = guide ? choice() : null;
        const timed = intent === 'challenge' || intent === 'copy';
        const code = sends && p?.url && (!guide || timed) ? newCode() : null;
        if (guide) {
          b.setAttribute('aria-busy', 'true');
          if (timed) label.textContent = 'Getting link…';
          else chosePicture = true;
        }
        const how = p ? await act(p, b, code, intent) : failed ? 'failed' : 'preparing';
        if (guide) {
          b.removeAttribute('aria-busy');
          if (how === 'blocked') sheetBlocked = true;
          if (how === 'pictureOnly') {
            pictureOnly = true;
            // A slow upload can still finish. Restore the link if the player
            // hasn't moved on to the picture. Never reopen the sheet for them.
            if (!p.uploaded) p.upload?.then(() => {
              if (b.isConnected && !chosePicture) { pictureOnly = false; b.refresh(); }
            }, () => {});
          }
          b.refresh();
        }
        const unavailable = how === 'pictureOnly' || how === 'blocked';
        const linked = p?.url && (!confirmLink || (timed && !unavailable));
        track('share', { how: how === 'photos' ? 'saved' : unavailable ? 'failed' : how, id: linked ? p.id : undefined, code: (linked && code) || undefined, via: sends && how === 'shared' ? P.sharedWith : undefined, mode: result.mode, track: result.track?.id, cup: result.cup?.id, cc: result.cc, rank: result.rank, racer: result.racer?.id });
        if (SAY[how]) {   // the answer stands in the button for a moment, on two lines if need be; the button and its neighbors keep their size
          clearTimeout(b.t); if (!b.style.width && !b.closest('.finish')) { b.style.width = b.offsetWidth + 'px'; b.style.height = b.offsetHeight + 'px'; } b.classList.add('said'); label.textContent = SAY[how];
          b.t = setTimeout(() => { label.textContent = word; b.classList.remove('said'); b.style.width = b.style.height = ''; b.refresh?.(); }, how === 'preparing' ? 1200 : 2600);
        }
      });
      b.classList.add('share');
      if (sends) b.dataset.command = 'shareResult';
      if (guide) {
        const label = b.querySelector('.btn-label');
        label.setAttribute('aria-live', 'polite');
        const time = h('span', { class: 'challenge-target' }, icon('clock'), translate('Beat {time}', { time: fmtTime(result.time) }));
        b.refresh = () => {
          if (b.hasAttribute('aria-busy')) return;
          const intent = choice(), timed = intent === 'challenge' || intent === 'copy';
          if (reply && timed) { label.textContent = word; return; }
          b.classList.toggle('timed-challenge', timed);
          if (timed && !time.parentNode) b.append(time);
          if (!timed) time.remove();
          label.textContent = { challenge:'Challenge a friend', copy:'Copy challenge link', picture:'Share picture', save:'Save picture' }[intent];
        };
        b.refresh();
        prepare().then(() => p?.card).then(() => {
          if (b.isConnected && !b.classList.contains('said')) b.refresh();
        }).catch(() => {});
      }
      return b;
    };
    if (byCode) return [button('Share', async (q, el, code) => { this.showQr(await mod.codePrepared(q, code)); return 'qr'; }, true)];
    const out = [button(reply ? 'Send it back' : 'Share', (q, el, code, intent) => mod.sharePrepared(q, el, code, intent), true)];
    if (reel?.playable) {
      const ending = async tall => {
        await prepare();
        if (p) return tall ? mod.verticalCard(p) : p.card;
      };
      out.push(this.btn('Highlights', () => showReel(this, reel, ending, result.track.id), { cls: 'highlights', icon: icon('play') }));
    }
    // a computer's chats take a picture from the clipboard
    if (P.form === 'desktop' && navigator.clipboard?.write && globalThis.ClipboardItem && (ClipboardItem.supports?.('image/png') ?? true)) out.push(button('Copy picture', q => mod.copyPrepared(q)));
    // inside an app that can put a picture in the player's photos, the card can go there too
    if (P.has('saveImage')) out.push(button('Save picture', q => mod.savePrepared(q)));
    return out;
  }
  cupShare(cup, standings, best) {
    const me = standings.find(s => s.isPlayer && standings.indexOf(s) + 1 === best) || standings.find(s => s.isPlayer);
    if (!me) return null;
    const tracks = cupTracks(cup);
    return this.shareButtons({ racer: me.racer, rank: best, fieldSize: standings.length, points: me.points, cup, track: { id: tracks[tracks.length - 1] }, cc: this.app.gp?.cc, mode: 'cup' });
  }

  /** Run fn whenever what the player holds may have changed while a screen is up: a controller came or went, or a keyboard's
      first key was pressed (before the press itself moves the focus). Returns what stops it. */
  _onHeld(fn) {
    const input = this.app.input, before = input.onPads, pads = () => { before?.(); fn(); };
    const key = () => { if (!hasKeyboard()) return; removeEventListener('keydown', key, true); fn(); };
    input.onPads = pads; addEventListener('keydown', key, true);
    const off = P.on('pads', () => setTimeout(fn));
    return () => { off(); removeEventListener('keydown', key, true); if (input.onPads === pads) input.onPads = before; };
  }

  /* ---------- title ---------- */
  /* The way into Game Center, where the app leaves it to the page. It has a corner that the logo never reaches, and
     shows while a player is signed in (styles/main.css, src/platform/services.js). */
  _gameCenter() {
    if (!P.has('services.dashboard')) return null;
    return h('button', { type: 'button', class: 'game-center', translate: 'no', 'aria-label': 'Game Center', onclick: e => { e.stopPropagation(); this.app.services.show(); } }, icon('pad'));
  }
  s_title() {
    // a shared room link (?room=CODE) goes straight on into that room after this first tap
    // a friend's challenge (?c=ID, from a shared result's link) shows under the logo, and the tap goes to race it
    const A = this.app, coarse = matchMedia('(pointer: coarse)').matches;
    const roomNow = () => { const code = (new URLSearchParams(location.search).get('room') || '').trim().toUpperCase(); return !P.multiplayerRestricted && ROOM_RE.test(code) ? code : ''; };
    const query = new URLSearchParams(location.search), cid = query.get('c');
    const offered = !roomNow() && isChallengeId(cid);
    if (offered && !A.challengeAsk) A.challengeAsk = loadChallenge(cid);
    const asked = A.challengeAsk;
    let challenge = null, queued = false;
    const enter = room => {
      if (room) this.reset('main', { still: true });   // only on the way through: no race is built for it
      else if (challenge) this.reset('main');
      else this._enterMain(el);
      if (room) return A.goOnline({ room });
      if (challenge) { A.titleOffers(); this.raceChallenge(challenge); }
    };
    const card = h('div', { class: 'challenge', hidden: true, 'aria-live': 'polite' }), press = h('div', { class: 'press' });
    const leave = this.btn('Main menu', () => { A.titleOffers(); queued = false; go(); }, { back: true });
    const retry = this.btn('Try again', () => { A.challengeAsk = null; this.reset('title'); }, { cls: 'go' });
    const actions = h('div', { class: 'foot' }, leave);
    // Keep the original tap, including its audio and fullscreen gesture. A slow
    // request can be left behind, and a second tap never starts a second race.
    const go = () => {
      if (this.screen?.el !== el || queued) return;
      A.titled = true;
      if (coarse && P.fullscreen.supported) A.fullscreen(true);
      A.audio?.unlock?.(); A.audio?.ui('start');
      const room = roomNow();
      if (!room && offered && !challenge && asked === A.challengeAsk) {
        queued = true;
        press.hidden = true;
        // Don't put an exit under a fast second tap.
        setTimeout(() => { if (card.isConnected && queued && !actions.isConnected) card.after(actions); }, 500);
        return;
      }
      enter(room);
    };
    const label = () => {
      // the words follow what the player holds: a touch screen in hand says Tap, a controller, a remote, or keys say Press
      const room = roomNow(), touch = primaryInput() === 'touch';
      press.textContent = room ? touch ? translate('Tap to join room {room}', { room }) : translate('Press any button to join room {room}', { room })
        : challenge || offered ? touch ? 'Tap to race' : 'Press any button to race' : touch ? 'Tap to start' : 'Press any button';
    };
    if (offered) {
      card.replaceChildren(h('div', {}, h('small', {}, 'A friend’s challenge'), h('b', {}, 'One moment…')));
      card.hidden = false;
    }
    asked?.then(c => {
      if (!card.isConnected || asked !== A.challengeAsk) return;
      if (!c) {
        if (!offered) return;
        queued = true;
        card.replaceChildren(h('b', {}, 'A friend’s challenge'));
        press.hidden = true;
        actions.prepend(retry);
        card.after(actions);
        this.focus(retry, false);
        return;
      }
      challenge = c;
      track('challenge_open', { id: c.id, mode: c.mode, track: c.track || undefined, cup: c.cup || undefined, cc: c.cc });
      if (queued) return enter();
      const [goal, where] = challengeLines(c);
      card.replaceChildren(h('img', { src: c.racer.portrait, alt: '', style: `--rc:${hex(c.racer.color)}` }), h('div', {}, h('small', {}, 'A friend’s challenge'), h('b', {}, goal), h('span', {}, where)));
      card.hidden = false; label();
    });
    const openLanguage = () => this.open('language');
    const language = languageButton(openLanguage), gameCenter = this._gameCenter();
    const el = h('div', { onclick: go }, language, gameCenter,
      h('div', { class: 'logo' }, h('div', { class: 'logo-top' }, 'BILLIONAIRE'), h('div', { class: 'logo-main' }, ...'KART'.split('').map((c, i) => h('span', { style: `--i:${i}` }, c))), h('div', { class: 'logo-tag' }, 'Eight egos. One trophy.')),
      card, press,
      h('div', { class: 'fine' }, 'A parody. Not affiliated with, or endorsed by, anyone in it.'));
    label();
    // Let friends see the challenge first. Keep explicit installation requests and room invitations.
    return {
      onClose: !offered || query.get('get') === 'app' ? autoInstall({ room: roomNow() || null, onPlay: go, openLanguage }) : undefined,
      el, onAction: a => {
        if (queued && (a === 'back' || a === 'pause')) leave.click();
        else if (a === 'confirm' && this.focusEl?.offsetParent && (this.focusEl === language || this.focusEl === gameCenter)) this.focusEl.click();
        else if (queued) return !actions.isConnected;
        else if (a !== 'mute') go();
        return true;
      }, onBack: () => false, onRoomLink: () => {
        queued = false; actions.remove(); press.hidden = false;
        challenge = null; card.hidden = true; label();
      },
      pass: on => {
        if (on && !roomNow() && !cid) this._enterMain(document.getElementById('boot'));
        else label();
      },
    };
  }
  /** Carry the two lines of the logo into their menu positions. The menu is live throughout,
      even on a cold start where the first race frame is still being prepared. */
  _enterMain(from) {
    const motion = from && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lines = root => [...root.querySelectorAll('.logo-top, .logo-main')];
    // Rotated bounds include a little of the line width. Scale by type size, even on a full-width portrait row.
    const start = motion && lines(from).map(line => ({ rect: line.getBoundingClientRect(), size: parseFloat(getComputedStyle(line).fontSize) }));
    this.stack.length = 0;
    this._doMount({ name: 'main', params: {} });
    const menu = this.screen.el;
    menu.classList.add('from-title');
    if (from?.id === 'boot') from.classList.add('into-menu');
    if (start) lines(menu).forEach((line, i) => {
      const a = start[i]?.rect, b = line.getBoundingClientRect();
      if (!a?.height || !b.height) return;
      const x = a.left - b.left + (a.width - b.width) / 2, y = a.top - b.top + (a.height - b.height) / 2;
      line.animate([{ translate: `${x}px ${y}px`, scale: String(start[i].size / parseFloat(getComputedStyle(line).fontSize)) }, { translate: '0 0', scale: '1' }],
        { duration: 440, easing: 'cubic-bezier(.32,.12,.22,1)' });
    });
    this.app.audio?.say?.('title', { force: true, delay: 0.25 });
  }
  /** Race a friend's challenge: pick a racer, then straight onto its track (or into its cup) at its engine class. */
  raceChallenge(c) {
    const A = this.app, mode = c.mode === 'trial' ? 'timetrial' : c.mode === 'cup' ? 'gp' : 'vs';
    A.flow = { mode, players: 1, devices: ['any'], cc: c.cc, level: A.save.data.last.level || 'normal', challenge: c };
    this.open('racers', { player: 0 });
  }

  /* ---------- main menu ---------- */
  s_main() {
    const A = this.app;
    const start = mode => this.beginEvent(mode);
    if (A.online?.room?.unified || A.online?.waitingForGroup || A.online?.openingGroup) A.online.exit();
    const discovery = h('div', { class:'pr-discovery' });
    let nearby, looking = false;
    const look = async () => {
      if (looking || P.multiplayerRestricted || A.onlineState !== 'ok') return;
      looking = true;
      try {
        const { discover } = await import('./discover.js');
        if (discovery.isConnected) nearby = discover(A, discovery, hasNearby => {
          join.querySelector('.btn-label').textContent = hasNearby ? 'Join by code' : 'Join a race';
          join.querySelector('.btn-ico').replaceChildren(icon(hasNearby ? 'qr' : 'people'));
        });
      } catch { looking = false; }
    };
    const row = h('div', { class: 'row' }, this.btn('How to play', () => this.open('howto'), { cls: 'small' }), this.btn('Options', () => this.open('options'), { cls: 'small' }), this.btn('Records', () => this.open('records'), { cls: 'small' }));
    // a desktop app (Windows, macOS, Linux, Steam Deck) can be left from here, after asking; a browser tab and a phone
    // have their own way out. Four small buttons go two by two on an upright window (styles/portrait.css).
    // A cable, AirPlay, or casting display just became available. No interruption and no extra row on a phone.
    const tv = P.has('externalDisplay') && this.btn('Play on TV', () => this.open('tv'), { cls: 'small share' });
    const showTV = () => {
      if (!tv) return;
      if (P.display.external && P.display.using === 'device') {
        if (!tv.isConnected) row.append(tv);
        row.classList.add('four');
      } else {
        if (this.focusEl === tv) this.focus(row.firstElementChild, false);
        tv.remove(); row.classList.remove('four');
      }
    };
    showTV();
    const offTV = P.on('display', showTV);
    const quits = P.has('quit');
    if (quits) { row.appendChild(this.btn('Quit', () => this.open('quit'), { cls: 'small' })); row.classList.add('four'); }
    /* install guidance (src/ui/install.js): a persistent Get the app button in the row, present only where
       installing is actually possible (the sheet itself opens on the title, once per visit); it redraws if the
       browser hands us its install prompt while the menu is up */
    let installBtnEl = null;
    /* short landscape (a phone on its side) has no spare width in the button row: Options keeps its Install
       row at every size */
    const shortLandscape = matchMedia('(max-height: 500px) and (orientation: landscape)');
    const drawInstall = () => {
      const spec = shortLandscape.matches ? null : installButton();
      if (spec && !installBtnEl) { installBtnEl = this.btn(spec.label, () => spec.act(installBtnEl), { cls: 'small' }); row.appendChild(installBtnEl); row.classList.add('has-install'); spec.seen(); }
      if (!spec && installBtnEl) { installBtnEl.remove(); installBtnEl = null; row.classList.remove('has-install'); }
    };
    // In a browser Online shows only when the race server answers and speaks this build's protocol (App#checkOnline): some
    // copies have no server at all. An app always has one, so there it is always on the menu, and says so if it cannot get through
    const onlineBtn = this.btn('Online', () => A.goOnline(), { cls: 'big c4', sub: 'Public races' });
    const join = this.btn('Join a race', () => A.goOnline({ go:'join' }), { cls:'small pr-join', icon:icon('people') });
    const controller = this.btn('Phone controllers', () => this.open('phoneOptions'), { cls:'small pj-controller' });
    const drawOnline = state => {
      const n = A.input.phones?.ids().length || 0;
      controller.hidden = !n;
      controller.querySelector('.btn-label').textContent = n ? count(n, '{count} phone controller connected', '{count} phone controllers connected') : 'Phone controllers';
      onlineBtn.hidden = P.multiplayerRestricted || (!P.native && state !== 'ok' && state !== 'old');
      onlineBtn.querySelector('.btn-sub').textContent = state === 'old' ? (P.native ? 'A new version is ready.' : 'A new version is ready. Reload.') : 'Public races';
      join.hidden = onlineBtn.hidden;
      if (nearby) nearby.refresh();
      else if (state === 'ok' && discovery.isConnected) look();
      const nav = onlineBtn.closest('.main-nav');
      nav?.classList.toggle('no-online', onlineBtn.hidden);
      if (locale !== 'en' && nav?.isConnected) this.screen?.onLayout?.();
      if (onlineBtn.hidden && this.focusEl === onlineBtn) this.focus(onlineBtn.parentNode.querySelector('[data-f]'), false);
    };
    // a later answer (a retry, the network coming back) shows or hides the button in place; focus stays where it is
    const onState = state => { if (onlineBtn.isConnected) drawOnline(state); };
    A.onOnlineState = onState;
    A.checkOnline().then(onState);
    // a cup that was under way when the game was closed, or left for the menu
    const kept = keptCup(), now = cupNow(kept), again = now && this.btn('Continue cup', () => A.continueCup(), { cls: 'big cup-on', def: true, icon: h('img', { src: kept.cup.emblem, alt: '' }),
      sub: [translate(now.title), now.over ? translate('Final standings') : translate('Race {race} of {total}', { race: now.race, total: now.races }),
        now.place && !now.over && (locale === 'en' ? `${now.place}${ordinalSuffix(now.place)}` : now.place)].filter(Boolean).join(' · ') });
    const el = h('div', {},
      h('div', { class: 'logo small' }, h('div', { class: 'logo-top' }, 'BILLIONAIRE'), h('div', { class: 'logo-main' }, ...'KART'.split('').map((c, i) => h('span', { style: `--i:${i}` }, c)))),
      h('nav', { class: 'main-nav' + (again ? ' has-cup' : '') }, again,
        this.btn('Grand Prix', () => start('gp'), { cls: 'big c1', def: !again, sub: 'Four races, one trophy' }),
        this.btn('Quick Race', () => start('vs'), { cls: 'big c2', sub: 'Any track, your rules' }),
        this.btn('Time Trial', () => { A.flow = { mode: 'timetrial', players: 1, devices: ['any'] }; this.open('racers', { player: 0 }); }, { cls: 'big c3', sub: 'Just you and the clock' }),
        onlineBtn, discovery, join,
        row, controller));
    if (!A.online?.room) {
      // The shortcut takes D-pad focus, but is never a native menu-bar command.
      const language = languageButton(() => {
        if (!A.online?.room && (!A.session || A.attract)) this.open('language');
      });
      language.dataset.f = '';
      el.append(language);
      const gameCenter = this._gameCenter();
      if (gameCenter) { gameCenter.dataset.f = ''; el.append(gameCenter); }
    }
    for (const [i, id] of ['trophy', 'flag', 'clock', 'globe'].entries()) el.querySelector('.c' + (i + 1)).append(icon(id));
    drawOnline(A.onlineState);
    drawInstall();
    shortLandscape.addEventListener('change', drawInstall);
    const offInstall = onInstallChange(drawInstall);
    const refresh = () => drawOnline(A.onlineState), phones = A.input.phones;
    if (phones) phones.onChange = refresh;
    const fitModes = fitMenuLabels(el, '.main-nav > .btn.big:not(.cup-on) .btn-label');
    return { el, onOpen: look, onLayout: fitModes, onClose: () => { nearby?.close(); if (phones?.onChange === refresh) phones.onChange = null; offTV(); offInstall(); shortLandscape.removeEventListener('change', drawInstall); if (A.onOnlineState === onState) A.onOnlineState = null; }, onBack: () => { this.reset('title'); return false; } };
  }
  /** A desktop app's Quit asks first (the game's question card: a heading, then the two answers). */
  s_quit() {
    const el = h('div', {}, h('div', { class: 'panel narrow' },
      h('h1', {}, 'Quit the game?'),
      this.btn('Quit', () => { forgetRoom(); P.quit(); }, { cls: 'danger' }),
      this.btn('Cancel', () => this.back(), { def: true, back: true })));
    return { el };
  }

  refreshLocalNames() {
    if (!this.screen) return;
    const { name, params } = this.screen.spec;
    if (name === 'privateName' && P.communicationRestricted) this.back();
    else if (name === 'privatePlayer' || (['results', 'cupResults'].includes(name) &&
      !this.app.flow.challenge && this.app.flow.players > 1)) this.open(name, params, { replace: true });
    else if (name === 'privateRoom' || name === 'setup' || name === 'racers') this.screen.onRoom?.();
    else if (name === 'tracks') refreshPeople(this, this.screen.el);
    else this.screen.onNamesChanged?.();
  }

  beginEvent(mode) { beginEvent(this, mode); }
  s_privateRoom(params) { return groupScreen(this, params); }
  s_privateInputs(params) { return inputScreen(this, params); }
  s_privatePlayer(params) { return playerScreen(this, params); }

  s_privateName(params) { return privateNameScreen(this, params); }

  s_localName({ seat, key, tag, defaults = false }) {
    // A device default must not edit the lineup of a cup in progress.
    if (defaults) return namePicker(this, h, localChoice({ save: this.app.save, flow: {} }, seat));
    const A = this.app, choice = localChoice(A, seat);
    if (tag) choice.heading = tag === 'You' ? 'Your name' : translate('Player {number}', { number: tag.slice(1) });
    return namePicker(this, h, { ...choice, save(handle) {
      choice.save(handle);
      const O = A.online;
      if (key && privateRoom(A)?.members.some(m => m.device === O.you && m.local === key))
        O.conn.send({ t:'local', key, handle:A.flow.handles[seat] });
    } });
  }

  s_pair() { return pairScreen(this, h); }

  s_phoneOptions() {
    const A = this.app, phones = A.input.phones;
    const panel = h('div', { class: 'panel narrow pj-options' });
    const refresh = () => {
      const n = phones?.ids().length;
      const use = canBeController() ? translate(P.form === 'phone' ? 'Use this phone as a controller' : 'Use this tablet as a controller') : null;
      panel.replaceChildren(...(n ? [
        this.btn(n === 1 ? 'Disconnect phone' : 'Disconnect phones', () => { phones.close(); this.back(); }, { cls: 'danger' }),
      ] : [
        ...(use ? [this.btn(use, () => A.goOnline({ controller: true }), { cls: 'big c1', sub: 'Watch the race on another screen.', def: true })] : []),
        this.btn('Pair another phone as a controller', () => this.open('pair'), { cls: 'big c2', def:!use, sub: 'Watch the race here.' }),
      ]));
    };
    refresh();
    if (phones) phones.onChange = refresh;
    return { el: h('div', {}, this.header('Phone controllers'), panel), onClose: () => { if (phones?.onChange === refresh) phones.onChange = null; } };
  }

  s_phones() {
    const screen = addPhoneScreen(this, h, PLAYER_COLORS);
    screen.onBack = () => {
      if (this.app.editingPlayers) for (const seat of this.app.input.phones?.waiting() || [])
        addInput(this, seat.device, seat.racer);
    };
    return screen;
  }
  s_join({ n, cup = null }) {
    // A private cup can continue with missing controllers even when pairing is offline.
    if (this.app.canPair() || cup?.privateSeats || (cup && hasTouchScreen() && P.display.touchAvailable)) return joinScreen(this, h, PLAYER_COLORS, { cup, icon });
    const A = this.app, joined = [];
    const on = () => { A.flow.devices = joined.slice(); if (cup) A.resumeCup(cup); else this.open('racers', { player: 0 }); };   // a cup that goes on has its racers
    const list = h('div', { class: 'join-list' });
    const draw = () => {
      const keys = d => {
        const k = A.input.keyBinds[d];
        if (k) return translate('{left} / {right} steer · {go} go · {drift} drift · {item} item', { left: keyLabel(k.left[0]), right: keyLabel(k.right[0]), go: keyLabel(k.gas[0]), drift: keyLabel(k.drift[0]), item: keyLabel(k.item[0]) });
        const family = padFamily(gamepads()[Number(d.slice(3))]?.id, Number(d.slice(3))), key = a => describePadBind(A.input.padBinds, a, family);
        return translate('{go} go · {drift} drift · {item} item', { go: translate(key('accelerate')), drift: translate(key('drift')), item: translate(key('item')) });
      };
      list.replaceChildren(...Array.from({ length: n }, (_, i) => h('div', { class: 'join-slot' + (joined[i] ? ' in' : ''), style: `--pc:${PLAYER_COLORS[i]}` }, h('b', {}, `P${i + 1}`), h('span', {}, joined[i] ? [DEVICE_LABEL[joined[i]] || joined[i], h('small', {}, keys(joined[i]))] : i === joined.length ? 'Press a button to join' : 'Waiting'))));
    };
    draw();
    // with no keyboard (a TV, or a phone or tablet in the app before any key was pressed) only controllers join
    const how = () => hasKeyboard() ? translate('Each player presses a driving key or their controller’s confirm button. Shared keyboard: {first} for Player 1, {second} for Player 2.', { first: keyLabel(A.input.keyBinds.kb1.gas[0]), second: keyLabel(A.input.keyBinds.kb2.gas[0]) }) : 'Each player presses their controller’s confirm button.';
    const head = this.header(cup ? 'Continue cup' : 'Join the race', how()), connect = connectButton(this), el = h('div', {}, head, list, connect && h('div', { class: 'foot' }, connect));
    // the keyboard sentence appears with the first key press, as on the players screen
    return {
      el, onBack: () => { if (cup) A.gp = null; }, onClose: this._onHeld(() => { head.querySelector('p').textContent = how(); }), onAction: (a, dev) => {
        if (a === 'back') return false;
        if (a !== 'confirm' && a !== 'pause') return true;
        if (dev === 'kb') return true;
        const d = dev;
        if (joined.includes(d) || joined.length >= n) { if (joined.length === n) on(); return true; }
        joined.push(d); A.audio?.ui('select'); draw();
        if (joined.length === n) setTimeout(() => { if (this.screen?.el === el && this.screen.spec.name === 'join') on(); }, 500);
        return true;
      },
    };
  }

  /* ---------- racer select ---------- */
  /* Online (src/ui/online.js) reuses this screen with: takenBy {racerId: color} for racers other members hold,
     a title, the racer to start on, and onChoose in place of moving on to the next player or the setup. */
  s_racers({ player, takenBy = null, title: heading = null, identity = null, memberId = null, current: startOn = null, onChoose = null }) {
    const A = this.app, flow = A.flow, n = flow.players;
    flow.racers = flow.racers || [];
    const ordinary = flow.privatePlay && !onChoose;
    if (ordinary) {
      startOn ||= flow.racers[player];
      takenBy = Object.fromEntries(roomPeople(A).flatMap((p,i) =>
        p.id === (privateRoom(A) ? A.online.you : player) ? [] : [[p.racer, colors[i]]]));
    }
    let scores = onChoose && (A.gp?.totals || privateRoom(A)?.solo?.scores);
    const reserveGrid = () => {
      if (scores) for (const racer of RACERS) if (!(racer.id in scores)) takenBy[racer.id] = 'transparent';
    };
    reserveGrid();
    const taken = takenBy ? Object.keys(takenBy) : flow.racers.slice(0, player);
    const chip = id => takenBy ? h('em', { style: `background:${takenBy[id]}` }, ' ') : h('em', { style: `background:${PLAYER_COLORS[taken.indexOf(id)]}` }, `P${taken.indexOf(id) + 1}`);
    let current = RACER_BY_ID[startOn] || RACER_BY_ID[A.save.data.last.racer[player]] || RACERS[player];
    if (taken.includes(current.id)) current = RACERS.find(r => !taken.includes(r.id));
    // Stack each text field in one grid cell. All 16 entries size the row at the
    // current width and font, but only the first is visible or read aloud.
    const field = (render, tag = 'div') => {
      const entries = new Map(RACERS.map(r => [r.id, render(r)]));
      const el = h(tag, { class: 'r-field' }, ...entries.values());
      return { el, show: r => el.prepend(entries.get(r.id)) };
    };
    const headingText = field(r => h('div', { class: 'r-head' }, h('h2', { class: r.name.length > 9 ? 'r-long' : '' }, r.name), h('div', { class: 'r-title' }, r.title)));
    const quote = field(r => h('p', { class: 'r-quote' }, `“${translate(r.quote)}”`));
    const bio = field(r => h('p', { class: 'r-bio' }, r.bio));
    const special = field(r => h('p', { class: 'r-special', hidden: !r.special },
      r.special && [h('b', {}, r.special.name), ' ', r.special.text]));
    const stats = h('div', { class: 'r-stats' });
    const kart = h('img', { alt: '', draggable: 'false' });
    // An interrupted offline download can leave just the portraits cached.
    kart.onerror = () => { if (kart.getAttribute('src') !== current.portrait) kart.src = current.portrait; };
    const tiles = new Map();
    const choose = r => {
      flow.racers[player] = r.id; A.save.data.last.racer[player] = r.id; A.save.write();
      A.audio?.racerPicked?.(r);
      if (onChoose) onChoose(r);
      else if (ordinary) {
        if (privateRoom(A)) A.online.conn.send({ t:'racer', id:r.id });
        this.open('setup');
      }
      else if (player + 1 < n) this.open('racers', { player: player + 1 });
      else if (flow.challenge) A.startChallenge(); else if (flow.track) A.startSingle(flow.track); else this.open('setup');
    };
    // Looking and choosing are separate: a tile shows the racer, the button under the card picks them.
    const goLabel = field(r => h('span', { class: translate(r.name).length > 9 ? 'r-long' : '' }, translate('Choose {racer}', { racer: translate(r.name) })), 'span');
    const go = this.btn(goLabel.el, () => choose(current), { cls: 'go r-go' });
    const show = r => {
      current = r; kart.src = `assets/ui/kart-${r.id}.webp`;
      headingText.show(r); quote.show(r); bio.show(r); special.show(r);
      stats.replaceChildren(...STAT_LABELS.map(([k, label]) => h('div', { class: 'stat stat-' + k, role: 'img', 'aria-label': translate('{label}: {value} of 5', { label: translate(label), value: r.stats[k] }) }, h('span', {}, label), h('i', {}, ...Array.from({ length: 5 }, (_, i) => h('b', { class: i < r.stats[k] ? 'on' : '' }))))));
      goLabel.show(r);
      if (scores && head.querySelector('p')) head.querySelector('p').textContent = translate('Take over with {points}', { points: points(scores[r.id]) });
      for (const [id, t] of tiles) {
        t.classList.toggle('sel', id === r.id);
        t.setAttribute('aria-pressed', String(id === r.id));
      }
    };
    // Share the home page's 320px silhouettes. A single color fills the whole
    // button, with no baked-in frame or letterboxing beside the portrait.
    const clips = h('div', { class: 'r-clips', 'aria-hidden': true, html: '<svg width="0" height="0"><defs>' +
      RACERS.map(r => `<clipPath id="r-clip-${r.id}" clipPathUnits="objectBoundingBox"><path transform="scale(.003125)" d="${portraitClips[r.id]}"/></clipPath>`).join('') + '</defs></svg>' });
    const grid = h('div', { class: 'racer-grid' }, RACERS.map(r => {
      // a tap or click only looks; Enter or the controller's confirm button, pressed on a tile, picks straight away
      const t = h('button', { class: 'racer-tile' + (taken.includes(r.id) ? ' taken' : ''), 'aria-label': r.name, 'data-f': true, 'data-nohover': true, 'data-default': r === current, disabled: taken.includes(r.id), style: `--rc:${portraitColors[r.id]}`, onclick: () => { if (this.keyClick) choose(r); else { this.focus(t, false); A.audio?.ui('move'); } } },
        h('img', { src: r.portrait, alt: '', draggable: 'false', style: `clip-path:url(#r-clip-${r.id})` }), h('span', { class: r.name.length > 9 ? 'r-long' : '' }, r.name), taken.includes(r.id) && chip(r.id));
      t.addEventListener('menufocus', () => show(r)); tiles.set(r.id, t); return t;
    }));
    const head = heading || n < 2 ? this.header(heading || 'Pick your racer', identity || undefined) : this.header(translate('Player {number}', { number: player + 1 }), 'Pick your racer');
    if (!heading && n > 1 && !privateRoom(A) && !A.input.phones?.nameOf(flow.devices?.[player])) {
      head.append(h('button', { class: 'chip seat-edit', translate: 'no', 'data-command': 'localName', 'data-f': true, onclick: () => {
        this.screen.spec.params.current = current.id;
        this.open(flow.privatePlay && !P.communicationRestricted ? 'privateName' : 'localName', { seat:player, tag:'P' + (player + 1) });
      } }, seatName(A, player), icon('edit')));
    }
    const card = h('aside', { class: 'racer-card', style: n > 1 ? `--pc:${PLAYER_COLORS[player]}` : '' },
      h('div', { class: 'r-kart' }, kart), h('div', { class: 'r-spec' }, headingText.el, stats),
      h('div', { class: 'r-story' }, quote.el, bio.el),
      h('div', { class: 'r-power' }, h('i', { 'aria-hidden': true }), special.el));
    const actions = h('div', { class: 'r-actions' }, go);
    const el = h('div', {}, head, clips, grid, card, actions);
    if (P.os === 'ios' && P.form === 'phone') el.dataset.iphone = P.edition || 'web';
    const remember = () => {
      if (!privateRoom(A)) flow.racers[player] = current.id;
      else if (A.online.mine()?.racer !== current.id) A.online.conn.send({ t:'racer', id:current.id });
    };
    if (ordinary) {
      actions.append(peopleButton(this, remember));
      if (flow.cup) el.querySelector('.menu-head h1').after(h('p', {}, flow.cup.name));
    }
    return {
      el, onRoom: () => {
        if (ordinary) refreshPeople(this,el,remember);
        const label = head.querySelector('.seat-edit');
        if (label) label.replaceChildren(seatName(A, player), icon('edit'));
        if (!privateRoom(A) || (!ordinary && memberId == null)) return;
        // Friends can change racers while this picker is open. Keep the
        // current seat's choice, and update every other portrait in place.
        const people = roomPeople(A), id = memberId ?? A.online.you;
        const mine = people.find(p => p.id === id);
        if (!mine) return;
        takenBy = Object.fromEntries(people.flatMap((p,i) => p.id === id ? [] : [[p.racer, colors[i]]]));
        if (onChoose && !A.gp && privateRoom(A)?.solo?.scores) {
          scores = privateRoom(A).solo.scores;
          show(current);
        }
        reserveGrid();
        for (const [key,tile] of tiles) {
          tile.disabled = !!takenBy[key];
          tile.classList.toggle('taken', tile.disabled);
          tile.querySelector('em')?.remove();
          if (tile.disabled) tile.append(chip(key));
        }
        if (takenBy[current.id]) {
          const fallback = RACER_BY_ID[mine.racer] || RACERS.find(r => !takenBy[r.id]);
          if (this.focusEl === tiles.get(current.id)) this.focus(tiles.get(fallback.id),false);
          else show(fallback);
        }
      },
      // The opaque picker covers the studio. Keep resizing and input live
      // without drawing an empty turntable at the display refresh rate.
      stillBackdrop: true,
      onOpen: () => {
        // Change racer can return to a finished race. Its replay still needs the track.
        if (!A.editingPlayers && !A.finishView) A.showRoomFor([]);
        if (!tiles.get(current.id).classList.contains('sel')) show(current);
      },
      onBack: () => {
        if (ordinary) { if (privateRoom(A) || A.online?.openingGroup) A.online.exit(); }
        else if (!onChoose) flow.racers.length = player;
      },
    };
  }

  /* ---------- engine class and rivals ---------- */
  s_setup({ edit = false } = {}) {
    const A = this.app, flow = A.flow, last = A.save.data.last;
    const trial = flow.mode === 'timetrial';
    flow.cc = flow.cc || (trial ? last.trialCc : last.cc); flow.level = flow.level || last.level;
    if (!trial && flow.privatePlay) return settingsScreen(this, edit);
    const ccBtns = CC_LIST.map(cc => {
      const b = engineCard(cc, () => {
        flow.cc = cc;
        if (trial) { last.trialCc = cc; A.save.write(); this.open('tracks'); }
        else { mark(); this.focus(next); }
      }, cc === 50 ? 'Gentle pace' : cc === 100 ? 'The standard' : cc === 150 ? 'Fast and frantic' : 'Growth at all costs');
      if (cc === flow.cc) b.dataset.default = '';
      return b;
    });
    if (trial) return { el: h('div', {}, this.header('Time Trial', 'Choose an engine class.'), h('div', { class: 'cards four trial-classes' }, ccBtns)) };
    const lvBtns = LEVELS.map(([id, label]) => { const b = h('button', { class: 'chip', 'data-f': true, onclick: () => { flow.level = id; mark(); } }, label); b.dataset.lv = id; return b; });
    const lvDesc = h('p', { class: 'lv-desc' });
    const mark = () => { for (const b of ccBtns) selected(b, +b.dataset.cc === flow.cc); for (const b of lvBtns) selected(b, b.dataset.lv === flow.level); lvDesc.textContent = LEVELS.find(l => l[0] === flow.level)[2]; };
    const next = this.btn(flow.mode === 'gp' ? 'Choose a cup' : 'Choose a track', () => { last.cc = flow.cc; last.level = flow.level; A.save.write(); this.open(flow.mode === 'gp' ? 'cups' : 'tracks'); }, { cls: 'go' });
    mark();
    const el = h('div', {}, this.header('Engine class'), h('div', { class: 'cards four' }, ccBtns), sectionTitle('cpu', 'AI racers'), h('div', { class: 'chips' }, lvBtns), lvDesc, h('div', { class: 'foot' }, next));
    return { el };
  }

  /* ---------- cups ---------- */
  s_cups() {
    const A = this.app, flow = A.flow;
    const cards = CUPS.map(cup => {
      const tracks = cupTracks(cup), t = A.save.trophy(cup.id, flow.cc);
      return h('button', { class: 'card cup', 'data-f': true, 'data-default': cup.id === A.save.data.last.cup, disabled: !tracks.length, style: `--cc:${hex(cup.color)}`, onclick: () => { A.save.data.last.cup = cup.id; A.save.write(); if (flow.privatePlay) { flow.cup = cup; this.open('racers', { player:0 }); } else A.startCup(cup); } },
        h('img', { class: 'cup-emblem', src: cup.emblem, alt: '' }),
        h('h2', {}, cup.name), h('p', {}, cup.blurb),
        h('ol', {}, cup.tracks.map(id => h('li', { class: TRACK_BY_ID[id] ? '' : 'soon' }, TRACK_BY_ID[id]?.name || 'Coming soon'))),
        t && h('div', { class: 'cup-best' }, trophyImg(t.rank), h('span', {}, translate(t.rank <= 3 ? '{place}, {points}' : 'Best: {place}, {points}', { place: locale === 'en' ? t.rank + ordinalSuffix(t.rank) : t.rank, points: points(t.points) })), t.rank === 1 && starRow(t.stars)));
    });
    return { el: h('div', {}, this.header('Choose a cup', flow.privatePlay ? 'Four races, one trophy' : translate('{speed} · {level} rivals', { speed: translate(CLASSES[flow.cc].label), level: translate(LEVELS.find(l => l[0] === flow.level)[1]) })), h('div', { class: 'cards cups' }, cards)) };
  }

  /* ---------- single track ---------- */
  s_tracks({ pin = false } = {}) {
    const A = this.app, flow = A.flow, cc = flow.cc || A.save.data.last.cc;
    // Best times belong with the caption, leaving the entire image visible.
    const head = this.header(pin ? 'Add to Home Screen' : flow.mode === 'timetrial' ? translate('Time Trial · {engine}', { engine: CLASSES[cc].label }) : 'Choose a track', '\u00a0'), sub = head.querySelector('p');
    const choose = async t => {
      if (!pin) {
        A.save.data.last.track = t.id; A.save.write();
        const r = privateRoom(A);
        if (r) {
          if (r.phase === 'track') A.online.startPrivate({ t:'track', pick:'shared', id:t.id });
          else { A.online.pendingTrack = t.id; A.online.startPrivate({ t:'start' }); }
        } else A.startSingle(t.id);
        return;
      }
      const screen = this.screen, asked = await pinTrack(t);
      if (screen !== this.screen) return;
      if (asked) this.back(); else sub.textContent = 'Try again';
    };
    const cards = TRACKS.map(t => {
      const best = A.save.bestFor(t.id, flow.mode === 'timetrial' ? trialKey(cc) : cc);
      const card = h('button', { class: 'card track', 'data-f': true, 'data-default': t.id === A.save.data.last.track, onclick: () => choose(t) },
        h('div', { class: 'track-thumb' }, trackPicture(t), !t.thumb && h('span', {}, t.name[0])),
        h('div', { class: 'track-caption' }, h('h2', {}, t.name), best?.race && h('em', { class: 'track-best' }, translate('Best {time}', { time: fmtTime(best.race) }))));
      card.addEventListener('menufocus', () => { sub.textContent = t.tagline || '\u00a0'; });
      return card;
    });
    const shortcut = !pin && homeScreenButton(this);
    const friends = !pin && flow.privatePlay;
    const el = h('div', {}, head, h('div', { class: 'cards tracks many' }, cards, shortcut && h('div', { class: 'foot' }, shortcut)), friends && peopleButton(this));
    // A room can be created from the solo picker. Return to the shared selection
    // phase immediately, including when every controller shares this very screen.
    let starting = false;
    const resume = r => {
      if (!friends || !r) return;
      if (r.phase === 'lobby' && !A.online.solo && !starting && roomPeople(A).length) {
        starting = true;
        A.online.startPrivate({ t:'start' });
      }
      refreshPeople(this, el);
    };
    return { el, onOpen: () => resume(privateRoom(A)), onRoom: resume,
      onLayout: fitMenuLabels(el, '.track-caption h2, .track-best') };
  }

  /* ---------- pause ---------- */
  racePlayersButton() {
    const A = this.app;
    return this.btn(this.racePlayersLabel(), () => {
      if (this.screen.spec.name === 'results' && !A.gp) {
        A.flow.privatePlay = true;
        this.open('privateRoom');
      } else A.editPlayers();
    }, { command:'phones' });
  }
  racePlayersLabel() {
    const A = this.app;
    return (A.nextPlayers || A.flow).players > 1 || A.online?.friendsWaiting() || A.input.phones?.waiting().length ? 'Players' : 'Add players';
  }
  s_lineup() {
    const A = this.app;
    const last = A.gp && A.gp.index + 1 === A.gp.tracks.length;
    const el = h('div', { class:'screen-pause' }, h('div', { class:'panel narrow' },
      h('h1', {}, 'Players'),
      last && h('p', {class:'turn-sub'}, 'This is the final race of the cup.'),
      !last && this.btn('Join next race', () => { A.savePlayers(); A.resume(); }, {cls:'go', def:true}),
      this.btn('Restart with everyone', () => A.restartRace()),
      this.btn('Back', () => this.back(), {back:true, def:!!last})));
    return { el };
  }
  s_pause() {
    const A = this.app, lost = A.padNotice();
    const players = A.canManagePlayers() && this.racePlayersButton();
    const onWaiting = () => { if (players) players.querySelector('.btn-label').textContent = this.racePlayersLabel(); };
    // A controller that dropped out says whose it was (#353); Resume stays, for anyone who wants to race on without it.
    const el = h('div', {}, h('div', { class: 'panel narrow' + (lost ? ' notice' : '') },
      lost ? [h('h1', {}, lost[0]), h('p', { class: 'turn-sub' }, lost[1]), this.btn('Resume', () => A.resume(), { cls: 'go', def: true })]
        : [h('h1', {}, 'Paused'), this.btn('Resume', () => A.resume(), { cls: 'go', def: true })],
      // solo play: a rescue for the player whose controls have no rescue button (touch); split screen has one per device
      A.canRescue() && this.btn('Rescue kart', () => { A.resume(); A.rescue(0); }),
      this.btn('Restart race', () => A.restartRace()), players, this.btn('How to play', () => this.open('howto')), this.btn('Options', () => this.open('options')), this.btn('Quit to menu', () => A.quitToMenu(), { cls: 'danger' })));
    onWaiting?.();
    return { el, onWaiting, onBack: () => { A.resume(); return false; }, onAction: a => { if (a === 'pause') { A.resume(); return true; } } };
  }

  /* ---------- flick to trick: asked once on an iPhone or iPad, before the first touch race ---------- */
  s_flick({ go }) {
    const A = this.app;
    const el = h('div', {}, h('div', { class: 'panel narrow flick' },
      h('div', { class: 'flick-phone', 'aria-hidden': 'true' }),
      h('h1', {}, 'Flick to trick'),
      h('p', { class: 'turn-sub' }, handheldWord() === 'tablet' ? 'Flick your tablet as you leave a ramp to do a trick for a boost.' : 'Flick your phone as you leave a ramp to do a trick for a boost.'),
      this.btn('Turn on', () => A.answerFlick(true, go), { def: true, cls: 'go' }),
      this.btn('Not now', () => A.answerFlick(false, go))));
    return { el, onBack: () => {
      if (!A.online?.solo) return;
      A.online.finishSolo();
      this.reset(A.flow.cup ? 'setup' : 'tracks');
      this.stack.push({ name:'main', params:{} });
      return false;
    } };
  }

  /** A friend's challenge was raced. Its own method, as the results screens have a `track` of their own: the race's. */
  challengeRaced(vs) { if (vs) track('challenge_result', { id: this.app.flow.challenge.id, beat: !!vs.beat }); }

  /* ---------- results ---------- */
  s_results({ results, gp, track, records, trialCc, trialBest, names, reel, raceCc }) {
    const A = this.app;
    const humans = results.filter(r => r.isPlayer).sort((a, b) => a.playerIndex - b.playerIndex);
    // A phone invited during Pause has a seat in the next race. Keep the
    // normal group actions once anybody else is waiting to take the wheel.
    const guide = A.flow?.quick && !A.flow.privatePlay && !gp && !trialCc && humans.length === 1 &&
      !P.native && !P.edition && !A.input.phones?.waiting().length && !privateRoom(A);
    // between a cup's races there is a way out only where Back is the device's own button, for it to lead to
    const leave = gp && (gp.last || !P.systemBack) ? null : this.btn('Main menu', () => A.quitToMenu(), { command: 'main' });
    let stopInstall;
    const buttons = guide ? [] : gp
      ? [this.btn(gp.last ? 'See final standings' : 'Next race', () => A.gpNext(), { cls: 'go', def: true, command: gp.last ? 'standings' : 'next' }), leave].filter(Boolean)
      : [this.btn('Race again', () => A.restartRace(), { cls: 'go', def: true, command: 'again' }), this.btn('Change track', () => A.backToTracks(), { command: 'tracks' }), leave];
    const leaveBy = { button: leave || buttons[0], ask: !!gp };
    // Share: the best human finish as a poster with a headline, ready before the tap (see ui/share.js)
    const me = humans.slice().sort((a, b) => a.rank - b.rank)[0];
    const vs = me && verdict(A.flow?.challenge, { mode: trialCc ? 'trial' : 'race', trackId: track.id, time: me.time, estimated: me.estimated });
    if (me) {
      let trial = null, delta = null;
      if (trialCc) {
        const diff = trialBest == null ? null : me.time - trialBest;
        trial = diff == null ? 'first' : diff < 0 ? 'best' : diff === 0 ? 'matched' : 'slower';
        if (diff > 0) delta = fmtGap(diff).replace(' ', '\u00a0');
      }
      const cc = trialCc || raceCc || A.gp?.cc || A.flow?.cc || A.save.data.last?.cc;
      const target = A.flow?.challenge?.time;
      const reply = vs?.beat && !me.estimated && cc === A.flow.challenge.cc && Math.round(target * 1000) > Math.round(me.time * 1000);
      const sharing = this.shareButtons({
        racer: me.racer, rank: me.rank, fieldSize: results.length, track, time: me.time, estimated: me.estimated, stats: me.stats,
        moment: reply ? { ...reel?.moment, target } : reel?.moment, cc, mode: trialCc ? 'trial' : gp ? 'gp' : 'race', trial, delta,
      }, guide, reel);
      if (guide) {
        // Enter or A always starts a race. Give the winner a new course,
        // and anyone else another shot at first place.
        const course = TRACKS[(TRACKS.findIndex(t => t.id === track.id) + 1) % TRACKS.length];
        const won = me.rank === 1 && !me.estimated;
        const primary = { cls: 'go', def: true };
        const next = this.btn(won ? translate('Race {track}', { track: trackInSentence(course.name) }) : 'Next track', () => A.startQuick(course.id), { command: 'next', ...(won && primary) });
        if (won) next.dataset.padTrack = course.name;
        next.title = course.name;
        const again = this.btn(me.estimated ? 'Try again' : 'Race again', () => A.restartRace(), { command: 'again', ...(!won && primary) });
        let offer;
        const install = this.btn('', () => offer?.act(install), { cls: 'finish-install' });
        const refresh = () => {
          sharing[0]?.refresh?.();
          offer = installButton({ results: true });
          install.hidden = !offer;
          if (offer) {
            install.querySelector('.btn-label').textContent = offer.label;
            install.title = offer.sub;
            offer.seen();
          }
        };
        refresh();
        const off = onInstallChange(refresh);
        A.onOnlineState = refresh;
        addEventListener('offline', refresh);
        addEventListener('online', refresh);
        stopInstall = () => {
          off();
          if (A.onOnlineState === refresh) A.onOnlineState = null;
          removeEventListener('offline', refresh);
          removeEventListener('online', refresh);
        };
        buttons.push(won ? next : again, sharing[0], won ? again : next, install, ...sharing.slice(1), leave);
      } else buttons.splice(1, 0, ...sharing);
    }
    const privateResult = !gp && !trialCc && !A.flow.challenge && !guide && A.flow.privatePlay;
    const players = !privateResult && !gp?.last && !trialCc && A.canManagePlayers() && this.racePlayersButton();
    if (players) buttons.splice(leave ? buttons.indexOf(leave) : buttons.length, 0, players);
    if (privateResult) {
      const next = this.btn('Next race', () => {
        if (privateRoom(A)) A.online.startPrivate({ t:'start' }); else A.backToTracks();
      }, {cls:'go',def:true,command:'next'});
      const replay = this.btn('Replay track', () => {
        if (privateRoom(A)) { A.online.pendingTrack = track.id; A.online.startPrivate({ t:'start' }); }
        else A.startSingle(track.id);
      }, { command:'again' });
      // A solo driver can open the room to friends while the race is running.
      // Keep the result actions together when the room supplies its own controls.
      const share = buttons.filter(b => b?.matches('.share, .highlights'));
      buttons.splice(0, buttons.length, next, peopleButton(this), replay, this.btn('Change racer', () => {
        if (A.flow.players > 1) this.open('privateRoom');
        else chooseMember(this, A.online?.mine());
      }, {command:'racers'}), this.btn('Race rules', () => this.open('setup',{edit:true}), {command:'rules'}), ...share, leave);
    }
    const onWaiting = () => { if (players) players.querySelector('.btn-label').textContent = this.racePlayersLabel(); };
    // racing a friend's challenge: how this run did against it
    const vsLine = vs && h('p', { class: 'res-vs' + (vs.beat ? ' beat' : '') }, vs.text);
    if (vs?.beat) A.services?.challengeBeaten();
    this.challengeRaced(vs);
    if (trialCc) buttons.push(trialBoards(this, track, trialCc));
    const screen = finishScreen(this, { results, gp, track, trialCc, trialBest, records, vsLine, guide, buttons:buttons.filter(Boolean),
      cup:A.gp?.cup, badges:!trialCc && recordBadges(records, i => names?.[i] ?? A.playerName(i)), phones:!!A.input.phones, waiting:A.online?.friendsWaiting() });
    const { el } = screen;
    const onRoom = privateResult ? r => {
      refreshPeople(this,el);
      buttons[2].hidden = multiScreen(r);
    } : undefined;
    if (onRoom && privateRoom(A)) onRoom(A.online.room);
    return { ...screen, leaveBy, onRoom, onWaiting, onClose() { stopInstall?.(); screen.onClose(); } };
  }

  s_cupResults({ cup, standings, playerRanks, stars }) {
    const A = this.app, best = Math.min(...playerRanks);
    const mine = standings.find(s => s.isPlayer && standings.indexOf(s) + 1 === best);
    const vs = mine && verdict(A.flow?.challenge, { cupId: cup.id, points: mine.points });
    if (vs?.beat) A.services?.challengeBeaten();
    this.challengeRaced(vs);
    const share = this.cupShare(cup, standings, best), leave = this.btn('Main menu', () => A.quitToMenu(), { command: 'main' });
    const replay = this.btn('Replay cup', () => A.online?.friendsWaiting() ? A.online.playTogether() : A.restartCup(), { def: true, command: 'replayCup' });
    const onWaiting = () => { replay.querySelector('.btn-label').textContent = A.online?.friendsWaiting() ? 'Race together' : 'Replay cup'; };
    onWaiting();
    replay.classList.add('go');
    const results = standings.map((r,i) => ({ ...r, rank:i + 1, playerIndex:A.flow.racers.indexOf(r.racer.id), places:A.gp?.places?.[r.racer.id] }));
    const screen = finishScreen(this, { results, final:true, cup, track:TRACK_BY_ID[cupTracks(cup).at(-1)], stars:best === 1 && starRow(stars),
      vsLine:vs && h('p', { class:'res-vs' + (vs.beat ? ' beat' : '') }, vs.text),
      buttons:[replay, ...(share || []), this.btn('Change racer', () => A.backToRacers(), { command:'racers' }), leave] });
    return { ...screen, onWaiting, leaveBy:{ button:leave, ask:true } };
  }

  /* ---------- options ---------- */
  s_tv(params) { return tvGuide(this, params); }
  s_together(params) { return tvGuide(this, params, true); }

  s_language() {
    const rows = languageRows(() => this.back());
    for (const row of rows) {
      row.className = 'opt';
      row.dataset.f = '';
      if (row.getAttribute('aria-pressed') === 'true') row.dataset.default = '';
    }
    return { el: h('div', {}, this.header('Language'), h('div', { class: 'panel language-list' }, rows)) };
  }

  s_options() {
    const A = this.app, S = A.save.settings;
    const stepper = (label, key, fmt, step = 0.1, min = 0, max = 1) => {
      const val = h('b', { 'aria-live': 'polite' }, fmt(S[key]));
      const meter = h('input', { class: 'meter', type: 'range', min, max, step, value: S[key], 'aria-label': label,
        onkeydown: e => { if (e.key.startsWith('Arrow')) e.stopPropagation(); },
        oninput: () => set(meter.valueAsNumber) });
      const draw = () => { meter.value = S[key]; val.textContent = fmt(S[key]); };
      draw();
      const set = value => { S[key] = Math.round(Math.min(max, Math.max(min, value)) * 100) / 100; draw(); A.save.write(); A.applySettings(); A.audio?.ui('move'); };
      const change = (d, symbol) => h('button', { 'data-f': true, 'aria-label': translate(d < 0 ? 'Decrease {setting}' : 'Increase {setting}', { setting: locale === 'en' ? label.toLowerCase() : translate(label) }), onclick: () => set(S[key] + d * step) }, symbol);
      return h('div', { class: 'opt volume' }, h('span', {}, label, meter), h('div', { class: 'opt-ctl' }, change(-1, '−'), val, change(1, '+')));
    };
    const cycle = (label, key, options, values = S, then = null) => {
      const val = h('b', {}, options.find(o => o[0] === values[key])?.[1] || '');
      const set = d => {
        const i = options.findIndex(o => o[0] === values[key]);
        const [value, name] = options[(i + d + options.length) % options.length];
        values[key] = value; val.textContent = name;
        if (options === onoff) row.setAttribute('aria-pressed', String(value));
        if (values === S) A.save.write();
        A.applySettings(); A.audio?.ui('move'); then?.(value);
      };
      const row = h('button', { class: 'opt', 'data-f': true, 'data-adjust': true, onclick: () => set(1) }, h('span', {}, label), h('div', { class: 'opt-ctl' }, val));
      if (options === onoff) row.setAttribute('aria-pressed', String(values[key]));
      row.addEventListener('adjust', e => set(e.detail)); return row;
    };
    // touch settings only where there is a touch screen (inside an app, the app says: never on a TV, a Deck only once touched)
    // and not while the phone's game plays on a TV, where a controller drives it; moving between the two redraws this screen
    const using = P.display.using, onoff = [[true, 'On'], [false, 'Off']], touch = touchHere();
    const session = A.attract ? null : A.session;
    const guided = session?.config?.quick;
    const touchSteering = P.display.touchAvailable && (session ? !!session.touch : hasTouchScreen());
    const pct = v => Math.round(v * 100) + '%';
    const offs = [];   // listeners to drop when Options closes
    // full screen is a row like the others; it follows the browser's own state (or the app window's), since Esc, F11, and
    // the window's own button change it too
    const fullScreenRow = () => {
      const val = h('b', {}, P.fullscreen.isOn() ? 'On' : 'Off');
      const sync = () => { val.textContent = P.fullscreen.isOn() ? 'On' : 'Off'; row.setAttribute('aria-pressed', String(P.fullscreen.isOn())); };
      const set = () => { A.fullscreen(!P.fullscreen.isOn()); A.audio?.ui('move'); if (P.native) sync(); };
      const row = h('button', { class: 'opt', 'data-f': true, onclick: set }, h('span', {}, 'Full screen'), h('div', { class: 'opt-ctl' }, val));
      sync();
      if (P.native) offs.push(P.on('window', sync));
      else { document.addEventListener('fullscreenchange', sync); offs.push(() => document.removeEventListener('fullscreenchange', sync)); }
      return row;
    };
    /* rows that come and go with what is connected while Options is open: Controller, Keyboard (a phone or a tablet has one
       once a key is pressed), Vibration (6.1: only where it does something now), and the current TV connection. */
    const vibRow = cycle('Vibration', 'rumble', onoff, S, on => { if (on) A.haptics.sample(); else A.input.stopRumble(); });
    // the key and button mappings live on their own screens (below); these rows are the doors
    const door = (label, what, screen) => h('button', { class: screen === 'phoneOptions' ? 'opt pj-pair' : 'opt', 'data-f': true, onclick: () => {
      // Only ask which screen to use on a phone or tablet. Paired phones still need Disconnect.
      const pair = screen === 'phoneOptions' && !canBeController() && !A.input.phones?.ids().length;
      this.open(pair ? 'pair' : screen);
    } }, h('span', {}, label), h('div', { class: 'opt-ctl' }, h('b', {}, what)));
    const tvRow = tvDevice() && door('Play on TV', '', 'tv');
    const keyRow = door('Keyboard', 'Keys…', 'keyboard'), padRow = door('Controller', 'Buttons…', 'pad');
    // on a phone, tricks are a flick of the phone or automatic; with no motion sensor there they are always automatic, so
    // only a controller has the plain switch, as everywhere else
    const flicks = touch && A.canFlick();
    const tricksRow = flicks ? cycle('Tricks', 'flickTrick', [[true, handheldWord() === 'tablet' ? 'Flick tablet' : 'Flick phone'], [false, 'Automatic']]) : cycle('Automatic tricks', 'autoTrick', onoff);
    const live = () => {
      keyRow.hidden = !hasKeyboard(); padRow.hidden = !A.input.hasPad();
      tricksRow.hidden = touch && !flicks && !A.input.hasPad();
      vibRow.hidden = !canVibrate();
      if (tvRow) tvRow.querySelector('b').textContent = using === 'external' ? 'On' : P.display.external ? 'Ready' : 'Set up';
      if (this.screen?.spec.name === 'options' && this.focusEl?.hidden) this.focus(this.screen.el.querySelector('[data-f]:not(.back)'), false);
    };
    live();
    // installing is a row too, wherever the browser allows it; the label says what tapping does here
    const installRow = () => {
      const spec = installButton({ on: 'options' }); if (!spec) return null;
      spec.seen();
      const row = h('button', { class: 'opt', 'data-f': true, onclick: () => { spec.act(row); A.audio?.ui('move'); } }, h('span', {}, 'Install app'), h('div', { class: 'opt-ctl' }, h('b', {}, spec.steps ? 'Guide' : 'Install')));
      return row;
    };
    /* the App Store's edition: the switch for play statistics, which starts on */
    const erase = (!A.session || A.attract) && h('button', { class: 'opt', 'data-f': true, hidden: !hasOnlineData(), onclick: () => this.open('erase') }, h('span', {}, 'My online data'), h('div', { class: 'opt-ctl' }, h('b', {}, 'Delete…')));
    const statsRow = () => {
      const val = h('b');
      const row = h('button', { class: 'opt', 'data-f': true, onclick: () => { A.shareStatistics(!sharing()); refresh(); A.audio?.ui('move'); } },
        h('span', { class: 'diagnostics' }, 'Share diagnostics', h('small', {}, 'Play stats and crash reports help me fix bugs.')), h('div', { class: 'opt-ctl' }, val));
      const refresh = () => {
        if (erase) erase.hidden = !hasOnlineData();
        row.disabled = P.has('statistics') && P.statistics === undefined;
        row.setAttribute('aria-pressed', String(sharing()));
        val.textContent = row.disabled ? '…' : sharing() ? 'On' : 'Off';
      };
      refresh();
      offs.push(P.on('statistics', refresh));
      return row;
    };
    const store = P.edition === 'store';
    // the website's pages about the game, from inside an app, which has no address bar or footer to reach them by: opened in
    // the browser, or with none (a TV), the address to open elsewhere
    // (in a Steam Deck's gaming mode a browser opens behind the game)
    const pageRow = (label, page) => P.has('openExternal') && P.form !== 'handheld'
      ? h('button', { class: 'opt', 'data-f': true, onclick: () => { A.audio?.ui('select'); P.openExternal(`https://${SITE}/${page}/`); } }, h('span', {}, label), h('div', { class: 'opt-ctl' }, h('b', {}, 'Open…')))
      : (P.form === 'tv' || P.form === 'handheld') && h('div', { class: 'opt address' }, h('span', {}, label), h('div', { class: 'opt-ctl' }, h('b', {}, `${SITE}/${page}`)));
    const group = (id, name, ...rows) => h('section', { class: 'opt-group opt-' + id }, sectionTitle(id, name), rows);
    const el = h('div', {}, this.header('Options'), h('div', { class: 'panel options' },
      h('div', { class: 'opt-column' },
        group('sound', 'Audio', stepper('Music', 'music', pct), stepper('Sound effects', 'sfx', pct), soundOutputRow(A) ?? outputRow(A, offs)),
        group('display', 'Display',
          cycle('Graphics', 'quality', [['auto', 'Automatic'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']]),
          cycle('Speed unit', 'speedUnit', [['auto', translate('Automatic') + ' (' + automaticSpeedUnit() + ')'], ['km/h', translate('km/h')], ['mph', translate('mph')]]),
          tvRow, P.fullscreen.supported && fullScreenRow(), cycle('Camera shake', 'shake', onoff))),
      h('div', { class: 'opt-column' },
        group('wheel', 'Driving', keyRow, padRow,
          !session && !A.online?.room && A.canPair() && door('Phone controllers', 'Pair', 'phoneOptions'), vibRow, tricksRow,
          guided ? cycle('Steering assist', 'guideAssist', onoff, session.config)
            : session?.config?.mode !== 'timetrial' && cycle('Steering assist', touchSteering ? 'touchSteer' : 'smartSteer', onoff),
          touch && door('Advanced steering', STEERING[S.touchHandling].name, 'steering'),
          touch && cycle('Automatic accelerate', 'autoGo', onoff),
          touch && (!guided || A.input.tilt.available) && cycle('Tilt to steer', 'tilt', onoff),
          touch && door('Gas pedal', S.gasLeft ? 'Left' : 'Right', 'gasPedal')),
        group('info', 'Game', !session && !A.online?.room && door('Language', languages[locale], 'language'), newVersionRow(A, offs), installRow(), store && statsRow(),
          // Only where there is something to delete, and not from a race's pause menu.
          erase,
          P.native && pageRow('Privacy policy', 'privacy'), P.native && pageRow('Support', 'support'), detailsRow(A)))));
    // a controller connecting or leaving, a first key press, or a TV attached or detached redraws those rows in place
    offs.push(this._onHeld(live), P.on('display', () => { if (P.display.using === using) live(); else A._redrawOptions(); }));
    return { el, onClose: () => offs.forEach(off => off()) };
  }

  /** Delete my online data: asks once, then says it is done. */
  s_erase() {
    const A = this.app, title = h('h1', {}, 'Delete your online data?'), line = h('p', { role: 'status' }, 'Your online name, valuation, shared results, and diagnostics will be gone for good. Trophies and best times stay on this device.');
    let busy = false;
    const no = this.btn('Cancel', () => this.back(), { def: true });
    const yes = this.btn('Delete my data', async () => {
      if (busy) return;
      busy = true; no.disabled = true; yes.querySelector('.btn-label').textContent = 'Deleting…';
      try {
        await deleteOnlineData(A);
        title.textContent = 'Your online data is deleted';
        line.textContent = 'Race online again whenever you like. You’ll start as a new player.';
        yes.remove(); no.disabled = false; no.querySelector('.btn-label').textContent = 'Done';
      } catch {
        line.textContent = 'Can’t reach the online server. Try again in a moment.';
        no.disabled = false; yes.querySelector('.btn-label').textContent = 'Try again';
      }
      busy = false;
      if (this.screen?.el === el) this.focus(no, false);
    }, { cls: 'danger' });
    const el = h('div', {}, h('div', { class: 'panel narrow erase' }, title, line, yes, no));
    return { el, onBack: () => (busy ? false : undefined) };
  }

  s_keyboard({ layout = 'kb' } = {}) {
    const A = this.app, input = A.input, bindings = input.keyBinds;
    const rows = new Map(), list = h('div', { class: 'key-rows' });
    const title = h('h2', { id: 'key-title' }), instruction = h('p', { id: 'key-instruction' });
    const error = h('p', { class: 'key-error', role: 'alert' });
    let field = null, clearNotice;
    const save = message => {
      A.save.set('keyBinds', bindings);
      draw();
      clearNotice = A.menuNotice(message);
    };
    const clearCapture = () => {
      input.captureKey = null;
      field = null;
      prompt.close();
    };
    const finish = message => {
      const { action, slot } = field;
      clearCapture();
      if (message) save(message);
      const buttons = rows.get(action).querySelectorAll(message ? '.key-bind' : 'button');
      this.focus(buttons[slot] || buttons[buttons.length - 1], false);
    };
    const remove = this.btn('Remove key', () => {
      if (!field || remove.hidden) return;
      bindings[layout][field.action].splice(field.slot, 1);
      finish('Alternate key removed.');
    }, { cls: 'small danger', sub: 'Delete' });
    const cancel = this.btn('Cancel', () => finish(), { cls: 'small', sub: 'Esc', back: true });
    cancel.autofocus = true;
    const prompt = h('dialog', { class: 'panel key-prompt', 'aria-labelledby': title.id, 'aria-describedby': instruction.id,
      oncancel: e => { e.preventDefault(); finish(); } }, title, instruction, error, h('div', { class: 'foot' }, remove, cancel));
    const capture = (action, slot) => {
      const key = bindings[layout][action][slot];
      field = { action, slot };
      clearNotice?.();
      input.keys.clear();
      title.textContent = KEY_ACTIONS[action];
      if (!key) instruction.textContent = translate('Press a key to add it.');
      else {
        const [before, after] = translate('Press a new key to replace {key}').split(/\{key\}/);
        instruction.replaceChildren(before, h('kbd', { class: 'key-bind' }, keyLabel(key)), after);
      }
      remove.hidden = !key || slot === 0;
      error.textContent = '';
      prompt.showModal();
      input.captureKey = code => {
        if (code === 'Escape') { finish(); return; }
        if ((code === 'Backspace' || code === 'Delete') && !remove.hidden) { remove.click(); return; }
        const result = bindKey(bindings, layout, action, slot, code);
        if (!result.ok) { error.textContent = result.message; return; }
        finish(result.message);
      };
    };
    const draw = () => {
      for (const [action, row] of rows) {
        const name = KEY_ACTIONS[action], keys = bindings[layout][action];
        const values = keys.map((code, i) => {
          const key = keyLabel(code);
          const button = h('button', { class: 'key-bind', 'data-f': true, onclick: () => capture(action, i),
            'aria-label': translate(i === 0 ? 'Change {action}, primary key {key}' : 'Change {action}, alternate key {key}',
              { action: locale === 'en' ? name.toLowerCase() : translate(name), key }) }, key);
          return i ? h('span', { class: 'key-option' }, h('span', { class: 'key-or' }, translate('or')), button) : button;
        });
        row.replaceChildren(h('span', { class: 'key-action' }, name), h('div', { class: 'key-values' }, values));
        if (keys.length < 4) row.append(h('button', { class: 'key-add', 'data-f': true, 'aria-label': translate('Add key for {action}', { action: locale === 'en' ? name.toLowerCase() : translate(name) }),
          onclick: () => capture(action, keys.length) }, 'Add key'));
      }
    };
    for (const action of Object.keys(KEY_ACTIONS)) {
      const row = h('div', { class: 'key-row' });
      rows.set(action, row); list.append(row);
    }
    draw();
    const profiles = Object.entries(KEY_LAYOUTS).map(([id, label]) => {
      const b = h('button', { class: 'seg-btn', 'data-f': true, 'data-default': id === layout, onclick: () => {
        clearNotice?.();
        layout = id;
        for (const [other, elem] of profiles) selected(elem, other === id);
        draw();
      } }, label);
      selected(b, id === layout); return [id, b];
    });
    const reset = this.btn('Restore this layout', () => {
      const changes = resetKeys(bindings, layout);
      save(translate('{layout} defaults restored. {changes}', { layout: translate(KEY_LAYOUTS[layout]), changes }).trim());
    }, { cls: 'small' });
    const el = h('div', {}, this.header('Keyboard', 'Choose a key to change it. Players 1 and 2 share one keyboard.'),
      h('div', { class: 'panel key-panel' }, h('div', { class: 'seg key-profiles' }, profiles.map(([, b]) => b)), list,
        h('div', { class: 'foot' }, reset, this.btn('Done', () => this.back(), { cls: 'go small', back: true }))), prompt);
    return { el, onClose: clearCapture, onBack: () => { if (field) { finish(); return false; } }, onAction: action => {
      if (!field) {
        // Keep Add key reachable even when a narrow screen puts it above the keys.
        const row = this.focusEl?.closest('.key-row');
        if (row && (action === 'left' || action === 'right')) {
          const buttons = [...row.querySelectorAll('button')];
          const next = buttons[buttons.indexOf(this.focusEl) + (action === 'left' ? -1 : 1)];
          if (next) this.focus(next);
          return true;
        }
        // The shared layouts may have no keys directly below their selector.
        if (action !== 'down' || !this.focusEl?.closest('.key-profiles')) return false;
        this.focus(list.querySelector('button'));
        return true;
      }
      if (action === 'back' || action === 'pause') finish();
      else if (action === 'left' && !remove.hidden) this.focus(remove);
      else if (action === 'right') this.focus(cancel);
      else if (action === 'confirm') this.focusEl.click();
      return true;
    } };
  }

  /* ---------- controller buttons ----------
     One diagram, six rows, one name per button (issue #194). Pressing a
     physical button lights it on the diagram and names it in the readout;
     tapping a row (or holding controller confirm on it) makes the row itself
     listen for the next press — there are no per-row Remap links. Menus
     derive confirm/back from the Accelerate/Brake buttons, so they are not
     rows of their own. The "also" buttons keep working but are never shown. */
  s_pad({ device } = {}) {
    const A = this.app, S = A.save.settings, input = A.input;
    const persist = () => { S.padBinds = JSON.parse(JSON.stringify(input.padBinds)); S.padSteer = input.padSteer; A.save.write(); A.applySettings(); };
    let fam;
    const idlePrompt = 'Choose an action to change its button.';
    const readout = h('div', { class: 'pad-readout', role: 'status' }, idlePrompt);
    const diagram = h('div', { class: 'pad-diagram-wrap', html: PAD_SVG });
    const btnEls = new Map();
    diagram.querySelectorAll('[data-btn]').forEach(el => btnEls.set(+el.dataset.btn, el));
    const pedalNote = 'Triggers give you gradual acceleration and braking when set as pedals.';
    const note = h('p', { class: 'pad-note' }, pedalNote);
    let capturing = null, capturePad = null, releasePad = null, hold = null;
    const preferred = device || input.lastDevice;
    let displayPad = preferred.startsWith('pad') ? Number(preferred.slice(3)) : null;
    let previous = new Map(), flashN = -1, flashUntil = 0;
    const rows = new Map();
    const labelOf = id => PAD_ACTIONS.find(a => a.id === id).label;
    const drawRow = a => {
      const r = rows.get(a.id); if (!r) return;
      r.el.classList.toggle('capturing', capturing === a.id);
      r.name.textContent = capturing === a.id ? 'Press a button…' : buttonName(input.padBinds[a.id][0], fam);
      r.name.classList.toggle('listening', capturing === a.id);
    };
    const drawAll = () => { for (const a of PAD_ACTIONS) drawRow(a); };
    const setFamily = (f, changedPad) => {
      if (!changedPad && f === fam) return;
      note.textContent = displayPad == null ? pedalNote : translate('Tap a button to identify it. Hold {button} on a row to change it.', { button: translate(buttonName(0, f)) });
      fam = f;
      labelPad(diagram, fam);
      drawAll();
    };
    const startCapture = (id, pad = null) => {
      hold = null; capturing = id; capturePad = pad; releasePad = pad;
      readout.textContent = translate('Press a button for {action}.', { action: translate(labelOf(id)) });
      drawAll();
    };
    const endCapture = (msg, heldPad = null) => {
      capturing = null; capturePad = null; releasePad = heldPad;
      readout.textContent = msg; drawAll();
    };
    const doBind = (id, n, heldPad = null) => {
      const res = applyPadBind(input.padBinds, id, n);
      let msg = translate('{action} is now the {button} button.', { action: translate(labelOf(id)), button: translate(buttonName(n, fam)) });
      if (res.swapped) msg += ' ' + translate('It swapped with {action}.', { action: translate(labelOf(res.swapped)) });
      persist(); A.audio?.ui('select'); endCapture(msg, heldPad);
    };
    const usesButton = (action, n) => input.padBinds[action].includes(n) || !!input.pedals[action]?.includes(n);
    const showPress = n => {
      const acts = PAD_ACTIONS.filter(a => usesButton(a.id, n)).map(a => a.label);
      readout.textContent = `${translate(buttonName(n, fam))} — ${acts.length ? acts.map(a => translate(a)).join(' · ') : translate('not used')}`;
      flashN = n; flashUntil = performance.now() + 650;
    };
    /* Tapping a button on the diagram does what pressing it does — and while a
       row is listening, tapping the diagram is a way to bind without a pad. */
    for (const [n, el] of btnEls) el.addEventListener('click', () => { if (capturing) doBind(capturing, n); else showPress(n); });
    // One raw sample feeds both discovery and navigation. A binding owns the
    // complete press (including its release) before menus see another edge.
    const poll = gps => {
      const active = new Map();
      let fresh = null, connected = null;
      for (const gp of gps) {
        if (!gp?.connected) continue;
        connected ||= gp;
        const down = gp.buttons.flatMap((b, i) => b.pressed || b.value > 0.5 ? [i] : []);
        active.set(gp.index, down);
        if (capturePad != null && gp.index !== capturePad) continue;
        const n = down.find(n => !previous.get(gp.index)?.includes(n));
        if (n != null && !fresh) fresh = { n, gp };
      }
      const shown = fresh?.gp || (active.has(displayPad) ? gps[displayPad] : connected);
      const changedPad = displayPad !== (shown?.index ?? null);
      if (changedPad) {
        flashN = -1;
        if (!capturing) readout.textContent = idlePrompt;
      }
      displayPad = shown?.index ?? null;
      setFamily(padFamily(shown?.id, shown?.index), changedPad);
      const pressed = active.get(displayPad) || [];
      if (hold) {
        const down = active.get(hold.pad);
        if (down?.length !== 1 || down[0] !== 0 || this.focusEl !== rows.get(hold.action).el) hold = null;
        else if (performance.now() - hold.start >= 600) startCapture(hold.action, hold.pad);
      }
      const block = !!capturing || releasePad != null;
      if (capturing && capturePad != null && !active.has(capturePad)) endCapture('Controller disconnected.');
      if (releasePad != null) {
        if (!active.get(releasePad)?.length) releasePad = null;
      } else if (capturing && fresh) doBind(capturing, fresh.n, fresh.gp.index);
      else if (!capturing && fresh) showPress(fresh.n);
      const lit = new Set([...pressed, ...(performance.now() < flashUntil ? [flashN] : [])]);
      for (const [n, el] of btnEls) el.classList.toggle('lit', lit.has(n));
      for (const a of PAD_ACTIONS) rows.get(a.id)?.el.classList.toggle('hit', !capturing && [...lit].some(n => usesButton(a.id, n)));
      previous = active;
      return block;
    };
    const list = h('div', { class: 'pad-rows' }, PAD_ACTIONS.map(a => {
      const name = h('span', { class: 'bind-name' });
      const el = h('button', { class: 'pad-row', 'data-f': true, 'data-default': a === PAD_ACTIONS[0], 'data-action': a.id, onclick: () => { if (capturing === a.id) endCapture('Binding canceled.'); else if (!capturing) startCapture(a.id); } },
        h('span', { class: 'pad-label' }, a.label), name);
      rows.set(a.id, { el, name });
      return el;
    }));
    // steering: three plain choices, the current one filled in
    const segBtns = new Map();
    const drawSteer = () => {
      for (const [id, b] of segBtns) {
        b.classList.toggle('sel', input.padSteer === id);
        b.setAttribute('aria-pressed', String(input.padSteer === id));
      }
    };
    const steerRow = h('div', { class: 'pad-steer' }, h('span', { class: 'pad-label' }, 'Steering'),
      h('div', { class: 'seg' }, STEER_CHOICES.map(([id, label]) => { const b = h('button', { class: 'seg-btn', 'data-f': true, onclick: () => { input.padSteer = id; persist(); drawSteer(); A.audio?.ui('move'); } }, label); segBtns.set(id, b); return b; })));
    const el = h('div', {}, this.header('Controller'),
      h('div', { class: 'panel pad' }, diagram, readout, list, steerRow,
        note,
        h('div', { class: 'foot' }, this.btn('Reset to defaults', () => { input.padBinds = defaultPadBindings(); input.padSteer = 'both'; drawSteer(); persist(); endCapture('Back to the standard layout.'); A.audio?.ui('back'); }), this.btn('Done', () => this.back(), { cls: 'go', back: true }))));
    // Draw the right labels immediately, even if the first input poll is delayed.
    // Leave button edges to poll so opening the menu cannot capture a held press.
    const pads = gamepads(), first = pads[displayPad] || pads.find(Boolean);
    displayPad = first?.index ?? null;
    setFamily(padFamily(first?.id, first?.index), true);
    drawSteer();
    return {
      el,
      onOpen: () => { input.padEditor = { poll, exclusive: () => !!capturing || releasePad != null }; },
      onClose: () => { input.padEditor = null; },
      onAction: (a, dev) => {
        if (capturing) {
          if (a === 'back' && !String(dev).startsWith('pad')) endCapture('Binding canceled.');
          return true;
        }
        if (a === 'confirm' && String(dev).startsWith('pad') && this.focusEl?.classList.contains('pad-row')) {
          hold = { action: this.focusEl.dataset.action, pad: Number(dev.slice(3)), start: performance.now() };
          return true;
        }
        return false;
      },
    };
  }

  s_steering({ shortcut = false } = {}) {
    const A = this.app, S = A.save.settings, previous = S.touchHandling;
    const title = sectionTitle('wheel', ''), copy = h('p');
    const detail = h('div', { class: 'panel steering-detail', 'aria-live': 'polite', 'aria-atomic': 'true' }, title, copy);
    const preview = id => {
      const mode = STEERING[id];
      if (copy.textContent === mode.detail) return;
      title.replaceChildren(icon('wheel'), mode.name);
      copy.textContent = mode.detail;
    };
    const choose = id => {
      if (id !== S.touchHandling) {
        A.save.set('touchHandling', id);
        A.applySettings();
        A.audio?.ui('move');
      }
      choices.forEach((button, i) => selected(button, HANDLING[i] === id));
      preview(id);
    };
    const choices = HANDLING.map(id => {
      const mode = STEERING[id];
      const button = h('button', {
        class: 'chip', 'data-f': true, 'data-default': id === previous, 'aria-description': mode.detail,
        onmenufocus: () => preview(id), onpointerenter: e => { if (e.pointerType === 'mouse') preview(id); },
        onclick: () => choose(id),
      }, h('strong', {}, mode.name), h('span', {}, mode.cue));
      selected(button, id === previous);
      return button;
    });
    const grid = h('div', { class: 'steering-grid', role: 'group', 'aria-label': 'Touch steering',
      onpointerleave: e => { if (e.pointerType === 'mouse') preview(S.touchHandling); },
      onfocusout: e => { if (!grid.contains(e.relatedTarget)) preview(S.touchHandling); },
    }, choices);
    const head = this.header('Advanced steering');
    const ask = h('p', { class: 'steering-ask' }, 'I’m testing six ways to steer on a touchscreen. Try each one for a few races, then tell me which you prefer.');
    const action = shortcut ? this.btn('Quick Race', () => this.beginEvent('vs'), { cls: 'go' })
      : this.btn('Done', () => this.back(), { cls: 'go', back: true });
    preview(previous);
    return {
      el: h('div', {}, head, h('div', { class: 'steering-picker' }, ask, grid, detail, action)),
      onClose() {
        if (S.touchHandling !== previous) track('steering_choice', { from: previous, steering: S.touchHandling, race: A.attract ? undefined : A.session?.tally?.base.race });
      },
    };
  }

  s_gasPedal() {
    const A = this.app, S = A.save.settings;
    const head = this.header('Gas pedal', 'Choose a side, then try the controls below.');
    const stage = h('div', { class: 'pedal-demo' });
    // Practice with the race gestures, isolated from any kart behind the pause menu.
    const demo = new TouchControls(stage, { touch: {}, motion: { seq: 0 }, tilt: {} }, {}, {
      gasLeft: S.gasLeft, handling: S.touchHandling, haptics: A.haptics,
      practice(zone) {
        const label = zone.querySelector('h2');
        label.textContent = 'Item used';
        clearTimeout(label.timer);
        label.timer = setTimeout(() => { label.textContent = label.dataset.title; }, 750);
      },
    });
    const guide = (title, ...lines) => h('div', { class: 'pedal-guide' }, h('h2', { 'data-title': title, 'aria-live': 'polite' }, title), lines.map(line => h('p', {}, line)));
    demo.$.steerZone.append(guide('Steer', 'Slide left or right', 'Tap to use an item'));
    demo.$.pedalZone.append(guide(S.autoGo ? 'Auto gas' : 'Hold to go', 'Flick up to use an item', 'Pull down to brake and hold to reverse'));
    const choose = left => {
      if (left === S.gasLeft) return;
      A.save.set('gasLeft', left);
      A.session?.touch?.setGasLeft(left);
      demo.setGasLeft(left); draw(); A.audio?.ui('move');
    };
    const sides = [true, false].map(left => h('button', { class: 'chip', 'data-f': true, 'data-default': left === S.gasLeft,
      onclick: () => choose(left) }, left ? 'Left' : 'Right'));
    const draw = () => sides.forEach((button, i) => selected(button, S.gasLeft === (i === 0)));
    draw();
    const choices = h('div', { class: 'chips', role: 'group', 'aria-label': 'Gas pedal side' }, sides);
    head.append(this.btn('Done', () => this.back(), { cls: 'go small', back: true }));
    return { el: h('div', {}, head, h('div', { class: 'pedal-picker' }, choices, stage)), onClose: () => demo.dispose() };
  }

  /* ---------- how to play ---------- */
  s_howto() {
    // only the controls this player has: touch where there is a touch screen, keys where there is a keyboard, a controller
    // while one is connected, and a TV's remote while none is. They come and go while the screen is up
    const input = this.app.input, touch = touchHere();
    const key = (...k) => h('span', { class: 'keys' }, k.map(x => h('kbd', {}, x)));
    const padRows = () => {
      const b = padGuide(input);
      return [['Steer', b.steer], ['Accelerate', b.gas], ['Drift and hop', b.drift], ['Use item', b.item],
        ['Brake and reverse', b.brake], ['Look behind', b.rear], ['Rescue', b.rescue], ['Pause', b.pause]];
    };
    const remoteRows = [['Steer', 'Left or Right'], ['Accelerate', 'Automatic'], ['Tricks', 'Automatic'], ['Use item', 'Select'], ['Brake and reverse', 'Down'],
      ['Pause', P.os === 'tvos' ? 'Menu or Back' : 'Back']];   // Apple's older remote says Menu, its newer one has an arrow
    const keyboardHelp = layout => {
      const keys = input.keyBinds[layout], rescue = rescueKey(layout, input.keyBinds);
      return [...Object.entries(KEY_ACTIONS).map(([action, label]) => [label, key(...keys[action].map(keyLabel))]), rescue && ['Rescue', key(keyLabel(rescue))], ['Pause', key('Esc')]].filter(Boolean);
    };
    const tips = () => {
      const coins = ['Collect coins', 'Each coin raises your top speed, up to ten.'];
      const draft = ['Follow closely', 'Stay right behind a kart until the boost kicks in, then pull out to pass.'];
      if (kind === 'remote') return [coins, draft];   // the remote has no drift or trick button
      const onTouch = kind === 'touch';
      const handling = onTouch && this.app.save.settings.touchHandling;
      const turn = handling === 'linear' ? 'Slide past the end. Straighten up when sparks fly.' : onTouch ? 'Steer hard into a turn. Straighten up when sparks fly.' : 'Hold drift in a turn. Release when sparks fly.';
      const drift = ['Drift for speed', translate(turn) + ' ' + translate('Blue gives a short boost, orange lasts longer, and purple lasts longest.')];
      const manual = onTouch ? this.app.flickChosen() : !this.app.save.settings.autoTrick;
      const trick = onTouch ? (handheldWord() === 'tablet' ? 'Flick your tablet at takeoff' : 'Flick your phone at takeoff') : 'Press drift at takeoff';
      const ramps = ['Trick off ramps', manual ? translate('{action} for a boost on landing.', { action: translate(trick) }) : 'Automatic tricks boost you on landing.'];
      if (handling === 'grip') return [coins, draft, ramps];
      return onTouch ? [drift, coins, draft, ramps] : [drift, ramps, coins, draft];
    };
    const shared = this.app.session?.config?.players?.length > 1 && !this.app.attract && !input.assign.includes('kb');   // (one keyboard player among phones has the whole keyboard)
    const kinds = () => {
      const list = [touch && ['touch', 'Touch'], input.remoteAlone() && ['remote', 'Remote'],
        ...(!hasKeyboard() ? [] : shared ? [['kb1', 'Keyboard P1'], ['kb2', 'Keyboard P2']] : [['kb', 'Keyboard']]), input.hasPad() && ['pad', 'Controller']].filter(Boolean);
      return list.length ? list : [['pad', 'Controller']];   // a phone whose game is on the TV, and whose controller has just left
    };
    let kind = input.lastDevice.startsWith('pad') ? 'pad' : '', chips = [];
    const content = h('div');
    const show = () => {
      if (kind === 'touch') content.replaceChildren(touchDiagram(this.app));
      else {
        const rows = kind === 'pad' ? padRows() : kind === 'remote' ? remoteRows : keyboardHelp(kind);
        content.replaceChildren(h('table', { class: 'ctl' }, h('tbody', {}, rows.map(([label, how]) => h('tr', {}, h('th', {}, label), h('td', {}, h('span', { class: 'ctl-how' }, how)))))));
      }
      tipList.replaceChildren(...tips().map(t => h('li', {}, h('b', {}, t[0]), h('span', {}, t[1]))));
      for (const [id, button] of chips) { button.classList.toggle('sel', id === kind); button.setAttribute('aria-pressed', String(id === kind)); }
    };
    const chipRow = h('div', { class: 'chips' }), tipList = h('ul', { class: 'tips' }), buttons = this.btn('Controller buttons', () => this.open('pad'));
    const draw = () => {
      const list = kinds(), same = list.length === chips.length && list.every(([id], i) => id === chips[i][0]);
      buttons.hidden = !input.hasPad();
      if (!list.some(([id]) => id === kind)) kind = list[0][0];
      if (!same) {
        chips = list.map(([id, label]) => [id, h('button', { class: 'chip', 'data-f': true, onclick: () => { kind = id; show(); } }, label)]);
        chipRow.replaceChildren(...(chips.length > 1 ? chips.map(([, b]) => b) : []));   // one kind of control: nothing to choose
      }
      show();
      if (this.screen?.el === el && (!this.focusEl?.isConnected || this.focusEl.hidden)) this.focus(el.querySelector('[data-default]'), false);
    };
    const controls = h('div', { class: 'panel' }, h('div', { class: 'howto-head' }, h('h3', {}, 'Controls'), chipRow), content);
    const el = h('div', {}, this.header('How to play'), h('div', { class: 'howto' + (touch ? ' touch' : '') },
      controls,
      h('div', { class: 'panel' }, h('h3', {}, 'Go faster'), tipList),
      installPanel()),
      h('div', { class: 'foot' }, this.btn('Done', () => this.back(), { cls: 'go', def: true, back: true }), buttons, this.btn('See the items', () => this.open('items', { kind })),
        this.btn('Play together', () => this.open('together'), { cls: 'together-help' }),
        tvDevice() && this.btn('Play on TV', () => this.open('tv'), { cls: 'tv-help' })));
    draw();
    return { el, onClose: this._onHeld(draw) };
  }

  /* ---------- the items: what each one is called, and what it does ---------- */
  s_items({ kind }) {
    const list = Object.values(ITEMS);
    // Keep the longer guide separate from the quick descriptions beside the race item slot.
    const input = this.app.input;
    kind ??= input.remoteAlone() ? 'remote' : input.lastDevice.startsWith('pad') ? 'pad' : touchHere() ? 'touch' : 'kb';
    const backShot = kind === 'pad' ? 'To fire backward, pull the left stick back.'
      : kind === 'touch' ? 'To shoot backward, brake and tap the steering side.'
      : kind === 'remote' ? 'Hold Down and press Select to fire backward.'
      : 'To fire backward, let off the gas and hold the brake.';
    const help = {
      boost: ['One quick burst of speed.', 'Boost onto the grass to cut a corner.'],
      boost3: ['Three boosts to use one at a time.', 'Let each burst finish before you use the next.'],
      golden: ['Unlimited boosts for a few seconds.', 'Save it for a straight and keep tapping.'],
      leak: ['Drop a puddle that spins out karts.', 'Save it to block a shot from behind.'],
      subpoena: ['A straight shot that bounces off walls.', backShot],
      subpoena3: ['Three Subpoenas orbit your kart.', 'Fire two and save the last to block a shot.'],
      tweet: ['Chases the kart ahead and spins it out.', 'Wait for a clear shot. Walls stop it cold.'],
      antitrust: ['Circles the leader twice, then explodes.', 'Gold ring? Use Series A, Triple Round, or Series F to dodge.'],
      star: ['Go faster and spin out rivals on contact.', 'Cut across grass while you’re invincible.'],
      crash: ['Shrinks rivals and shakes loose their items.', 'Use it just after the pack hits the boxes.'],
      pr: ['Spins out nearby rivals and clears shots.', 'Blast an Antitrust Suit as it circles you.'],
      pinkslip: ['Lob a bomb with a short fuse.', 'Brake as you throw to drop it behind you.'],
      smear: ['Splashes ink on the screens of racers ahead.', 'Use it just before a tight turn.'],
      insider: ['Turn untouchable and steal a rival’s item.', 'Nothing to steal? You get a Series A.'],
      bailout: ['A rocket takes the wheel and flattens rivals.', 'Use it before a tricky jump to fly over the gap.'],
      dividend: ['Adds two coins, up to ten.', 'Cash in early to raise your top speed.'],
    };
    const icon = h('img', { class: 'i-icon', alt: '' }), name = h('h2', {}), desc = h('p', { class: 'i-desc' }), tip = h('p', { class: 'i-tip' });
    const tiles = new Map();
    const show = it => {
      icon.src = itemIcon(it.id);
      name.textContent = it.name;
      [desc.textContent, tip.textContent] = help[it.id] || [it.desc, ''];
      for (const [id, t] of tiles) selected(t, id === it.id);
    };
    const grid = h('div', { class: 'item-grid' }, list.map((it, i) => {
      const t = h('button', { class: 'item-tile', 'data-f': true, 'data-nohover': true, 'data-default': i === 0, onclick: () => this.focus(t, false) }, h('img', { src: itemIcon(it.id), alt: '', draggable: 'false' }), (it.uses || 0) > 1 && h('em', {}, `×${it.uses}`), h('span', {}, it.name));
      t.addEventListener('menufocus', () => show(it)); tiles.set(it.id, t); return t;
    }));
    const press = kind === 'touch' ? 'Tap the steering side' : kind === 'remote' ? 'Press Select' : 'Press the item button';
    const el = h('div', {}, this.header('Items', translate('Drive through a box. {press} to stop the spin early, then again to use the item.', { press: translate(press) })),
      h('div', { class: 'item-layout' }, grid, h('aside', { class: 'item-card', 'aria-live': 'polite', 'aria-atomic': 'true' }, icon, h('div', {}, name, desc, tip))));
    return { el, onOpen: () => show(list[0]), onLayout: fitMenuLabels(el, '.item-tile span') };
  }

  /* ---------- records ---------- */
  s_records() {
    const A = this.app, st = A.save.data.stats;
    const legacy = TRACKS.some(t => A.save.bestFor(t.id, 'tt')?.race);
    const heading = h('tr'), body = h('tbody');
    const draw = trial => {
      const columns = CC_LIST.map(cc => [CLASSES[cc].label, trial ? trialKey(cc) : cc]);
      if (trial && legacy) columns.push(['Class unknown', 'tt']);
      heading.replaceChildren(h('th', { scope: 'col' }, 'Track'), ...columns.map(([title]) => h('th', { scope: 'col' }, title)), (trial && recordsBoard(this)) || '');
      body.replaceChildren(...TRACKS.map(t => h('tr', {}, h('th', { scope: 'row' }, t.name),
        columns.map(([, id]) => { const time = A.save.bestFor(t.id, id)?.race; return h('td', {}, time ? fmtTime(time) : '–'); }), trial && recordsBoard(this, t))));
      for (const [value, b] of choices) { b.classList.toggle('sel', value === trial); b.setAttribute('aria-pressed', String(value === trial)); }
    };
    const choices = [[false, 'Races'], [true, 'Time Trial']].map(([trial, label]) => [trial, h('button', { class: 'chip', 'data-f': true, onclick: () => draw(trial) }, label)]);
    draw(false);
    const el = h('div', {}, this.header('Records', [count(st.races, '{count} race', '{count} races'), count(st.wins, '{count} win', '{count} wins'), count(st.coins, '{count} coin banked', '{count} coins banked'), count(st.hitsGiven, '{count} hostile takeover', '{count} hostile takeovers')].join(' · ')),
      h('div', { class: 'chips record-modes' }, choices.map(([, b]) => b)),
      h('div', { class: 'panel records' }, h('table', {}, h('thead', {}, heading), body)));
    return { el };
  }
}
export { PLAYER_COLORS, LEVELS, CC_LIST, h, hex };
