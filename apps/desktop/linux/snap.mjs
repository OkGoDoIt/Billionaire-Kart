/* BK_STORE=snap. Keep the packaged game read-only and let snapd update the entire app. */
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import entry from '../linux-entry.js';
import { readCatalogs } from '../../../tools/i18n/native.mjs';

// Only the shipped scripts, including the inline boot code, import map, and two failure handlers.
// Online play still needs fetch and WebSockets. No network origin can supply a script or a frame.
export function gameCsp(html) {
  const source = html.replace(/\r\n?/g, '\n');
  const inline = [...source.matchAll(/<script\b[^>]*>([^]*?)<\/script>/gi)].map(m => m[1]).filter(Boolean);
  for (const m of source.matchAll(/\b(?:onclick|onerror)="([^"]+)"/g)) inline.push(m[1]);
  const hashes = inline.map(s => `'sha256-${createHash('sha256').update(s).digest('base64')}'`);
  return [
    "default-src 'self'", "base-uri 'none'", "object-src 'none'", "frame-src 'none'", "form-action 'none'",
    "script-src 'self' 'unsafe-hashes' " + hashes.join(' '), "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "media-src 'self' blob:", "worker-src 'self'",
    "connect-src 'self' blob: https://billionaire-kart.okgodoit.com wss://billionaire-kart.okgodoit.com",
  ].join('; ');
}

export function prepare({ dir, out, arch, pkg }) {
  const gui = join(out, 'snap/gui'), app = join(out, 'payload/app');
  mkdirSync(gui, { recursive: true });
  mkdirSync(join(out, 'payload'), { recursive: true });
  rmSync(app, { recursive: true, force: true });
  rmSync(join(dir, 'chrome-sandbox'), { force: true });
  renameSync(dir, app);
  chmodSync(app, 0o755);   // Electron Packager's temporary directory can start as 0700
  copyFileSync(join(app, 'resources/icon.png'), join(gui, 'icon.png'));
  writeFileSync(join(gui, entry.FILE), entry.desktopEntry({ exe: 'billionaire-kart', icon: '${SNAP}/meta/gui/icon.png', catalogs: readCatalogs() }));
  const recipe = readFileSync(new URL('./snapcraft.yaml', import.meta.url), 'utf8')
    .replace('@VERSION@', `${pkg.version}-${pkg.buildNumber}`).replace('@ARCH@', arch === 'x64' ? 'amd64' : 'arm64');
  writeFileSync(join(out, 'snap/snapcraft.yaml'), recipe);
}
