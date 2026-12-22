// Serve a checkout or the actual publish folder on loopback for local renders.
import { createServer } from 'node:http';
import { join, resolve, sep, extname } from 'node:path';
import { readFile } from 'node:fs/promises';
import { matchLanguage } from '../../src/i18n/index.js';

export async function serve(root) {
  const mime = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.css':'text/css', '.webp':'image/webp', '.woff2':'font/woff2', '.png':'image/png', '.mp3':'audio/mpeg', '.mp4':'video/mp4', '.svg':'image/svg+xml', '.jpg':'image/jpeg', '.txt':'text/plain', '.webmanifest':'application/manifest+json' };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let path = url.pathname;
    const lang = url.searchParams.get('lang'), hint = url.searchParams.get('hl');
    const track = /^\/t\/[a-z0-9-]+\/$/.test(path);
    const tag = matchLanguage(track ? hint || lang : !lang || lang === 'auto' ? hint : lang);
    if (track || path === '/play' || /^\/(?:(?:pad|support|tracks|quiz|download)(?:\/[a-z0-9-]+)?\/)?$/.test(path)) {
      const prefix = path === '/play' ? '/play.' : path + (track ? '' : 'entry.');
      const result = await readFile(join(root,prefix + (tag && tag !== 'en' ? tag : 'index') + '.html')).catch(()=>null);
      if (result) { res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-cache'}); res.end(result); return; }
    }
    if (path === '/') path = '/home.html';
    if (path.endsWith('/')) path += 'index.html';
    if (path === '/play') path = '/index.html';
    const film = /^\/films\/[a-z]{2}(?:-[a-zA-Z]{2,4})?-[0-9a-f]{16}\/[a-z0-9.-]+\.(?:webp|mp4)$/.test(path);
    const base = film ? resolve(process.env.BK_MEDIA_ROOT || '_localized-media','ready') : root;
    const file = join(base, film ? path.slice(7) : path);
    try {
      if (!file.startsWith(base + sep)) throw Error();
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control':'no-cache' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {server, origin};
}
