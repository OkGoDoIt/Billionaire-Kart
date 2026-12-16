import XCTest

/// Play on TV (3.6.14): what `display.changed` says, and which `display.use` arguments are accepted.
final class ExternalDisplayTests: XCTestCase {
    func testReportNeverSaysExternalWithoutAScreen() {
        var r = DisplayReport()
        XCTAssertTrue(r.data["external"] is NSNull)
        XCTAssertEqual(r.data["using"] as? String, "device")
        r.usingExternal = true   // a stale flag with no screen still reads as the phone
        XCTAssertEqual(r.data["using"] as? String, "device")
        r.external = DisplayReport.Screen(w: 1920, h: 1080, hz: 60)
        XCTAssertEqual(r.data["using"] as? String, "external")
        XCTAssertEqual(r.data["external"] as? [String: Int], ["w": 1920, "h": 1080, "hz": 60])
        XCTAssertTrue(JSONSerialization.isValidJSONObject(r.data))
    }

    func testScreenSizeIsPixelsLandscapeFirst() {
        XCTAssertEqual(DisplayReport.screen(points: CGSize(width: 1920, height: 1080), scale: 1, hz: 60),
                       DisplayReport.Screen(w: 1920, h: 1080, hz: 60))
        XCTAssertEqual(DisplayReport.screen(points: CGSize(width: 1080, height: 1920), scale: 2, hz: 120),
                       DisplayReport.Screen(w: 3840, h: 2160, hz: 120))
        XCTAssertEqual(DisplayReport.screen(points: .zero, scale: 1, hz: -1), DisplayReport.Screen(w: 0, h: 0, hz: 0))
    }

    func testDisplayUseTargets() {
        XCTAssertEqual(DisplayReport.target(["target": "external"]), "external")
        XCTAssertEqual(DisplayReport.target(["target": "device"]), "device")
        XCTAssertNil(DisplayReport.target(["target": "tv"]))
        XCTAssertNil(DisplayReport.target(["target": 1]))
        XCTAssertNil(DisplayReport.target([:]))
    }

    func testThePhoneButtonSaysWhatBackDoesOnEachScreen() {
        XCTAssertEqual(PlayingOnTVView.backLabel(screen: "race"), "Pause")
        XCTAssertEqual(PlayingOnTVView.backLabel(screen: "pause"), "Resume")
        XCTAssertEqual(PlayingOnTVView.backLabel(screen: "onlinePause"), "Resume")
        XCTAssertEqual(PlayingOnTVView.backLabel(screen: "main"), "Back")
        XCTAssertEqual(PlayingOnTVView.backLabel(screen: "racers"), "Back")
        XCTAssertEqual(PlayingOnTVView.backLabel(screen: "onlineRoom"), "Back")
        for screen in ["title", "results", "cupResults", "onlineResults"] {   // app.back does nothing there
            XCTAssertNil(PlayingOnTVView.backLabel(screen: screen), screen)
        }
        XCTAssertNil(PlayingOnTVView.backLabel(screen: nil))
    }
}
