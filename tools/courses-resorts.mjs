// Four decidedly unreliable publications. The racing notes and maps come from the game.
const port = ({ flyby, route, map, notes, story, clip, poster, next }) => `
<div class="gazette">
  <div class="gaz-top"><span>Offshore edition</span><span>Public record • Private island</span><span>Price $1 plus tax*</span></div>
  <div class="gaz-name">
    <svg viewBox="0 0 120 92" aria-hidden="true">
      <g fill="currentColor"><path d="M5 48H116L94 65H19ZM19 44L30 31H87L95 44ZM36 27L45 16H66L73 27ZM53 12V0H58V12Z"/>
      <circle cx="86" cy="14" r="11" fill="#d61e26"/></g>
      <path d="M4 73q14 -9 28 0t28 0t28 0t28 0M4 85q14 -9 28 0t28 0t28 0t28 0" stroke="currentColor" fill="none" stroke-width="5"/>
    </svg><h1>International Waters</h1>
  </div>
  <div class="gaz-lead">
    <div class="gaz-splash">
      <div class="gaz-flash">The marina files</div>
      <h2>Local man owns no boats.<br><em>All three are his.</em></h2>
      <p>“I’m as shocked as you are,” he told reporters from his fourth boat.</p>
      ${route}
    </div>
    <figure>${flyby}<figcaption>The vessels, left to right, belong to nobody, nobody, and a mailbox in Delaware.</figcaption></figure>
  </div>
  <div class="gaz-body">
    <section>
      <h2>We followed the money</h2>
      <p class="gaz-by">By the Offshore Investigations Desk</p>
      <p class="gaz-drop">Our reporters spent six months tracing the owner of <i>Sovereign Immunity</i>. The trail led to a holding company, a family trust, and a very surprised golden retriever.</p>
      <p>The dog, who is seven, bought the yacht with proceeds from the sale of his startup. His accountant has asked us to clarify that he is 49.</p>
      <div class="gaz-registry">
        <svg class="gaz-dog" viewBox="0 0 160 130" aria-hidden="true">
          <g stroke="#181d29" stroke-width="3" stroke-linejoin="round">
            <path fill="#d9d9c5" d="M6 69L22 43H142L154 69L143 121H16Z"/>
            <path fill="#fffdf2" d="M4 66L81 7L156 66L79 115Z"/>
            <path fill="#e3a446" d="M41 46Q34 9 72 13Q112 8 118 44L117 83Q116 110 86 112L61 107Q41 93 41 46"/>
            <path fill="#b46532" d="M47 27Q40 17 32 28L18 49Q15 62 28 64Q44 67 47 27M105 25Q112 16 124 27L137 45Q140 59 126 62Q108 63 105 25"/>
            <ellipse cx="80" cy="64" rx="21" ry="16" fill="#ffd896"/>
            <path fill="#141825" d="M69 54Q80 51 91 54L80 62Z"/>
            <g fill="#17253a"><path d="M45 34H74L70 46Q61 54 51 46ZM86 34H115L110 46Q98 54 90 46Z"/><path d="M73 37Q79 34 87 37"/></g>
            <path d="M52 37L56 42M94 37L98 42" stroke="#fff"/>
            <path fill="#fefdf5" d="M4 66L80 105L156 66V123H4Z"/><path fill="none" d="M4 123L54 93M156 123L106 93"/>
            <rect x="104" y="96" width="40" height="16" fill="#b42221" transform="rotate(-12 124 104)"/>
          </g>
        </svg>
        <b>Vessel ownership register</b>
        <ol><li>Sovereign Immunity</li></ol>
        <button hidden type="button" data-dig>Look up owner →</button>
      </div>
      <h3>Watch the crossing</h3>
      ${clip}
      <p class="gaz-caption">A rare sighting of a vehicle that’s actually registered to its driver.</p>
    </section>
    ${story}
  </div>
  <aside class="gaz-wire"><b>News in brief</b>
    <p><strong>At the hairpin</strong> Investigators have located the Shell Company. It’s a giant shell. A spokesperson said they had been completely transparent about this.</p>
    <p><strong>In the channel</strong> After a kart narrowly missed a boat, the city put up a Falling Billionaires sign. The boat is expected to recover.</p>
    <p><strong>On the seastead</strong> The nation founded Tuesday now has nine people. On Wednesday, eight of them launched podcasts about how to fix the country.</p>
  </aside>
  <section class="gaz-sport" id="guide">
    <h2>Sports <span>How to jump three yachts</span></h2>
    <div><div>${map}</div>${notes}</div>
  </section>
  <div class="gaz-back">
    <div>${poster}<b>Download the front-page souvenir ↑</b></div>
    <aside><h2>Classifieds</h2>
      <p><b>Lost •</b> One laptop containing the passenger manifest. Reward offered for its continued absence.</p>
      <p><b>For rent •</b> Oceanfront P.O. box. Quiet building. Just 4,000 companies.</p>
      <p><b>Correction •</b> Yesterday’s editorial claimed nobody was above the law. The editor regrets the altitude error.</p>
      <small>*The newspaper has since relocated. There is no tax.</small>
    </aside>
  </div>
</div>${next}`;

const peak = ({ flyby, route, map, notes, story, clip, poster, next }) => `
<div class="forum">
  <div class="forum-opener">
    <div class="forum-wordmark"><b>World<br>Economic<br>Ski Forum</b><span>Annual meeting<br>Delegate program</span></div>
    <h1>Davos <br>Circuit<span>.</span></h1>
    <div class="forum-air">${flyby}</div>
    <svg class="forum-mountain" aria-hidden="true" viewBox="0 0 900 210" preserveAspectRatio="none">
      <path fill="#b9eaff" d="M0 210L240 93L320 140L541 5L720 134L826 69L900 109V210Z"/>
      <path fill="#72b4ef" d="M541 5L576 118L631 101L720 134ZM240 93L216 178L320 140ZM826 69L840 140L900 109Z"/>
      <path fill="#eef9ff" d="M0 210L270 157L352 186L418 111L514 190L590 152L703 176L900 103V210Z"/>
      <g fill="none" stroke="#fc4936" stroke-width="4"><path d="M141 188L330 89L513 55"/><path d="M330 89V180M314 91H346M217 148V166M434 69V88"/></g>
      <g fill="#fc4936"><rect x="200" y="163" width="34" height="24" rx="6"/><rect x="417" y="85" width="34" height="24" rx="6"/></g>
    </svg>
    <div class="forum-theme"><h2>Making the future accessible to everyone on this list.</h2>${route}</div>
  </div>
  <div class="forum-strip"><b>70 m summit</b><b>2 switchbacks</b><b>1% attendance</b></div>
  <section class="forum-session">
    <div><span class="forum-label">Closed session / 09.30</span>
      <h2>Should the public have a say?</h2>
      <p>Join us for a frank exchange of views between the people who own the platforms and the people who own the people who own the platforms.</p>
      <div class="forum-vote" hidden><b>Cast your advisory vote</b>
        <div><button type="button">Yes</button><button type="button">No</button><button type="button">I’m a sponsor</button></div>
        <output aria-live="polite">Your voice matters. Voting weights vary.</output>
      </div>
      <h3>The descent, in full</h3>
      ${clip}<p>Our first measurable example of wealth moving downhill.</p>
    </div>
    ${story}
  </section>
  <section class="forum-results">
    <div>
      <span class="forum-label">Great Reset / ski jump results</span>
      <h2>It was a perfect ten. Million.</h2>
      <div class="forum-scores" aria-label="Judges’ scores">
        <div>Form<b>9.8</b></div><div>Landing<b>9.9</b></div><div>Donation<b>$10M</b></div>
      </div>
      <p>The gold medal goes to the family office. The skier has been tagged in the photo.</p>
    </div>
    <div class="forum-field">
      <h3>On your way to the next panel</h3>
      <p><b>Promenade.</b> AI House used to be Crypto House. Crypto House used to be a bakery. At least the bakery could explain what it did.</p>
      <p><b>Switchbacks.</b> The $400 fondue comes without cheese. This year we’re experimenting with a subscription to the fork.</p>
      <p><b>West descent.</b> The carbon offset forest covers part of one jet. For the rest, please plant Switzerland.</p>
    </div>
  </section>
  <section class="forum-piste" id="guide">
    <div><span class="forum-label">Field excursion / 15.00</span><h2>How to race Davos</h2>${notes}</div>
    <div>${map}<small>Course access is included with your lanyard.</small></div>
  </section>
  <div class="forum-foot">
    ${poster}
    <div><span class="forum-label">Closing communiqué</span><h2>We have agreed to agree again next year.</h2>
      <p>Download your summit poster. Please return the town on your way out.</p></div>
  </div>
</div>${next}`;

const sun = Array.from({length: 36}, (_, i) => `<path d="M0 -84l-5 -10 5 -${i % 2 ? 10 : 24} 5 ${i % 2 ? 10 : 24}Z" transform="rotate(${10 * i})"/>`).join('');
const dust = ({ flyby, route, map, notes, story, clip, poster, next }) => `
<div class="playa">
  <div class="playa-poster">
    <div class="playa-promoter">✴ Camp Disrupt presents ✴</div>
    <h1>Burning Circuit</h1>
    <div class="playa-box">
      <div class="playa-stage">${flyby}</div>
      <div class="playa-flyer">
        <svg class="playa-sun" viewBox="-120 -120 240 240" aria-hidden="true">
          <g fill="#ffcb49">${sun}<circle r="80"/></g>
          <circle r="71" fill="#ff6153"/><circle r="63" fill="#311334"/>
          <path fill="#ffb039" d="M0 54C-41 53 -54 15 -32 -19Q-32 0 -17 5C-28 -18 -4 -26 -6 -56C23 -37 35 -11 21 4Q35 -3 36 -18C53 20 38 54 0 54"/>
          <path fill="#fc465c" d="M-2 48Q-29 38 -14 8L-5 19Q7 5 0 -15Q43 40 -2 48"/>
          <path fill="#fff0c4" d="M-11 44L2 25L12 44Q0 51 -11 44"/>
        </svg>
        <b>No money.<br>No phones.<br>No refunds.</b>
        ${route}
      </div>
    </div>
    <div class="playa-headliners">
      <span>One night only • Main stage</span>
      <h2>DJ Generational Wealth</h2>
      <b>Rage Against the Cap Table ✸ The Trustafarians</b>
      <p>Featuring a 40-minute sound bath by the guy who fired your entire team over Zoom.</p>
    </div>
  </div>
  <div class="playa-pass">
    <div><b>Radical self-reliance</b><p>How many people are coming to help you be alone?</p></div>
    <div class="playa-party" hidden><button type="button" aria-label="Remove a guest">−</button><b>1</b><button type="button" aria-label="Add a guest">+</button></div>
    <output aria-live="polite">One assistant. Just you and the universe and whoever manages your calendar.</output>
  </div>
  <div class="playa-camp">
    ${story}
    <div>
      <div class="playa-watch"><h2>Live from the dust</h2>${clip}
      <p>Watch three men with a combined net worth of several countries try to fit through a hoop.</p></div>
      <aside><img src="/assets/boards/burning-circuit/ad-4.webp" alt="Art Car Valet" loading="lazy" width="1024" height="512">
      <h3>Lost your art car?</h3><p>Text a description to the valet. “A giant metal octopus that breathes fire” narrows it down to nine.</p></aside>
    </div>
  </div>
  <section class="playa-market">
    <div>
      <h2>Meanwhile, at camp</h2>
      <p><b>Digital Detox</b> • The Wi-Fi password is NAMASTE123. This year, the camp is offering two silent retreats and a live stream of both.</p>
      <p><b>Under the boardwalk</b> • The spiritual journey ends with a term sheet. You found yourself. You still own 14%.</p>
      <p><b>At the effigy</b> • Watch the fire climb higher each lap. By the time the Man fully vests, he’s already burned through the entire fund.</p>
    </div>
    <div class="playa-reader" hidden>
      <span>Gift economy • Card only</span>
      <h3>Add a tip?</h3>
      <p>Your gift • $4,000</p>
      <div><button type="button">20%</button><button type="button">25%</button><button type="button">30%</button></div>
      <button type="button">No tip</button>
      <output aria-live="polite">It’s just going to ask you a quick question.</output>
    </div>
  </section>
  <section class="playa-tour" id="guide">
    <h2>Follow the fire</h2>
    <div>${map}${notes}</div>
  </section>
  <div class="playa-bootleg"><div><span>Merch tent</span><h2>Steal this poster</h2><p>Leave no trace. The private jet will come back for the second refrigerator.</p></div>${poster}</div>
</div>${next}`;

const mars = ({ flyby, route, map, notes, story, clip, poster, next }) => `
<div class="habitat">
  <div class="hab-head">
    <span><svg viewBox="0 0 62 54" aria-hidden="true"><path fill="currentColor" d="M0 27L31 1L62 27H54V52H37V33H25V52H8V27Z"/><circle cx="31" cy="20" r="6" fill="white"/></svg>Crater<span>Realty</span></span>
    <span>Earth <b>›</b> Farther out <b>›</b> Much farther out</span>
  </div>
  <div class="hab-listing">
    <div class="hab-tour">${flyby}</div>
    <div class="hab-price">
      <div class="hab-status">For sale by founder</div>
      <h1>Mars Colony</h1>
      <strong>$49,999</strong><p>1 bed • 1 bath • 0 atmosphere</p>
      <p>1 Launchpad Lane, Crater View</p>
      ${route}
      <a href="#interior">See floor plan ↓</a>
    </div>
  </div>
  <div class="hab-deal">
    <section>
      <h2>What you’ll love</h2>
      <p>Finally, a starter home within reach. All it took was leaving the planet where your job, your family, and the entire concept of lunch are located.</p>
      <p>Sun-drenched open floor plan. Recently opened further by a small meteor. The previous owner is highly motivated to sell and would also appreciate a ride.</p>
      <div class="hab-floor" id="interior">
        <svg viewBox="0 0 400 245" role="img" aria-label="Floor plan with one bedroom, airlock, bathroom, and a meteor hole in the living room">
          <g stroke="#163f42" stroke-width="6" fill="#e0efeb"><path d="M12 12H388V230H12Z"/><path d="M247 12V230M12 148H115V230M247 151H388"/></g>
          <g stroke="#e0efeb" stroke-width="9"><path d="M247 89V124M247 182V211M115 176V206M12 175V209"/></g>
          <g stroke="#498985" fill="none" stroke-width="2"><path d="M247 124H281A34 34 0 0 0 247 90M115 176H83A32 32 0 0 0 115 208M247 211H278A31 31 0 0 0 247 180"/>
          <rect x="302" y="22" width="70" height="66" rx="4"/><rect x="312" y="26" width="50" height="14" rx="6"/><path d="M302 47H372"/>
          <rect x="332" y="159" width="46" height="20" rx="9"/><path d="M29 32H86V54H49V107H29Z"/></g>
          <path fill="#b64b35" d="M166 21L177 41L211 35L201 55L226 78L190 74L171 98L165 73L134 82L148 60L120 40L151 45Z"/>
          <g fill="#163f42" font-family="Fredoka, sans-serif" font-weight="600" font-size="17" text-anchor="middle">
            <text x="171" y="61" fill="white">Hole</text><text x="128" y="127">Open living</text><text x="62" y="197">Airlock</text><text x="315" y="121">Bedroom</text><text x="332" y="208">Bath</text><text x="179" y="194">Kitchen</text>
          </g>
        </svg>
        <div><b>Floor plan</b><p>Skylight included. Glass negotiable.</p></div>
      </div>
      <h2>Video tour</h2>${clip}
    </section>
    <aside>
      <div class="hab-total" hidden>
        <h2>Move-in estimate</h2><p>Choose your upgrades</p>
        <label><input type="checkbox" value="50000000">Flight to property <b>$50M</b></label>
        <label><input type="checkbox" value="12000">Front door <b>$12,000</b></label>
        <label><input type="checkbox" value="9.99">First month of air <b>$9.99</b></label>
        <div>Due at closing <output aria-live="polite">$49,999</output></div>
        <p class="hab-advice">Great choice for remote work. Very remote.</p>
      </div>
      <div class="hab-realtor"><img loading="lazy" width="120" height="120" alt="" src="/assets/portraits/elon.webp">
        <div><b>Your listing agent</b><p>Also the builder, inspector, and sole member of the appeals board.</p></div></div>
    </aside>
  </div>
  <section class="hab-facts">
    <h2>Neighborhood reviews</h2>
    <div>
      <article><b>★★★★★</b><h3>“Fully terraformed.”</h3><p>Colony founder • Verified for $8</p>
        <details><summary>Readers added context</summary><p>No.</p></details>
      </article>
      <article><b>★☆☆☆☆</b><h3>“Got a window seat.”</h3><p>Biodome resident • View limit reached</p>
        <details><summary>Read full review</summary><p>After ten sunsets I had to subscribe to see Mars. I live on Mars.</p></details>
      </article>
      <article><b>★★☆☆☆</b><h3>“Air works.”</h3><p>Launchpad neighbor • Basic plan</p>
        <details><summary>Read full review</summary><p>It’s $9.99 a month, but I wish I’d paid $19.99 to breathe without ads. Every fourth breath is a podcast about longevity.</p></details>
      </article>
    </div>
  </section>
  <div class="hab-area">
    <div id="guide"><h2>Getting around Mars</h2>${map}${notes}</div>
    ${story}
  </div>
  <div class="hab-save">${poster}<div><h2>Save this listing</h2><p>Send the poster to your landlord. Let them know you have options.</p></div></div>
</div>${next}`;

export function resorts(ctx) {
  return ({ 'international-waters': port, davos: peak, 'burning-circuit': dust, 'mars-colony': mars })[ctx.t.id](ctx);
}
