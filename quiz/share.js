// A driver link always previews its license. A canceled share stays canceled.
const button = document.querySelector('.pass button');
const statusLine = document.querySelector('[role=status]');
// The deferred script can run while the selected language is still loading.
// Wait before enabling the button, never inside the share gesture itself.
import('../src/site/public.js').then(() => { button.hidden = false; });
if (!navigator.share) button.textContent = 'Copy link';
button.addEventListener('click', async () => {
  const url = document.querySelector('meta[property="og:url"]').content;
  statusLine.replaceChildren();
  if (navigator.share) {
    try { await navigator.share({ title: document.querySelector('[property="og:title"]').content, url }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    statusLine.textContent = 'License link copied!';
  } catch {
    const field = document.createElement('input');
    field.readOnly = true;
    field.value = url;
    field.setAttribute('aria-label', 'Copy your license link');
    statusLine.append(field);
    field.select();
  }
});
