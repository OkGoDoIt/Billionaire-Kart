import { t } from '../i18n/index.js';
import { describePadBind, padFamily, gamepads } from '../core/input.js';
import { keyLabel, keyName } from '../core/keyboard.js';
import { loopDelta } from '../core/util.js';
import { handheldWord } from './touch.js';
import { hasKeyboard, smallScreen } from '../platform/device.js';
import P from '../platform/platform.js';

// Each pane learns its own controls. Successful uses retire a lesson sooner;
// the exposure limit also gives players who choose not to drift some peace.
const USES_TO_LEARN = 3, MAX_SHOWS = 5, REST = 6;
export const HINTS = new Set(['start', 'reverse', 'turn', 'item', 'drift', 'release', 'trick']);

/** What the touch controls are called, from the settings of the person holding them. `words` is what another screen needs to
    say the same (RaceSession._hintThere). */
export function touchWords({ gasLeft = false, handling, tilt = false, tablet = false }) {
  const steer = gasLeft ? 'right' : 'left', gas = gasLeft ? 'left' : 'right';
  return { profile: 'touch', touch: true, gas: gasLeft ? 'Hold left' : 'Hold right',
    steer: tilt ? 'Tilt' : gasLeft ? 'Slide right thumb' : 'Slide left thumb', tapSide: steer, flickSide: gas,
    item: gasLeft ? 'Tap right or flick up left' : 'Tap left or flick up right',
    drift: handling === 'grip' ? null : handling === 'linear' ? 'Slide past the end' : 'Steer sharply', trick: tablet ? 'Flick your tablet' : 'Flick your phone',
    words: { gasLeft: !!gasLeft, handling, tilt, tablet } };
}

/** The card at the bottom of a driver's pane, and how each lesson reads on it. */
export class HintCard {
  constructor(hud) {
    this.root = document.createElement('div'); this.root.className = 'hint-card'; this.root.hidden = true;
    hud.root.append(this.root);
  }
  hide() { this.root.hidden = true; }
  draw(skill, c, { autoGo = false, tablet = false } = {}) {
    const itemTip = skill === 'item' && c.touch;
    this.root.classList.toggle('item-tip', itemTip);
    // The lesson binding above is saved across launches. Localize only at
    // display time. Markers in the translation can move a key before or after
    // its verb, and cannot create markup.
    const id = [skill, c.gas, c.steer, c.item, c.drift, c.trick, c.brake, c.auto, autoGo, tablet].join('|');
    if (id !== this.text) {
      this.text = id;
      if (itemTip) {
        const tapLeft = c.tapSide === 'left';
        const lines = ['Use item', tapLeft ? 'Tap anywhere with your left thumb' : 'Tap anywhere with your right thumb',
          tapLeft ? t('or flick up with your right thumb') : t('or flick up with your left thumb')];
        this.root.replaceChildren(...lines.map((part, index) => {
          const line = document.createElement(index ? 'span' : 'b'); line.textContent = t(part); return line;
        }));
      } else {
        let source;
        switch (skill) {
          case 'start':
            source = c.auto ? '{steer} Steer' : !c.touch ? '{gas} Go  ·  {steer} Steer' :
              autoGo ? '{steer} to steer' : '{gas} to go  ·  {steer} to steer';
            break;
          case 'reverse':
            source = c.touch ? '{pull} and hold to reverse' : c.auto ? '{brake} Hold to reverse' :
              '{gas} Release  ·  {brake} Hold to reverse';
            break;
          case 'turn': source = '{turn} to see more of the road'; break;
          case 'item': source = '{item} Use item'; break;
          case 'drift': source = c.touch ? '{drift} to drift' : '{drift} Hold while turning to drift'; break;
          case 'release': source = c.touch ? '{straighten} to boost' : '{drift} Release to boost'; break;
          case 'trick': source = c.touch ? '{trick} at takeoff to trick' : '{drift} Tap at takeoff to trick'; break;
        }
        const keys = { ...c, pull: 'Pull GO down', straighten: 'Straighten up',
          turn: tablet ? 'Turn your tablet sideways' : 'Turn your phone sideways' };
        this.root.replaceChildren(...t(source).split(/\{(\w+)\}/).map((part, index) => {
          if (!(index % 2)) return part;
          const key = document.createElement('kbd');
          key.textContent = c.keys && part === 'steer' ? keyLabel(c.keys.left[0]) + ' ' + keyLabel(c.keys.right[0])
            : c.keys?.[part] ? keyLabel(c.keys[part][0]) : t(keys[part]);
          return key;
        }).filter(Boolean));
      }
    }
    this.root.hidden = false;
  }
}

export class DrivingGuide {
  constructor(hud, input, save, touch) {
    this.hud = hud; this.kart = hud.kart; this.input = input; this.save = save; this.touch = touch;
    this.hint = new HintCard(hud); this.card = this.hint.root;
    // For a driver who watches another screen: (skill, controls) => true when the lesson was shown there. '' takes it away.
    this.elsewhere = null;
    this.shown = new Set(); this.active = ''; this.clock = 0; this.next = 0; this.restUntil = 0;
  }

  // Guide races never spend a returning driver's saved hints.
  teachFromStart() {
    this.practice = {};
    this.card.classList.add('guided');
  }

  controls() {
    const i = this.input, assigned = i.assign[this.kart.playerIndex];
    let device = assigned === 'any' ? i.lastDevice : assigned;
    let family = '';
    // a phone as a controller has the touch controls
    const phone = device.startsWith('phone');
    if (device.startsWith('pad')) {
      const pad = gamepads()[+device.slice(3)];
      if (pad?.connected) family = padFamily(pad.id, pad.index);
      else if (assigned === 'any') device = 'kb';
      else return null;
    }
    // A TV can have a touch driver on the handset or only a physical controller.
    if (this.touch && device === 'kb' && !i.kbUsed && P.display.touchAvailable) device = 'touch';
    // inside an app with no keyboard (a TV's remote sends arrow keys; a phone or tablet nobody typed on): never key
    // names. A TV remote's own buttons, the first connected controller's, or no hint at all.
    if (device === 'kb' && !hasKeyboard()) {
      // the kart accelerates by itself (RaceSession#_remoteGas), and no button of a remote drifts or tricks
      if (assigned === 'any' && i.remoteAlone()) return { profile: 'remote', auto: true, gas: '', brake: 'Down', steer: 'Left or Right', item: 'Select' };
      const pad = gamepads().find(Boolean);
      if (!pad || assigned !== 'any') return null;
      family = padFamily(pad.id, pad.index);
    }
    if (phone || device === 'touch') {
      const gasLeft = phone ? i.phones?.gasLeft(device) : this.save.settings.gasLeft;
      const handling = phone ? i.phones?.handling?.(device) : this.touch?.handling;
      return touchWords({ gasLeft, handling, tilt: !phone && i.tilt.enabled, tablet: !phone && handheldWord() !== 'phone' });
    }
    if (family) {
      const name = action => describePadBind(i.padBinds, action, family);
      return { profile: assigned === 'any' ? family : device + family, gas: name('accelerate'), brake: name('brake'), steer: i.padSteer === 'dpad' ? 'D-pad' : 'Left stick', item: name('item'), drift: name('drift') };
    }
    const keys = i.keyBinds[device] || i.keyBinds.kb;
    const name = k => keyName(keys[k][0]);
    return { profile: device, keys, gas: name('gas'), brake: name('brake'), steer: name('left') + ' ' + name('right'), item: name('item'), drift: name('drift') };
  }

  lesson(skill, c) {
    const binding = skill === 'start' ? c.gas + ' ' + c.steer : skill === 'item' ? c.item : skill === 'trick' && c.trick ? c.trick : skill === 'turn' ? 'sideways' : c.drift;
    const profile = (this.practice || this.save.data.drivingGuide)[c.profile] ||= {};
    if (profile[skill]?.binding !== binding) profile[skill] = { binding, uses: 0, shows: 0 };
    return profile[skill];
  }

  // A triple boost is one pickup, even when all three charges are used.
  itemReady() { this.itemExplained = false; }

  learned(skill) {
    if (skill === 'item') this.itemExplained = true;
    const c = this.controls();
    if (!c) return;
    const lesson = this.lesson(skill, c);
    if (lesson.uses < USES_TO_LEARN) { lesson.uses++; if (!this.practice) this.save.write(); }
    if (this.active === skill) this.hide();
  }

  hide() {
    if (!this.active) return;
    this.active = ''; this.card.hidden = true; this.elsewhere?.(''); this.restUntil = this.clock + REST;
  }

  update(dt, drive) {
    this.clock += dt;
    if (this.clock < this.next) return;
    this.next = this.clock + 0.12;
    const k = this.kart, race = k.race, c = this.controls();
    if (!c || k.finished || k.rescueT > 0 || k.hitT > 0 || k.bulletT > 0 || k.wrongWayT > 0.6 || this.hud.$.warn.classList.contains('show')) {
      this.stalledAt = null; this.hide(); return;
    }
    // A driver pinned against a crate can lift the gas to look for help.
    // Keep the tip through that lift, even if the regular lessons have retired.
    if (race.frozen || !k.grounded || k.speed > 1.5 || drive?.brake || k.sputterT > 0) this.stalledAt = null;
    else if (this.stalledAt == null) {
      const blocked = this.launched && (k.wallT < 1 || race.obstacles.some(o =>
        o.active && o.effect === 'bump' && Math.hypot(o.x - k.x, o.y - k.y, o.z - k.z) < o.radius + k.radius + 0.5));
      if (blocked || drive?.throttle > 0.3) this.stalledAt = this.clock;
    }
    if (this.stalledAt != null && this.clock - this.stalledAt >= 1.5) {
      this.active = 'reverse';
      this.draw('reverse', c);
      return;
    }
    if (this.active === 'reverse') this.hide();
    if (!this.launched && !race.frozen && drive?.throttle > 0.3 && k.speed > 5) {
      this.launched = true;
      if (!c.auto && !(c.touch && this.touch?.autoGo && !this.touch.pedal)) this.learned('start');
    }
    const tr = race.track;
    const ahead = s => loopDelta(k.s, s, tr.length);
    const driving = k.grounded && k.fwd > k.baseTop * 0.52 && k.hit.onRoad;
    const ramp = driving && !k.autoTrick && tr.ramps.some(r => {
      const d = ahead(r.s0);
      return r.trick && Math.abs(k.hit.lat - r.lat) <= r.half && d >= -r.len && d <= k.speed * 1.5;
    });
    const corner = driving && !k.drifting && tr.corners.some(b => {
      const d = ahead(b.i0 * tr.ds);
      return b.len > 26 && d >= -4 && d <= k.speed * 1.3;
    });
    // a flick is explained by nothing but this (only a browser on an iPhone asks first, on a card), and without one the kart
    // no longer tricks: the first ramp teaches it, over any other lesson
    const upright = c.touch && !!this.touch && smallScreen() && innerWidth < innerHeight;
    // Give someone reading the controls as long as they need. A false start
    // or a change of controller can hide this card before they get moving.
    if (this.practice && !this.launched) {
      this.active = 'start';
      this.draw('start', c);
      return;
    }
    if (!upright) this.shown.delete(c.profile + '/turn/sideways');   // turned upright again later in the race: it may say so again
    const flick = c.touch && ramp && !this.lesson('trick', c).shows;
    // The first two touch pickups can arrive in the same race, even during
    // the pause between lessons. Wait out warnings and the first trick tip.
    const ready = !!k.item && !k.rouletteT;
    if (!ready) this.itemExplained = false;
    if (c.touch && ready && !this.itemExplained && !race.frozen && !flick) {
      this.itemExplained = true;
      const lesson = this.lesson('item', c);
      if (lesson.shows < 2) {
        lesson.shows++;
        if (!this.practice) this.save.write();
        this.active = 'item'; this.until = this.clock + 4.5;
        this.draw('item', c);
        return;
      }
    }
    const candidates = flick ? [['trick', true]] : [
      ['start', race.frozen || (!this.launched && race.time < 3)],
      ['turn', upright],
      ['release', c.drift && k.drifting && k.driftTier > 0],
      ['trick', (c.drift || c.trick) && ramp], ['item', ready], ['drift', c.drift && corner],
    ];
    if (this.active && !(flick && this.active !== 'trick')) {
      if (this.clock >= this.until || !candidates.some(([skill, yes]) => yes && skill === this.active)) this.hide();
      else this.draw(this.active, c);
      return;
    }
    for (const [skill, eligible] of candidates) {
      // The sparks are a short window. Teach release while this drift still has a boost.
      if (!eligible || (skill === 'item' && c.touch) || (this.clock < this.restUntil && skill !== 'release' && skill !== 'turn' && !flick)) continue;
      const lesson = this.lesson(skill, c);
      const key = c.profile + '/' + skill + '/' + lesson.binding;
      if (this.shown.has(key) || lesson.uses >= USES_TO_LEARN || lesson.shows >= MAX_SHOWS) continue;
      lesson.shows++; if (!this.practice) this.save.write(); this.shown.add(key);
      this.active = skill; this.until = this.clock + (skill === 'start' ? 7 : skill === 'turn' ? 5 : 3.4);
      this.draw(skill, c); break;
    }
  }

  draw(skill, c) {
    if (this.elsewhere?.(skill, c)) { this.card.hidden = true; return; }
    this.hint.draw(skill, c, { autoGo: !!this.touch?.autoGo, tablet: skill === 'turn' && handheldWord() === 'tablet' });
  }
}
