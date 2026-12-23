import {tvGuide} from './guide.js';
import {chose} from '../../src/site/visits.js';

const by = id => document.getElementById(id);
const primary = by('primary'), group = primary.closest('.installGroup'), stage = group.closest('.stage');
// The site builder fills the picker from the same public inventory as the homepage.
// Match only destinations in that inventory. There is no separate list of releases.
const guides = {};
for (const option of by('platform').options) {
  const url = new URL(option.value, location.href);
  const key = url.pathname.match(/\/download\/(\w+)\/$/)?.[1];
  if (key && (url.origin === location.origin || url.origin === 'https://billionaire-kart.okgodoit.com')) {
    guides[key] = url.href;
  }
}
const {menu, panel} = tvGuide(guides);
group.insertAdjacentHTML('beforeend', menu);
stage.insertAdjacentHTML('afterend', panel);
const guide = by('guide'), options = by('options'), list = by('methods');
const buttons = [...list.querySelectorAll('[data-route]')];
primary.hidden = false;
let current = null;

const ua = navigator.userAgent;
const mac = /Mac/.test(navigator.platform) || /Macintosh/.test(ua);
const ipad = /iPad/.test(ua) || (mac && navigator.maxTouchPoints > 1);
const iphone = /iPhone|iPod/.test(ua);
const ios = ipad || iphone;
const initial = ios ? 'ios' : /Android/i.test(ua) ? 'android' : mac ? 'mac' : 'chrome';
const os = navigator.platform+' '+ua;
const preferred = initial==='mac' ? 'mac' : /Steam Deck|SteamOS/i.test(os) ? 'steam'
  : /Win(dows|32)/i.test(os) ? 'windows' : /Linux/.test(os) && initial==='chrome' ? 'linux' : null;
const active = {
  wireless:initial,
  cable:['mac','chrome'].includes(initial) ? 'computer' : initial,
  controller:ios || initial==='android' ? 'app' : 'pair',
  friends:'phones'
};
// Links from the homepage name the task, even when the device default differs.
const destinations = [
  ['#phone-controller', 'controller', 'pair'],
  ['#app-controller', 'controller', 'app'],
  ['#friends', 'friends', 'phones'],
  ['#gamepads', 'friends', 'pads']
];
function syncLink() {
  const next = !guide.hidden && destinations.find(([,topic,value]) =>
    topic === current?.dataset.route && value === active[topic]);
  const hash = next ? next[0] : '';
  if (hash !== location.hash && (hash || destinations.some(([id]) => id === location.hash))) {
    history.replaceState(history.state, '', location.pathname + location.search + hash);
  }
}
// The translation, its fonts, and the pictures arrive after the jump and move
// the steps. Stay at the heading until the reader does something.
const settle = new ResizeObserver(() => guide.scrollIntoView({block:'start', behavior:'instant'}));
for (const type of ['wheel','touchstart','pointerdown','keydown'])
  window.addEventListener(type, () => settle.disconnect(), {capture:true, passive:true});
function followLink() {
  const target = destinations.find(([id]) => id === location.hash);
  // Back can lead to the same page without a section.
  if (!target) { if (!location.hash && !guide.hidden) close(false); return; }
  const [,topic,value] = target;
  active[topic] = value;
  if (topic === 'controller') choseController = true;
  showSteps(buttons.find(b => b.dataset.route === topic));
  settle.observe(stage);
  settle.observe(guide);
}
const instructions = by('instructions');
// Never show a target outline over a missing picture. The text still works
// on its own if a screenshot is unavailable.
instructions.addEventListener('load', event => {
  if (event.target.matches('.tvCrop img')) event.target.parentElement.classList.add('loaded');
}, true);
instructions.addEventListener('error', event => {
  if (event.target.matches('.tvCrop img') && !event.target.dataset.fallback) event.target.closest('.tv-shot').remove();
}, true);
let desktop = initial === 'mac' ? 'mac' : 'chrome';
let choseController = false;
function display(option) {
  active[option.name] = option.value;
  option.checked = true;
  for (const panel of instructions.querySelectorAll('[data-variant]')) {
    panel.hidden = panel.dataset.variant !== option.value;
  }
  // Record a task with a link of its own by that link. The others say which device's steps are open.
  const link = destinations.find(([,topic,value]) => topic === option.name && value === option.value);
  if (link) chose(link[0].slice(1)); else chose(option.name, option.value);
}

function fit() {
  stage.style.removeProperty('margin-bottom');
  if (!options.hidden) {
    const extra = options.getBoundingClientRect().bottom - stage.getBoundingClientRect().bottom + 24;
    if (extra > parseFloat(getComputedStyle(stage).marginBottom)) stage.style.marginBottom = extra + 'px';
  }
}

function close(focus = true) {
  options.hidden = guide.hidden = true;
  current = null;
  syncLink();
  primary.setAttribute('aria-expanded', 'false');
  fit();
  if (focus) primary.focus();
}

function showMenu(focusChoice = false) {
  guide.hidden = true;
  options.hidden = false;
  syncLink();
  primary.setAttribute('aria-expanded', 'true');
  fit();
  if (focusChoice) (current || buttons[0]).focus({preventScroll:true});
  options.scrollIntoView({block:'nearest'});
}

function showSteps(button) {
  current = button;
  const topic = button.dataset.route;
  options.hidden = true;
  guide.hidden = false;
  primary.setAttribute('aria-expanded', 'true');
  by('how').textContent = button.dataset.title;
  instructions.replaceChildren(by('steps-'+topic).content.cloneNode(true));
  const host = active.wireless === 'chrome' ? 'computer' : active.wireless;
  // Each task starts with a fresh template. Keep just the current host's actions.
  for(const node of instructions.querySelectorAll('[data-host]')) {
    if(node.dataset.host===host)node.replaceWith(...node.childNodes);
    else node.remove();
  }
  const app = active.wireless === 'android' ? 'android' : 'ios';
  for(const node of instructions.querySelectorAll('[data-app]')) node.hidden = node.dataset.app !== app;
  if(preferred) for(const links of instructions.querySelectorAll('.tvPlatforms')){
    const first = links.querySelector('.'+preferred);
    if(first) links.prepend(first);
  }
  for (const node of instructions.querySelectorAll('[data-device]')) {
    node.textContent = ipad ? 'iPad' : iphone ? 'iPhone' : 'iPhone or iPad';
  }
  for (const node of instructions.querySelectorAll('[data-home]')) node.hidden = ipad;
  for (const node of instructions.querySelectorAll('[data-ipad]')) node.hidden = iphone;
  for (const node of instructions.querySelectorAll('[data-mac]')) node.hidden = initial !== 'mac';
  display(instructions.querySelector('input[value="'+active[topic]+'"]'));
  fit();
  by('how').focus({preventScroll:true});
  syncLink();
  guide.scrollIntoView({block:'nearest'});
}

instructions.addEventListener('change', event => {
  const option = event.target;
  if (!option.matches('.tv-choices input')) return;
  display(option);
  syncLink();
  // A new source carries over to the other connection style. Keep an explicit
  // controller choice and the last desktop method when switching back.
  if (option.name === 'controller') choseController = true;
  if (option.name === 'wireless' || option.name === 'cable') {
    if (option.name === 'wireless') {
      active.cable = ['mac','chrome'].includes(option.value) ? 'computer' : option.value;
      if (active.cable === 'computer') desktop = option.value;
    } else active.wireless = option.value === 'computer' ? desktop : option.value;
    if (!choseController) active.controller = ['ios','android'].includes(active.cable) ? 'app' : 'pair';
  }
});

primary.onclick = event => options.hidden && guide.hidden ? showMenu(event.detail === 0) : close();
primary.onkeydown = event => {
  if (event.key === 'ArrowDown') {event.preventDefault(); showMenu(true);}
};
for (const button of buttons) button.onclick = () => showSteps(button);
by('previous').onclick = () => showMenu(true);
guide.querySelector('.dismiss').onclick = () => close();
list.onkeydown = event => {
  const i = buttons.indexOf(document.activeElement), n = buttons.length;
  const next = {ArrowUp:(i+n-1)%n, ArrowDown:(i+1)%n, Home:0, End:n-1};
  if (i >= 0 && Object.hasOwn(next,event.key)) {
    event.preventDefault();
    buttons[next[event.key]].focus();
  }
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && (!options.hidden || !guide.hidden)) close();
});
function outside(event) {
  if (!options.hidden && !group.contains(event.target) && !guide.contains(event.target)) close(false);
}
document.addEventListener('click', outside);
document.addEventListener('focusin', outside);
window.addEventListener('resize', fit);
window.addEventListener('hashchange', followLink);
if (location.hash) followLink();
