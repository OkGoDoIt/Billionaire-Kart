'use strict';
/* Sandboxed preload: defines window.BKShell (contract 3.1) before any page script runs, and nothing else. Only in the
   top frame, only on an allowed origin, and only when the app answers bk:boot (it checks the sender again). The page
   gets two functions, post and listen; it never sees ipcRenderer. */
const { contextBridge, ipcRenderer } = require('electron');

(() => {
  if (window !== window.top) return;
  let allowed = [];
  try { allowed = JSON.parse(decodeURIComponent((process.argv.find(a => a.startsWith('--bk-origins=')) || '').slice(13))); } catch {}
  if (!Array.isArray(allowed) || !allowed.includes(location.origin)) return;
  const boot = ipcRenderer.sendSync('bk:boot');
  if (!boot || typeof boot !== 'object') return;

  // minimized, hidden, or covered by another window: the app's start clock waits (load.js)
  const seen = () => ipcRenderer.send('bk:hidden', document.hidden);
  seen();
  document.addEventListener('visibilitychange', seen);

  let listener = null;
  const queue = [];
  ipcRenderer.on('bk:msg', (_e, s) => {
    if (typeof s !== 'string') return;
    if (listener) { try { listener(s); } catch (err) { console.error(err); } }
    else if (queue.length < 256) queue.push(s);
  });

  contextBridge.exposeInMainWorld('BKShell', {
    ...boot.more,   // what the feature modules add (main.js)
    v: 1, platform: boot.platform, os: boot.os, form: boot.form, store: boot.store,
    shellVersion: boot.shellVersion, shellBuild: boot.shellBuild, caps: boot.caps, languages: boot.languages, region: boot.region, units: boot.units || null,
    mode: 'bundled', liveOrigin: boot.liveOrigin, player: boot.player || null,
    bundledBuild: boot.bundledBuild, kept: boot.kept === true, launchUrl: boot.launchUrl || null, save: boot.save || {}, problems: boot.problems || [], trail: boot.trail || null,
    post(msg) { ipcRenderer.send('bk:msg', String(msg)); },
    listen(fn) {
      if (typeof fn !== 'function') return;
      listener = fn;
      for (const s of queue.splice(0)) { try { fn(s); } catch (err) { console.error(err); } }
    },
  });
})();
