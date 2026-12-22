/* The last step of a Linux package (scripts/package.mjs, once the fuses are set): the program becomes
   billionaire-kart.bin, and launch.sh takes its name, so whatever starts the game starts it through the launcher. */
import { chmodSync, copyFileSync, renameSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCatalogs } from '../../../tools/i18n/native.mjs';

export const EXE = 'billionaire-kart';

export function finish(dir) {
  renameSync(join(dir, EXE), join(dir, EXE + '.bin'));
  const launcher = join(dirname(fileURLToPath(import.meta.url)), 'launch.sh');
  copyFileSync(launcher, join(dir, EXE));
  const message = readFileSync(launcher, 'utf8').match(/say="([^"]+)"/)[1];
  for (const [tag, words] of Object.entries(readCatalogs())) {
    if (words[message]) writeFileSync(join(dir, 'resources', 'launch-' + tag + '.txt'), words[message] + '\n');
  }
  chmodSync(join(dir, EXE), 0o755);
}
