// The picture is shared by the operating system. Controls stay with the game.
export function tvGuide(guides) {
  const support = "../../support/";
  const shots = {options:"tv-options.jpg", connected:"tv-connected.jpg", pair:"tv-pair.png", invite:"tv-invite.jpg"};
  const paths = {
    mirror: 'M6 16H4q-2 0-2-2V5q0-2 2-2h12q2 0 2 2v1M9 9h11q2 0 2 2v8q0 2-2 2H9q-2 0-2-2v-8q0-2 2-2Z',
    cable: 'M5 3h14v7l-4 4H9l-4-4ZM9 7h6M10 14v4h4v-4m-2 4v4',
    controlCenter: 'M5 3h14a3.5 3.5 0 0 1 0 7H5a3.5 3.5 0 0 1 0-7Zm0 11h14a3.5 3.5 0 0 1 0 7H5a3.5 3.5 0 0 1 0-7ZM6 6.5h.1m11.8 11h.1',
    qr: 'M3 3h6v6H3ZM15 3h6v6h-6ZM3 15h6v6H3ZM15 15h2v2h-2ZM21 15v1m0 4v1h-2m-4 0h-1',
    people: 'M10 4a4 4 0 1 1 0 8 4 4 0 1 1 0-8ZM2 20a8 6 0 0 1 16 0M17 5q5 3 0 6m2 4q3 1 3 5',
    phone: 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2Zm3 16.5h2',
    tv: 'M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm3 13-3 4m13-4 3 4',
    pad: 'M8 6h8q4 0 5 5l1 6q0 4-4 1l-3-3H9l-3 3q-4 3-4-1l1-6q1-5 5-5ZM6 11h4M8 9v4m7-1h.1m2.8-2h.1',
    cast:'M2 9V5q0-2 2-2h16q2 0 2 2v13q0 2-2 2h-6M2 12a9 9 0 0 1 9 9M2 16a5 5 0 0 1 5 5M2 20h.1',
    input:'M8 3h12q2 0 2 2v14q0 2-2 2H8M2 12h13m-5-5 5 5-5 5',
    more:'M12 4v.2M12 12v.2M12 20v.2',
  };
  const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[key] + '"/></svg>';
  const cue = key => '<span aria-hidden="true" class="tvCue '+key+'">'+icon(key)+'</span>';
  const link = (url,label,cls='') => url ? '<a class="'+cls+'" href="'+url+'" target="_blank" rel="noopener">'+label+'</a>' : '';
  const answer = (id,label) => link(support+'#'+id,label);
  const row = (action,hint='',visual='') => '<li><div class="tvLine"><div>'+action+(hint ? '<small>'+hint+'</small>' : '')+'</div>'+visual+'</div></li>';
  const steps = (...items) => '<ol>'+items.join('')+'</ol>';
  const stop = action => '<p class="tvStop"><b>To stop</b> · '+action+'.</p>';
  const mobile = '<span data-device>iPhone or iPad</span>';
  const play = 'https://billionaire-kart.okgodoit.com/play';
  const names = {ios:mobile, android:'Android device', mac:'Mac', windows:'Windows', linux:'Linux', steam:'Steam Deck'};
  function start(device, instruction) {
    if (device==='computer') {
      const choices = ['mac','windows','linux','steam'].filter(key=>guides[key])
        .map(key=>link(guides[key],names[key],'stepLink tvDesktop '+key));
      // A computer without a published guide can still play in the browser.
      if (choices.length < 4) choices.push(link(play,'Browser','stepLink tvDesktop browser'));
      return '<span class="tvComputer">Launch the game on your computer.</span>'+'<div class="tvPlatforms">'+choices.join('')+'</div>';
    }
    const action = instruction || 'On your <b>'+names[device]+'</b>, use the app or your browser.';
    if (instruction && !guides[device]) return instruction;
    return action+link(guides[device] || play,'Open the game','stepLink tvLaunch');
  }
  const launch = (device,hint) => row(start(device),hint);
  const launchHost = () => row(['ios','android','mac','computer'].map(key =>
    '<div hidden data-host="'+key+'">'+start(key)+'</div>').join(''));
  const photo = (key,alt,label='See full screen') => {
    const src = shots[key];
    if(!src) return '';
    // The template already defers requests until this guide opens. A lazy
    // image offset above the crop can stay outside the visible area forever.
    return link(src,'<span class="tvCrop '+key+'"><img src="'+src+'" alt="'+alt+'"></span>'+label+' ↗','tv-shot');
  };
  const wifi = (device,tv) => row('Put your '+device+' and '+tv+' on the <b>same Wi‑Fi</b>.');
  const apple = 'your <b>Apple TV</b> or <b>TV with AirPlay</b>';
  const google = 'your <b>Chromecast</b> or <b>TV with Google Cast</b>';
  const cast = '<b>Cast</b>', smart = '<b>Smart View</b>';
  const chooseTV = device => row('Choose your TV from the list.', 'If the TV shows a code, enter it on your '+device+'.');
  const automatic = 'Return to the app. The game moves to your TV automatically, and your device becomes the controller.';
  const mirror = '<b>Screen Mirroring</b>';
  // A cable and most casting give the app a screen of its own. Google Cast often only copies the phone.
  const either = 'When the app moves the game to the TV, your phone or tablet becomes the controller. If both screens match, play as usual, or choose <b>Play on TV</b> in the menu.';
  const wireless = [
    ['ios','iPhone or iPad','AirPlay',
      steps(wifi(mobile,apple),
        row('Swipe down from the top right to open <b>Control Center</b>.','<span data-home>iPhone with a Home button? Swipe up from the bottom.</span>'),
        row('Tap '+mirror+'.',link('https://support.apple.com/en-us/102661#mirroriOS','Find it in Control Center ↗'),cue('mirror')),
        chooseTV(mobile),
        launch('ios',automatic)) +
      stop('Control Center → Screen Mirroring → Stop Mirroring')],
    ['android','Android','Cast or Smart View',
      steps(row('Put your Android device and TV on the <b>same Wi‑Fi</b>.'),
        launch('android'),
        row('Swipe down from the top of the screen and tap '+cast+'.','On a Samsung Galaxy, tap '+smart+'. Other phones may call it screen casting, mirroring, or projection.',cue('cast')),
        row('Choose your TV, then <b>Cast entire screen</b> if asked.','Your TV may ask you to allow it.',cue('tv')),
        row('Return to the game.',either)) +
      '<p class="tvStop"><b>TV not listed?</b> · For Google TV or Chromecast, open <b>Google Home</b>, hold your TV’s tile, and choose <b>Cast → Cast my screen → Cast screen</b>. '+link('https://support.google.com/chromecast/answer/6059461?hl=en','Google Home casting help ↗')+'</p>' +
      stop('Tap Cast or Smart View again, then disconnect')],
    ['mac','Mac','AirPlay',
      steps(wifi('Mac',apple),
        launch('mac'),
        row('Click <b>Control Center</b> at the top right of the menu bar.','',cue('controlCenter')),
        row('Click '+mirror+' and choose your TV.','If the TV shows a code, enter it on your Mac.',cue('mirror')),
        row('Share the game window or mirror your screen.',link('https://support.apple.com/guide/mac-help/mchld7e543a0/27/mac/27','Apple’s window sharing guide ↗'))) +
      stop('Control Center → Screen Mirroring → Stop')],
    ['chrome','Mac or PC','Cast in Chrome',
      steps(wifi('computer',google),
        launch('computer'),
        row('In Chrome, click <b>More</b> at the top right.','Playing in Chrome? Start from the game tab.',cue('more')),
        row('Choose <b>Cast, save, and share → Cast…</b>','<span data-mac>Allow Chrome to find devices if asked.</span>',cue('cast')),
        row('Choose what to share.','For an installed app on Mac or Windows, choose <b>Sources → Cast screen</b>. For a game in Chrome, use <b>Cast tab</b>.'),
        row('Select your TV and return to the game.',link('https://support.google.com/chromecast/answer/3228332?hl=en','Chrome casting help ↗'))) +
      stop('Cast beside the address bar → Stop casting')]
  ];
  const cable = (key,device,hint,finish) => steps(
    row('Connect your '+device+' to the TV with an <b>HDMI cable</b>.',hint,cue('cable')),
    row('Press <b>Input</b> or <b>Source</b> on the TV remote.','',cue('input')),
    row('Pick the HDMI port you plugged into.','For a cable in HDMI 1, choose <b>HDMI 1</b>.'),
    launch(key,finish)) + stop('Unplug the cable');
  const wired = [
    ['ios','iPhone or iPad','',cable('ios',mobile,
      'Use a compatible video adapter. '+(answer('tv-cable','Check your adapter ↗')),
      automatic+'<span data-ipad> If you see an iPad desktop, choose <b>Move to Display</b> in the window menu to play with a gamepad.</span>')],
    ['android','Android','',cable('android','phone or tablet','Your device and adapter must support video output. If your phone asks what to show, choose <b>Mirror</b>.',either)],
    ['computer','Computer','',cable('computer','computer','Use a video adapter if needed.','If you see a second desktop, drag the game window onto the TV.')]
  ];
  const controllers = [
    ['app','Phone or tablet','In the app',
      steps(row('Connect your TV wirelessly or with HDMI.','',cue('tv')),
        row('<div hidden data-app="ios">'+start('ios','Use the <b>iPhone or iPad app</b> for separate controls.')+'</div><div hidden data-app="android">'+start('android','Use the <b>Android app</b> for separate controls.')+'</div>',automatic),
        row('Use the arrows and <b>OK</b> to choose a race.','Watch the TV and steer on your device.'),
        row('If both screens still match, open <b>Options</b> → <b>Play on TV</b>.','',photo('options','Play on TV between Graphics and Camera shake','See all options')),
        row('Under <b>TV connected</b>, choose your device as the controller.',answer('tv-controls','Missing this choice? ↗'),photo('connected','Use phone as controller below Keep mirroring'))) +
      '<p class="tvStop">Tap <b>Play here</b> to show the same picture on both screens until you disconnect.</p>' +
      stop('Stop mirroring or unplug the cable')],
    ['pair','Another phone','Browser or app',
      steps(launchHost(),
        row('Open <b>Options → Phone controllers</b>.'),
        row('Choose <b>Pair another phone as a controller</b> if asked.','',photo('pair','Pair another phone below Use this phone as a controller')),
        row('Scan the code with your other phone.','Both devices need internet. '+(answer('phone-controller','Pairing help ↗')),cue('qr')),
        row('Steer with the paired phone.','Keep the game open on the first device.'))]
  ];
  const addPlayers = row('In <b>Quick Race</b> or <b>Grand Prix</b>, choose <b>Add players</b>.','',photo('invite','Add players above Choose a track on the engine class screen'));
  const friends = [
    ['phones','Phones','Online',
      steps(launchHost(),addPlayers,
        row('Together? Have friends scan the <b>QR code</b> with their phones.','Up to four karts fit on a TV, tablet, or computer. If you play on a phone, everyone races on their own screen.',cue('qr')),
        row('Apart? Send the <b>race link</b> or the four-letter code.','Friends can open the link, or enter the code in <b>Join a race</b>. Up to eight can race. Everyone needs internet.'),
        row('Wrong screen? Open <b>Players → Change screen</b>.',answer('tv-friends','Sharing a TV ↗')))],
    ['pads','Gamepads','Split screen',
      steps(row('Connect each gamepad to the <b>device running the game</b>.','Plug it in, or put it in pairing mode and choose it in the device’s <b>Bluetooth</b> settings.',cue('pad')),
        launchHost(),addPlayers,row('Press the <b>accelerate</b> button on each extra gamepad.','Missing a driver? Choose <b>Add a player here</b> and pick their gamepad. Up to four can play.'))]
  ];
  const topics = [
    ['wireless','mirror','Connect wirelessly','AirPlay or Google Cast','Which device are you using?',wireless],
    ['cable','cable','Use an HDMI cable','Plug directly into your TV','Which device are you connecting?',wired],
    ['controller','phone','Use a phone to steer','Use the app or pair a phone','Which device will steer?',controllers],
    ['friends','people','Race with friends','Up to four players on one TV','How will friends join?',friends]
  ];
  const rows = topics.map(([id,symbol,label,hint]) =>
    '<button type="button" class="method" data-route="'+id+'" data-title="'+label+'">'+icon(symbol)+'<span>'+label+'<small>'+hint+'</small></span></button>').join('');
  const templates = topics.map(([id,,,,legend,variants])=>{
    const options = variants.map(([key,label,detail]) =>
      '<label><input type="radio" name="'+id+'" value="'+key+'"><span>'+label+(detail ? '<small>'+detail+'</small>' : '')+'</span></label>').join('');
    const panels = variants.map(([key,,,body])=>'<div hidden data-variant="'+key+'">'+body+'</div>').join('');
    return '<template id="steps-'+id+'"><fieldset class="tv-choices '+id+'"><legend>'+legend+'</legend>'+options+'</fieldset>'+panels+'</template>';
  }).join('');
  const menu = '<section id="options" class="dropdown" aria-label="TV setup" hidden><div id="methods"><div class="tiles">'+rows+'</div></div></section>';
  const panel = '<section id="guide" class="tvSteps" aria-labelledby="how" hidden><div class="tvBar">' +
    '<button type="button" class="previous" id="previous">‹ All TV options</button><button type="button" class="dismiss" aria-label="Close TV setup">×</button></div>' +
    '<h2 id="how" tabindex="-1"></h2><div id="instructions"></div></section>'+templates;
  return {menu,panel};
}
