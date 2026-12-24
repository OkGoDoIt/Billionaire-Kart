/* The road: whatever is under the pointer lights up as one whole line. Each group of faces or marks is one stop for the Tab key, and the arrows go on inside it. */
export default function road(el) {
  let lit = null; const svg = el.querySelector('svg');
  const light = of => {
    if (of === lit) return; lit = of; for (const p of svg.querySelectorAll('.on')) p.classList.remove('on');
    const on = of ? svg.querySelectorAll(`[data-g~="${of}"]`) : []; for (const p of on) p.classList.add('on'); svg.classList.toggle('lit', on.length > 0); svg.classList.toggle('one', on.length === 1);
  };
  el.addEventListener('pointerover', e => { if (e.pointerType !== 'touch') light(e.target.closest('[data-l]')?.dataset.l ?? null); });
  el.addEventListener('pointerleave', () => light(null));
  el.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) light(e.target.closest('[data-l]')?.dataset.l ?? null); });
  el.addEventListener('focusout', () => light(null));
  el.addEventListener('keydown', e => {
    const by = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key], from = e.target.closest('[data-in]'); if (!by || !from) return;
    const all = [...el.querySelectorAll(`[data-in="${from.dataset.in}"]`)], next = all[all.indexOf(from) + by]; e.preventDefault(); e.stopPropagation(); if (next) { from.tabIndex = -1; next.tabIndex = 0; next.focus(); }
  });
}
