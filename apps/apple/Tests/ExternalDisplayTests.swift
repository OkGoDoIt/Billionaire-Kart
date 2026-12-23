import AVFAudio
import XCTest
import UIKit
import WebKit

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

    /// A 4K TV over AirPlay gives the window 3840 by 2160 points (Roger's, 22 Dec 2026). The page is full HD and shown larger.
    func testAPageOnATVIsNeverLargerThanFullHD() {
        let uhd = TVViewController.page(in: CGSize(width: 3840, height: 2160))
        XCTAssertEqual(uhd.size, CGSize(width: 1920, height: 1080))
        XCTAssertEqual(uhd.scale, 2)
        for same in [CGSize(width: 1920, height: 1080), CGSize(width: 1280, height: 720), CGSize(width: 720, height: 480)] {
            XCTAssertEqual(TVViewController.page(in: same).size, same)
            XCTAssertEqual(TVViewController.page(in: same).scale, 1)
        }
        let wide = TVViewController.page(in: CGSize(width: 5120, height: 2160))   // the whole screen stays covered
        XCTAssertEqual(wide.size.width * wide.scale, 5120, accuracy: 0.01)
        XCTAssertEqual(wide.size.height, 1080, accuracy: 0.01)
    }

    func testDisplayUseTargets() {
        XCTAssertEqual(DisplayReport.target(["target": "external"]), "external")
        XCTAssertEqual(DisplayReport.target(["target": "device"]), "device")
        XCTAssertNil(DisplayReport.target(["target": "tv"]))
        XCTAssertNil(DisplayReport.target(["target": 1]))
        XCTAssertNil(DisplayReport.target([:]))
    }

    // MARK: how it went

    /// A story on a clock that stands still until it is told to go on.
    private final class Teller {
        private var time = ContinuousClock.now
        lazy var story = DisplayStory { [unowned self] in self.time }
        func wait(_ ms: Int) { time = time.advanced(by: .milliseconds(ms)) }
        func steps(_ data: [String: Any]) -> [String]? { (data["steps"] as? [[Any]])?.map { "\($0[0]) \($0[1])" } }
    }
    private typealias Why = DisplayStory.Why

    func testTheConnectionIsReadOffTheKindOfSoundOutput() {
        XCTAssertEqual(DisplayReport.link([.airPlay]), .airplay)
        XCTAssertEqual(DisplayReport.link([.HDMI]), .cable)
        XCTAssertEqual(DisplayReport.link([.displayPort]), .cable)
        if #available(iOS 27.0, *) { XCTAssertEqual(DisplayReport.link([.mediaDeviceExtension]), .other) }
        // A screen without speakers, headphones during AirPlay, and a dock or a headset: they say nothing about the TV.
        for port in [AVAudioSession.Port.builtInSpeaker, .headphones, .bluetoothA2DP, .usbAudio, .thunderbolt] { XCTAssertNil(DisplayReport.link([port]), port.rawValue) }
        XCTAssertNil(DisplayReport.link([]))
        XCTAssertNil(DisplayReport.link([.airPlay, .HDMI]), "both: which one has the picture?")
        XCTAssertEqual(DisplayReport.link([.airPlay, .airPlay]), .airplay)
    }

    func testAnArrivalSaysWhoMovedTheGameAndHowLongItTook() {
        for by in [DisplayStory.By.auto, .player] {
            let t = Teller()
            t.story.tv(true)
            t.wait(9000)
            t.story.begin(by)
            t.wait(640)
            t.story.arrived()
            let data = t.story.tell()
            XCTAssertEqual(data["by"] as? String, by.rawValue)
            XCTAssertEqual(data["ms"] as? Int, 640)
            XCTAssertEqual(data.count, 2, "no reason, no steps")
            XCTAssertTrue(t.story.tell().isEmpty, "told once")
        }
    }

    func testEveryFailureHasItsReasonTheAttemptAndTheSteps() {
        for why in [Why.noScene, .noMove, .gone, .notReady] {
            let t = Teller()
            t.story.tv(true)
            t.wait(1000)
            t.story.begin(.player)
            t.story.note(.opening)
            t.wait(5000)
            t.story.failed(why)
            let data = t.story.tell()
            XCTAssertEqual(data["failed"] as? Bool, true)
            XCTAssertEqual(data["why"] as? String, why.rawValue)
            XCTAssertEqual(data["by"] as? String, "player")
            XCTAssertEqual(data["ms"] as? Int, 5000)
            XCTAssertEqual(t.steps(data), ["6000 found", "5000 asked", "5000 opening"])
            XCTAssertTrue(t.story.tell().isEmpty)
        }
    }

    /// The controller stopped working: the game is back on the phone, and that is a failure, too.
    func testABrokenControllerIsAFailureAndAReturnInOne() {
        let t = Teller()
        t.story.begin(.auto)
        t.story.arrived()
        _ = t.story.tell()
        t.wait(5000)
        t.story.note(.controller)
        t.story.back(.controller)
        let data = t.story.tell()
        XCTAssertEqual(data["failed"] as? Bool, true)
        XCTAssertEqual(data["why"] as? String, "controller")
        XCTAssertEqual(data["by"] as? String, "auto")
        XCTAssertEqual(data["ms"] as? Int, 5000)
        XCTAssertEqual(t.steps(data), ["5000 auto", "5000 moved", "0 controller", "0 home"])
    }

    func testEveryReturnHasItsReasonAndOnlyALostTVHasSteps() {
        for why in [Why.playHere, .game, .background, .lost] {
            let t = Teller()
            t.story.tv(true)
            t.story.begin(.auto)
            t.story.arrived()
            _ = t.story.tell()
            t.wait(60_000)
            if why == .lost { t.story.tv(false) }
            t.story.back(why)
            let data = t.story.tell()
            XCTAssertEqual(data["why"] as? String, why.rawValue)
            XCTAssertNil(data["failed"])
            XCTAssertNil(data["by"], "that was the way there")
            XCTAssertNil(data["ms"])
            XCTAssertEqual(t.steps(data), why == .lost ? ["60000 found", "60000 auto", "60000 moved", "0 gone", "0 home"] : nil)
        }
    }

    /// iOS 27 takes the scene on the TV from an app that leaves the screen, and then says that the TV is gone, too. Before it,
    /// the scene ends when the phone is locked. Nobody lost a TV in either case.
    func testLeavingTheAppIsNotALostTV() {
        XCTAssertEqual(DisplayStory.sceneEnded(phone: .foregroundActive), .lost)
        XCTAssertEqual(DisplayStory.sceneEnded(phone: .foregroundInactive), .lost, "AirPlay is stopped in Control Center, over the game")
        XCTAssertEqual(DisplayStory.sceneEnded(phone: .background), .background)
        XCTAssertEqual(DisplayStory.sceneEnded(phone: nil), .background)

        let t = Teller()
        t.story.front(true)
        t.story.tv(true)
        t.story.front(false)
        t.story.back(.background)
        XCTAssertNil(t.story.tell()["steps"])
        t.story.tv(false, away: true)
        t.story.front(true)
        t.story.tv(true)
        t.story.failed(.noScene)
        XCTAssertEqual(t.steps(t.story.tell()), ["0 front", "0 found", "0 behind", "0 home", "0 front", "0 found"], "and no TV that went away")
    }

    /// The whole way through the bridge: what a page hears, and what the next page does not.
    func testAPageThatAsksForATVThatIsNotThere() throws {
        let bridge = BridgeHost { _ in true }, host = UIViewController(), web = WKWebView()
        let display = try XCTUnwrap(ExternalDisplay.attach(to: bridge, host: host, webView: web, gameRoot: Bundle(for: Self.self).bundleURL))
        func last() throws -> [String: Any] {
            let event = try XCTUnwrap(bridge.pending.last)
            XCTAssertEqual(event.ev, "display.changed")
            return try XCTUnwrap((JSONSerialization.jsonObject(with: Data(event.text.utf8)) as? [String: Any])?["data"] as? [String: Any])
        }
        bridge.handle(#"{"v":1,"cmd":"display.use","args":{"target":"external"}}"#, origin: ShellConfig.bundledOrigin) { XCTAssertNil($0) }
        var data = try last()
        XCTAssertEqual(data["failed"] as? Bool, true)
        XCTAssertEqual(data["why"] as? String, "not_ready")
        XCTAssertEqual(data["by"] as? String, "player")
        XCTAssertNotNil(data["ms"] as? Int)
        XCTAssertEqual((data["steps"] as? [[Any]])?.last?.last as? String, "asked")
        XCTAssertNil(data["link"], "no TV")
        display.pageChanged()
        data = try last()
        XCTAssertEqual(Set(data.keys), ["external", "using"])
    }

    /// An attempt the page called off leaves nothing for the next one.
    func testNothingIsToldOfAnAttemptThatWasCalledOff() {
        let t = Teller()
        t.story.begin(.player)
        t.story.calledOff()
        XCTAssertTrue(t.story.tell().isEmpty)
        t.wait(3000)
        t.story.failed(.gone)
        let data = t.story.tell()
        XCTAssertNil(data["by"])
        XCTAssertNil(data["ms"])
    }

    /// Going Home a moment after a TV was connected is not a problem with the TV. A player who asked is told, as before.
    func testLeavingTheAppInTheMiddleOfAnAttempt() {
        for (by, away, why) in [(DisplayStory.By.auto, true, nil), (.auto, false, Why.gone), (.player, true, .notReady), (.player, false, .gone)] {
            let t = Teller()
            t.story.tv(true)
            t.story.begin(by)
            t.story.interrupted(away: away)
            let data = t.story.tell()
            XCTAssertEqual(data["why"] as? String, why?.rawValue)
            XCTAssertEqual(data["failed"] as? Bool, why == nil ? nil : true)
            XCTAssertEqual(data["by"] as? String, why == nil ? nil : by.rawValue)
        }
    }

    func testStepsAreTheLastTwentyEachChangeOnceAndToldOnce() {
        let t = Teller()
        t.story.tv(false)   // it never was there
        t.story.tv(true)
        t.story.tv(true)
        t.story.front(true)
        t.story.front(true)
        t.story.note(.resized)
        t.wait(10)
        t.story.note(.resized)   // it is still settling
        t.story.front(false)
        t.story.front(false)
        t.story.failed(.gone)
        XCTAssertEqual(t.steps(t.story.tell()), ["10 found", "10 front", "10 resized", "0 behind"])
        t.story.failed(.gone)
        XCTAssertEqual(t.steps(t.story.tell()), [], "never with a later message")

        for _ in 0..<9 { t.story.tv(false); t.wait(1); t.story.tv(true); t.wait(1); t.story.note(.open) }
        t.story.failed(.noScene)
        let steps = t.steps(t.story.tell())
        XCTAssertEqual(steps?.count, 20)
        XCTAssertEqual(steps?.last, "0 open")
    }

    /// The codes of the contract (3.6.14), and nothing but codes and numbers: a name such as "Ada's Bedroom TV" is personal.
    func testAMessageHoldsOnlyKnownCodesAndNumbers() throws {
        let whys: Set = ["no_scene", "no_window", "no_move", "controller", "gone", "not_ready", "play_here", "game", "lost", "background", "page_ended"]
        let codes: Set = ["found", "gone", "resized", "asked", "auto", "ready", "opening", "open", "moved", "home", "front", "behind", "timeout", "refused", "controller", "page_ended"]
        XCTAssertEqual(whys.subtracting(Why.allCases.map(\.rawValue)), ["no_window", "page_ended"], "those two are Android's")
        XCTAssertEqual(codes.subtracting(DisplayStory.Step.allCases.map(\.rawValue)), ["refused"])
        XCTAssertTrue(Set(Why.allCases.map(\.rawValue)).isSubset(of: whys))
        XCTAssertTrue(Set(DisplayStory.Step.allCases.map(\.rawValue)).isSubset(of: codes))

        for why in Why.allCases {
            let t = Teller()
            t.story.begin(.player)
            for step in DisplayStory.Step.allCases { t.story.note(step) }
            t.story.failed(why)
            let data = t.story.tell()
            XCTAssertEqual(Set(data.keys), ["failed", "why", "by", "ms", "steps"])
            XCTAssertTrue(JSONSerialization.isValidJSONObject(data))
            for step in try XCTUnwrap(data["steps"] as? [[Any]]) {
                XCTAssertEqual(step.count, 2)
                XCTAssertNotNil(step[0] as? Int)
                XCTAssertTrue(codes.contains(try XCTUnwrap(step[1] as? String)))
            }
        }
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
