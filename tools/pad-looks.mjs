/* Every screen of phones as controllers (src/pad/page.js, src/ui/join.js), at every size people hold or hang, with the
   longest names in both editions, measured in the page: no text cut, shortened, over another thing, under the notch, or
   too small to read, and no button too small to press. The phone's screens are measured in Safari's engine as well, which
   most phones have. tools/pad-check.mjs runs it; with --shots it also takes the
   pictures. The states are handed to the real pages directly, so it needs no race and no second device. */
import { ITEMS } from '../src/race/items.js';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const STORE_NAMES = { larrysergey: 'Lorry & Surge', zuck: 'Zuckerborg', murdoch: 'Mudrock', holmes: 'Stratus' };   // the App Store edition's, where they are longest
const SEATS = { plain: ['dario', 'bezos', 'jensen', 'larrysergey'], long: ['larrysergey', 'ellison', 'murdoch', 'holmes'], store: ['larrysergey', 'zuck', 'murdoch', 'holmes'] };
const PHONES = [[320, 568], [360, 640], [375, 548], [375, 667], [390, 664], [390, 844], [412, 915], [430, 932], [768, 1024], [820, 1180]].flatMap(([a, b]) => [[a, b], [b, a]]);
const SCREENS = [[1920, 1080, true], [1280, 720, true], [1280, 720], [1280, 800], [1180, 820], [1024, 768], [820, 1180], [1440, 900], [1920, 1080], [2560, 1080]];

/** What is wrong with the page as it stands, in words. Runs in the page. */
function audit(tv) {
  const W = innerWidth, H = innerHeight, r = [], cs = getComputedStyle(document.documentElement), I = k => parseFloat(cs.getPropertyValue('--safe-' + k)) || 0;
  const root = document.querySelector('.menu-layer .menu-screen, .pad'), nm = e => `${e.className?.baseVal ?? e.className ?? e.tagName} "${(e.textContent || '').trim().slice(0, 24)}"`, box = e => e.getBoundingClientRect();
  const shown = e => { for (let a = e; a; a = a.parentElement) if (getComputedStyle(a).opacity === '0') return false; return true; };
  const vis = e => { const q = box(e); return q.width > 0 && q.height > 0 && getComputedStyle(e).visibility !== 'hidden' && shown(e); };
  // the ink of a line of text, not its box: what is really on the glass
  const ink = e => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
  const texts = [...root.querySelectorAll('*')].filter(e => !e.closest('script,style,svg') && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && vis(e));
  const covered = root.querySelector('.pad-ask');
  for (const e of texts) {
    const t = ink(e), fs = parseFloat(getComputedStyle(e).fontSize);
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') r.push(`CUT ${e.scrollWidth}>${e.clientWidth} ${nm(e)}`);
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a); if (o.overflowX !== 'visible' || o.clipPath !== 'none') { const b = box(a); if (t.left < b.left - 1 || t.right > b.right + 1 || t.top < b.top - fs * 0.2 || t.bottom > b.bottom + fs * 0.3) r.push(`CUT by ${a.className}: ${nm(e)}`); } }
    if (getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth) r.push('ELLIPSIS ' + nm(e));
    if (t.left < I('l') - 1 || t.right > W - I('r') + 1 || t.top < I('t') - 3 || t.bottom > H - I('b') + 3) r.push(`outside the margins ${nm(e)} ${[t.left, t.top, t.right, t.bottom].map(Math.round)}`);
    if (fs < (tv ? (root.parentElement.classList.contains('tv') ? H * 0.021 : 13) : 11)) r.push(`small text ${fs.toFixed(1)}px ${nm(e)}`);
  }
  for (const e of root.querySelectorAll('button:not([data-k])')) if (vis(e)) { const q = box(e); if (Math.min(q.width, q.height) < (tv ? 40 : 47.5)) r.push(`small target ${Math.round(q.width)}x${Math.round(q.height)} ${nm(e)}`); if (q.left < I('l') + 4 || q.right > W - I('r') - 4) r.push(`at the edge ${nm(e)} ${[q.left, q.right].map(Math.round)}`); }
  if (root.scrollHeight > root.clientHeight + 2 && root.matches('.menu-screen')) r.push(`screen scrolls ${root.scrollHeight}/${root.clientHeight}`);
  const pool = [...texts.map(e => [e, ink(e)]), ...[...root.querySelectorAll('.tc-foot,.tc-knob,.pad-item,.pad-face,.pad-card,.pad-said,.tc-tap,.tc-up,.pad-pause,.pad-ok,.pad-swipe,.btn,.back,.pj-seat,.pj-code,.racer-tile')].filter(vis).map(e => [e, box(e)])].filter(([e]) => covered ? covered.contains(e) : true);
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) { const [a, p] = pool[i], [c, q] = pool[j]; if (a.contains(c) || c.contains(a) || (a.closest('.logo') && c.closest('.logo')) || [a, c].some(e => e.closest('.tc-tap')) && [a, c].some(e => e.matches('.pad-item'))) continue;   // (TAP is a tag on the item)
    // On small phones only the temporary item text may cover the racer's card.
    if ((a.closest('.pad-info') && c.closest('.pad-card')) || (c.closest('.pad-info') && a.closest('.pad-card'))) continue;
    const ox = Math.min(p.right, q.right) - Math.max(p.left, q.left), oy = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (ox > 3 && oy > Math.max(3, Math.min(p.height, q.height) * 0.18)) r.push(`overlap ${nm(a)} / ${nm(c)} ${Math.round(ox)}x${Math.round(oy)}`); }
  // the two controls themselves: the drawn track and the ring of Go keep clear of the card and of each other
  const box2 = (e, sel) => { const a = root.querySelector(sel); if (!a) return null; const q = box(a), b = getComputedStyle(a, '::before'); return { left: q.left + parseFloat(b.left), top: q.top + parseFloat(b.top), right: q.left + parseFloat(b.left) + parseFloat(b.width), bottom: q.top + parseFloat(b.top) + parseFloat(b.height) }; };
  if (!covered && root.querySelector('.tc-foot')) {
    const parts = [['the track', box2(0, '.tc-stick')], ['Go', box2(0, '.tc-pedal')], ['the card', box(root.querySelector('.pad-card'))]];
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) { const [n, p] = parts[i], [m, q] = parts[j]; const gx = Math.max(p.left, q.left) - Math.min(p.right, q.right), gy = Math.max(p.top, q.top) - Math.min(p.bottom, q.bottom); if (Math.max(gx, gy) < 6) r.push(`${n} is ${Math.max(gx, gy).toFixed(0)}px from ${m}`); }
    if (parts[0][1].left < I('l') + 2) r.push(`the track starts at ${parts[0][1].left.toFixed(0)}`);
  }
  // the place, where it stands under or beside the card
  const place = !covered && root.querySelector('.pad-side .pad-rank'); if (place) { const p = box(place), q = box(root.querySelector('.pad-card')); const g = Math.max(p.left - q.right, p.top - q.bottom); if (g < 6) r.push(`the place is ${g.toFixed(0)}px from the card`); }
  return { faults: [...new Set(r)], texts: texts.length };
}

/** The phone's screens: name -> what the other screen says ({ link, why, game }). */
const VIEWS = (seat, names, racers) => {
  const g = (o = {}) => ({ p: seat + 1, lead: seat === 0, racer: SEATS[names][seat], phase: 'race', rank: 2, ready: true, desc: ITEMS[o.item]?.desc, ...o });
  const menu = o => g({ phase: 'menu', next: true, chosen: true, taken: {}, ...o }), other = seat ? 0 : 1, lead = seat === 0;
  return {
    connecting: { link: 'joining' }, timeout: { link: 'ended', why: 'timeout' },
    code: { link: 'ended', why: 'code' }, no_code: { link: 'ended', why: 'no_code' }, ended: { link: 'ended', why: 'ended' }, full: { link: 'ended', why: 'full' }, tries: { link: 'ended', why: 'tries' }, left: { link: 'ended', why: 'left' }, replaced: { link: 'ended', why: 'replaced' },
    pick: { game: menu({ chosen: false, start: true, taken: { [SEATS[names][other]]: other + 1 } }) },
    wait: { game: menu({ start: true, acts: lead ? ['Start'] : undefined }) },
    named: { game: menu({ start: true, first: seat ? 'Maximiliana-Rosé' : undefined, acts: lead ? ['Start'] : undefined }), called: 'Maximiliana-Rosé' }, name: { game: menu({ start: true, acts: lead ? ['Start'] : undefined }), called: 'WWWWWWWWWWWWWWWW', naming: true },
    late: { game: menu({ chosen: false, out: true, lead: false, only: SEATS.long.filter(id => id !== SEATS[names][seat]), taken: { [SEATS[names][other]]: other + 1 } }) },
    others: { game: menu({ out: true }) }, nav: { game: menu({ lead: true, nav: true }) },
    nobody: { game: menu({ lead: true, nav: true, nobody: true }) }, stranger: { game: menu({ lead: false, out: true, fixed: true, nobody: true }) },
    count: { game: g({ frozen: true, count: 3 }) }, race: { game: g(), steer: -0.55, go: true }, roll: { game: g({ roll: true }), steer: 0.35, go: true }, item: { game: g({ item: 'tweet', img: 'red', say: 'Viral Tweet' }), steer: 0.35, go: true }, three: { game: g({ item: 'boost3', img: 'boost', say: 'Triple Round', uses: 3 }), steer: 0, go: true }, longest: { game: g({ item: 'bailout', img: 'bailout', say: 'Government Bailout', rank: 8 }), steer: 0.95, go: true },
    effect: { game: g({ item: 'antitrust', img: 'blue', say: 'Antitrust Suit' }), go: true },
    gasLeft: { game: g({ item: 'bailout', img: 'bailout', say: 'Government Bailout', rank: 8 }), gasLeft: true, steer: -0.95, go: true },
    drift: { game: g({ drift: 1 }), steer: 0.95, go: true }, brake: { game: g(), go: true, brake: true },
    paused: { game: g({ paused: true }) }, leave: { game: g({ paused: true }), leaving: true }, lost: { link: 'lost', game: g(), wait: 560 },
    done: { game: g({ phase: 'done', next: true, rank: lead ? 1 : 2, acts: lead ? ['Race again', 'Change track'] : undefined }) },
    cup: { game: g({ phase: 'done', next: true, rank: 1, cup: lead, fixed: true, acts: lead ? ['See final standings'] : undefined }) },
  };
};

export async function looks(browser, base, { out = null, ok, only = null, shots = false, engine = '' }) {
  if (shots) mkdirSync(out, { recursive: true });
  let screens = 0, texts = 0, bad = 0;
  const judge = async (page, name, tv) => {
    const a = await page.evaluate(audit, tv); screens++; texts += a.texts;
    if (a.faults.length) { bad++; console.error(`     ${name}: ${a.faults.join('; ')}`); }
  };
  const open = async (w, h, dpr, url, init) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, serviceWorkers: 'block' });
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }));
    const page = await ctx.newPage(); page.on('pageerror', e => ok(false, `${url}: ${e.message}`));
    await page.goto(base + url); await init?.(page);
    await page.addStyleTag({ content: '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition: none !important; }' });
    return page;
  };

  /* ---------- the phone ---------- */
  if (only !== 'tv') for (const [w, h] of PHONES) {
    if (shots && ![568, 844, 932].includes(Math.max(w, h))) continue;   // pictures: the smallest phone, the usual one, and a large one
    const page = await open(w, h, 2, 'pad/', p => p.waitForFunction(() => window.BKPad && document.fonts.status === 'loaded'));
    const sets = shots ? ['plain', 'long', 'store'] : engine ? ['long'] : ['long', 'store'];
    await page.evaluate(async ([w, h]) => {
      const { RACERS } = await import('/src/content/racers.js'); window.__racers = RACERS.map(r => [r.id, r.name, '#' + r.color.toString(16).padStart(6, '0')]);
      const s = document.documentElement.style, notch = Math.max(w, h) >= 800 && Math.min(w, h) < 600, up = h > w, set = (t, r, b, l) => { for (const [k, v] of Object.entries({ t, r, b, l })) s.setProperty('--safe-' + k, v + 'px'); };
      if (notch) up ? set(59, 0, 34, 0) : set(0, 59, 21, 59);
      BKPad.link.text = () => {}; BKPad.join = () => {};   // nobody is on the other end
      await Promise.all(RACERS.map(r => { const i = new Image(); i.src = r.portrait; return i.decode().catch(() => {}); }));
    }, [w, h]);
    for (const names of sets) for (let seat = 0; seat < 4; seat++) {
      const views = VIEWS(seat, names);
      for (const [name, v] of Object.entries(views)) {
        if (seat && ['connecting', 'timeout', 'code', 'no_code', 'ended', 'full', 'tries', 'left', 'replaced'].includes(name)) continue;
        await page.evaluate(async ([v, store, name]) => {
          const pad = BKPad, roster = window.__racers.map(([id, n, c]) => [id, store?.[id] || n, c]);
          pad.setGasLeft(!!v.gasLeft); pad.name = v.called || ''; pad.state.link = v.link || 'on'; pad.state.game = {};
          pad._set({ link: 'ended', why: name === 'full' ? 'tries' : 'full' });   // from a clean page each time
          pad._set({ link: v.link || 'on', why: v.why || null, screen: true, roster, rolls: ['boost', 'red', 'star'], code: 'KMRT', store: !!store });
          if (v.game) pad._game(v.game);
          if (v.naming) [...document.querySelectorAll('.pad .btn')].find(b => /name$/.test(b.textContent)).click();
          if (v.leaving) [...document.querySelectorAll('.pad .btn')].at(-1).click();
          if (v.wait) await new Promise(r => setTimeout(r, v.wait));
          const c = pad.controls;
          if (c) {
            // A higher portrait grip used to cover the description with FLICK UP and the steering knob with TAP.
            if (v.gasLeft && innerHeight > innerWidth) {
              for (const [i, zone] of [c.$.pedalZone, c.$.steerZone].entries()) zone.dispatchEvent(new PointerEvent('pointerdown',
                { pointerId: i + 1, clientX: innerWidth * (i ? 0.79 : 0.21), clientY: innerHeight * 0.76 }));
            }
            c.$.steerZone.classList.toggle('on', v.steer != null); c.$.pedalZone.classList.toggle('on', !!v.go);
            const R = Math.max(46, Math.min(innerWidth, innerHeight) * 0.15); c.root.querySelector('.tc-knob').style.transform = `translate(calc(-50% + ${(v.steer || 0) * R}px), -50%)`;
            c.root.querySelector('.tc-pedal').classList.toggle('braking', !!v.brake); c.root.querySelector('.tc-foot span').textContent = v.brake ? 'BRAKE' : 'GO';
          }
          pad.frame(); await Promise.all([...document.images].map(i => i.decode().catch(() => {}))); await new Promise(r => requestAnimationFrame(() => r()));
        }, [v, names === 'store' ? STORE_NAMES : null, name]);
        if (shots) await page.screenshot({ path: join(out, `${names === 'plain' ? 'r' : names}-${name}${seat || ''}-${w}x${h}.png`) });
        await judge(page, `phone ${w}x${h}, ${names} names, seat ${seat + 1}, ${name}`, false);
      }
    }
    await page.context().close();
  }

  /* ---------- the screen ---------- */
  if (only !== 'phone') {
    const page = await open(1920, 1080, 1, 'play', p => p.waitForFunction(() => !document.getElementById('boot') && window.BK?.app?.menus?.screen?.spec.name === 'title', null, { timeout: 120000 }));
    await page.evaluate(() => {
      const A = BK.app; A.canPair = () => true; A.checkOnline = async () => 'ok'; window.__names = {};
      A.openPhones = async () => A.input.phones;
    });
    for (const [w, h, tv] of SCREENS) {
      if (shots && !tv) continue;
      await page.setViewportSize({ width: w, height: h });
      // Wait for the game to process the resize before mounting and measuring the next menu.
      await page.waitForFunction(([w, h]) => innerWidth === w && BK.gfx.width === w && BK.gfx.height === h, [w, h], { timeout: 60000 });
      for (const names of shots ? ['plain', 'long', 'store'] : ['long', 'store']) for (const [name, n, code] of [['phoneOptions', 0, true], ['empty', 0, true], ['one', 1, true], ['two', 2, true], ['three', 3, true], ['full', 4, true], ['nocode', 2, false], ['named', 4, true], ['named-three', 3, true], ['late', 2, true], ['late-full', 3, true], ['cup', 2, true], ['cup-full', 4, true]]) {
        await page.evaluate(async ([w, h, tv, seats, name, n, code, store]) => {
          const A = BK.app, { RACER_BY_ID } = await import('/src/content/racers.js'), { encode } = await import('/vendor/uqr/uqr.js'), { Phones } = await import('/src/pad/screen.js');
          for (const [id, long] of Object.entries(store)) { const r = RACER_BY_ID[id]; window.__names[id] ||= r.name; r.name = long || window.__names[id]; }
          A.menus.layer.classList.toggle('tv', !!tv);
          for (const [k, v] of Object.entries({ t: h * 0.05, r: w * 0.05, b: h * 0.05, l: w * 0.05 })) document.documentElement.style.setProperty('--safe-' + k, (tv ? v : 0) + 'px');
          const called = /named|late|cup/.test(name), late = name.startsWith('late'), cup = name.startsWith('cup');
          const there = ['phone0', 'phone1', 'pad0', 'phone2'].slice(0, n), fake = Object.create(Phones.prototype);
          Object.assign(fake, { app: A, link: code ? 'on' : 'lost', code: 'KMRT', seats: [], pills: new Map(), poll() {}, read() {}, rumble() {}, close() {}, limit() {}, show() {}, nameOf: d => fake.seat(d)?.name || '', seat: d => (d.startsWith('phone') ? { racer: null, name: called ? ['Maximiliana-Rosé', 'WWWWWWWWWWWWWWWW', 'Jo'][d.slice(5)] : '' } : null), ids: () => [], waiting: () => (late ? [{ racer: seats[n], device: 'phone2', name: 'Maximiliana-Rosé', i: 2 }] : []) });
          Object.defineProperty(fake, 'url', { value: 'https://billionaire-kart.okgodoit.com/pad/#KMRT' });
          A.input.phones = fake; A.input.pads = () => ['pad0'];
          A.flow = { mode: 'vs', players: n, devices: there, racers: seats.slice(0, n) };
          A.menus.reset('main'); A.menus.open(name === 'phoneOptions' ? name : late ? 'phones' : 'join', { n: 4, cup: cup ? { racers: seats.slice(0, name === 'cup' ? 3 : 4), devices: [...there, '', ''], names: ['', '', 'WWWWWWWWWWWWWWWW', ''] } : null });
          await new Promise(r => setTimeout(r, 60)); await document.fonts.ready; await Promise.all([...A.menus.screen.el.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
        }, [w, h, tv, SEATS[names], name, n, code, names === 'store' ? STORE_NAMES : Object.fromEntries(Object.keys(STORE_NAMES).map(k => [k, null]))]);
        if (shots) { await page.waitForFunction(() => !document.querySelector('.wipe.on'), null, { timeout: 4000 }).catch(() => {}); await page.waitForTimeout(450); await page.screenshot({ path: join(out, `${names === 'plain' ? 'r' : names}-tv-${name}-${w}x${h}${tv ? '-tv' : ''}.png`) }); }
        await judge(page, `screen ${w}x${h}${tv ? ' TV' : ''}, ${names} names, ${name}`, true);
      }
    }
    await page.context().close();
  }
  ok(!bad, `${engine}${screens} screens and ${texts} pieces of text, in both editions' longest names: nothing cut, crowded, or too small${bad ? ` (${bad} with faults)` : ''}`);
}
