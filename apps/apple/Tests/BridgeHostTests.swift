import XCTest
import WebKit

/// The bridge's inbound rules (3.2): a request is answered exactly once, whatever its handler does.
final class BridgeHostTests: XCTestCase {
    private func host() -> BridgeHost {
        BridgeHost(isAllowedOrigin: { _ in true })
    }

    func testScreenshotEchoesDoNotHideSeparateRapidCaptures() {
        let bridge = host(), start = ContinuousClock.now
        bridge.screenshot(at: start)
        bridge.screenshot(at: start + .milliseconds(8))
        XCTAssertEqual(bridge.pending.map(\.ev), ["app.screenshot"])
        bridge.screenshot(at: start + .milliseconds(50))
        bridge.screenshot(at: start + .milliseconds(50))
        bridge.screenshot(at: start + .milliseconds(150))
        XCTAssertEqual(bridge.pending.map(\.ev), Array(repeating: "app.screenshot", count: 3))
    }

    @MainActor func testReloadSupersedesBackgroundScriptAndLaterSavesStillReachWebKit() async throws {
        let bridge = host(), controller = WKUserContentController()
        bridge.install(in: controller)
        bridge.allowedOriginsForScript = ["bkapp://game"]
        var value = "first"
        let captured = expectation(description: "first snapshot")
        bridge.shellFields = {
            XCTAssertTrue(Thread.isMainThread)
            if value == "first" {
                // Run before the encoder can post its result to main.
                DispatchQueue.main.async {
                    value = "reload"
                    bridge.prepareForNavigation()
                    captured.fulfill()
                }
            }
            return ["save": ["key": ["v": value]]]
        }
        bridge.scheduleRebuild()
        await fulfillment(of: [captured], timeout: 5)
        XCTAssertTrue(controller.userScripts.first?.source.contains(#""v":"reload""#) == true)
        value = "last"
        bridge.scheduleRebuild()
        for _ in 0..<100 {
            if controller.userScripts.first?.source.contains(#""v":"last""#) == true { break }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        XCTAssertEqual(controller.userScripts.count, 1)
        XCTAssertTrue(controller.userScripts.first?.source.contains(#""v":"last""#) == true)
    }

    func testARequestIsAnsweredOnceEvenWhenItsHandlerRepliesTwice() {
        let b = host()
        b.addCaps(["share"])
        b.onRequest("share.open", cap: "share") { _, reply in
            reply(.success(["result": "cancelled"]))   // the share sheet's handler firing early
            reply(.success(["result": "shared"]))      // and again when the player shares after all
            reply(.failure(.invalid("late")))
        }
        var answers: [String?] = []
        b.handle(#"{"v":1,"id":3,"cmd":"share.open","args":{}}"#, origin: "bkapp://game") { answers.append($0) }
        XCTAssertEqual(answers.count, 1)
        XCTAssertTrue(answers[0]?.contains("\"cancelled\"") == true)
    }

    func testSavingAPictureDoesNotHoldUpSharingIt() {
        let b = host()
        var time = Date(timeIntervalSince1970: 0), front = true, id = 0
        b.now = { time }; b.isForeground = { front }
        b.onRequest("media.saveImage", sideEffect: true) { _, reply in reply(.success([:])) }
        b.onRequest("share.open", sideEffect: true, gap: 0) { _, reply in reply(.success([:])) }
        func ask(_ cmd: String) -> Bool {
            var ok = false
            id += 1
            b.handle("{\"v\":1,\"id\":\(id),\"cmd\":\"\(cmd)\",\"args\":{}}", origin: "bkapp://game") { ok = $0?.contains("\"ok\":true") == true }
            return ok
        }
        XCTAssertTrue(ask("media.saveImage")); XCTAssertTrue(ask("share.open"))
        XCTAssertTrue(ask("share.open"))          // closed at once, and opened again
        XCTAssertFalse(ask("media.saveImage"))    // a second copy by a double tap
        time += 2; XCTAssertTrue(ask("media.saveImage"))
        front = false; XCTAssertFalse(ask("share.open"))
    }

    func testLargeVideoEnvelopesKeepPictureAndForegroundLimits() {
        let b = host(), base64 = String(repeating: "A", count: BridgeHost.parseLimit)
        b.addCaps(["shareVideo", "share"])
        b.onRequest("share.video", cap: "shareVideo", maxBytes: 16 * 1024 * 1024 + 4096, sideEffect: true, gap: 0) { a, reply in
            XCTAssertEqual(a["base64"] as? String, base64)
            reply(.success(["result": "cancelled"]))
        }
        b.onRequest("share.open", cap: "share", maxBytes: 4 * 1024 * 1024 + 4096) { _, _ in XCTFail("oversized picture") }
        func ask(_ cmd: String) -> String {
            var result = ""
            b.handle(#"{"v":1,"id":1,"cmd":"\#(cmd)","args":{"mime":"video/mp4","base64":"\#(base64)"}}"#,
                     origin: "bkapp://game") { result = $0 ?? "" }
            return result
        }
        XCTAssertTrue(ask("share.video").contains("cancelled"))
        XCTAssertTrue(ask("share.open").contains("invalid"))
        b.isForeground = { false }
        XCTAssertTrue(ask("share.video").contains("denied"))
    }

    func testANoticeIsAnsweredOnceWithNothing() {
        let b = host()
        var ran = 0
        b.onNotice("app.ready") { _ in ran += 1 }
        var answers: [String?] = []
        b.handle(#"{"v":1,"cmd":"app.ready","args":{}}"#, origin: "bkapp://game") { answers.append($0) }
        XCTAssertEqual(answers.count, 1)
        XCTAssertNil(answers[0])
        XCTAssertEqual(ran, 1)
    }
}
