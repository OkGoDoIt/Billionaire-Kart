/* The public vocabulary. The server embeds these same three arrays (Handles.cs).
   IDs are persistent: append titles only. Never reorder the word banks or change the pair stride. */
export const HANDLE_TITLES = [
  'Thought Leader', 'Serial Founder', 'Angel Investor', 'Growth Hacker', 'Chief Vibes Officer',
  'Unpaid Intern', 'Stealth Founder', 'Board Observer', 'Pivot Artist', 'Disruptor',
  'Visionary', 'Burn Rate', 'Vaporware', 'Synergy Guru', 'Hype Man',
  'Bag Holder', 'Paper Billionaire', 'Tax Haven', 'Golden Parachute', 'Exit Strategy',
  'Cap Table', 'Down Round', 'Pre-Revenue', 'Minimum Viable', 'Blitzscaler',
  'Rent Seeker', 'Loss Leader', 'Dead Unicorn', 'Zombie Startup', 'Acqui-Hire',
  'Yacht Collector', 'Bunker Owner', 'Island Buyer', 'Jet Tracker', 'Space Tourist',
  'Podcast Host', 'Keynote Speaker', 'TED Talker', 'Book Deal', 'Guru for Hire',
  'Ten-X Engineer', 'Ninja Rockstar', 'Code Wizard', 'Tech Bro', 'Hustle Bro',
  'Crypto Bro', 'Finance Bro', 'Founder Mode', 'Grindset', 'Rise and Grind',
  'Ice Bath Guy', 'Biohacker', 'Blood Boy', 'Live Forever', 'Cryo Customer',
  'Soylent Sipper', 'Fasting Founder', 'Cold Plunger', 'Sleep Hacker', 'Macro Doser',
  'Layoff Memo', 'Pink Slip', 'Return to Office', 'Unlimited PTO', 'Pizza Party',
  'We Are Family', 'Open Floor Plan', 'Standing Desk', 'Nap Pod', 'Kombucha Tap',
  'Stock Option', 'Vesting Cliff', 'Liquidity Event', 'Secondary Sale', 'Insider Tip',
  'Pump and Dump', 'Rug Pull', 'Diamond Hands', 'To the Moon', 'Number Go Up',
  'Token Launch', 'Whitepaper', 'Gas Fee', 'Cold Wallet', 'Lost Seed Phrase',
  'Monopoly Man', 'Robber Baron', 'Trust Buster', 'Market Maker', 'Price Gouger',
  'Lobbyist', 'Super PAC', 'Dark Money', 'Shell Company', 'Offshore Account',
  'Loophole', 'Write-Off', 'Carried Interest', 'Stepped-Up Basis', 'Charitable Trust',
  'Philanthropist', 'Naming Rights', 'Legacy Admit', 'Trust Fund', 'Nepo Hire',
  'Small Loan', 'Self-Made', 'Garage Myth', 'Dropout', 'Wunderkind',
  'Move Fast', 'Break Things', 'Ask Forgiveness', 'Terms of Service', 'Dark Pattern',
  'Data Broker', 'Cookie Banner', 'Opt-Out', 'Shadow Profile', 'Ad Tracker',
  'Engagement Bait', 'Doomscroller', 'Reply Guy', 'Blue Check', 'Main Character',
  'Ratio Risk', 'Hot Take', 'Subtweet', 'Thread Guy', 'Quote Tweet',
  'Algorithm', 'Black Box', 'Hallucination', 'Prompt Engineer', 'Stochastic Parrot',
  'Compute Hoarder', 'GPU Baron', 'Token Burner', 'Model Collapse', 'Doomer',
  'Accelerationist', 'Paperclip Maximizer', 'Alignment Problem', 'Singularity Soon', 'Post-Scarcity',
  'Mars Colonist', 'Seasteader', 'Network State', 'Charter City', 'Exit Seeker',
  'Tunnel Digger', 'Flamethrower', 'Self-Driving', 'Full Autopilot', 'Recall Notice',
  'Beta Tester', 'Feature Creep', 'Tech Debt', 'Ship It', 'Works on My Machine',
  'Hotfix', 'Rollback', 'Outage', 'Five Nines', 'Postmortem',
  'Stand-Up Meeting', 'All-Hands', 'Offsite', 'Reorg', 'Skip-Level',
  'Middle Manager', 'Chief of Staff', 'Fractional CEO', 'Founder in Residence', 'Venture Partner',
  'Scout', 'Deal Flow', 'Term Sheet', 'Due Diligence', 'Dry Powder',
  'Pattern Matcher', 'Warm Intro', 'Cold Email', 'Pitch Deck', 'Demo Day',
  'Hockey Stick', 'Up and to the Right', 'North Star', 'Moat', 'Flywheel',
  'Network Effect', 'Land Grab', 'Walled Garden', 'Platform Tax', 'Lock-In',
  'Surge Pricing', 'Gig Economy', 'Contractor', 'Side Hustle', 'Passive Income',
  'Too Big to Brake','Pole Acquisition','Drift Capital','Laps of Luxury','Pit Boss',
    'Exit Ramp','Insider Traction','Tire Tycoon','Lap Dividend','Brake Check',
  'Hostile Takeover','Unpaid CEO','Board Hoarder','Majority Owner','Golden Handcuffs',
    'Corner Office','Silent Partner','Founder Emeritus','Proxy Fight','Interim Genius',
  'Write-Off Artist','Offshore Yacht','Private Terminal','Second Jet','Company Car',
    'Yacht Money','First Class Only','Corporate Card','Self-Made Heir','Tax Dodge',
  'Token Billionaire','GPU Landlord','Prompt Baron','Free Trial','Vibe Coder',
    'Bot Whisperer','Agent of Chaos','Model Citizen','Infinite Compute','Training Data',
];
export const HANDLE_FIRST = [
  'Stealth', 'Serial', 'Angel', 'Seed', 'Solo', 'Indie', 'Early', 'Lean', 'Growth', 'Bootleg',
  'Broke', 'Liquid', 'Offshore', 'Golden', 'Private', 'Paper', 'Tax-Free', 'Loaded', 'Cashless', 'Venture',
  'Unpaid', 'Interim', 'Hostile', 'Silent', 'Chief', 'Senior', 'Junior', 'Acting', 'Remote', 'Corporate',
  'Turbo', 'Nitro', 'Rapid', 'Racing', 'Drifting', 'Flat-Out', 'Late', 'Speedy', 'Reckless', 'Runaway',
  'Nepo', 'Luxury', 'Elite', 'Posh', 'Royal', 'Self-Made', 'Famous', 'Verified', 'Legacy', 'Secret',
  'Crypto', 'Viral', 'Cloud', 'Quantum', 'Cyber', 'AI', 'Beta', 'Virtual', 'Open', 'Digital',
  'Feral', 'Rogue', 'Zombie', 'Mega', 'Flashy', 'Wild', 'Petty', 'Chaotic', 'Frosty', 'Shady',
  'Insider', 'Shadow', 'Phantom', 'Shell', 'Blind', 'Hidden', 'Leveraged', 'Subprime', 'Public', 'Passive',
  'Rebel', 'Premium', 'Infinite', 'Ultra', 'Hype', 'Peak', 'Future', 'Moonbound', 'Ten-X', 'Radical',
  'Burnt-Out', 'Sleepy', 'Cold', 'Fasting', 'Offline', 'On-Call', 'Hybrid', 'Wired', 'Freelance', 'Weekend',
];
export const HANDLE_LAST = [
  'Founder', 'Investor', 'Intern', 'CEO', 'Startup', 'Unicorn', 'Hacker', 'Disruptor', 'Scout', 'Pitch',
  'Baron', 'Boss', 'Chair', 'Donor', 'Dropout', 'Genius', 'Guru', 'Heir', 'Mogul', 'Tycoon',
  'Pilot', 'Racer', 'Drifter', 'Rookie', 'Driver', 'Champion', 'Kart', 'Turbojet', 'Speedster', 'Pitstop',
  'Yacht', 'Jet', 'Bunker', 'Island', 'Mansion', 'Whale', 'Collector', 'Tourist', 'Landlord', 'Billionaire',
  'Broker', 'Shark', 'Trader', 'Banker', 'Fund', 'Lender', 'Magnate', 'Raider', 'Buyer', 'Dealer',
  'Bot', 'Clone', 'Coder', 'Engineer', 'Wizard', 'Glitch', 'Server', 'Algorithm', 'Model', 'Robot',
  'Lobbyist', 'Lawyer', 'Senator', 'Mayor', 'Judge', 'King', 'Queen', 'Monarch', 'Sheriff', 'Diplomat',
  'Visionary', 'Speaker', 'Oracle', 'Host', 'Author', 'Artist', 'Legend', 'Idol', 'Star', 'Icon',
  'Manager', 'Recruiter', 'Assistant', 'Director', 'Analyst', 'Partner', 'Consultant', 'Advisor', 'Coach', 'Observer',
  'Astronaut', 'Colonist', 'Martian', 'Rocket', 'Cyborg', 'Pioneer', 'Miner', 'Doomer', 'Alien', 'Captain',
];

export const words = { title: HANDLE_TITLES, first: HANDLE_FIRST, last: HANDLE_LAST };
const PAIRS = 1000, STRIDE = 100;
export function handleId(name) {
  const id = HANDLE_TITLES.indexOf(name);
  if (id >= 0) return id;
  const [first, last, more] = name.split(' ');
  const a = HANDLE_FIRST.indexOf(first), b = HANDLE_LAST.indexOf(last);
  return more || a < 0 || b < 0 ? -1 : PAIRS + a * STRIDE + b;
}
export function handleTitle(id) {
  if (!Number.isInteger(id)) return null;
  if (id < PAIRS) return HANDLE_TITLES[id] || null;
  const a = HANDLE_FIRST[Math.floor((id - PAIRS) / STRIDE)], b = HANDLE_LAST[(id - PAIRS) % STRIDE];
  return a && b ? a + ' ' + b : null;
}
export function validHandle(h) {
  const name = handleTitle(h?.title);
  return !!name && handleId(name) === h.title && Number.isInteger(h.number) && h.number >= 1 && h.number <= 9999;
}
export function handleName(handle) {
  const title = handleTitle(handle?.title) || 'Racer';
  return Number.isInteger(handle?.number) && handle.number > 0 ? title + ' #' + handle.number : title;
}

// Availability belongs to the visible title, including titles assembled one word at a time.
// Prefer short numbers. If a range fills up, keep looking in the next range.
export function numberFor(current, occupied, reroll = false) {
  if (!reroll && !occupied.has(current)) return current;
  for (const [start, end] of [[1, 99], [100, 999], [1000, 9999]]) {
    const free = [];
    for (let n = start; n <= end; n++) if (n !== current && !occupied.has(n)) free.push(n);
    if (free.length) return free[Math.floor(Math.random() * free.length)];
  }
  return occupied.has(current) ? null : current;
}
