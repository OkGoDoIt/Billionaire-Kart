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
        XCTAssertEqual(TVControls(["mode": "menu"])?.mode, .menu)
        let c = TVControls(["mode": "race", "racer": "larrysergey", "item": "golden", "handling": "linear", "gasLeft": true])
        XCTAssertEqual(c?.handling, .linear)
        XCTAssertEqual(c?.gasLeft, true)
        XCTAssertEqual(c?.item, "golden")
        XCTAssertNil(TVControls(["mode": "game"]))
        XCTAssertNil(TVControls(["mode": "race", "gasLeft": 1]))
        XCTAssertNil(TVControls(["mode": "race", "handling": "invalid"]))
        XCTAssertNil(TVControls(["mode": "race", "racer": "../icons/icon-512"]))
        XCTAssertNil(TVControls(["mode": "race", "item": "boost.webp"]))
    }

    func testTVThumbsDriveTogetherAndClearOnInterruption() {
        var input = TVDrive()
        XCTAssertEqual(input.pedal(.began, y: 120, time: 0), .init(gas: true))
        _ = input.wheel(.began, at: .zero, time: 0, center: 85, travel: 50, handling: .linear)
        let lock = input.wheel(.moved, at: CGPoint(x: -62, y: 0), time: 0.1, center: 85, travel: 50, handling: .linear)
        XCTAssertEqual(lock, .init(steer: -1, pastStop: true, gas: true))
        XCTAssertEqual(input.useItem(), .init(steer: -1, pastStop: true, gas: true, fire: true))
        XCTAssertEqual(input.pedal(.moved, y: 150, time: 0.15), .init(steer: -1, pastStop: true, brake: true))
        XCTAssertTrue(JSONSerialization.isValidJSONObject(input.frame.data))
        XCTAssertEqual(input.clear(), .init(lifted: true))
        XCTAssertNil(input.clear())
        XCTAssertNil(input.pedal(.moved, y: 40, time: 0.2))
        XCTAssertNil(input.wheel(.ended, at: .zero, time: 0.21, center: 85, travel: 50, handling: .linear))
    }

    func testTVFlickAfterHoldingGasWithoutMovement() {
        var input = TVDrive()
        _ = input.pedal(.began, y: 249, time: 0)
        // A stationary thumb may send its next event only after crossing the flick threshold.
        XCTAssertEqual(input.pedal(.moved, y: 184, time: 0.5), .init(gas: true, fire: true))
        XCTAssertNil(input.pedal(.moved, y: 169, time: 0.52))
        XCTAssertNil(input.pedal(.moved, y: 249, time: 0.7))
        XCTAssertNil(input.pedal(.moved, y: 215, time: 1.5))
        XCTAssertEqual(input.pedal(.moved, y: 193, time: 1.52), .init(gas: true, fire: true))
        XCTAssertEqual(input.pedal(.moved, y: 294, time: 2), .init(brake: true))
        XCTAssertEqual(input.pedal(.moved, y: 244, time: 3), .init(gas: true))
    }

    func testTVItemGesturesNeverFireOnCancellationOrBrakeRelease() {
        var input = TVDrive()
        _ = input.pedal(.began, y: 120, time: 0)
        _ = input.pedal(.moved, y: 174, time: 0.1)
        XCTAssertEqual(input.pedal(.moved, y: 120, time: 0.15), .init(gas: true))
        XCTAssertEqual(input.pedal(.moved, y: 70, time: 0.2), .init(gas: true, fire: true))
        XCTAssertNil(input.pedal(.moved, y: 20, time: 0.25))
        _ = input.wheel(.began, at: .zero, time: 0.3, center: 80, travel: 50, handling: .classic)
        XCTAssertEqual(input.wheel(.cancelled, at: .zero, time: 0.35, center: 80, travel: 50, handling: .classic),
                       .init(gas: true, lifted: true))
        _ = input.wheel(.began, at: .zero, time: 0.4, center: 80, travel: 50, handling: .classic)
        XCTAssertEqual(input.wheel(.ended, at: .zero, time: 0.5, center: 80, travel: 50, handling: .classic),
                       .init(gas: true, fire: true, lifted: true))
        XCTAssertEqual(input.pedal(.cancelled, y: 20, time: 0.6), .init())
    }

    @MainActor func testTVHandsetChangesControlsOnlyWhenThePlayerCanUseThem() throws {
        let view = PlayingOnTVView(fontsRoot: Bundle.main.bundleURL.appendingPathComponent("Game/assets/fonts"))
        var messages: [[String: Any]] = []
        view.onInput = { messages.append($0) }
        let actions = { view.subviews.compactMap { $0 as? UIControl }.filter { !$0.isHidden } }
        view.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
        view.layoutIfNeeded()
        XCTAssertEqual(actions().count, 1)
        view.show(screen: "race")
        view.layoutIfNeeded()
        XCTAssertEqual(actions().count, 2) // A page without display.controls gets the old remote.
        XCTAssertFalse(actions()[0].frame.intersects(actions()[1].frame))
        view.configure(try XCTUnwrap(TVControls(["mode": "idle", "intro": true])))
        XCTAssertEqual(view.backLabel, "Skip")
        XCTAssertEqual(actions().count, 2)
        view.configure(try XCTUnwrap(TVControls(["mode": "idle"])))
        XCTAssertEqual(view.backLabel, "Pause")
        view.show(screen: "pause")
        view.configure(try XCTUnwrap(TVControls(["mode": "menu"])))
        XCTAssertEqual(view.backLabel, "Resume")
        for size in [CGSize(width: 320, height: 568), CGSize(width: 568, height: 320), CGSize(width: 820, height: 1180)] {
            view.frame = CGRect(origin: .zero, size: size)
            view.layoutIfNeeded()
            XCTAssertEqual(actions().count, 7)
            for button in actions() {
                XCTAssertTrue(view.bounds.contains(button.frame))
                XCTAssertGreaterThanOrEqual(min(button.bounds.width, button.bounds.height), 44)
                XCTAssertFalse(actions().contains { $0 !== button && $0.frame.intersects(button.frame) })
            }
        }
        for button in actions() { button.sendActions(for: .touchUpInside) }
        XCTAssertEqual(Set(messages.compactMap { $0["action"] as? String }), ["up", "down", "left", "right", "confirm"])
        view.show(screen: "race")
        view.configure(try XCTUnwrap(TVControls(["mode": "race", "gasLeft": true])))
        view.layoutIfNeeded()
        let pedal = try XCTUnwrap(view.subviews.first { $0.accessibilityLabel == "Accelerate" })
        XCTAssertLessThan(pedal.center.x, view.bounds.midX)
        XCTAssertTrue(pedal.accessibilityActivate())
        XCTAssertEqual(messages.last?["gas"] as? Bool, true)
        view.configure(try XCTUnwrap(TVControls(["mode": "race", "gasLeft": true, "item": "boost"])))
        XCTAssertEqual(messages.last?["gas"] as? Bool, true, "Picking up an item never releases GO")
        view.show(screen: "pause")
        XCTAssertEqual(messages.last?["gas"] as? Bool, false)
        view.configure(nil)
        XCTAssertEqual(actions().count, 2)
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
