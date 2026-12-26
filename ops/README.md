# Hosting and deploys

The game is served at **https://billionaire-kart.okgodoit.com** from Roger's shared side-projects host (DigitalOcean `side-projects-2026`, `178.128.11.103`), beside his other sites. That host's own rules are in the `rogerpincombe.com` repository (`docs/OPERATIONS.md`): one nginx and one PostgreSQL shared by every project, and each project gets its own Unix accounts, database, port, directories, and service. No containers.

The old address, okgodoit.github.io/Billionaire-Kart, is still published from `main` by CI, but `src/moved.js` forwards everyone who opens it to the new address and carries their saved progress along. Both addresses serve the folder `tools/build-site.mjs` assembles. Online play only works on the okgodoit.com address, because that is where the server is.

| This project's | Is |
|---|---|
| Service | `billionaire-kart.service`, listening on `127.0.0.1:5105` |
| Accounts | `billionaire-kart` (runs the app), `billionaire-kart-migrate` (owns the database, runs migrations) |
| Database | `billionaire_kart` (local peer authentication, no password) |
| Game files | `/srv/billionaire-kart/releases/<commit>`, live one at `/srv/billionaire-kart/current` |
| Server app | `/opt/billionaire-kart/releases/<commit>`, live one at `/opt/billionaire-kart/current` |
| Settings | `/etc/billionaire-kart/app.env`; the admin sign-in secret is in `/etc/billionaire-kart/secrets.env` |
| Cookie keys | `/var/lib/billionaire-kart/keys` |
| City and network databases | `/var/lib/billionaire-kart/cities` (about 135 MB; the app fetches each month's by itself, [docs/analytics.md](../docs/analytics.md#cities)) |
| Database dumps | `/var/backups/billionaire-kart` (nightly, and before every migration; 14 days kept) |
| Certificate | `/etc/letsencrypt/live/billionaire-kart`, renewed by the host's certbot timer |
| Logs | `journalctl -u billionaire-kart`, `/var/log/nginx/billionaire-kart.*.log` |

nginx serves the game's files itself and passes `/api`, `/ws`, `/admin`, and `/healthz` to the app. If the app is down the game still loads and plays offline modes. A page opened inside Threads, Instagram, or a similar app is the exception: the server shows its visitor out to the phone's own browser ([how](../docs/in-app-browsers.md)). If the app is down, they get the normal page.

The game files include `/.well-known/apple-app-site-association`, which lets the iPhone and iPad app open the game's links. It has no file extension, so the nginx file gives it its JSON type; a host set up before that block was added needs `ops/deploy.sh --setup` once.

Each release also holds two files that nobody links to ([docs/native/offline-updates.md](../docs/native/offline-updates.md)). `race.txt` is the race version: the online server reads it from `/srv/billionaire-kart/current` every two seconds (`Kart:SiteRoot`) and accepts that version and the kept versions below, so a site-only deploy and a rollback count by themselves. `/healthz` shows it as `race`; `null` there means the server cannot read the file and checks nothing. `bundle.json` lists every file with its hash, and the installed apps update from it.

`v/<race version>/` in a release is a complete copy of an older version of the game, kept because a build in an app store carries it and cannot update itself. Browsers load that copy. Fixed builds can play together when deployment records matching rules in `v/<race version>/rules.txt` and their catalogs and private play support agree. The [list of store builds](../tools/store-list.mjs) names them, apart from [those of the released Snaps](../docs/native/snap.md#online-play-for-snap-players), every deploy builds them again, and `/healthz` shows them as `kept`. nginx needs no setup to serve them; the block for `/v/` in its file (apply it once with `ops/deploy.sh --setup`) only sends an address that is no longer kept to the current game. Run `ops/site-deploy/setup.sh` again before the first line goes on the list: the installer from before kept versions loses them when a commit that is still on the host is deployed again, as in a rollback, and stores their shared files twice (about 27 MB for each).

To take back a bad release, revert it on `main` or deploy an older commit by hand (pointing `current` at an older release by hand also takes back its `v/` folder, so a store build added since cannot race until the next deploy). Browsers and apps that have updated to the bad one follow the site back.

## Deploying

Deploys happen by themselves. After the checks pass on `main`, CI publishes the game files here and to GitHub Pages, and ships the server app too when its sources changed ([site-deploy/README.md](site-deploy/README.md)). The server goes first; if it does not come up healthy the previous one is put back and the game files are not swapped.

To deploy by hand (CI is down, or a commit that is not on `main`):

```bash
ops/deploy.sh              # origin/main: game files and server app
ops/deploy.sh <git-ref>    # that commit instead
ops/deploy.sh --site-only  # only the game files; never restarts the server
ops/deploy.sh --setup      # (re)apply host setup after changing provision.sh, the nginx file, or the service unit
```

It builds from the named commit and hands the result to the same installer CI uses, so there is one go-live path. Needs root SSH to the host, `rsync` 3 (`brew install rsync`), the .NET 10 SDK, and Node.

Rooms live in the server's memory, so a server restart ends races in progress (`/healthz` shows `rooms`, `racing`, and `players`). A restart waits up to 25 seconds for races to finish (`ShutdownDrainSeconds` in the admin).

The host installs system updates by itself, and those can restart nginx and PostgreSQL too, which cuts every race off. So they run at about 3:30 am Pacific, and only once no online race is going, or after an hour of waiting ([updates/](updates/), applied with `ops/deploy.sh --setup`). `journalctl -u apt-daily-upgrade` shows when they waited.

nginx sends the `.gz` files that `tools/compress-site.mjs` puts beside the game's text files, so it need not compress the game for every new player.

## Admin

`https://billionaire-kart.okgodoit.com/admin`. Sign in with the secret from the host:

```bash
ssh root@178.128.11.103 cat /etc/billionaire-kart/secrets.env
```

There is one admin and one secret. The sign-in page is built for a password manager: the first time on a device, paste the secret and let the browser save it (it is filed under the name `admin`); after that the browser fills it with Face ID, Touch ID, or the device's own unlock. A sign-in lasts 30 days from the last visit. To change the secret, edit `Kart__AdminToken` in that file and restart the service; every device then asks once more.

Every tunable number (lobby timers, CPU fill, rating constants) is edited there and takes effect at once.

The **Analytics** page there shows who is playing, what they race, and how it goes, from the game's own first-party analytics (no outside service). What is recorded and how to query it: [docs/analytics.md](../docs/analytics.md).

## What is not here

Backups are the host's weekly snapshots plus the local dumps above. There is no off-site copy and no point-in-time recovery; the data is ratings and race results, which can be lost without harming anyone. Deploys are run by hand, not by CI.
