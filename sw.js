/* Network-first game code, stale-while-revalidate media. The installation
   fetches the startup shell because the first online page is not controlled. */
importScripts('./offline-shell.js');
const scope = self.registration.scope;
const CACHE = 'billionaire-kart:' + scope;
const shellPage = new URL('index.html', scope).href;
const ASSET = /\.(webp|png|jpg|jpeg|mp3|ogg|woff2)$/i;
const inScope = address => address.startsWith(scope);
const relative = address => address.slice(scope.length).split(/[?#]/)[0];
// The production scope also covers admin pages, live server state and shared pictures.
// Cache Storage ignores HTTP cache policy. Keep only the game's public static files.
const publicFile = path => !path.includes('%') && /^(?:(?:assets|src|styles|vendor|editions|pad|privacy|support|t|download|i18n\/packs)\/|(?:index\.html|home\.html|offline-shell\.js|manifest(?:\.[a-z]{2}(?:-[a-zA-Z]{2,4})?)?\.webmanifest)$)/.test(path);

/* This worker's own faults go to the game's server like a page's do (docs/problems.md), three at most. A file that could
   not be fetched is no fault: that is what it is here for. */
let faults = 0;
const fault = (message, error, where) => {
  if (faults++ >= 3 || /fetch|Load failed|NetworkError|network|aborted|Quota/i.test(message)) return;
  const type = /^(?:Type|Range|Reference|Syntax)?Error$/.test(error?.name) ? error.name : 'Error';
  fetch(new URL('/api/problem', scope), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ sent: Date.now(), list: [{ id: crypto.randomUUID(), n: 'error', t: Date.now(), p: { message: type, where, build: typeof __BK_BUILD__ === 'string' ? __BK_BUILD__ : undefined, on: 'worker' } }] }) }).catch(() => {});
};
self.addEventListener('error', e => fault(String(e.message), e.error, `sw.js:${e.lineno}:${e.colno}`));
self.addEventListener('unhandledrejection', e => fault(String(e.reason?.message ?? e.reason), e.reason, 'promise'));

// The first page draws the racers before the worker controls it. Without a
// separate copy a cold offline launch can show sixteen blank cards and faceless
// karts. Warm just the small menu/HUD images, reusing the browser's downloads.
// Slow or missing art (or an unstamped site without a manifest) is optional.
async function menuArt(cache) {
  const signal = AbortSignal.timeout(8000);
  const manifest = await fetch(new URL('bundle.json', scope), { cache: 'no-cache', signal });
  if (!manifest.ok) return;
  const { files } = await manifest.json();
  const paths = Object.keys(files).filter(p => /^assets\/(?:portraits|faces|items|ui|tracks)\/[\w-]+\.webp$/.test(p));
  await Promise.allSettled(paths.map(async path => {
    const request = new Request(new URL(path, scope), { signal });
    if (!await cache.match(request)) await fetchAndStore(request, cache);
  }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(['offline-shell.js', ...SHELL].map(path => new Request(new URL(path, scope), { cache: 'no-cache' })));
    // Development copies don't publish bundle.json.
    if (typeof __BK_BUILD__ === 'string') await menuArt(cache).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const next = await caches.open(CACHE);
    // Earlier workers saved server replies, even after sign-out or data deletion.
    for (const request of await next.keys()) {
      if (inScope(request.url) && !publicFile(relative(request.url))) await next.delete(request);
    }
    const legacy = (await caches.keys()).filter(name => /^(?:bk-v|bk2-)\d+$/.test(name));
    // Old caches had a single origin-wide name. Keep anything belonging to a
    // sibling deployment, including other paths inside the same legacy cache.
    for (const name of legacy) {
      const old = await caches.open(name);
      for (const request of await old.keys()) {
        if (!inScope(request.url)) continue;
        if (publicFile(relative(request.url)) && ASSET.test(new URL(request.url).pathname) && !await next.match(request)) {
          const hit = await old.match(request);
          if (hit) await next.put(request, hit);
        }
        await old.delete(request);
      }
      if (!(await old.keys()).length) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

async function fetchAndStore(request, cache) {
  const response = await fetch(request);
  if (!cache) return response;
  if (/\b(?:no-store|private)\b/i.test(response.headers.get('Cache-Control') || '')) {
    await cache.delete(request).catch(() => {});
  } else if (response.ok && response.status !== 206 && !response.redirected) {
    // A full quota must not turn a usable network response into an error.
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

/* A version kept for the store builds of the game, in v/<race version>/ (docs/native/offline-updates.md), is mostly the
   same files as here. One that this device holds already, going by its hash in that version's bundle.json, is not fetched
   a second time. The rest come from the network and are not kept: the page is only there for an online race. */
const KEPT = /^(v\/[0-9a-f]+\/)(.*)$/;
const lists = new Map();   // folder -> the files in its bundle.json, while this worker lives
async function keptFile(request, [, folder, path]) {
  try {
    if (!lists.has(folder)) lists.set(folder, fetch(new URL(folder + 'bundle.json', scope), { cache: 'no-cache' }).then(r => r.json()).then(b => b.files));
    const want = (await lists.get(folder))[path]?.[0], hit = want && await (await caches.open(CACHE)).match(new URL(path, scope).href);
    if (hit) {
      const data = await hit.arrayBuffer(), hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('');
      // a response of our own: a module takes its address from where it was asked for, not from where it was first found
      if (hash === want) return new Response(data, { headers: { 'Content-Type': hit.headers.get('Content-Type') || '' } });
    }
  } catch { lists.delete(folder); }
  return fetch(request);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !inScope(request.url) || request.headers.has('range') || request.headers.has('authorization') || request.cache === 'no-store') return;
  const path = relative(request.url), kept = KEPT.exec(path);
  if (kept) {
    if (!kept[2] || kept[2] === 'race.txt') lists.clear();   // a page looks there first, before it moves
    if (!kept[2]) event.respondWith(fetch(request).catch(() => Response.redirect(new URL('play', scope).href)));   // no connection: the game as it is here
    else if (!/^(bundle\.json|race\.txt)$/.test(kept[2])) event.respondWith(keptFile(request, kept));
    return;
  }
  // Never keep one copy per invitation, installer or referral URL. Offline, start
  // from the same index as all the installed modules, at the correct base path.
  if (path === '' || path === 'play' || path === 'play/' || (path === 'index.html' && new URL(request.url).search)) {
    if (request.mode === 'navigate') event.respondWith(fetch(request).catch(async () => {
      // A Home Screen launch uses the same game URL offline as the front page sends it to online.
      if (path === '' || path === 'play/') return Response.redirect(new URL('play' + new URL(request.url).search, scope).href);
      return (await (await caches.open(CACHE)).match(shellPage)) || Response.error();
    }));
    return;
  }
  // Only the audio loader caches voice packs, after verifying their contents.
  if (!publicFile(path) || path.startsWith('i18n/packs/voices/')) return;
  // Losing access to Cache Storage after installation must not take a
  // connected game down with it. A read error is a miss, too.
  const cache = caches.open(CACHE).catch(() => null);
  if (ASSET.test(new URL(request.url).pathname)) {
    const hit = cache.then(c => c?.match(request)).catch(() => null);
    const fresh = cache.then(c => fetchAndStore(request, c));
    // Register the lifetime promise immediately, including when a cached
    // response finishes before the network update.
    event.waitUntil(fresh.catch(() => {}));
    event.respondWith(hit.then(response => response || fresh));
    return;
  }
  event.respondWith(cache.then(async c => {
    try {
      const response = await fetchAndStore(request, c);
      // A gateway failure can arrive as an HTML page instead of a module.
      // Only a previously installed copy of this exact game file can help.
      if ([502, 503, 504].includes(response.status) && /^(src|styles|vendor|editions|i18n\/packs)\//.test(path)) {
        return (await c?.match(request).catch(() => null)) || response;
      }
      return response;
    }
    catch {
      const hit = await c?.match(request);
      if (hit) return hit;
      if (request.mode === 'navigate') return (await c?.match(shellPage)) || Response.error();
      return Response.error();
    }
  }));
});
