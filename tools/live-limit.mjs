/* What an app from a store takes from the signed list of live files, and what it refuses (docs/native/live-updates.md).
   The app holds the same rules in apps/apple/Shared/LiveLimit.swift: a list that breaks one is of no use to anybody, so the
   publisher (tools/live.mjs) never signs it. tools/live-limit.cases.json is the table that the tests of both read. */

/** Scripts and style sheets in one list, together. More than that is a new version for the store. */
export const MAX_SCRIPTS = 25;
const MAX_BYTES = 20 << 20;   // one file, as in bundle.json
/** The signed list itself. */
export const MAX_LIST_BYTES = 256 << 10;
/** Never by a list, in any app: the pages, other people's code, what talks to the phone, what the store looked at closely,
    and what holds a player's progress and choices. */
const NEVER = ['vendor/', 'pad/', 'src/platform/', 'src/content/', 'src/core/save.js', 'src/core/tally.js', 'src/core/erase.js', 'src/core/edition.js', 'offline-shell.js'];

export const isScript = path => /\.(js|css)$/.test(path);
export const isMedia = path => /\.(webp|png|jpe?g|mp3|ogg|wav)$/.test(path);
/** May this file travel to an app that takes `updates`: "content" or "fixes"? */
export const allowed = (path, updates) => !NEVER.some(p => path === p || p.endsWith('/') && path.startsWith(p)) &&
  (path === 'i18n/live.json' || isMedia(path) || updates === 'fixes' && isScript(path));

/** Why an app refuses `list`, or null when it takes it. `app` is the bundle.json it shipped with. */
export function refuses(list, app, updates = app.updates) {
  if (updates !== 'content' && updates !== 'fixes') return 'this app has no updater';
  if (list.v !== 1) return 'another form of list';
  if (list.build !== app.sha) return 'for another build';
  if (list.edition !== app.edition || !app.edition) return 'another edition';
  if (list.race !== app.race) return 'another race version';
  const hex = (x, n) => typeof x === 'string' && x.length === n && /^[0-9a-f]+$/.test(x);
  if (!hex(list.sha, 40) || !Number.isSafeInteger(list.at) || list.at <= 0) return 'no name or no time';
  if (!list.files || typeof list.files !== 'object' || Array.isArray(list.files)) return 'no files';
  for (const [path, file] of Object.entries(list.files)) {
    if (!Object.hasOwn(app.files, path)) return `the app has no ${path}`;
    if (!allowed(path, updates)) return `${path} is not for a live update`;
    if (!Array.isArray(file) || file.length !== 2 || !hex(file[0], 64) || !Number.isSafeInteger(file[1]) || file[1] < 0 || file[1] > MAX_BYTES) return `${path} has no proper hash and size`;
  }
  const scripts = Object.keys(list.files).filter(isScript).length;
  return scripts > MAX_SCRIPTS ? `${scripts} scripts and style sheets, and ${MAX_SCRIPTS} are the most` : null;
}
