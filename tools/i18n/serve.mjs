// Serve a checkout or the actual publish folder on loopback for local renders.
import { createServer } from 'node:http';
import { join, resolve, sep, extname } from 'node:path';
import { readFile } from 'node:fs/promises';

export async function serve(root) {
  const mime = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.css':'text/css', '.webp':'image/webp', '.woff2':'font/woff2', '.png':'image/png', '.mp3':'audio/mpeg', '.mp4':'video/mp4', '.svg':'image/svg+xml', '.jpg':'image/jpeg', '.txt':'text/plain', '.webmanifest':'application/manifest+json' };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let path = url.pathname;
    const preview = url.searchParams.get('hl');
    if (/^\/t\/[a-z0-9-]+\/$/.test(path) && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(preview || '')) {
      const result = await readFile(join(root,path,preview+'.html')).catch(()=>null);
      if (result) { res.writeHead(200,{'Content-Type':'text/html'}); res.end(result); return; }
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
