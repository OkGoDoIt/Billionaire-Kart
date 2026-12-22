/* Preset words are localized only for display. The lookup key is always the
   English word from the bank for this edition. No user-entered name comes here. */
import { handleTitle, words } from '../content/handles.js';
import { t } from './index.js';

export function handlePart(part, word) {
  const key = '@' + part + ' ' + word;
  const value = t(key);
  return value === key ? word : value;
}

export function pairOrder() {
  return t('{first} {last}').startsWith('{last}') ? ['last','first'] : ['first','last'];
}

export function displayTitle(title) {
  if (!title) return t('Racer');
  if (words.title.includes(title)) return handlePart('title', title);
  const [first, last] = title.split(' ');
  return t('{first} {last}', { first: handlePart('first', first), last: handlePart('last', last) });
}

export function handleName(handle) {
  const title = displayTitle(handleTitle(handle?.title));
  return Number.isInteger(handle?.number) && handle.number > 0 ? title + ' #' + handle.number : title;
}
