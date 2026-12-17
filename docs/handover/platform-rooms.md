# Invitations and nearby rooms

The host's Share link opens a four-letter room address under `/r/`. Its preview shows the host's room name, racer, and room code. The previous `/play?room=` links still work. A player can also paste a code during menu transitions.

The Online and Join screens show friends' rooms on the same network. In Rules, **Who can join** starts at **Nearby and invited**. **Invited only** removes the listing and is remembered for later rooms. The game skips discovery when it knows a device is on cellular data. Browsers that cannot report the connection type rely on the server's network checks.

A name a player enters is theirs to choose. The game rejects automatic suggestions matching a signed-in Game Center alias and excludes the online player key from progress links.

## Checks on December 16

- All 81 server tests passed against local PostgreSQL. The room cases in `node tools/platform-check.mjs --only rooms` passed in the combined build.
- Two local players created, joined, and reopened rooms with touch and mouse. Checked the nearby switch from both sides, reloaded with discovery off, and rejoined with a 16-character name. The console stayed clear at phone, landscape phone, tablet, and desktop sizes.
- [Screenshots](../../screenshots/pr-platform-rooms) compare the previous release with these menus. The message examples render the actual link metadata and image in a local preview. A live messaging app, physical camera, and native share sheet still need device checks.
