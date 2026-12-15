import XCTest

/// Link translation (3.6.3) and the bundled origin's path and range rules (5.1).
final class LinkAndBundleTests: XCTestCase {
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

    func testUniversalLinksFollowTheDebugOrigin() {
        let r = LinkRouter(liveOrigin: "http://localhost:5210")
        let t = r.translate(URL(string: "https://billionaire-kart.okgodoit.com/s/abc123?x=1")!)
        XCTAssertEqual(t?.url, "http://localhost:5210/s/abc123?x=1")
        XCTAssertEqual(t?.source, "universal")
        XCTAssertEqual(r.translate(URL(string: "bkart://open/t/silicon-valley/")!)?.url, "http://localhost:5210/t/silicon-valley/")
    }

    func testRoomChallengeAndOnlineLinksNeedLive() {
        XCTAssertTrue(LinkRouter.needsLive("https://x/?room=BCDF"))
        XCTAssertTrue(LinkRouter.needsLive("https://x/?go=online"))
        XCTAssertFalse(LinkRouter.needsLive("https://x/?room=ABCD"))   // vowels are never in a room code
        XCTAssertTrue(LinkRouter.needsLive("https://x/?room=bcdf"))    // the page upper-cases it
        XCTAssertTrue(LinkRouter.needsLive("https://x/?c=abcdef123456"))
        XCTAssertTrue(LinkRouter.needsLive("https://x/s/abcdef123456"))
        XCTAssertTrue(LinkRouter.needsLive("https://x/s/abcdef123456/"))
        for other in ["https://x/", "https://x/?c=abc", "https://x/s/abc", "https://x/?c=abcdef123456abcdef", "https://x/?c=abcdef-12345",
                      "https://x/t/silicon-valley/", "https://x/t/silicon-valley/?c=abcdef123456", "https://x/#moved=abcdef123456"] {
            XCTAssertFalse(LinkRouter.needsLive(other), other)
        }
        XCTAssertFalse(LinkRouter.needsLive(nil))
        XCTAssertFalse(LinkRouter.needsLive("https://x/?room=BCDF%0A"))   // a trailing newline is not a room code
    }

    func testBundlePaths() {
        let h = BundleSchemeHandler(root: URL(fileURLWithPath: "/tmp/Game"))
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/")!)?.path, "/tmp/Game/index.html")
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/?track=x&auto=1")!)?.path, "/tmp/Game/index.html")
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/src/main.js")!)?.path, "/tmp/Game/src/main.js")
        XCTAssertEqual(h.fileURL(for: URL(string: "bkapp://game/t/x/")!)?.path, "/tmp/Game/t/x/index.html")
        XCTAssertNil(h.fileURL(for: URL(string: "bkapp://game/../etc/passwd")!))
        XCTAssertNil(h.fileURL(for: URL(string: "bkapp://game/a/%2e%2e/%2e%2e/etc")!))
        XCTAssertNil(h.fileURL(for: URL(string: "bkapp://other/index.html")!))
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
    }
}
