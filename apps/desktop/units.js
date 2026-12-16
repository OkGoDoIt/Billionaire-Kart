'use strict';
/* The measurement system the player chose in their computer's settings ('metric', 'ussystem', or 'uksystem'), for
   BKShell.units. Null when they chose none and it only follows their region; the game then goes by the time zone. */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

/** macOS, Language & Region: the keys exist only once the player has picked a system. */
function macUnits(pref) {
  const named = /[@;]measure=(metric|ussystem|uksystem)\b/.exec(pref('AppleLocale') || '');
  if (named) return named[1];
  return { Centimeters: 'metric', Inches: 'ussystem' }[pref('AppleMeasurementUnits')] || null;
}

/** Windows always has a value (iMeasure: 0 metric, 1 US), copied from the region: a choice is one the region would not give. */
function windowsUnits(reg) {
  const value = name => (new RegExp(`^\\s*${name}\\s+REG_SZ\\s+(\\S+)`, 'm').exec(reg) || [])[1];
  const units = { 0: 'metric', 1: 'ussystem' }[value('iMeasure')], region = (/-([A-Z]{2})$/.exec(value('LocaleName') || '') || [])[1];
  if (!units || !region) return null;
  return units === (region === 'US' ? 'ussystem' : 'metric') ? null : units;
}

/** Linux: LC_MEASUREMENT names a place whose units to use ("en_GB.UTF-8"), where the desktop or the player sets it. */
function linuxUnits(env) {
  const region = (/^[a-z]{2,3}_([A-Z]{2})\b/.exec(env.LC_ALL || env.LC_MEASUREMENT || '') || [])[1];
  return region ? { US: 'ussystem', GB: 'uksystem' }[region] || 'metric' : null;
}

/** pref reads one macOS user default as text. Never throws: no answer is no choice. */
function chosenUnits(pref, platform = process.platform, env = process.env) {
  try {
    if (platform === 'darwin') return macUnits(pref);
    if (platform === 'win32') {
      const reg = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
      return windowsUnits(execFileSync(reg, ['query', 'HKCU\\Control Panel\\International'], { encoding: 'utf8', timeout: 2000, windowsHide: true }));
    }
    return linuxUnits(env);
  } catch { return null; }
}

module.exports = { chosenUnits, macUnits, windowsUnits, linuxUnits };
