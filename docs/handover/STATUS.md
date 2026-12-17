# Release status, December 16, 2026

Check the open pull requests, main runs, /version.txt, and /healthz before starting. One lead owns merging, deployment, and TestFlight. Please coordinate on #65 and leave these to the current lead.

- TestFlight 1642 (18412e44) is valid for internal testers on iPhone, iPad, and Mac. #504 registers it before the race changes. #502 restores early title music, and #503 fixes a timing check.
- The next combined release is being checked on codex/keep-testflight-1642. It integrates problem reports, driver identification, and the phone controller work. Check the latest commits on each branch before combining. A change under server/ requires a check for live rooms first.
- Only the owner can confirm Datacenter Dash online on a physical iPhone, plain white smoke, and continued music playback. Both 1.0.0 store listings have copy and screenshots, with no builds attached. Leave review and release to the owner.
- Keep GitHub checks short. Run npm test locally. The first long run passed the version, home, service worker, and network checks. A separate mobile check missed two upward flicks and is under investigation.

The remaining [platform work](native-overview.md) follows 1.0.0. Keep TV paused.
