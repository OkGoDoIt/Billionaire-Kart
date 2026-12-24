/* "New link": shows the address while it is made, copies it, and sends its parts along, so that what is saved is what was copied (Desk/GrowthActs.cs). */
const LETTERS = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', ŀ: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', ħ: 'h', ŧ: 't', ŋ: 'n', ĳ: 'ij', ĸ: 'k', ŉ: 'n', ſ: 's' };   // the ones that are no letter with an accent
const slug = s => s.normalize('NFD').toLowerCase().replace(/[\p{Mn}'’‘ʼ]/gu, '').replace(/[^\x00-\x7f]/g, c => LETTERS[c] ?? c).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '');
const words = s => s.trim().replace(/\s+/g, ' '), free = (all, one, more) => { let s = one; for (let n = 2; all.includes(s.toLowerCase()); n++) s = more(n); return s; };
const HINTS = { Reddit: 'r/WebGames', 'Hacker News': 'Show HN', Discord: 'Indie racers', Newsletter: 'December', YouTube: 'Trailer', TikTok: 'Trailer' };
/* The parts are drawn again when something happens. What was filled in stays. */
let draft = null;

export default function maker(el, { say }) {
  const form = el.querySelector('form'), box = el.querySelector('#new-link'), open = el.querySelector('[data-show]'), made = el.querySelector('[data-made]'), save = el.querySelector('[data-make]'), known = JSON.parse(el.dataset.links), f = form.elements;
  const sites = [...f.site].map(r => r.value); let address = '';
  const show = () => {
    const other = words(f.other.value), site = other ? sites.find(s => s.toLowerCase() === other.toLowerCase()) ?? other : f.site.value, note = words(f.note.value); save.disabled = made.hidden = !site; address = ''; f.note.placeholder = HINTS[site] ?? 'What it is about'; if (!site) return;
    const source = slug(site.replace(/[ .]/g, '')) || 'link', called = `${site}, ${note || known.day}`, first = slug(note), base = (first && !known.tags.includes(first) ? first : `${source}-${first || slug(known.day)}`).slice(0, 76).replace(/-$/, ''), tag = free(known.tags, base, n => `${base}-${n}`);
    const path = { game: '/play', race: `/t/${f.track.value}/`, track: `/tracks/${f.track.value}/` }[f.opens.value] ?? '/';
    address = `${known.site}${path}?utm_source=${source}&utm_campaign=${tag}`; f.source.value = source; f.tag.value = tag; made.querySelector('b').textContent = free(known.names, called, n => `${called} (${n})`); made.querySelector('.url').replaceChildren(...address.split(/(?<=[^/:])(?=\/)|(?=[?&])/).flatMap(part => [document.createElement('wbr'), part]));
  };
  const keep = () => { draft = box.hidden ? null : Object.fromEntries(['site', 'other', 'opens', 'track', 'note'].map(k => [k, f[k].value])); };
  if (draft) { for (const k in draft) f[k].value = draft[k]; box.hidden = false; open.hidden = true; }
  f.site.forEach(r => r.addEventListener('change', () => { f.other.value = ''; }));
  f.other.addEventListener('input', () => { if (f.other.value.trim()) f.site.forEach(r => { r.checked = false; }); });
  form.addEventListener('input', () => { show(); keep(); }); form.addEventListener('change', () => { show(); keep(); });
  el.addEventListener('click', e => { if (e.target.closest('[data-show]')) keep(); else if (e.target.closest('[data-hide]')) { draft = null; form.reset(); show(); } });
  // copied while the press is still a press: a browser allows it only then
  save.addEventListener('click', async e => {
    e.preventDefault(); if (!address) return;
    try { await navigator.clipboard.writeText(address); f.copied.value = 'yes'; } catch { f.copied.value = ''; }
    draft = null; if (form.isConnected) form.requestSubmit(); else say('The page has changed meanwhile, and no link was made. Try again.');
  });
  save.textContent = 'Make and copy link'; show();
}
