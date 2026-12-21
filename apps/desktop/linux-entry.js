'use strict';
const { t } = require('./locale');
/* The game in a Linux desktop's menu: one desktop entry, which also brings bkart:// links to the game and offers the ways to
   play on a right-click of the icon. The .deb installs it for everybody (scripts/deb.mjs). A plain folder installs nothing, so the
   app writes its own when it runs: ${XDG_DATA_HOME:-~/.local/share}/applications/billionaire-kart.desktop (package.json
   desktopName), pointing at wherever it was unpacked. Plain Node, unit-tested. */
const path = require('node:path').posix;   // only Linux reads these paths, whatever system builds the package

const FILE = 'billionaire-kart.desktop', SCHEME = 'bkart';
const INSTALLED = '/usr/share/applications/' + FILE;
const OWN = 'X-BillionaireKart=folder';      // the line that says the app wrote this entry, and not a person
const quote = p => '"' + p.replace(/[\\"`$]/g, c => '\\' + c).replace(/\\/g, '\\\\').replace(/%/g, '%%') + '"';

/* The same list as on every other system's icon, with the same links. */
const ACTIONS = [['quick', 'Quick Race'], ['gp', 'Grand Prix'], ['trial', 'Time Trial'], ['friends', 'Race with Friends'], ['find', 'Find a Race']];

/** `exe` and `icon`: a path, or for the installed game its command and its icon's name. `hidden`: for links only. */
function desktopEntry({ exe, icon, hidden = false, own = false, catalogs = {} }) {
  const run = path.isAbsolute(exe) ? quote(exe) : exe;
  // Desktop files use POSIX locales. Keep English as the unqualified fallback
  // on a shared installation, even when the packager runs in another language.
  const field = (key, source) => {
    const lines = [key + '=' + (own ? t(source) : source)];
    for (const [tag, words] of Object.entries(catalogs)) {
      const locales = { 'zh-Hant':['zh_TW', 'zh_HK', 'zh_MO'], 'zh-Hans':['zh'], 'pt-BR':['pt'] }[tag] || [tag];
      if (words[source]) for (const locale of locales) lines.push(key + '[' + locale + ']=' + words[source].replaceAll('\\', '\\\\'));
    }
    return lines;
  };
  return [
    '[Desktop Entry]', 'Type=Application', 'Name=Billionaire Kart', ...field('Comment', 'A parody party kart racer'), `Exec=${run} %u`,
    // a folder that was deleted or moved leaves no dead icon behind
    ...(path.isAbsolute(exe) ? [`TryExec=${exe.replace(/\\/g, '\\\\')}`] : []),
    ...(icon ? [`Icon=${icon.replace(/\\/g, '\\\\')}`] : []), 'Terminal=false', 'Categories=Game;ArcadeGame;', `MimeType=x-scheme-handler/${SCHEME};`,
    'StartupWMClass=billionaire-kart', 'PrefersNonDefaultGPU=true', 'SingleMainWindow=true',
    ...(hidden ? ['NoDisplay=true'] : [`Actions=${ACTIONS.map(([id]) => id).join(';')};`]), ...(own ? [OWN] : []),
    ...(hidden ? [] : ACTIONS.flatMap(([id, name]) => ['', `[Desktop Action ${id}]`, ...field('Name', name), `Exec=${run} "${SCHEME}://open/?go=${id}"`])),
    ''].join('\n');
}

/* Did the app write this entry? Also the ones of its first version, hidden and with no such line. */
const ours = text => text.includes('\n' + OWN + '\n') || (/^Name=Billionaire Kart$/m.test(text) && /^NoDisplay=true$/m.test(text) && /^Exec="[^\n]*billionaire-kart" %u$/m.test(text));

/** At every start of a packaged app. Returns true, or the reason there is no entry. Where the game is installed, the folder's
    entry would hide the installed one (a player's own wins over the system's), so there it goes. */
function installDesktopEntry({ env = {}, home, exe, icon, hidden = false, fs = require('node:fs') }) {
  if (typeof exe !== 'string' || !path.isAbsolute(exe) || /[\n\r]/.test(exe)) return 'no usable path to the app';
  const data = env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : path.join(home, '.local', 'share');
  const file = path.join(data, 'applications', FILE);
  try {
    const there = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (fs.existsSync(INSTALLED)) {
      if (there !== null && ours(there)) fs.rmSync(file);
      return true;
    }
    // the launcher beside the program, never the program itself (linux/launch.sh)
    const text = desktopEntry({ exe: exe.replace(/\.bin$/, ''), icon: icon && !/[\n\r]/.test(icon) ? icon : null, hidden, own: true });
    if (there === text) return true;
    if (there !== null && !ours(there)) return 'the player has an entry of their own';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return true;
  } catch (e) { return String(e && e.message || e); }
}

module.exports = { FILE, ACTIONS, desktopEntry, installDesktopEntry };
