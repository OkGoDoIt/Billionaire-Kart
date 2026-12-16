/* Development: ?phones=1 pairs phones with the game and lists them in a corner, until the game has a screen for it. */
export async function show(app) {
  const el = Object.assign(document.createElement('div'), { id: 'phones-panel', style: 'position:fixed;right:8px;top:8px;z-index:99;width:150px;font:600 12px/1.4 system-ui;color:#fff;background:#000c;padding:8px;border-radius:8px;white-space:pre-wrap;pointer-events:none' });
  const code = el.appendChild(document.createElement('div')), text = el.appendChild(document.createElement('div'));
  document.body.appendChild(el);
  let drawn = null;
  const draw = async p => {
    text.textContent = [`${p.code || ''} ${p.link} ${p.why || ''}`, ...p.list().map(s => `${s.device}: player ${s.player || '-'}, ${s.state}`)].join('\n');
    if (p.url !== drawn) { drawn = p.url; code.innerHTML = await p.qr(); }
  };
  const phones = await app.openPhones();
  phones.onChange = draw; draw(phones);
}
