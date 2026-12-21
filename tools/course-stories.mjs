// Each course's souvenir has its own format and punchline. Keep all the
// actual story text in the HTML, even when scripts or animations are off.
import { editorial } from './course-editorial.mjs';

export const esc = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export const kart = id => `<img class="souvenir-kart" src="/assets/site/kart-${id}.webp" alt="">`;
const act = label => `<button class="gag" type="button" hidden>${label}</button>`;
const reply = `<output class="punch" aria-live="polite"></output>`;
const stamp = text => `<strong class="stamp" aria-hidden="true">${text}</strong>`;
const heading = e => `<header><b class="memo-tag">${esc(e.kicker)}</b><h2>${esc(e.storyHeadline ?? e.headline)}</h2><p>${esc(e.deck)}</p></header>`;
const entries = e => e.blocks.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
const lines = e => `<dl>${entries(e)}</dl>`;
const footer = label => `<div class="twist">${act(label)}${reply}</div>`;

const stories = {
  report: e => `<div class="terminal"><span>main</span><b>brakes.js</b><code>+0 −4,612</code></div>
    ${heading(e)}${lines(e)}
    <div class="twist">${act('Roll back deploy')}${reply}<a href="/tracks/kartbench/">See the test results ↗</a></div>`,
  window: e => `<div class="titlebar">${esc(e.kicker)}<i aria-hidden="true">×</i></div>
    <div class="inbox">${kart('bill')}<h2>${esc(e.headline)}</h2><p>${esc(e.deck)}</p></div>${lines(e)}${footer('Move to trash')}`,
  exchange: e => `${heading(e)}
    <div class="ticker"><div><b>$COVE</b><strong>$1.00</strong><small>Lap 1</small></div>
    <svg viewBox="0 0 210 70" aria-hidden="true"><polyline points="0,57 14,44 30,51 42,27 50,37 72,10 83,24 88,18 102,5 123,56 140,39 146,48 163,44 176,65 185,56 201,66 210,66" pathLength="100"/></svg></div>
    ${footer('Buy the dip')}${lines(e)}`,
  bill: e => `${heading(e)}<div class="reading"><label for="lake">Reservoir level <strong>100%</strong></label>
    <meter id="lake" value="100" min="0" max="100">100%</meter></div>
    ${lines(e)}${footer('Summarize my bill')}`,
  filing: e => `<div class="seal" aria-hidden="true">★<br>US¢<br>★★★</div>${heading(e)}
    <dl>${entries(e)}</dl>${footer('Follow the money')}`,
  festival: e => `<div class="passband" aria-hidden="true">ALL ACCESS ✦ DUST ✦ VIP ✦ DUST ✦ VIP</div>${heading(e)}
    <ul>${e.blocks.map(([k, v]) => `<li><label><input type="checkbox"> <span>${esc(k)}</span></label><p>${esc(v)}</p></li>`).join('')}</ul>
    ${reply}`,
  listing: e => `<div class="house"><img loading="lazy" src="/assets/site/track-mars-colony.webp" width="960" height="540" alt="Driving by the canyon in Mars Colony"><b>Open house</b></div>
    ${heading(e)}${lines(e)}${footer('Check the commute')}`,
  chat: e => `${heading(e)}${lines(e)}${footer('Regenerate response')}`,
  summit: e => `<div class="lanyard" aria-hidden="true"></div>${heading(e)}${lines(e)}
    <div class="badge">${kart('zuck')}<div><b>Delegate pass</b>${reply}</div>${act('Print badge')}</div>`,
  postcard: e => `${heading(e)}${lines(e)}${stamp('Cleared')}${footer('Declare nothing')}`,
  memo: e => `<div class="mailhead">From <b>People &amp; Culture</b><br>To <b>Everyone still here</b></div>
    ${heading(e)}${lines(e)}${footer('Make this email shorter')}`,
  transit: e => `<div class="line-sign"><b>T</b><span>Local service</span></div>${heading(e)}${lines(e)}
    <div class="train" aria-hidden="true">${kart('elon')}${kart('larrysergey')}${kart('zuck')}</div>${footer('Increase capacity')}`,
  keynote: e => `${heading(e)}
    <div class="charge-stand">${kart('cook')}<span>Assembled in GarageBand.</span></div>
    ${lines(e)}${footer('Charge your kart')}`,
};
export function story(t, design) {
  return `<article class="story ${design.type}" aria-label="${esc(editorial[t.id].kicker)}">${stories[design.type](editorial[t.id])}</article>`;
}
