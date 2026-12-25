/* For a check that opens the game in a language: the packs are made, not committed, so a fresh checkout has none, and the check
   would only time out (#706). npm test makes them by itself. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = path => fileURLToPath(new URL(path, import.meta.url));
if (!existsSync(at('../../i18n/packs'))) execFileSync(process.execPath, [at('packs.mjs')], { stdio: ['ignore', 'ignore', 'inherit'] });
