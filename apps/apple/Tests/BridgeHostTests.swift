import XCTest

/// The bridge's inbound rules (3.2): a request is answered exactly once, whatever its handler does.
final class BridgeHostTests: XCTestCase {
    private func host() -> BridgeHost {
        BridgeHost(isAllowedOrigin: { _ in true }, bundledOrigin: "bkapp://game")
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
