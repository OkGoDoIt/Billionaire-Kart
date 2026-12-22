// Four institutions that have kindly agreed to let us race on the premises.
const tab = (key, text) => `<button type="button" data-action="${key}" hidden>${text}</button>`;

// A rug with a real pull tab. Unlike the founders, the visitor can put it back.
const rug = `<div class="rug">
<h3>Audit the smart contract</h3>
<svg viewBox="0 0 520 225" aria-hidden="true">
<defs><pattern id="weave" width="38" height="38" patternUnits="userSpaceOnUse"><path d="M19 2 36 19 19 36 2 19Z" fill="#5c163d" stroke="#fbc551" stroke-width="4"/><circle cx="19" cy="19" r="4" fill="#ff6871"/></pattern></defs>
<path fill="#0b86ae" d="M0 171Q32 151 64 171T128 171T192 171T256 171T320 171T384 171T448 171T520 171V230H0Z"/>
<g class="liquidated" transform="translate(260 88) rotate(-9)">
<rect x="-180" y="-44" width="360" height="88" fill="none" stroke="#ff7687" stroke-width="7"/>
<text fill="#ff7687" text-anchor="middle" font-family="monospace" font-size="51" font-weight="bold" y="17">LIQUIDATED</text></g>
<g class="puller">
<path d="M11 109v66M317 109v66" stroke="#ffe5ab" stroke-dasharray="5 3" stroke-width="20"/>
<rect x="20" y="106" width="290" height="72" fill="#cc2649" stroke="#ffc95b" stroke-width="5"/>
<rect x="33" y="114" width="264" height="54" fill="url(#weave)"/>
<path d="M311 143Q363 158 376 110" stroke="#ffcf8b" stroke-width="4" fill="none"/>
<path d="M361 97h157l-42 40H377Z" fill="#eee"/><path d="M387 88l10-27h45l32 27Z" fill="#67dbfd"/><path d="M410 60V32h40l-13 10 13 12h-40" fill="#ff5668"/>
</g>
<g class="bagholder">
<circle cx="120" cy="62" r="39" fill="#e88627" stroke="#ffd540" stroke-width="6"/>
<text x="120" y="76" font-size="41" fill="#fff7c6" text-anchor="middle" font-weight="bold">$</text>
<path d="M120 6V0m-45 22L65 11m96 11 9-11" stroke="#ffde57" stroke-width="5"/>
</g></svg>
${tab('rug','Pull the rug')}<p role="status">The contract is between a rug and a speedboat.</p></div>`;

function exchange(ctx) {
  const { t, story, map, notes, clip, route, poster } = ctx;
  const prices = [270,242,260,230,178,212,183,191,158,122,148,109,79,88,48,137,111,235,201,219,254,234,251,267,249,280,278,290,288,292];
  const candles = prices.slice(1).map((p,i) => {
    const prev = prices[i], x = 21 + i * 20;
    return `<g stroke="${p < prev ? '#42f9b8' : '#ff526d'}"><path d="M${x} ${prev}V${p}" stroke-width="13"/><path d="M${x} ${Math.min(p,prev)-14}V${Math.max(p,prev)+13}" stroke-width="2"/></g>`;
  }).join('');
  return `<div class="cove">
<header><img src="/assets/tracks/crypto-cove/mint.webp" alt="" width="72" height="72"><div><h1>${t.name}</h1><span>SPOT · $COVE</span></div>${route}</header>
<div class="tape-feed"><b>● &nbsp;Markets open</b><span>$COVE <em>−99%</em></span><span>$YACHT <b>+1</b></span><span>$RUG <em>pulled</em></span><span>$CEO &nbsp; last seen typing…</span></div>
<div class="markets">
<section class="token"><h2>Proof of reserves</h2>${ctx.flyby}<p>One inflatable dog. An independent auditor kicked it twice and confirmed it was full of something.</p><p class="offline">Auditor’s disclosure · I’m his cousin.</p></section>
<section class="candles">
<div class="lockup"><h2>You bought here.</h2>${tab('flip','Fix the chart ↻')}</div>
<svg viewBox="0 0 610 345" aria-hidden="true">
<defs><pattern id="ticks" width="60" height="46" patternUnits="userSpaceOnUse"><path d="M60 0H0V46" stroke="#1b3c4b" stroke-width="2" fill="none"/></pattern></defs>
<rect width="610" height="310" fill="url(#ticks)"/>
<g class="red-day">${candles}
<g stroke="#ffdf59" stroke-width="4" fill="none"><path d="M140 24H255L285 46m-17-1 17 1-6-16"/></g>
<g fill="#ffdf59"><text x="10" y="33">Your buy</text><circle cx="301" cy="48" r="9"/></g>
<g transform="translate(460 83)" fill="#d0fff1"><path d="M0 33h128l-21 21H16zm22-6 9-16h55l24 16zm21-22V-8h24V5z"/><path d="M0 62q16-9 32 0t32 0t32 0t32 0" stroke="#44f9b8" stroke-width="4" fill="none"/></g>
<text x="407" y="62" fill="#44f9b8">Founders sold</text>
<g fill="#a9c1cc"><text x="5" y="339">9:30 a.m.</text><text x="475" y="339">9:31 a.m.</text></g></g></svg>
<p role="status">It took twelve engineers to build this exchange. It took one teenager with a ring light to empty it.</p>
<div class="orderbook"><h3>Trade history</h3><div>09:30:00 <b>BUY</b><span>Founders’ group chat</span></div><div>09:30:04 <b>BUY</b><span>People who call you “fam”</span></div><div>09:30:12 <em>SELL</em><span>Everyone who called you “fam”</span></div><div>09:30:13 <b>BUY</b><span>You</span></div></div>
</section>
${story}
<section class="piercam"><h2>Pier cam <small>• REPLAY</small></h2>${clip}<p>Watch the price chart in the bay. Our rocket makes it all the way to the moon if you keep the moon underwater.</p>${rug}</section>

<section class="exit"><h2>Exit strategy</h2>${map}<p>Three ways to get out before the Discord becomes read-only.</p></section>
<div class="trade-tips">${notes}</div>
<section class="wallet"><h2>Claim your NFT</h2><p>It’s a JPEG. We’ve removed the middleman, the gas fee, and the part where you pretend it’s a community.</p><strong>Save it →</strong></section>${poster}
</div></div>`;
}

const hearing = `<div class="public-comment">
<svg viewBox="0 0 264 190" aria-hidden="true">
<g transform="rotate(-8 132 128)"><path d="M132 80V156" stroke="#805635" stroke-width="12"/>
<path fill="#fff4bd" stroke="#744427" stroke-width="3" d="M46 10H218V94H46Z"/>
<text font-size="25" font-weight="700" text-anchor="middle" fill="#462318"><tspan x="132" y="44">LET THAT</tspan><tspan x="132" y="76">SINK IN</tspan></text></g>
<path d="M11 184v-67l42 21q42-43 126-5l14 21q-33 38-141 13Z" stroke="#073957" stroke-width="5" fill="#3acdb8"/>
<path d="M75 146 105 161 110 133Z" fill="#148b91"/><circle cx="156" cy="135" r="17" fill="white" stroke="#123345" stroke-width="4"/><circle cx="162" cy="129" r="7" fill="#123345"/>
<path d="M165 150q8 11 25 4" stroke="#123345" stroke-width="4" fill="none"/>
<circle cx="217" cy="130" r="8" fill="#99d9eb"/><circle cx="237" cy="105" r="12" fill="#99d9eb"/>
</svg><div><h2>Public comment</h2>
<p><b>Resident, age 3, formerly of the reservoir</b></p>
<p>“At the last meeting you promised to put us in the cloud. I thought that meant rain.”</p>
${tab('comment','Read the district’s reply')}<p role="status"></p></div></div>`;

function water(ctx) {
  const { t, story, map, notes, clip, route, poster } = ctx;
  const pine = (x,y,s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 0l-17 33h9l-15 26h18v15H5V59h18L8 33h9Z"/>`;
  return `<div class="district">
<header><div class="utility"><svg viewBox="0 0 80 86" aria-hidden="true"><path d="M40 0Q7 34 7 52a33 33 0 0 0 66 0Q73 34 40 0Z" fill="#0884a3"/><path d="M12 52Q26 40 40 52T68 52M17 64Q28 54 40 64T63 64" stroke="white" stroke-width="5" fill="none"/></svg>
<b>Valley Water<br>District</b></div><div class="due">Balance due<strong>$0.00</strong><span>Corporate rate</span></div></header>
<div class="customer"><div><span>Water service statement · Account 000000009</span><h1>${t.name}</h1><p>Training Hall 9, DeepThirst Campus</p></div>${route}</div>
<div class="district-pair"><div>${ctx.flyby}<small>Parcel 09 · Before</small></div><div class="basin">
<div class="usage"><b>Lake remaining</b><strong>100%</strong></div>
<svg viewBox="0 0 900 282" role="img" aria-label="The reservoir below Training Hall 9. Summarizing the bill draws down the water.">
<defs><clipPath id="dam"><path d="M55 129H810L633 260H235Z"/></clipPath></defs>
<path fill="#cef1fa" d="M0 0h900v282H0z"/><circle cx="300" cy="63" r="41" fill="#ffce56"/>
<path fill="#91c6d4" d="M0 75 120 10 241 101 413 22 538 100 694 31 900 76V259H0Z"/>
<path fill="#408293" d="M0 85 119 42 330 119 429 66 578 101 687 53 900 81V246H0Z"/>
<g fill="#175463">${[0,40,72,110,166,204,275,316,370,420,836,870,896].map((x,i)=>pine(x,[29,53,70,47][i%4],1.1)).join('')}</g>
<path fill="#86c68a" d="M0 122H900V282H0Z"/>
<path fill="#fff" d="M492 57h283v76H492z"/><path fill="#0a5672" d="M492 57l22-19h268l26 19H492Zm283 0h33v76h-33Z"/>
<path d="M511 75H754" stroke="#a6cdd8" stroke-width="14" stroke-dasharray="16 6"/>
<text x="509" y="117" font-family="Arial,sans-serif" font-size="26" font-weight="bold" fill="#014764">TRAINING HALL 9</text>
<g clip-path="url(#dam)"><path fill="#cfa66a" d="M0 129H900V282H0Z"/>
<path fill="none" stroke="#8a673d" stroke-width="4" d="m346 263 34-52-38-24m38 24 75-23 23-53m-23 53 40 27 4 48m-4-48 64-4 60-50m-60 50 61 55"/>
<g class="reservoir"><rect x="40" y="129" width="800" height="140" fill="#0984b5"/><path d="M150 168h194m-24 29h115m-151 34h63m177 7h24m-97-71h117" stroke="#92e4ec" stroke-width="6" stroke-linecap="round"/></g></g>
<path d="M753 124v47q0 13-14 13H615v53" stroke="#073957" stroke-width="27" fill="none"/><path d="M749 124v47q0 9-10 9H612v57" stroke="#86ecff" stroke-width="8" fill="none"/>
<path d="M0 267H900V282H0Z" fill="#30785a"/>
</svg><small>Water level · Current billing cycle</small>
</div></div>
<div class="statement">${story}
<aside><h2>Charges this cycle</h2><dl><div><dt>Reservoir, entire</dt><dd>$4,000,000</dd></div><div><dt>Jobs created</dt><dd>4</dd></div><div><dt>Job creation credit</dt><dd>−$4,000,000</dd></div></dl>
<p>All four new jobs are in the department that counts jobs created.</p>
<p><b>Why is my water brown?</b><br>The lake is now a road. You’re looking at the road.</p>
<div class="citizen"><h3>Conservation champion</h3><p>Congratulations to Mrs. Flores, who saved 14 gallons by collecting rainwater. We’ve sent her a certificate. Unfortunately, generating the illustration put her back in the red.</p></div></aside></div>
${hearing}
<div class="field"><h2>Inspection report</h2><p>A kart can now cross the reservoir. Our engineers have marked three points of interest.</p>
<div class="survey"><div>${map}${clip}<small>Exhibit A · Onboard footage</small></div>${notes}</div></div>
<div class="stub"><div><h2>Keep this part</h2><p>Download a souvenir of the lake. Select “landscape” if your printer asks what it used to be.</p></div>${poster}</div>
</div>`;
}

const neon = `<div class="repair">
<svg viewBox="0 0 455 146" aria-hidden="true">
<rect x="3" y="4" width="449" height="82" rx="11" fill="#160f1d" stroke="#6b4161" stroke-width="5"/>
<g font-family="monospace" font-weight="700" font-size="43" fill="#ff97dc">
<text x="19" y="60" textLength="337" lengthAdjust="spacingAndGlyphs">DO WHAT YOU L</text><text x="387" y="60">VE</text></g>
<path d="M372 29v36" stroke="#fc89d2" stroke-width="27" opacity=".1"/>
<ellipse cx="372" cy="45" rx="12" ry="16" fill="none" stroke="#805375" stroke-width="4" stroke-dasharray="3 4"/>
<ellipse class="loose" cx="372" cy="45" rx="11" ry="15" fill="none" stroke="#ff8cce" stroke-width="6"/>
</svg>
<small>Open ticket #404 · Cubicle floor</small><h2>Missing an O</h2>
<p>We found it on the carpet. Could someone with a stepladder and a vested interest in the company come by?</p>
${tab('repair','Put it back')}<p role="status"></p></div>`;

function intranet(ctx) {
  const { t, story, map, notes, clip, route, poster, flyby } = ctx;
  const bars = Array.from({length:34},(_,i)=>`<rect x="${i*5+5}" width="${[1,4,3,2,1,3,2][i%7]}" height="25"/>`).join('');
  return `<div class="workspace">
<header><span class="wordmark">we<span>worked.</span></span><p>Company directory &nbsp; / &nbsp; 1 active user</p>${route}</header>
<div class="staff">
<aside>
<div class="credential"><div class="cord"></div>
<img src="/assets/portraits/holmes.webp" alt="Your driver badge" width="156" height="156">
<strong>Guest founder</strong><span>Temporary • Since 2019</span>
<svg viewBox="0 0 180 29" aria-hidden="true">${bars}</svg>
<small>WW 0000 0001</small></div>
<div class="swipe">${tab('badge','Badge in')}<p role="status">0 of 3 office days</p><div aria-hidden="true"><i></i><i></i><i></i></div></div>
</aside>
<div class="dispatch"><h1>${t.name}</h1><p>Welcome back. Sorry about the smell. The kombucha tap has been running since the last round of funding.</p>
${flyby}<div class="reactions"><b>Cubicle camera</b><span>Last seen · Just now</span></div></div>
<section class="rooms"><h2>Room finder</h2><div><b>Think Big</b><small>Seats 1</small><p>Occupied by a man on speakerphone asking if you can hear him.</p></div>
<div><b>Quiet Room</b><small>Seats 4</small><p>Booked for a podcast about the importance of quiet.</p></div>
<div><b>Alignment</b><small>Seats 12</small><p>Eleven laptops on mute. One laptop making that noise.</p></div></section>
<div class="inbox-feed">${story}<div class="reply-all"><b>↳ Reply all · 8:04 a.m.</b><p>Does this apply to contractors?</p><b>↳ Reply all · 8:05 a.m.</b><p>Please stop replying all.</p><b>↳ Reply all · 8:06 a.m.</b><p>Agreed.</p></div></div>
<section class="huddle"><h2>Mandatory fun</h2><p>Join our first annual indoor Grand Prix. Helmets are in the kitchen next to the one clean fork.</p>
${clip}<h3>Event flyer</h3>${poster}<p>Please print and hang by the elevator. The printer is in a different building now.</p>${neon}</section>
<section class="facilities"><div><h2>Getting around</h2><span>Facilities • Updated after the incident</span>${map}</div>${notes}</section>
</div></div>`;
}

const snail = `<section class="time-trial"><div><b>Casino Station • Exhibition race</b><h2>Can we beat the snail?</h2>
${tab('snail','Start time trial')}<p role="status">Both competitors have had a full charge and a small piece of lettuce.</p></div>
<svg viewBox="0 0 550 213" aria-hidden="true">
<defs><pattern id="finish" patternUnits="userSpaceOnUse" width="20" height="20"><rect width="20" height="20" fill="white"/><path d="M0 0h10v10H0ZM10 10h10v10H10Z" fill="#152047"/></pattern></defs>
<rect width="550" height="213" fill="#142433"/><path d="M10 107H539" stroke="#687e9b" stroke-dasharray="21 14" stroke-width="4"/>
<rect x="440" width="40" height="213" fill="url(#finish)"/>
<g class="slow"><path d="M10 54h23l22-26h61l32 26v25H10Z" fill="#a4c2d5"/><path d="M46 52 63 33h48l23 19Z" fill="#153456"/><circle cx="40" cy="80" r="13"/><circle cx="116" cy="80" r="13"/><path d="M147 58h-14" stroke="#ffce46" stroke-width="8"/></g>
<g class="fast">
<path d="M15 191Q25 171 85 174L116 150Q145 146 134 181Q121 201 15 191Z" fill="#b7f461"/>
<circle cx="64" cy="156" r="32" fill="#ff773a" stroke="#ffb048" stroke-width="5"/>
<path d="M55 179Q24 149 60 137C94 130 91 175 67 165Q55 162 66 151" stroke="#9e3721" stroke-width="6" fill="none"/>
<path d="M116 163 107 134M126 164 139 132" stroke="#b7f461" stroke-width="7"/>
<circle cx="107" cy="134" r="11" fill="white"/><circle cx="139" cy="132" r="11" fill="white"/>
<circle cx="112" cy="134" r="5"/><circle cx="144" cy="132" r="5"/>
</g></svg></section>`;

function transit(ctx) {
  const { t, story, map, notes, clip, route, poster, flyby } = ctx;
  return `<div class="tube">
<header><span>GP</span><div><h1>${t.name}</h1><p>Local service via Casino Station</p></div>${route}</header>
<div class="bulletin"><b>Service alert</b><span>Robotaxi stopped at Casino Station. It’s waiting for the other robotaxi to wave it through.</span></div>
<div class="tunnel-pair"><section class="platform">${flyby}
<div class="led"><span>Next departure</span><b>2 min</b></div>
<p>“2 min” is the name of the train. We have no idea where it is.</p></section>
<section class="schedule"><h2>Get there eventually.</h2>
<svg viewBox="0 0 490 245" aria-label="Schematic of the dig, casino, ring, and portal stops. The express skips the dig on the last lap." role="img">
<path d="M34 59H450V194H34Z" fill="none" stroke="#c2bdab" stroke-width="2" stroke-dasharray="6 5"/>
<path class="local" d="M64 59H164L252 147H422" stroke="#025bb6" fill="none" stroke-width="17"/>
<path d="M64 59H259L333 147H422" stroke="#db4300" stroke-width="14" fill="none" class="through"/>
<g fill="white" stroke="black" stroke-width="5"><circle cx="64" cy="59" r="13"/><circle cx="252" cy="147" r="13"/><circle cx="333" cy="147" r="13"/><circle cx="422" cy="147" r="13"/></g>
<g fill="#10181b" font-size="21" font-weight="700"><text x="30" y="33">Portal</text><text x="226" y="189">Dig</text><text x="300" y="189">Casino</text><text x="395" y="189">Ring</text></g>
<text class="cement" x="210" y="34" fill="#a63300" font-size="19" font-weight="bold">Wet cement</text>
<g transform="translate(23 211)" font-weight="bold" font-size="20"><circle cx="11" cy="11" r="10" fill="#025bb6"/><text x="31" y="18">Local</text><circle cx="170" cy="11" r="10" fill="#db4300"/><text x="191" y="18">Express • Final lap</text></g>
</svg>
${tab('express','Skip the dig')}<p role="status">The local makes every stop. Sometimes between stops.</p></section></div>
<div class="stations"><div><h2>Where to turn</h2>${notes}</div>
<aside><h3>Actual route</h3>${map}<p>Yes, it really does take you back to where you started.</p></aside></div>
${snail}
<div class="news"><div class="news-video"><h2>Mind the funding gap.</h2>${clip}<div class="platform-ad"><b>Own a home just steps from the station.</b><p>Step one. Find out which exhibit bay has the “Affordable Housing” sign. Step two. Assemble the house.</p><small>Vacuum sold separately.</small></div></div>${story}</div>
<div class="pass-ticket"><div><small>Adult • One way • No transfers</small><h2>Proof of delay</h2><p>Save this poster and show it to your boss. We’ll take the blame for Monday. Tuesday is on you.</p></div>${poster}</div>
</div>`;
}

export function business(ctx) {
  return {exchange, bill: water, memo: intranet, transit}[ctx.c.type](ctx) + ctx.next;
}
