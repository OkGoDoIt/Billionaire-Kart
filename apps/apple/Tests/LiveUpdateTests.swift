#if LIVE_ONLY
import CryptoKit
import WebKit
import XCTest

/// Live updates in an app from a store (docs/native/live-updates.md): what it takes from the signed list for the very copy it
/// came with, and what must never happen, whatever the server says. Run once with BK_GAME_UPDATES=CONTENT and once with FIXES.
@MainActor final class LiveUpdateTests: XCTestCase {
    #if LIVE_FIXES
    private let mode = "fixes"
    #else
    private let mode = "content"
    #endif
    private static func id(_ c: String) -> String { String(repeating: c, count: 40) }
    private static func hash(_ s: String) -> String { SHA256.hash(data: Data(s.utf8)).map { String(format: "%02x", $0) }.joined() }
    private static func entry(_ s: String) -> [Any] { [hash(s), s.utf8.count] }

    private let home = FileManager.default.temporaryDirectory.appendingPathComponent("live-\(UUID().uuidString)")
    private var dir: URL { home.appendingPathComponent("game") }
    private var root: URL!
    private let ours = P256.Signing.PrivateKey()
    private var site: [String: Data] = [:]
    private var asked: [String] = []
    private var alter: ((String, Data?) async throws -> Data?)?
    private var time = Date(timeIntervalSince1970: 1_000_000_000)
    private let lock = NSLock()

    /// The copy the app comes with, from the time 100.
    private let shipped = ["index.html": "<html>", "src/main.js": "code", "src/ui/menu.js": "menu", "src/lib.mjs": "lib", "src/core/save.js": "save", "src/platform/bridge.js": "bridge",
                           "vendor/a.wasm": "wasm", "vendor/three.js": "three", "styles/main.css": "css", "offline-shell.js": "shell", "pad/index.html": "<pad>",
                           "i18n/live.json": "{}", "i18n/packs/es.json": "{\"a\":\"b\"}", "assets/a.webp": "pic", "assets/go.mp3": "go"]

    override func setUpWithError() throws { try install("1", at: 100) }
    override func tearDown() { try? FileManager.default.removeItem(at: home) }

    private func install(_ c: String, at: Int, edition: String? = "store") throws {
        root = home.appendingPathComponent("app-\(c)")
        for (path, text) in shipped {
            let url = root.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url)
        }
        var m: [String: Any] = ["v": 1, "sha": LiveUpdateTests.id(c), "at": at, "contract": 1, "race": "aaaaaaaaaaaaaa", "files": shipped.mapValues(LiveUpdateTests.entry)]
        m["edition"] = edition
        try JSONSerialization.data(withJSONObject: m).write(to: root.appendingPathComponent("bundle.json"))
    }

    private func sign(_ list: [String: Any], _ key: P256.Signing.PrivateKey? = nil) -> Data {
        let text = try! JSONSerialization.data(withJSONObject: list)
        return Data((try! (key ?? ours).signature(for: text).derRepresentation.base64EncodedString() + "\n").utf8) + text
    }
    /// What the site has for the app that shipped as `build`, and the files it names.
    @discardableResult private func publish(_ c: String, at: Int, _ files: [String: String], build: String = "1", over: [String: Any] = [:], key: P256.Signing.PrivateKey? = nil) -> Data {
        for text in files.values { site["live/store/f/" + LiveUpdateTests.hash(text)] = Data(text.utf8) }
        let list: [String: Any] = ["v": 1, "build": LiveUpdateTests.id(build), "edition": "store", "race": "aaaaaaaaaaaaaa", "sha": LiveUpdateTests.id(c), "from": LiveUpdateTests.id("f"), "at": at,
                                   "files": files.mapValues(LiveUpdateTests.entry)]
        let signed = sign(list.merging(over) { $1 }, key)
        site[address] = signed
        return signed
    }
    private let address = "live/store/\(LiveUpdateTests.id("1")).json"

    private func launch() -> GameVersions {
        let v = GameVersions(shipped: root, dir: dir, origin: "https://site")
        v.key = ours.publicKey.pemRepresentation
        v.now = { [unowned self] in self.time }
        v.fetch = { [unowned self] path, max in
            let plain = self.lock.withLock { () -> Data? in self.asked.append(path); return self.site[path] }
            try Task.checkCancellation()
            guard let body = self.alter == nil ? plain : try await self.alter!(path, plain) else { throw GameVersions.Failure("HTTP 404", notThere: true) }
            guard body.count <= max else { throw GameVersions.Failure("too big") }
            return body
        }
        return v
    }
    private func boot() -> GameVersions {
        let v = launch(), now = v.pick()
        v.loading(now)
        v.booted(now)
        return v
    }
    private func update(_ v: GameVersions) async -> String {
        await withCheckedContinuation { c in v.update(online: false, progress: { _, _ in }, done: { c.resume(returning: $0) }) }
    }
    private func expect(_ got: String?, _ want: String?, line: UInt = #line) { XCTAssertEqual(got, want, line: line) }

    /// What a page gets, by the way the app really serves it.
    private func served(_ v: GameVersions, _ path: String) -> (text: String, fromTheApp: Bool, type: String?) {
        let files = BundleSchemeHandler(root: root), url = URL(string: "bkapp://game/" + path)!
        files.downloaded = { v.running.downloaded ? { v.downloadedFile($0) } : nil }
        let (_, headers, body) = files.respond(url: url, range: nil)
        return (String(decoding: body, as: UTF8.self), files.fileURL(for: url)?.path.hasPrefix(root.standardizedFileURL.path) == true, headers["Content-Type"])
    }
    /// Every file but these is the app's own.
    private func expectOnly(_ changed: [String: String], _ v: GameVersions, line: UInt = #line) {
        for (path, text) in shipped {
            let got = served(v, path)
            XCTAssertEqual(got.text, changed[path] ?? text, path, line: line)
            XCTAssertEqual(got.fromTheApp, changed[path] == nil, path, line: line)
        }
        XCTAssertEqual(v.running.race, "aaaaaaaaaaaaaa", line: line)
    }

    // MARK: what is taken

    func testTheSameRulesAsThePublishers() throws {
        let table = URL(fileURLWithPath: #filePath).appendingPathComponent("../../../../tools/live-limit.cases.json").standardizedFileURL
        let all = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: table)) as? [String: Any])
        let app = try XCTUnwrap(all["app"] as? [String: Any]), list = try XCTUnwrap(all["list"] as? [String: Any]), cases = try XCTUnwrap(all["cases"] as? [[String: Any]])
        let paths = try XCTUnwrap(app["files"] as? [String])
        let own = GameVersion(sha: try XCTUnwrap(app["sha"] as? String), race: try XCTUnwrap(app["race"] as? String),
                              files: Dictionary(uniqueKeysWithValues: paths.map { ($0, GameFile(hash: LiveUpdateTests.hash($0), size: 10)) }))
        XCTAssertGreaterThan(cases.count, 40)
        for c in cases {
            let what = try XCTUnwrap(c["what"] as? String), takes = try XCTUnwrap(c[mode] as? Bool, what)
            var this = list
            if let files = c["files"] as? [String] { this["files"] = Dictionary(uniqueKeysWithValues: files.map { ($0, [LiveUpdateTests.hash("new " + $0), 10] as [Any]) }) }
            for (key, value) in c["with"] as? [String: Any] ?? [:] { this[key] = value is NSNull ? nil : value }
            let got = Result { try GameManifest(live: sign(this), for: own, edition: app["edition"] as? String ?? "", key: ours.publicKey.pemRepresentation) }
            XCTAssertEqual((try? got.get()) != nil, takes, "\(what): \(got)")
        }
    }

    /// The publisher signs with Node. This is one list and one signature of its making.
    func testASignatureMadeByThePublisherCounts() {
        let key = """
            -----BEGIN PUBLIC KEY-----
            MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEn8lsIjqH0NuSRXeOCPoiKtzcg+8I
            fYsaJqWo+qcfrZfESHXCUHckg42H+zwrP5xfnNTfgEKe/9BTpxP9ODhCGg==
            -----END PUBLIC KEY-----
            """
        let text = #"{"v":1,"build":"1111111111111111111111111111111111111111","edition":"store","race":"aaaaaaaaaaaaaa","sha":"2222222222222222222222222222222222222222","from":"3333333333333333333333333333333333333333","at":1800000000,"files":{}}"#
        let list = "MEUCIEZSPVI1b4wrHx1yomCg6Bp7NJJzNbJigZdHprFD+cDAAiEArfzqVzgT53wOFj/J/AcL/QJzjny08gNAYV9utxTs7Bc=\n" + text
        let own = GameVersion(sha: LiveUpdateTests.id("1"), race: "aaaaaaaaaaaaaa")
        func take(_ list: String, _ key: String) throws -> GameManifest { try GameManifest(live: Data(list.utf8), for: own, edition: "store", key: key) }
        XCTAssertEqual(try take(list, key).sha, LiveUpdateTests.id("2"))
        for bad in [list + "\n", list.replacingOccurrences(of: "1800000000", with: "1800000001"), text, "\n" + text, "", "\n", "<html>\nWelcome</html>"] { XCTAssertThrowsError(try take(bad, key), bad) }
        XCTAssertThrowsError(try take(list, LiveKey.pem))
        XCTAssertNoThrow(try P256.Signing.PublicKey(pemRepresentation: LiveKey.pem))   // or no list would ever count
    }

    func testALiveUpdateLoadsAtTheNextLaunchAndTheRestIsTheAppsOwn() async {
        var v = boot(), r = await update(v); expect(r, "current")        // the site has nothing for this app: that is no failure
        XCTAssertNil(v.checked?["ran"])
        let changed = ["i18n/live.json": #"{"en":{"Race":"Go"}}"#, "assets/a.webp": "PIC", "assets/go.mp3": "GO"]
        publish("2", at: 200, changed); asked = []
        r = await update(v); expect(r, "ready")
        XCTAssertEqual(Set(asked), Set([address] + changed.values.map { "live/store/f/" + LiveUpdateTests.hash($0) }))
        expectOnly([:], v)                                               // the page that is running keeps its files
        v = boot(); expectOnly(changed, v)
        expect(served(v, "assets/a.webp").type, "image/webp")
        // what the statistics and the problem reports say: this commit, and this update of it
        expect(v.commit, LiveUpdateTests.id("1")); expect(v.checked?["ran"] as? String, LiveUpdateTests.id("2"))
        asked = []; r = await update(v); expect(r, "current"); XCTAssertEqual(asked, [address])
        site = [:]; r = await update(v); expect(r, "current")            // a list that is gone takes nothing back
        alter = { _, _ in throw URLError(.notConnectedToInternet) }; expectOnly(changed, boot())
    }

    // MARK: what is refused

    /// In the words of the plan: in CONTENT no script, page, or style sheet ever comes from a list, not even one signed by us.
    func testWhatTheAppDoesNotTakeAlwaysComesFromTheApp() async throws {
        let v = boot(); publish("2", at: 200, ["assets/a.webp": "PIC"]); _ = await update(v)
        let good = boot()
        let never = shipped.keys.filter { !LiveLimit.allows($0) }
        XCTAssertEqual(Set(shipped.keys).subtracting(never), Set(["i18n/live.json", "assets/a.webp", "assets/go.mp3"] + (mode == "fixes" ? ["src/main.js", "src/ui/menu.js", "styles/main.css"] : [])))
        for path in never + ["assets/new.webp", "src/new.js", "../a.webp"] {
            publish("3", at: 300, ["assets/go.mp3": "GO", path: "evil"]); asked = []
            let r = await update(good); XCTAssertEqual(r, "failed", path); XCTAssertEqual(asked, [address], "\(path): nothing of it is fetched")
            expectOnly(["assets/a.webp": "PIC"], boot())
        }
        publish("3", at: 300, ["assets/a.webp": "alert(1)"]); _ = await update(good)
        expect(served(boot(), "assets/a.webp").type, "image/webp")       // whatever is in it, it is a picture
    }

    func testAListThatIsNotForThisAppChangesNothing() async throws {
        let v = boot(), files = ["assets/a.webp": "PIC"]
        publish("2", at: 200, files, build: "9"); var r = await update(v); expect(r, "failed")
        publish("2", at: 200, files, key: .init()); r = await update(v); expect(r, "failed")
        for other in [["edition": ""], ["edition": "other"], ["race": "bbbbbbbbbbbbbb"]] { publish("2", at: 200, files, over: other); r = await update(v); expect(r, "failed") }
        site[address] = Data("<html>Welcome\n</html>".utf8); r = await update(v); expect(r, "failed")
        site[address] = publish("2", at: 200, files) + Data(repeating: 32, count: 256 << 10); r = await update(v); expect(r, "failed")
        publish("2", at: 200, files); site["live/store/f/" + LiveUpdateTests.hash("PIC")] = Data("BAD".utf8); r = await update(v); expect(r, "failed")
        expectOnly([:], boot()); XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: dir.appendingPathComponent("f").path), [])
        try install("1", at: 100, edition: nil); publish("2", at: 200, files); r = await update(boot()); expect(r, "failed")   // the website's own copy takes none
    }

    /// What is on the device is read by the same rules as what the site sends: also after the same version came again as a build
    /// that takes less.
    func testNothingPutOnTheDeviceGetsAround() async throws {
        let bad = mode == "content" ? "src/main.js" : "src/core/save.js", x = LiveUpdateTests.id("2")
        func put(_ list: Data) throws {
            try? FileManager.default.removeItem(at: dir)
            try FileManager.default.createDirectory(at: dir.appendingPathComponent("f"), withIntermediateDirectories: true)
            try list.write(to: dir.appendingPathComponent(x + ".json"))
            try Data("evil".utf8).write(to: dir.appendingPathComponent("f/" + LiveUpdateTests.hash("evil")))
            try Data(#"{"v":1,"shipped":"\#(LiveUpdateTests.id("1"))","bad":[],"next":{"sha":"\#(x)","tries":0,"asked":true},"good":{"sha":"\#(x)","tries":0,"asked":true}}"#.utf8).write(to: dir.appendingPathComponent("state.json"))
        }
        try put(publish("2", at: 200, ["assets/a.webp": "evil"])); expectOnly(["assets/a.webp": "evil"], boot())   // (this is how one looks that counts)
        try put(publish("2", at: 200, [bad: "evil"])); expectOnly([:], boot())
        try put(publish("2", at: 200, ["assets/a.webp": "evil"], key: .init())); expectOnly([:], boot())
        try put(JSONSerialization.data(withJSONObject: ["v": 1, "sha": x, "at": 200, "contract": 1, "race": "aaaaaaaaaaaaaa", "edition": "store", "files": shipped.merging([bad: "evil"]) { $1 }.mapValues(LiveUpdateTests.entry)]))
        expectOnly([:], boot())                                          // a version as the website's apps keep it
    }

    // MARK: only the newest list counts

    func testAnOlderListIsRefusedAlsoAfterARestart() async {
        let first = publish("2", at: 200, ["assets/a.webp": "PIC"]); var v = boot(), r = await update(v); expect(r, "ready")
        let second = publish("3", at: 300, ["assets/go.mp3": "GO"]); r = await update(v); expect(r, "ready")
        v = boot(); expectOnly(["assets/go.mp3": "GO"], v)
        for next in [v, boot()] { site[address] = first; r = await update(next); expect(r, "failed"); expectOnly(["assets/go.mp3": "GO"], boot()) }
        publish("4", at: 300, ["assets/a.webp": "PIC"]); r = await update(v); expect(r, "failed")   // from the same moment, but another one
        site[address] = second; r = await update(boot()); expect(r, "current")
        // the copy that the app came with is newer than any list from before it
        try? FileManager.default.removeItem(at: dir); publish("5", at: 100, ["assets/a.webp": "PIC"]); r = await update(boot()); expect(r, "failed"); expectOnly([:], boot())
    }

    func testAnUpdateThatWasTakenBackNeverStartsAgain() async throws {
        let bad = publish("2", at: 200, ["i18n/live.json": "wrong name"]); var v = boot(), r = await update(v); expect(r, "ready")
        let none = publish("3", at: 300, [:])
        r = await update(v); expect(r, "current"); expectOnly([:], boot())           // before it ever ran
        for next in [v, boot()] { site[address] = bad; r = await update(next); expect(r, "failed"); expectOnly([:], boot()) }
        site[address] = none; r = await update(boot()); expect(r, "current")
        // one that is running: the page keeps its files to the end, and the next one is the app's own
        publish("4", at: 400, ["i18n/live.json": "wrong again", "assets/a.webp": "PIC"]); _ = await update(boot()); v = boot()
        publish("5", at: 500, [:]); r = await update(v); expect(r, "ready")
        expectOnly(["i18n/live.json": "wrong again", "assets/a.webp": "PIC"], v); XCTAssertFalse(v.pick().downloaded); expectOnly([:], boot())
        _ = await update(boot()); XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: dir.appendingPathComponent("f").path), [])
        // and with a disk so full that this cannot even be written down
        publish("6", at: 600, ["i18n/live.json": "wrong once more"]); _ = await update(boot()); v = boot()
        let state = dir.appendingPathComponent("state.json").path
        try FileManager.default.setAttributes([.immutable: true], ofItemAtPath: state)
        publish("7", at: 700, [:]); _ = await update(v)
        try FileManager.default.setAttributes([.immutable: false], ofItemAtPath: state)
        XCTAssertTrue(try String(contentsOfFile: state, encoding: .utf8).contains(LiveUpdateTests.id("6")))
        expectOnly([:], boot())
    }

    func testANewAppFromTheStoreLeavesTheOldUpdatesBehind() async throws {
        let old = publish("2", at: 200, ["assets/a.webp": "PIC"]); _ = await update(boot()); _ = boot()
        let newer = publish("3", at: 900, ["assets/go.mp3": "GO"]); _ = await update(boot())   // it waits for the next launch, and is newer than the new app
        try install("7", at: 400)
        var v = boot(); expectOnly([:], v)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: dir.path).sorted(), ["f", "state.json"])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: dir.appendingPathComponent("f").path), [])
        asked = []; var r = await update(v); expect(r, "current"); XCTAssertEqual(asked, ["live/store/\(LiveUpdateTests.id("7")).json"])
        site["live/store/\(LiveUpdateTests.id("7")).json"] = newer; r = await update(v); expect(r, "failed")
        // back to the version before it, as TestFlight can: what it knew of its own lists still holds
        try install("1", at: 100); v = boot(); expectOnly([:], v)
        site[address] = old; r = await update(v); expect(r, "failed"); site[address] = newer; r = await update(v); expect(r, "ready")
    }

    // MARK: what goes wrong on the way

    func testADownloadThatWasCutGoesOnWhereItStopped() async {
        let changed = ["i18n/live.json": "lines", "assets/a.webp": "PIC", "assets/go.mp3": "GO"], last = "live/store/f/" + LiveUpdateTests.hash("GO")
        publish("2", at: 200, changed)
        for trouble in [{ $0 == last ? nil : $1 }, { if $0 == last { throw CocoaError(.fileWriteOutOfSpace) }; return $1 }, { if $0 == last { throw URLError(.networkConnectionLost) }; return $1 }] as [(String, Data?) async throws -> Data?] {
            alter = trouble
            let r = await update(boot()); expect(r, "failed"); expectOnly([:], boot())
        }
        alter = nil; asked = []
        let r = await update(boot()); expect(r, "ready"); XCTAssertEqual(asked, [address, last], "what is here already is not fetched again")
        expectOnly(changed, boot())
    }

    func testAFullDiskLeavesTheCopyBeforeItRunning() async throws {
        publish("2", at: 200, ["assets/a.webp": "PIC"]); _ = await update(boot())
        publish("3", at: 300, ["assets/a.webp": "PIC", "assets/go.mp3": "GO"]); alter = { if $0.hasSuffix(LiveUpdateTests.hash("GO")) { throw CocoaError(.fileWriteOutOfSpace) }; return $1 }
        asked = []; let v = boot(), r = await update(v); expect(r, "failed")
        XCTAssertEqual(asked.filter { $0.contains("/f/") }.count, 1, "not again and again")
        expectOnly(["assets/a.webp": "PIC"], v); expectOnly(["assets/a.webp": "PIC"], boot())
    }

    func testABigUpdateWaitsForAConnectionThatDoesNotCost() async {
        publish("2", at: 200, ["assets/a.webp": String(repeating: "x", count: GameVersions.meteredMaxBytes + 1)])
        let v = boot(); v.metered = true
        var r = await update(v); expect(r, "failed"); v.metered = false; r = await update(v); expect(r, "ready")
        publish("3", at: 300, ["assets/a.webp": "small"]); v.metered = true; r = await update(v); expect(r, "ready")
    }

    func testOneThatDoesNotStartGivesWayToTheCopyBeforeIt() async {
        let good = ["assets/a.webp": "PIC"], path = mode == "fixes" ? "src/main.js" : "i18n/live.json"
        publish("2", at: 200, good); _ = await update(boot()); _ = boot()
        publish("3", at: 300, good.merging([path: "broken"]) { $1 }); _ = await update(boot())
        let v = launch(); v.loading(v.pick()); expect(served(v, path).text, "broken")
        v.failed(v.running, why: "test", broken: true); v.loading(v.pick()); v.booted(v.running); expectOnly(good, v)
        var r = await update(v); expect(r, "failed"); r = await update(boot()); expect(r, "failed"); expectOnly(good, boot())   // no loop
        publish("4", at: 400, good.merging([path: "better"]) { $1 }); r = await update(v); expect(r, "ready"); expect(served(boot(), path).text, "better")
    }

    // MARK: the load controller

    @MainActor private struct Page {
        let loader: LoadController, bridge: BridgeHost, versions: GameVersions
        func say(_ cmd: String, _ args: String = "{}") { bridge.handle("{\"v\":1,\"cmd\":\"\(cmd)\",\"args\":\(args)}", origin: ShellConfig.bundledOrigin) { _ in } }
        func up() { say("app.boot"); say("app.ready"); say("app.state", #"{"screen":"main"}"#) }
    }
    private var loads: [String] = [], timers: [(TimeInterval, DispatchWorkItem)] = [], problems: [[String: Any]] = []
    private func page() -> Page {
        let v = launch(), bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: v)
        loader.load = { [unowned self] _, _ in self.loads.append(String(v.running.sha.prefix(1))) }
        loader.later = { [unowned self] in self.timers.append(($0, $1)) }
        loader.now = { [unowned self] in self.time }
        loader.onProblem = { [unowned self] in self.problems.append($1.merging(["kind": $0]) { $1 }) }
        return Page(loader: loader, bridge: bridge, versions: v)
    }
    /// The clock the loader set for a later look, or for a page that does not come.
    private func ring(_ seconds: TimeInterval) { timers.last { !$0.1.isCancelled && $0.0 == seconds }?.1.perform() }
    /// Until the check that is on its way is over.
    private func settle(_ p: Page) async {
        while p.versions.isUpdating { try? await Task.sleep(nanoseconds: 5_000_000) }
        try? await Task.sleep(nanoseconds: 20_000_000)
    }

    /// Online then treats it as what it is: a copy that keeps its race version (canMove in src/core/server.js).
    func testThePageIsNotToldOfAnUpdater() async {
        let p = page(); var answer: String?
        XCTAssertFalse(p.bridge.caps.contains { $0.hasPrefix("updates") })
        p.loader.start(reason: "test"); p.up()
        p.bridge.handle(#"{"v":1,"id":1,"cmd":"update.get","args":{}}"#, origin: ShellConfig.bundledOrigin) { answer = $0 }
        XCTAssertTrue(answer?.contains("unsupported") == true, answer ?? "nil")
        p.say("update.use"); XCTAssertEqual(loads, ["1"])
    }

    func testAnAppWhoseOwnCopyDoesNotStartStillFindsItsFix() async {
        for how in ["broken", "silent", "crashing"] {
            try? FileManager.default.removeItem(at: dir); (loads, timers, asked, alter) = ([], [], [], { _, _ in throw URLError(.notConnectedToInternet) })
            publish("2", at: 200, ["i18n/live.json": "lines", "assets/a.webp": String(repeating: "x", count: GameVersions.meteredMaxBytes + 1)])
            let p = page(); var told = 0
            p.loader.onStopped = { _ in told += 1 }
            p.loader.networkChanged(satisfied: true, metered: true)
            p.loader.start(reason: "test"); XCTAssertEqual(asked, [], how)
            switch how {
            case "broken": p.say("app.boot"); p.say("app.bootFailed", #"{"reason":"module"}"#)
            case "silent": ring(LoadController.lastTimeout)
            default: for _ in 0..<5 { p.loader.webContentCrashed() }
            }
            await settle(p); XCTAssertEqual(asked, [address], how); XCTAssertEqual(Set(loads), ["1"], how)
            XCTAssertEqual(told, how == "broken" ? 0 : 1, how)          // Try again is there meanwhile
            alter = nil; time += 60; ring(LoadController.retryAfter)     // no connection the first time, and nobody pressed anything
            await settle(p); XCTAssertEqual(loads.last, "2", how)
            p.up(); XCTAssertEqual(p.loader.phase, .ready, how); expect(launch().pick().sha, LiveUpdateTests.id("2"))
        }
    }

    func testAPageThatCameAfterAllIsNotTakenAway() async {
        publish("2", at: 200, ["assets/a.webp": "PIC"])
        alter = { try await Task.sleep(nanoseconds: 100_000_000); return $1 }
        for late in [true, false] {
            try? FileManager.default.removeItem(at: dir); loads = []
            let p = page(); p.loader.start(reason: "test")
            if late { ring(LoadController.lastTimeout); p.loader.didCommit(); p.say("app.boot") }              // its first line, after half a minute
            else { p.say("app.boot"); p.say("app.bootFailed", #"{"reason":"silence"}"#); p.say("app.ready") }   // it gave itself up, and was only slow
            await settle(p); XCTAssertEqual(loads, ["1"]); expect(launch().pick().sha, LiveUpdateTests.id("2"))   // the update is for the next launch
        }
    }

    func testNeitherOfTwoThatDoNotStartIsTriedOverAndOver() async {
        publish("2", at: 200, ["i18n/live.json": "lines"])
        let p = page(); p.loader.start(reason: "test")
        for _ in 0..<4 { p.say("app.bootFailed", #"{"reason":"module"}"#); await settle(p) }
        XCTAssertEqual(loads, ["1", "2", "1"])
    }

    func testNothingIsFetchedDuringARace() async {
        publish("2", at: 200, ["i18n/live.json": "lines", "assets/a.webp": "PIC"]); let slow = "live/store/f/" + LiveUpdateTests.hash("PIC")
        alter = { if $0 == slow { try await Task.sleep(nanoseconds: 30_000_000_000) }; return $1 }
        let p = page(); p.loader.start(reason: "test"); p.up()           // back on a menu: it looks at once
        try? await Task.sleep(nanoseconds: 200_000_000); XCTAssertTrue(p.versions.isUpdating)
        p.say("app.state", #"{"screen":"race"}"#); await settle(p); XCTAssertFalse(p.versions.pick().downloaded)
        alter = nil; asked = []; time += 3600
        for (_, item) in timers where !item.isCancelled { item.perform() }
        p.loader.networkChanged(satisfied: false, metered: false); p.loader.networkChanged(satisfied: true, metered: false)
        await settle(p); XCTAssertEqual(asked, [])
        p.say("app.state", #"{"screen":"results"}"#); await settle(p); XCTAssertEqual(asked, [address, slow])
        XCTAssertEqual(loads, ["1"]); XCTAssertTrue(p.versions.pick().downloaded)
        p.say("app.state", #"{"screen":"main"}"#); p.loader.cameToForeground(after: 5); XCTAssertEqual(loads, ["1"])
        p.loader.cameToForeground(after: LoadController.longAway); XCTAssertEqual(loads, ["1", "2"])   // as at a launch
    }

    func testAReportNamesTheUpdateAndTheCommitItCorrects() async {
        publish("2", at: 200, ["i18n/live.json": "lines"]); _ = await update(boot())
        let p = page(); p.loader.start(reason: "test"); ring(LoadController.bootTimeout)
        let start = problems.first { $0["kind"] as? String == "start_failed" }
        expect(start?["build"] as? String, LiveUpdateTests.id("1")); expect(start?["ran"] as? String, LiveUpdateTests.id("2")); expect(start?["copy"] as? String, "downloaded")
        XCTAssertEqual(loads, ["2", "1"])
    }
}
#endif
