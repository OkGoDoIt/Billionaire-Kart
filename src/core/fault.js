/* Error values can quote whatever a player or another page supplied. Keep the exception class and
   the locations of our own scripts. The server uses the line and column to read the source maps. */
const kinds = /^(?:Uncaught )?((?:Type|Range|Reference|Syntax|URI|Eval|Aggregate|Network|Security|QuotaExceeded)?Error|DOMException)\b/;
export function gameFile(src) {
  try {
    const u = new URL(src, location.href || location.origin);
    const here = new URL(location.href || location.origin);
    if (u.protocol !== here.protocol || u.host !== here.host) return '';
    const path = u.pathname.replace(/^\/v\/[0-9a-f]+\//, '/');
    return /^\/(?:(?:src|vendor|styles|assets)\/[\w./-]+\.\w+|index\.html|sw\.js|play)$/.test(path) ? path : '';
  } catch { return ''; }
}

export function scriptFault(message, error, event) {
  const type = kinds.exec(error?.name)?.[1] || kinds.exec(message)?.[1] || 'Error';
  const file = gameFile(event?.filename || '');
  const where = file && event ? file + ':' + (+event.lineno || 0) + ':' + (+event.colno || 0) : event ? 'script' : 'promise';
  const frames = [];
  for (const line of String(error?.stack || '').split('\n')) {
    const m = /([a-z][\w+.-]*:\/\/[^\s)]+):(\d+):(\d+)\)?\s*$/i.exec(line);
    const path = m && gameFile(m[1]);
    if (path) frames.push('bkapp://game' + path + ':' + m[2] + ':' + m[3]);
    if (frames.length === 24) break;
  }
  return { message: type, where, stack: frames.join('\n').slice(0, 2500) || undefined };
}
