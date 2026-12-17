import CoreTelephony
import XCTest

/// What device.info says: only what is known, the web process that ended in the run before, and device.changed no more
/// than once a second.
final class DeviceInfoTests: XCTestCase {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("device-\(UUID().uuidString)")
    override func tearDown() { try? FileManager.default.removeItem(at: folder) }

    private func launch() -> DeviceInfo {
        DeviceInfo(versions: GameVersions(shipped: folder, dir: folder.appendingPathComponent("game"), origin: "https://site"), folder: folder, send: { _ in })
    }
    private func info(_ d: DeviceInfo) -> [String: Any] {
        let done = expectation(description: "answer")
        var v: [String: Any] = [:]
        d.answer(screen: nil) { v = $0; done.fulfill() }
        wait(for: [done], timeout: 20)   // milliseconds here
        return v
    }

    func testTheAnswerHoldsWhatIsKnownAndNothingElse() {
        let d = launch()
        let before = info(d)
        XCTAssertNil(before["launchMs"], "no page was asked to load")
        d.loading()
        let v = info(d)
        XCTAssertEqual(v["maker"] as? String, "Apple")
        XCTAssertEqual(v["copy"] as? String, "shipped")
        XCTAssertEqual(v["emulator"] as? Bool, true)
        XCTAssertTrue((v["model"] as? String)?.contains(",") == true, "\(v["model"] ?? "no model")")
        XCTAssertNotNil(v["network"])
        for absent in ["refreshHz", "cellular", "installer", "lastExit", "update"] { XCTAssertNil(v[absent], absent) }
        XCTAssertNotNil(BridgeHost.json(v))
    }

    func testWordsAndNumbers() {
        XCTAssertEqual([CTRadioAccessTechnologyNR, CTRadioAccessTechnologyNRNSA, CTRadioAccessTechnologyLTE, CTRadioAccessTechnologyHSDPA, CTRadioAccessTechnologyEdge, nil].map(DeviceInfo.generation),
                       ["5g", "5g", "lte", "3g", nil, nil])
        XCTAssertEqual([ProcessInfo.ThermalState.nominal, .fair, .serious, .critical].map(DeviceInfo.word), ["nominal", "fair", "serious", "critical"])
        let t = Date()
        XCTAssertEqual(DeviceInfo.launchMs(from: t, to: t.addingTimeInterval(0.7404)), 740)
        for (a, b) in [(nil, t), (t, nil), (t, t.addingTimeInterval(-1)), (t, t.addingTimeInterval(3600))] { XCTAssertNil(DeviceInfo.launchMs(from: a, to: b)) }
    }

    /// The page that is loaded in place of the one that died hears of it in the same run; a launch that comes first hears of it then.
    func testAWebProcessThatEndedIsToldToTheNextPageAndOnce() {
        func at(_ d: DeviceInfo) -> Int? { (info(d)["lastExit"] as? [String: Any])?["at"] as? Int }
        let a = launch()
        a.webProcessEnded()
        let told = at(a)
        XCTAssertEqual(Double(told ?? 0) / 1000, Date().timeIntervalSince1970, accuracy: 60)
        XCTAssertEqual(at(a), told, "the same for every page until the next one ends")
        XCTAssertNil(at(launch()), "told already")
        let b = launch()
        b.webProcessEnded(); Thread.sleep(forTimeInterval: 0.3)   // nobody asked any more: the next launch hears of it
        XCTAssertNotNil(at(launch()))
    }

    /// What went wrong waits on disk until a page takes it, says how the run before ended, and keeps to the player's switch.
    func testProblemsWaitForAPage() {
        let upgrade = ProblemLog(folder: folder, server: "http://127.0.0.1:9", save: #"{"settings":{"statistics":false}}"#, facts: { [:] })
        upgrade.note("start_failed")
        XCTAssertFalse(upgrade.sharing)
        XCTAssertTrue(upgrade.pending.isEmpty)
        upgrade.share(true)
        upgrade.state("ended")
        func log() -> ProblemLog { ProblemLog(folder: folder, server: "http://127.0.0.1:9", facts: { [:] }) }
        func kinds(_ l: ProblemLog) -> [String] { l.pending.map { "\($0["kind"]!)\($0["away"] as? Bool == true ? " away" : "")" } }
        let a = log()
        XCTAssertEqual(kinds(a), [])
        a.state("active")
        a.note("app_hang", ["ms": 3000], id: "one"); a.note("app_hang", id: "one")
        XCTAssertEqual(kinds(a), ["app_hang"], "the same report twice is one")
        a.pageEnded(away: false, phase: "ready", screen: "race"); Thread.sleep(forTimeInterval: 0.3)
        let b = log()   // the run before was in use to its end
        XCTAssertEqual(kinds(b), ["app_hang", "page_ended", "page_ended"])
        XCTAssertEqual(b.pending.last?["sure"] as? String, "likely"); XCTAssertNil(b.pending.last?["at"])
        XCTAssertNotNil(BridgeHost.json(["problems": b.pending]))
        b.taken(b.pending.compactMap { $0["id"] as? String }); b.state("background"); Thread.sleep(forTimeInterval: 0.3)
        let c = log()
        XCTAssertEqual(kinds(c), ["page_ended away"])
        c.share(false); c.note("app_hang"); c.state("ended"); Thread.sleep(forTimeInterval: 0.3)
        let d = log()
        XCTAssertEqual(kinds(d), []); XCTAssertFalse(d.sharing)
        for i in 0..<40 { d.share(true); d.note("app_hang", id: "\(i)") }
        XCTAssertEqual(d.pending.count, ProblemLog.most)
    }

    func testNativeFallbackDescribesTheRunThatEndedWithoutLinkOrVisitorData() {
        let report = ProblemLog.summary(#"{"doing":"building","step":"karts","track":"datacenter-dash","online":true,"v":{"build":"123aaaa","room":"BCDF","visitor":"private"}}"#)
        XCTAssertEqual(report["doing"] as? String, "building")
        XCTAssertEqual(report["build"] as? String, "123aaaa")
        XCTAssertEqual(report["step"] as? String, "karts")
        XCTAssertEqual(report.count, 5)
    }

    func testAStackFromMetricKitIsReadFromTheThreadThatFailed() {
        let json = #"{"callStackPerThread":true,"callStacks":[{"threadAttributed":false,"callStackRootFrames":[{"binaryName":"idle","offsetIntoBinaryTextSegment":1}]},{"threadAttributed":true,"callStackRootFrames":[{"binaryName":"libsystem_kernel.dylib","offsetIntoBinaryTextSegment":40,"subFrames":[{"binaryName":"BillionaireKart","offsetIntoBinaryTextSegment":123}]}]}]}"#
        XCTAssertEqual(Diagnostics.lines(Data(json.utf8)), ["libsystem_kernel.dylib +40", "BillionaireKart +123"])
        XCTAssertEqual(Diagnostics.name(type: 1, signal: 11), "EXC_BAD_ACCESS SIGSEGV")
    }

    func testChangesGoToAPageThatAskedOnceASecondAndTheLastStateGetsThrough() {
        var t = Date(timeIntervalSince1970: 5), sent: [String] = [], timers: [(Date, () -> Void)] = []
        let c = DeviceChanges(send: { sent.append("\(Int(t.timeIntervalSince1970)) \($0["thermal"]!)") },
                              later: { timers.append((t.addingTimeInterval($0), $1)) }, now: { t })
        func saw(_ word: String) { c.saw(["thermal": word]) }
        func pass(_ s: TimeInterval) {
            t.addTimeInterval(s)
            let due = timers.filter { $0.0 <= t.addingTimeInterval(0.001) }
            timers.removeAll { $0.0 <= t.addingTimeInterval(0.001) }
            due.forEach { $0.1() }
        }
        saw("fair"); XCTAssertEqual(sent, [], "nobody asked")
        c.page(["thermal": "fair"])
        saw("fair"); XCTAssertEqual(sent, [], "nothing changed")
        saw("serious"); pass(0.25); saw("critical"); pass(0.25); saw("fair"); pass(0.5)
        XCTAssertEqual(sent, ["5 serious", "6 fair"])
        saw("nominal"); saw("fair"); pass(2)
        XCTAssertEqual(sent.count, 2, "back to what the page knows")
        saw("nominal"); saw("fair"); c.page(nil); pass(2)
        XCTAssertEqual(sent, ["5 serious", "6 fair", "8 nominal"], "and nothing to a page that has not asked")
    }
}
