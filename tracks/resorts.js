// The register, poll, guest counter, and property estimate are local jokes.
// Nothing here is submitted, persisted, or sent to the game.
import '../src/site/public.js';
import { locale } from '../src/i18n/index.js';

const lookup = document.querySelector('[data-dig]');
if (lookup) {
  const chain = ['A yacht leasing company', 'A yacht leasing company leasing company', 'A trust for the benefit of Biscuit', 'Biscuit, a dog', 'The man holding the leash'];
  const list = lookup.previousElementSibling;
  list.setAttribute('aria-live', 'polite');
  lookup.hidden = false;
  lookup.onclick = () => {
    const i = list.children.length - 1;
    if (i === chain.length) {
      while (list.children.length > 1) list.lastElementChild.remove();
      lookup.textContent = 'Look up owner →';
      return;
    }
    const row = document.createElement('li');
    row.textContent = chain[i];
    list.append(row);
    lookup.textContent = ['Who owns that?', 'Keep digging', 'Meet the beneficiary', 'Who walks Biscuit?', 'Shred records'][i];
  };
}

const poll = document.querySelector('.forum-vote');
if (poll) {
  const responses = [
    'Your vote has been forwarded to a working group on whether to receive it.',
    'Motion carried. As agreed, your vote will now be disregarded.',
    'Your vote has been counted 8,000 times. Thank you for supporting democracy.',
  ];
  poll.hidden = false;
  poll.querySelectorAll('button').forEach((button, i) => {
    button.onclick = () => { poll.querySelector('output').textContent = responses[i]; };
  });
}

const party = document.querySelector('.playa-party');
if (party) {
  const crew = [
    'Just you. Quick question. Do you know how to put up a tent?',
    party.nextElementSibling.textContent,
    'Add a photographer. You’ll want proof you were off the grid.',
    'Add a chef. He’s foraging in the second refrigerator.',
    'Add a breathwork coach. She recommends avoiding the dust.',
    'Add a pilot. The DJ is playing at your birthday party in Monaco tomorrow.',
    'Add a publicist to explain why nobody was invited.',
    'The seventh person runs the nonprofit dedicated to keeping the camp small.',
  ];
  const [minus, plus] = party.querySelectorAll('button');
  const update = n => {
    party.querySelector('b').textContent = n;
    party.nextElementSibling.textContent = crew[n];
    minus.disabled = n === 0;
    plus.disabled = n === crew.length - 1;
    minus.onclick = () => update(n - 1);
    plus.onclick = () => update(n + 1);
  };
  party.nextElementSibling.setAttribute('aria-live', 'polite');
  party.hidden = false;
  update(1);
}

const estimate = document.querySelector('.hab-total');
if (estimate) {
  estimate.hidden = false;
  estimate.onchange = () => {
    const options = Array.from(estimate.querySelectorAll('input'));
    const total = options.reduce((price, option) => price + (option.checked ? Number(option.value) : 0), 49999);
    estimate.querySelector('output').textContent = '$' + total.toLocaleString(locale);
    const [flight, door, air] = options.map(option => option.checked);
    estimate.querySelector('.hab-advice').textContent =
      air && !door ? 'The air you purchased has left through the front of the house.' :
      !flight ? 'Great choice for remote work. Very remote.' :
      !air ? 'We recommend holding your breath until the next supply rocket.' :
      'Good news. You qualify for our first-time planet buyer program. Here’s a mug.';
  };
}

const terminal = document.querySelector('.playa-reader');
if (terminal) {
  terminal.hidden = false;
  const messages = [
    '$4,800. For $800 the staff will pretend you built your own camp.',
    '$5,000. Your $1,000 tip will be split evenly between the founders.',
    '$5,200. An anonymous donor has agreed to match your generosity with a LinkedIn post.',
    '$4,000. The screen swivels back around. You recognize the cashier. It’s your therapist.',
  ];
  terminal.querySelectorAll('button').forEach((button, i) => {
    button.onclick = () => { terminal.querySelector('output').textContent = messages[i]; };
  });
}
