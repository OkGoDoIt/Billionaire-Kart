# Keeping TestFlight players online

## December 16

Before the next change to race code, register TestFlight 1642 from 18412e44 and record build 1550 from 65ad9be2 explicitly. Check the current race and the accepted versions in /healthz after deployment. The older entries stay. This maintenance update changes neither the game nor the server.

The version check exercised an older store build in a local room with a website player. It also covered deploys during a race, moving back to the current site, and a kept copy that fails to load. The picture in screenshots/pr-keep-1642 is from that local check.

Both Apple builds of 1642 are valid for internal testing. Rebuilding 1550 confirmed it uses the same race files as 1580. Both are now explicit, and the site needs only one kept copy for those two builds.

Build 1645 (48528b25) includes the title music fix. Apple has accepted the iPhone and iPad upload. The Mac uses that same registry entry. The deployed race is still 0e6d1272d19cb9. No intervening change affected the race files.
