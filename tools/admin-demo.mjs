#!/usr/bin/env node
/* A made-up player base for the admin: fills a local database with invented people, runs the server on it, and
   photographs every place of the admin. The repository is public, so a picture of the admin shows these people and nobody else.
   Nobody here exists. The cities, phones, and internet providers do; who plays from where is made up.

   One person's data tells one story: their devices, cities, visits, races, rooms, shares, and problems fit together, in
   the order in which the game records them (src/core/tally.js, src/game/race-tally.js, server/.../Web/Tally.cs). The dice
   always fall the same way, so two runs give the same people with the same ids. Times are counted back from now.

   Usage:
     node tools/admin-demo.mjs --fill [--size now|busy] [--db billionaire_kart_admin]
         drops the database, makes it again, and fills it
           now   what the live site had on 22 December 2026: about 80 people, 260 visits, and 117 races in 8 days, half of
                 the visits the owner's own, and several hundred visits by our own tests
           busy  about 4,000 people and 6,500 races in 90 days, growing, with a day on which everybody came at once
     node tools/admin-demo.mjs --serve [--port 5230] [--db ...]
         builds the server and runs it until stopped. The admin is at /admin, and its password is "demo". Four of the
         people are online the whole time: three in a friends' room and one waiting in a public one
     node tools/admin-demo.mjs --shots DIR [--only pattern] [--widths 390,820,1440] [--dark] [--port 5230] [--db ...]
         signs in and photographs every place and every list of the admin, each with the first thing in it open, and a few
         special ones, from top to bottom. Uses the server that runs on the port, or runs one for the time it takes. Prints
         how long each page took, and fails when a page does not answer as it should, is too wide for its window, or has
         something in its console. The lists are read from the admin's own side bar, so a new one is in it
   The three can be given together: --fill --serve, or --fill --shots DIR. */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUPS } from '../src/content/cups.js';
import { HANDLE_TITLES } from '../src/content/handles.js';
import { RACERS } from '../src/content/racers.js';
import { TRACKS } from '../src/content/tracks.js';
import { ITEMS } from '../src/race/items.js';
import { HANDLING } from '../src/core/steering.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), PROJECT = join(ROOT, 'server/src/BillionaireKart.Server');
const opt = {}, args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
const usage = why => { console.error(`admin-demo: ${why}\nSee the top of tools/admin-demo.mjs.`); process.exit(2); };
if (!opt.fill && !opt.serve && !opt.shots) usage('say what to do: --fill, --serve, or --shots DIR');
if (opt.shots === true) usage('--shots needs a folder');
const SIZE = opt.size || 'now', DB = opt.db || 'billionaire_kart_admin', PORT = +(opt.port || 5230), BASE = `http://localhost:${PORT}`;
if (!['now', 'busy'].includes(SIZE)) usage('--size is now or busy');
if (!/^billionaire_kart_(admin|audit|desk)\w*$/.test(DB)) usage('the database is dropped and made again, so its name has to begin with billionaire_kart_admin, billionaire_kart_audit, or billionaire_kart_desk');
const WORK = join(tmpdir(), 'bk-admin-demo'), BUILD = join(WORK, 'build'), DLL = join(BUILD, 'bin/BillionaireKart.Server/debug/BillionaireKart.Server.dll');
mkdirSync(WORK, { recursive: true });
const log = (...a) => console.log('admin-demo:', ...a), sleep = ms => new Promise(r => setTimeout(r, ms));
const psql = (sql, db = DB) => execFileSync('psql', ['-d', db, '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

/* ================= dice ================= */

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR, NOW = Date.now(), BUSY = SIZE === 'busy';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', ROOM = 'BCDFGHJKLMNPQRSTVWXZ';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000, sum = l => l.reduce((a, b) => a + b, 0);
/** Dice of its own for everything that has a name: adding something to one person changes nobody else. */
class Dice {
  constructor(...name) { let h = 2166136261; for (const c of 'kart/' + name.join('/')) h = Math.imul(h ^ c.charCodeAt(0), 16777619); this.s = h >>> 0; for (let i = 0; i < 4; i++) this.f(); }
  f() { let t = (this.s = (this.s + 0x6D2B79F5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  in(a, b) { return a + (b - a) * this.f(); }
  int(a, b) { return Math.floor(this.in(a, b + 1)); }
  is(p) { return this.f() < p; }
  of(list) { return list[Math.floor(this.f() * list.length)]; }
  by(weights) { const all = Object.entries(weights); let x = this.f() * sum(all.map(w => w[1])); for (const [k, w] of all) if ((x -= w) < 0) return k; return all.at(-1)[0]; }
  /** Around a middle value, with now and then a much larger one. */
  long(middle, spread = .5) { return middle * Math.exp(spread * (this.f() + this.f() + this.f() - 1.5) * 1.6); }
  hex(n) { let s = ''; while (s.length < n) s += Math.floor(this.f() * 16).toString(16); return s; }
  uuid() { const h = this.hex(32); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${'89ab'[this.int(0, 3)]}${h.slice(17, 20)}-${h.slice(20)}`; }
  code(n = 10, from = LETTERS) { let s = ''; for (let i = 0; i < n; i++) s += from[Math.floor(this.f() * from.length)]; return s; }
  shuffle(list) { const l = [...list]; for (let i = l.length - 1; i > 0; i--) { const j = this.int(0, i); [l[i], l[j]] = [l[j], l[i]]; } return l; }
}

/* ================= the world ================= */

// country | language | providers at home | phone carriers | names people type | how many play there; then its cities.
// A star marks a city that `now` has.
const WORLD = `
US|en-US|Comcast Cable Communications, LLC;Charter Communications Inc;AT&T Enterprises, LLC;Verizon Business;Cox Communications Inc.|T-Mobile USA, Inc.;AT&T Mobility LLC;Cellco Partnership|Maya Dex Tasha Colby Priya Hank Noor Josie Theo Marisol Duke Winnie Omar Kit Roz Beau Ines Tucker Lupe Gus Delia Rory Opal Dre|46
*Minneapolis|Minnesota|45|-93.3|America/Chicago
*Tucson|Arizona|32.2|-110.9|America/Phoenix
*Pittsburgh|Pennsylvania|40.4|-80|America/New_York
*Austin|Texas|30.3|-97.7|America/Chicago
*Portland|Oregon|45.5|-122.7|America/Los_Angeles
*Denver|Colorado|39.7|-105|America/Denver
*Atlanta|Georgia|33.7|-84.4|America/New_York
*Chicago|Illinois|41.9|-87.6|America/Chicago
*San Diego|California|32.7|-117.2|America/Los_Angeles
*Raleigh|North Carolina|35.8|-78.6|America/New_York
*Boise|Idaho|43.6|-116.2|America/Boise
*Tampa|Florida|28|-82.5|America/New_York
*Columbus|Ohio|40|-83|America/New_York
*Providence|Rhode Island|41.8|-71.4|America/New_York
*Omaha|Nebraska|41.3|-95.9|America/Chicago
*Seattle|Washington|47.6|-122.3|America/Los_Angeles
*Nashville|Tennessee|36.2|-86.8|America/Chicago
*Albuquerque|New Mexico|35.1|-106.6|America/Denver
*Brooklyn|New York|40.7|-73.9|America/New_York
Houston|Texas|29.8|-95.4|America/Chicago
Boston|Massachusetts|42.4|-71.1|America/New_York
Detroit|Michigan|42.3|-83|America/Detroit
Salt Lake City|Utah|40.8|-111.9|America/Denver
New Orleans|Louisiana|30|-90.1|America/Chicago
Milwaukee|Wisconsin|43|-87.9|America/Chicago
Sacramento|California|38.6|-121.5|America/Los_Angeles
Honolulu|Hawaii|21.3|-157.9|Pacific/Honolulu
Kansas City|Missouri|39.1|-94.6|America/Chicago
Richmond|Virginia|37.5|-77.4|America/New_York
GB|en-GB|British Telecommunications PLC;Virgin Media Limited;Sky UK Limited|EE Limited;Vodafone Limited|Alfie Bex Callum Nia Rowan Tilly Imran Poppy Ewan Saskia|11
*Leeds|England|53.8|-1.5|Europe/London
*Bristol|England|51.5|-2.6|Europe/London
*Glasgow|Scotland|55.9|-4.3|Europe/London
*London|England|51.5|-.1|Europe/London
Cardiff|Wales|51.5|-3.2|Europe/London
Manchester|England|53.5|-2.2|Europe/London
CA|en-CA|Rogers Communications Canada Inc.;Bell Canada;TELUS Communications Inc.|Rogers Communications Canada Inc.;Bell Mobility Inc.|Avery Luc Simone Desmond Wren Mateo Jo|7
*Toronto|Ontario|43.7|-79.4|America/Toronto
*Halifax|Nova Scotia|44.6|-63.6|America/Halifax
*Calgary|Alberta|51|-114.1|America/Edmonton
Vancouver|British Columbia|49.2|-123.1|America/Vancouver
DE|de-DE|Deutsche Telekom AG;Vodafone GmbH;1&1 Versatel Deutschland GmbH|Telefonica Germany GmbH & Co.OHG;Deutsche Telekom AG|Jonas Lena Matze Frieda Emre Anni Till|7
*Berlin|Berlin|52.5|13.4|Europe/Berlin
*Hamburg|Hamburg|53.6|10|Europe/Berlin
*Leipzig|Saxony|51.3|12.4|Europe/Berlin
Munich|Bavaria|48.1|11.6|Europe/Berlin
AU|en-AU|Telstra Limited;TPG Telecom Limited;Superloop|Telstra Limited|Shaz Lachie Bronte Koa Mick Zara|5
*Melbourne|Victoria|-37.8|145|Australia/Melbourne
*Perth|Western Australia|-32|115.9|Australia/Perth
Brisbane|Queensland|-27.5|153|Australia/Brisbane
IN|en-IN|Bharti Airtel Ltd.;Reliance Jio Infocomm Limited;Atria Convergence Technologies Ltd.|Reliance Jio Infocomm Limited;Bharti Airtel Ltd.|Aarav Diya Kabir Meera Rohan Tara|6
*Pune|Maharashtra|18.5|73.9|Asia/Kolkata
*Bengaluru|Karnataka|13|77.6|Asia/Kolkata
Kochi|Kerala|10|76.3|Asia/Kolkata
BR|pt-BR|Claro NXT Telecomunicacoes Ltda;TELEFONICA BRASIL S.A;V tal|TIM S/A;Claro S.A.|Bia Caio Duda Tiago Rafa Nanda|5
*Curitiba|Parana|-25.4|-49.3|America/Sao_Paulo
*Recife|Pernambuco|-8|-34.9|America/Recife
Belo Horizonte|Minas Gerais|-19.9|-43.9|America/Sao_Paulo
MX|es-MX|Uninet S.A. de C.V.;Total Play Telecomunicaciones SA De CV|Radiomovil Dipsa, S.A. de C.V.|Chema Lola Beto Xime|3
*Guadalajara|Jalisco|20.7|-103.3|America/Mexico_City
Monterrey|Nuevo Leon|25.7|-100.3|America/Monterrey
FR|fr-FR|Orange S.A.;Free SAS;Bouygues Telecom SA|SFR SA|Manon Hugo Lou Bastien|3
*Lyon|Auvergne-Rhone-Alpes|45.8|4.8|Europe/Paris
Nantes|Pays de la Loire|47.2|-1.6|Europe/Paris
NL|nl-NL|KPN B.V.;Ziggo Services|T-Mobile Netherlands bv.|Sanne Bram Femke Daan|2
*Utrecht|Utrecht|52.1|5.1|Europe/Amsterdam
JP|ja-JP|NTT Communications Corporation;KDDI CORPORATION|SoftBank Corp.|Haru Yuki Ren Mio|3
*Fukuoka|Fukuoka|33.6|130.4|Asia/Tokyo
Sapporo|Hokkaido|43.1|141.4|Asia/Tokyo
SE|sv-SE|Telia Company AB;Bredband2 AB|Tele2 Sverige AB|Elsa Nils Freja|2
*Gothenburg|Vastra Gotaland|57.7|12|Europe/Stockholm
ES|es-ES|Telefonica De Espana S.a.u.;Orange Espagne SA|Vodafone Ono, S.A.|Nuria Iker Paz|3
*Valencia|Valencia|39.5|-.4|Europe/Madrid
Bilbao|Basque Country|43.3|-2.9|Europe/Madrid
PL|pl-PL|Orange Polska Spolka Akcyjna;Vectra S.A.|P4 Sp. z o.o.|Kasia Olek Zosia|2
*Krakow|Lesser Poland|50.1|19.9|Europe/Warsaw
IE|en-IE|Eir Broadband;Virgin Media Ireland Limited|Three Ireland (Hutchison) limited|Aoife Cian Orla|2
*Galway|Connacht|53.3|-9.1|Europe/Dublin
KR|ko-KR|Korea Telecom;SK Broadband Co Ltd|SK Telecom|Minjun Seoyeon Jiho|2
Busan|Busan|35.2|129.1|Asia/Seoul
IT|it-IT|Telecom Italia S.p.A.;Fastweb SpA|Wind Tre S.p.A.|Giulia Teo Ludo|2
Bologna|Emilia-Romagna|44.5|11.3|Europe/Rome
NZ|en-NZ|Spark New Zealand Trading Ltd|One New Zealand Group Limited|Tane Pippa Manu|2
Wellington|Wellington|-41.3|174.8|Pacific/Auckland
ZA|en-ZA|Afrihost (Pty) Ltd|Vodacom|Thandi Sipho Lerato|1
Durban|KwaZulu-Natal|-29.9|31|Africa/Johannesburg
PH|en-PH|PLDT Inc.;Converge ICT Solutions Inc.|Globe Telecom Inc.|Jun Tala Paolo|2
Cebu City|Central Visayas|10.3|123.9|Asia/Manila
ID|id-ID|PT Telekomunikasi Indonesia|PT Telekomunikasi Selular|Putri Bayu Sari|2
Bandung|West Java|-6.9|107.6|Asia/Jakarta
VN|vi-VN|VNPT Corp;Viettel Group|Viettel Group|Linh Minh Trang|2
Da Nang|Da Nang|16.1|108.2|Asia/Ho_Chi_Minh
TR|tr-TR|Turk Telekomunikasyon Anonim Sirketi|Turkcell A.S.|Deniz Ece Kerem|2
Izmir|Izmir|38.4|27.1|Europe/Istanbul
AR|es-AR|Telecom Argentina S.A.|AMX Argentina S.A.|Sol Nico Vale|2
Rosario|Santa Fe|-33|-60.7|America/Argentina/Cordoba
PT|pt-PT|Servicos De Comunicacoes E Multimedia S.A.|Vodafone Portugal|Rita Gil Ines|1
Porto|Porto|41.2|-8.6|Europe/Lisbon
CH|de-CH|Swisscom (Schweiz) AG|Sunrise GmbH|Reto Nadja|1
Basel|Basel-City|47.6|7.6|Europe/Zurich
FI|fi-FI|Elisa Oyj|DNA Oyj|Aino Eetu|1
Tampere|Pirkanmaa|61.5|23.8|Europe/Helsinki
CZ|cs-CZ|O2 Czech Republic, a.s.|T-Mobile Czech Republic a.s.|Honza Eliska|1
Brno|South Moravia|49.2|16.6|Europe/Prague
NG|en-NG|MTN NIGERIA Communication limited|MTN NIGERIA Communication limited|Chidi Amaka Tunde|1
Lagos|Lagos|6.5|3.4|Africa/Lagos`;
const CITIES = []; let land;
for (const line of WORLD.trim().split('\n')) {
  const f = line.split('|');
  if (/^[A-Z]{2}$/.test(f[0])) { land = { country: f[0], lang: f[1], homes: f[2].split(';'), carriers: f[3].split(';'), names: f[4].split(' '), weight: +f[5], cities: 0 }; continue; }
  CITIES.push({ land, city: f[0].replace('*', ''), now: f[0][0] === '*', region: f[1], lat: +f[2], lon: +f[3], tz: f[4] }); land.cities++;
}
const cityOf = name => CITIES.find(c => c.city === name) || usage(`no city ${name}`);
const zones = {};
/** Minutes ahead of UTC today. */
const ahead = tz => zones[tz] ??= (() => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(NOW).map(x => [x.type, +x.value])); return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - NOW) / MIN); })();

const LAP = { 'silicon-valley': 36, 'bliss-hills': 34, 'crypto-cove': 37, 'datacenter-dash': 39, 'capitol-hill': 42, 'burning-circuit': 35, 'mars-colony': 43, 'singularity-speedway': 40, davos: 47, 'international-waters': 44, 'wework-memorial': 41, 'boring-tunnel': 38, 'apple-park': 45 };
const LIKED = { 'silicon-valley': 39, 'bliss-hills': 14, davos: 10, 'crypto-cove': 8, 'mars-colony': 8, 'capitol-hill': 7, 'datacenter-dash': 6, 'burning-circuit': 6, 'boring-tunnel': 5, 'international-waters': 4, 'singularity-speedway': 4, 'wework-memorial': 4, 'apple-park': 2 };
for (const t of TRACKS) { LAP[t.id] ??= 40; LIKED[t.id] ??= 4; }   // a track that is newer than this file
const TRACK = Object.fromEntries(TRACKS.map(t => [t.id, t.name])), RACER = Object.fromEntries(RACERS.map(x => [x.id, x.short || x.name])), ITEM_IDS = Object.keys(ITEMS);
/** Where people give up: a track's own hard spot, as a part of the race, and how many more leave there than elsewhere. */
const HARD = { 'datacenter-dash': [.42, 2.6], 'international-waters': [.63, 1.7], davos: [.29, 1.4] };
const CC = { 50: 1.35, 100: 1.15, 150: 1, 200: .86 };

/* ---------- what people play on ---------- */

const NAMED = { id: {}, screen: {}, model: {} };
for (const line of readFileSync(join(PROJECT, 'Analytics/devices.tsv'), 'utf8').split('\n')) { const [kind, key, name] = line.split('\t'); if (name) NAMED[kind][key] = name; }
const IPHONES = [['iPhone18,1', 402, 874, 8], ['iPhone18,3', 402, 874, 8], ['iPhone18,2', 440, 956, 12], ['iPhone17,1', 402, 874, 8], ['iPhone17,3', 393, 852, 8], ['iPhone16,1', 393, 852, 8], ['iPhone15,4', 393, 852, 6], ['iPhone17,5', 390, 844, 8], ['iPhone14,5', 390, 844, 4], ['iPhone19,2', 402, 874, 12], ['iPhone12,1', 414, 896, 4]];
const IPADS = [['iPad14,8', 820, 1180, 8], ['iPad15,7', 820, 1180, 6], ['iPad16,1', 744, 1133, 8], ['iPad16,6', 1032, 1376, 8]];
const DROIDS = [['SM-S938U', 'samsung', 412, 891, 3.5, 'Adreno (TM) 830', 12, 60], ['SM-S931B', 'samsung', 360, 780, 3, 'Adreno (TM) 830', 12, 60], ['Pixel 9', 'Google', 412, 923, 2.63, 'Mali-G715', 12, 58], ['Pixel 10', 'Google', 412, 923, 2.63, 'PowerVR D-Series DXT-48-1536', 12, 59], ['SM-A556B', 'samsung', 384, 832, 2.81, 'Xclipse 530', 8, 47], ['SM-A165F', 'samsung', 384, 832, 2.81, 'Mali-G57 MC2', 4, 29], ['24117RN76G', 'Xiaomi', 393, 873, 2.75, 'Mali-G57 MC2', 6, 31], ['CPH2609', 'OnePlus', 412, 919, 3.5, 'Adreno (TM) 740', 16, 60], ['Pixel 7', 'Google', 412, 915, 2.63, 'Mali-G710', 8, 52]];
const TABS = [['SM-X710', 'samsung', 800, 1280, 2, 'Adreno (TM) 740', 8, 60], ['SM-X210', 'samsung', 800, 1280, 1.5, 'Adreno (TM) 619', 4, 34]];
const ANGLE = (gpu, more) => `ANGLE (${gpu.split(' ')[0]}, ${gpu} ${more})`;
const PCS = [['NVIDIA GeForce RTX 4060', 2560, 1440, 1, 16, 32, 60], ['NVIDIA GeForce GTX 1660 SUPER', 1920, 1080, 1, 12, 16, 60], ['AMD Radeon RX 6700 XT', 2560, 1440, 1, 16, 32, 60], ['Intel(R) UHD Graphics 620', 1536, 864, 1.25, 8, 8, 33], ['Intel(R) Iris(R) Xe Graphics', 1920, 1200, 1.5, 12, 16, 51]];
const MACS = [['Apple M2', 1512, 982, 8, 'Apple Mac14,2'], ['Apple M4 Pro', 1728, 1117, 14, 'Apple Mac16,8'], ['Apple M1', 1440, 900, 8, 'Apple MacBookAir10,1']];
const SAFARI = 'AppleWebKit/605.1.15 (KHTML, like Gecko)', CHROME = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0';

/** Everything that a device says of itself, as Web/Tally.cs would have stored it. */
function device(r, kind, like) {
  const d = { kind, visitor: r.uuid(), browserId: r.uuid(), code: r.code(), dpr: 3, touch: true, form: 'phone', platform: 'ios', fps: 60, quality: 'high', cores: 6 };
  const app = (os, store, hw) => { Object.assign(d, { app: os, store, browser: 'app', browserId: null, standalone: true, hw }); };
  const pc = () => { const [gpu, w, h, dpr, cores, mem, fps] = like || r.of(PCS); d.like = [gpu, w, h, dpr, cores, mem, fps]; Object.assign(d, { form: 'desktop', platform: 'desktop', touch: false, screen: [w, h], dpr, cores, mem: Math.min(8, mem), gpu: ANGLE(gpu, 'Direct3D11 vs_5_0 ps_5_0, D3D11'), fps, quality: fps < 45 ? 'medium' : 'ultra', model: 'Windows PC' }); return mem; };
  const mac = () => { const [gpu, w, h, cores, id] = like || r.of(MACS); d.like = [gpu, w, h, cores, id]; Object.assign(d, { form: 'desktop', platform: 'desktop', touch: false, screen: [w, h], dpr: 2, cores, gpu: ANGLE(gpu, 'ANGLE Metal Renderer: ' + gpu), quality: 'ultra', model: 'Mac' }); return id; };
  const mobile = list => { const m = like || r.of(list); d.like = m; return m; };
  const iphone = () => { const [id, w, h, mem] = mobile(IPHONES), v = id === 'iPhone12,1' ? '26.5' : r.by({ '27.2': 6, '27.1': 2, '26.6': 1 }); Object.assign(d, { screen: [w, h], dpr: id === 'iPhone12,1' ? 2 : 3, gpu: 'Apple GPU', system: 'iOS ' + v, fps: mem < 6 ? 48 : 60, quality: mem < 6 ? 'medium' : 'high' }); return { id, v, mem }; };
  const droid = list => { const [id, maker, w, h, dpr, gpu, mem, fps] = mobile(list), v = fps < 45 ? '15' : r.by({ 16: 5, 17: 1 }); Object.assign(d, { platform: 'android', screen: [w, h], dpr, gpu, mem: Math.min(8, mem), cores: 8, system: 'Android ' + v, model: NAMED.model[id] || id, fps, quality: fps < 40 ? 'low' : fps < 55 ? 'medium' : 'high', form: list === TABS ? 'tablet' : 'phone' }); return { id, maker, v, mem }; };
  const hints = (platform, version, model = '') => { d.ua = { model: model || undefined, platform, version, arch: 'arm64' }; };
  switch (kind) {
    case 'iphone-app': case 'iphone-beta': case 'ipad-app': {
      const pad = kind === 'ipad-app', x = pad ? (() => { const [id, w, h, mem] = mobile(IPADS); Object.assign(d, { form: 'tablet', screen: [w, h], dpr: 2, gpu: 'Apple GPU', system: 'iPadOS 27.2', cores: 8 }); return { id, v: '27.2', mem }; })() : iphone();
      d.model = NAMED.id[x.id] || x.id; d.agent = `Mozilla/5.0 (${pad ? 'iPad' : 'iPhone'}; CPU ${pad ? '' : 'iPhone '}OS 18_7 like Mac OS X) ${SAFARI} Mobile/15E148`;
      app(pad ? 'ipados' : 'ios', 'appstore', { model: x.id, osVersion: x.v, memoryMb: x.mem * 1024, refreshHz: x.mem > 6 ? 120 : 60, arch: 'arm64', installer: kind === 'iphone-beta' ? 'testflight' : undefined }); break;
    }
    case 'droid-app': case 'tab-app': { const x = droid(kind === 'tab-app' ? TABS : DROIDS); d.agent = `Mozilla/5.0 (Linux; Android ${x.v}; ${x.id}; wv) ${CHROME} Mobile Safari/537.36`; app('android', 'direct', { model: x.id, maker: x.maker, osVersion: x.v, apiLevel: +x.v + 20, memoryMb: x.mem * 1024, refreshHz: x.mem > 6 ? 120 : 60, arch: 'arm64-v8a' }); break; }
    case 'windows-app': { const mem = pc(); d.system = 'Windows 11'; d.agent = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Electron/39.2.0 Safari/537.36`; app('windows', 'direct', { osVersion: '11', memoryMb: mem * 1024, refreshHz: 60, arch: 'x64' }); break; }
    case 'mac-app': { const id = mac(); d.system = 'macOS 27.1'; d.model = id; d.agent = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`; app('macos', 'direct', { model: id, maker: 'Apple', osVersion: '27.1', memoryMb: 16384, refreshHz: 60, arch: 'arm64' }); break; }
    case 'deck-app': Object.assign(d, { form: 'handheld', platform: 'desktop', screen: [1280, 800], dpr: 1, gpu: ANGLE('AMD Custom GPU 0405', '(radeonsi vangogh)'), cores: 8, model: 'Valve Jupiter', system: 'Linux', fps: 58, agent: `Mozilla/5.0 (X11; Linux x86_64) ${CHROME} Electron/39.2.0 Safari/537.36` }); app('linux', 'direct', { model: 'Jupiter', maker: 'Valve', memoryMb: 16384, refreshHz: 90, arch: 'x64' }); break;
    case 'iphone': case 'instagram': { const x = iphone(); d.model = NAMED.screen[`${d.screen.join('x')}@${d.dpr}`] || 'iPhone'; d.browser = kind === 'iphone' ? 'safari' : 'inapp'; d.agent = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${SAFARI} ${kind === 'iphone' ? `Version/${x.v} Mobile/15E148 Safari/604.1` : 'Mobile/15E148 Instagram 411.0.0'}`; break; }
    case 'ipad': { const [, w, h] = mobile(IPADS); Object.assign(d, { form: 'tablet', screen: [w, h], dpr: 2, gpu: 'Apple GPU', cores: 8, browser: 'safari', system: 'iPadOS 27.2', model: NAMED.screen[`${w}x${h}@2`], agent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI} Version/27.2 Safari/605.1.15` }); break; }
    case 'droid': { const x = droid(DROIDS); d.browser = 'chrome'; hints('Android', x.v + '.0.0', x.id); d.agent = `Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Mobile Safari/537.36`; break; }
    case 'droid-firefox': { const x = droid(DROIDS); d.browser = 'firefox'; d.gpu = d.gpu + ', or similar'; d.agent = `Mozilla/5.0 (Android ${x.v}; ${x.id}; rv:146.0) Gecko/146.0 Firefox/146.0`; break; }
    case 'windows': case 'edge': pc(); d.browser = kind === 'edge' ? 'edge' : 'chrome'; d.system = 'Windows 11'; hints('Windows', '19.0.0'); d.agent = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36${kind === 'edge' ? ' Edg/143.0.0.0' : ''}`; break;
    case 'windows-firefox': pc(); d.browser = 'firefox'; d.system = 'Windows'; d.gpu = undefined; d.agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0'; break;
    case 'mac': mac(); d.browser = 'chrome'; d.system = 'macOS 27.1'; hints('macOS', '27.1.0'); d.agent = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${CHROME} Safari/537.36`; break;
    case 'mac-safari': mac(); d.browser = 'safari'; d.gpu = 'Apple GPU'; d.system = 'macOS'; d.agent = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI} Version/27.1 Safari/605.1.15`; break;
    case 'mac-firefox': mac(); d.browser = 'firefox'; d.system = 'macOS'; d.agent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0'; break;
    case 'linux': pc(); d.browser = 'firefox'; d.system = 'Linux'; d.model = 'Linux PC'; d.agent = 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0'; break;
    default: usage(`no device ${kind}`);
  }
  return d;
}
/** The game added to the Home Screen from this browser: the same browser by its cookie, and a new visitor. `apart`: without the cookie, so that nothing says so. */
const homeScreen = (r, d, apart) => ({ ...d, kind: 'home', visitor: r.uuid(), code: r.code(), browserId: apart ? r.uuid() : d.browserId, standalone: true });

/* ================= people, and what they do ================= */

const W = { people: [], visits: [], stays: [], rated: [], shares: [], views: [], known: [], links: [], reports: [], live: [], players: [], handles: new Set(), rooms: 0, since: NOW - (BUSY ? 90 : 7.7) * DAY };

/** The versions of the site, the latest first. The hashes are the repository's own, so that links to its code work. */
const RELEASES = (() => {
  const n = BUSY ? 60 : 16, r = new Dice('releases'), git = spawnSync('git', ['-C', ROOT, 'log', '--first-parent', '--format=%H', '-n', String(n * 3)], { encoding: 'utf8' }).stdout?.trim().split('\n') || [];
  return Array.from({ length: n }, (_, i) => ({ sha: git[i * 3]?.length === 40 ? git[i * 3] : r.hex(40), at: i === 0 ? NOW - 4.5 * HOUR : i === n - 1 ? W.since - DAY : NOW - 4.5 * HOUR - (i + r.in(-.3, .3)) * (NOW - W.since) / n }));
})();
const buildAt = t => (RELEASES.find(x => x.at <= t) || RELEASES.at(-1)).sha;
/** Apps tell their own build number, and why a TV came or went, only since a release: tonight's, on the live site. */
const appAt = t => !BUSY ? { version: '1.0.0', build: t > NOW - 4.5 * HOUR ? '3140' : undefined } : t > NOW - 6 * DAY ? { version: '1.1.0', build: '3262' } : { version: '1.0.0', build: t > NOW - 21 * DAY ? '3140' : undefined };

function person(spec = {}) {
  const i = W.people.length, r = new Dice('person', i), place = spec.city ? cityOf(spec.city) : cityOf(r.by(Object.fromEntries(CITIES.filter(c => BUSY || c.now).map(c => [c.city, c.land.weight / c.land.cities]))));
  const homes = place.land.homes, own = new Dice('city', place.city).int(0, homes.length - 1);
  const p = { i, r, place, home: homes[r.is(.7) ? own : r.int(0, homes.length - 1)], carrier: r.of(place.land.carriers), skill: r.in(.05, .75), raced: 0, devices: [], visits: [], busy: [], player: null,
    likes: r.shuffle(RACERS.map(x => x.id)).slice(0, 3), steering: r.by({ smooth: 5, classic: 3, linear: 1, fixed: 1, instant: 1, grip: 1 }), ...spec };
  // what a new player is given at random, and most keep; some played before that began
  const test = new Dice('steering', i); if (test.is(.85)) { p.given = test.of(HANDLING); p.steering = spec.steering || (test.is(.8) ? p.given : test.of(HANDLING)); }
  p.devices = (spec.on || [r.by(KINDS)]).map(k => (typeof k === 'string' ? device(r, k) : k));
  // an app on a phone and on a tablet of one iCloud account; a browser and an app that went online as the same player
  const apple = p.devices.filter(d => ['ios', 'ipados', 'macos'].includes(d.app)); if (apple.length > 1) { const account = r.hex(32); for (const d of apple) d.hw.account = account; }
  W.people.push(p); return p;
}
const KINDS = { 'iphone-app': 17, 'droid-app': 13, 'windows-app': 5, 'mac-app': 3, 'deck-app': 1, 'ipad-app': 3, 'tab-app': 2, iphone: 10, instagram: 1.5, ipad: 1.5, droid: 10, 'droid-firefox': 1, windows: 10, edge: 2.5, 'windows-firefox': 3, mac: 4, 'mac-safari': 3, 'mac-firefox': 1, linux: 1 };

/** The online player: made when somebody first goes online or shares. */
function player(p, at) {
  if (p.player) { p.player.created = Math.min(p.player.created, at); return p.player; }
  const r = new Dice('player', p.i ?? p.name); let title, number;
  do { title = r.int(0, HANDLE_TITLES.length - 1); number = r.int(1, 99); } while (W.handles.has(title * 1e4 + number));
  W.handles.add(title * 1e4 + number);
  W.players.push(p.player = { id: r.uuid(), title, number, mu: 25, sigma: 25 / 3, races: 0, created: at, seen: at });
  return p.player;
}

/** What a page records, in order, on a clock in milliseconds. */
class Tape {
  constructor() { this.t = 0; this.e = []; this.on = 0; this.races = 0; this.screen = undefined; }
  add(name, props = {}) { this.e.push({ at: this.t, name, props }); return this; }
  wait(s, looking = true) { this.t += Math.round(s * SEC); if (looking) this.on += s; return this; }
  until(t) { if (t > this.t) this.wait((t - this.t) / SEC); return this; }
  show(name) { this.add('screen', { name, from: this.screen }); this.screen = name; return this; }
  /** The same, beginning at another time. */
  shift(ms) { for (const e of this.e) e.at += ms; this.t += ms; return this; }
}

/* ---------- arriving ---------- */

const REFERRERS = { reddit: 'https://www.reddit.com/', hn: 'https://news.ycombinator.com/', x: 'https://t.co/', google: 'https://www.google.com/', bing: 'https://www.bing.com/search?q=billionaire+kart+racing+game', duck: 'https://duckduckgo.com/', chatgpt: 'https://chatgpt.com/', discord: 'https://discord.com/', itch: 'https://itch.io/', blog: 'https://www.arcadepostbox.example/links', youtube: 'https://www.youtube.com/', tiktok: 'https://www.tiktok.com/' };
/** The links with a tag that were posted somewhere, and how many days ago. */
const TAGGED = BUSY ? [['reddit', 'post', 'r-webgames', 84], ['discord', 'post', 'indie-racers', 61], ['newsletter', 'email', 'winter-launch', 45], ['youtube', 'video', 'lap-guide', 38], ['hackernews', 'post', 'show-hn', 24], ['bluesky', 'post', 'trailer', 12]] : [['reddit', 'post', 'r-webgames', 7], ['hackernews', 'post', 'show-hn', 6], ['newsletter', 'email', 'winter-launch', 4]];
const COMING = BUSY ? { front: 26, play: 10, reddit: 14, hn: 4, x: 5, google: 15, bing: 3, duck: 2, chatgpt: 3, discord: 5, itch: 2, blog: 3, youtube: 4, tiktok: 3, campaign: 7, guide: 5, download: 3, tvguide: 1, support: 2 } : { front: 24, play: 7 };
/** How a visit came: what its first page was, and who sent it. */
function arrival(how, more = {}) {
  const v = { landing: 'home', first_page: 'front', site: 'front', route: 'play', ...more };
  if (how === 'play') Object.assign(v, { first_page: 'play', site: null });
  else if (how === 'app') Object.assign(v, { first_page: 'app', site: null, route: null });
  else if (how === 'installed') Object.assign(v, { first_page: 'installed', site: null, route: 'installed' });
  else if (how === 'resume') Object.assign(v, { landing: 'resume', first_page: 'resume', site: null, route: null });
  else if (how === 'room') Object.assign(v, { landing: 'room', first_page: 'room', site: null, route: 'room' });
  else if (how === 'share') Object.assign(v, { landing: 'challenge', first_page: 'challenge', site: null, route: 'challenge' });
  else if (how === 'campaign') [v.utm_source, v.utm_medium, v.utm_campaign] = more.tag || TAGGED[0];
  else if (['guide', 'quiz', 'support', 'tvguide', 'download', 'directory', 'license', 'bench'].includes(how)) Object.assign(v, { first_page: how, site: how });
  if (REFERRERS[how] || how === 'guide') { v.ref = REFERRERS[how] || REFERRERS.google; if (['google', 'bing', 'duck'].includes(how) && more.guide) Object.assign(v, { first_page: 'guide', site: 'guide' }); }
  return v;
}

/** The website's pages before the game. Returns whether Play was pressed. */
function website(tape, v, r, play) {
  const track = v.guide || r.by(LIKED), page = (name, more) => tape.add('page', { name, ...more }), press = (to, entry, more) => { tape.add('press', { on: v.site, to, play: true, entry, ...more }); v.entry ||= { kind: entry, ...more }; };
  const leave = (part, deep) => { tape.add('away', { screen: v.site, part, deep }); return false; };
  switch (v.site) {
    case 'guide': page('guide', { track }); tape.wait(r.long(24)); if (r.is(.4)) { tape.add('preview', { track }); tape.wait(r.in(4, 15)); } if (!play) return leave(); press('/play?race=' + track, 'guide', { track }); break;
    case 'license': case 'quiz': page('quiz'); tape.wait(r.long(50)); { const racer = r.of(RACERS).id; page('license', { racer }); tape.wait(r.in(6, 20)); if (!play) return leave(); press('/play?racer=' + racer, 'license', { racer }); } break;
    case 'download': { const guide = v.of || r.of(['android', 'windows', 'linux', 'mac', 'ios', 'steam']); page('download', { guide }); tape.wait(r.long(20)); const [choice, step] = { android: ['primary', 'apkFile'], windows: ['direct', 'universal'], linux: ['snap'], mac: ['direct', 'download'], ios: ['primary'], steam: ['linux', 'download'] }[guide];
      if (r.is(.75)) { tape.add('guide_choice', { page: guide, choice, step }); tape.wait(r.long(25)); if (guide === 'linux') tape.add('command_copy', { page: guide, choice }); if (guide === 'android' && r.is(.6)) tape.add('guide_choice', { page: guide, choice, step: 'permission' }); } return leave(); }
    case 'tvguide': page('tvguide'); tape.wait(r.long(20)); if (r.is(.7)) tape.add('guide_choice', { page: 'tv', choice: r.of(['wireless', 'cable']), step: r.of(['ios', 'android', 'computer']) }); tape.wait(r.long(20)); return leave();
    case 'support': case 'directory': case 'bench': page(v.site, {}); tape.wait(r.long(30)); if (!play) return leave(); press('/play', v.site); break;
    default: {
      page('front'); const parts = ['racers', 'tracks', 'chaos', 'together', 'rich', 'end'], deep = play && r.is(.55) ? 0 : r.int(0, 6);
      tape.wait(r.long(play ? 5 : 9));
      for (const part of parts.slice(0, deep)) { tape.add('section', { part }); tape.wait(r.long(4)); if (part === 'tracks' && r.is(.25)) { tape.add('preview', { track }); tape.wait(r.in(3, 12)); } }
      if (!play) return leave(parts[deep - 1] || 'hero', r1((deep + 1) / 8));
      const entry = deep === 0 ? 'hero' : deep >= 6 ? 'end' : r.by({ hero: 2, bar: 3, track: 2, racer: 2, friends: 1 });
      press({ track: '/play?race=' + track + '&quick=1', racer: '/play?racer=' + (v.racer = v.p.likes[0]), friends: '/play?go=create' }[entry] || '/play', entry, entry === 'track' ? { track } : entry === 'racer' ? { racer: v.racer } : {});
      if (entry === 'track') { v.route = 'quick'; v.quick = track; }
      if (r.is(.12)) { page('directory'); tape.wait(3); }
    }
  }
  tape.wait(.6); return true;
}

/** The game comes up: the title, and the menu. */
function boot(tape, v, r, { menu = true } = {}) {
  const { d } = v, ms = Math.round(d.app ? r.long(1900, .4) : r.long(d.form === 'desktop' ? 1900 : 3300, .8) * (v.back ? .6 : 1));
  if (!d.app) tape.add('game_open', { route: v.route, track: v.quick || v.guide, racer: v.racer });
  if (v.link) tape.add('link_open', { launch: v.link.room ? 'room' : 'challenge', ...v.link });
  tape.wait(ms / 1000);
  tape.add('boot', { ms, quality: d.quality, first_byte: d.app ? undefined : Math.round(ms * .12), page_ready: Math.round(ms * .35), files: 118, kb: v.back || d.app ? r.int(20, 90) : r.int(5200, 7400) });
  if (!menu) return;
  tape.wait(.2).show('title').wait(r.long(4));
  if (v.share) { tape.add('challenge_open', { id: v.share.id, mode: v.share.mode, track: v.share.track, cc: v.share.cc }); tape.wait(r.in(2, 6)); }
}
/** A look around the menus. */
function look(tape, v, r) {
  for (const s of r.shuffle(['options', 'howto', 'records', 'items', 'racers', 'tracks']).slice(0, r.int(0, 2))) tape.show(s).wait(r.long(9));
  const x = new Dice('look', v.id), apple = v.d.app === 'ios' || v.d.app === 'ipados';
  if (apple && x.is(.3)) { tape.add('gamecenter_open', { view: x.by({ leaderboard: 3, achievements: 2, dashboard: 1 }), from: 'main', ok: x.is(.8), why: undefined }).wait(x.in(4, 15)); }
  if (x.is(.16)) { tape.wait(x.in(6, 40)); tape.add('guide_close', { guide: 'together', from: 'main', tabs: x.shuffle(['friends', 'pads', 'pair']).slice(0, x.int(1, 3)), seconds: x.int(6, 45), did: x.by({ none: 3, join: 1, pair: 1, add_players: 1 }) }); }
}

/* ---------- a race ---------- */

const some = (r, n, ids = ITEM_IDS) => { const o = {}; for (let i = 0; i < n; i++) { const k = r.of(ids); o[k] = (o[k] || 0) + 1; } return o; };
const HURTS = ITEM_IDS.filter(k => ITEMS[k].hit);
/** One race on the tape. `s` says which one, and may settle how it goes: `outcome` ("closed": the game was closed), `rank`, `time`. */
function race(tape, v, r, s) {
  const { p, d } = v, trial = s.mode === 'timetrial', humans = s.humans || s.players || 1, players = s.players || 1, field = trial ? 1 : 8, laps = 3, cc = s.cc || +r.by({ 50: 2, 100: 3, 150: 8, 200: 2 }), able = p.skill + Math.min(.3, p.raced * .012);
  const hard = HARD[s.track], outcome = s.outcome || r.by({ finished: 58 + Math.min(16, p.raced * 2), quit: (BUSY ? 13 : 26) * (hard?.[1] || 1), restart: 4, closed: 6 }), ends = outcome === 'finished' ? 1 : outcome === 'restart' ? r.in(.03, .4) : hard && r.is(.7) ? hard[0] + r.in(-.05, .08) : r.f() ** 1.4 * .92;
  const racer = s.racer || (r.is(.75) ? p.likes[0] : r.of(p.likes)), rank = trial ? 1 : s.rank || 1 + Math.min(7, Math.floor(8 * r.f() ** (.75 + able * 1.7)));
  const total = s.time || LAP[s.track] * CC[cc] * laps * (1.14 - able * .14 + rank * .008 + r.in(0, .03)), tv = v.onTv || undefined;
  const base = { race: ++tape.races, track: s.track, mode: s.mode || 'race', online: !!s.room, cc, level: s.level || r.by({ easy: 3, normal: 6, hard: 2 }), laps, players, cup: s.cup, cup_race: s.cup_race, guide: s.quick || undefined, public: s.room ? !!s.pub : undefined, room: s.room, challenge: s.challenge };
  const hand = s.pad ? 'phone' : tv && d.app ? 'phone' : d.touch ? 'touch' : d.form === 'handheld' || p.i % 5 === 0 ? 'pad' : 'keyboard';
  const steering = hand === 'touch' ? (r.is(.12) ? r.of(['smooth', 'classic', 'linear']) : p.steering) : hand === 'phone' ? 'smooth' : undefined;
  tape.add('race_start', { ...base, action: s.quick ? s.action || 'entry' : undefined, racers: [racer, ...(players > 1 ? [r.of(RACERS).id] : [])], field, humans, with: s.with, host: s.host, career: 0, controls: [hand, ...(players > 1 ? ['phone'] : [])],
    settings: { quality: d.quality, steering, tilt: false, auto_go: d.touch && p.i % 4 === 0, flick: d.touch, smart_steer: p.i % 3 === 0, auto_trick: false, shake: true, map: true, portrait: false }, tv });
  const go = tape.t + 6800, lapAt = [0, 1, 2].map(() => r.in(.97, 1.03)), k = total / sum(lapAt), laptimes = lapAt.map(x => r3(x * k)), ranks = [clamp(rank + r.int(-1, 3), 1, field), clamp(rank + r.int(-1, 1), 1, field), rank];
  const marks = [0, .05, .25, .5, .75].map(f => ({ f, name: 'race_progress', props: { race: base.race, track: s.track, percent: f * 100, steering, race_time: r1(f * total), tv } }));
  let at = 0; laptimes.slice(0, 3).forEach((time, i) => { at += time; marks.push({ f: at / total * .9999, name: 'lap', props: { ...base, racer, steering, lap: i + 1, time, rank: ranks[i], at: r1(at), tv } }); });
  for (const m of marks.sort((a, b) => a.f - b.f)) if (m.f <= ends) { tape.until(go + m.f * total * SEC); tape.add(m.name, m.props); }
  const heavy = ['datacenter-dash', 'mars-colony', 'davos'].includes(s.track) ? 6 : 0, fps = Math.round(clamp(d.fps - (d.fps < 60 ? heavy : 0) + r.in(-3, 1), 14, 60));
  if (fps < 35 && r.is(.35)) tape.add('quality_drop', { from: d.quality === 'low' ? 'medium' : d.quality, to: 'low', track: s.track });
  tape.until(go + ends * total * SEC);
  p.raced += outcome === 'finished' ? 1 : 0;
  if (outcome === 'closed') { tape.add('away', { screen: 'race', racing: true, track: s.track, race: base.race, phase: 'race', progress: r3(ends), race_time: r1(ends * total) }); return { outcome, racer, rank, cc }; }
  const done = outcome === 'finished', one = (who, place) => ({ racer: who, rank: place, finished: done, time: done ? r3(total) : null, best_lap: ends > .34 ? Math.min(...laptimes.slice(0, Math.floor(ends * 3) || 1)) : null, lap_times: laptimes.slice(0, Math.floor(ends * 3.0001)), progress: r3(ends),
    hits_given: 0, hits_taken: 0, drifts: Math.round(r.in(6, 26) * ends), boosts: Math.round(r.in(4, 20) * ends), coins: Math.round(r.in(5, 28) * ends), items: Math.round(r.in(5, 11) * ends), overtakes: Math.round(r.in(2, 16) * ends), top_speed: r1(r.in(33, 41)), airtime: r1(r.in(2, 11) * ends),
    rating_change: s.pub && done ? r.int(-90000, 260000) : undefined, rescues: r.is(.45) ? r.int(1, 1 + Math.round((1 - able) * 3)) : 0, walls: Math.round(r.long(5 * (1.3 - able)) * ends), tricks: r.int(0, 9), steering, lap_steering: laptimes.slice(0, Math.floor(ends * 3)).map(() => steering ?? null), ranks: ranks.slice(0, Math.floor(ends * 3.0001)),
    used: some(r, Math.round(r.in(4, 9) * ends)), hit_by: trial ? {} : some(r, r.int(0, 4), HURTS), hit_with: trial ? {} : some(r, r.int(0, 3), HURTS) });
  const all = [one(racer, rank), ...(players > 1 ? [one(r.of(RACERS).id, clamp(rank + 2, 1, 8))] : [])]; for (const x of all) { x.hits_given = sum(Object.values(x.hit_with)); x.hits_taken = sum(Object.values(x.hit_by)); }
  if (done) tape.wait(r.in(1, 3));
  const adds = f => sum(all.map(x => x[f]));
  tape.add('race_end', { ...base, outcome, race_time: r1(ends * total), rank, finished: done, time: done ? r3(total) : null, best_lap: all[0].best_lap, progress: r3(ends), gap: done && !trial ? r3(rank === 1 ? -r.long(2.2, .9) : (rank - 1) * r.in(.7, 2.4)) : undefined,
    rescues: adds('rescues'), walls: adds('walls'), hits_taken: adds('hits_taken'), hits_given: adds('hits_given'), fps, slow_frames: r3(clamp((60 - fps) / 60 + r.in(0, .02), 0, 1)), pauses: r.is(.15) ? 1 : 0, quality: d.quality, tv, p: all });
  if (done) { tape.wait(.5).show('results').wait(r.long(9)); if (s.challenge) tape.add('challenge_result', { id: s.challenge, beat: total * 1000 < (s.beat || 0) }); if (!d.app && r.is(.4)) { const phone = d.platform !== 'desktop'; tape.add('app_offer', { on: 'results', kind: phone ? 'download' : 'install', to: { ios: 'ios', android: 'android', desktop: 'windows' }[d.platform] }); if (r.is(.2)) { tape.add('app_offer_open', { on: 'results', kind: phone ? 'sheet' : 'install', to: d.platform === 'desktop' ? 'windows' : d.platform }); tape.add('install_open', { kind: d.platform, room: false, has_app: false }); tape.wait(r.in(3, 12)); if (r.is(.5)) tape.add('store_open', { on: 'sheet', store: d.platform === 'android' ? 'apk' : 'testflight' }); } } }
  if (s.share && done) share(tape, v, r, s.share, { track: s.track, cc, rank, field, racer, timeMs: Math.round(total * 1000), mode: trial ? 'trial' : 'race' });
  return { outcome, racer, rank, cc, total };
}

const spoken = ms => `${Math.floor(ms / 60000)}:${(ms % 60000 / 1000).toFixed(1).padStart(4, '0')}`;
const HEADS = { 1: ['{n} wins. Everyone else pivots to AI.', '{n} takes {t}. Investors pretend they saw it coming.', 'Unicorn alert: {n} takes {t}', '{n} wins {t} without reading the terms of service'], 2: ['{n} settles for {p}. Terms of the settlement undisclosed.', '{n} takes {p} at {t}, demands a recount', '{n} on the podium, already blaming the algorithm'], 4: ['{n} finishes {p}, insists it was the plan all along', '{n} {p} at {t}. Analysts call it a strong quarter.'] };
/** A shared result, to be handed to whoever sends it and whoever opens it. */
const newShare = r => ({ id: r.code(12), code: r.code() });
function share(tape, v, r, s, facts) {
  tape.wait(r.in(2, 6));
  Object.assign(s, facts); s.at = tape.t; s.tape = tape; s.p = v.p;
  const place = ['', '1st', '2nd', '3rd'][s.rank] || s.rank + 'th';
  s.title = `Beat my ${spoken(s.timeMs)} on ${TRACK[s.track]}`; s.head = r.of(HEADS[s.rank === 1 ? 1 : s.rank < 4 ? 2 : 4]).replaceAll('{n}', RACER[s.racer]).replaceAll('{t}', TRACK[s.track]).replaceAll('{p}', place);
  const phone = v.d.platform !== 'desktop'; s.via = phone ? r.by({ Messages: 4, WhatsApp: 4, Discord: 1 }) : 'Discord';
  tape.add('share', { how: phone ? 'shared' : 'copied', id: s.id, code: s.code, via: v.d.app && phone ? s.via : undefined, mode: s.mode, track: s.track, cc: s.cc, rank: s.rank, racer: s.racer });
  W.shares.push(s); v.online = true;
}

/** A cup: four races, one after the other, unless they stop. */
function cup(tape, v, r, id, races = 4) {
  const c = CUPS.find(x => x.id === id), cc = 150, level = 'normal'; let points = 0;
  tape.show('cups').wait(r.long(5)); tape.add('cup_start', { cup: id, cc, level, players: 1, racers: [v.p.likes[0]] });
  for (let i = 0; i < races; i++) { const x = race(tape, v, r, { track: c.tracks[i], mode: 'cup', cup: id, cup_race: i + 1, cc, level, racer: v.p.likes[0], outcome: i < races - 1 || races === 4 ? 'finished' : undefined }); points += [15, 12, 10, 8, 6, 4, 2, 1][x.rank - 1]; }
  if (races === 4) { const rank = points > 46 ? 1 : points > 38 ? 2 : points > 30 ? 3 : 5; tape.wait(4).show('cupResults'); tape.add('cup_end', { cup: id, cc, level, players: 1, rank, points, stars: Math.max(0, 4 - rank) }); tape.wait(r.in(4, 15)); }
}

/* ---------- a visit ---------- */

/** Where somebody was at a time: at home, or on a trip. */
const whereAt = (p, t) => p.trips?.find(x => t >= x.from && t < x.to)?.place || p.place;
const visit = (p, d, how = {}) => ({ id: new Dice('visit', p.i, p.visits.length, d.visitor).uuid(), p, d, landing: 'home', opened: true, ...how, back: p.visits.length > 0 });
const nativeOr = (d, how) => (d.app ? arrival('app') : d.standalone ? arrival('installed') : arrival(how));
/** The visit happened: at `at`, or on a day some days ago when the person was awake and not in another visit. */
function keep(v, tape, { at, day = 0, r = v.p.r } = {}) {
  const { p } = v, long = tape.t, local = NOW + ahead(p.place.tz) * MIN, midnight = Math.floor(local / DAY) * DAY - ahead(p.place.tz) * MIN;
  const free = t => t > Math.max(W.since, p.from || 0) && t + long < NOW - 6 * MIN && !p.busy.some(([a, b]) => t < b + 4 * MIN && t + long > a - 4 * MIN);
  if (at == null) {
    for (let i = 0; i < 60 && at == null; i++) { const t = midnight - (day + (i > 30 ? r.int(-1, 1) : 0)) * DAY + (+r.by({ 0: 1, 7: 2, 9: 3, 12: 5, 15: 5, 17: 7, 19: 9, 21: 9, 22: 4 }) + r.in(0, 2)) * HOUR; if (free(t)) at = t; }
    // the evening of a first day that is today has not come yet: any other free moment
    for (let i = 0; i < 200 && at == null; i++) { const t = r.in(Math.max(W.since, p.from || 0), NOW - long - 7 * MIN); if (free(t)) at = t; }
    at ??= Math.max(W.since, p.from || 0) + r.in(1, 3) * MIN;
  }
  tape.shift(Math.round(at));
  Object.assign(v, { start: Math.round(at), end: tape.t, active: Math.round(tape.on), e: tape.e });
  p.busy.push([v.start, v.end]); p.visits.push(v); W.visits.push(v); p.from ??= v.start; p.from = Math.min(p.from, v.start);
  // on mobile data the address is the carrier's
  v.roams = v.d.form === 'phone' && r.is(p.place.land.country === 'IN' ? .6 : .27);
  return v;
}

/** A visit on one's own: `races` of them, or a look around, or the website and no more (`open` false). */
function alone(p, d, how, { races = 0, open = true, r = p.r, when = {}, doing, plan } = {}) {
  const v = visit(p, d, how), tape = new Tape(); if (plan) { v.plan = [...plan]; races = plan.length; }
  if (v.site) v.opened = website(tape, v, r, open);   // without the website there is only the game
  if (v.opened) {
    if (v.quick && races > 0) { race(tape, v, r, { track: v.quick, quick: true, cc: 100, level: 'easy' }); races--; tape.show('main').wait(r.long(4)); boot(tape, v, r, { menu: false }); }
    else { const waits = v.landing === 'resume'; if (!waits) boot(tape, v, r); if (races || doing || waits || r.is(.72)) { tape.show('main').wait(r.long(5)); if (!races && !doing) look(tape, v, r); } }
    doing?.(tape, v);
    more(tape, v, r, races);
    if (r.is(.7) && tape.e.at(-1).name !== 'away') tape.add('away', { screen: tape.screen });
  }
  return keep(v, tape, when);
}
/** Races one after another, from the menu. */
function more(tape, v, r, races) {
  if (races >= 4 && !v.plan && r.is(.4)) { cup(tape, v, r, r.by({ seed: 5, unicorn: 2, offshore: 2 })); races -= 4; }
  for (let i = 0, last; i < races; i++) {
    if (i === 0 || r.is(.3)) { tape.show('racers').wait(r.long(5)); tape.show('setup').wait(r.long(3)); }
    if (last?.outcome !== 'restart') tape.show('tracks').wait(r.long(5));
    const s = v.share && i === 0 ? { track: v.share.track, cc: v.share.cc, challenge: v.share.id, beat: v.share.timeMs } : { track: last?.outcome === 'restart' || last && r.is(.25) ? last.track : r.by(LIKED), mode: r.is(.07) ? 'timetrial' : 'race' };
    const [track, outcome] = v.plan?.shift().split(' ') || []; if (track) Object.assign(s, { track, mode: 'race' });
    last = { ...race(tape, v, r, { ...s, outcome: outcome || (i < races - 1 ? r.by({ finished: 80, quit: 12, restart: 8 }) : undefined), share: v.toShare?.shift() }), track: s.track };
    if (last.outcome === 'closed') break;
    if (last.outcome === 'quit') tape.show('pause').wait(2).show('main').wait(r.long(4));
  }
}

/* ---------- rooms ---------- */

/** OpenSkill's Plackett-Luce, as server/.../Rating/OpenSkill.cs has it. `all`: { mu, sigma } in finishing order. */
function rate(all) {
  const n = all.length, beta = 25 / 6, sig = all.map(p => p.sigma ** 2 + (25 / 300) ** 2), c = Math.sqrt(sum(sig) + n * beta * beta), ex = all.map(p => Math.exp(p.mu / c)), q = ex.map((_, i) => sum(ex.slice(i)));
  return all.map((p, i) => {
    let omega = 0, delta = 0;
    for (let j = 0; j <= i; j++) { const x = ex[i] / q[j]; omega += i === j ? 1 - x : -x; delta += x * (1 - x); }
    return { mu: p.mu + omega * sig[i] / c, sigma: Math.sqrt(sig[i]) * Math.sqrt(Math.max(1 - delta * sig[i] / (c * c) * Math.sqrt(sig[i]) / c, .0001)) };
  });
}
const worth = p => Math.round(1e6 * 2 ** ((p.mu - 3 * p.sigma) / 4));

/** One online room, and everybody's visit to it. `who`: the host first, each { p, d, how, by, before(tape, v), after(tape, v) }.
    `by`: "link" (they came by the room's link), "typed", "near". `live`: they are in it at this moment (see friendsNow). */
function room({ at, who, races = 0, pub = false, live = false, tracks = [] }) {
  const n = W.rooms++, r = new Dice('room', n), code = r.code(4, ROOM), id = r.uuid(), sent = r.code(), rounds = [];
  let t = at; for (const [i, m] of who.entries()) { m.at = i ? (t += r.in(20, 100) * SEC) : t; player(m.p, m.at - 5 * SEC); }
  let clock = t + r.in(15, 45) * SEC;
  const orders = () => r.shuffle(who.map((m, i) => i)).sort((a, b) => who[b].p.skill + r.in(0, .5) - who[a].p.skill - r.in(0, .5));
  for (let i = 0; i < races; i++) {
    const track = tracks[i] || r.by(LIKED), cc = 150, level = r.by({ normal: 5, hard: 1, easy: 1 }), places = r.shuffle([1, 2, 3, 4, 5, 6, 7, 8]).slice(0, who.length).sort((a, b) => a - b), first = LAP[track] * 3 * r.in(1.02, 1.07), taken = r.shuffle(RACERS.map(x => x.id)), result = [];
    orders().forEach((m, j) => { result[m] = { rank: Math.max(1, places[j] - (r.is(.4) ? 1 : 0)), time: 0 }; });
    const used = new Set(); for (const x of result) { while (used.has(x.rank)) x.rank = x.rank % 8 + 1; used.add(x.rank); x.time = first + (x.rank - 1) * 1.7 + r.in(0, 1.2); }
    const racers = who.map(m => { const x = taken.includes(m.p.likes[0]) ? m.p.likes[0] : taken[0]; taken.splice(taken.indexOf(x), 1); return x; });
    const start = clock, end = start + 6800 + Math.max(...result.map(x => x.time)) * SEC + 4 * SEC;
    rounds.push({ track, cc, level, start, end, result, racers });
    if (pub) W.rated.push({ code, track, cc, level, start: start - SEC, end, who: who.map(m => m.p), result, racers, rest: taken, first, r });
    clock = end + r.in(14, 34) * SEC;
  }
  if (!races) clock = t + r.in(60, 420) * SEC;
  for (const [i, m] of who.entries()) {
    const { p, d } = m, by = i === 0 ? (pub ? 'find' : 'create') : pub ? 'find' : 'join', linked = m.by === 'link' && !d.app;
    const v = visit(p, d, linked ? arrival('room', { room: code, via: sent }) : m.how || nativeOr(d, 'play')), tape = new Tape();
    if (m.by === 'link' && d.app) v.link = { code: sent, room: code };
    v.online = true; if (v.site) website(tape, v, r, true);
    boot(tape, v, r); tape.show('main').wait(r.long(4)); m.before?.(tape, v);
    tape.show('online').wait(1); if (new Dice('line', v.id).is(.05)) tape.wait(8).add('online_connect', { ok: false, was: 'connecting', why: 'socket_timeout', ms: 8000, in_room: false, racing: false }).wait(3);
    tape.add('online_connect', { ok: true, ms: Math.round(r.long(260, .7)) }).wait(r.in(2, 7));
    tape.shift(m.at - tape.t);
    tape.add('room_enter', { room: code, host: i === 0 && !pub, public: pub, by, how: by === 'join' ? (m.by === 'link' ? 'link' : m.by || 'typed') : undefined, code: m.by === 'link' ? sent : undefined, members: i + 1, phase: 'lobby', mode: 'single' }).show('onlineRoom');
    if (i === 0 && who.some(x => x.by === 'link')) { tape.wait(5); tape.add('invite', { room: code, code: sent, how: d.form === 'desktop' ? 'copied' : 'shared', via: d.app ? 'Messages' : undefined, members: 1 }); }
    if (i === 0 && live) tape.wait(4).add('qr', { room: code, code: r.code() });
    for (const x of rounds) {
      tape.until(x.start - 12 * SEC).show('onlineTrack'); tape.until(x.start + r.in(0, .8) * SEC);
      race(tape, v, new Dice('room', n, i, x.start - at), { track: x.track, cc: x.cc, level: x.level, room: code, pub, humans: who.length, with: who.filter(o => o !== m).map(o => o.p), host: i === 0 && !pub, racer: x.racers[i], rank: x.result[i].rank, time: x.result[i].time, outcome: 'finished' });
      tape.until(x.end).show('onlineResults');
    }
    const left = clock + r.in(0, 60) * SEC;
    if (!live) { tape.until(left); W.stays.push({ id: r.uuid(), room: id, code, pub, p, name: pub ? null : p.name, host: i === 0, joined: m.at, left: tape.t, races: rounds.map((_, k) => k + 1) }); tape.show('main').wait(r.in(2, 8)); m.after?.(tape, v); }
    const from = tape.e[0].at; tape.shift(-from); keep(v, tape, { at: from, r });
    if (live) W.live.push({ v, room: pub ? 2 : 1, name: p.name, racer: p.likes[0] });
  }
}

/** The rated races are rated in the order in which they were driven. */
function rateAll() {
  W.rated.sort((a, b) => a.end - b.end);
  for (const x of W.rated) {
    const taken = new Set(x.result.map(y => y.rank)), rows = x.who.map((p, i) => ({ p, racer: x.racers[i], rank: x.result[i].rank, time: r3(x.result[i].time) }));
    for (let rank = 1, k = 0; rank <= 8; rank++) if (!taken.has(rank)) rows.push({ racer: x.rest[k++], rank, time: r3(x.first + (rank - 1) * 1.7 + x.r.in(0, 1.2)), estimated: rank > 6 && x.r.is(.4) });
    rows.sort((a, b) => a.rank - b.rank);
    const before = rows.map(y => (y.p ? { mu: y.p.player.mu, sigma: y.p.player.sigma } : { mu: 25, sigma: 25 / 12 })), after = rate(before);
    rows.forEach((y, i) => { if (y.p) { Object.assign(y, { before: before[i], after: after[i] }); Object.assign(y.p.player, after[i]); y.p.player.races++; } });
    x.rows = rows;
  }
}

/* ---------- on a TV ---------- */

const TVS = { airplay: [1920, 1080, 60], cable: [3840, 2160, 60], miracast: [1920, 1080, 60] };
/** Playing on a TV. `story`: "good" (it works), "retry" (the first try fails), "loose" (the cable keeps coming out), "again" (the page is loaded
    again while the game is on the TV), "guide" (reads the guide and connects nothing). An app from before the reasons says less (docs/analytics.md). */
function onTv(tape, v, r, { story = 'good', link = 'airplay', races = 2, told = true }) {
  const [w, h, hz] = TVS[link], tv = { w, h, hz, link: told ? link : undefined }, way = [[6200, 'asked'], [5900, 'opening'], [120, 'timeout']];
  if (story === 'guide') { tape.show('tv').wait(r.in(15, 50)); tape.add('guide_close', { guide: 'tv', from: 'main', tabs: ['airplay', 'hdmi', 'help'], seconds: r.int(18, 70), tv: false, did: 'none' }); return; }
  tape.add('tv_found', { ...tv, screen: tape.screen, racing: false, launch: false }).wait(r.in(3, 8));
  let nth = 0, was;
  const move = (by = 'player') => { nth++; const ms = r.int(1400, 3800); if (by === 'player') tape.add('tv_choice', { to: 'handset' }); tape.wait(ms / 1000); tape.add('tv_on', { by, ms: told || by === 'player' ? ms : undefined, ...tv, controls: 'handset', racing: false, nth }); v.tv = v.onTv = true; was = tape.t; if (by === 'player') tape.add('guide_close', { guide: 'tv', from: 'main', tabs: ['ready'], seconds: r.int(6, 25), tv: true, did: 'moved' }); tape.wait(r.in(4, 10)); };
  const home = (why, more = {}) => { v.onTv = false; tape.add('tv_off', { why: told ? why : undefined, seconds: Math.round((tape.t - was) / SEC), races: more.races ?? 0, finished: more.races ?? 0, first_input: r.int(3, 11), racing: false, link: tv.link, ...more }); };
  const fail = why => { nth++; const ms = told ? 6120 : undefined; if (told) tape.add('tv_choice', { to: 'handset' }); tape.wait(6.1); v.trouble = [...(v.trouble || []), { name: 'tv_fail', at: tape.t, props: { why: told ? why : 'unknown', by: told ? 'player' : 'auto', ms, w, h, link: tv.link, nth }, way: told ? way : undefined }]; tape.add('tv_fail', { why: told ? why : 'unknown', by: told ? 'player' : 'auto', ms, w, h, link: tv.link, nth }); tape.wait(r.in(4, 9)); };
  const drive = n => { for (let i = 0; i < n; i++) { tape.show('tracks').wait(r.long(5)); race(tape, v, r, { track: r.by(LIKED), outcome: 'finished' }); } };
  if (story === 'retry') fail('no_scene');
  if (story === 'loose') {
    const began = tape.t;
    for (let i = 0; i < 3; i++) { if (i) tape.add('tv_found', { ...tv, screen: 'main', racing: false, launch: false }).wait(1); move(i ? 'auto' : 'player'); if (i === 0) { drive(1); if (races > 1) drive(races - 1); } tape.wait(r.in(8, 25)); home('lost', { races: i ? 0 : races, steps: undefined }); tape.wait(r.in(5, 20)); }
    const facts = { times: 3, seconds: Math.round((tape.t - began) / SEC), link: tv.link };
    v.trouble = [{ name: 'tv_drops', at: tape.t, props: facts, way: [[41000, 'found'], [39500, 'moved'], [300, 'gone'], [0, 'home']] }]; tape.add('tv_drops', facts); tape.wait(6); return;
  }
  move(told ? 'player' : 'auto');
  if (story === 'again') { drive(1); home('page_ended', { races: 1 }); tape.wait(1.5); boot(tape, v, r, { menu: false }); tape.add('tv_on', { ...tv, controls: 'handset', racing: false, again: true }); v.onTv = true; was = tape.t; tape.show('main').wait(4); drive(races - 1); home('lost', { races: races - 1 }); return; }
  drive(races); if (r.is(.3)) { tape.wait(46); tape.add('tv_idle', { screen: 'results', controls: 'handset' }); }
  home(r.is(.6) ? 'play_here' : 'background', { races }); tape.wait(r.in(3, 10));
}

/* ================= who there is ================= */

/** The live site's own size, person by person. */
function now() {
  const ago = (days, hour) => NOW - days * DAY + (hour || 0) * HOUR, r = new Dice('now');
  // Half of all visits are the owner's, on a phone, a tablet, and a Mac. They told Tobias, who told Wren.
  const max = W.owner = person({ city: 'Minneapolis', name: 'Marlowe', on: ['iphone-app', 'ipad-app', 'mac'], skill: .62 }), [phone, tablet, mac] = max.devices;
  const tobias = person({ city: 'Minneapolis', name: 'Tobias', on: ['iphone'], skill: .4 }), priya = person({ city: 'Chicago', name: 'Priya', on: ['droid'], skill: .5 }), wren = person({ city: 'Denver', name: 'wren!!', on: ['mac'], skill: .3 });
  // Four friends in Leeds, three in Berlin and Hamburg, two in Toronto
  const [bex, callum, nia, imran] = [['Bex', 'windows', 'Leeds'], ['Callum', 'droid', 'Leeds'], ['Nia', 'windows-firefox', 'Leeds'], ['Imran', 'droid-app', 'Leeds']].map(([name, on, city]) => person({ city, name, on: [on] }));
  const [jonas, frieda, emre] = [['Jonas', 'mac', 'Berlin'], ['Frieda', 'iphone', 'Berlin'], ['emre_42', 'droid-app', 'Hamburg']].map(([name, on, city]) => person({ city, name, on: [on] }));
  const simone = person({ city: 'Toronto', name: 'Simone', on: ['iphone-app'] }), luc = person({ city: 'Toronto', name: 'Luc', on: ['droid'] });
  const hal = person({ city: 'Tampa', on: ['windows-app'], skill: .7 }), yuki = person({ city: 'Fukuoka', on: ['iphone-beta'] });
  const beta = person({ city: 'Austin', name: 'Marisol', on: ['iphone-beta'] }), sofa = person({ city: 'Curitiba', name: 'Caio', on: ['droid-app'] }), loose = person({ city: 'Glasgow', name: 'Ewan', on: ['droid-app'] });

  alone(max, mac, arrival('front'), { races: 1, when: { at: W.since + 12 * MIN } });
  alone(bex, bex.devices[0], arrival('campaign', { tag: TAGGED[0] }), { races: 1, when: { at: ago(6.3) } });
  const three = [newShare(r), newShare(r), newShare(r)], evening = (p, days, hour = 20) => { const z = ahead(p.place.tz) * MIN; return Math.min(Math.floor((NOW + z) / DAY) * DAY - z - days * DAY + hour * HOUR, NOW - 2 * HOUR); };
  const one = p => ({ p, d: p.devices[0] }), opened = (p, s) => ({ ...one(p), how: arrival('share', { share: s, via: s.code }), before: (tape, v) => { more(tape, v, p.r, 1); tape.show('main').wait(3); } });
  const solo = (n, s) => (tape, v) => { v.toShare = s ? [s] : undefined; if (s) { tape.show('tracks').wait(4); race(tape, v, v.p.r, { track: r.by({ 'silicon-valley': 3, davos: 1 }), outcome: 'finished', share: s }); more(tape, v, v.p.r, n - 1); } else more(tape, v, v.p.r, n); };
  const host = { p: max, d: phone }, sit = (days, hour, who, races) => room({ at: evening(max, days, hour), who: [{ ...host }, ...who], races });
  sit(6, 20, [{ ...one(tobias), how: arrival('front', { via: phone.code }), after: solo(1, three[0]) }, { ...one(priya), by: 'link' }], 2);
  sit(5, 21, [one(tobias)], 3); sit(4, 20, [opened(wren, three[0]), one(priya)], 2); sit(3, 19, [one(tobias), one(wren), one(priya)], 2); sit(2, 21, [{ ...one(tobias) }], 1); sit(2, 13, [one(wren)], 0); sit(1, 20, [one(tobias)], 0);
  for (let i = 0; i < 8; i++) room({ at: evening(max, [6, 5, 5, 4, 3, 2, 1, 1][i], [12, 9, 15, 11, 9, 16, 9, 14][i]), who: [{ ...host }], races: 0 });
  room({ at: evening(bex, 5), who: [one(bex), { ...one(callum), by: 'link' }, one(nia), one(imran)], races: 2 }); room({ at: evening(bex, 3), who: [one(bex), one(callum), one(nia), one(imran)], races: 2 });
  room({ at: evening(jonas, 4), who: [one(jonas), { ...one(frieda), by: 'near', how: arrival('front', { via: jonas.devices[0].code }) }, one(emre)], races: 2 }); room({ at: evening(jonas, 2, 21), who: [one(jonas), one(frieda), one(emre)], races: 1 });
  room({ at: evening(simone, 3, 19), who: [{ ...one(simone), before: solo(1, three[1]) }, { ...opened(luc, three[1]), before: undefined }], races: 2 }); room({ at: evening(simone, 1, 21), who: [one(simone), { ...one(luc), after: solo(1) }], races: 1 });
  room({ at: evening(max, 5, 18), who: [{ ...host }, one(hal)], races: 1, pub: true, tracks: ['davos'] }); room({ at: evening(max, 3, 23), who: [{ ...host }, one(hal), one(yuki)], races: 1, pub: true, tracks: ['silicon-valley'] }); room({ at: evening(bex, 1, 20), who: [one(bex), one(yuki)], races: 1, pub: true, tracks: ['mars-colony'] });

  // On a TV: a tester over AirPlay, an older Android app that tells little, and a loose cable
  const tv = (p, at, how, races) => alone(p, p.devices[0], arrival('app'), { when: { at }, doing: (tape, v) => onTv(tape, v, p.r, { ...how, races }) });
  alone(beta, beta.devices[0], arrival('app'), { races: 0, when: { day: 5 } }); tv(beta, ago(0, -3.1), { story: 'retry', link: 'airplay' }, 2); alone(beta, beta.devices[0], arrival('app'), { races: 1, when: { at: ago(0, -1.6) } });
  tv(sofa, ago(3, .3), { link: 'miracast', told: false }, 3); tv(sofa, ago(2, .5), { story: 'guide' }, 0); tv(loose, ago(0, -2.3), { story: 'loose', link: 'cable' }, 2);

  priya.trips = [{ place: cityOf('Seattle'), from: ago(1.4), to: Infinity }]; hal.trips = [{ place: cityOf('Atlanta'), from: ago(3.5), to: ago(1.5) }];

  // Everybody else who raced, once or twice
  const racers = [['Tucson', 'iphone', 'front', 'silicon-valley finished,datacenter-dash quit'], ['Pittsburgh', 'windows', 'campaign', 'silicon-valley finished,datacenter-dash quit,crypto-cove finished'], ['Portland', 'droid-app', '', 'silicon-valley quit'], ['Atlanta', 'iphone-app', '', 'silicon-valley finished,davos finished,datacenter-dash quit'], ['San Diego', 'mac-safari', 'x', 'silicon-valley finished,bliss-hills finished'],
    ['Bristol', 'deck-app', '', 'boring-tunnel finished,burning-circuit finished'], ['Lyon', 'droid', 'google', 'silicon-valley closed'], ['Pune', 'iphone', 'guide', 'davos quit'], ['Krakow', 'droid-app', '', 'silicon-valley restart,silicon-valley finished']].map(([city, on, how, plan]) => ({ p: person({ city, on: [on] }), how, plan: plan.split(',') }));
  racers.forEach(({ p, how, plan }, i) => { const v = nativeOr(p.devices[0], how); if (how === 'guide') v.guide = 'davos'; if (i === 2) player(p, NOW); alone(p, p.devices[0], v, { plan, when: { day: how === 'campaign' ? 6 : 7 - i % 8 } }); if (i < 4) alone(p, p.devices[0], nativeOr(p.devices[0], 'play'), { when: { day: 5 - i } }); });
  for (const [p, n] of [[bex, 3], [jonas, 2], [hal, 3], [simone, 2], [beta, 2]]) for (let i = 0; i < n; i++) alone(p, p.devices[0], nativeOr(p.devices[0], 'play'), { plan: { [bex.i + '1']: ['datacenter-dash quit'], [jonas.i + '0']: ['international-waters finished'], [hal.i + '1']: ['capitol-hill finished', 'wework-memorial finished'], [simone.i + '1']: ['silicon-valley finished'] }[p.i + String(i)], when: { day: p === simone ? 4 - i * 3 : 5 - i * 2 } });

  // And those who only looked: most of them once, many of them at the front page alone
  const kinds = { 'iphone-app': 9, 'droid-app': 8, 'windows-app': 4, 'mac-app': 3, 'ipad-app': 1, 'tab-app': 1, 'iphone-beta': 1, iphone: 6, ipad: 1, droid: 5, 'droid-firefox': 1, windows: 5, edge: 2, 'windows-firefox': 2, 'mac-firefox': 1, linux: 1, instagram: 1 };
  const cities = r.shuffle([...CITIES.filter(c => c.now && !W.people.some(p => p.place === c) && !['Albuquerque', 'Omaha'].includes(c.city)).map(c => c.city), 'London', 'London', 'Brooklyn', 'Brooklyn', 'Seattle', 'Chicago', 'Austin', 'Bengaluru', 'Atlanta', 'Portland', 'Melbourne', 'Toronto', 'Nashville', 'Denver', 'San Diego', 'Columbus', 'Raleigh', 'Seattle', 'Leipzig', 'Boise', 'Pune', 'Berlin', 'Bristol', 'Lyon', 'Galway', 'Perth', 'Utrecht', 'Halifax', 'Tampa', 'Providence', 'Hamburg', 'Calgary']);
  const lookers = Object.entries(kinds).flatMap(([k, n]) => Array(n).fill(k)), came = ['front', 'campaign', 'front', 'chatgpt', 'campaign', 'blog', 'front', 'campaign', 'download', 'tvguide', 'campaign', 'bing', 'front', 'quiz', 'campaign', 'discord', 'support', 'campaign', 'play'];
  let webs = 0, tags = 0;
  r.shuffle(lookers).slice(0, 49).forEach((kind, i) => {
    const p = person({ city: cities[i], on: [kind] }), d = p.devices[0], web = !d.app, twice = i % 4 === 0, day = 7 - i % 8, how = came[web ? webs++ % came.length : 0];
    alone(p, d, web ? arrival(how, how === 'campaign' ? { tag: TAGGED[[0, 0, 1, 0, 2, 1][tags++ % 6]] } : {}) : arrival('app'), { open: !web || webs % 5 === 1 || how === 'bing', when: { day: how === 'campaign' ? Math.min(day, 5) : day } });
    if (twice) alone(p, d, nativeOr(d, 'front'), { open: !web, when: { day: Math.max(0, day - r.int(1, 3)) } });
    if (i % 7 === 3) player(p, p.visits[0].start + MIN);
  });
  // Two pairs that look like one person each: Safari and then the Home Screen, and two browsers on one computer
  const pair = (city, a, b, gap) => { const x = person({ city, on: [a] }), y = person({ city, on: [b(x)], home: x.home }); const v = alone(x, x.devices[0], arrival('front'), { when: { day: 3 } }); alone(y, y.devices[0], nativeOr(y.devices[0], 'front'), { when: { at: v.end + gap } }); for (const z of [...x.visits, ...y.visits]) z.roams = false; };
  pair('Albuquerque', 'iphone', x => homeScreen(x.r, x.devices[0], true), 3 * MIN); pair('Omaha', 'windows', x => device(x.r, 'windows-firefox', x.devices[0].like), 21 * HOUR);

  // Marlowe, Tobias, and Priya are in a room at this moment, and somebody waits for a public race
  const waits = person({ city: 'Seattle', on: ['droid-app'] });
  room({ at: NOW - 11 * MIN, who: [{ ...host }, one(tobias), { ...one(priya), by: 'link' }], live: true }); room({ at: NOW - 3 * MIN, who: [one(waits)], live: true, pub: true });

  // The rest of the 260: Marlowe opens the game many times a day, and looks at the website about as often as everybody else together
  const left = 260 - W.visits.length, gone = 117 - W.visits.flatMap(v => v.e).filter(e => e.name === 'race_start').length;
  for (let i = 0; i < left; i++) {
    const site = i % 5 === 4 || i % 5 === 2, d = site ? mac : i % 6 === 1 ? tablet : i % 9 === 0 ? mac : phone, turn = Math.floor(i / 5) * 3 + [0, 1, 1, 2, 2][i % 5], of = Math.ceil(left * .6), mine = site ? 0 : Math.floor(gone * (turn + 1) / of) - Math.floor(gone * turn / of);
    alone(max, d, site ? { ...arrival(max.r.of(['front', 'front', 'guide', 'support', 'download'])), ref: undefined } : i % 13 === 5 ? arrival('resume') : nativeOr(d, 'play'), { open: !site, races: mine, when: { day: i % 8 } });
  }
  const shown = v => !v.online && v.e.some(e => e.name === 'race_end' && e.props.outcome === 'finished' && e.props.mode !== 'timetrial' && e.props.rank < 5);
  for (const v of [...beta.visits.filter(shown).slice(0, 1), ...W.visits.filter(v => v.p !== max && v.p !== beta && shown(v)).slice(0, 2), ...max.visits.filter(shown)].slice(0, 8 - W.shares.length)) shareAfter(v, v.p.r);

  W.known.push({ p: priya, name: 'Priya from the book club', home: ['Chicago', 'US'] }, { p: hal, name: '', home: ['Tampa', 'US'] }, { p: jonas, name: 'Jonas, my old flatmate' }, { p: W.people.find(p => p.devices[0].kind === 'ipad') || nia, name: 'Dr. Ferro with the iPad' });
}
/** Puts a share after a race that was finished in a visit that is already kept. */
function shareAfter(v, r) {
  const i = v.e.findIndex(e => e.name === 'race_end' && e.props.outcome === 'finished' && e.props.mode !== 'timetrial'); if (i < 0) return;
  const end = v.e[i].props, tape = new Tape(); tape.t = v.e[i].at;
  share(tape, v, r, newShare(r), { track: end.track, cc: end.cc, rank: end.rank, field: 8, racer: end.p[0].racer, timeMs: Math.round(end.time * 1000), mode: 'race' });
  v.e.splice(i + 1, 0, ...tape.e); player(v.p, W.shares.at(-1).at);
}

/** Fifty times as much: it grows, it has weekends, and on one day everybody came at once. */
function busy() {
  const r = new Dice('busy'), PEOPLE = 4000, day = i => new Date(NOW - i * DAY).getUTCDay(), weight = Array.from({ length: 90 }, (_, i) => (.3 + 1.9 / (1 + Math.exp(-(50 - i) / 14))) * [1.45, .85, .85, .9, .95, 1.15, 1.5][day(i)] * ({ 24: 6.5, 23: 3.2, 22: 1.8 }[i] || 1)), all = sum(weight);
  const TYPES = { site: 27, look: 33, taste: 26, casual: 10.5, regular: 3.5 }, active = [], decorate = (n, x) => x.by({ [n]: 9, [n.toLowerCase()]: 3, [n.toUpperCase()]: 1, ['Big ' + n]: 1, [n + x.int(2, 99)]: 3, [n + '!!']: 1, ['Uncle ' + n]: .5, ['xX' + n + 'Xx']: .4 }).slice(0, 16);
  const came = (days, x) => { const how = x.by(COMING), tags = TAGGED.filter(t => t[3] >= days); return how === 'campaign' ? (tags.length ? arrival(how, { tag: x.of(tags) }) : arrival('front')) : arrival(how, x.is(.4) ? { guide: x.by(LIKED) } : {}); };
  const make = (days, type, more = {}) => {
    const p = person({ type, ...more }), x = p.r, surge = days >= 22 && days <= 24, web = !p.devices[0].app; p.name ??= decorate(x.of(p.place.land.names), x); p.days = days;
    const how = more.how || (!web ? arrival('app') : p.devices[0].kind === 'instagram' ? arrival('front') : surge && x.is(.75) ? (x.is(.35) ? arrival('campaign', { tag: TAGGED[4] }) : arrival(x.by({ hn: 3, reddit: 1 }))) : came(days, x));
    if (x.is({ regular: .35, casual: .12 }[type] || 0)) { const d = p.devices[0]; p.devices.push(d.kind === 'iphone' ? homeScreen(x, d) : device(x, x.by({ 'ipad-app': 1, mac: 1, windows: 1, 'iphone-app': 1 }))); if (d.app && p.devices[1].app) d.hw.account = p.devices[1].hw.account = x.hex(32); else player(p, NOW); }
    if (!more.later) alone(p, p.devices[0], how, { open: type !== 'site' || !web, races: { taste: x.is(.25) ? 2 : 1, casual: x.int(1, 2), regular: x.int(1, 2) }[type] || 0, when: { day: days } });
    if (type === 'casual' || type === 'regular') active.push(p); else if (!more.later && x.is(.16)) alone(p, p.devices[0], nativeOr(p.devices[0], 'play'), { when: { day: Math.max(0, days - x.int(0, 6)) } });
    return p;
  };
  /** Comes back: a casual one a few times, a regular one for weeks. */
  const returns = p => {
    const x = p.r, n = p.type === 'casual' ? x.int(1, 3) : x.int(4, 20), stays = p.type === 'casual' ? x.long(6, 1) : x.long(40, .7);
    for (let i = 0; i < n; i++) { const d = x.is(.25) && p.devices[1] || p.devices[0], when = p.days - stays * x.f() ** 1.3; if (when >= 0) alone(p, d, x.is(.09) ? arrival('resume') : nativeOr(d, x.is(.6) ? 'play' : 'front'), { races: x.by({ 0: 6, 1: 4, 2: 1.6, 3: .5, 4: .2 }) | 0, when: { day: Math.floor(when) } }); }
  };
  // the owner, with the most visits by far, as on the live site
  const max = W.owner = person({ city: 'Minneapolis', name: 'Marlowe', on: ['iphone-app', 'ipad-app', 'mac'], skill: .62, days: 89, type: 'owner' });
  for (let i = 0; i < 380; i++) { const site = i % 4 === 3, d = site || i % 9 === 0 ? max.devices[2] : max.devices[i % 7 === 1 ? 1 : 0]; alone(max, d, site ? { ...arrival('front'), ref: undefined } : i % 13 === 5 ? arrival('resume') : nativeOr(d, 'play'), { open: !site, races: site ? 0 : max.r.by({ 0: 6, 1: 2, 2: 1 }) | 0, when: { day: 89 - Math.floor(i * 89.5 / 380) } }); }
  let owed = 0;
  for (let i = 89; i >= 0; i--) {
    owed += PEOPLE * weight[i] / all;
    while (owed >= 1) {
      owed--; const type = r.by(TYPES), p = make(i, type);
      // friends, who came by a link of this one, or were told, and play together in the evenings
      if ((type === 'casual' || type === 'regular') && r.is(.42) && i > 1) {
        const gang = [p], home = d => ({ p: d, d: d.devices[0] }), size = r.by({ 1: 5, 2: 4, 3: 2, 4: 1 }) | 0;
        for (let k = 0; k < size && owed > -4; k++) { owed--; const f = make(i, r.by({ casual: 3, regular: 1 }), { later: true, city: r.is(.6) ? p.place.city : undefined }); gang.push(f); }
        const nights = r.int(1, type === 'regular' ? 9 : 3), z = ahead(p.place.tz) * MIN;
        for (let k = 0, d = i - r.int(0, 1); k < nights && d >= 0; k++, d -= r.int(1, 8)) {
          const who = gang.filter((_, j) => j === 0 || k === 0 || r.is(.7)).map(home), at = Math.floor((NOW + z) / DAY) * DAY - z - d * DAY + r.in(18, 22.5) * HOUR;
          if (at > NOW - 2 * HOUR || who.some(m => m.p.busy.some(([a, b]) => at - 20 * MIN < b && at + 50 * MIN > a))) continue;
          if (k === 0) for (const m of who.slice(1)) { if (m.p.devices[0].app || r.is(.55)) m.by = 'link'; else m.how = arrival('front', { via: p.devices[0].code }); }
          room({ at, who, races: r.by({ 0: 2, 1: 3, 2: 2, 3: 1 }) | 0 });
        }
      }
    }
  }
  for (const p of active) { if (p.r.is(.05)) { const from = NOW - p.r.f() * p.days * DAY; p.trips = [{ place: p.r.of(CITIES.filter(c => c !== p.place)), from, to: from + p.r.int(2, 9) * DAY }]; } returns(p); }
  // public rooms, with whoever is about, and shared results that some of the others opened
  const free = (p, at) => p.visits.length && p.days * DAY > NOW - at && !p.busy.some(([a, b]) => at - 20 * MIN < b && at + 30 * MIN > a);
  for (let i = 0; i < 230; i++) { const at = NOW - r.f() ** 1.5 * 80 * DAY - 2 * HOUR, who = r.shuffle(active.filter(p => p.days < (NOW - at) / DAY + 25)).filter(p => free(p, at)).slice(0, r.by({ 2: 5, 3: 3, 4: 1 }) | 0); if (who.length > 1) room({ at, who: who.map(p => ({ p, d: p.devices[0] })), races: r.by({ 1: 4, 2: 1 }) | 0, pub: true }); }
  for (let i = 0; i < 260; i++) {
    const p = r.of(active), v = r.of(p.visits), n = W.shares.length; if (!v.e) continue; shareAfter(v, r); if (W.shares.length === n) continue;
    const s = W.shares.at(-1); for (let k = r.by({ 0: 5, 1: 3, 2: 1 }) | 0; k > 0; k--) if (s.at < NOW - DAY) { const f = person({ on: [r.by({ iphone: 3, droid: 3, windows: 1 })], city: r.is(.4) ? p.place.city : undefined }); alone(f, f.devices[0], arrival('share', { share: s, via: s.code }), { races: r.int(0, 2), when: { at: s.at + r.in(.05, 20) * HOUR } }); if (r.is(.3)) alone(f, f.devices[0], arrival('play'), { races: r.int(0, 2), when: { day: Math.floor((NOW - s.at) / DAY * r.f()) } }); }
  }
  // on a TV, more of them as time goes on
  const apps = W.people.filter(p => ['ios', 'ipados', 'android'].includes(p.devices[0].app) && p.type !== 'site');
  for (const p of r.shuffle(apps).slice(0, 95)) { const d = Math.floor(Math.min(p.days ?? 0, r.f() ** 1.6 * 60)), told = !!appAt(NOW - (d + 1.5) * DAY).build; alone(p, p.devices[0], arrival('app'), { when: { day: d }, doing: (tape, v) => onTv(tape, v, p.r, { story: r.by({ good: 9, retry: 2, loose: 1, again: 1, guide: 3 }), link: p.devices[0].app === 'android' ? r.by({ miracast: 3, cable: 1 }) : r.by({ airplay: 4, cable: 1 }), races: r.int(1, 3), told }) }); }
  // a phone as the controller for a friend's screen
  for (let i = 0; i < 40; i++) couch(r.of(active), r);
  const seen = active.filter(p => p.visits.length > 3), named = ['Aunt Rosalind', 'Nico from the climbing gym', 'Dentist with the iPad', 'Mrs. Okafor, downstairs', 'Sam at the bike shop', 'The Lindqvist kids', 'Old colleague (Halifax)', 'Beta tester, very patient', 'Teo’s sister', 'Ravi, chess night', 'June', 'The one with the loose cable'];
  named.forEach((name, i) => { const p = seen[i * 7 % seen.length]; W.known.push({ p, name, home: i % 2 ? null : [p.place.city, p.place.land.country] }); });
  for (let i = 0; i < 6; i++) W.links.push({ a: r.of(seen), b: r.of(seen), same: false });
  const three = r.shuffle(active.filter(p => !p.busy.some(([, b]) => b > NOW - 3 * HOUR))).slice(0, 4); room({ at: NOW - 11 * MIN, who: three.slice(0, 3).map((p, i) => ({ p, d: p.devices[0], by: i === 2 ? 'link' : undefined })), live: true }); room({ at: NOW - 3 * MIN, who: [{ p: three[3], d: three[3].devices[0] }], live: true, pub: true });
}
/** One screen and two people: a friend's phone is the second controller. Most of them had never seen the game. */
function couch(p, r) {
  const host = alone(p, p.devices[0], nativeOr(p.devices[0], 'play'), { when: { day: Math.floor(r.f() * (p.days ?? 5)) }, doing: (tape, v) => { tape.show('players').wait(8); v.pad = r.code(6, ROOM); v.padAt = tape.t; tape.add('pad_join', { pad: v.pad, seat: 1 }).wait(6); race(tape, v, r, { track: r.by(LIKED), players: 2, pad: true, outcome: 'finished' }); } });
  const f = person({ city: p.place.city, on: [r.by({ iphone: 1, droid: 1 })] }), v = visit(f, f.devices[0], { landing: 'pad', first_page: 'pad', opened: false }), tape = new Tape(); tape.add('page', { name: 'pad', pad: host.pad }).wait(160);
  keep(v, tape, { at: host.start + host.padAt - 3 * SEC });
}

/* ================= our own tests ================= */

/** Test browsers, simulators, the build machines, and crawlers: stored, and left out of every figure. */
function tests(n) {
  for (let i = 0; i < n; i++) {
    const r = new Dice('test', i), kind = r.by({ driven: 62, simulator: 14, claude: 9, github: 8, crawler: 7 }), d = device(r, { driven: r.by({ mac: 5, linux: 1 }), simulator: r.by({ 'iphone-app': 3, 'ipad-app': 1 }), claude: 'mac', github: r.by({ 'windows-app': 1, 'droid-app': 1 }), crawler: 'linux' }[kind]);
    const p = { i: 'test' + i, r, place: null, skill: .5, raced: 0, visits: [], busy: [], likes: [r.of(RACERS).id], steering: 'smooth', devices: [d], test: kind };
    if (kind === 'driven') { d.agent = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.0.0 Safari/537.36`; d.driven = true; }
    if (kind === 'simulator') { d.store = 'dev'; d.hw.emulator = true; }
    if (kind === 'claude') d.agent = d.agent.replace('Chrome/', 'Claude/19.9 Chrome/');
    if (kind === 'github') p.provider = 'Microsoft Corporation';
    if (kind === 'crawler') { d.agent = r.of(['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'facebookexternalhit/1.1']); d.browser = d.system = d.model = d.gpu = undefined; }
    const v = visit(p, d, d.app ? arrival('app') : arrival(kind === 'crawler' ? 'front' : r.by({ play: 4, front: 1 }))), tape = new Tape();
    if (v.site) v.opened = website(tape, v, r, kind !== 'crawler');
    if (v.opened) { boot(tape, v, r); tape.show('main').wait(2); if (r.is(.45)) race(tape, v, r, { track: r.by(LIKED), outcome: r.by({ finished: 2, quit: 2 }) }); }
    if (i % 9 === 0) player(p, NOW);
    const at = W.since + r.f() * (NOW - W.since - 20 * MIN); if (p.player) p.player.created = at;
    tape.shift(Math.round(at)); Object.assign(v, { start: Math.round(at), end: tape.t, active: Math.round(tape.on), e: tape.e, online: !!p.player }); p.visits.push(v); W.visits.push(v);
    // a few tests of the rooms, two test browsers at a time
    if (p.player && r.is(.5)) W.stays.push({ id: r.uuid(), room: W.testRoom?.n < 2 ? (W.testRoom.n++, W.testRoom.id) : (W.testRoom = { n: 1, id: r.uuid() }).id, code: r.code(4, ROOM), pub: false, p, name: 'Guest', host: W.testRoom.n === 1, joined: at + 30 * SEC, left: at + 200 * SEC, races: [] });
  }
}

/* ================= what goes wrong ================= */

const FAMILY = { ios: 'iPhone app', ipados: 'iPad app', android: 'Android app', macos: 'Mac app', windows: 'Windows app', linux: 'Linux app' };
const familyOf = d => FAMILY[d.app] || { ios: 'iPhone and iPad browsers', android: 'Android browsers' }[d.platform] || 'computer browsers';
/** A line of a stack, where that function is in the repository now. */
const line = (file, name) => { const text = existsSync(join(ROOT, file)) ? readFileSync(join(ROOT, file), 'utf8').split('\n') : [], at = text.findIndex(l => new RegExp(`\\b${name}\\s*\\(`).test(l) && /\{\s*$|=>/.test(l)); return `${file}:${at < 0 ? 100 : at + 2}  ${name}`; };
const WHILE = { racing: 'during a race', building: 'while a race was being built', menu: 'in the menus', starting: 'while it was starting', online: 'in the online screens', results: 'on the results' };
const ended = (kind, family, doing, more) => ({ kind, name: kind === 'Crash' ? 'crash' : 'vanished', family, doing, title: `The game ${kind === 'Crash' ? 'ended' : 'was gone'} ${WHILE[doing]}`, ...more });
const broke = (title, file, fn, by, more) => ({ kind: 'Error', name: 'error', title, place: `${file} · ${fn}`, message: title, stack: [line(file, fn), ...by.map(x => line(...x))].join('\n'), ...more });
/** The problems of the kinds in Problems/Intake.cs, with the titles that it gives them. n: how many reports, now; tests: the same by our own tests. */
const PROBLEMS = [
  ended('Crash', 'iPhone app', 'racing', { recent: true, n: 4, tests: 30, app: { by: 'web_process', reason: 'memory', left_mb: 41, thermal: 'fair' }, sure: 'certain', frames: true }), ended('Crash', 'iPhone app', 'building', { n: 2, tests: 22, app: { by: 'web_process', reason: 'memory', left_mb: 18, thermal: 'nominal', warned: 3 }, sure: 'certain' }),
  ended('Crash', 'Android app', 'racing', { n: 1, tests: 16, app: { by: 'render_process', reason: 'crashed', left_mb: 210 }, sure: 'certain' }), ended('Crash', 'iPhone and iPad browsers', 'building', { n: 1, sure: 'likely' }), ended('Crash', 'iPhone and iPad browsers', 'racing', { n: 1, sure: 'likely', status: 'Fixed' }),
  ended('Crash', 'Android app', 'menu', { n: 1, tests: 8, sure: 'certain', app: { by: 'app', reason: 'taken by the system', left_mb: 96 } }), ended('Crash', 'Windows app', 'starting', { n: 1, tests: 12, sure: 'certain', app: { by: 'render_process', reason: 'launch-failed' } }),
  { kind: 'Crash', name: 'app_problem', family: 'iPhone app', title: 'The app itself crashed: EXC_BAD_ACCESS SIGSEGV', message: 'EXC_BAD_ACCESS SIGSEGV', props: { kind: 'app_crash', attributed: true, stack_count: 1, branch_points: 0 }, native: 'Billionaire Kart +184320\nBillionaire Kart +92116\nlibdispatch.dylib +16384', n: 1, tests: 6 },
  ended('Vanished', 'Android browsers', 'racing', { n: 2 }), ended('Vanished', 'iPhone and iPad browsers', 'menu', { n: 2, tests: 3 }), ended('Vanished', 'computer browsers', 'racing', { n: 2, tests: 20 }), ended('Vanished', 'computer browsers', 'menu', { n: 2, tests: 25 }),
  { ...ended('Vanished', 'computer browsers', 'starting'), title: 'The front page was gone', front: true, n: 2 },
  { kind: 'Start', name: 'boot_fail', family: 'Android browsers', place: 'Android browsers', title: 'The game did not finish loading: nothing came for 20 seconds', props: { reason: 'silence', on: 'start' }, n: 3, nobody: true }, { kind: 'Start', name: 'boot_fail', family: 'computer browsers', title: 'The game could not start because WebGL 2 was unavailable', props: { reason: 'webgl', on: 'start', step: 4 }, n: 1, tests: 24 },
  { kind: 'Start', name: 'app_problem', family: 'Android app', title: 'The app could not start the game: no app.boot in 10 s', message: 'no app.boot in 10 s', props: { kind: 'start_failed', ms: 10040 }, n: 2, tests: 9, nobody: true, status: 'Fixed' }, { kind: 'Late', name: 'race_late', family: 'Android app', title: 'A race took more than a minute to build', doing: 'building', n: 1, tests: 4 },
  { kind: 'Late', name: 'race_late', family: 'iPad app', title: 'A race was built and did not begin', doing: 'grid', n: 1, tests: 5 },
  broke('TypeError', 'src/ui/results.js', 'standings', [['src/ui/results.js', 'finishScreen']], { n: 6, tests: 12, race: true }), broke('RangeError', 'src/ui/hud.js', '_drawMap', [['src/ui/hud.js', '_buildMap']], { n: 2, tests: 5, race: true, status: 'Fixed' }), broke('QuotaExceededError', 'src/core/save.js', 'cleanSave', [], { n: 1 }), broke('ReferenceError', 'src/ui/online.js', 'activity', [['src/ui/online.js', 'rulesLine']], { n: 1, tests: 7, status: 'Fixed', again: true }),
  broke('NetworkError', 'src/core/server.js', 'session', [], { n: 2, tests: 3 }), broke('SecurityError', 'src/core/links.js', 'markAddress', [], { n: 1, status: 'Ignored' }), { kind: 'Error', name: 'error', title: 'Error', place: 'promise', message: 'Error', where: 'promise', n: 1, tests: 18 },
  { kind: 'Picture', name: 'gl_lost', family: 'Android browsers', title: 'The device took the picture away during a race', doing: 'racing', n: 2, tests: 6, back: true }, { kind: 'Picture', name: 'gl_lost', family: 'iPhone app', title: 'The device took the picture away in the menus', doing: 'menu', n: 1, tests: 3 }, { kind: 'Picture', name: 'gl_gone', family: 'Android app', title: 'The picture was gone for at least 10 seconds during a race', doing: 'racing', n: 1 },
  { kind: 'Shader', name: 'shader_fail', title: 'A shader would not build: ERROR: 0:812', place: 'MeshStandardMaterial', message: 'ERROR: 0:812', where: 'MeshStandardMaterial', family: 'Android browsers', n: 1, tests: 2 },
  ...[['assets/audio/music/mars-colony.mp3', 'audio', 3, 14], ['assets/tracks/davos.webp', 'img', 2, 9], ['src/tracks/capitol-hill.js', 'script', 1, 6]].map(([src, tag, n, t]) => ({ kind: 'File', name: 'load_fail', title: src + ' did not load', place: src, props: { tag, src, online: true }, n, tests: t })),
  { kind: 'Freeze', name: 'freeze', family: 'Android app', title: 'The game stood still for seconds during a race', doing: 'racing', props: { ms: 7400, signal: 'frames' }, frames: true, n: 1, tests: 8 }, { kind: 'Freeze', name: 'freeze', family: 'iPhone app', title: 'The game stood still for seconds while a race was being built', doing: 'building', props: { ms: 5900, signal: 'page' }, frames: true, n: 1, tests: 7 },
  { kind: 'Freeze', name: 'app_problem', family: 'iPhone app', title: 'The app itself stood still', props: { kind: 'app_hang', ms: 3100, attributed: true, stack_count: 1, branch_points: 0 }, native: 'Billionaire Kart +201388\nUIKitCore +88120', n: 1, tests: 4 },
  { kind: 'Online', name: 'online_lost', family: 'iPhone app', title: 'The connection broke in an online race', doing: 'racing', online: true, props: { racing: true, state: 'race', code_no: 1006, clean: false }, n: 2, tests: 5 }, { kind: 'Online', name: 'online_lost', family: 'computer browsers', title: 'The connection broke in an online race', doing: 'racing', online: true, props: { racing: true, state: 'race', timeout: true }, n: 1, tests: 6 },
  { kind: 'Refused', name: 'online_refused', title: 'The server turned an online player away: session 503', place: null, message: 'session 503', n: 1, tests: 4, status: 'Fixed' },
  { kind: 'App', name: 'app_problem', family: 'Windows app', title: 'A part of the app ended: GPU crashed', message: 'GPU crashed', props: { kind: 'part_gone', reason: 'crashed' }, n: 1, tests: 7 },
];
const TV_FAIL = { no_scene: 'the phone offered no second screen in time', unknown: 'the app gave no reason' };

/** What the game was doing before `at` (src/core/flight.js): seconds before, what, and what is known of it. */
function trail(v, at, most, doing, track) {
  const steps = [], add = (t, name, facts) => steps.push([r1((t - at) / SEC), name, ...(facts && Object.keys(facts).length ? [facts] : [])]);
  for (const e of v.e) {
    if (e.at > at) break; if (e.name === 'away' && at - e.at < SEC) continue; const p = e.props;
    if (e.name === 'race_start') { add(e.at - 5200, 'race', { track: p.track, cc: p.cc, humans: p.humans, online: p.online || undefined }); ['track', 'scenery', 'karts', 'shaders'].forEach((x, i) => add(e.at - 5000 + i * 900, 'build', { at: x, track: p.track })); add(e.at - 300, 'built', { track: p.track }); add(e.at, 'race_start', { track: p.track, racers: p.racers.join(), quality: v.d.quality }); }
    else if (e.name === 'race_progress') { if (p.percent === 0) add(e.at, 'racing', { track: p.track }); }
    else if (['page', 'boot', 'screen', 'lap', 'race_end', 'away', 'back', 'room_enter', 'online_connect', 'quality_drop', 'tv_found', 'tv_on', 'tv_off', 'tv_choice', 'share', 'invite', 'cup_start'].includes(e.name)) add(e.at, e.name, Object.fromEntries(['name', 'ms', 'lap', 'outcome', 'ok', 'from', 'to', 'track', 'w', 'h', 'link', 'by', 'why'].filter(k => p[k] !== undefined).map(k => [k, p[k]])));
  }
  const began = v.e.some(e => e.name === 'race_start');
  if (doing === 'building' && !began) { add(at - 5100, 'race', { track, cc: 150, humans: 1 }); ['track', 'scenery', 'karts'].forEach((x, i) => add(at - 4900 + i * 1900, 'build', { at: x, track })); }
  else if (doing === 'building') { while (steps.length && !(steps.at(-1)[1] === 'build' && steps.at(-1)[2].at === 'karts')) steps.pop(); if (steps.length) { const late = steps.at(-1)[0] + .8; for (const s of steps) s[0] = r1(s[0] - late); } }
  return steps.slice(-most);
}
/** The last seconds as an iPhone or Android app keeps them. */
const lastFrames = (r, scene) => Array.from({ length: 6 }, (_, i) => ({ ago: (5 - i) * 1000 + 120, span: 1000, frames: i < 4 ? r.int(55, 60) : r.int(4, 24), gap: i < 4 ? r.int(17, 34) : r.int(300, 5200), idle: i === 5 ? 1200 : 20, work: r.int(7, 15), draw: r.int(4, 9), main_ms: r.int(0, 8), calls: r.int(310, 460), triangles: r.int(380000, 720000), textures: 180 + i * 9, geometries: 240 + i * 4, shaders: 61, width: 1748, height: 804, left_mb: 420 - i * 70, thermal: 'fair', scene, quality: 'high' }));

function report(x, v, at, r, tested) {
  const d = v?.d, app = v && appAt(v.start), chosen = r.by(LIKED), race = v?.e.findLast(e => e.name === 'race_start' && e.at <= at), inRace = ['racing', 'building', 'grid'].includes(x.doing) || !!x.race, most = { geometries: r.int(240, 420), textures: r.int(150, 330), shaders: r.int(40, 80), heap: r.int(90, 260) }, crash = x.name === 'crash' || x.name === 'vanished';
  const props = { ...x.props, uid: crash || v == null ? r.uuid() : undefined, doing: x.doing, track: inRace ? race?.props.track || chosen : undefined, online: race?.props.online && inRace || undefined, message: x.message, where: x.where, stack: undefined, steps: v ? trail(v, at, crash ? 24 : 8, x.doing, chosen) : undefined, tv: undefined };
  const tv = x.kind !== 'Tv' && v?.e.findLast(e => /^tv_o(n|ff)$/.test(e.name) && e.at <= at); if (tv?.name === 'tv_on') props.tv = Object.fromEntries(['w', 'h', 'hz', 'link'].map(k => [k, tv.props[k]]));
  if (x.front) props.steps = [[-14.2, 'page', { name: 'front' }]];
  if (crash) Object.assign(props, { sure: x.sure || 'possible', by: x.app?.by || (x.sure ? 'tab' : 'page'), step: x.doing === 'building' ? 'karts' : undefined, lived: Math.round((at - v.start) / SEC), gap: r.int(4, 900), mem: { ...most, heap: most.heap - 12 }, most, app: x.app ? { ...x.app, app_build: app.build, ...(x.frames ? { samples: lastFrames(r, 'race'), device_ms: at } : {}) } : undefined });
  if (x.frames && !crash) props.samples = lastFrames(r, x.doing === 'racing' ? 'race' : 'loading');
  if (x.way) props.tv_steps = x.way;
  if (x.native) Object.assign(props, { stack: x.native, top: x.native.split('\n')[0] });
  const later = crash ? (v.next && v.next.start - at < 3 * DAY ? v.next.start + 900 : at + r.in(5, 400) * SEC) : at + 1200;
  W.reports.push({ x, v, at, got: Math.min(later, NOW - 5 * SEC), build: v ? buildAt(v.start) : buildAt(at), sure: props.sure, track: props.track, online: !!props.online && x.name !== 'load_fail', inRace, message: x.message, stack: x.native || x.stack, props, uid: props.uid, event: null, tested,
    on: d ? { app: d.app, version: d.app && app.version, edition: d.store === 'appstore' ? 'store' : undefined, form: d.form, model: d.model, system: d.system, browser: d.browser } : x.family === 'Android app' ? { app: 'android', version: '1.0.0', form: 'phone', model: NAMED.model['SM-A165F'], system: 'Android 15', browser: 'app' } : { form: 'phone', model: NAMED.model['24117RN76G'], system: 'Android 15', browser: 'chrome' } });
  return W.reports.at(-1);
}
/** Gives each problem to visits that it could have happened in. A crash ends its visit there. */
function troubles() {
  const real = W.visits.filter(v => !v.p.test && !W.live.some(l => l.v === v)), ours = W.visits.filter(v => v.p.test);
  const has = (v, name) => v.e.some(e => e.name === name), last = v => v.e.findLast(e => e.name === 'race_start');
  const dying = x => x.name === 'crash' || x.name === 'vanished', needs = x => ['racing', 'grid'].includes(x.doing) || x.race || x.doing === 'building' && !dying(x);
  const fits = x => v => (!x.family || familyOf(v.d) === x.family || x.front && !v.d.app) && (x.front ? v.e[0].name === 'page' && !v.opened : v.opened && has(v, 'boot')) && !v.troubled && (!needs(x) || last(v) && (!x.online || last(v).props.online)) && !(dying(x) && x.doing === 'building' && last(v)) && !(['crash', 'vanished'].includes(x.name) && v.online);
  for (const [k, x] of PROBLEMS.entries()) for (const [among, n, tested] of [[real, BUSY ? x.n * (x.recent ? 3 : 16) : x.n, false], [ours, Math.round((x.tests || 0) * (BUSY ? 1.5 : 1.2)), true]]) {
    const r = new Dice('problem', k, tested), dies = dying(x); let can = among.filter(v => !(dies && v.died) && (!x.recent || tested || v.start > NOW - (BUSY ? 1.2 : 1.9) * DAY)).filter(tested ? v => v.opened && has(v, 'boot') && (needs(x) ? !!last(v) : !(x.doing === 'building' && last(v))) : fits(x));
    for (let i = 0; i < n; i++) {
      if (x.nobody && !tested && i % 3 !== 2) { report(x, null, W.since + r.in(.3, .97) * (NOW - W.since), r); continue; }
      if (!can.length) { if (!tested && !i) W.missing = [...(W.missing || []), `${x.title} (${x.family})`]; break; }
      // a race that nobody saw the end of is the likeliest to have crashed
      const open = dies && x.doing === 'racing' ? can.filter(w => !w.e.some(e => e.name === 'race_end' && e.props.race === last(w).props.race)) : [], pool = open.length ? open : can, least = tested ? 0 : Math.min(...pool.map(w => w.p.hit || 0)), v = r.of(tested ? pool : pool.filter(w => (w.p.hit || 0) === least)), start = last(v); if (!tested) { v.troubled = true; v.p.hit = (v.p.hit || 0) + 1; } if (!tested || dies) can = can.filter(w => w !== v); if (dies) v.died = true;
      let at = x.race ? (v.e.find(e => e.name === 'race_end') || start).at + 300 : ['racing', 'grid'].includes(x.doing) ? Math.min(start.at + r.in(12, 70) * SEC, v.end) : x.doing === 'building' ? (start ? start.at - 1800 : v.end) : x.name === 'boot_fail' ? v.e[0].at + 900 : v.e.find(e => e.name === 'boot')?.at + r.in(2, 15) * SEC || v.end;
      at = Math.round(clamp(at, v.start, v.end));
      const crash = dies, facts = report(x, v, at, r, tested);
      if (crash && !tested) { v.e = v.e.filter(e => e.at <= at); v.end = at; v.active = Math.min(v.active, Math.round((at - v.start) / SEC)); }
      const told = { error: { message: x.message, where: x.where || x.stack?.split('  ')[0] }, load_fail: x.props, app_problem: { kind: x.props?.kind, message: x.message } }[x.name] || {}, e = { at, name: x.name, props: told, last: crash };
      facts.event = e; const i2 = v.e.findIndex(y => y.at > at); if (crash || i2 < 0) v.e.push(e); else v.e.splice(i2, 0, e);
      if (x.name === 'online_lost' && r.is(.7)) v.e.splice(v.e.indexOf(e) + 1, 0, { at: at + 3400, name: 'online_back', props: { after: 3.4, racing: true } });
      if (x.back) v.e.splice(v.e.indexOf(e) + 1, 0, { at: at + 1900, name: 'gl_back', props: { ms: 1900 } });
      v.e.sort((a, b) => (a.last ? 1 : 0) - (b.last ? 1 : 0) || a.at - b.at);
    }
  }
  // what the TV's stories told of themselves
  for (const v of real) for (const t of v.trouble || []) {
    const family = familyOf(v.d), fail = t.name === 'tv_fail', title = fail ? `The game did not move to the TV: ${TV_FAIL[t.props.why].replace('phone', v.d.app === 'ipados' ? 'iPad' : 'phone')}` : 'The TV was disconnected three times in one visit', key = title + family, at = v.start + t.at;
    let x = PROBLEMS.find(y => y.key === key); if (!x) PROBLEMS.push(x = { key, kind: 'Tv', name: t.name, family, title });
    report({ ...x, props: t.props, way: t.way }, v, at, new Dice('tv', v.id)).x = x; W.reports.at(-1).event = v.e.find(e => e.name === t.name && e.at === at);
  }
}

/* ================= writing it down ================= */

/** What can only be known when everybody's visits are there: which visit of a device it was, and how many races came before. */
function settle() {
  for (const p of new Set(W.visits.map(v => v.p))) {
    p.visits.sort((a, b) => a.start - b.start); let raced = 0, wins = 0; const seen = new Map();
    p.visits.forEach((v, i) => {
      v.next = p.visits[i + 1]; const n = seen.get(v.d) || { first: v.start, n: 0 }; if (v.opened) n.n++; seen.set(v.d, n);
      Object.assign(v, { first: n.first, nth: Math.max(1, n.n), progress: { races: raced, wins, trophies: 0, bests: Math.min(raced, 13) } });
      for (const e of v.e) { if (e.name === 'race_start') e.props.career = raced; if (e.name === 'race_end' && e.props.outcome === 'finished') { raced++; if (e.props.rank === 1 && e.props.mode !== 'timetrial') { wins++; v.progress.wins = wins; } } }
      if (v.d.app) { const was = i && p.visits.slice(0, i).findLast(w => w.d === v.d); if (was) v.exit = { reason: new Dice('exit', v.id).by({ normal: 12, memory: 2, web_process: v.d.app === 'ios' || v.d.app === 'ipados' ? 1 : 0, crash: .5, anr: v.d.app === 'android' ? .5 : 0 }), at: was.end }; }
    });
    if (p.player) p.player.seen = Math.max(p.player.created, ...p.visits.filter(v => v.start >= p.player.created - HOUR).map(v => v.end));
  }
}

const NIL = '\\N', iso = ms => new Date(Math.round(ms)).toISOString(), json = o => JSON.stringify(o);
const cell = v => (v === null || v === undefined ? NIL : typeof v === 'boolean' ? (v ? 't' : 'f') : String(v).replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n').replace(/\r/g, '\\r'));
const copy = (table, columns, rows) => `COPY ${table} (${columns}) FROM stdin;\n${rows.map(row => row.map(cell).join('\t') + '\n').join('')}\\.\n`;

function context(v, p, place) {
  const { d } = v, app = d.app ? appAt(v.start) : null, net = v.roams ? 'cellular' : d.form === 'desktop' ? 'wired' : 'wifi', land = p.place?.land;
  return { visitor: d.visitor, visit: v.id, started: v.start, first: v.first, nth: v.nth, game: v.opened || undefined, site: v.opened ? undefined : true, landing: v.landing, first_page: v.first_page, entry: v.entry, ref: v.ref, share: v.landing === 'challenge' ? v.share.id : undefined, room: v.room, via: v.via, code: d.code,
    utm_source: v.utm_source, utm_medium: v.utm_medium, utm_campaign: v.utm_campaign, lang: land?.lang || 'en-US', tz: place?.tz || 'America/Los_Angeles', tzo: ahead(place?.tz || 'America/Los_Angeles'), screen: d.screen, view: d.form === 'desktop' ? [d.screen[0], d.screen[1] - 110] : [d.screen[1], d.screen[0]], dpr: d.dpr, touch: d.touch, device: d.form, platform: d.platform, browser: d.browser,
    standalone: !!d.standalone, cores: d.cores, mem: d.app ? undefined : d.mem, gpu: d.gpu, quality: d.quality, quality_setting: 'auto', music: .7, sfx: .8, cached: v.nth > 1 || undefined, webdriver: d.driven || undefined, build: buildAt(v.start), progress: v.progress, steering_given: v.e.some(e => e.name === 'race_start' && e.props.controls[0] === 'touch') ? p.given : undefined, tv: v.tv || undefined, ua: d.ua, net_type: d.browser === 'chrome' && d.platform === 'android' ? net : undefined,
    ...(app ? { app: d.app, app_form: d.form, app_store: d.store, app_version: app.version, app_build: app.build, bundled: true, edition: d.store === 'appstore' ? 'store' : undefined, hw: { ...d.hw, network: net, launchMs: new Dice('launch', v.id).int(420, 1500), thermal: 'nominal', copy: 'shipped', lastExit: v.exit } } : {}) };
}

function write() {
  const out = [], people = [...new Set(W.visits.map(v => v.p))], person = new Map(people.map(p => [p, p.visits[0].d.visitor])), real = W.players.filter(Boolean);
  out.push('BEGIN;', "SET LOCAL synchronous_commit = off;");
  out.push(copy('site_releases', 'sha, seen_at', [...new Map(RELEASES.map(x => [x.sha, x])).values()].map(x => [x.sha, iso(x.at)])));
  const banned = new Set(BUSY ? real.filter((_, i) => i % 190 === 7).map(p => p.id) : []);
  out.push(copy('players', 'id, handle_title, handle_number, mu, sigma, races, created_at, last_seen_at, banned_at', real.map(p => [p.id, p.title, p.number, p.mu, p.sigma, p.races, iso(p.created), iso(Math.max(p.seen, p.created)), banned.has(p.id) ? iso(p.seen) : null])));
  let races = 0; const raceRows = [], resultRows = [];
  for (const x of W.rated) { raceRows.push([++races, x.code, x.track, x.cc, x.level[0].toUpperCase() + x.level.slice(1), iso(x.start), iso(x.end), BUSY && races % 97 === 0 ? iso(x.end + 3 * HOUR) : null]); x.rows.forEach((y, slot) => resultRows.push([races, slot, y.racer, y.p?.player.id, y.p ? null : x.level[0].toUpperCase() + x.level.slice(1), y.rank, y.time, !!y.estimated, false, false, y.before?.mu, y.before?.sigma, y.after?.mu, y.after?.sigma, y.before && worth(y.before), y.after && worth(y.after)])); }
  out.push(copy('races', 'id, room_code, track_id, cc, level, started_at, ended_at, voided_at', raceRows), copy('race_results', 'race_id, slot, racer, player_id, cpu_level, rank, time_seconds, estimated, absent, voided, mu_before, sigma_before, mu_after, sigma_after, valuation_before, valuation_after', resultRows));

  const visits = [], events = [], seqs = new Map();
  for (const v of W.visits) {
    const { p, d } = v, place = whereAt(p, v.start), away = place !== p.place, live = W.live.some(l => l.v === v); let seq = 0;
    if (live) v.end = NOW - 5 * SEC;
    for (const e of v.e) { const n = e.last ? 1000000 : ++seq; seqs.set(e, n); if (e.props.with) e.props.with = e.props.with.map(o => o.player.id); events.push([v.id, d.visitor, n, iso(e.at), e.name, json(e.props)]); }
    let host = null; try { host = v.ref && new URL(v.ref).host; } catch { /* no address */ }
    visits.push([v.id, d.visitor, person.get(p), d.browserId, p.player && (v.online || v.start > p.player.created) ? p.player.id : null, iso(v.start), iso(Math.max(v.end, v.start + 1000)), live ? Math.round((NOW - v.start) / SEC) : v.active, v.e.length, !!p.test, !!d.standalone, buildAt(v.start), d.platform, d.browser, d.form, place?.land.lang || 'en-US', v.landing, v.ref, host, v.utm_source, v.utm_medium, v.utm_campaign, d.agent,
      place?.land.country, place?.region, place?.city, place?.lat, place?.lon, p.provider || (place ? (v.roams ? p.carrier : away ? place.land.homes[0] : p.home) : null), d.model, d.system, v.roams ? (d.app || d.browser === 'chrome' ? 'cellular' : 'cellular?') : d.app ? (d.form === 'desktop' ? 'wired' : 'wifi') : d.browser === 'chrome' && d.platform === 'android' ? 'wifi' : null, v.opened, json(context(v, p, place))]);
  }
  out.push(copy('analytics_visits', 'id, visitor_id, person_id, browser_id, player_id, started_at, last_seen_at, active_seconds, events, automated, standalone, build, platform, browser, device, language, landing, referrer, referrer_host, utm_source, utm_medium, utm_campaign, user_agent, country, region, city, latitude, longitude, provider, model, system, connection, opened, context', visits));
  out.push(copy('analytics_events', 'visit_id, visitor_id, seq, at, name, props', events.sort((a, b) => (a[3] < b[3] ? -1 : 1))));
  out.push(copy('room_stays', 'id, room, code, public, player_id, name, host, joined_at, left_at, races', W.stays.map(s => [s.id, s.room, s.code, s.pub, s.p.player.id, s.name, s.host, iso(s.joined), iso(s.left), `{${s.races}}`])));
  out.push(copy('known_people', 'name, visitor_id, player_id, home_city, home_country, set_at', W.known.map(k => [k.name, k.p.visits[0].d.visitor, k.p.player?.id, k.home?.[0], k.home?.[1], iso(k.p.visits.at(-1).start)])));
// the owner's apps, by "This is me", and their browser, by its cookie: with the ids of Desk/You.cs in place of a second visitor
  const mark = what => new RegExp(`Guid ${what} = new\\("([0-9a-f-]{36})"\\)`).exec(readFileSync(join(PROJECT, 'Desk/You.cs'), 'utf8'))[1], mine = W.owner.devices.map(d => (d.app ? [d.visitor, mark('Visitor')] : [d.browserId, mark('Browser')]));
  out.push(copy('person_links', 'a, b, same, at', [...W.links.filter(l => l.a !== l.b).map(l => [l.a.visits[0].d.visitor, l.b.visits[0].d.visitor, l.same]), ...mine.map(l => [...l, true])].map(l => [...l, iso(NOW - 3 * DAY)])));
  // links that the owner made, one that brought people and one that nobody has followed yet, and pictures they kept
  const [site, , tag] = TAGGED[0], posted = Math.min(...W.visits.filter(v => v.utm_campaign === tag).map(v => v.start)) - HOUR;
  out.push(copy('posted_links', 'name, tag, source, path, made_at', [['Reddit, r/WebGames', tag, site, '/', iso(posted)], ['Mastodon, the trailer', 'mastodon-the-trailer', 'mastodon', '/t/davos/', iso(NOW - 5 * HOUR)]]));
  out.push(copy('kept_pictures', 'name, address, at', [['Where people race', '/admin/explore/own?m=races&by=where&and=on', iso(NOW - 2 * DAY)], ['Phones, day by day', '/admin/explore/own?on=phone&m=people&by=day', iso(NOW - DAY)]]));

  // the pictures: each track's own preview, from the game's assets
  const card = s => `assets/tracks/og/${s.track}.jpg`, shares = W.shares.map(s => ({ ...s, at: s.tape.e.find(e => e.name === 'share' && e.props.id === s.id).at })).sort((a, b) => a.at - b.at), files = [...new Set(shares.map(card))].filter(f => existsSync(join(ROOT, f)));
  out.push('CREATE TEMP TABLE pictures (name text, data bytea) ON COMMIT DROP;', copy('pictures', 'name, data', files.map(f => [f, '\\x' + readFileSync(join(ROOT, f)).toString('hex')])), 'CREATE TEMP TABLE sent (LIKE shares) ON COMMIT DROP;', 'ALTER TABLE sent ALTER image DROP NOT NULL, ADD picture text;');
  out.push(copy('sent', 'id, player_id, created_at, mode, racer, track_id, cc, rank, field_size, time_ms, title, description, picture', shares.map(s => [s.id, s.p.player.id, iso(s.at), s.mode === 'trial' ? 'Trial' : 'Race', s.racer, s.track, s.cc, s.rank, s.field, s.timeMs, s.title, s.head, card(s)])));
  out.push('INSERT INTO shares (id, player_id, created_at, mode, racer, track_id, cc, rank, field_size, time_ms, title, description, image) SELECT id, player_id, created_at, mode, racer, track_id, cc, rank, field_size, time_ms, title, description, data FROM sent JOIN pictures ON name = picture;');
  const r = new Dice('views'), views = []; for (const s of shares) { views.push([iso(s.at + 2 * SEC), s.id, s.code, s.via]); for (const v of W.visits) if (v.share?.id === s.id) views.push([iso(v.start - SEC), s.id, s.code, null]); if (r.is(.5)) views.push([iso(s.at + r.in(1, 90) * MIN), s.id, s.code, null]); }
  out.push(copy('link_views', 'at, share_id, code, app', views));

  const used = PROBLEMS.filter(x => W.reports.some(y => y.x === x)).map(x => ({ x, first: Math.min(...W.reports.filter(y => y.x === x).map(y => y.got)) })).sort((a, b) => a.first - b.first), ids = new Map(used.map(({ x }, i) => [x, i + 1]));
  out.push(copy('problems', 'id, signature, kind, title, place, created_at, status, fixed_from, fixed_at, reopened_at', used.map(({ x, first }) => { const fixed = x.status === 'Fixed' && !x.again, at = Math.min(first + (NOW - first) * .8, NOW - HOUR); return [ids.get(x), createHash('sha256').update(`${x.kind}|${x.title}|${x.place ?? x.family}`).digest('hex').slice(0, 32), x.kind, x.title, x.place === undefined ? x.family : x.place, iso(first), x.again ? 'Open' : x.status || 'Open', fixed || x.again ? iso(at) : null, x.status ? iso(at) : null, x.again ? iso(NOW - 5 * HOUR) : null]; })));
  out.push(copy('problem_reports', 'problem_id, visit_id, seq, uid, at, received_at, build, sure, track, online, in_race, message, stack, props, app, app_version, edition, device, model, system, browser, automated', W.reports.map(y => [ids.get(y.x), y.v?.id, y.event ? seqs.get(y.event) : null, y.uid, iso(y.at), iso(y.got), y.build, y.sure, y.track, y.online, y.inRace, y.message, y.stack, json(y.props), y.on.app, y.on.version, y.on.edition, y.on.form, y.on.model, y.on.system, y.on.browser, !!y.tested])));

  // App Store Connect's counts, every hour
  const counts = [], hours = BUSY ? 24 * 40 : 24 * 7, final = BUSY ? 412 : 9; for (let h = hours; h >= 0; h--) { const f = 1 - h / hours, up = Math.round(final * f ** 1.3); counts.push([iso(NOW - h * HOUR - 6 * MIN), up, Math.round(up * .74), h % 30 < 9 ? 1 : 2, Math.round(up * .8), Math.round(up * .6), true, 1000]); }
  out.push(copy('testflight_snapshots', 'checked_at, signed_up, installed, pending, via_link, installed_via_link, link_enabled, link_limit', counts));
  out.push(copy('admin_demo', 'visit_id, player_id, room, name, racer', W.live.map(l => [l.v.id, l.v.p.player.id, l.room, l.room === 1 ? l.name : null, l.racer])));
  // the same functions that Web/Tally.cs asks as each report arrives, and what SamePerson.cs settles afterwards
  out.push(`UPDATE analytics_visits v SET source = analytics_source(v.referrer_host, v.utm_source, v.user_agent), back = analytics_back(v.context),
    channel = CASE WHEN v.landing = 'pad' THEN 'pad' WHEN coalesce(v.context->>'via', '') <> '' AND v.landing IN ('home', 'track-page') THEN 'friend' ELSE analytics_channel(v.landing, v.referrer_host, v.utm_source, v.utm_medium, v.user_agent, v.standalone) END;
    WITH o AS (SELECT id, analytics_back(context) OR row_number() OVER (PARTITION BY person_id ORDER BY started_at, id) > 1 AS known FROM analytics_visits WHERE opened AND NOT automated) UPDATE analytics_visits v SET back = o.known FROM o WHERE v.id = o.id;
    SELECT setval(pg_get_serial_sequence('races', 'id'), (SELECT coalesce(max(id), 1) FROM races)), setval(pg_get_serial_sequence('problems', 'id'), (SELECT coalesce(max(id), 1) FROM problems));`);
  out.push('COMMIT;', 'ANALYZE;');
  return out.join('\n');
}

/* ================= the commands ================= */

function build() {
  log('building the server');
  const { status } = spawnSync('node', [join(ROOT, 'tools/with-slot.mjs'), 'dotnet', 'build', PROJECT, '--artifacts-path', BUILD, '-v', 'q', '-nologo', '-clp:ErrorsOnly;NoSummary'], { stdio: 'inherit' });
  if (status !== 0) { console.error('admin-demo: the server did not build'); process.exit(1); }
}
const serverEnv = () => ({ ...process.env, ConnectionStrings__Kart: `Host=localhost;Database=${DB}`, Kart__KeyDirectory: join(WORK, 'keys'), Kart__CityDirectory: '', Kart__MapDirectory: '' });

function fill() {
  const exists = psql(`SELECT 1 FROM pg_database WHERE datname = '${DB}'`, 'postgres') === '1';
  // Never somebody else's: only an empty database, or one that this tool made
  if (exists && psql("SELECT to_regclass('players') IS NOT NULL AND to_regclass('admin_demo') IS NULL") === 't') usage(`the database ${DB} was not made by this tool. Drop it yourself, or name another one`);
  if (exists) execFileSync('dropdb', ['--force', DB]); execFileSync('createdb', [DB]);
  psql('CREATE TABLE admin_demo (visit_id uuid, player_id uuid, room int, name text, racer text)');   // first of all, so that a fill that was cut short can be done again
  execFileSync('dotnet', [DLL, 'migrate'], { cwd: PROJECT, env: { ...serverEnv(), ASPNETCORE_ENVIRONMENT: 'Production' }, stdio: ['ignore', 'ignore', 'inherit'] });
  const t = Date.now();
  if (BUSY) busy(); else now();
  tests(BUSY ? 2400 : 700); settle(); rateAll(); troubles();
  const file = join(WORK, DB + '.sql'); writeFileSync(file, write());
  execFileSync('psql', ['-d', DB, '-q', '-v', 'ON_ERROR_STOP=1', '-o', '/dev/null', '-f', file], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (W.missing) log('nobody could have had these problems:', W.missing.join('; '));
  const count = what => (+psql('SELECT ' + what)).toLocaleString('en-US'), mine = 'FROM analytics_visits v WHERE NOT automated';
  log(`${DB} is filled (${SIZE}, ${((Date.now() - t) / 1000).toFixed(1)} s): ${count('count(DISTINCT person_id) ' + mine)} people, ${count('count(*) ' + mine)} visits (${count('count(*) ' + mine + ' AND opened')} opened the game), ${count('count(*) FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id WHERE NOT v.automated')} races by ${count('count(DISTINCT v.person_id) FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id WHERE NOT v.automated')} people, ${count('count(*) FROM races')} rated races, ${count('count(*) FROM players')} players, ${count('count(*) FROM shares')} shares, ${count('count(*) FROM room_stays')} room stays, ${count('count(*) FROM problems')} problems with ${count('count(*) FROM problem_reports')} reports, and ${count('count(*) FROM analytics_visits WHERE automated')} visits by tests`);
}

let server = null, browser = null;
const stop = () => { try { server?.kill('SIGKILL'); } catch { /* gone */ } };
async function start() {
  if (await fetch(BASE + '/healthz').then(() => true, () => false)) usage(`something is running on port ${PORT} already`);
  // the version that the site is on: the latest of the made-up releases
  const site = join(WORK, 'site'); mkdirSync(site, { recursive: true }); writeFileSync(join(site, 'version.txt'), psql('SELECT sha FROM site_releases ORDER BY seen_at DESC LIMIT 1'));
  const out = openSync(join(WORK, 'server.log'), 'w');
  server = spawn('dotnet', [DLL, '--urls', BASE], { cwd: PROJECT, stdio: ['ignore', out, out], env: { ...serverEnv(), ASPNETCORE_ENVIRONMENT: 'Development', Kart__AdminToken: 'demo', Kart__SiteRoot: site } });
  process.on('exit', stop);
  for (let n = 0; !(await fetch(BASE + '/healthz').then(r => r.ok, () => false)); n++) { if (n > 160 || server.exitCode != null) throw new Error('the server did not start; see ' + join(WORK, 'server.log')); await sleep(250); }
  await friendsNow();
}

/** Four of the people are online now, by real connections. A player's cookie can only be made by the server, for a player that it makes: that one
    then takes the place of ours, with everything that is theirs. The game says once a minute that it is still open, and so do they. */
async function friendsNow() {
  const here = psql('SELECT visit_id, player_id, room, name, racer FROM admin_demo ORDER BY room, ctid').split('\n').filter(Boolean).map(l => l.split('|')); let code;
  for (const [visit, old, room, name, racer] of here) {
    const res = await fetch(BASE + '/api/session', { method: 'POST', headers: { Origin: BASE } }), cookie = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; '), id = (await res.json()).id;
    psql(`BEGIN; CREATE TEMP TABLE was ON COMMIT DROP AS SELECT * FROM players WHERE id = '${old}'; UPDATE players SET handle_number = 9999 - handle_number WHERE id = '${old}';
      UPDATE players p SET handle_title = w.handle_title, handle_number = w.handle_number, mu = w.mu, sigma = w.sigma, races = w.races, created_at = w.created_at FROM was w WHERE p.id = '${id}';
      ${['race_results', 'shares', 'analytics_visits', 'room_stays', 'known_people', 'admin_demo'].map(t => `UPDATE ${t} SET player_id = '${id}' WHERE player_id = '${old}';`).join(' ')}
      UPDATE analytics_events SET props = replace(props::text, '${old}', '${id}')::jsonb WHERE name = 'race_start' AND props->'with' @> '["${old}"]'; DELETE FROM players WHERE id = '${old}'; COMMIT;`);
    const ws = new WebSocket(BASE.replace('http', 'ws') + '/ws', { headers: { cookie, origin: BASE } }), say = o => ws.send(JSON.stringify(o));
    const heard = await new Promise((ok, no) => {
      const late = setTimeout(() => no(new Error('nobody got into a room; see ' + join(WORK, 'server.log'))), 10000);
      ws.onerror = () => no(new Error('the server refused a connection')); ws.onopen = () => say({ t: 'hello', proto: 1 });
      ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'welcome') say(room === '2' ? { t: 'find' } : code ? { t: 'join', code, name } : { t: 'create', name }); if (m.t === 'err' || m.t === 'old') no(new Error('no room: ' + e.data)); if (m.t === 'room') { clearTimeout(late); say({ t: 'racer', id: racer }); ok(m.room.code); } };
    });
    if (room === '1') code = heard;
    psql(`UPDATE analytics_events SET props = props || jsonb_build_object('room', '${heard}') WHERE visit_id = '${visit}' AND props ? 'room'`);
    ws.onmessage = null; setInterval(() => say({ t: 'ping', c: 1 }), 4000).unref();
  }
  const beat = () => { try { psql('UPDATE analytics_visits SET last_seen_at = now(), active_seconds = extract(epoch FROM now() - started_at) WHERE id IN (SELECT visit_id FROM admin_demo)'); } catch { /* the database is being filled again */ } };
  if (here.length) { beat(); setInterval(beat, 60000).unref(); }
}

/* ---------- pictures ---------- */

/** What there is to photograph: every list in the side bar with the first thing in it open, and what is not in any side bar. [name, address] */
async function pages(page) {
  const one = sql => psql(sql).split('|'), list = [['signin', '/admin/signin'], ['no-page', '/admin/nowhere']], seen = new Set(['/admin']);
  const links = selector => page.$$eval(selector, all => all.map(a => a.getAttribute('href'))), go = address => page.goto(BASE + address, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const add = address => { const at = address.split('?')[0]; if (seen.has(at)) return; seen.add(at); list.push([at.replace(/^\/admin\/?/, '').replaceAll('/', '-'), at]); };
  await go('/admin'); list.push(['today', '/admin']); const places = await links('#side a.place, #side a[aria-label="Settings"]');
  for (const place of places) { add(place); await go(place); for (const l of await links('#side .readies a, #list .lib-r a.row')) add(l); }
  // the first thing that can be opened in each: a person, a race, a track, a link, a problem, a device, a release, or a setting
  for (const [name, address] of [...list]) if (!/^(signin|no-page|explore)/.test(name)) {
    await go(address); const [first] = await links('#list a[data-id], #list [data-id] a'); if (first && !seen.has(first.split('?')[0])) { seen.add(first.split('?')[0]); list.push([name + '-first', first]); }
  }
  const visit = name => one(`SELECT v.person_id, v.id FROM analytics_visits v WHERE NOT v.automated AND EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = v.id AND e.name = '${name}') ORDER BY v.events DESC, v.id LIMIT 1`).join('@visit-');
  const problem = where => 'p' + one(`SELECT p.id FROM problems p JOIN problem_reports r ON r.problem_id = p.id WHERE NOT r.automated AND r.visit_id IS NOT NULL AND ${where} GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1`)[0];
  const pair = one(`SELECT a.player_id, b.player_id FROM room_stays a JOIN room_stays b ON a.room = b.room AND a.player_id < b.player_id JOIN analytics_visits v ON v.player_id = a.player_id AND NOT v.automated WHERE NOT a.public GROUP BY 1, 2 ORDER BY count(DISTINCT a.room) DESC, 1 LIMIT 1`);
  const more = {
    'you': '/admin/people/all/' + one('SELECT person_id FROM analytics_visits WHERE NOT automated GROUP BY 1 ORDER BY count(*) DESC LIMIT 1')[0], 'with-you': '/admin?you=in', 'pair': '/admin/people/all/' + pair.join('%2B'), 'visit-races': '/admin/people/all/' + visit('race_end'), 'visit-tv': '/admin/people/all/' + visit('tv_on'), 'gone': '/admin/people/all/zzz',
    'problem-crash': '/admin/problems/current/' + problem("p.kind = 'Crash' AND r.props ? 'app'"), 'problem-error': '/admin/problems/current/' + problem("p.kind = 'Error' AND r.stack IS NOT NULL"), 'problem-tv': '/admin/problems/current/' + problem("p.kind = 'Tv'"),
    'people-narrowed': '/admin/people/all?on=phone&in=7', 'people-none': '/admin/people/all?q=nobody-is-called-this', 'people-beside': '/admin/people/all?on=phone&beside=all~on%3Acomputer', 'races-of-a-track': '/admin/racing/all?track=silicon-valley', 'explore-grid': '/admin/explore/own?m=races&by=track&and=end',
  };
  return [...list, ...Object.entries(more)];
}

async function shots() {
  const { takeSlot } = await import('./slot.mjs'), { chromium } = await import('playwright');
  await takeSlot('admin-demo shots');
  const dir = resolve(opt.shots), widths = String(opt.widths || '390,820,1440').split(',').map(Number), dark = !!opt.dark, only = opt.only ? new RegExp(opt.only) : null; let bad = 0, list;
  mkdirSync(dir, { recursive: true });
  browser = await chromium.launch();
  let signed;
  for (const width of widths) {
    const phone = width < 600, view = { viewport: { width, height: phone ? 844 : width < 1100 ? 1180 : 900 }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: width < 1100, colorScheme: dark ? 'dark' : 'light' };
    if (!signed) { const ctx = await browser.newContext(view), page = await ctx.newPage(); await page.goto(BASE + '/admin/signin'); await page.fill('input[type=password]', 'demo'); await Promise.all([page.waitForURL(u => !u.pathname.endsWith('/signin')), page.press('input[type=password]', 'Enter')]); signed = await ctx.storageState(); list = (await pages(page)).filter(([name]) => !only || only.test(name)); await ctx.close(); }
    for (const [name, address] of list) {
      const ctx = await browser.newContext({ ...view, storageState: address.startsWith('/admin/signin') ? undefined : signed }), page = await ctx.newPage(), wrong = [];
      page.on('console', m => { if (['error', 'warning'].includes(m.type()) && m.location().url !== BASE + address) wrong.push(m.text()); }); page.on('pageerror', e => wrong.push(e.message)); page.on('requestfailed', q => wrong.push('not loaded: ' + q.url())); page.on('response', q => { if (q.status() >= 400 && q.url() !== BASE + address) wrong.push(`${q.status()} ${q.url()}`); });
      const t = Date.now(), res = await page.goto(BASE + address, { waitUntil: 'commit', timeout: 120000 }), took = Date.now() - t; await page.waitForLoadState('load');
      await page.evaluate(async () => { for (const i of document.images) i.loading = 'eager'; await Promise.all([...document.images].map(i => i.decode().catch(() => {}))); await document.fonts.ready; }); await page.waitForTimeout(250);
      const wide = await page.evaluate(() => Math.max(...[document.documentElement, ...['side', 'mid', 'sheet'].map(id => document.getElementById(id)).filter(Boolean)].map(e => e.scrollWidth - e.clientWidth))); if (wide > 1) wrong.push(wide + ' px too wide');
      // each part scrolls by itself: here all of it is laid out
      await page.addStyleTag({ content: 'html, body, #desk { height: auto !important; } #side, #mid, #sheet { overflow: visible !important; } @media (max-width: 899px) { #side { position: static !important; } }' }); const high = await page.evaluate(() => document.documentElement.scrollHeight), right = res.status() === (name === 'no-page' ? 404 : 200);
      // (the page of an error shows the paths of this computer: no picture of that)
      if (right) await page.screenshot({ path: join(dir, `${name}-${width}${dark ? '-dark' : ''}.png`), fullPage: true, scale: high * view.deviceScaleFactor > 16000 ? 'css' : 'device' });
      const ok = right && !wrong.length; if (!ok) bad++;
      console.log(`${ok ? 'ok  ' : 'FAIL'}  ${String(width).padStart(4)}  ${String(took).padStart(5)} ms  ${name}${took > 1000 ? '  SLOW' : ''}${ok ? '' : '  ' + [res.status(), ...new Set(wrong)].join(' | ')}`);
      await ctx.close();
    }
  }
  await browser.close(); browser = null;
  log(`${list.length * widths.length} pages, with their pictures in ${dir}${bad ? `, and ${bad} of them not right` : ''}`);
  return bad;
}

let failed = 0;
try {
  const running = opt.shots && !opt.fill && !opt.serve && await fetch(BASE + '/healthz').then(r => r.ok, () => false);
  if (!running) build();
  if (opt.fill) fill();
  if (opt.serve || opt.shots && !running) await start();
  if (opt.shots) failed = await shots();
  if (opt.serve) {
    log(`the admin is at ${BASE}/admin, and its password is "demo". Stop it with Ctrl-C`);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(0));
    await new Promise(done => server.once('exit', done)); throw new Error('the server stopped; see ' + join(WORK, 'server.log'));
  }
} catch (e) { console.error('admin-demo:', e.stack); failed = 1; }
await browser?.close().catch(() => {});
process.exit(failed ? 1 : 0);
