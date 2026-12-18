// The game sets up the joke. The website and chat previews get a second beat.
const encores = {
  'silicon-valley': 'We vibe-coded the brakes. You’re the first real user.',
  'bliss-hills': 'You’ve stared at this wallpaper for years. Go leave tire marks on it.',
  'crypto-cove': 'The roadmap ends at the pier. The founders are already on a boat.',
  'datacenter-dash': 'That cooling pond was a lake before you asked AI to make you an action figure.',
  'capitol-hill': 'Watch how fast Congress moves when you put a billionaire behind it.',
  'burning-circuit': 'Please leave no trace. Your assistant will be back Sunday to get the jet.',
  'mars-colony': 'We ran out of Earth. Let’s do the exact same thing here.',
  'singularity-speedway': '“You’re absolutely right,” says your copilot. “I made up that shortcut.”',
  davos: 'The panel on cutting emissions starts as soon as the last private jet lands.',
  'international-waters': 'Jump three yachts before the IRS can prove you own one.',
  'wework-memorial': 'The office is now a racetrack. Your badge still logs attendance.',
  'boring-tunnel': 'We solved traffic. It’s underground now.',
  'apple-park': 'We removed the finish line. We think you’re going to love the adapter.',
};

export function trackCopy(track) {
  if (!encores[track.id]) throw new Error('Write a website line for ' + track.name);
  // The shortcut opens on the last lap.
  const setup = track.id === 'boring-tunnel' ? 'One bore. Still digging.' : track.tagline;
  return setup + ' ' + encores[track.id];
}
