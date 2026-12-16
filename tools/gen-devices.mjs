#!/usr/bin/env node
/* Writes the table the admin's analytics name devices from (server/src/BillionaireKart.Server/Analytics/devices.tsv):
     node tools/gen-devices.mjs
   Run it on a Mac with the current Xcode after new phones come out, and commit the result. Three kinds of line:
     id      iPhone18,3 <tab> iPhone 17                      what an Apple device calls itself (Xcode's own list)
     screen  402x874@3  <tab> iPhone 17, iPhone 17 Pro, …    the iPhones and iPads with that screen: Safari never says which one it is
     model   SM-S938B   <tab> Samsung Galaxy S25 Ultra       what an Android device calls itself (Google Play's public list)
   A model whose name is already its id (Pixel 10) needs no line. */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('../server/src/BillionaireKart.Server/Analytics/devices.tsv', import.meta.url);
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64e6, stdio: ['ignore', 'pipe', 'ignore'] });
const lines = [], clean = s => s.replace(/[\t\r\n]+/g, ' ').replace(/ʀ/g, 'R').replace(/^iPhone Xs/, 'iPhone XS').trim();

/* ---- Apple: names by hardware id, and by screen ---- */
const platforms = run('xcode-select', '-p').trim() + '/Platforms/', ids = new Map();
for (const p of ['iPhoneOS', 'AppleTVOS']) {
  const db = `${platforms}${p}.platform/usr/standalone/device_traits.db`;
  for (const row of run('sqlite3', '-separator', '\t', db, 'select distinct ProductType, ProductDescription from Devices').split('\n')) {
    const [id, name] = row.split('\t');
    if (/^(iPhone|iPad|iPod|AppleTV)\d/.test(id) && name) ids.set(id, clean(name));
  }
}
const screens = new Map(), order = [];
/** Every { width, height, scale } in a device's capabilities that is a screen of its own (scale 2 or 3), not one it can be plugged into. */
const own = (o, out = []) => {
  if (o && typeof o === 'object') { if (o.width > 600 && o.height > 600 && o.scale >= 2 && Math.min(o.width, o.height) / o.scale < 1200) out.push(o); for (const v of Object.values(o)) own(v, out); }
  return out;
};
for (const root of ['/Library/Developer/CoreSimulator/Profiles/DeviceTypes/', `${platforms}iPhoneOS.platform/Library/Developer/CoreSimulator/Profiles/DeviceTypes/`]) {
  if (!existsSync(root)) continue;
  for (const dir of readdirSync(root)) {
    if (!/^i(Phone|Pad)/.test(dir)) continue;
    const at = `${root}${dir}/Contents/Resources/`, read = file => { try { return JSON.parse(run('plutil', '-convert', 'json', '-o', '-', at + file)); } catch { return null; } };
    const d = read('profile.plist'), id = d?.modelIdentifier, name = clean(dir.replace('.simdevicetype', '')).replace(/ \(\d+GB\)$/, '');
    if (!id) continue;
    if (!ids.has(id)) ids.set(id, name);
    // the device's own screens (a folding iPhone has two): older profiles say so themselves, newer ones in their capabilities
    const panels = d.mainScreenWidth ? [{ width: d.mainScreenWidth, height: d.mainScreenHeight, scale: d.mainScreenScale }] : own(read('capabilities.plist'));
    for (const { width, height, scale } of panels) order.push({ id, name, at: `${Math.round(Math.min(width, height) / scale)}x${Math.round(Math.max(width, height) / scale)}@${scale}` });
  }
}
// newest first: iPhone19,2 before iPhone18,3
const age = id => id.match(/\d+/g).map(Number);
order.sort((a, b) => age(b.id)[0] - age(a.id)[0] || age(a.id)[1] - age(b.id)[1]);
// a screen fits many iPads: their generations are left off; iPhones are listed oldest first
for (const { name, at } of order.reverse()) { const short = name.startsWith('iPad') ? name.replace(/ \((\d\w+ generation|[AM]\d+( Pro)?)\)$/, '') : name; if (!screens.has(at)) screens.set(at, []); if (!screens.get(at).includes(short)) screens.get(at).push(short); }
/** "iPhone 16 Pro, 17, 17 Pro, or 18 Pro": the family's name is said once. */
const either = names => { const s = names.map((n, i) => (i && n.startsWith('iPhone ') && names[0].startsWith('iPhone ') ? n.slice(7) : n)); return s.length < 3 ? s.join(' or ') : `${s.slice(0, -1).join(', ')}, or ${s.at(-1)}`; };
for (const [id, name] of [...ids].sort()) lines.push(`id\t${id}\t${name}`);
/** Oldest first, and within a year from the smallest to the largest: 14 Pro, 15, 15 Pro, 16. */
const rank = n => { const m = n.match(/^iPhone (\d+|X\w*|SE)?(s|e)? ?(.*)$/); if (!m) return [0, n]; const g = m[1]; return [g === 'SE' ? 99 : /^X/.test(g) ? 10 : +g || 50, ['mini', 'e', '', 's', 'R', 'Plus', 's Plus', 'S', 'Pro', 'Pro Max', 'S Max'].indexOf((/^X/.test(g) ? g.slice(1) : m[2] || '') + (m[3] ? (m[2] || /^XS/.test(g) ? ' ' : '') + m[3] : ''))]; };
for (const names of screens.values()) if (names[0].startsWith('iPhone')) names.sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1] || (a < b ? -1 : 1)); else names.sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
for (const [at, names] of [...screens].sort()) lines.push(`screen\t${at}\t${either(names)}`);

/* ---- Android: names by model, from the list Google Play publishes ---- */
const raw = Buffer.from(await (await fetch('https://storage.googleapis.com/play_public/supported_devices.csv')).arrayBuffer());
const csv = raw[0] === 0xff && raw[1] === 0xfe ? raw.toString('utf16le') : raw.toString('utf8');
const models = new Map(), plain = new Set();   // plain: an id that is already a name
for (const line of csv.replace(/^﻿/, '').split(/\r?\n/).slice(1)) {
  const cells = [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => clean((m[1] ?? m[2] ?? '').replace(/""/g, '"')));
  const [brand, name, , model] = cells;
  if (!brand || !name || !model) continue;
  const title = name.toLowerCase().startsWith(brand.toLowerCase().slice(0, 4)) ? name : `${brand} ${name}`;
  const key = model.toLowerCase();
  if (title.toLowerCase() === key) { plain.add(key); continue; }
  if (title.length > 70 || model.length > 60) continue;
  // some ids belong to several devices (a region's rename): the shortest name is the plain one
  if (!models.has(key) || title.length < models.get(key)[1].length) models.set(key, [model, title]);
}
for (const key of plain) models.delete(key);
for (const [, [model, title]] of [...models].sort((a, b) => (a[0] < b[0] ? -1 : 1))) lines.push(`model\t${model}\t${title}`);

writeFileSync(OUT, lines.join('\n') + '\n');
console.log(`${ids.size} Apple ids, ${screens.size} screens, ${models.size} Android models, ${Math.round(lines.join('\n').length / 1024)} KB`);
