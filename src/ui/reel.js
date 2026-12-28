/* The link always stays a playable challenge. Only opening Highlights makes
   a movie, and the only thing sent by Share video is that local file. */
import { h, nextFocus } from './menus.js';
import { t, locale, fmtGap, canvasFont } from '../i18n/index.js';
import { fmtTime, ordinal } from '../core/util.js';
import { RACER_BY_ID } from '../content/racers.js';
import P from '../platform/platform.js';

function record(canvas, bus, name, ready) {
  let stream, recorder, sound;
  const stopTracks = () => {
    if (sound) { try { bus.disconnect(sound); } catch { /* closed with the dialog */ } }
    sound = null;
    stream?.getTracks().forEach(track => track.stop());
  };
  try {
    if (!canvas.captureStream || !globalThis.MediaRecorder || P.native && !P.has('shareVideo') && !navigator.share) return;
    const formats = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'];
    if (bus?.context.createMediaStreamDestination) formats.unshift('video/mp4;codecs="avc1.42E01F,mp4a.40.2"');
    const mimeType = formats.find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) return;
    stream = canvas.captureStream(30);
    if (bus?.context.createMediaStreamDestination) {
      sound = bus.context.createMediaStreamDestination();
      bus.connect(sound);
      stream.addTrack(sound.stream.getAudioTracks()[0]);
    }
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: P.native ? 3600000 : 5000000 });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      stopTracks();
      const type = mimeType.split(';')[0], ext = type.split('/')[1];
      if (chunks.length) ready(new File(chunks, 'billionaire-kart-' + name + '.' + ext, { type }));
    };
    recorder.onerror = () => { recorder.onstop = null; stopTracks(); };
    recorder.start();
    return cancel => {
      if (cancel) recorder.onstop = null;
      if (recorder.state !== 'inactive') recorder.stop();
      if (cancel) stopTracks();
    };
  } catch { stopTracks(); } // Recording is optional, even on browsers advertising a codec.
}

function overlay(canvas, k, time, reel, index, progress, face) {
  const { clips, trial } = reel, clip = clips[index];
  const g = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  const top = w < h ? 105 : 0, bottom = w < h ? 158 : 32;
  g.save();
  g.lineJoin = 'round'; g.strokeStyle = '#12142b'; g.textBaseline = 'middle';
  const label = (text, x, y, color, size, max = w, body = false) => {
    const font = body ? '700 ' : '';
    const family = canvasFont(body ? '"Fredoka", sans-serif' : '"Luckiest Guy", "Arial Black", sans-serif');
    g.font = font + size + 'px ' + family;
    size = Math.min(size, size * max / g.measureText(text).width);
    g.font = font + size + 'px ' + family;
    g.fillStyle = color; g.lineWidth = size * .16;
    g.strokeText(text, x, y); g.fillText(text, x, y);
  };
  // Identify the driver throughout the cuts, including a change of camera.
  const gold = '#ffd23c', white = '#fffdf5', center = w / 2;
  const portrait = face.naturalWidth > 0;
  if (portrait) {
    g.save(); g.beginPath(); g.arc(69, top + 58, 39, 0, Math.PI * 2);
    g.lineWidth = 14; g.stroke(); g.clip();
    g.fillStyle = '#' + k.racer.color.toString(16).padStart(6, '0'); g.fill();
    g.drawImage(face, 29, top + 17, 80, 80 * face.naturalHeight / face.naturalWidth);
    g.restore();
  }
  if (!trial) label(locale === 'en' ? ordinal(k.rank) : String(k.rank), portrait ? 120 : 32, top + 68, gold, 64);
  g.textAlign = 'right';
  label(fmtTime(clip.kind === 'finish' ? Math.min(clip.at, time) : time), w - 32, top + 62, white, 48);
  g.textAlign = 'center';
  const duel = clip.duel;
  if (duel) {
    // A rolling comparison to hundredths. Only the official result gets
    // millisecond precision. Never reveal the margin before the finish.
    const signed = duel.margin(time), final = time >= Math.min(clip.end, duel.line + duel.gap);
    const y = top + (w < h ? 172 : 53), max = w < h ? 568 : 616;
    const racer = slot => t(RACER_BY_ID[reel.racers[slot]].name);
    const names = t('{a} vs. {b}', { a:racer(reel.slot), b:racer(duel.slot) });
    const gap = final ? fmtGap(duel.gap) : t('{time} s', { time: Math.abs(signed).toFixed(2) });
    const leader = final ? duel.winner : signed > 0 ? reel.slot : duel.slot;
    const call = !final && (signed == null || Math.abs(signed) < .005) ? t('Too close to call')
      : t('{name} by {gap}', { name:racer(leader), gap });
    g.fillStyle = '#0a1433db';
    g.beginPath(); g.roundRect(center - max / 2, y - 33, max, 118, 28); g.fill();
    label(final ? t('Photo finish') : names, center, y + 4, white, 36, max - 48);
    label(call, center, y + 56, gold, 54, max - 48);
  } else if (time >= clip.at - .08) {
    const call = clip.kind === 'attack' ? t('Hostile Takeover') : clip.kind === 'lead' && k.rank === 1 ? t('{name} leads', { name:t(k.racer.name) })
      : clip.kind === 'jump' ? t('Moonshot mode!') : null;
    if (call) label(call, center, h - bottom - 68, gold, 53, w * .84);
  }
  const n = clips.length, span = (w - 64 - (n - 1) * 8) / n;
  for (let i = 0; i < n; i++) {
    const x = 32 + i * (span + 8);
    g.fillStyle = '#12142bbf'; g.fillRect(x, h - bottom, span, 8);
    g.fillStyle = '#ffd23c'; g.fillRect(x, h - bottom, span * (i < index ? 1 : i === index ? progress : 0), 8);
  }
  g.restore();
}

export function showReel(M, reel, card, trackId) {
  M.cover?.close();
  const previous = M.focusEl, screen = M.screen, audio = M.app.audio;
  const face = h('img', { src:RACER_BY_ID[reel.racers[reel.slot]].portrait });
  const canvas = h('canvas', { width:1200, height:630, 'aria-label':t('Highlights') });
  const close = M.btn(t('Back'), () => cover.close());
  let tall = matchMedia('(orientation:portrait)').matches, generation = 0;
  const format = M.btn('', () => { tall = !tall; switchFormat(); }, { cls:'reel-format' });
  const again = M.btn(t('Watch again'), play);
  const save = M.btn(t('Save video'), send, { cls:'go' });
  const sheet = h('div', { class:'finish-detail finish-reel', role:'dialog', 'aria-modal':true, 'aria-label':t('Highlights') },
    h('div', { class:'panel' }, canvas, h('div', { class:'reel-actions' }, close, format, again, save)));
  let frame, stop, bus, motor, file, share, poster, closed = false;
  const hidden = () => { if (document.hidden && frame) cover.close(); };
  const cover = M.cover = {
    handle(action) {
      const buttons = [close, format, again, save].filter(b => !b.hidden);
      const i = Math.max(0, buttons.indexOf(document.activeElement));
      if (action === 'back' || action === 'pause') cover.close();
      else if (action === 'confirm') buttons[i].click();
      else if (['left','up','right','down'].includes(action)) {
        nextFocus(buttons[i], buttons, action)?.focus({ preventScroll:true });
      }
      return true;
    },
    close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('visibilitychange', hidden);
      clear(); bus?.disconnect();
      canvas.width = canvas.height = 1;
      sheet.remove(); screen.el.inert = false; M.cover = null;
      screen.pauseStories?.(false);
      if (previous?.isConnected) { M.focus(previous, false); previous.focus({ preventScroll:true }); }
    },
  };
  const available = video => {
    if (closed) return;
    file = video;
    const native = P.has('shareVideo') && file.size <= 12 * 1024 * 1024 && (file.type === 'video/mp4' || P.platform === 'android');
    share = native ? 'app' : navigator.share && navigator.canShare?.({ files:[file] });
    if (!share && P.native) return;
    save.querySelector('.btn-label').textContent = share ? t('Share video') : t('Save video');
    save.hidden = false;
  };
  async function send() {
    if (share === 'app') {
      if (save.disabled) return;
      save.disabled = true;
      const ok = await P.shareVideo(file, save);
      save.disabled = false;
      save.querySelector('.btn-label').textContent = ok ? t('Share video') : t('Try again');
      return;
    }
    if (share) {
      try { await navigator.share({ files:[file] }); return; }
      catch (error) {
        if (error.name === 'AbortError') return;
        share = false;
        save.querySelector('.btn-label').textContent = P.native ? t('Try again') : t('Save video');
        if (P.native) share = true;
        return;
      }
    }
    const url = URL.createObjectURL(file);
    h('a', { href:url, download:file.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function clear() {
    generation++;
    cancelAnimationFrame(frame);
    stop?.(true); motor?.stop(); stop = file = motor = null;
    if (poster instanceof HTMLCanvasElement) poster.width = poster.height = 1;
    poster = null;
  }
  function switchFormat() {
    clear();
    const turn = generation;
    sheet.classList.toggle('tall', tall);
    canvas.width = tall ? 720 : 1200; canvas.height = tall ? 1280 : 630;
    format.querySelector('.btn-label').textContent = tall ? t('Wide') : t('Vertical');
    save.hidden = true;
    card(tall).then(async packed => {
      if (turn !== generation || !packed) {
        if (packed instanceof HTMLCanvasElement) packed.width = packed.height = 1;
        return;
      }
      if (packed instanceof HTMLCanvasElement) { poster = packed; return; }
      const image = new Image(), url = URL.createObjectURL(packed.blob);
      try { image.src = url; await image.decode(); if (turn === generation) poster = image; }
      finally { URL.revokeObjectURL(url); }
    }).catch(() => {});
    play();
  }
  sheet.onclick = e => { if (e.target === sheet) cover.close(); };
  screen.pauseStories?.(true);
  screen.el.inert = true; M.layer.append(sheet);
  document.addEventListener('visibilitychange', hidden);
  save.hidden = true;
  if (audio?.ctx?.state === 'running' && audio.sfx && audio.vol.sfx && !audio.muted) {
    bus = audio.ctx.createGain();
    bus.gain.value = .65;
    bus.connect(audio.sfx);
  }
  switchFormat();

  function play() {
    again.hidden = true;
    close.focus({ preventScroll:true });
    if (bus) motor = audio.reelMotor(bus);
    let index = 0, elapsed = 0, last, cue = false;
    const { clips } = reel, turn = generation;
    const draw = now => {
      const delta = last == null ? 0 : (now - last) / 1000;
      if (last != null && delta < 1 / 32) { frame = requestAnimationFrame(draw); return; }
      last = now;
      elapsed += Math.min(.15, delta);
      const clip = clips[index];
      if (clip) {
        // Ease into slow motion at the stripe. Hold the clock at the official time.
        const finish = clip.kind === 'finish', slow = clip.at - clip.start - .66;
        const offset = finish && elapsed > slow ? slow + (elapsed - slow) * .48 : elapsed;
        const time = Math.min(clip.end, clip.start + offset);
        try {
          const k = reel.shoot(canvas, time, clip);
          if (!file && !stop) stop = record(canvas, bus, trackId, video => { if (turn === generation) available(video); }) || (() => {});
          overlay(canvas, k, time, reel, index, Math.min(1, offset / (clip.end - clip.start)), face);
          motor?.drive(Math.min(.1, delta), k);
          if (bus && !cue && time >= clip.at) {
            const effect = { attack:'hit', jump:'trick', boost:'boost', finish:'crowd' }[clip.kind] || 'miniturbo';
            audio.sample(effect, { vol:.85, bus });
            cue = true;
          }
        } catch { cover.close(); return; }
        // Some races stop exactly as the player crosses. Give the verdict
        // a full beat even when there is no coast beyond the stripe.
        const read = clip.duel && offset < clip.duel.line + clip.duel.gap - clip.start + .65;
        if (time >= clip.end && !read) { index++; elapsed = 0; cue = false; }
      } else {
        if (motor) { motor.stop(); motor = null; }
        if (poster) canvas.getContext('2d').drawImage(poster, 0, 0);
        if (elapsed >= (poster ? 3 : .6)) {
          frame = 0; stop?.(false); stop = null;
          again.hidden = false;
          return;
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  }
}
