// Each answer adds one bit, first answer most significant. The choices split
// builders from sellers, shortcut takers from toll collectors, the secretive
// from the showoffs, and rulebook readers from daredevils.
export const questions = [
  {
    prompt: 'You promised a flying kart by Friday. It’s Thursday. You have a chair.',
    choices: ['Bolt on a leaf blower.', 'Start taking deposits.'],
  },
  {
    prompt: 'You’ve made your first billion. You’re still stuck in traffic.',
    choices: ['Dig a private tunnel.', 'Buy all the tollbooths.'],
  },
  {
    prompt: 'You hit a wall at 90 mph. The video is incredible.',
    choices: ['“What video?”', 'Post it. Tag the wall.'],
  },
  {
    prompt: 'You lose the race by an inch. You demand…',
    choices: ['An audit of the inch.', 'A rematch. No brakes.'],
  },
];

// The lineup and the license both send this driver straight to the starting grid.
export const driverRaceUrl = ({ id, track }) => `play?race=${track}&racer=${id}&quick=1`;

export const results = [
  // 00xx · Leaf blower and tunnel
  {
    id: 'dario',
    line: 'Your flying chair’s safety manual is too heavy for takeoff. Zero incidents so far.',
    track: 'boring-tunnel',
    reason: 'You’re the first driver to wait for the wet cement to dry without being asked.',
  },
  {
    id: 'demis',
    line: 'You taught a computer to predict how proteins fold. The two of you still roll a fitted sheet into a ball.',
    track: 'bliss-hills',
    reason: 'Let’s see your computer play Minesweeper while you’re driving through the board.',
  },
  {
    id: 'bill',
    line: 'You clicked “Remind me tomorrow” in 1998. It’s the longest relationship you’ve ever had.',
    track: 'bliss-hills',
    reason: 'You can finally drift across the wallpaper instead of drawing little blue boxes on it.',
  },
  {
    id: 'elon',
    line: 'Your flying office chair took off on Friday. You’re targeting a landing late next year.',
    track: 'mars-colony',
    reason: 'That low-gravity jump buys you time to announce a second chair before the first one lands.',
  },

  // 01xx · Leaf blower and tollbooths
  {
    id: 'satya',
    line: 'You left two AI note-takers in an empty meeting. One said “Great point.” The other booked a follow-up.',
    track: 'wework-memorial',
    reason: 'Take the Hot Desk Express to the meeting that could’ve been a lap.',
  },
  {
    id: 'larrysergey',
    line: 'You made a chat app to tell people you’re shutting down the other chat app. You told them by email.',
    track: 'silicon-valley',
    reason: 'At the VC fork, see if two founders can agree on a shortcut before the lanes merge.',
  },
  {
    id: 'cook',
    line: 'You sold a $230 pocket to a guy in cargo shorts.',
    track: 'apple-park',
    reason: 'Outside Checkout is faster, so naturally you put a gate across it.',
  },
  {
    id: 'jensen',
    line: 'You let two chatbots fall in love. Every time one says “No, you hang up,” you sell another chip.',
    track: 'datacenter-dash',
    reason: 'They’re still talking, so on the final lap you can drive across what used to be a lake.',
  },

  // 10xx · Deposits and tunnel
  {
    id: 'thiel',
    line: 'You left the group chat for privacy reasons. You still get a daily briefing on it.',
    track: 'crypto-cove',
    reason: 'Try the sea cave. It’s the only place on the island your satellites can’t see.',
  },
  {
    id: 'holmes',
    line: 'Your flying chair runs on a single drop of fuel. The helicopter is on a separate meter.',
    track: 'wework-memorial',
    reason: 'The balcony lets you point to the finish line long before you’re anywhere near it.',
  },
  {
    id: 'trump',
    line: 'You won the photo finish. All it took was a very precise crop.',
    track: 'capitol-hill',
    reason: 'Drive down the red carpet through the dome in a limo so long it can filibuster a corner.',
  },
  {
    id: 'sam',
    line: 'You asked your chatbot if you won. It said yes. You watched it tell the other seven drivers the same thing.',
    track: 'singularity-speedway',
    reason: 'Follow the road when the arrow points into space, no matter how confident the arrow sounds.',
  },

  // 11xx · Deposits and tollbooths
  {
    id: 'ellison',
    line: 'You bought an island. Every time a wave touches it, you bill the ocean for another license.',
    track: 'international-waters',
    reason: 'Jump three yachts in one lap and write it off as a trip between offices.',
  },
  {
    id: 'bezos',
    line: 'You sent a drone to deliver earplugs to the guy who complained about your drone.',
    track: 'burning-circuit',
    reason: 'Drivers who jump through the ring of fire qualify for same-day eyebrows.',
  },
  {
    id: 'murdoch',
    line: 'You lost by an inch. Tonight at eight, an exclusive interview with the inch.',
    track: 'davos',
    reason: 'The Great Reset is a ski jump, but you can leave that part out of the headline.',
  },
  {
    id: 'zuck',
    line: 'You tagged the wall. Now your glasses keep showing you ads for bricks.',
    track: 'burning-circuit',
    reason: 'Jump through the ring of fire to get a photo your group chat can smell.',
  },
];
