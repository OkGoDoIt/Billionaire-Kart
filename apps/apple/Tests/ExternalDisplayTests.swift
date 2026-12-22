import XCTest
import UIKit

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

    func testControllerOnlyAcceptsLocalArtworkAndKnownModes() {
        XCTAssertEqual(TVControls(["mode": "menu"])?.data["mode"] as? String, "menu")
        let c = TVControls(["mode": "race", "racer": "larrysergey", "item": "golden", "handling": "linear", "gasLeft": true])
        XCTAssertEqual(c?.data["handling"] as? String, "linear")
        XCTAssertEqual(c?.data["gasLeft"] as? Bool, true)
        XCTAssertEqual(c?.data["item"] as? String, "golden")
        XCTAssertNil(TVControls(["mode": "game"]))
        XCTAssertNil(TVControls(["mode": "race", "gasLeft": 1]))
        XCTAssertNil(TVControls(["mode": "race", "handling": "invalid"]))
        XCTAssertNil(TVControls(["mode": "race", "racer": "../icons/icon-512"]))
        XCTAssertNil(TVControls(["mode": "race", "item": "boost.webp"]))
    }

    func testControllerPreservesTheSeatAndItemWithoutPassingArbitraryFields() throws {
        let data = try XCTUnwrap(TVControls(["mode": "race", "p": 2, "rank": 3, "rolls": ["star", "boost"],
                                            "gold": false, "unused": "a"])?.data)
        XCTAssertEqual(data["p"] as? Double, 2)
        XCTAssertEqual(data["rank"] as? Double, 3)
        XCTAssertEqual(data["rolls"] as? [String], ["star", "boost"])
        XCTAssertNil(data["unused"])
        XCTAssertNil(TVControls(["mode": "race", "rolls": ["../icon"]]))
        XCTAssertNil(TVControls(["mode": "race", "rank": false]))
    }
}
