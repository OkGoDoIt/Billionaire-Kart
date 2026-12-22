/* Optional local announcer. Use only a voice already on the device. Do not send
   game text or player information to a speech service. The recorded announcer
   stays available when Web Speech is missing, remote-only, or fails to start. */
import { locale, matchLanguage, t } from '../i18n/index.js';
import { TRACK_BY_ID } from '../content/tracks.js';

const lines = {
  count_3: 'Three!', count_2: 'Two!', count_1: 'One!', go: 'Go!',
  final_lap: 'Final lap!', finish: 'Finish!', winner: 'Winner!', first_place: 'First place!',
  you_win: 'You win!', champion: 'Champion!', cup_over: 'What a cup!',
  rocket_start: 'Rocket start!', nice_start: 'Nice start!', title: 'Billionaire Kart!',
};
export function scriptFor(id) {
  const name = id.startsWith('track_') && TRACK_BY_ID[id.slice(6)]?.name;
  return name ? name + '!' : lines[id];
}

export class Announcer {
  stop() {
    clearTimeout(this.timer);
    if (!this.current) return;
    this.current = null;
    try { speechSynthesis.cancel(); } catch { /* Already stopped. */ }
  }
  play(id, delay, volume, fallback) {
    if (locale === 'en') return false;
    this.stop();
    try {
      const source = scriptFor(id), text = t(source);
      if (!text || (text === source && id !== 'title' && !id.startsWith('track_'))) return false;
      const voice = globalThis.speechSynthesis?.getVoices().find(v => v.localService && matchLanguage(v.lang) === locale);
      if (!voice) return false;
      const cue = new SpeechSynthesisUtterance(text);
      cue.voice = voice;
      cue.lang = voice.lang;
      cue.volume = Math.min(1, volume);
      cue.rate = id.startsWith('count_') ? 1.12 : 1;
      let started = false;
      cue.onstart = () => { started = true; };
      cue.onend = () => { if (this.current === cue) this.current = null; };
      cue.onerror = () => {
        if (this.current !== cue) return;
        this.current = null;
        if (!started) fallback();
      };
      const speak = () => {
        this.current = cue;
        try { speechSynthesis.speak(cue); } catch { cue.onerror(); }
      };
      if (delay > 0) this.timer = setTimeout(speak, delay * 1000);
      else speak();
      return true;
    } catch { return false; }
  }
}
