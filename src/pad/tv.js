/* The ordinary phone controller running beside the game on iOS. Its only connection is to
   the game view on this device. No relay, pairing, second save, or race simulation. */
import { startPage } from '../i18n/dom.js';
import { showPad } from './page.js';
import { mountControls } from './phone.js';
import { RACERS } from '../content/racers.js';

document.querySelector('[data-language-picker]')?.remove();
const send = data => window.webkit.messageHandlers.tvPad.postMessage(data);
const roster = RACERS.map(r => [r.id, r.name, '#' + r.color.toString(16).padStart(6, '0')]);
const phone = {
  state: { link: 'on', screen: true, roster, rolls: [], game: {} },
  // Only the display needs thumb feedback. The game owns motion, haptics, and driving physics.
  input: { touch: {}, motion: { seq: 0 }, tilt: {} }, haptics: { control() {} },
  kart: { race: { frozen: true } },
  press(action) { send({ action }); },
  // The game answers each press with its own haptics (src/platform/tv-controller.js): it knows whether anything moved.
  step(dir) { send({ action: dir }); }, feel() {},
  drive(root) {
    mountControls(this, root);
    // The game's item button stops pointerdown before it reaches the wheel or
    // document. Forward its press after TouchControls has consumed the tap.
    const item = root?.querySelector('.tc-use');
    item?.addEventListener('pointerdown', change);
    item?.addEventListener('click', e => { if (!e.detail) change(e); });
  },
};
showPad({ el: document.querySelector('.pad'), local: phone });

// Forward both thumbs together on each change. The race still applies its own steering,
// brake, drift, automatic gas, and item timing. A lift must arrive even after a short tap.
function change(e) {
  const t = phone.controls;
  if (!t || !t.root.contains(e.target)) return;
  const fire = t.itemT > 0;
  const home = t.homed;
  t.itemT = 0; t.homed = false;
  if (phone.state.game.phase === 'intro' && t.$.pedalZone.contains(e.target) && e.type === 'pointerdown') phone.press('pause');
  send({ steer: t.raw ? t.axis : 0, pastStop: !!t.pastStop, gas: t.pedal, brake: t.braking,
    lifted: t.$.steerZone.contains(e.target) && !t.tapWatch, fire, home });
}
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) document.addEventListener(type, change);
function release() {
  phone.controls?.release();
  phone.controls?.rest();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

window.tvPad = async data => {
  if (!data) return release();
  await startPage(undefined, data.language);
  const racing = data.mode === 'race';
  phone.gasLeft = !!data.gasLeft;
  phone.handling = data.handling;
  phone.state.rolls = data.rolls || [];
  phone.state.game = { ...data, nobody: !roster.some(([id]) => id === data.racer), chosen: true, nav: true, img: data.item,
    phase: racing ? (data.intro ? 'intro' : 'race') : 'menu' };
  Object.assign(phone.kart, { item: data.item, drifting: !!data.tier, driftTier: data.tier });
  phone.draw();
  const t = phone.controls;
  if (t) {
    t.setGasLeft(phone.gasLeft);
    t.setHandling(phone.handling);
    t.root.parentElement.classList.toggle('gas-left', phone.gasLeft);
    t.sync(0);
  }
};
phone.press('ready');
