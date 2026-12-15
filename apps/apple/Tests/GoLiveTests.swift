import XCTest

/// Amendment 11 (`nav.goLive {then, url?}`, capability `liveLink`) and the rule that the live copy never replaces a
/// page that is not on the title or main menu (5.2), checked before and after the probe.
final class GoLiveTests: XCTestCase {
    private let live = "http://localhost:5210"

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
        XCTAssertNil(r.translate(URL(string: "bkart://open/admin")!))
        XCTAssertNil(r.translate(URL(string: "https://billionaire-kart.okgodoit.com/assets/x.png")!))
    }

    func testTheLogNamesNoQueryValuesAndNoFragment() {
        let d = LinkRouter.describe(URL(string: "bkart://open/?room=BCDF#moved=SECRETSAVE")!)
        XCTAssertFalse(d.contains("BCDF"))
        XCTAssertFalse(d.contains("SECRETSAVE"))
        XCTAssertTrue(d.contains("[room]"))
    }

    // MARK: the guard

    private final class Rig {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true }, bundledOrigin: ShellConfig.bundledOrigin)
        let loader: LoadController
        var probes: [(Bool, String) -> Void] = []
        /// The loader's clock, moved by hand, and what it put off until later.
        var time = Date(timeIntervalSince1970: 1_000_000)
        var put: [(TimeInterval, () -> Void)] = []

        init(live: String, bundled: Bool = true, launchLink: String? = nil) {
            var c = ShellConfig()
            c.liveOrigin = live
            // bundled: start() goes straight to the bundled copy unless the launch link needs live (no web view: nothing
            // really loads)
            c.startMode = bundled ? .bundled : .live
            loader = LoadController(config: c, bridge: bridge)
            loader.probeLive = { [unowned self] _, done in self.probes.append(done) }
            loader.now = { [unowned self] in self.time }
            loader.later = { [unowned self] s, fn in self.put.append((s, fn)) }
            loader.launchUrl = launchLink
            loader.start(reason: "test")
        }

        func send(_ cmd: String, _ args: String) {
            bridge.handle(#"{"v":1,"cmd":"\#(cmd)","args":\#(args)}"#, origin: ShellConfig.bundledOrigin) { _ in }
        }
    }

    func testTheCapabilityIsAnnounced() {
        let rig = Rig(live: live)
        XCTAssertTrue(rig.bridge.caps.contains("live"))
        XCTAssertTrue(rig.bridge.caps.contains("liveLink"))
    }

    func testALinkFromTheMainMenuLoadsLiveWithItAsTheLaunchLink() {
        let rig = Rig(live: live)
        XCTAssertEqual(rig.loader.phase, .bundled)
        rig.send("app.state", #"{"screen":"main"}"#)
        rig.send("nav.goLive", #"{"then":"online","url":"http://localhost:5210/?c=abcdef123456"}"#)
        XCTAssertEqual(rig.probes.count, 1)
        rig.probes[0](true, "ok")
        XCTAssertEqual(rig.loader.phase, .liveLoading)
        XCTAssertEqual(rig.loader.launchUrl, "http://localhost:5210/?c=abcdef123456")
    }

    func testABadLinkIsIgnored() {
        let rig = Rig(live: live)
        rig.send("app.state", #"{"screen":"main"}"#)
        rig.send("nav.goLive", #"{"then":"online","url":"https://example.com/?room=BCDF"}"#)
        rig.send("nav.goLive", #"{"then":"online","url":42}"#)
        XCTAssertEqual(rig.probes.count, 0)
        XCTAssertEqual(rig.loader.phase, .bundled)
        XCTAssertNil(rig.loader.launchUrl)
    }

    func testNeverFromARaceOrAnotherScreen() {
        let rig = Rig(live: live)
        rig.send("app.state", #"{"screen":"race"}"#)
        rig.send("nav.goLive", #"{"then":"online","url":"http://localhost:5210/?room=BCDF"}"#)
        rig.send("nav.goLive", #"{"then":"online"}"#)
        XCTAssertEqual(rig.probes.count, 0)
        XCTAssertEqual(rig.loader.phase, .bundled)
    }

    func testOneAtATime() {
        let rig = Rig(live: live)
        rig.send("app.state", #"{"screen":"title"}"#)
        rig.send("nav.goLive", #"{"then":"online"}"#)
        rig.send("nav.goLive", #"{"then":"online"}"#)
        XCTAssertEqual(rig.probes.count, 1)
    }

    func testANewerLinkTakesOverTheCheckThatIsRunning() {
        let rig = Rig(live: live)
        rig.send("app.state", #"{"screen":"main"}"#)
        rig.send("nav.goLive", #"{"then":"online"}"#)                                                // Online pressed
        rig.send("nav.goLive", #"{"then":"title","url":"http://localhost:5210/?room=BCDF"}"#)        // then a link
        rig.send("nav.goLive", #"{"then":"title","url":"http://localhost:5210/?c=abcdef123456"}"#)   // and a newer one
        rig.send("nav.goLive", #"{"then":"online"}"#)                                                // never replaces a link
        XCTAssertEqual(rig.probes.count, 1)                                                         // still one check
        rig.probes[0](true, "ok")
        XCTAssertEqual(rig.loader.phase, .liveLoading)
        XCTAssertEqual(rig.loader.launchUrl, "http://localhost:5210/?c=abcdef123456")
    }

    func testANewerWarmLinkTakesOverAndOnlyItGoesBackToThePage() {
        let rig = Rig(live: live)
        rig.send("app.state", #"{"screen":"main"}"#)
        var back: [String] = []
        XCTAssertTrue(rig.loader.goLive(link: live + "/?room=BCDF", otherwise: { back.append("old") }))
        XCTAssertTrue(rig.loader.goLive(link: live + "/?room=GHJK", otherwise: { back.append("new") }))
        XCTAssertEqual(rig.probes.count, 1)
        rig.probes[0](false, "timeout")
        XCTAssertEqual(back, ["new"])
        XCTAssertEqual(rig.loader.phase, .bundled)
        // the check is over: the next one starts its own
        rig.send("nav.goLive", #"{"then":"online"}"#)
        XCTAssertEqual(rig.probes.count, 2)
    }

    func testThePageLeftTheMenuWhileTheProbeRan() {
        let rig = Rig(live: live)
        rig.send("app.state", #"{"screen":"main"}"#)
        rig.send("nav.goLive", #"{"then":"online","url":"http://localhost:5210/?room=BCDF"}"#)
        rig.send("app.state", #"{"screen":"racers"}"#)   // the player picked Quick Race meanwhile
        rig.probes[0](true, "ok")
        XCTAssertEqual(rig.loader.phase, .bundled)
        XCTAssertNil(rig.loader.launchUrl)
        XCTAssertTrue(rig.loader.liveAvailable)          // Online can still be offered on the menu
    }

    func testAWarmLinkGoesToThePageWhenItLeftTheMenu() {
        let rig = Rig(live: live)
        rig.send("app.state", #"{"screen":"main"}"#)
        var toPage = 0
        XCTAssertTrue(rig.loader.goLive(link: "http://localhost:5210/?room=BCDF", otherwise: { toPage += 1 }))
        rig.send("app.state", #"{"screen":"race"}"#)
        rig.probes[0](true, "ok")
        XCTAssertEqual(toPage, 1)
        XCTAssertEqual(rig.loader.phase, .bundled)
    }

    /// "Can't reach the online server" asks the player to try again: the link opened again there is checked, the
    /// network coming back is noticed there, and Online (the page's own request) still needs the menu.
    func testALinkOpenedAgainFromTheUnreachableScreenIsChecked() {
        let rig = offlineRig()
        rig.send("app.state", #"{"screen":"linkUnreachable"}"#)
        rig.send("nav.goLive", #"{"then":"online"}"#)
        XCTAssertEqual(rig.probes.count, 1)
        rig.loader.networkChanged(satisfied: true)
        XCTAssertEqual(rig.probes.count, 2)
        rig.probes[1](false, "not yet")
        XCTAssertTrue(rig.loader.goLive(link: "http://localhost:5210/?room=BCDF", otherwise: { XCTFail("not to the page") }))
        rig.probes[2](true, "ok")
        XCTAssertEqual(rig.loader.phase, .liveLoading)
        XCTAssertEqual(rig.loader.launchUrl, "http://localhost:5210/?room=BCDF")
    }

    func testLiveDownTellsThePage() {
        let rig = Rig(live: live)
        rig.send("app.state", #"{"screen":"main"}"#)
        rig.probes = []
        rig.send("nav.goLive", #"{"then":"online","url":"http://localhost:5210/?room=BCDF"}"#)
        rig.probes[0](false, "timeout")
        XCTAssertEqual(rig.loader.phase, .bundled)
        XCTAssertFalse(rig.loader.liveAvailable)
        XCTAssertNil(rig.loader.launchUrl)
    }

    // MARK: cold links and the first check

    func testAColdChallengeLinkStartsOnTheLiveCopy() {
        for link in [live + "/?c=abcdef123456", live + "/s/abcdef123456", live + "/?room=bcdf"] {
            let rig = Rig(live: live, launchLink: link)
            XCTAssertEqual(rig.loader.phase, .probing, link)
            XCTAssertEqual(rig.probes.count, 1, link)
            rig.probes[0](true, "ok")
            XCTAssertEqual(rig.loader.phase, .liveLoading, link)
            XCTAssertEqual(rig.loader.launchUrl, link)
        }
    }

    func testAColdChallengeLinkWithLiveDownIsCheckedAgainOnTheBundledPage() {
        let rig = Rig(live: live, launchLink: live + "/?c=abcdef123456")
        rig.probes[0](false, "timeout")
        XCTAssertEqual(rig.loader.phase, .bundled)
        XCTAssertNotNil(rig.loader.launchUrl)            // the bundled page says what happened to the link
        rig.send("app.state", #"{"screen":"linkUnreachable"}"#)
        rig.send("app.ready", "{}")
        XCTAssertEqual(rig.probes.count, 2)
        rig.probes[1](true, "ok")
        XCTAssertTrue(rig.loader.liveAvailable)          // a second tap on the link can go live
        XCTAssertEqual(rig.loader.phase, .bundled)       // nothing loads by itself
    }

    func testTheFirstCheckRunsWhateverScreenALaunchLinkOpened() {
        let rig = Rig(live: live, launchLink: live + "/t/silicon-valley/")
        XCTAssertEqual(rig.loader.phase, .bundled)
        rig.send("app.state", #"{"screen":"racers"}"#)
        rig.send("app.ready", "{}")
        XCTAssertEqual(rig.probes.count, 1)
        rig.probes[0](true, "ok")
        XCTAssertTrue(rig.loader.liveAvailable)
        XCTAssertEqual(rig.loader.phase, .bundled)
        rig.send("app.ready", "{}")                      // once per start
        XCTAssertEqual(rig.probes.count, 1)
    }

    func testTheNetworkComingBackDuringARaceIsCheckedOnTheMenu() {
        let rig = Rig(live: live)
        rig.send("app.state", #"{"screen":"race"}"#)
        rig.loader.networkChanged(satisfied: false)
        rig.loader.networkChanged(satisfied: true)
        XCTAssertEqual(rig.probes.count, 0)
        rig.send("app.state", #"{"screen":"results"}"#)
        XCTAssertEqual(rig.probes.count, 0)
        rig.send("app.state", #"{"screen":"main"}"#)
        XCTAssertEqual(rig.probes.count, 1)
        rig.send("app.state", #"{"screen":"title"}"#)
        XCTAssertEqual(rig.probes.count, 1)
    }

    /// Offline at launch: the first check fails, so the next one waits a minute.
    private func offlineRig() -> Rig {
        let rig = Rig(live: live)
        rig.loader.networkChanged(satisfied: false)
        rig.send("app.state", #"{"screen":"main"}"#)
        rig.send("app.ready", "{}")
        XCTAssertEqual(rig.probes.count, 1)
        rig.probes[0](false, "offline")
        return rig
    }

    func testTheNetworkComingBackSkipsTheWaitOnce() {
        let rig = offlineRig()
        rig.time += 5
        rig.loader.cameToForeground(after: 120)
        XCTAssertEqual(rig.probes.count, 1)              // the wait holds for other triggers
        rig.loader.networkChanged(satisfied: true)
        XCTAssertEqual(rig.probes.count, 2)
        rig.probes[1](false, "captive portal")
        rig.time += 15
        rig.loader.networkChanged(satisfied: true)       // still there, not back again
        rig.loader.cameToForeground(after: 120)
        XCTAssertEqual(rig.probes.count, 2)              // once: the wait holds again
        rig.loader.networkChanged(satisfied: false)
        rig.loader.networkChanged(satisfied: true)
        XCTAssertEqual(rig.probes.count, 3)
        rig.probes[2](true, "ok")
        XCTAssertTrue(rig.loader.liveAvailable)
        XCTAssertEqual(rig.loader.phase, .bundled)       // nothing loads by itself
    }

    func testAFlappingNetworkIsCheckedAtMostEveryTenSeconds() {
        let rig = offlineRig()
        rig.loader.networkChanged(satisfied: true)
        rig.probes[1](false, "timeout")
        for _ in 0..<3 {
            rig.time += 1
            rig.loader.networkChanged(satisfied: false)
            rig.loader.networkChanged(satisfied: true)
        }
        XCTAssertEqual(rig.probes.count, 2)
        XCTAssertEqual(rig.put.map(\.0), [9, 8, 7])      // all due at the same moment, ten seconds after the first
        rig.time += 7
        for p in rig.put { p.1() }
        XCTAssertEqual(rig.probes.count, 3)              // one check for all of them
    }

    func testTheNetworkComingBackDuringARaceSkipsTheWaitOnTheMenu() {
        let rig = offlineRig()
        rig.send("app.state", #"{"screen":"race"}"#)
        rig.loader.networkChanged(satisfied: true)
        XCTAssertEqual(rig.probes.count, 1)
        rig.send("app.state", #"{"screen":"results"}"#)
        XCTAssertEqual(rig.probes.count, 1)
        rig.send("app.state", #"{"screen":"main"}"#)
        XCTAssertEqual(rig.probes.count, 2)
    }

    func testAServerErrorPageOnTheLivePageStartsOver() {
        let rig = Rig(live: live, bundled: false)
        rig.probes[0](true, "ok")
        XCTAssertEqual(rig.loader.phase, .liveLoading)
        rig.send("app.ready", "{}")
        XCTAssertEqual(rig.loader.phase, .live)
        XCTAssertTrue(rig.loader.allowMainFrameResponse(status: 404))   // the game's own pages, as they are
        XCTAssertFalse(rig.loader.allowMainFrameResponse(status: 502))  // a deploy or an outage: start over
        let started = expectation(description: "start")
        DispatchQueue.main.async {
            XCTAssertEqual(rig.loader.phase, .probing)
            XCTAssertEqual(rig.probes.count, 2)
            started.fulfill()
        }
        wait(for: [started], timeout: 2)
    }
}
