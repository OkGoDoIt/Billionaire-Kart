/* Stands in for the server's tally, so a check can see what a public page records. It listens on one of the development
   server's ports, because a page anywhere else records nothing (src/core/server.js). It has to be a real server: a
   browser sends the last report of a page that is being left past Playwright's routes. */
import { createServer } from 'node:http';

/** `other` answers every request but the tally's. `events`: all that arrived, as { n: name, p: details }. */
export async function tallyServer(other = (req, res) => res.writeHead(404).end()) {
  const events = [], known = new Set();
  const server = createServer(async (req, res) => {
    if (req.url !== '/api/tally') return other(req, res);
    let body = '';
    for await (const part of req) body += part;
    const { v, e } = JSON.parse(body);
    // A page that is left never hears that its last report arrived, and the next one sends it again. Keep one, as the server does.
    for (const event of e) if (!known.has(v.visit + event.s)) { known.add(v.visit + event.s); events.push(event); }
    res.writeHead(204).end();
  });
  for (let port = 5290; ; port++) {
    try {
      await new Promise((ok, no) => server.once('error', no).listen(port, '127.0.0.1', ok));
      server.unref();
      return { origin: 'http://127.0.0.1:' + port, events };
    } catch (e) { if (e.code !== 'EADDRINUSE' || port === 5399) throw e; }
  }
}
