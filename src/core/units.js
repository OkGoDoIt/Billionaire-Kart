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

// Only real Unicode keywords count. Ignore private labels and invalid multi-part values.
function preference(tag) {
  if (!tag || tag === 'auto') return {};
  try {
    const locale = new Intl.Locale(tag.replaceAll('_', '-'));
    const ext = locale.toString().split('-x-')[0].split('-u-')[1]?.split(/-\w-/)[0] || '';
    const units = /(?:^|-)ms-(metric|ussystem|uksystem)(?=-\w{2}-|$)/.exec(ext)?.[1];
    const region = /(?:^|-)rg-([a-z]{2})zzzz(?=-\w{2}-|$)/.exec(ext)?.[1].toUpperCase();
    return { units, region, locale };
  } catch { return {}; }
}

function country(value) {
  return typeof value === 'string' && /^[a-z]{2}$/i.test(value) && value.toUpperCase() !== 'ZZ' ? value.toUpperCase() : undefined;
}

/** An interface language doesn't change the roads around the player. Prefer an explicit
    measurement choice, then a regional override, then the device's named time zone.
    With no usable zone, regional settings and languages help disambiguate defaults. */
export function usesMetric(zone, lang, chosen, requested = 'auto', native, hints = {}) {
  const pick = preference(requested), device = preference(native);
  // A WebView can strip extensions from one representation of its primary
  // language. Check both, without using preferences from a fallback language.
  const primary = (Array.isArray(lang) ? lang : [lang]).map(preference);
  const system = ['metric', 'ussystem', 'uksystem'].includes(chosen) ? chosen : undefined;
  const units = system || device.units || primary.find(p => p.units)?.units || pick.units;
  if (units) return units === 'metric';
  const region = country(hints.regionOverride) || device.region || primary.find(p => p.region)?.region || pick.region;
  if (region) return !MILES_REGIONS.has(region);
  if (/^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Brazil|Canada|Chile|Europe|Indian|Mexico|Pacific|US)\//.test(zone || ''))
    return !(MILES_ZONES.has(zone) || /^(US|America\/(Indiana|Kentucky|North_Dakota))\//.test(zone));

  // A separately reported regional format is more informative than a language
  // tag. With only generic en-US and a deliberate non-English UI, prefer km/h.
  const place = country(hints.region) || country(pick.locale?.region);
  if (place) return !MILES_REGIONS.has(place);
  for (const { locale } of [device, ...primary]) {
    if (!country(locale?.region)) continue;
    if (locale.baseName === 'en-US' && pick.locale && pick.locale.language !== 'en') continue;
    return !MILES_REGIONS.has(locale.region);
  }
  return true;
}

const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } };
let automatic, setting = 'auto';
export let METRIC, SPEED_UNIT;
export function configureUnits(requested) {
  const browser = globalThis.navigator;
  automatic = usesMetric(zone(), [browser?.languages?.[0], browser?.language], shell?.units, requested, shell?.languages?.[0], shell || {});
  setSpeedUnit(setting);
}
export const automaticSpeedUnit = () => t(automatic ? 'km/h' : 'mph');
export function setSpeedUnit(value) {
  setting = value;
  METRIC = value === 'km/h' || (value !== 'mph' && automatic);
  SPEED_UNIT = t(METRIC ? 'km/h' : 'mph');
}
configureUnits();
export const speedShown = ms => Math.round(ms * (METRIC ? 3.6 : 3600 / 1609.344));
