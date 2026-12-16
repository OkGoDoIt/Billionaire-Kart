/* Miles or kilometres. A measurement system the player chose in their device's settings comes first: an app says what it
   is (BKShell.units), and a browser does not, unless its language carries it ("en-US-u-ms-metric"). With no choice made,
   it is the country the player is in. The device's time zone says which country that is: a browser's language is "en-US"
   for people all over the world, so it is asked only when there is no zone to go by.
   The United States and its territories, and the United Kingdom and its islands, read mph. Everywhere else reads km/h. */
import { shell } from '../platform/bridge.js';

const MILES_ZONES = new Set([
  ...['New_York', 'Detroit', 'Chicago', 'Menominee', 'Denver', 'Boise', 'Phoenix', 'Los_Angeles', 'Anchorage', 'Juneau', 'Sitka', 'Metlakatla',
    'Yakutat', 'Nome', 'Adak', 'Atka', 'Shiprock', 'Louisville', 'Indianapolis', 'Fort_Wayne', 'Knox_IN', 'Puerto_Rico', 'St_Thomas', 'Virgin'].map(z => 'America/' + z),
  ...['Honolulu', 'Johnston', 'Guam', 'Saipan', 'Pago_Pago', 'Samoa', 'Midway', 'Wake'].map(z => 'Pacific/' + z),
  ...['London', 'Belfast', 'Jersey', 'Guernsey', 'Isle_of_Man'].map(z => 'Europe/' + z),
]);
const MILES_REGIONS = new Set(['US', 'PR', 'VI', 'GU', 'MP', 'AS', 'UM', 'GB', 'JE', 'GG', 'IM']);

/** Does this player read metric units? By what they chose (chosen: 'metric', 'ussystem', or 'uksystem'), else by the time
    zone, else by the language when the zone names no place ("UTC"). */
export function usesMetric(zone, lang, chosen) {
  const set = chosen || /-u-(?:.+-)?ms-(metric|ussystem|uksystem)\b/i.exec(lang || '')?.[1].toLowerCase();
  if (set) return set === 'metric';
  if (/^(?!Etc\/)[A-Za-z_]+\//.test(zone || '')) return !(MILES_ZONES.has(zone) || /^(US|America\/(Indiana|Kentucky|North_Dakota))\//.test(zone));
  const [language, ...rest] = String(lang || 'en').split('-'), region = rest.find(p => /^([A-Za-z]{2}|\d{3})$/.test(p));
  return region ? !MILES_REGIONS.has(region.toUpperCase()) : language.toLowerCase() !== 'en';
}

const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } };
export const METRIC = usesMetric(zone(), globalThis.navigator?.language, shell?.units);

/** The unit on the speedometer, and a speed in it. Karts move in metres per second, and the number shown is honest. */
export const SPEED_UNIT = METRIC ? 'km/h' : 'mph';
export const speedShown = ms => Math.round(ms * (METRIC ? 3.6 : 2.23694));
