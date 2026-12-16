/* The "old copy" of the save's cleaner: cleanSave exactly as it was before unknown data was carried through (W1).
   A fixture for the checks that play an older copy of the game against a newer save (tools/save-check.mjs,
   tools/platform-check.mjs). Never change it: it stands for copies of the game already out there. */
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export const OLD = (() => {
  const DEFAULTS = {
    settings: { music: 0.7, sfx: 0.9, quality: 'auto', shake: true, autoGo: false, tilt: false, autoTrick: false, flickTrick: true, motionAsked: false, smartSteer: false, hudMap: true, padBinds: null, padSteer: 'both', pausePortrait: true },
    last: { racer: ['elon', 'sam', 'zuck', 'bezos'], cc: 100, trialCc: 100, level: 'normal', cup: 'seed', track: 'silicon-valley' },
    trophies: {}, best: {}, stats: { races: 0, wins: 0, coins: 0, hitsGiven: 0, hitsTaken: 0 }, drivingGuide: {},
  };
  const clone = o => JSON.parse(JSON.stringify(o));
  const CCS = [50, 100, 150, 200];
  const LEVEL_IDS = ['easy', 'normal', 'hard'], QUALITIES = ['auto', 'low', 'medium', 'high', 'ultra'], PAD_STEERS = ['both', 'stick', 'dpad'];
  const MAX_ID = 120, MAX_ENTRIES = 2000, MAX_TEXT = 200;
  const count = v => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const time = v => (Number.isFinite(v) && v > 0 ? v : undefined);
  const text = (v, max = MAX_ID) => (typeof v === 'string' && v.length <= max ? v : undefined);
  const oneOf = (list, v, fallback) => (list.includes(v) ? v : fallback);
  function table(raw, fix) {
    const out = {};
    if (!isObj(raw)) return out;
    let n = 0;
    for (const k of Object.keys(raw)) {
      if (n >= MAX_ENTRIES || k.length > MAX_ID || k === '__proto__') continue;
      const v = fix(raw[k]);
      if (v !== undefined) { out[k] = v; n++; }
    }
    return out;
  }
  function cleanSettings(raw) {
    const d = DEFAULTS.settings, out = clone(d), r = isObj(raw) ? raw : {};
    for (const k of Object.keys(d)) if (typeof d[k] === 'boolean' && typeof r[k] === 'boolean') out[k] = r[k];
    for (const k of ['music', 'sfx']) if (Number.isFinite(r[k])) out[k] = Math.min(1, Math.max(0, r[k]));
    out.quality = oneOf(QUALITIES, r.quality, d.quality);
    out.padSteer = oneOf(PAD_STEERS, r.padSteer, d.padSteer);
    if (isObj(r.padBinds)) out.padBinds = r.padBinds;
    if (isObj(r.keyBinds)) out.keyBinds = r.keyBinds;
    return out;
  }
  function cleanLast(raw) {
    const d = DEFAULTS.last, r = isObj(raw) ? raw : {}, racers = Array.isArray(r.racer) ? r.racer : [];
    return {
      racer: d.racer.map((id, i) => text(racers[i]) ?? id),
      cc: oneOf(CCS, r.cc, d.cc), trialCc: oneOf(CCS, r.trialCc, d.trialCc), level: oneOf(LEVEL_IDS, r.level, d.level),
      cup: text(r.cup) ?? d.cup, track: text(r.track) ?? d.track,
    };
  }
  const cleanBest = b => {
    if (!isObj(b)) return undefined;
    const out = {};
    if (time(b.race)) { out.race = b.race; if (text(b.racer)) out.racer = b.racer; }
    if (time(b.lap)) out.lap = b.lap;
    return out;
  };
  const cleanTrophy = t => (isObj(t) && Number.isInteger(t.rank) && t.rank >= 1 && t.rank <= 99 ? { rank: t.rank, points: count(t.points), stars: Math.min(3, count(t.stars)) } : undefined);
  const cleanLesson = l => (isObj(l) && text(l.binding, MAX_TEXT) !== undefined ? { binding: l.binding, uses: count(l.uses), shows: count(l.shows) } : undefined);
  return function cleanSave(raw) {
    const r = isObj(raw) ? raw : {};
    const data = {
      settings: cleanSettings(r.settings),
      last: cleanLast(r.last),
      trophies: table(r.trophies, cleanTrophy),
      best: table(r.best, cleanBest),
      stats: Object.fromEntries(Object.keys(DEFAULTS.stats).map(k => [k, count(isObj(r.stats) ? r.stats[k] : 0)])),
      drivingGuide: table(r.drivingGuide, p => (isObj(p) ? table(p, cleanLesson) : undefined)),
    };
    const name = isObj(r.online) ? text(r.online.name, 40) : undefined;
    if (name !== undefined) data.online = { name };
    return data;
  };
})();
