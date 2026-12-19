// Five self-contained publications. The race data, and only the race data,
// comes from the guide builder. All the graphics here are drawn for the site.
const cone = `<svg viewBox="0 0 164 154" aria-hidden="true"><ellipse cx="83" cy="131" rx="77" ry="15" fill="#080e3a" opacity=".2"/><path d="M23 100H134L158 121V135H6V121Z" fill="#1e2237" stroke="#111" stroke-width="4"/><path d="M37 111L74 12Q81 1 90 12L127 111Q79 126 37 111Z" fill="#ff612e" stroke="#111" stroke-width="4"/><path d="M59 59L68 34Q82 38 97 34L105 59Q82 63 59 59M45 94L52 76Q83 81 112 76L119 94Q81 102 45 94Z" fill="white"/></svg>`;
const venture = ({ t, flyby, route, story, clip, notes, map, poster, next }) => `
<section class="fund">
  <div class="round"><b>↗ SERIES A</b><span>Confidential. Please go viral.</span><span>01 / 03</span></div>
  <div class="fund-cover"><div><h1>Silicon <br>Valley <br><em>Circuit</em></h1><p>We’re raising $40 million to do left turns at scale.</p>${route}</div>
  <div class="slides">${flyby}
    <div class="pivot-box">
      <div aria-live="polite"><span id="pitch-stage">Pre-seed · 0 customers</span><h2>Uber for <s>pets</s> scooters.</h2><p>The scooters walk your dog. Neither of them comes back.</p></div>
      <button class="pitch-btn" hidden>Pivot ↗</button>
    </div>
  </div></div>
</section>
<aside class="runway"><b>Runway</b> 3 laps <b>Moat</b> The Bay <b>Revenue</b> Can you see my screen?</aside>
<section class="vc-press">
  <div class="case"><span>Product demo / 00:06</span><h2>Moving fast.<br>Breaking physics.</h2>${clip}
    <p>Watch the grandstands. Every seat is filled by our founders, their parents, and the founders’ other startups.</p>
    <a href="/tracks/kartbench/" class="cone-case">${cone}<span><b>Our only competitor.</b>At the bridge exit, one cone stops an entire fleet of robotaxis. Find out if our AI can beat it. <strong>Run KartBench →</strong></span></a>
  </div>
  ${story}
</section>
<section class="moat"><div><b>Route to profitability</b><h2>We’re cutting corners.</h2>${notes}</div><div>${map}<em>Projected growth after rotating the chart.</em></div></section>
<section class="offers">
  <div class="lease">
    <svg viewBox="0 0 380 165" role="img" aria-label="Shipping container with a deck chair and a luxury condo sign">
    <path fill="#323047" d="M6 129L209 162L375 131L180 106Z"/><path fill="#f57043" d="M15 49L104 23L278 44V139L15 126Z"/>
    <path fill="#952350" d="M15 48L104 28V109L15 126Z"/><path fill="#ffbc45" d="M15 48L104 22L278 43L205 67Z"/>
    <path fill="#f35645" d="M15 48L205 67V151L15 126Z"/><path fill="#953458" d="M205 67L278 43V134L205 151Z"/>
    <path fill="none" stroke="#b83534" stroke-width="5" d="${Array.from({ length: 12 }, (_, i) => `M${25+i*15} ${54+i*1.5}v70`).join(' ')}"/>
    <path d="M68 60L138 67V141L68 132Z" fill="#224164"/><path d="M77 70L129 75V110L77 104Z" fill="#b4edf6"/>
    <path d="M285 100l17 32h23l20-35m-49 22h50m-26 2l13 21m-27-20l-15 18" fill="none" stroke="#362740" stroke-width="6"/>
    <rect x="190" y="5" width="174" height="39" rx="5" fill="#19142a"/><text x="277" y="31" font-size="18" fill="white" font-weight="700" text-anchor="middle">NOW LEASING</text></svg>
    <h2>Studio. Bay views.*</h2><p>On the climb, look for the luxury shipping containers. Yours used to hold 4,000 of the scooters from slide one.</p><small>*If the crane picks you up.</small>
  </div>
  <div><h2>What’s your offer?</h2><p>Choose your compensation for joining a company with a recurring 15-minute standup now in its ninth hour.</p>
    <div class="choices"><button data-offer="salary">A salary</button><button data-offer="stock">0.01% equity</button></div>
    <output aria-live="polite"></output></div>
  <div>${poster}<p>Forward the deck. We’re in stealth.</p></div>
</section>${next}`;

// A local, fictional desktop. None of the windows can touch the user's OS.
const desktopIcons = [
  ['My Kart', '#machine', '<rect x="6" y="3" width="34" height="30" rx="2" fill="#dad9d0"/><rect x="9" y="6" width="28" height="22" fill="#34a3ea"/><path d="M10 24Q19 12 36 23V28H10Z" fill="#90d83e"/><path d="M20 33v4H6v5h34v-5H26v-4Z" fill="#e6e1cf"/>'],
  ['Recycle Bin', '#recycle', '<path d="M7 9H40L36 42H12Z" fill="#ebf7ff"/><path d="M6 6H42V12H6Z" fill="#9edbea"/><path d="M18 24l5-7 5 7M31 25l2 7h-7M21 32h-7l3-6" fill="none" stroke="#2d9c41" stroke-width="4"/>'],
  ['Mines', '#mines', '<path d="M23 1V45M1 23H45M7 7L39 39M7 39L39 7" stroke="#172330" stroke-width="4"/><circle cx="23" cy="23" r="16" fill="#212839"/><circle cx="17" cy="17" r="5" fill="white"/>'],
];
const desktop = ({ flyby, route, story, clip, notes, map, poster, next }) => `
<section class="xp">
 <div class="xp-screen">${flyby}
 <nav>${desktopIcons.map(([title, href, shape]) => `<a href="${href}"><svg viewBox="0 0 46 46" aria-hidden="true">${shape}</svg>${title}</a>`).join('')}</nav>
 <h1>Bliss Hills</h1></div>
 <div class="taskbar">${route}<a href="#ticket">Help and Support</a><a href="#screensaver">Media Player</a><span>4:04 PM</span></div>
</section>
<div class="xp-files">
 <div class="xp-win" id="machine"><h2>My Kart Properties</h2>
  <div class="helpful"><svg viewBox="0 0 105 122" aria-hidden="true"><path fill="none" stroke="#65748c" stroke-width="7" d="M34 26V91C34 119 83 118 83 90V32C83 2 23 0 23 33V83C23 100 66 102 66 81V34"/><g fill="white" stroke="#262a36" stroke-width="2"><ellipse cx="32" cy="45" rx="15" ry="19"/><ellipse cx="67" cy="45" rx="15" ry="19"/></g><path stroke="#192840" stroke-width="8" stroke-linecap="round" d="M36 48v6M70 48v6M14 21l20-4m27-6 22 11"/><path d="M40 74q12 10 25-3" stroke="#192840" stroke-width="3" fill="none"/></svg>
    <div><b>It looks like you’re trying to leave work.</b><p>Would you like me to schedule an update for the exact moment you close your laptop?</p>
    <button id="restart" hidden>Remind me in 10 minutes</button><output role="status"></output></div>
  </div>
  <p>Memory installed <b>128 MB</b><br>Memory required to open one tab in 2026 <b>All of it</b></p>
 </div>
 <div class="xp-win" id="mines"><h2>Meadow Sweeper</h2><div class="minebody"><div>
  <div class="counter">003</div><div class="cells">${Array.from({ length: 24 }, (_, i) => `<button type="button" aria-label="Square ${i + 1}" data-cell="${i}"></button>`).join('')}</div></div>
  <div><p>Find three coins. Try not to reboot the meadow.</p><output role="status"></output><button id="reset-mine">New lawn</button></div></div></div>
 <div id="ticket">${story}</div>
 <div class="xp-win" id="screensaver"><h2>Media Player · downhill_FINAL_v2_real.avi</h2>${clip}
  <div class="download-meter" aria-hidden="true"></div><b>99% complete</b><p>Time remaining: until somebody picks up the phone.</p>
  <details id="recycle"><summary>Recycle Bin (4 items)</summary><p>Zune, a spare modem, your unsaved essay, and 21 years of “Ask me later.” The big bin by the hairpin is almost full.</p></details>
 </div>
</div>
<section class="xp-win" id="xp-map"><h2>Directions.txt — Notepad</h2><div>${map}${notes}</div></section>
<div class="xp-print">${poster}<div><h2>Save as…</h2><p>Set this as your work background. When your boss walks past, say you’re migrating the desktop.</p><a href="poster.jpg" download="bliss-hills.jpg">Save picture</a></div></div>
${next}`;

const capitol = `<svg class="rotunda" viewBox="0 0 300 150" aria-hidden="true" fill="currentColor"><path d="M10 143h280v5H10zm12-7h256v5H22zm3-38h250v6H25zm38-7h174l-87-30zm24-26h126v5H87zm9-6q11-32 44-37V12h6V4h8v8h6v10q34 5 44 37z"/><g stroke="currentColor" fill="none" stroke-width="6"><path d="${Array.from({length:20},(_,i)=>`M${36+12*i} 105v29`).join('')}"/></g><path d="M114 56q6-23 29-31M137 56l9-30m9 1 6 29m-2-28q20 7 24 28" fill="none" stroke="#fff9e9" stroke-width="3"/></svg>`;
const paper = ({ route, flyby, notes, map, clip, story, poster, next }) => `
<div class="newsprint">
  <header class="banner"><div class="station">${capitol}<span>C-SPIN<small>Public access for the 1%</small></span></div><h1>Capitol Hill Climb</h1>${route}</header>
  <article class="scoop">
    <div class="air">${flyby}<b class="rec">● REPLAY</b><span class="chan">CH. 3</span></div>
    <div class="tally"><b>House vote 404</b><h2>Should Congress<br>get a speed limit?</h2>
    <div class="votes"><span>Yea <b>217</b></span><span>Nay <b>217</b></span></div>
    <div class="split-vote"></div><div class="ballot"><button>Yea</button><button>Nay</button></div>
    <output role="status">One vote left. Yours.</output></div>
    <div class="chyrons"><b>Breaking</b><h2>Congress passes something</h2></div>
    <div class="crawl">IT WAS A KART &nbsp; ★ &nbsp; SENATORS ▲ 41% &nbsp; ★ &nbsp; YOU ▼ 6% &nbsp; ★ &nbsp; HEARING TO DETERMINE IF WI-FI IS HEAVY</div>
  </article>
  <div class="transcript">
    <span>Closed captions · 03:18:05</span>
    <p><b>[Chair]</b> Does the kart connect to my home Wi-Fi?</p><p><b>[Witness]</b> Senator, it’s a steering wheel.</p>
    <p><b>[Chair]</b> I’ll take that as a yes.</p>
    <p><b>[Sounds of both parties crossing the aisle at 90 mph]</b></p>
  </div>
  <section class="inside-edition">
    ${story}
    <div class="classified"><h2>Help wanted</h2>
    <div class="lobby">
      <svg viewBox="0 0 300 160" role="img" aria-label="The revolving door between government and industry"><path fill="#bcd2dc" d="M7 144V30H117V144ZM183 144V30H293V144Z"/>
      <path d="M20 66h82M20 80h82M20 94h82M20 108h82M20 122h82M198 66h82M198 80h82M198 94h82M198 108h82M198 122h82" stroke="#223451" stroke-width="6" stroke-dasharray="8 5"/>
      <g font-size="14" font-family="serif" font-weight="bold" fill="#15223a"><text x="16" y="49">REGULATOR</text><text x="202" y="49">INDUSTRY</text></g>
      <circle cx="150" cy="95" r="49" stroke-width="6" fill="#fffaf0" stroke="#162741"/><g class="doors" stroke-width="9" stroke="#aa2637"><path d="M150 48v94M103 95h94"/></g><path stroke="#172133" stroke-width="6" d="M0 147h300"/></svg>
      <p>Regulator seeks candidate with industry experience. Industry seeks regulator.</p><button id="revolve" hidden>Apply for both</button><output role="status"></output>
    </div>
    <h3>Corrections</h3><p>Yesterday we described the hedge maze after hairpin three as “bad gardening.” It is, in fact, a congressional district. We regret the error.</p>
    <h3>For sale</h3><p>One debt ceiling. Adjustable height. Raised once per lap. Must pick up.</p></div>
  </section>
  <section class="sports"><h2>Sports <i>/ The Filibuster</i></h2><div>${notes}${map}</div></section>
  <section class="newsreel"><div>${clip}<h3>Footage released under duress</h3><p>The cash cannon on K Street is visible to everyone except the ethics committee.</p></div>
  <div>${poster}<small>Save today’s front page ↑</small></div></section>
</div>${next}`;

const cosmos = ({ flyby, route, notes, map, clip, story, poster, next }) => `
<section class="orbit">
  ${flyby}
  <div class="countdown"><span>AGI estimated arrival</span><output id="forecast">2 years</output><button id="predict" hidden>Check progress ↻</button></div>
  <h1>Singularity<br><em>Speedway</em></h1>
  <p>One small step for man. Seven fingers on the steering wheel.</p>${route}
</section>
<section class="labs">
  <div class="maximizer">
    <div class="artificial">
      <svg viewBox="0 0 420 260" aria-label="A crescent city under a giant paperclip" role="img">
        <defs><linearGradient id="plasma"><stop stop-color="#65feff"/><stop offset="1" stop-color="#f49cff"/></linearGradient></defs>
        <g stroke="url(#plasma)" stroke-width="2" fill="none">${[1,2,3,4,5].map(i=>`<ellipse cx="210" cy="133" rx="${112+i*15}" ry="${40+i*5}" transform="rotate(${(i-3)*25} 210 133)" opacity=".6"/>`).join('')}</g>
        <g class="skyline">${Array.from({ length: 21 }, (_, i) => `<path d="M${i*20} 260v-${25+(i*39)%59}h18V260Z" fill="${i%2 ? '#6148c6' : '#483091'}"/>`).join('')}</g>
        <path d="M246 58v94a38 38 0 0 1-76 0V66a28 28 0 0 1 56 0v85a17 17 0 0 1-34 0V75" fill="none" stroke="url(#plasma)" stroke-width="11" stroke-linecap="round" transform="rotate(32 210 112)"/>
      </svg>
    </div>
    <h2>Just one more paperclip.</h2><p>You gave the machine a goal. The city’s still using those buildings, but technically you didn’t specify that.</p>
    <button id="optimize" hidden>Maximize paperclips</button><output role="status"></output>
    <p><a href="/tracks/kartbench/">Ranked #1 on our own benchmark ↗</a></p>
  </div>${story}
</section>
<section class="fork"><h2>Choose your alignment.</h2><div><section><h3>← Accelerate</h3><p>Two boosts. No guardrail. We’ll add one as soon as we understand what a guardrail does.</p></section>
<section><h3>Aligned →</h3><p>Wider lane. Fewer surprises. Currently under review for failing to maximize paperclips.</p></section></div>${map}${notes}</section>
<div class="eval"><div><h2>Prove you’re human.</h2>${clip}<p>Select all frames containing a road that complies with local building codes.</p><details><summary>Submit zero frames</summary>Correct. You’ve been hired to label another 84,000 videos.</details></div>
<div>${poster}<a href="model-card.txt">Read our model card ↗</a></div></div>${next}`;

const wheels = `<svg viewBox="0 0 360 180" role="img" aria-label="A set of four highly polished tiny caster wheels"><defs><linearGradient id="titanium" x2=".75" y2="1"><stop stop-color="#5f6878"/><stop offset=".33" stop-color="white"/><stop offset=".58" stop-color="#9ea5ae"/><stop offset=".86" stop-color="#eceff1"/><stop offset="1" stop-color="#485463"/></linearGradient></defs>${[0,1,2,3].map((i)=>`<g transform="translate(${i*84} ${i%2===0?0:16})"><ellipse cx="54" cy="146" rx="38" ry="7" opacity=".12"/><rect x="44" y="11" width="18" height="52" rx="7" fill="url(#titanium)"/><circle cx="46" cy="109" r="34" fill="#17171a"/><circle cx="55" cy="109" r="34" fill="#27272c"/><circle cx="55" cy="109" r="24" fill="url(#titanium)"/><path fill="url(#titanium)" d="M29 41h48l-7 66a16 16 0 1 1-32 0Z"/><circle cx="54" cy="108" r="8" fill="#747985"/></g>`).join('')}</svg>`;
const store = ({ flyby, route, notes, map, clip, story, poster, next }) => `
<div class="park">
 <div class="shop-nav"><b>Park</b><a href="#compare">Compare corners</a><a href="#accessories">Accessories</a>${route}</div>
 <section class="unbox"><h1>Apple Park</h1><h2>It’s a loop.<br>We call it an ecosystem.</h2>
 <p class="courage">Removing the exit took <strong>courage.</strong></p>
 ${flyby}<p>Three floors. Three separate invoices. And a revolutionary new way to leave the building through the roof.</p></section>
 <section id="compare">
   <div>${story}</div>
   <div><h2>The new turn<br>of events.</h2>${clip}<p>Take the blue bubble lane for speed or the green one for items. Try explaining your choice at dinner.</p>
   <div class="bubbles"><span>You took the green lane?</span><span>I needed an item.</span><span>Dad removed you from the family.</span></div></div>
 </section>
 <section id="accessories">
    <div>${wheels}<h2>Wheels.</h2><p>Finally, a way to move the kart you already own.</p></div>
    <div class="basket"><h3>Make it yours.</h3>
    <label><input type="checkbox" value="700"> Four wheels <b>$700</b></label>
    <label><input type="checkbox" value="999"> A place to put the kart <b>$999</b></label>
    <label><input type="checkbox" value="19"> Cloth for looking at it <b>$19</b></label>
    <label><input type="checkbox" value="49"> Cloth compatibility adapter <b>$49</b></label>
    <output aria-live="polite">$0</output><p>The box is included.</p></div>
 </section>
 <section class="park-tracking">
   <div>
     <h2>Privacy.<br>Right on track.</h2>
     <p>Let this kart track you across laps and turns owned by other companies?</p>
     <button id="ask-kart" hidden>Ask Kart Not to Track</button>
     <output role="status"></output>
   </div>
   <div class="park-ring" aria-hidden="true">
     <svg viewBox="0 0 460 240" fill="none">
       <ellipse cx="230" cy="129" rx="178" ry="72" stroke="#3e424d" stroke-width="56"/>
       <ellipse cx="230" cy="112" rx="178" ry="72" stroke="url(#ring-silver)" stroke-width="62"/>
       <ellipse cx="230" cy="112" rx="178" ry="72" stroke="#30323a" stroke-width="44"/>
       <ellipse cx="230" cy="112" rx="178" ry="72" stroke="#fff" stroke-width="3" stroke-dasharray="13 10"/>
       <path d="M230 162v44" stroke="#fff" stroke-width="16" stroke-dasharray="7 7"/>
       <path d="M246 169v37" stroke="#fff" stroke-width="16" stroke-dasharray="7 7"/>
       <defs><linearGradient id="ring-silver"><stop stop-color="#787c83"/><stop offset=".25" stop-color="#fff"/><stop offset=".8" stop-color="#8e929f"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>
     </svg>
     <img src="/assets/site/kart-cook.webp" loading="lazy" alt="">
   </div>
 </section>
 <section class="lap-review">
   <div class="review">
     <h2>Lap Review</h2>
     <div role="status">
       <strong>Rejected</strong>
       <p>Your lap contains a link to an outside road. Please remove the exit and resubmit.</p>
     </div>
     <button id="resubmit" hidden>Remove exit and resubmit</button>
   </div>
   <div class="commission">
     <h2>You earned 10 coins.<br>Here are 7.</h2>
     <div class="ten" aria-hidden="true">${Array.from({length:10}, () => '<i>$</i>').join('')}</div>
     <div class="split"><span>You</span><span>App Store</span></div>
     <p>We take a 30% commission. The other 70% is yours to spend on the exit.</p>
   </div>
 </section>
 <section class="levels"><h2>Getting around.</h2><div>${notes}${map}</div></section>
 <section class="one-more"><h2>One more thing.</h2><p>We put a free album in your garage. To remove it, simply remove your garage.</p>${poster}<a href="poster.jpg" download="park.jpg">Save the poster for free ↗</a></section>
</div>${next}`;

export function special(ctx) {
  return { report: venture, window: desktop, filing: paper, chat: cosmos, keynote: store }[ctx.c.type](ctx);
}
