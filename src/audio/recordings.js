import { locale, t } from '../i18n/index.js';
import P from '../platform/platform.js';

const hashPattern = /^[a-f0-9]{64}$/;
const MAX = 2000000;
async function parse(response, hash) {
  if (!response?.ok || Number(response.headers.get('content-length')) > MAX) return;
  const data = await response.arrayBuffer();
  if (!data.byteLength || data.byteLength > MAX) return;
  const bytes = await crypto.subtle.digest('SHA-256', data);
  if (Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('') !== hash) return;
  return JSON.parse(new TextDecoder().decode(data));
}

// The pack is public, credential-free data. Cache only after matching the
// digest in this build's language file. A retained app may still need its own
// edition of a track after the site has changed the spoken name.
export async function fetchRecordings(hash, { device = P.mode === 'bundled', origin = P.liveOrigin, request = fetch } = {}) {
  if (!hashPattern.test(hash) || !globalThis.crypto?.subtle) return;
  // A /v/<race>/ archive contains the game bundle only. Its optional voices
  // live at the shared web root, just like the Store app's remote downloads.
  const base = new URL('../../', import.meta.url);
  base.pathname = base.pathname.replace(/\/v\/[0-9a-f]{14}\/$/, '/');
  const url = device ? origin && new URL('/api/voices/' + hash, origin) :
    new URL('i18n/packs/voices/' + hash + '.json', base);
  if (!url) return;
  let cache;
  try {
    cache = await globalThis.caches?.open('bk-voices-' + locale);
    const saved = await parse(await cache?.match(url), hash);
    if (saved) return saved;
  } catch { /* No persistent storage or corrupt entry. Try the network. */ }
  const response = await request(url, { signal:AbortSignal.timeout(8000), credentials:'omit', redirect:'error' });
  const clips = await parse(response, hash);
  if (clips && cache) cache.put(url, Response.json(clips)).then(async () => {
    for (const old of await cache.keys()) if (old.url !== url.href) await cache.delete(old);
  }).catch(() => {});
  return clips;
}

export class RecordedVoice {
  constructor() {
    this.decoded = new Map();
    this.pending = new Map();
  }

  preload(ctx, id) {
    if (locale === 'en' || this.decoded.has(id) || this.pending.has(id)) return;
    const hash = t('@voice');
    if (!hashPattern.test(hash) || this.retry > Date.now()) return;
    this.clips ??= fetchRecordings(hash).catch(() => null).then(data => {
      if (!data) { this.clips = null; this.retry = Date.now() + 30000; }
      return data;
    });
    const load = this.clips.then(async clips => {
      const encoded = clips?.[id];
      if (typeof encoded !== 'string') return;
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
      const audio = await ctx.decodeAudioData(bytes.buffer);
      this.decoded.set(id, audio);
    }).catch(() => {}).finally(() => this.pending.delete(id));
    this.pending.set(id, load);
  }
}
