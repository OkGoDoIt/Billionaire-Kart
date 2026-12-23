import AVFoundation
import CryptoKit
import PhotosUI
import UIKit
import WebKit
import XCTest

/// The copies of the game on the device, and what the web view loads (docs/native/offline-updates.md). The same cases as
/// `apps/desktop/test/versions.test.js`: what must never happen is an app that cannot play, or a version put together
/// from two.
final class GameVersionsTests: XCTestCase {
    private static func id(_ c: Character) -> String { String(repeating: c, count: 40) }

    private struct Build {
        let sha: String
        let files: [String: String]
        let bundle: Data
        init(_ c: Character, at: Int, _ changed: [String: String] = [:], race: String = "aaaaaaaa", contract: Int = 1, edition: String? = nil) {
            sha = GameVersionsTests.id(c)
            files = ["index.html": "<html>", "src/main.js": "one", "assets/a.webp": "pic"].merging(changed) { $1 }
            let list = files.mapValues { [GameVersionsTests.hash($0), $0.utf8.count] as [Any] }
            var m: [String: Any] = ["v": 1, "sha": sha, "at": at, "contract": contract, "race": race, "files": list]
            m["edition"] = edition
            bundle = try! JSONSerialization.data(withJSONObject: m)
        }
    }
    private static func hash(_ s: String) -> String { SHA256.hash(data: Data(s.utf8)).map { String(format: "%02x", $0) }.joined() }

    private let home = FileManager.default.temporaryDirectory.appendingPathComponent("versions-\(UUID().uuidString)")
    private var root: URL!
    #if GAME_UPDATES && !LIVE_ONLY   // (the two for a store: LiveUpdateTests.swift)
    private var site: Build?
    /// Versions kept for store builds, by race version.
    private var keeps: [String: Build] = [:]
    private var alter: ((String, Data?) async throws -> Data?)?
    private var asked: [String] = []
    private var time = Date(timeIntervalSince1970: 1_000_000_000)
    private let lock = NSLock()

    override func setUpWithError() throws { try install(one) }
    override func tearDown() { try? FileManager.default.removeItem(at: home) }

    private let one = Build("1", at: 100)
    private let two = Build("2", at: 200, ["src/main.js": "two", "src/new.js": "new", "assets/a.webp": "PIC"], race: "bbbbbbbb")
    private let store = Build("5", at: 150, ["src/main.js": "kept", "src/old.js": "old", "assets/b.webp": "b"], race: "cccccccc")

    private func install(_ b: Build) throws {
        root = home.appendingPathComponent("app-\(b.sha.prefix(4))")
        for (path, text) in b.files {
            let url = root.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url)
        }
        try b.bundle.write(to: root.appendingPathComponent("bundle.json"))
    }

    @MainActor func testCameraRequiresCurrentScanInTrustedForegroundPage() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: launch())
        func state(_ screen: String, scanning: Bool) {
            let message = #"{"v":1,"cmd":"app.state","args":{"screen":"\#(screen)","scanning":\#(scanning)}}"#
            bridge.handle(message, origin: ShellConfig.bundledOrigin) { _ in }
        }
        func permits(_ type: WKMediaCaptureType = .camera, main: Bool = true, foreground: Bool = true,
                     origin: String = ShellConfig.bundledOrigin) -> Bool {
            loader.allowsCamera(origin: origin, mainFrame: main, type: type, foreground: foreground)
        }
        XCTAssertTrue(LoadController.mayRequestCamera(.notDetermined))
        XCTAssertTrue(LoadController.mayRequestCamera(.authorized))
        XCTAssertFalse(LoadController.mayRequestCamera(.denied))
        XCTAssertFalse(LoadController.mayRequestCamera(.restricted))
        state("main", scanning: true)
        XCTAssertFalse(permits())
        state("onlineJoin", scanning: false)
        XCTAssertFalse(permits())
        state("onlineJoin", scanning: true)
        XCTAssertTrue(permits())
        XCTAssertFalse(permits(.microphone))
        XCTAssertFalse(permits(.cameraAndMicrophone))
        XCTAssertFalse(permits(main: false))
        XCTAssertFalse(permits(origin: "https://example.com"))
        XCTAssertFalse(permits(foreground: false))
        loader.wentToBackground()
        XCTAssertFalse(permits())
        loader.cameToForeground(after: 2)
        state("onlineJoin", scanning: false)
        XCTAssertFalse(permits())
        state("onlineJoin", scanning: true)
        loader.didCommit()
        XCTAssertFalse(permits())
    }

    @MainActor func testCameraSettingsOnlyAfterDenialOnKeypad() {
        let bridge = BridgeHost(isAllowedOrigin: { $0 == ShellConfig.bundledOrigin })
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: launch())
        var status = AVAuthorizationStatus.denied, opened: [URL] = []
        loader.registerCameraAccess(status: { status }, open: { url, done in opened.append(url); done(true) })
        var time = Date()
        bridge.now = { time }
        func keypad(scanning: Bool = false) {
            let msg = #"{"v":1,"cmd":"app.state","args":{"screen":"onlineJoin","scanning":\#(scanning)}}"#
            bridge.handle(msg, origin: ShellConfig.bundledOrigin) { _ in }
        }
        @discardableResult func send(_ cmd: String = "camera.openSettings", args: String = "{}") -> String {
            time.addTimeInterval(3)
            var result = ""
            let msg = #"{"v":1,"id":1,"cmd":"\#(cmd)","args":\#(args)}"#
            bridge.handle(msg, origin: ShellConfig.bundledOrigin) { result = $0 ?? "" }
            return result
        }
        send()
        keypad(scanning: true)
        send()
        keypad()
        send(args: #"{"url":"https://example.com"}"#)
        for (value, name) in [(AVAuthorizationStatus.notDetermined, "prompt"), (.authorized, "granted"), (.restricted, "restricted")] {
            status = value
            XCTAssertTrue(send("camera.status").contains(name))
            send()
        }
        status = .denied
        XCTAssertTrue(send("camera.status").contains("denied"))
        bridge.isForeground = { false }
        send()
        XCTAssertTrue(opened.isEmpty)
        bridge.isForeground = { true }
        send()
        XCTAssertEqual(opened.map(\.absoluteString), [UIApplication.openSettingsURLString])
    }

    @MainActor func testQRPhotoNeedsAnIdleJoinKeypadAndOnlyOnePickerAtATime() {
        let bridge = BridgeHost(isAllowedOrigin: { $0 == ShellConfig.bundledOrigin })
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: launch())
        let photo = QRPhoto()
        var sheets: [PHPickerViewController] = [], answers: [String] = []
        photo.register(on: loader) { sheets.append($0); return true }
        func keypad(scanning: Bool) {
            let msg = #"{"v":1,"cmd":"app.state","args":{"screen":"onlineJoin","scanning":\#(scanning)}}"#
            bridge.handle(msg, origin: ShellConfig.bundledOrigin) { _ in }
        }
        func send(_ args: String = "{}") {
            let msg = #"{"v":1,"id":1,"cmd":"qr.photo","args":\#(args)}"#
            bridge.handle(msg, origin: ShellConfig.bundledOrigin) { answers.append($0 ?? "") }
        }
        send()
        keypad(scanning: true)
        send()
        keypad(scanning: false)
        send(#"{"url":"file:///tmp/picture.png"}"#)
        bridge.isForeground = { false }
        send()
        XCTAssertEqual(answers.count, 4)
        XCTAssertTrue(sheets.isEmpty)
        bridge.isForeground = { true }
        send()
        send()
        guard sheets.count == 1 else { return XCTFail("Expected a single picker") }
        XCTAssertTrue(answers.last?.contains("unavailable") == true)
        photo.picker(sheets[0], didFinishPicking: [])
        XCTAssertTrue(answers.last?.contains("cancelled") == true)
        send()
        guard sheets.count == 2 else { return XCTFail("Expected a fresh picker after cancellation") }
        photo.picker(sheets[0], didFinishPicking: []) // a late callback from the previous picker
        XCTAssertEqual(answers.count, 6)
        let dismissal = UIPresentationController(presentedViewController: sheets[1], presenting: nil)
        photo.presentationControllerDidDismiss(dismissal)
        XCTAssertEqual(answers.count, 7)
        send()
        guard sheets.count == 3 else { return XCTFail("Expected a fresh picker after a swipe") }
        // Pick again before the first file's asynchronous reply gets to the main queue.
        let provider = NSItemProvider(item: NSData(), typeIdentifier: "public.image")
        photo.load(provider, for: sheets[2])
        photo.checkPresentation(of: sheets[2]) // a download outlives its sheet
        XCTAssertEqual(answers.count, 7)
        send()
        XCTAssertEqual(sheets.count, 4)
        XCTAssertEqual(answers.count, 8)
        XCTAssertTrue(answers.last?.contains("cancelled") == true)
        photo.checkPresentation(of: sheets[2])
        XCTAssertEqual(answers.count, 8)
        photo.checkPresentation(of: sheets[3]) // UIKit rejected presentation during an overlay
        XCTAssertEqual(answers.count, 9)
        XCTAssertTrue(answers.last?.contains("unavailable") == true)
        send()
        XCTAssertEqual(sheets.count, 5)
        photo.cancel()
        XCTAssertEqual(answers.count, 10)
    }

    private func launch() -> GameVersions {
        let v = GameVersions(shipped: root, dir: home.appendingPathComponent("game"), origin: "https://site")
        v.now = { [unowned self] in self.time }
        v.fetch = { [unowned self] name, max in
            let path = name.components(separatedBy: "?")[0]
            self.lock.withLock { self.asked.append(path) }
            try Task.checkCancellation()
            let parts = path.split(separator: "/", maxSplits: 2).map(String.init), folder = parts.count == 3 && parts[0] == "v"
            let name = folder ? parts[2] : path, from = !folder ? self.site : self.site == nil ? nil : self.keeps[parts[1]]
            let plain = from.flatMap { path == "version.txt" ? Data(($0.sha + "\n").utf8) : name == "bundle.json" ? $0.bundle : $0.files[name].map { Data($0.utf8) } }
            let body = self.alter == nil ? plain : try await self.alter!(path, plain)
            guard let body, body.count <= max else { throw URLError(.networkConnectionLost) }
            return body
        }
        return v
    }
    /// A launch that reaches the title.
    private func boot() -> GameVersions {
        let v = launch(), now = v.pick()
        v.loading(now)
        v.booted(now)
        return v
    }
    private func read(_ v: GameVersions, _ path: String = "src/main.js") -> String? {
        let url = v.running.downloaded ? v.downloadedFile(path) : root.appendingPathComponent(path)
        return url.flatMap { try? String(contentsOf: $0, encoding: .utf8) }
    }
    #endif
}

// The update API, page messages, and simulated timers all run on the main actor.
@MainActor extension GameVersionsTests {
    #if GAME_UPDATES && !LIVE_ONLY
    private func update(_ v: GameVersions, online: Bool = false, kept: String? = nil) async -> String {
        await withCheckedContinuation { c in
            v.update(online: online, kept: kept, progress: { _, _ in }, done: { c.resume(returning: $0) })
        }
    }
    private func expect(_ got: String?, _ want: String?, line: UInt = #line) { XCTAssertEqual(got, want, line: line) }

    func testAnUpdateIsTheChangedFilesAndThenNeedsNoNetwork() async {
        var v = boot()
        var r = await update(v); expect(r, "failed")
        site = two
        r = await update(v); expect(r, "ready")
        XCTAssertEqual(asked.filter { $0.contains("/") }.sorted(), ["assets/a.webp", "src/main.js", "src/new.js"])
        expect(read(v), "one")                                   // the running page keeps its own files
        site = nil
        for _ in 0..<2 {
            v = boot()
            expect(read(v), "two"); expect(read(v, "src/new.js"), "new"); expect(read(v, "assets/a.webp"), "PIC"); expect(read(v, "index.html"), "<html>")
            XCTAssertNil(v.downloadedFile("../state.json"))
        }
    }

    func testADeployBetweenTheVersionStampAndTheManifestDoesNotSwitchTheGame() async {
        site = two
        let other = Data((GameVersionsTests.id("4") + "\n").utf8)
        alter = { $0 == "version.txt" ? other : $1 }
        let result = await update(boot(), online: true)
        XCTAssertEqual(result, "failed")
        XCTAssertEqual(asked, ["version.txt", "bundle.json"])
        XCTAssertEqual(read(boot()), "one")
    }

    func testWhateverInterruptsAnUpdateTheGameBeforeItPlays() async {
        let signIn = Data("<html>Welcome</html>".utf8)
        let troubles: [(String, (String, Data?) async throws -> Data?)] = [
            ("dropped", { $0 == "src/new.js" ? nil : $1 }), ("changed", { $0 == "src/new.js" ? Data("bad".utf8) : $1 }),
            ("sign-in page", { _, _ in signIn }), ("sign-in page later", { $0 == "version.txt" ? $1 : signIn }),
        ]
        for (what, trouble) in troubles {
            try? FileManager.default.removeItem(at: home.appendingPathComponent("game"))
            site = two; alter = trouble
            var r = await update(boot(), online: true)
            XCTAssertEqual(r, "failed", what)
            XCTAssertEqual(read(boot()), "one", what)
            alter = nil; asked = []
            r = await update(boot())
            XCTAssertEqual(r, "ready", what)
            if !what.hasPrefix("sign") { XCTAssertFalse(asked.contains("src/main.js"), "\(what): files already here are not fetched again") }
            XCTAssertEqual(read(boot()), "two", what)
        }
    }

    func testARaceStopsADownload() async {
        site = two
        alter = { path, data in if path == "src/new.js" { try await Task.sleep(nanoseconds: 30_000_000_000) }; return data }
        let v = boot()
        let quiet = Task { @MainActor in await self.update(v) }
        try? await Task.sleep(nanoseconds: 200_000_000)
        let stopped = v.stop()
        XCTAssertTrue(stopped)
        let r = await quiet.value
        expect(r, "failed"); expect(read(boot()), "one")
        XCTAssertNil(v.checked, "one that was stopped came to nothing: device.info does not call it failed")
        alter = nil
        _ = await update(v)
        XCTAssertEqual(v.checked?["result"] as? String, "ready")
    }

    func testAVersionWhoseCodeDoesNotWorkIsDroppedForGood() async {
        site = two
        _ = await update(boot()); _ = boot()
        site = Build("3", at: 300, ["src/main.js": "bad"])
        _ = await update(boot())
        let v = launch()
        v.loading(v.pick()); expect(read(v), "bad")
        v.failed(v.running, why: "test", broken: true); v.loading(v.pick())
        expect(read(v), "two")
        v.booted(v.running)
        var r = await update(v, online: true); expect(r, "failed")   // the site still serves it: no loop
        r = await update(boot(), online: true); expect(r, "failed")
        site = Build("4", at: 400, ["src/main.js": "four"])
        r = await update(v); expect(r, "ready"); expect(read(boot()), "four")
    }

    private func start(_ want: String, line: UInt = #line) -> GameVersions {
        let v = launch()
        v.loading(v.pick())
        expect(read(v), want, line: line)
        return v
    }

    func testOneThatWasSlowStepsBackAndIsTriedAgain() async {
        site = two; _ = await update(boot())
        func fail() -> GameVersions {
            let v = start("two")
            v.failed(v.running, why: "slow", broken: false); v.loading(v.pick()); expect(read(v), "one"); v.booted(v.running)
            return v
        }
        var r = await update(fail()); expect(r, "current")           // not again while this launch lasts
        var v = fail()                                               // the next launch tries once more
        r = await update(v); expect(r, "current"); expect(read(boot()), "one")
        r = await update(v, online: true); expect(r, "ready")        // a player who asks gets it at once
        v.loading(v.pick()); expect(read(v), "two"); v.failed(v.running, why: "slow", broken: false)
        _ = fail()
        time += 23 * 3600; r = await update(boot()); expect(r, "current")
        time += 2 * 3600; r = await update(boot()); expect(r, "ready")
        // ended twice before the title, by whatever: the same
        _ = start("two"); _ = start("two"); v = start("one")
        r = await update(v); expect(r, "current"); r = await update(v, online: true); expect(r, "ready")
        for _ in 0..<5 { start("two").left() }                       // but leaving while it loads is not a try
    }

    func testOneThatHasStartedBeforeIsNotGivenUpOnAfterOneBadStart() async {
        site = two; _ = await update(boot()); _ = boot()
        var r = ""
        for _ in 0..<3 {
            let v = start("two"); v.failed(v.running, why: "test", broken: true); v.loading(v.pick()); expect(read(v), "one")
            r = await update(v); expect(r, "current"); expect(read(boot()), "two")
        }
        for _ in 0..<2 { let v = start("two"); v.failed(v.running, why: "test", broken: true) }
        let v = boot(); expect(read(v), "one")                       // twice in a row: not for a day, unless asked for
        r = await update(v); expect(r, "current"); r = await update(v, online: true); expect(r, "ready"); expect(read(boot()), "two")
    }

    func testAFileThatWentBadIsFoundAndFetchedAgain() async throws {
        site = two; _ = await update(boot()); _ = boot()
        let f = home.appendingPathComponent("game/f/" + GameVersionsTests.hash("two"))
        try Data("xxx".utf8).write(to: f)
        site = Build("3", at: 300, ["src/main.js": "two", "src/new.js": "newer"])
        var r = await update(boot()); expect(r, "ready")
        let v = start("xxx")
        v.failed(v.running, why: "test", broken: true)
        XCTAssertFalse(FileManager.default.fileExists(atPath: f.path))
        v.loading(v.pick()); expect(read(v), "one"); v.booted(v.running)   // the version before it used the same file
        asked = []
        r = await update(v); expect(r, "ready")
        XCTAssertEqual(asked.filter { $0.hasPrefix("src/") }, ["src/main.js"])
        let now = boot(); expect(read(now), "two"); XCTAssertEqual(now.running.sha, site?.sha)
    }

    func testTheAppsOwnNewerCopyWinsAndARollbackIsFollowed() async throws {
        site = two; _ = await update(boot()); _ = boot()
        try install(Build("6", at: 150, ["src/main.js": "app 1.1"])); expect(read(boot()), "two")
        try install(Build("7", at: 250, ["src/main.js": "app 1.2"]))
        let v = boot(); expect(read(v), "app 1.2")
        var r = await update(v); expect(r, "current")            // newer than the site: quietly it stays,
        r = await update(v, online: true); expect(r, "ready")    // but Online takes what the site serves
        expect(read(boot()), "two"); expect(read(boot()), "two")
        try install(Build("8", at: 260, ["src/main.js": "app 1.3"])); expect(read(boot()), "app 1.3")
        site = Build("9", at: 900, ["src/main.js": "nine"]); _ = await update(boot()); expect(read(boot()), "nine")
        site = Build("a", at: 800, ["src/main.js": "eight"]); r = await update(boot()); expect(r, "ready"); expect(read(boot()), "eight")
    }

    func testAVersionTheSiteHasTakenBackIsDroppedBeforeALaunchCanStartIt() async {
        let three = Build("3", at: 300, ["src/main.js": "three"]), four = Build("4", at: 400, ["src/main.js": "four"])
        // back to the copy the app came with, to one from before it, and to a download that is running
        site = two
        var v = boot(), r = await update(v); expect(r, "ready")
        site = one; asked = []; r = await update(v); expect(r, "current"); XCTAssertEqual(asked, ["version.txt"]); expect(read(boot()), "one")
        site = two; _ = await update(v)
        site = Build("9", at: 50, ["src/main.js": "old"]); r = await update(v); expect(r, "current"); expect(read(boot()), "one")
        site = two; _ = await update(v); v = boot(); site = three; r = await update(v); expect(r, "ready")
        site = two; r = await update(v, online: true); expect(r, "current"); expect(read(boot()), "two")
        // back to one in between, which cannot be fetched just now: the one that was taken back does not start meanwhile
        clear(); site = four; v = boot(); _ = await update(v)
        site = three; alter = { $0 == "src/main.js" ? nil : $1 }; r = await update(v); expect(r, "failed"); expect(read(boot()), "one")
        // back to one that does not work here
        alter = nil; _ = await update(v); v = start("three"); v.failed(v.running, why: "test", broken: true); v.loading(v.pick()); v.booted(v.running)
        site = four; r = await update(v); expect(r, "ready"); site = three; r = await update(v); expect(r, "failed"); expect(read(boot()), "one")
        // and while a kept version runs: the way back leads to what the site serves
        clear(); v = await current(); _ = await getKept(v); use(v)
        site = three; r = await update(v); expect(r, "ready"); site = two; r = await update(v); expect(r, "current")
        expect(v.pick().sha, two.sha); use(v); expect(read(v), "two")
    }

    func testAStepOnTheWayToTheNewestStillStarts() async {
        site = two; let v = boot(); _ = await update(v)
        site = Build("3", at: 300, ["src/main.js": "three"]); alter = { $0 == "src/main.js" ? nil : $1 }
        let r = await update(v); expect(r, "failed"); expect(read(boot()), "two")
    }

    func testOneThatStartsAndThenKeepsCrashingIsPutAside() async throws {
        site = two; _ = await update(boot())
        func crash() -> GameVersions {
            let v = boot(); expect(read(v), "two")
            v.keptCrashing(v.running); v.loading(v.shipped); v.booted(v.running)
            return v
        }
        var v = crash(), r = await update(v); expect(r, "current")   // the site still serves it
        expect(read(boot()), "one"); r = await update(boot()); expect(r, "current")
        r = await update(v, online: true); expect(r, "ready"); v = crash()   // a player who asks gets it at once
        time += 25 * 3600; r = await update(boot()); expect(r, "ready"); v = crash()
        site = Build("3", at: 300, ["src/main.js": "three"]); r = await update(v); expect(r, "ready"); expect(read(boot()), "three")   // a newer one at once
        // the copy the app came with is never put aside; a damaged file is fetched again and nothing is held against the version
        clear(); site = two; v = boot(); v.keptCrashing(v.running); r = await update(v); expect(r, "ready")
        v = boot(); try Data("tw0".utf8).write(to: home.appendingPathComponent("game/f/" + GameVersionsTests.hash("two")))
        v.keptCrashing(v.running); v.loading(v.shipped); v.booted(v.running)
        r = await update(v); expect(r, "ready"); expect(read(boot()), "two")
    }

    func testAnAppNeverTakesAnotherEdition() async throws {
        let changed = ["src/main.js": "two"]
        for (own, other) in [("store", nil), (nil, "store")] as [(String?, String?)] {
            clear(); try install(Build("1", at: 100, edition: own))
            site = Build("2", at: 200, changed, edition: other); keeps["cccccccc"] = Build("5", at: 150, changed, race: "cccccccc", edition: other)
            asked = []
            var r = await update(boot()); expect(r, "failed"); r = await update(boot(), online: true); expect(r, "failed"); r = await getKept(boot()); expect(r, "failed")
            expect(read(boot()), "one"); XCTAssertFalse(asked.contains { $0.hasSuffix("main.js") })
            site = Build("3", at: 300, changed, edition: own); r = await update(boot()); expect(r, "ready"); expect(read(boot()), "two")
            try install(Build("1", at: 100, edition: other)); expect(read(boot()), "one")   // the app was replaced by the other one, over the same folder
        }
        let good = try XCTUnwrap(JSONSerialization.jsonObject(with: two.bundle) as? [String: Any])
        for bad in [7, NSNull()] as [Any] { XCTAssertNil(GameManifest(try JSONSerialization.data(withJSONObject: good.merging(["edition": bad]) { $1 }))) }
    }

    func testAChangedPictureMayFollowLater() async {
        site = two
        var r = await update(boot(), online: true); expect(r, "ready")
        XCTAssertFalse(asked.contains("assets/a.webp"))
        let v = boot(); expect(read(v), "two"); expect(read(v, "assets/a.webp"), "pic")
        r = await update(v); expect(r, "current")
        expect(read(boot(), "assets/a.webp"), "PIC")
    }

    func testFilesCutShortOnTheDeviceAreNotUsed() async throws {
        site = two; _ = await update(boot()); _ = boot()
        try Data("t".utf8).write(to: home.appendingPathComponent("game/f/" + GameVersionsTests.hash("two")))
        expect(read(boot()), "one")
        let r = await update(boot()); expect(r, "ready"); expect(read(boot()), "two")
        try Data("{\"v\":1,\"nex".utf8).write(to: home.appendingPathComponent("game/state.json"))
        expect(read(boot()), "one")
    }

    // MARK: versions kept for store builds: `store` is what a store player has, `two` what the site serves

    private func getKept(_ v: GameVersions, _ race: String = "cccccccc") async -> String { await update(v, online: true, kept: race) }
    /// What update.use does, to the title.
    private func use(_ v: GameVersions) {
        let w = v.wanted()
        v.loading(w)
        v.booted(w)
    }
    /// A device that is up to date, and a site that keeps `store`.
    private func current() async -> GameVersions {
        site = two; keeps["cccccccc"] = store
        _ = await update(boot())
        let v = boot()
        asked = []
        return v
    }
    private func clear() { try? FileManager.default.removeItem(at: home.appendingPathComponent("game")) }

    func testAKeptVersionIsNeverWhatALaunchPicksAndTheWayBackNeedsNothing() async {
        let v = await current()
        var r = await getKept(v); expect(r, "ready")
        XCTAssertEqual(asked.sorted(), ["v/cccccccc/assets/b.webp", "v/cccccccc/bundle.json", "v/cccccccc/src/main.js", "v/cccccccc/src/old.js"])
        expect(read(v), "two"); XCTAssertFalse(v.onKept); expect(read(boot()), "two")
        use(v)
        expect(read(v), "kept"); expect(read(v, "src/old.js"), "old"); expect(read(v, "src/new.js"), nil); XCTAssertTrue(v.onKept); expect(read(boot()), "two")
        v.loading(v.running); XCTAssertTrue(v.onKept); expect(v.pick().sha, two.sha)   // waking up is not a change
        asked = []
        r = await update(v, online: true); expect(r, "ready"); XCTAssertEqual(asked, ["version.txt"])
        use(v); expect(read(v), "two"); XCTAssertFalse(v.onKept)
        site = nil                                               // the next time it is here already, also after a restart of the app
        for x in [v, boot()] {
            r = await getKept(x); expect(r, "ready")
            use(x); expect(read(x), "kept"); use(x); expect(read(x), "two")
        }
    }

    func testAKeptVersionTheAppCameWithIsNotFetched() async {
        let v = await current()
        var r = await getKept(v, "bbbbbbbb"); expect(r, "current"); r = await getKept(v, "aaaaaaaa"); expect(r, "ready")
        XCTAssertEqual(asked, [])
        use(v); expect(read(v), "one"); XCTAssertTrue(v.onKept); use(v); expect(read(v), "two"); XCTAssertFalse(v.onKept)
        clear()
        let w = boot(); _ = await update(w)                      // an update that has not loaded yet is an update, not a visit
        r = await getKept(w, "bbbbbbbb"); expect(r, "ready"); use(w); expect(read(w), "two"); XCTAssertFalse(w.onKept)
    }

    func testADeployWhileOnAKeptVersion() async {
        let v = await current()
        _ = await getKept(v); use(v); asked = []
        var r = await update(v); expect(r, "current"); XCTAssertEqual(asked, ["version.txt"])
        site = Build("4", at: 400, ["src/main.js": "four"], race: "dddddddd")
        r = await update(v); expect(r, "ready"); expect(read(v), "kept"); expect(read(v, "src/old.js"), "old")
        r = await update(v, online: true); expect(r, "ready"); use(v); expect(read(v), "four")
        asked = []; r = await getKept(v); expect(r, "ready"); XCTAssertEqual(asked, []); use(v)
        site = Build("6", at: 500, ["src/main.js": "six"], race: "eeeeeeee")
        r = await update(v, online: true); expect(r, "ready"); use(v); expect(read(v), "six")
    }

    func testFromOneKeptVersionStraightToAnother() async {
        let v = await current()
        keeps["ffffffff"] = Build("8", at: 120, ["src/main.js": "other"], race: "ffffffff")
        _ = await getKept(v); use(v)
        let r = await getKept(v, "ffffffff"); expect(r, "ready"); expect(read(v), "kept")
        use(v); expect(read(v), "other"); use(v); expect(read(v), "two")
        site = Build("4", at: 400, ["src/main.js": "four"]); _ = await update(v)   // (a download tidies up)
        func has(_ sha: String) -> Bool { FileManager.default.fileExists(atPath: home.appendingPathComponent("game/\(sha).json").path) }
        XCTAssertFalse(has(store.sha)); XCTAssertTrue(has(GameVersionsTests.id("8")))
    }

    func testAKeptVersionThatCannotBeHadChangesNothing() async {
        let v = await current(), other = two.bundle
        let troubles: [(String, (String, Data?) async throws -> Data?)] = [
            ("gone", { _, _ in nil }), ("sign-in page", { _, _ in Data("<html>".utf8) }),
            ("another version", { $0.hasSuffix("bundle.json") ? other : $1 }), ("missing", { $0.hasSuffix("old.js") ? nil : $1 }),
        ]
        var r = ""
        for (what, trouble) in troubles {
            alter = trouble; r = await getKept(v)
            XCTAssertEqual(r, "failed", what); XCTAssertEqual(v.wanted().sha, two.sha, what)
        }
        alter = nil
        r = await getKept(v); expect(r, "ready")
        site = Build("4", at: 400, ["src/main.js": "four"]); r = await update(v, online: true); expect(r, "ready"); expect(v.wanted().sha, site?.sha)
        clear(); keeps["cccccccc"] = Build("5", at: 150, race: "cccccccc", contract: 2)
        r = await getKept(boot()); expect(r, "store")
    }

    func testAKeptVersionThatDoesNotStartGivesWayToTheUsualOne() async throws {
        for broken in [true, false] {
            clear()
            let v = await current()
            _ = await getKept(v); v.loading(v.wanted()); expect(read(v), "kept")
            v.failed(v.running, why: "test", broken: broken); v.loading(v.pick()); v.booted(v.running)
            expect(read(v), "two"); XCTAssertFalse(v.onKept)
            var r = await getKept(v); expect(r, broken ? "failed" : "ready"); expect(read(boot()), "two")
            if broken { continue }
            use(v); v.failed(v.running, why: "test", broken: true); use(v)
            r = await getKept(v); expect(r, "ready")             // it has started before
            try Data("kepX".utf8).write(to: home.appendingPathComponent("game/f/" + GameVersionsTests.hash("kept")))
            v.loading(v.wanted()); v.failed(v.running, why: "test", broken: true); use(v); asked = []
            r = await getKept(v); expect(r, "ready"); XCTAssertEqual(asked, ["v/cccccccc/bundle.json", "v/cccccccc/src/main.js"])
        }
    }

    func testWhatUpdateGetMayName() {
        expect(GameVersions.keptRace([:]), ""); expect(GameVersions.keptRace(["race": "0123456789abcd", "at": "/v/0123456789abcd/"]), "0123456789abcd")
        let bad: [[String: Any]] = [["race": "0123456789abcd"], ["at": "/v/0123456789abcd/"], ["race": "0123456789abcd", "at": "/v/aaaaaaaaaaaaaa/"],
            ["race": "0123456789abcd", "at": "https://evil/v/0123456789abcd/"], ["race": "../../etc", "at": "/v/../../etc/"], ["race": "0123456789abcd\n", "at": "/v/0123456789abcd\n/"],
            ["race": 7, "at": "/v/7/"], ["race": NSNull(), "at": NSNull()]]
        for args in bad { XCTAssertNil(GameVersions.keptRace(args), "\(args)") }
    }

    func testOnlyASafeListIsAccepted() throws {
        let good = try XCTUnwrap(JSONSerialization.jsonObject(with: two.bundle) as? [String: Any])
        func with(_ change: [String: Any]) -> GameManifest? { GameManifest(try! JSONSerialization.data(withJSONObject: good.merging(change) { $1 })) }
        XCTAssertNotNil(with([:]))
        let file: [Any] = [GameVersionsTests.hash("x"), 1], index = ["index.html": file]
        for path in ["../x", "a/../x", "/etc/passwd", "a//b", ".hidden", "a/.git/x", "C:\\x", "a\\b", "a b", "a/", "", "a\n", "é.js"] {
            XCTAssertNil(with(["files": index.merging([path: file]) { $1 }]), path)
        }
        XCTAssertNil(with(["v": 2])); XCTAssertNil(with(["sha": "x"])); XCTAssertNil(with(["race": ""])); XCTAssertNil(with(["files": [String: Any]()]))
        XCTAssertNil(with(["v": true])); XCTAssertNil(with(["contract": false]))
        XCTAssertNil(with(["files": ["index.html": [GameVersionsTests.hash("x"), true] as [Any]]]))
        XCTAssertNil(with(["files": ["index.html": ["zz", 1] as [Any]]])); XCTAssertNil(with(["files": ["index.html": [GameVersionsTests.hash("x"), 21 << 20] as [Any]]]))
    }

    // MARK: the load controller

    func testAVersionThatDoesNotStartFallsBackByItself() async {
        site = two; _ = await update(boot())
        await MainActor.run {
            let v = launch(), bridge = BridgeHost(isAllowedOrigin: { _ in true })
            let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: v)
            var loads: [String] = [], timers: [(TimeInterval, DispatchWorkItem)] = []
            var changes: [Bool] = []
            loader.load = { loads.append(String(v.running.sha.prefix(1))); changes.append($1) }
            loader.later = { timers.append(($0, $1)) }
            @MainActor func page(_ cmd: String) { bridge.handle("{\"v\":1,\"cmd\":\"\(cmd)\",\"args\":{}}", origin: ShellConfig.bundledOrigin) { _ in } }
            loader.launchUrl = "https://site/?room=BCDF&lang=es"
            loader.start(reason: "test")
            page("app.boot")
            XCTAssertEqual(loads, ["2"]); XCTAssertEqual(timers.filter { !$0.1.isCancelled }.map(\.0), [60])
            timers.last!.1.perform()                             // 60 s without app.ready
            XCTAssertEqual(loads, ["2", "1"])
            XCTAssertEqual(changes, [false, true])               // what WebKit kept of the first one is cleared
            XCTAssertEqual(loader.launchUrl, "https://site/?room=BCDF&lang=es") // retained until a page starts
            page("app.boot"); page("app.ready")
            XCTAssertNil(loader.launchUrl); XCTAssertEqual(loader.phase, .ready)
            // the shipped copy: crashes reload it three times, once more, and then stop
            for _ in 0..<5 { loader.webContentCrashed() }
            XCTAssertEqual(loads.count, 6); XCTAssertEqual(loader.phase, .stopped)
            loader.cameToForeground(after: 1)
            XCTAssertEqual(loader.phase, .loading)
        }
    }

    func testAVersionThatKeepsCrashingAfterItsTitleIsNotWhatTheNextLaunchStarts() async {
        site = two; _ = await update(boot()); _ = boot()
        let v = launch(), bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: v)
        var loads: [String] = []
        loader.load = { _, _ in loads.append(String(v.running.sha.prefix(1))) }
        loader.later = { _, _ in }
        func up() { for cmd in ["app.boot", "app.ready"] { bridge.handle("{\"v\":1,\"cmd\":\"\(cmd)\",\"args\":{}}", origin: ShellConfig.bundledOrigin) { _ in } } }
        loader.start(reason: "test"); up()
        for _ in 0..<3 { loader.webContentCrashed(); up() }
        XCTAssertEqual(loads, ["2", "2", "2", "2"]); expect(launch().pick().sha, two.sha)
        loader.webContentCrashed(); up()
        XCTAssertEqual(loads.last, "1"); expect(launch().pick().sha, one.sha)
        loader.cameToForeground(after: 1000); loader.webContentCrashed(); XCTAssertEqual(loads.last, "1")
    }

    @MainActor func testLinksSurviveWebProcessLossUntilTheNewPageListens() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: launch())
        func hello() { bridge.handle(#"{"v":1,"cmd":"app.hello"}"#, origin: ShellConfig.bundledOrigin) { _ in } }
        loader.start(reason: "test")
        hello()
        loader.wentToBackground()
        loader.webContentCrashed()
        let link = "https://site/?room=BCDF&lang=vi"
        bridge.send(event: "link.open", data: ["url": link])
        bridge.send(event: "app.resume")
        loader.cameToForeground(after: 10)
        bridge.pageChanged()
        XCTAssertEqual(bridge.pending.map(\.ev), ["link.open"])
        XCTAssertTrue(bridge.pending.first?.text.contains("room=BCDF&lang=vi") == true)
        hello()
        XCTAssertTrue(bridge.pending.isEmpty)
        loader.start(reason: "reload")
        bridge.send(event: "link.open", data: ["url": "https://site/?room=FGHJ"])
        XCTAssertEqual(bridge.pending.map(\.ev), ["link.open"])
    }

    /// The copy the app came with, and no other: a player is never left with an empty screen, and never told too early.
    @MainActor func testWithNothingToFallBackToThePlayerIsToldAndCanTryAgain() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: launch())
        var loads = 0, told: Bool?, timers: [(TimeInterval, DispatchWorkItem)] = []
        loader.load = { _, _ in loads += 1 }
        loader.later = { timers.append(($0, $1)) }
        loader.onStart = { told = nil }; loader.onCommit = { told = nil }
        loader.onStopped = { told = !$0 }   // true: "didn't load", not "stopped"
        func page(_ cmd: String, _ args: String = "{}") { bridge.handle("{\"v\":1,\"cmd\":\"\(cmd)\",\"args\":\(args)}", origin: ShellConfig.bundledOrigin) { _ in } }
        func clocks() -> [TimeInterval] { timers.filter { !$0.1.isCancelled }.map(\.0) }
        func late() { let t = timers.last { !$0.1.isCancelled && $0.0 == 30 }; t?.1.perform() }
        // a healthy start: once the page is there it has all the time it wants
        loader.start(reason: "test"); XCTAssertEqual(clocks(), [30])
        loader.didCommit(); page("app.boot"); XCTAssertEqual(clocks(), [])
        page("app.bootFailed", "{\"reason\":\"silence\"}"); XCTAssertNil(told)   // the page says so itself
        page("app.ready"); XCTAssertEqual(loader.phase, .ready)
        // nothing comes; and then it does, after all
        loader.start(reason: "test"); late()
        XCTAssertEqual(told, true); XCTAssertEqual(loads, 2)
        loader.didCommit(); page("app.boot"); page("app.ready")
        XCTAssertNil(told); XCTAssertEqual(loader.phase, .ready)
        // the load fails outright: told at once, and Try again or a return to the app loads it again
        loader.start(reason: "test"); loader.didFailProvisional(URLError(.cannotOpenFile))
        XCTAssertEqual(told, true); XCTAssertEqual(loads, 3)
        loader.reloadAfterStop(); XCTAssertNil(told); XCTAssertEqual(loads, 4)
        late(); XCTAssertEqual(told, true)
        loader.wentToBackground(); loader.cameToForeground(after: 5)
        XCTAssertNil(told); XCTAssertEqual(loads, 5); XCTAssertEqual(loader.phase, .loading)
        // the system took the page's process (memory): that is loaded again, and nobody is told that it did not load
        loader.didFailProvisional(WKError(.webContentProcessTerminated)); loader.webContentCrashed()
        XCTAssertNil(told); XCTAssertEqual(loads, 6); XCTAssertEqual(loader.phase, .loading)
        late(); XCTAssertEqual(told, true)
        loader.webContentCrashed(); XCTAssertNil(told); XCTAssertEqual(loads, 7)
        // away, no time counts
        loader.wentToBackground(); let n = timers.filter { !$0.1.isCancelled && $0.0 == 30 }.count
        loader.cameToForeground(after: 5); XCTAssertEqual(timers.filter { !$0.1.isCancelled && $0.0 == 30 }.count, n + 1)
    }

    func testAKeptVersionLoadsWhenThePageAsksAndTheUsualOneAfterIt() async {
        _ = await current()
        let v = boot(), bridge = BridgeHost(isAllowedOrigin: { _ in true })
        var loads: [String] = [], timers: [(TimeInterval, DispatchWorkItem)] = []
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: v)
        loader.load = { _, _ in loads.append(String(v.running.sha.prefix(1))) }
        loader.later = { timers.append(($0, $1)) }
        func page(_ cmd: String, _ args: String = "{}", id: Int? = nil, _ answer: @escaping (String?) -> Void = { _ in }) {
            bridge.handle("{\"v\":1,\(id.map { "\"id\":\($0)," } ?? "")\"cmd\":\"\(cmd)\",\"args\":\(args)}", origin: ShellConfig.bundledOrigin, answer: answer)
        }
        func up() { page("app.boot"); page("app.ready") }
        func get(_ race: String) async -> String? {
            await withCheckedContinuation { c in
                page("update.get", "{\"race\":\"\(race)\",\"at\":\"/v/\(race == "dddddddd" ? "cccccccc" : race)/\"}", id: 1) { c.resume(returning: $0) }
            }
        }
        XCTAssertTrue(bridge.caps.contains("updates.kept")); loader.start(reason: "test"); up()
        var r = await get("dddddddd"); XCTAssertTrue(r?.contains("invalid") == true, r ?? "nil")
        r = await get("cccccccc"); XCTAssertTrue(r?.contains("ready") == true, r ?? "nil")
        loader.webContentCrashed(); up(); XCTAssertEqual(loads, ["2", "2"])   // ready, but the page never went
        r = await get("cccccccc")
        page("update.use"); up(); XCTAssertEqual(loads.last, "5")             // asked for
        page("update.use"); up(); XCTAssertEqual(loads.last, "2")             // and left again
        let before = loads.count; page("update.use"); XCTAssertEqual(loads.count, before)
        r = await get("cccccccc")
        page("update.use"); up(); loader.webContentCrashed(); up(); XCTAssertEqual(loads.suffix(2), ["5", "2"])
        r = await get("cccccccc")
        // it does not start
        page("update.use"); XCTAssertEqual(loads.last, "5")
        timers.last { !$0.1.isCancelled && $0.0 == LoadController.bootTimeout }?.1.perform()
        XCTAssertEqual(loads.last, "2"); up()
        // the kept version is the copy the app came with: the usual one is there to fall back to, so it is on the clock too
        func late() { timers.last { !$0.1.isCancelled && $0.0 == LoadController.bootTimeout }?.1.perform() }
        for go in [{ @MainActor in late() }, { @MainActor in page("app.bootFailed", "{\"reason\":\"module\"}") }, { @MainActor in loader.webContentCrashed() }] {
            r = await get("aaaaaaaa")
            page("update.use"); XCTAssertEqual(loads.last, "1"); go(); XCTAssertEqual(loads.last, "2"); up()
        }
        // and if that has gone meanwhile, it is the last resort again, and never loads itself over and over
        r = await get("aaaaaaaa")
        page("update.use"); try? FileManager.default.removeItem(at: home.appendingPathComponent("game/\(two.sha).json"))
        late(); XCTAssertEqual(loads.last, "1"); let n = loads.count; late(); XCTAssertEqual(loads.count, n)
    }

    func testWhileTheAppIsAwayNothingIsHeldAgainstAVersion() async {
        site = two; _ = await update(boot())
        await MainActor.run {
            let v = launch(), bridge = BridgeHost(isAllowedOrigin: { _ in true })
            let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: v)
            var loads: [String] = [], timers: [(TimeInterval, DispatchWorkItem)] = []
            loader.load = { _, _ in loads.append(String(v.running.sha.prefix(1))) }
            loader.later = { timers.append(($0, $1)) }
            @MainActor func page(_ cmd: String) { bridge.handle("{\"v\":1,\"cmd\":\"\(cmd)\",\"args\":{}}", origin: ShellConfig.bundledOrigin) { _ in } }
            func clocks() -> [TimeInterval] { timers.filter { !$0.1.isCancelled }.map(\.0) }
            loader.start(reason: "test"); XCTAssertEqual(clocks(), [10])
            loader.wentToBackground(); XCTAssertEqual(clocks(), [])
            page("app.boot"); XCTAssertEqual(clocks(), [])           // it got that far in the background: still no clock
            loader.webContentCrashed(); XCTAssertEqual(loads, ["2"]) // the system took it: the same one again, on return
            loader.cameToForeground(after: 5); XCTAssertEqual(loads, ["2", "2"]); XCTAssertEqual(clocks(), [10])
            page("app.boot"); loader.wentToBackground(); loader.cameToForeground(after: 5)
            XCTAssertEqual(loads, ["2", "2"]); XCTAssertEqual(clocks(), [60])   // still loading on return: the clock starts over
            for _ in 0..<5 { loader.wentToBackground(); loader.cameToForeground(after: 5) }
            loader.wentToBackground()                                // and closed from there
            for _ in 0..<2 { XCTAssertEqual(launch().pick().sha, v.running.sha); let l = launch(); l.loading(l.pick()) }
            XCTAssertEqual(launch().pick().sha, v.shipped.sha)       // both tries were still there
        }
    }
    #elseif !GAME_UPDATES
    @MainActor func testStoreBuildNeverLoadsDownloadedGameFilesOrOffersUpdates() throws {
        let store = Build("1", at: 100), cache = home.appendingPathComponent("game")
        defer { try? FileManager.default.removeItem(at: home) }
        try FileManager.default.createDirectory(at: cache, withIntermediateDirectories: true)
        try store.bundle.write(to: home.appendingPathComponent("bundle.json"))
        try Data("stale code".utf8).write(to: cache.appendingPathComponent("index.html"))
        let versions = GameVersions(shipped: home, dir: cache, origin: "https://site")
        let bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: versions)
        var urls: [String] = []
        loader.load = { address, _ in urls.append(address) }
        loader.start(reason: "test")
        loader.webContentCrashed()
        XCTAssertEqual(urls, ["bkapp://game/", "bkapp://game/"])
        XCTAssertEqual(versions.running.sha, store.sha)
        XCTAssertEqual(versions.running.race, "aaaaaaaa")
        XCTAssertFalse(versions.running.downloaded)
        XCTAssertFalse(GameVersions.canUpdate)
        XCTAssertNil(versions.downloadedFile("index.html"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: cache.path))
        XCTAssertFalse(bridge.caps.contains(where: { $0.hasPrefix("updates") }))
    }
    #endif
}
