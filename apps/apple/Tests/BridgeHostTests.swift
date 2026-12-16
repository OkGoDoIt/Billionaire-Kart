import XCTest

/// The bridge's inbound rules (3.2): a request is answered exactly once, whatever its handler does.
final class BridgeHostTests: XCTestCase {
    private func host() -> BridgeHost {
        BridgeHost(isAllowedOrigin: { _ in true })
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
