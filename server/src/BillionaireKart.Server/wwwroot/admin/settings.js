/* The settings page. Each setting is saved by itself and in its place: the answer appears beside it, the page does not
   move, and whatever was changed in the other settings and not saved yet stays. Without scripts the form is posted as
   usual, and the page comes back at the setting. */

function say(form, text) {
  form.querySelector('.value .error, .value .notice')?.remove();
  const p = document.createElement('p');
  p.className = 'error'; p.setAttribute('role', 'alert'); p.textContent = text;
  form.querySelector('button').before(p);
}

document.addEventListener('submit', async ev => {
  const form = ev.target.closest('form.setting');
  if (!form) return;
  ev.preventDefault();
  const button = form.querySelector('button');
  if (button.disabled) return;
  const sent = new URLSearchParams(new FormData(form));
  button.disabled = true;
  let answer = null, signedOut = false;
  try {
    const response = await fetch(form.action, { method: 'POST', body: sent });
    signedOut = response.redirected && new URL(response.url).pathname === '/admin/signin';
    // the server answers with the whole page: only this setting is taken from it
    if (response.ok) answer = new DOMParser().parseFromString(await response.text(), 'text/html').getElementById(form.id);
  } catch { /* no connection: said below */ }
  button.disabled = false;
  if (!answer) return say(form, signedOut ? 'Not saved. Sign in again on another tab, then save.' : 'Not saved. Check the connection, then save again.');
  form.replaceWith(answer);
  const wrong = answer.querySelector('.error');
  (wrong ? answer.querySelector('input:not([type=hidden]), textarea, select') : answer.querySelector('button')).focus({ preventScroll: true });
  answer.scrollIntoView({ block: 'nearest' });
});
