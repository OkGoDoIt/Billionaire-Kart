/* Speed is display-only. Keep physics, results and network traffic in metres per second. */
import { shell } from '../platform/bridge.js';
import { t } from '../i18n/index.js';

const MILES_ZONES = new Set([
  ...['New_York', 'Detroit', 'Chicago', 'Menominee', 'Denver', 'Boise', 'Phoenix', 'Los_Angeles', 'Anchorage', 'Juneau', 'Sitka', 'Metlakatla',
    'Yakutat', 'Nome', 'Adak', 'Atka', 'Shiprock', 'Louisville', 'Indianapolis', 'Fort_Wayne', 'Knox_IN', 'Puerto_Rico', 'St_Thomas', 'Virgin'].map(z => 'America/' + z),
  ...['Honolulu', 'Johnston', 'Guam', 'Saipan', 'Pago_Pago', 'Samoa', 'Midway', 'Wake'].map(z => 'Pacific/' + z),
  ...['London', 'Belfast', 'Jersey', 'Guernsey', 'Isle_of_Man'].map(z => 'Europe/' + z),
]);
const MILES_REGIONS = new Set(['US', 'PR', 'VI', 'GU', 'MP', 'AS', 'UM', 'GB', 'JE', 'GG', 'IM']);

// Read only the Unicode extension. A private label like en-x-u-ms-metric is not a unit preference.
function preference(tag) {
  if (!tag || tag === 'auto') return {};
  try {
    const locale = new Intl.Locale(tag.replaceAll('_', '-'));
    const ext = locale.toString().split('-x-')[0].split('-u-')[1]?.split(/-\w-/)[0] || '';
    const units = /(?:^|-)ms-(metric|ussystem|uksystem)(?:-|$)/.exec(ext)?.[1];
    const region = /(?:^|-)rg-([a-z]{2})zzzz(?:-|$)/.exec(ext)?.[1].toUpperCase();
    return { units, region, locale };
  } catch { return {}; }
}

/** Automatic speed units. An explicit system wins over a region. A deliberate language choice
    without a region can inherit a matching regional locale. English alone does not identify a country. */
export function usesMetric(zone, lang, chosen, requested = 'auto', native) {
  const pick = preference(requested), device = preference(native), browser = preference(lang);
  const system = ['metric', 'ussystem', 'uksystem'].includes(chosen) ? chosen : undefined;
  const units = pick.units || system || device.units || browser.units;
  if (units) return units === 'metric';
  const region = pick.region || pick.locale?.region || device.region || browser.region;
  if (region) return !MILES_REGIONS.has(region);
  if (pick.locale && pick.locale.language !== 'en') {
    const match = [device, browser].find(p => p.locale?.region && p.locale.language === pick.locale.language);
    return !MILES_REGIONS.has(match?.locale.region);
  }
  // Automatic language or plain English. Browser en-US is common elsewhere, so the
  // named time zone wins over an inferred regional default, as in earlier versions.
  if (/^(?!Etc\/)[A-Za-z_]+\//.test(zone || '')) return !(MILES_ZONES.has(zone) || /^(US|America\/(Indiana|Kentucky|North_Dakota))\//.test(zone));
  return !MILES_REGIONS.has(device.locale?.region || browser.locale?.region);
}

const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } };
let automatic, setting = 'auto';
export let METRIC, SPEED_UNIT;
export function configureUnits(requested) {
  const browser = globalThis.navigator;
  automatic = usesMetric(zone(), browser?.language || browser?.languages?.[0], shell?.units, requested, shell?.languages?.[0]);
  setSpeedUnit(setting);
}
export function setSpeedUnit(value) {
  setting = value;
  METRIC = value === 'km/h' || (value !== 'mph' && automatic);
  SPEED_UNIT = t(METRIC ? 'km/h' : 'mph');
}
configureUnits();
export const speedShown = ms => Math.round(ms * (METRIC ? 3.6 : 3600 / 1609.344));
