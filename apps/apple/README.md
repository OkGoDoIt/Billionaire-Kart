# Billionaire Kart for iPhone, iPad, and the Mac App Store

Two Swift apps that show the web game in a WKWebView: one for iPhone and iPad, and one for the Mac. They always run the game from the device: the stamped copy they came with, or a newer one they downloaded.

- `project.yml`: the XcodeGen project. The `.xcodeproj` is generated and ignored by git.
- `Shared/`: the bridge, save, loading, links, haptics, controllers, Game Center, and Play on TV
- `iOS/`: the app's screens, Info.plist, icons, privacy manifest, and Game Center file
- `Mac/`: the Mac app's window, menu bar, Info.plist, entitlements, and icon. It uses `Shared/` too
- `Tests/`, `MacTests/`: unit tests
- `scripts/`: `build-game.sh` makes the shipped copy; `gamekit.mjs` writes the Game Center files
- `TV/`: the personal Apple TV app, with [its own README](TV/README.md)

Run `npm ci` at the repository root once, and commit first: the shipped copy is built from `HEAD`. Then, in this folder:

```sh
# 1. Generate the Xcode project
xcodegen generate --spec project.yml

# 2. Build for the Simulator
node ../../tools/with-slot.mjs xcodebuild -project BillionaireKart.xcodeproj -scheme BillionaireKart-iOS \
  -configuration Debug -destination "generic/platform=iOS Simulator" -derivedDataPath build/DerivedData build

# 3. Run the unit tests
node ../../tools/with-slot.mjs xcodebuild test -project BillionaireKart.xcodeproj -scheme BillionaireKart-iOS \
  -destination "platform=iOS Simulator,name=BK Native iPhone" -derivedDataPath build/DerivedData
```

For the Mac, use the scheme `BillionaireKart-macOS` and the destination `platform=macOS`.

Running it, debug switches, logs, and releasing: [docs/native-apps.md](../../docs/native-apps.md).
