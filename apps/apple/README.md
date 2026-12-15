# Billionaire Kart for iPhone and iPad

A Swift app that shows the web game in a WKWebView. It always runs the game from the device: the stamped copy it came with, or a newer one it downloaded.

- `project.yml`: the XcodeGen project. The `.xcodeproj` is generated and ignored by git.
- `Shared/`: the bridge, save, loading, links, haptics, controllers, Game Center, and Play on TV
- `iOS/`: the app's screens, Info.plist, icons, privacy manifest, and Game Center file
- `Tests/`: unit tests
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

Running it, debug switches, logs, and releasing: [docs/native-apps.md](../../docs/native-apps.md).
