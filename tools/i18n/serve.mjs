// Serve a checkout or the actual publish folder on loopback for local renders.
import { createServer } from 'node:http';
import { join, sep, extname } from 'node:path';
import { readFile } from 'node:fs/promises';

export async function serve(root) {
  const mime = { '.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.css':'text/css', '.webp':'image/webp', '.woff2':'font/woff2', '.png':'image/png', '.mp3':'audio/mpeg', '.mp4':'video/mp4', '.svg':'image/svg+xml', '.jpg':'image/jpeg', '.txt':'text/plain', '.webmanifest':'application/manifest+json' };
  const server = createServer(async (req, res) => {
    let path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/') path = '/home.html';
    if (path.endsWith('/')) path += 'index.html';
    if (path === '/play') path = '/index.html';
    const file = join(root, path);
    try {
      if (!file.startsWith(root + sep)) throw Error();
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream', 'Cache-Control':'no-cache' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {server, origin};
}
