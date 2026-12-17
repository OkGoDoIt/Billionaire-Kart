/* Network-first game code, stale-while-revalidate media. The installation
   fetches the startup shell because the first online page is not controlled. */
importScripts('./offline-shell.js');
const scope = self.registration.scope;
const CACHE = 'billionaire-kart:' + scope;
const shellPage = new URL('index.html', scope).href;
const ASSET = /\.(webp|png|jpg|jpeg|mp3|ogg|woff2)$/i;
const inScope = address => address.startsWith(scope);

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

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map(path => new Request(new URL(path, scope), { cache: 'no-cache' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const legacy = (await caches.keys()).filter(name => /^(?:bk-v|bk2-)\d+$/.test(name));
    // Old caches had a single origin-wide name. Keep anything belonging to a
    // sibling deployment, including other paths inside the same legacy cache.
    for (const name of legacy) {
      const old = await caches.open(name), next = await caches.open(CACHE);
      for (const request of await old.keys()) {
        if (!inScope(request.url)) continue;
        if (ASSET.test(new URL(request.url).pathname) && !await next.match(request)) {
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
  if (response.ok && response.status !== 206) {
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
  if (request.method !== 'GET' || !inScope(request.url) || request.headers.has('range')) return;
  const path = request.url.slice(scope.length).split(/[?#]/)[0], kept = KEPT.exec(path);
  if (kept) {
    if (!kept[2] || kept[2] === 'race.txt') lists.clear();   // a page looks there first, before it moves
    if (!kept[2]) event.respondWith(fetch(request).catch(() => Response.redirect(new URL('play', scope).href)));   // no connection: the game as it is here
    else if (!/^(bundle\.json|race\.txt)$/.test(kept[2])) event.respondWith(keptFile(request, kept));
    return;
  }
  const cache = caches.open(CACHE);
  if (ASSET.test(new URL(request.url).pathname)) {
    const hit = cache.then(c => c.match(request));
    const fresh = cache.then(c => fetchAndStore(request, c));
    // Register the lifetime promise immediately, including when a cached
    // response finishes before the network update.
    event.waitUntil(fresh.catch(() => {}));
    event.respondWith(hit.then(response => response || fresh));
    return;
  }
  event.respondWith(cache.then(async c => {
    try { return await fetchAndStore(request, c); }
    catch {
      const hit = await c.match(request);
      if (hit) return hit;
      if (request.mode === 'navigate') return (await c.match(shellPage)) || Response.error();
      return Response.error();
    }
  }));
});
