import XCTest

/// Link translation (3.6.3) and the bundled origin's path and range rules (5.1).
final class LinkAndBundleTests: XCTestCase {
    func testLanguageIsPartOfTheLinkAndNeverReplacesItsDestination() throws {
        let site = ShellConfig.releaseLiveOrigin, r = LinkRouter(liveOrigin: live)
        for (rest, first) in [("/play?lang=es", "es"), ("/play/?lang=vi&room=BCDF&i=abcdefghij", "vi"),
                              ("/?race=davos&quick=1&lang=pt_BR", "pt_BR"), ("/r/BCDF?lang=zh%2DHant", "zh-Hant"),
                              ("/s/abcdefghij?lang=es-MX&lang=de", "es-MX"), ("/pad/?lang=auto#BCDF", "auto"),
                              ("/?lang=ar#moved=a%2Bb", "ar")] {
            for origin in [site, "bkart://open"] {
                let translated = try XCTUnwrap(r.translate(URL(string: origin + rest)!))
                XCTAssertEqual(translated.url, live + rest)
                XCTAssertEqual(LinkRouter.entryLanguage(translated.url), first)
                XCTAssertEqual(r.fromPage(translated.url), translated.url)
            }
        }
        XCTAssertNil(LinkRouter.entryLanguage(live + "/play#lang=vi"))
        XCTAssertNil(LinkRouter.entryLanguage(live + "/play?lang&lang=es"))
        for origin in ["bkart://u@open", "bkart://open:8080", "https://u@billionaire-kart.okgodoit.com"] {
            XCTAssertNil(r.translate(URL(string: origin + "/play?lang=es")!))
        }
    }

    func testGameLanguageOnlyUsesInstalledResourcesForThisSession() throws {
        let before = Locale.preferredLanguages
        let temp = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).bundle")
        defer {
            GameLanguage.use(nil)
            try? FileManager.default.removeItem(at: temp)
        }
        for (tag, title) in [("es", "Juego"), ("zh-Hant", "遊戲")] {
            let dir = temp.appendingPathComponent(tag + ".lproj")
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try "\"Game\" = \"\(title)\";".write(to: dir.appendingPathComponent("Localizable.strings"), atomically: true, encoding: .utf8)
        }
        let app = try XCTUnwrap(Bundle(url: temp))
        XCTAssertTrue(GameLanguage.use("es", in: app))
        XCTAssertEqual(bkText("Game"), "Juego")
        XCTAssertFalse(GameLanguage.use("ES", in: app))
        XCTAssertEqual(bkText("Game", system: true), NSLocalizedString("Game", comment: ""))
        XCTAssertTrue(GameLanguage.use("zh_hant", in: app))
        XCTAssertEqual(bkText("Game"), "遊戲")
        for bad in ["../es", "es/x", "auto", "", "xx", "en-US", "Base"] {
            GameLanguage.use(bad, in: app)
            XCTAssertEqual(GameLanguage.current, Bundle.main)
        }
        XCTAssertEqual(Locale.preferredLanguages, before)
    }

    func testSchemeLinksMapToTheLiveOrigin() {
        let r = LinkRouter(liveOrigin: "https://billionaire-kart.okgodoit.com")
        XCTAssertEqual(r.translate(URL(string: "bkart://open/?room=BCDF")!)?.url, "https://billionaire-kart.okgodoit.com/?room=BCDF")
        XCTAssertEqual(r.translate(URL(string: "bkart://open/?room=BCDF")!)?.source, "scheme")
        XCTAssertEqual(r.translate(URL(string: "bkart://open/#moved=abc")!)?.url, "https://billionaire-kart.okgodoit.com/#moved=abc")
        XCTAssertEqual(r.translate(URL(string: "bkart://open")!)?.url, "https://billionaire-kart.okgodoit.com/")
        XCTAssertNil(r.translate(URL(string: "bkart://evil/?room=BCDF")!))
        XCTAssertNil(r.translate(URL(string: "javascript:alert(1)")!))
        XCTAssertNil(r.translate(URL(string: "https://example.com/?room=BCDF")!))
    }

    func testWhoInvitedSurvives() {
        let site = "https://billionaire-kart.okgodoit.com", r = LinkRouter(liveOrigin: site)
        for rest in ["/?room=BCDF&i=abcdefghij", "/s/abcdefghij?i=abcdefghij"] {
            XCTAssertEqual(r.translate(URL(string: site + rest)!)?.url, site + rest)
            XCTAssertEqual(r.translate(URL(string: "bkart://open" + rest)!)?.url, site + rest)
            XCTAssertEqual(r.fromPage(site + rest), site + rest)
        }
    }

    func testUniversalLinksFollowTheDebugOrigin() {
        let r = LinkRouter(liveOrigin: "http://localhost:5210")
        let t = r.translate(URL(string: "https://billionaire-kart.okgodoit.com/s/abc123?x=1")!)
        XCTAssertEqual(t?.url, "http://localhost:5210/s/abc123?x=1")
        XCTAssertEqual(t?.source, "universal")
        XCTAssertEqual(r.translate(URL(string: "bkart://open/t/silicon-valley/")!)?.url, "http://localhost:5210/t/silicon-valley/")
    }

    private var live: String { "http://localhost:5210" }

    func testPageLinksPassOnlyTheChecksOfALinkFromOutside() {
        let r = LinkRouter(liveOrigin: live)
        XCTAssertEqual(r.fromPage("http://localhost:5210/?room=BCDF"), "http://localhost:5210/?room=BCDF")
        XCTAssertEqual(r.fromPage("http://localhost:5210/?c=abcdef123456"), "http://localhost:5210/?c=abcdef123456")
        XCTAssertEqual(r.fromPage("http://localhost:5210/s/abcdef123456"), "http://localhost:5210/s/abcdef123456")
        XCTAssertEqual(r.fromPage("http://localhost:5210/t/silicon-valley/"), "http://localhost:5210/t/silicon-valley/")
        // the production origin maps to the app's live origin, as a universal link does
        XCTAssertEqual(r.fromPage("https://billionaire-kart.okgodoit.com/?room=BCDF"), "http://localhost:5210/?room=BCDF")
        for bad in ["https://example.com/?room=BCDF", "http://localhost:5211/?room=BCDF", "bkapp://game/?room=BCDF",
                    "http://localhost:5210/admin", "http://localhost:5210/s/abc/../../admin", "http://localhost:5210/src/main.js",
                    "http://localhost:5210/t/x/y/", "javascript:alert(1)", "http://user@localhost:5210/?room=BCDF",
                    "http://localhost:5210/" + String(repeating: "x", count: 70_000), "not a url"] {
            XCTAssertNil(r.fromPage(bad), bad)
        }
        let release = LinkRouter(liveOrigin: ShellConfig.releaseLiveOrigin)
        XCTAssertEqual(release.fromPage("https://billionaire-kart.okgodoit.com/?c=abcdef123456"),
                       "https://billionaire-kart.okgodoit.com/?c=abcdef123456")
        XCTAssertNil(release.fromPage("http://localhost:5210/?room=BCDF"))   // a debug origin is not a release link
    }

    func testOutsideLinksNeedAGamePath() {
        let r = LinkRouter(liveOrigin: live)
        XCTAssertNotNil(r.translate(URL(string: "bkart://open/?room=BCDF")!))
        XCTAssertEqual(r.translate(URL(string: "https://billionaire-kart.okgodoit.com/play?room=BCDF")!)?.url, live + "/play?room=BCDF")
        XCTAssertNotNil(r.translate(URL(string: "bkart://open/play/?race=mars-colony")!))
        XCTAssertNil(r.translate(URL(string: "bkart://open/playground")!))
        XCTAssertNil(r.translate(URL(string: "bkart://open/admin")!))
        XCTAssertNil(r.translate(URL(string: "https://billionaire-kart.okgodoit.com/assets/x.png")!))
    }

    func testTheLogNamesNoQueryValuesAndNoFragment() {
        let d = LinkRouter.describe(URL(string: "bkart://open/?room=BCDF#moved=SECRETSAVE")!)
        XCTAssertFalse(d.contains("BCDF"))
        XCTAssertFalse(d.contains("SECRETSAVE"))
        XCTAssertTrue(d.contains("[room]"))
        let invitation = LinkRouter.describe(URL(string: "bkart://open/r/BCDF?i=from-card")!)
        XCTAssertFalse(invitation.contains("BCDF"))
        XCTAssertFalse(invitation.contains("from-card"))
    }

    func testBundlePaths() {
        let h = BundleSchemeHandler(root: URL(fileURLWithPath: "/tmp/Game"))
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/")!)?.path, "/tmp/Game/index.html")
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/?track=x&auto=1")!)?.path, "/tmp/Game/index.html")
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/src/main.js")!)?.path, "/tmp/Game/src/main.js")
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/t/x/")!)?.path, "/tmp/Game/t/x/index.html")
        XCTAssertNil(h.fileURL(for: URL(string: "bkapp://game/../etc/passwd")!))
        XCTAssertNil(h.fileURL(for: URL(string: "bkapp://game/a/%2e%2e/%2e%2e/etc")!))
        XCTAssertNil(h.fileURL(for: URL(string: "bkapp://game/src/%00main.js")!))
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game//a//b%20c.js")!)?.path, "/tmp/Game/a/b c.js")
        XCTAssertNil(h.fileURL(for: URL(string: "bkapp://other/index.html")!))
        // a downloaded version answers from its own list, and only for paths on it
        h.downloaded = { { ["src/main.js": URL(fileURLWithPath: "/tmp/f/abc"), "index.html": URL(fileURLWithPath: "/tmp/f/def")][$0] } }
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/src/main.js")!)?.path, "/tmp/f/abc")
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/?go=online")!)?.path, "/tmp/f/def")
        XCTAssertNil(h.fileURL(for: URL(string: "bkapp://game/src/other.js")!))
        XCTAssertNil(h.fileURL(for: URL(string: "bkapp://game/%2e%2e/main.js")!))
        XCTAssertEqual(BundleSchemeHandler.mimeType(for: "a.js"), "text/javascript; charset=utf-8")
        XCTAssertEqual(BundleSchemeHandler.mimeType(for: "a.webmanifest"), "application/manifest+json")
        XCTAssertEqual(BundleSchemeHandler.mimeType(for: "a.bin"), "application/octet-stream")
    }

    func testRanges() {
        XCTAssertEqual(BundleSchemeHandler.parseRange("bytes=0-99", total: 1000).map { [$0.0, $0.1] }, [0, 99])
        XCTAssertEqual(BundleSchemeHandler.parseRange("bytes=900-", total: 1000).map { [$0.0, $0.1] }, [900, 999])
        XCTAssertEqual(BundleSchemeHandler.parseRange("bytes=-100", total: 1000).map { [$0.0, $0.1] }, [900, 999])
        XCTAssertEqual(BundleSchemeHandler.parseRange("bytes=0-5000", total: 1000).map { [$0.0, $0.1] }, [0, 999])
        let unsat = BundleSchemeHandler.parseRange("bytes=2000-", total: 1000)!
        XCTAssertGreaterThan(unsat.0, unsat.1)
        XCTAssertNil(BundleSchemeHandler.parseRange("bytes=0-1,5-6", total: 1000))
        XCTAssertNil(BundleSchemeHandler.parseRange("items=0-1", total: 1000))
    }

    func testRespondServesStatusHeadersAndRanges() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("game-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        try Data("0123456789".utf8).write(to: root.appendingPathComponent("a.mp3"))
        let h = BundleSchemeHandler(root: root)
        let (s1, h1, b1) = h.respond(url: URL(string: "bkapp://game/a.mp3")!, range: nil)
        XCTAssertEqual(s1, 200); XCTAssertEqual(h1["Content-Type"], "audio/mpeg"); XCTAssertEqual(b1.count, 10)
        XCTAssertEqual(h1["Cache-Control"], "no-cache"); XCTAssertEqual(h1["Content-Length"], "10")
        let (s2, h2, b2) = h.respond(url: URL(string: "bkapp://game/a.mp3")!, range: "bytes=2-4")
        XCTAssertEqual(s2, 206); XCTAssertEqual(String(data: b2, encoding: .utf8), "234"); XCTAssertEqual(h2["Content-Range"], "bytes 2-4/10")
        let (s3, _, _) = h.respond(url: URL(string: "bkapp://game/missing.js")!, range: nil)
        XCTAssertEqual(s3, 404)
        let (s4, h4, _) = h.respond(url: URL(string: "bkapp://game/a.mp3")!, range: "bytes=50-")
        XCTAssertEqual(s4, 416); XCTAssertEqual(h4["Content-Range"], "bytes */10")
        let folder = root.appendingPathComponent("src", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        try Data().write(to: folder.appendingPathComponent("empty.js"))
        XCTAssertEqual(h.respond(url: URL(string: "bkapp://game/src/empty.js")!, range: nil).0, 200)
        for path in ["src", "src/missing", "src/%2e%2e/a.mp3"] {
            let url = URL(string: "bkapp://game/" + path)!
            XCTAssertEqual(h.respond(url: url, range: nil).0, 404)
            XCTAssertEqual(h.respond(url: url, range: "bytes=0-2").0, 404)
        }
    }
}
