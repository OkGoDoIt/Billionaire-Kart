// English may be the language of the device, even if it isn't one of the
// browser's preferred languages. Keep these labels next to the translated step
// in every non-English guide. The original marker numbers survive reordering.
const controls = new Set([
  'Downloads','Download','Open','Files','Documents','File Manager','APKs','Install','Continue','Settings',
  'Back','OK','Security and privacy','Auto Blocker','My Files','Scan app','Send this time','Unverified developer',
  'Install anyway','Developer options','Build number','Allow apps from unverified developers','7 days',
  'Got it','Don’t install','Update','Update needed','Storage','Get','View in TestFlight','Accept',
  'Add to Home Screen','Open as Web App','Add','Cast, save, and share','Install page as app…','Applications',
  'Extract','Home','Add to Steam','Return to Gaming Mode','Play','Discover','More info','Run anyway','Start',
  'Install unknown apps','More security settings','Biometrics and security','Apps','Special access',
  'Lock screen and security','Security & privacy','More security & privacy','Special permissions',
  'Privacy protection','Additional settings','Privacy','Special app access','Apps & notifications',
  'Advanced','More settings','Permission management','Installation sources','Password & security',
  'System security','Security','App installation','Unknown source installations','Install apps from external sources',
  'App management','Advanced options','Security & Privacy','Apps from Unknown Sources','App info','Permissions',
  'In-app installations','General','Share','View More','View Billionaire Kart Beta','Control Center',
  'Screen Mirroring','Cast one app','More','Cast tab','Input','Source','Move to Display',
  'Cast','Smart View','Cast entire screen','Cast my screen','Mirror','Google Home'
]);

// These phrases don't have separate inline controls, or describe alternatives.
// Never turn a possible alternative into a second required tap.
export const systemPaths = new Map([
  ['Turn on “Allow from this source”.','Allow from this source'],
  ['Tap “Allow”. If you see a switch instead, turn it on.','Allow'],
  ['Missed it? Open {b1}Files{end1} and tap {b2}Downloads{end2}. If you see {b3}Documents{end3}, tap the three lines at the top left first.',
    'Files → (Documents? ☰) → Downloads'],
  ['Missed it? Open {b1}File Manager{end1}, tap the magnifying glass, then {b2}APKs{end2}.',
    'File Manager → 🔍︎ → APKs'],
  ['Tap {b1}OK{end1} to close the Auto Blocker message.', 'Auto Blocker · OK'],
  ['Can’t move the switch? {button1}Check Auto Blocker{end1}', 'Auto Blocker'],
  ['I see “App blocked”', 'App blocked'],
  ['Different message? App blocked', 'App blocked'],
  ['Open {b1}My Files{end1}, tap {b2}Downloads{end2}, then tap {filename3} again. {button4}See a Settings button?{end4}',
    'My Files → Downloads · Settings'],
  ['Open Settings, tap About phone, then tap Software information.','Settings → About phone → Software information'],
  ['Open Settings and tap About phone.','Settings → About phone'],
  ['Search Settings for “Build number”.','Settings → Build number'],
  ['Open Settings, tap About phone, then tap Software information. Look for Android version.',
    'Settings → About phone → Software information → Android version'],
  ['Open Settings and search for “Android version”.','Settings → Android version'],
  ['{b1}To stop{end1} · Control Center → Screen Mirroring → Stop Mirroring.','Control Center → Screen Mirroring → Stop Mirroring'],
  ['{b1}To stop{end1} · Control Center → Screen Mirroring → Stop.','Control Center → Screen Mirroring → Stop'],
  ['{b1}To stop{end1} · Hold the TV tile in Google Home → Stop mirroring.','Google Home → Stop mirroring'],
  ['{b1}To stop{end1} · Cast beside the address bar → Stop casting.','Cast → Stop casting'],
  ['{b1}To stop{end1} · Tap Cast or Smart View again, then disconnect.','Cast or Smart View'],
  ['Example 1 · More info','More info'],
  ['Example 2 · Run anyway','Run anyway']
]);

// The same English text can also be a game button or part of the guide's
// navigation. Match marked controls within sentences, never all occurrences.
export function systemLabels(source, translated) {
  if (source === translated) return;
  if (source.startsWith('Use the arrows and {b1}OK{end1}')) return; // In-game controller.
  if (source.includes('Terminal')) {
    if (source.includes('Downloads') && !translated.includes('Downloads')) return 'Downloads · Terminal';
    if (!translated.toLowerCase().includes('terminal')) return 'Terminal';
    return;
  }
  if (systemPaths.has(source)) return systemPaths.get(source);
  // The file manager can change even when the folder itself is spelled
  // “Downloads” in the local language. The Android picker fills its name.
  if (source.includes('{app1}') && source.includes('{b2}Downloads{end2}')) return 'Downloads';
  const example = /^Use the name in the message, like (.+)\.$/.exec(source);
  if (example) return example[1];
  const names = [];
  let changed = false;
  for (const [,id,label] of source.matchAll(/\{b(\d+)\}([^{}]+)\{end\1\}/g)) {
    if (label === '“Windows protected your PC”?') names.push('Windows protected your PC');
    else if (controls.has(label) || /^(?:Finder|File|More \(⋮\)|STEAM|Library|⋮|…|Show more|More tools|Cast, save, and share|Google Home|Cast|Sources) → /.test(label))
      names.push(label);
    else continue;
    if (!translated.includes('{b'+id+'}'+label+'{end'+id+'}')) changed = true;
  }
  // Keep an identical label inside a longer path (e.g. Settings → Apps).
  if (!changed) return;
  if (names.includes('Discover') && source.includes('{a2}Google Chrome{end2}')) names.splice(1,0,'Google Chrome');
  if (names.includes('View More')) return 'Share → View More (if needed)';
  if (names.includes('Open as Web App')) return 'Open as Web App (if shown) → Add';
  if (names.includes('Show more → Keep anyway')) return '… → Keep → Show more → Keep anyway (if asked)';
  const update = names.includes('Install') && names.includes('Update');
  if (update) {
    names.splice(names.indexOf('Install'), 1, 'Install or Update');
    names.splice(names.indexOf('Update'), 1);
  }
  if (names.includes('View Billionaire Kart Beta')) return names.reverse().join(' · ');
  if (names[0] === 'Windows protected your PC' || names[0] === 'Update needed') return names.join(' · ');
  if (names[0] === 'Unverified developer') return names[0] + ' · ' + names.slice(1).join(' → ');
  if (source.startsWith('Open the page menu,')) names.unshift('Page Menu');
  if (source.startsWith('If you switched {b1}Auto Blocker')) return 'Settings → Security and privacy → Auto Blocker';
  if (source.startsWith('Still in Settings?')) return 'Back · Downloads';
  if (source.startsWith('Select {b1}Install{end1} in the address bar.') ||
      source.includes('For a game in Chrome,') || (!update && /\} or \{b|It may say/.test(source))) return names.join(' or ');
  return names.join(' → ');
}

// Support articles use a different message format. Only label the actual
// external controls here, never a local game menu or a link to another guide.
export function supportLabels(key) {
  if (key.includes('AirPlay and Allow Access')) return 'Settings → AirPlay and Apple Home → Allow Access';
  if (key.includes('Add a Control')) return 'Control Center → Add a Control → Screen Mirroring';
  if (key.includes('Move to Display')) return 'Move to Display · Move to iPad';
  if (key.includes('Stop Mirroring')) return 'Control Center → Screen Mirroring → Stop Mirroring (Stop on Mac)';
  const labels = [...key.matchAll(/\{b(\d+)\}(Control Center|Screen Mirroring|Game Mode)\{end\1\}/g)];
  if (labels.length) return labels.map(m=>m[2]).join(' → ');
}

export function englishLine(labels) {
  const line = document.createElement('span');
  line.className = 'guide-en';
  line.translate = false;
  line.lang = 'en';
  line.dir = 'ltr';
  const mark = document.createElement('span');
  mark.setAttribute('aria-hidden','true');
  mark.textContent = 'EN';
  const words = document.createElement('span');
  words.textContent = labels;
  line.append(mark,words);
  return line;
}
