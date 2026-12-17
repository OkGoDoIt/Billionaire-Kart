/* One save on all of a player's devices (capability 'cloudSave': the iPhone, iPad, Mac, and Apple TV apps through iCloud).
   Each device keeps a copy of its own there, which only it writes, so no device and no older version of the game can
   overwrite what another one earned. This file says what the copy holds (shared) and takes in the others' (take), by the
   save's own rules: the better of each best time and trophy, the higher of each counter, and the later room name. What is
   taken in becomes part of this device's copy, so every device ends up with everything, whenever it was last open.
   Loaded only inside an app that has it (src/main.js). */
import { has, notify, on, request } from './bridge.js';
import P from './platform.js';
import { cleanSave, laterName } from '../core/save.js';

/** How often a change is looked for, and the largest copy the apps take (a save is about 10,000 characters). */
const EVERY = 3000, MAX = 200000;

const sorted = v => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);

/** What leaves the device: records, trophies, counters (achievements are counters), and the name typed for friends'
    rooms with the time it was typed, cleared, or forgotten. Everything else belongs to this device and stays: its
    settings, last choices, control lessons, ghosts, a cup half way, and the online player. A list of what goes, not of
    what stays, so that a part added to the save later stays too. */
export function shared(data) {
  const { best, trophies, stats, online } = data, name = {};
  if (typeof online?.name === 'string') name.name = online.name;
  if (Number.isFinite(online?.nameAt)) name.nameAt = online.nameAt;
  return JSON.stringify(sorted({ best, trophies, stats, ...(Object.keys(name).length && { online: name }) }));
}
const EMPTY = shared(cleanSave(null));

/** Take in another device's copy. True if this save gained something (it is written then). */
export function take(save, text) {
  let theirs;
  try { theirs = JSON.parse(text); } catch { return false; }
  const better = globalThis.BKSaveMerge?.better;
  if (!theirs || typeof theirs !== 'object' || typeof better !== 'function') return false;
  const { best, trophies, stats, online } = theirs, clean = cleanSave({ best, trophies, stats, online });   // nothing but the parts above, whoever wrote it
  const before = shared(save.data);
  better(save.data, clean);
  laterName(save.data, clean);
  if (shared(save.data) === before) return false;
  save.write();
  return true;
}

/** Once the title is up. */
export async function startCloud(app) {
  if (!has('cloudSave')) return;
  let told = EMPTY, revision = 0;
  const tell = () => {
    const text = shared(app.save.data);
    if (text !== told && text.length <= MAX && notify('cloud.set', { value: text, ...(revision && { revision }) })) told = text;
  };
  const taken = values => {
    const won = (Array.isArray(values) ? values : []).filter(v => typeof v === 'string').map(v => take(app.save, v)).includes(true);
    if (won) app.services?.saveCheck?.();   // an achievement earned on the other device counts here too
    return won;
  };
  on('cloud.changed', d => {
    // Steam syncs a single file. A weaker copy arriving during sleep needs our better records back
    // even when nothing changed here. The revision keeps a write already in flight from winning.
    if (Number.isSafeInteger(d.revision) && d.revision > revision) { revision = d.revision; told = null; }
    if (taken([d.value]) || told === null) tell();
  });
  const r = await request('cloud.get');
  if (r.ok) taken(r.value.values);
  tell();
  setInterval(tell, EVERY);
  P.on('pause', tell);   // the app may be gone before the next look
}
