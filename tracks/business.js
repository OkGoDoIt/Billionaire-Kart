// Each gag resets on reload. No account, order, or badge data leaves the page.
import '../src/site/public.js';

const district = document.querySelector('.district');
if (district) {
  district.querySelector('.gag').addEventListener('click', () => {
    const remaining = district.querySelector('#lake').value;
    district.querySelector('.usage strong').textContent = remaining + '%';
    district.style.setProperty('--drain', (100 - remaining) * 1.3 + 'px');
  });
}

const flip = document.querySelector('[data-action="flip"]');
if (flip) {
  flip.hidden = false;
  const chart = flip.closest('.candles');
  const status = chart.querySelector('[role="status"]'), original = status.textContent;
  flip.onclick = () => {
    const fixed = chart.classList.toggle('flipped');
    chart.querySelector('h2').textContent = fixed ? 'Up 9,900%!' : 'You bought here.';
    status.textContent = fixed ? 'We turned the chart upside down. Our community manager has already posted it.' : original;
    flip.textContent = fixed ? 'Show losses' : 'Fix the chart ↻';
  };
}

const badge = document.querySelector('[data-action="badge"]');
if (badge) {
  badge.hidden = false;
  const days = ['0 of 3 office days', 'Monday. Coffee acquired.', 'Wednesday. Manager saw you.', 'Friday. Approved to work from home for the rest of Friday.'];
  let day = 0;
  badge.onclick = () => {
    day = (day + 1) % days.length;
    document.querySelector('.swipe p').textContent = days[day];
    document.querySelectorAll('.swipe i').forEach((mark,i) => mark.classList.toggle('in', i < day));
    badge.textContent = day === 3 ? 'Next week' : 'Badge in';
  };
}

const express = document.querySelector('[data-action="express"]');
if (express) {
  express.hidden = false;
  express.onclick = () => {
    const open = express.closest('.schedule').classList.toggle('open');
    document.querySelector('.schedule [role="status"]').textContent = open
      ? 'Final lap. The cement has set. You’ll be home before the feasibility study.' : 'The local makes every stop. Sometimes between stops.';
    document.querySelector('.schedule .cement').textContent = open ? 'EXPRESS OPEN' : 'Wet cement';
    express.textContent = open ? 'Take the local' : 'Skip the dig';
  };
}

const exhibits = {
  rug: ['Wind it back', 'Audit complete. The speedboat works.', 'The contract is between a rug and a speedboat.'],
  comment: ['Fold letter', '“Thank you for raising this. We have escalated your issue to a larger fish.”', ''],
  repair: ['Expense the ladder', 'Ticket closed. We’ve promoted you to Head of O-perations.', 'Expense denied. The O was a rental.'],
  snail: ['Reset track', 'The snail wins. It also arrived with its own affordable housing.', 'Both competitors have had a full charge and a small piece of lettuce.'],
};
for (const [key, [again, after, before]] of Object.entries(exhibits)) {
  const trigger = document.querySelector('[data-action="' + key + '"]');
  if (!trigger) continue;
  trigger.hidden = false;
  const label = trigger.textContent;
  trigger.onclick = () => {
    const box = trigger.closest('.public-comment, .repair, .rug, .time-trial');
    const state = box.classList.toggle({rug:'gone', comment:'replied', repair:'done', snail:'go'}[key]);
    trigger.textContent = state ? again : label;
    box.querySelector('[role="status"]').textContent = state ? after : before;
  };
}
