/* The roster's words in the App Store edition: the same racers under altered names, with no real person, company, or
   product named (docs/native/app-store-edition.md). Change src/content/racer-words.js and this file together.

   Every word of the roster, kept apart from the numbers in racers.js that decide a race: a change here is not a new race
   version, and an edition of the game (editions/, docs/native/app-store-edition.md) replaces this file whole.
   Parody caricatures of public figures: every line here is a joke, not a statement of fact. Each racer has a title, a
   quote, a short description of how they drive (bio), and things they shout (barks): hit when something lands on them,
   boost when they boost, taunt when they land something on you, pass when they overtake you, win and lose at the flag.
   `special.text` is what the racer card says, written for the player: one special per racer, and it applies to whoever
   drives them, you or a rival. The numbers behind it are in racers.js. */
export const WORDS = {
  elon: {
    name: 'Melon', title: 'Rocket Man',
    quote: 'Funding secured. Also, this is a rocket now.',
    bio: 'Fastest thing on the grid in a straight line. Cornering ships next year, like the robotaxis, the robots, and Mars.',
    barks: {
      hit: ['My other kart is on Mars!', 'That dent cost $44 billion!'],
      boost: ['To Mars!', 'Drives itself. Supervised.'],
      taunt: ['Concerning.', 'Looking into it.', 'You’re fired. Everyone is fired.'],
      pass: ['Autopilot engaged!', 'I renamed this lane. Twice.'],
      win: 'Mars is mine. Obviously.', lose: 'The simulation is rigged.',
    },
    special: { name: 'Launch Window', text: 'His launches are strangely forgiving — he gets away with starts that would stall anyone else. Nobody can explain it. Least of all him.' },
  },
  sam: {
    name: 'Slam', title: 'The Optimist',
    quote: 'AGI by Tuesday. Podium by Friday.',
    bio: 'Off the line before anyone has read the term sheet. Top speed is coming in a few thousand days.',
    barks: {
      hit: ['That was not aligned!', 'I feel the AGI… leaving.'],
      boost: ['Scaling laws say I win!', 'Exponential!', 'Grand slam mode!'],
      taunt: ['That was aligned. With me.', 'The board cannot stop me. I checked.'],
      pass: ['Scaling past you!', 'I am being consistently candid: bye.'],
      win: 'The board has approved this victory.', lose: 'We will ship a fix next week.',
    },
    special: { name: 'Scaling Laws', text: 'Every drift boost you land charges the next 5% faster, up to 25%. A hit resets the curve.' },
  },
  zuck: {
    name: 'Zuckerborg', title: 'Mostly Human',
    quote: 'I was human once. The grip proves nothing.',
    bio: 'Sticks to the road like a growth metric. Spent $70 billion on legs. Blinks once per lap, on schedule.',
    barks: {
      hit: ['Human reflexes… not installed.', 'Metaverse, render my revenge!'],
      boost: ['Legs update installed!', 'Smoking these meats!', 'It’s a rebrand, baby!'],
      taunt: ['Move fast and break you.', 'You agreed to this. Page ninety.'],
      pass: ['Pivoting past you!', 'I was a kart racer the whole time.'],
      win: 'Barbecue sauce for everyone.', lose: 'I will buy the winner.',
    },
    special: { name: 'Platform Bulk', text: 'You shove rivals aside in a collision, but that data profile makes you a bigger target.' },
  },
  bezos: {
    name: 'Besos', title: 'Prime Mover',
    quote: 'Your overtake arrives tomorrow. Mine is today.',
    bio: 'Heavy, fast, and very hard to shove. Accelerates like two-day shipping. Thanks you for paying for it.',
    barks: {
      hit: ['That package was fragile!', 'Customer obsession, my foot.', 'One-third of my pit crew is gone!'],
      boost: ['Same-day shipping!', 'It is still Day One!'],
      taunt: ['Your margin is my opportunity.', 'No brakes. That’s how you win.'],
      pass: ['Free one-lap delivery!', 'Thank you. You paid for all this.'],
      win: 'Delivered. On time. You’re welcome.', lose: 'Returning this result.',
    },
    special: { name: 'Rush Delivery', text: 'Your orange drift boost arrives early, but the package is smaller.' },
  },
  jensen: {
    name: 'Jetsen', title: 'Leather Jacket',
    quote: 'The board has questions. My tailor has questions. The jacket stays on.',
    bio: 'Good at everything, sold out everywhere, and priced accordingly. Drives a graphics card with the fans on full.',
    barks: {
      hit: ['Leather scuffed!', 'That was not accelerated.'],
      boost: ['GPU GO BRRR!', 'All cores engaged!', 'The more you race, the more you save!'],
      taunt: ['Sold out. Like your chances.', 'That one cost $40,000. You’re welcome.'],
      pass: ['Moore’s Law is dead. So is your lead.', 'The more you crash, the more I save!'],
      win: 'Jacket number 34 of 40, if you’re counting.', lose: 'Supply constrained.',
    },
    special: { name: 'The Jacket Stays On', text: 'Orange drift boosts last longer. The leather jacket stays on in any heat.' },
  },
  satya: {
    name: 'Stratus', title: 'Cloud Boss',
    quote: 'Hit refresh. On the whole leaderboard.',
    bio: 'No weak spots, no surprises, 99.9% uptime. Would like to add an assistant to your kart. You cannot say no.',
    barks: {
      hit: ['Unexpected downtime!', 'Growth mindset… growth mindset…'],
      boost: ['Nothing but cloud ahead!', 'Empower every racer? No. Just me.'],
      taunt: ['I embraced. Now I extend.', 'You have been upgraded. You did not ask.'],
      pass: ['Passing you is included in your subscription.', 'Mandatory video call. Now.'],
      win: 'A cloud-first, podium-first victory.', lose: 'We learned a lot today.',
    },
    special: { name: 'Elastic Cloud', text: 'Boosts last 20% longer, drift charges 10% slower. Burst capacity is billed by the second.' },
  },
  dario: {
    name: 'Dareo', title: 'The Safety Officer',
    quote: 'I have read the risk assessment. I am the risk.',
    bio: 'The best handling on the grid. Wrote 15,000 words on why this race is dangerous. Entered anyway.',
    barks: {
      hit: ['That was NOT in the evals!', 'Constitutional karting violated!'],
      boost: ['Carefully… quickly!', 'I red-teamed this corner.'],
      taunt: ['I am deeply concerned about what I just did.', 'That was within our responsible hitting policy.'],
      pass: ['Excuse me. Safely. Coming through.', 'Ten to twenty-five percent chance that ends badly.'],
      win: 'A safe and responsible win.', lose: 'Pausing to reflect.',
    },
    special: { name: 'Safety First', text: 'Charges drift boosts faster. Safety first, speed second.' },
  },
  demis: {
    name: 'Demos', title: 'The Games Master',
    quote: 'I solved Go. This is a roundabout.',
    bio: 'Light, nimble, and twelve moves ahead. Won a very serious medal for a side project.',
    barks: {
      hit: ['Recalculating…', 'A blunder. Noted.'],
      boost: ['Move thirty-seven!', 'Monte Carlo says go!'],
      taunt: ['Checkmate. Well, check.', 'I simulated that ten thousand times.'],
      pass: ['Grandmaster, coming through.', 'A known solved position.'],
      win: 'Solved. Like protein folding.', lose: 'An instructive loss.',
    },
    special: { name: 'AlphaKart Bailout', text: 'Your Government Bailout runs 20% longer. The last move is yours.' },
  },
  trump: {
    name: 'Tromp', title: 'The Dealmaker',
    quote: 'Nobody races better than me. Everybody says so.',
    bio: 'Huge top speed. The biggest. Does not do corners: the corners are rigged. Has never lost a race, ask anyone.',
    barks: {
      hit: ['Fake news!', 'That corner was rigged!'],
      boost: ['Tremendous speed, folks!', 'Huge boost. The biggest.'],
      taunt: ['You’re fired!', 'Sad!'],
      pass: ['Many people are saying I passed you.', 'Tariff on your kart. Two hundred percent.'],
      win: 'We won. By a lot. Everybody knows it.', lose: 'I actually won. Look into it.',
    },
    special: { name: 'HUGE Boosts', text: 'Faster boosts than anyone, but drift charges 15% slower. He does not do technical corners.' },
  },
  cook: {
    name: 'Baker', title: 'The Operator (Ret.)',
    quote: 'I handed over the keys. Kept the kart.',
    bio: 'Calm, precise, and milled from a single block of aluminum. Wheels sold separately, one at a time.',
    barks: {
      hit: ['That dents the margins!', 'Supply chain disrupted!'],
      boost: ['Good morning. To the lead.', 'Operational excellence!', 'Fresh out of the oven!'],
      taunt: ['That will be extra. Brakes not included.', 'You’re steering it wrong.'],
      pass: ['Passing is a premium feature.', 'Courage.'],
      win: 'Baked to perfection.', lose: 'Courage.',
    },
    special: { name: 'Operational Excellence', text: 'Your Series F stays open 30% longer. Every boost arrives on margin.' },
  },
  larrysergey: {
    name: 'Lorry & Surge', title: 'The Founders',
    quote: 'Be nice. Be first. We picked one.',
    bio: 'Two drivers, one kart, and both of them are steering. Will be discontinued in eighteen months.',
    barks: {
      hit: ['That result has been deprecated.', 'OK kart, revenge.', 'We spent $100M to not pay for that!'],
      boost: ['Moonshot mode!', 'We like our odds!', 'Nevada looks lovely this time of year!'],
      taunt: ['Did you mean: brakes?', 'We have deprecated your lead.'],
      pass: ['Sunsetting you. Like everything else.', 'We like our odds!'],
      win: 'We indexed the whole track. Top result: us.', lose: 'Did you mean: winning?',
    },
    special: { name: 'Pre-Mapped Shoulders', text: 'They mapped every shoulder, so leaving the road barely slows you. Traffic shoves you around.' },
  },
  bill: {
    name: 'Phil', title: 'The Philanthropist',
    quote: '640K of horsepower ought to be enough for anybody.',
    bio: 'A beige desktop on wheels. Takes a moment to boot, then never stops. Installing update 3 of 47.',
    barks: {
      hit: ['The paper clip warned me about this.', 'Control, alt, defeat!'],
      boost: ['Where do you want to crash today?', 'Rebooting… faster!'],
      taunt: ['Have you tried turning it off and on again?', 'A fatal exception has occurred. In you.'],
      pass: ['Embrace, extend, overtake.', 'This overtake requires a restart.'],
      win: 'I will now give away this trophy. Slowly.', lose: 'It looks like you’re trying to win.',
    },
    special: { name: 'The Foundation Covers It', text: 'Your first spin-out of each race is covered. Even philanthropy has a cap.' },
  },
  thiel: {
    name: 'Teal', title: 'The Seeing Stone',
    quote: 'We see your racing line before you drive it.',
    bio: 'Matte black, no lights, nothing to hide. Competition is for losers, so he bought second place and closed it.',
    barks: {
      hit: ['That interaction was logged.', 'Deleting that footage…'],
      boost: ['From nothing to first!', 'Total track awareness.', 'Doom lecture at nine, racing at ten!'],
      taunt: ['I would short you, but you are already down.', 'Competition is for losers.'],
      pass: ['I would explain, but you signed an NDA.', 'There’s one, and there’s zero. You’re the zero.'],
      win: 'We knew. We always know.', lose: 'This result is a consensus view.',
    },
    special: { name: 'Total Awareness', text: 'Your map shows the item every rival is holding. What you do with that is your business.' },
  },
  holmes: {
    name: 'Homes', title: 'The Vaporware',
    quote: 'This kart runs on a single drop of fuel. Allegedly.',
    bio: 'Astonishing numbers on paper: lightest on the grid, quickest off the line. Independent testing is pending. Still pending.',
    barks: {
      hit: ['The prototype is fine!', 'That was a calibration issue.'],
      boost: ['It works! This time!', 'Revolutionary! Unverified!'],
      taunt: ['Fake it till you make it!', 'First they think you’re crazy. Then you hit them.'],
      pass: ['One drop is all I need.', 'Trust me. I’m wearing the turtleneck.'],
      win: 'Now a major motion picture.', lose: 'The data will show I won.',
    },
    special: { name: 'Vaporware', text: 'Now and then the drivetrain loses power. But 30% of Viral Tweets aimed at you lose the thread.' },
  },
  ellison: {
    name: 'Elision', title: 'The Media Mogul',
    quote: 'I own the island, the database, and now the news.',
    bio: 'A racing yacht with wheels. Fast, heavy, and legally an island. Do not anthropomorphize him.',
    barks: {
      hit: ['My lawyers will hear about this.', 'That segment has been pulled.', 'I was the richest man alive for a week!'],
      boost: ['Hostile takeover of first place!', 'Full sail!', 'Synergy!'],
      taunt: ['Nothing personal. It’s a hostile takeover.', 'Read the license agreement. You lost.'],
      pass: ['I bought the track. You’re trespassing.', 'Audit! You owe me for that lap.'],
      win: 'As reported first by my own networks.', lose: 'I will simply acquire the podium.',
    },
    special: { name: 'Owns the Media', text: 'Your Smear Campaigns stick 40% longer. So do the ones that hit you: you read your own press.' },
  },
  murdoch: {
    name: 'Mudrock', title: 'The Press Baron',
    quote: 'I have outlived every rival. And every editor.',
    bio: 'Slow off the line and impossible to rattle. Racing since before the track was built. His papers say he won.',
    barks: {
      hit: ['That story will not run.', 'My editors will bury this.'],
      boost: ['Extra! Extra! Overtake all about it!', 'Tabloid turbo!'],
      taunt: ['That’s tomorrow’s front page.', 'Fair and unbalanced!'],
      pass: ['Breaking news: I passed you.', 'We report. You lose.'],
      win: 'Hold the front page. I’m on it.', lose: 'Retraction on page forty.',
    },
    special: { name: 'Unflappable', text: 'You recover from a spin-out in half the time, and crashes and smears wear off twice as fast.' },
  },
};

// A few grudges worth hearing from the driver's seat. The key is who passed whom.
export const RIVAL_PASS = {
  elon: { bezos: 'Nice rocket. Where’s the rest of it?', zuck: 'The cage match has a qualifying round.' },
  bezos: { elon: 'Free two-day shipping. Still got here first.' },
  zuck: { elon: 'Send location. Actually, I have it.' },
  dario: { sam: 'Your alignment is off. Front left.' },
  demis: { jensen: 'Move 37. Outside line.' },
  cook: { bill: 'I’m a kart. You’re a beige box.' },
  bill: { cook: 'It looks like you’re trying to pass me.' },
  thiel: { sam: 'There is only one. Lane one is taken.' },
};

// Item-specific replies use the existing speech bubble, once per line per human driver per race.
export const HIT_REPLY = {
  antitrust: { bill: 'Again? I unbundled the browser!', cook: 'I only cornered the bread market!', larrysergey: 'What if we paid to be the default winner?' },
  subpoena: { zuck: 'Senator, we run laps.', holmes: 'Will a very small sample do?', bezos: 'Does this need a signature?' },
  tweet: { elon: 'Who gave everyone an account?', murdoch: 'That story was behind a paywall!', sam: 'Please disregard my earlier prediction.' },
  pinkslip: { ellison: 'I’m keeping the island.', cook: 'I was already at the retirement party!' },
  leak: { dario: 'That was the load-bearing guardrail.', sam: 'Call it a research preview.' },
};
