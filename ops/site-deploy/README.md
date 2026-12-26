# Automatic deploys to billionaire-kart.okgodoit.com

After the checks pass on `main`, CI publishes the same tested commit to GitHub Pages and to the game's home on the shared host: the online server (when the commit has `server/`) and the game files, in one request. The `deploy-okgodoit` job in `.github/workflows/checks.yml` does this:

1. Runs on `main` go one at a time, oldest first, and each one deploys, even when `main` has moved on: otherwise steady merging could keep the site from ever being updated. A run is skipped only when the live commit is already newer, so starting an old run again can never roll anything back.
2. It runs `tools/build-site.mjs` to write the game and `version.txt` to `_upload/site`. Then `tools/keep-versions.mjs` adds the versions on the [list of store builds](../../tools/store-list.mjs), and [those of the released Snaps](../../docs/native/snap.md#online-play-for-snap-players), to `_upload/site/v/`. It compares `server/src` and the files the server embeds against the commit reported by `/healthz`. Those files include `src/content/handles.js`, `src/content/racer-words.js`, `src/content/racers.js`, `src/content/cups.js`, `src/race/items.js`, `t/**/index.html`, `i18n/locales/*/links.json`, and the generated handle translations in `titles.json` and `pairs.json` for each language. If any input changed or the comparison fails, it runs `dotnet publish` to build the server in `_upload/server`. Otherwise, the server stays up to preserve active rooms.
3. It rsyncs `_upload/` to `billionaire-kart-deploy@178.128.11.103:<sha>/`, then sends `activate <sha>`.
4. It waits until `version.txt`, and `/healthz` when a server was included, report the new commit (fetched with a cache-busting query), and fails the run if they don't within a minute. It then runs `node tools/check-live-versions.mjs _upload/site` against the public domain. A failure here is after activation. Check which version is live before retrying.

**The order is the point.** The server goes live first: a database dump, migrations as `billionaire-kart-migrate`, the swap, a restart, and a health check that must report the commit. If it isn't healthy, the previous server is put back and the game files are **not** swapped. So players never get a client that expects a server that isn't there, and nobody has to remember an order by hand.

## On the host

The primary site's [nginx configuration](../nginx/billionaire-kart.conf) selects localized entry files for preview readers, even when JavaScript is disabled. Update its language map when adding a new script or language. Preserve any host-specific includes, check `nginx -t` and reload nginx after a change. Older releases fall back to the original page. After publishing, run `node tools/i18n/published-check.mjs --live` to compare the public HTML, images, clips, app data, and voice references. See [sharing](../../docs/i18n/public.md#shipping-localized-previews-and-downloads) for reader preferences.

- **`billionaire-kart-deploy`:** a system account. Its only key has `restrict,command="/usr/local/libexec/billionaire-kart-site-ssh"` (`receive.py`). That key can upload into `/var/lib/billionaire-kart-deploy/incoming` (write-only, no deletes) and request an install by SHA, nothing else. It has no shell and no sudo, and it can't write to the public folder.
- **`billionaire-kart-site.path`:** starts the root-owned installer, `/usr/local/libexec/billionaire-kart-site-install` (`install.py`), when a request appears. The installer:
  - keeps files that were hard links in the upload as one file;
  - refuses symlinks, special files, uploads over 600 MB, a server without `BillionaireKart.Server.dll`, and game files without `index.html` or a matching `version.txt`;
  - installs the server under `/opt/billionaire-kart/releases/<sha>` and the game files under `/srv/billionaire-kart/releases/<sha>`, both as root;
  - swaps each `current` link and keeps six releases of each;
  - skips any part that's already live at that commit;
  - uses a release again when its commit is still there, and gives it the `v/` of the new upload, because the versions kept for store builds follow the list on `main` and not the commit;
  - goes by arrival, not by SHA: the receiver stamps each request, and when several are queued only the newest goes live. The older ones are reported as superseded and their uploads deleted, so an older commit never lands on top of a newer one;
  - writes `/var/lib/billionaire-kart-deploy/results/<sha>.json`.

  It takes `/run/lock/billionaire-kart.lock`, the same lock as `ops/deploy.sh`.

## Setup and keys

- **Set up or refresh the host:** `ops/site-deploy/setup.sh ~/.ssh/billionaire-kart-ci.pub`. It needs root SSH and is safe to re-run. CI never updates the receiver or the installer, so re-run this after changing anything in this folder.
- **The private key** is the repository secret `OKGODOIT_DEPLOY_KEY`. Without it, the deploy job fails, so the domain can't go stale quietly.
- **To rotate the key:**
  1. Make a new ed25519 key.
  2. Re-run `setup.sh` with the new public key.
  3. Run `gh secret set OKGODOIT_DEPLOY_KEY < <new private key>`.
- **`known_hosts`** pins the host's ed25519 key. It was checked against the key Roger's Mac already trusted. If the host is rebuilt, replace it.
- **The game will check the server itself.** With the online work, the Online button appears only when `/healthz` answers with a protocol version the client supports, so a server that is down or out of date never shows players a broken button. (Requested from the online session for its PR.)
- **To roll back the website**, run `ops/deploy.sh --site-only <sha>` from an up-to-date checkout. This rebuilds the retained games from the selected commit and current main without restarting rooms. A raw symlink change can strand a newer app.
- **If the server also needs to roll back**, choose a commit supporting the room rules, routes, message meanings, and controller inputs of every submitted game. Check the [review plan](../../docs/native/offline-updates.md#keeping-an-apple-submission-playable-through-review) first. Run `ops/deploy.sh <sha>` and confirm the selected app and a current browser can host and join each other. Protocol numbers alone cannot prove this.

## Downloadable announcers

A native build knows the exact content hash of its spoken lines. Its first launch in another language can come much later. On activation, `install.py` retains previous voice packs as hard links under `i18n/packs/voices`, including on rollback. Only regular files named by their verified SHA-256 digest qualify. A changed recording has a new name, so both editions can continue to use the one they shipped with. Unchanged files kept in the upload follow normal release retention.

Run `python3 -B ops/site-deploy/test_voices.py` before installing a new host script. The online service reads this directory under `Kart:SiteRoot` and serves the matching `/api/voices/{hash}` to native apps. A retained browser version reads the shared site directory. Never include voice packs in `bundle.json` or the compatibility check.
