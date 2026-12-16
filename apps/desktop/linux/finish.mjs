/* The last step of a Linux package (scripts/package.mjs, once the fuses are set): the program becomes
   billionaire-kart.bin, and launch.sh takes its name, so whatever starts the game starts it through the launcher. */
import { chmodSync, copyFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXE = 'billionaire-kart';

export function finish(dir) {
  renameSync(join(dir, EXE), join(dir, EXE + '.bin'));
  copyFileSync(join(dirname(fileURLToPath(import.meta.url)), 'launch.sh'), join(dir, EXE));
  chmodSync(join(dir, EXE), 0o755);
}
