'use strict';
/* Options can list the computer's sound outputs by name (src/audio/output.js). Chromium tells a page their names only if it
   may use the microphone or choose a speaker, and asks Electron without asking the player. The answer here is yes to the
   names alone: a request for the microphone itself is another question, which main.js always refuses. */
const mayName = (perm, mediaType) => perm === 'speaker-selection' || (perm === 'media' && mediaType === 'audio');

module.exports = { mayName };
