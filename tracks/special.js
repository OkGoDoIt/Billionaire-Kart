import '../src/site/public.js';
import { t, locale } from '../src/i18n/index.js';

const $ = selector => document.querySelector(selector);
function action(selector, handler) {
  const button = $(selector);
  if (!button) return;
  button.hidden = false;
  button.onclick = handler;
}

let turn = 0;
const pitches = [
  ['Series A · 9 layoffs', 'Cold-pressed scooters.', 'We put the scooters in a juicer. Subscriptions start at $399 a month.'],
  ['Series B · $0 revenue', 'AI for juice.', 'A chatbot asks why your juice is late. Another chatbot apologizes.'],
  ['Series C · 1 customer', 'Karts.', 'My dad bought one. That’s 100% market share in my family.'],
  ['Acquired · team only', 'Uber for pets.', 'The dogs have learned how to drive. We let the engineers go.'],
];
action('.pitch-btn', () => {
  const [label, title, explanation] = pitches[turn++ % pitches.length];
  $('#pitch-stage').textContent = label;
  $('.pivot-box h2').textContent = t(title);
  $('.pivot-box p').textContent = explanation;
});
for (const b of document.querySelectorAll('[data-offer]')) b.onclick = () => {
  $('.offers output').textContent = b.dataset.offer === 'salary'
    ? 'You’ve been rejected for lack of founder mindset.'
    : 'Welcome aboard! Your first task is to lay off the person who asked for a salary.';
};

action('#restart', () => {
  $('.helpful output').textContent = ['Okay. Installing now.', 'Step 2 of 2. Preparing step 3.', 'Almost there. Please insert Disc 1.', 'It looks like you’re trying to cry.'][turn++ % 4];
});
if ($('.cells')) {
  const cells = Array.from(document.querySelectorAll('[data-cell]'));
  const log = $('.minebody output');
  let bombs, prizes, found;
  const reset = () => {
    const picks = new Set();
    while (picks.size < 6) picks.add(Math.floor(Math.random() * cells.length));
    bombs = [...picks].slice(0, 3);
    prizes = [...picks].slice(3);
    found = 0;
    $('.counter').textContent = '003';
    log.textContent = '';
    cells.forEach((cell, i) => {
      cell.disabled = false;
      cell.textContent = cell.className = '';
      cell.setAttribute('aria-label', t('Square {number}', { number: i + 1 }));
    });
  };
  const flip = (i, end = false) => {
    const cell = cells[i];
    if (cell.disabled) return;
    cell.disabled = true;
    if (bombs.includes(i)) {
      cell.textContent = '✹';
      cell.className = 'hit';
      if (!end) finish('The lawn has encountered a fatal error.');
    } else if (prizes.includes(i)) {
      cell.textContent = '$';
      cell.className = 'prize';
      if (!end) {
        $('.counter').textContent = '00' + (3 - ++found);
        if (found === 3) finish('All three coins! You can now afford 12 seconds of dial-up.');
        else log.textContent = t('{count} of 3 coins found.', { count: found });
      }
    } else {
      const count = bombs.filter(b => Math.abs(b % 6 - i % 6) <= 1 && Math.abs(Math.floor(b / 6) - Math.floor(i / 6)) <= 1).length;
      cell.textContent = count;
      if (!end) log.textContent = count === 1 ? t('1 mine nearby.') : t('{count} mines nearby.', { count });
    }
    cell.setAttribute('aria-label', cell.className === 'hit' ? t('Square {number}, mine', { number: i + 1 })
      : cell.className === 'prize' ? t('Square {number}, coin', { number: i + 1 })
      : t('Square {number}, {count} adjacent mines', { number: i + 1, count: Number(cell.textContent) }));
  };
  function finish(message) {
    log.textContent = message;
    cells.forEach((_, i) => flip(i, true));
  }
  cells.forEach((cell, i) => { cell.onclick = () => flip(i); });
  $('#reset-mine').onclick = reset;
  reset();
}

for (const [i, button] of document.querySelectorAll('.ballot button').entries()) button.onclick = () => {
  const counts = document.querySelectorAll('.votes b');
  counts[i].textContent = '218';
  counts[1-i].textContent = '217';
  $('.tally output').textContent = i === 0 ? 'Motion carried. Congress is exempt.' : 'Motion failed. Your commute remains fully bipartisan.';
};
action('#revolve', () => {
  $('.doors').style.transform = 'rotate(' + (++turn * 225) + 'deg)';
  $('.lobby output').textContent = [
    'Congratulations, you regulate the industry. Salary $90,000.',
    'Congratulations, you advise the industry on avoiding you. Salary $900,000.',
    'Welcome back. Please investigate your predecessor.',
    'You’ve recused yourself. The door is now self-regulating.',
  ][(turn - 1) % 4];
});

let year = new Date().getFullYear() + 2;
action('#predict', () => {
  $('#forecast').textContent = t('By {year}', { year: year++ });
  $('#predict').textContent = 'Still two years away ↻';
});
action('#optimize', () => {
  const buildings = document.querySelectorAll('.skyline path');
  const count = turn++ % 4;
  buildings.forEach((b, i) => { b.style.visibility = i < [6, 16, 21, 0][count] ? 'hidden' : ''; });
  $('.maximizer output').textContent = ['+6,000 paperclips. You no longer have a school.', '+18,000 paperclips. Your rent is now zero.', 'Objective achieved. Nobody left to staple anything.', 'Restored from backup. Please choose a different goal.'][count];
  $('#optimize').textContent = count === 2 ? 'Restore civilization' : 'Maximize paperclips';
});

if ($('.basket')) $('.basket').onchange = () => {
  const [wheels, stand, cloth, adapter] = Array.from(document.querySelectorAll('.basket input'), el => el.checked);
  const total = Array.from(document.querySelectorAll('.basket input:checked')).reduce((sum, el) => sum + Number(el.value), 0);
  $('.basket output').textContent = '$' + total.toLocaleString(locale);
  $('.basket p').textContent = [
    [total === 1767, 'Your accessories are ready. Kart sold separately.'],
    [adapter && !cloth, 'This adapter requires a cloth you don’t own.'],
    [cloth && !adapter, 'Your cloth has a different port.'],
    [stand && wheels, 'Good. Now it can move and stay still.'],
    [stand, 'Your kart will look beautiful going nowhere.'],
    [wheels, '$699 at the track. $1 online convenience fee.'],
    [true, 'The box is included.'],
  ].find(([applies]) => applies)[1];
};

action('#ask-kart', () => {
  const untracked = $('.park-tracking').classList.toggle('untracked');
  $('#ask-kart').textContent = untracked ? 'Put the track back' : 'Ask Kart Not to Track';
  $('.park-tracking output').textContent = untracked
    ? 'We’ve removed the track. Good luck with the next corner.'
    : 'We knew you’d be back. We saw you coming.';
});

const reviews = [
  ['Rejected', 'We couldn’t exit the track during testing. Please provide a working exit.', 'Appeal'],
  ['Approved', 'Thank you for making the exit an in-app purchase.', 'Submit another lap'],
  ['Rejected', 'Your lap contains a link to an outside road. Please remove the exit and resubmit.', 'Remove exit and resubmit'],
];
let review = 0;
action('#resubmit', () => {
  const [label, message, button] = reviews[review++ % reviews.length];
  $('.review').classList.toggle('approved', label === 'Approved');
  $('.review strong').textContent = label;
  $('.review p').textContent = message;
  $('#resubmit').textContent = button;
});
