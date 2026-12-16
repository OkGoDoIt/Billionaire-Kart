import CryptoKit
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
        init(_ c: Character, at: Int, _ changed: [String: String] = [:], race: String = "aaaaaaaa", contract: Int = 1) {
            sha = GameVersionsTests.id(c)
            files = ["index.html": "<html>", "src/main.js": "one", "assets/a.webp": "pic"].merging(changed) { $1 }
            let list = files.mapValues { [GameVersionsTests.hash($0), $0.utf8.count] as [Any] }
            bundle = try! JSONSerialization.data(withJSONObject: ["v": 1, "sha": sha, "at": at, "contract": contract, "race": race, "files": list])
        }
    }
    private static func hash(_ s: String) -> String { SHA256.hash(data: Data(s.utf8)).map { String(format: "%02x", $0) }.joined() }

    private let home = FileManager.default.temporaryDirectory.appendingPathComponent("versions-\(UUID().uuidString)")
    private var root: URL!
    private var site: Build?
    private var alter: ((String, Data?) async throws -> Data?)?
    private var asked: [String] = []
    private let lock = NSLock()

    override func setUpWithError() throws { try install(one) }
    override func tearDown() { try? FileManager.default.removeItem(at: home) }

    private let one = Build("1", at: 100)
    private let two = Build("2", at: 200, ["src/main.js": "two", "src/new.js": "new", "assets/a.webp": "PIC"], race: "bbbbbbbb")

    private func install(_ b: Build) throws {
        root = home.appendingPathComponent("app-\(b.sha.prefix(4))")
        for (path, text) in b.files {
            let url = root.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url)
        }
        try b.bundle.write(to: root.appendingPathComponent("bundle.json"))
    }

    private func launch() -> GameVersions {
        let v = GameVersions(shipped: root, dir: home.appendingPathComponent("game"), origin: "https://site")
        v.fetch = { [unowned self] name, max in
            let path = name.components(separatedBy: "?")[0]
            self.lock.withLock { self.asked.append(path) }
            try Task.checkCancellation()
            let plain = self.site.flatMap { path == "version.txt" ? Data(($0.sha + "\n").utf8) : path == "bundle.json" ? $0.bundle : $0.files[path].map { Data($0.utf8) } }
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
    private func update(_ v: GameVersions, online: Bool = false) async -> String {
        await withCheckedContinuation { c in DispatchQueue.main.async { v.update(online: online, progress: { _, _ in }, done: { c.resume(returning: $0) }) } }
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
        async let quiet = update(v)
        try? await Task.sleep(nanoseconds: 200_000_000)
        let stopped = await MainActor.run { v.stop() }
        XCTAssertTrue(stopped)
        let r = await quiet
        expect(r, "failed"); expect(read(boot()), "one")
    }

    func testAVersionThatWillNotStartIsDroppedForGood() async {
        site = two
        _ = await update(boot()); _ = boot()
        site = Build("3", at: 300, ["src/main.js": "bad"])
        _ = await update(boot())
        let v = launch()
        v.loading(v.pick()); expect(read(v), "bad")
        v.failed(v.running, why: "test"); v.loading(v.pick())
        expect(read(v), "two")
        v.booted(v.running)
        var r = await update(v, online: true); expect(r, "failed")   // the site still serves it: no loop
        site = Build("4", at: 400, ["src/main.js": "four"])
        r = await update(v); expect(r, "ready"); expect(read(boot()), "four")
        // ended twice before the title counts as not starting; once does not
        site = Build("5", at: 500, ["src/main.js": "five"]); _ = await update(boot())
        for want in ["five", "five", "four"] { let l = launch(); l.loading(l.pick()); expect(read(l), want) }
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

    func testOnlyASafeListIsAccepted() throws {
        let good = try XCTUnwrap(JSONSerialization.jsonObject(with: two.bundle) as? [String: Any])
        func with(_ change: [String: Any]) -> GameManifest? { GameManifest(try! JSONSerialization.data(withJSONObject: good.merging(change) { $1 })) }
        XCTAssertNotNil(with([:]))
        let file: [Any] = [GameVersionsTests.hash("x"), 1], index = ["index.html": file]
        for path in ["../x", "a/../x", "/etc/passwd", "a//b", ".hidden", "a/.git/x", "C:\\x", "a\\b", "a b", "a/", "", "a\n", "é.js"] {
            XCTAssertNil(with(["files": index.merging([path: file]) { $1 }]), path)
        }
        XCTAssertNil(with(["v": 2])); XCTAssertNil(with(["sha": "x"])); XCTAssertNil(with(["race": ""])); XCTAssertNil(with(["files": [String: Any]()]))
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
            func page(_ cmd: String) { bridge.handle("{\"v\":1,\"cmd\":\"\(cmd)\",\"args\":{}}", origin: ShellConfig.bundledOrigin) { _ in } }
            loader.launchUrl = "https://site/?room=BCDF"
            loader.start(reason: "test")
            page("app.boot")
            XCTAssertEqual(loads, ["2"]); XCTAssertEqual(timers.filter { !$0.1.isCancelled }.map(\.0), [60])
            timers.last!.1.perform()                             // 60 s without app.ready
            XCTAssertEqual(loads, ["2", "1"])
            XCTAssertEqual(changes, [false, true])               // what WebKit kept of the first one is cleared
            XCTAssertNotNil(loader.launchUrl)                    // the link is still for the page that starts
            page("app.boot"); page("app.ready")
            XCTAssertNil(loader.launchUrl); XCTAssertEqual(loader.phase, .ready)
            // the shipped copy: crashes reload it three times, once more, and then stop
            for _ in 0..<5 { loader.webContentCrashed() }
            XCTAssertEqual(loads.count, 6); XCTAssertEqual(loader.phase, .stopped)
            loader.cameToForeground(after: 1)
            XCTAssertEqual(loader.phase, .loading)
        }
    }
}
