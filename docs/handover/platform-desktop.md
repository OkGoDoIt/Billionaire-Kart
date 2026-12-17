# Desktop apps

The Linux, Windows, and Mac branches meet at `e8e02d12`. Keep the manual Apps workflow, the crash queue and its opt-out, both halves of phone pairing, the room links, and the controller flow together.

## Playing on a shared computer

Change name can offer an OS first name as a local choice. Opening the editor leaves the field alone. Steam and Game Center aliases stay out of suggestions. A player can still type the name they want.

Each Steam account uses its own browser storage, cookies, save folder, and crash reports. Configure Steam Auto-Cloud with **only** the two patterns in [Steam](../native/steam.md). The online player file, room name, and settings stay local. A support copy removes the Steam number from paths, including older log lines.

Test packages identify as development copies, use localhost, and skip automatic updates. A Developer ID Mac download and Windows or Linux release packages still update. A local test feed is available for testing the updater itself. The build uses cached Electron archives when `BK_ELECTRON_ZIP_DIR` is set.

## Local checks on December 16

- The first desktop unit run passed 145 tests. The manifest test required a bundled game and passed after packaging.
- At `192820d6`, 54 focused desktop tests and `node tools/platform-check.mjs --only rooms` passed. They cover the Steam account split, filtering records in both directions, redaction, and the absence of first names and service aliases from room messages until a player enters a name.
- The integrated editor at `47b8e41e` was checked with synthetic data at widths of 390, 844, 1024, and 1280 pixels. All 16 wide letters fit while editing. Typed names saved and the console stayed clear. The option was present and the field stayed empty until edited. Arrow keys and Enter did not select the native list entry in headless Chromium. Check that interaction on a device.
- `node tools/platform-check.mjs --only linux`, `--only windows`, and `--only mac` passed. These use synthetic shells. They covered update notices, sound outputs, support details, graphics recovery, and the transition back to a race after another window took focus.
- Built Linux x64, Windows x64, and Mac arm64 packages offline from cached Electron archives with a game stamped at `e8e02d12`. The Windows cross-build lacks the native Windows helper. The ad hoc Mac package reached the title and drove 5.1 seconds of a race in a temporary offline profile. The [title](../../screenshots/pr-desktop/title.png) and [race](../../screenshots/pr-desktop/race.png) are reduced copies from that run.
- The inherited [desktop](../../screenshots/pr-windows/options-desktop.webp), [tablet](../../screenshots/pr-windows/options-tablet.webp), and [phone](../../screenshots/pr-windows/options-phone.webp) pictures show the Options layout. They do not establish that the installed Windows app draws.

## Windows 11 ARM runner

On the first integrated run at `47b8e41e`, Windows setup covered the desktop and received the test's Share keystrokes. The app cancelled before asking Windows to share. The unpackaged check now waits for the actual Electron menu to open and selects its enabled Share item inside the app. It checks both the request to Windows and the reply to the page. With setup on top, screenshots alone cannot confirm the Share window appeared. No setup prompts need answers.

The download installed and kept its save on ARM, but replacing the running copy stopped with Setup code 5. Windows Restart Manager also found the system's x64 translation service using the executable files. The installer now [checks Electron data files](https://jrsoftware.org/inno-setup/documentation/topic_setup_closeapplicationsfilter.htm) when finding the running game. The check uses the real updater arguments and verifies that the running copy exits, the installer removes an obsolete resource, and progress survives.

All 147 desktop unit tests passed locally, including the new menu check. The [Windows rerun](https://github.com/OkGoDoIt/Billionaire-Kart/actions/runs/49977902135) passed. Both x64 and ARM reached the native Share window and returned a cancellation. The installed copies upgraded over a running game, replaced old resources, and retained a saved race count. The x64 download on Windows 11 ARM passed that same check.

The [Linux and Mac run](https://github.com/OkGoDoIt/Billionaire-Kart/actions/runs/49977205894) passed Ubuntu installation, the unpacked folder, the Steam runtime in desktop and gaming modes, and the universal Mac package. These were isolated test builds. Repeat from Apps with `only=desktop` or `only=windows` when changing packaging.

## Remaining checks

A real Steam account, a Steam Deck with sound and Steam Input, delivery to a Windows share target, and updates between two signed Mac downloads still need their respective systems. The workflow did not publish a download or submit anything to a store.
