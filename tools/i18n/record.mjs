/* Record only missing translations with Charlie, the English game's voice.
   ELEVENLABS_API_KEY=… node tools/i18n/record.mjs es [go,count_1]
   Specify "all" to record all languages. No running game ever calls this API.
   For a retake, add a unique name, e.g. node tools/i18n/record.mjs ja count_3 jp-three-2
   Listen to the MP3 under the printed review directory, then copy an approved
   file to the same i18n/recordings/<tag>/ path in this checkout and rebuild packs.
   Track IDs can yield two recordings. Review the regular and Store names separately. */
import { existsSync, readFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { languages } from '../../src/i18n/index.js';
import { digest, lines, storeLines, recordingFile } from './voices.mjs';
import { takeSlot } from '../slot.mjs';

const [tag, only, take] = process.argv.slice(2);
if (take && (tag === 'all' || !only || !/^[a-z0-9-]+$/.test(take)))
  throw Error('For a retake, pass one language, a comma-separated list of IDs, and a take name');
if (only && only.split(',').some(k=>!Object.hasOwn(lines,k))) throw Error('Unknown cue ID');
if (tag !== 'all' && (!Object.hasOwn(languages, tag) || tag === 'en')) throw Error('Choose a language or all');
const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw Error('Set ELEVENLABS_API_KEY');
const voice = 'IKne3meq5aSn9XLyUdCD';
const model = 'eleven_v4';
// Key pronunciation guidance by the exact localized voice.json text. Only the
// recording request and its raw cache use phonetics. Shipped clips always use
// the display text for identity, including when the pronunciation changes.
const pronunciation = JSON.parse(readFileSync(new URL('./pronunciation.json', import.meta.url)));
// Auditions stay outside the checkout. Only a reviewed take should replace a shipped clip.
const output = take ? join(tmpdir(), 'bk-announcer', 'reviews', take) : '.';
const raw = join(tmpdir(), 'bk-announcer', model, voice, take || '');
if (take) console.log('Review recordings in',output);
mkdirSync(raw, { recursive:true });
let credits = 0, recorded = 0;
async function render(text, lang, context) {
  const path = join(raw, lang + '-' + digest(text) + '.mp3');
  if (existsSync(path)) return readFileSync(path);
  for (let i = 0; ; i++) {
    const response = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + voice + '?output_format=mp3_44100_128', {
      method:'POST', headers:{ 'xi-api-key':key, 'content-type':'application/json' },
      body:JSON.stringify({ text:'[excited] ' + text, language_code:lang, model_id:model,
        ...(take && {previous_text:context}),
        ...(take?.startsWith('both-') && {next_text:context}),
        voice_settings:{ stability:0.5, similarity_boost:0.8 } }),
      signal:AbortSignal.timeout(60000),
    });
    if (response.status === 429 && i < 4) { await wait(3000 * (i + 1)); continue; }
    if (!response.ok) throw Error('Recording failed (' + response.status + ') for ' + lang + ' ' + text);
    const data = Buffer.from(await response.arrayBuffer());
    if (!data.length) throw Error('Empty voice response');
    credits += Number(response.headers.get('character-cost') || 0);
    writeFileSync(path, data);
    return data;
  }
}

// Remove silence at both ends without touching the pauses between words.
// Keep the count inside one beat. Reject improbable takes for a second listen.
function finish(input, id) {
  const rate = 44100;
  const ffmpeg = (data, args) => execFileSync('ffmpeg', ['-v','error','-threads','1', ...args,'pipe:1'], { input:data, maxBuffer:8<<20 });
  const samples = ffmpeg(input, ['-i','pipe:0','-ar',String(rate),'-ac','1','-af',
    'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.01,areverse,silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.05,areverse','-f','f32le']);
  let peak = 0;
  for (let i = 0; i < samples.length; i += 4) peak = Math.max(peak, Math.abs(samples.readFloatLE(i)));
  const duration = samples.length / 4 / rate;
  const count = id.startsWith('count_');
  if (!peak || duration < .14 || duration > (count ? 1.18 : 5)) throw Error('Review duration ' + duration.toFixed(2));
  const tempo = count ? Math.max(1, duration / .82) : 1;
  const gain = Math.min(4, .85 / peak);
  return ffmpeg(samples, ['-f','f32le','-ar',String(rate),'-ac','1','-i','pipe:0','-af',
    'volume=' + gain + ',afade=t=in:d=0.004' + (tempo > 1 ? ',atempo=' + tempo : ''),
    '-map_metadata','-1','-c:a','libmp3lame','-b:a','96k','-f','mp3']);
}

await takeSlot('announcer');
const exceptions = [];
for (const language of tag === 'all' ? Object.keys(languages).filter(k => k !== 'en') : [tag]) {
  const script = JSON.parse(readFileSync('i18n/locales/' + language + '/voice.json'));
  const context = [lines.final_lap,lines.nice_start,lines.cup_over,lines.champion].map(s=>script[s]).join(' ');
  const queue = new Map();
  for (const [id, source] of [...Object.entries(lines), ...Object.entries(storeLines)]) {
    if (only && !only.split(',').includes(id)) continue;
    const text = script[source];
    if (typeof text !== 'string' || !text.trim()) throw Error('Missing ' + source);
    const path = recordingFile(output, language, text);
    if (!existsSync(path)) queue.set(path, { text, id });
  }
  const pending = [...queue];
  async function worker() {
    while (pending.length) {
      const [file, { text, id }] = pending.shift();
      const spoken = pronunciation[language]?.[text] ?? text;
      const data = await render(spoken, language.split('-')[0], context);
      try {
        const audio = finish(data, id);
        mkdirSync(dirname(file), {recursive:true});
        writeFileSync(file + '.tmp', audio);
        renameSync(file + '.tmp',file);
        recorded++;
      } catch (e) { exceptions.push({language,id,text,reason:e.message}); }
    }
  }
  await Promise.all([worker(),worker()]);
  console.log(language, recorded, 'recordings completed,', credits, 'credits reported,', exceptions.length, 'for review');
}
if (exceptions.length) { console.error(exceptions); process.exitCode = 1; }
