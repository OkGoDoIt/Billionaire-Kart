# Announcer recordings

Translate the exact English lines in `i18n/locales/<tag>/voice.json`. Keep both edition-specific course names. The game uses the original English assets for English. A game never sends a script or player data to the voice provider.

Set `ELEVENLABS_API_KEY` in the shell, then use `node tools/i18n/record.mjs es` or `node tools/i18n/record.mjs es go,count_1`. This spends ElevenLabs credits on missing lines only. The generator uses the existing Charlie voice, trims silence with FFmpeg, and fits each count inside its beat. It retains raw takes in the system temporary directory. Listen to the result before release. Pay close attention to course names, the timing of the count, and any unintended spoken direction.

Keep a reviewed MP3 take under its language tag. Its filename is the SHA-256 of the spoken text in the keyed voice catalog, followed by .mp3. Changing a line invalidates that recording. The original remains available for an editor to recover.

The build emits a single optional download per language and edition, with separate tracks for Cupertino and WeWere. Device speech and then the standard recording provide fallback. No executable includes the translated audio files.

Run `npm run i18n:check` to match the script and audio IDs to the two game editions. Run `node tools/audio-check.mjs` to exercise decoding, playback, and the cache. When a new recording is missing, the player can use a device-local voice or the original English clip, and the release check flags the gap.

Each game language file points to a digest. The web build hosts both editions under `i18n/packs/voices/`. Bundled clients use the same approved API host as other game requests and ask for `/api/voices/{hash}`. An offline restart can reuse a verified download. Never use a name, a culture cookie, or a location header to choose an edition.
