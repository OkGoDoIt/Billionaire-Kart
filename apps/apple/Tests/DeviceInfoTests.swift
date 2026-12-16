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
        wait(for: [done], timeout: 2)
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
        for absent in ["battery", "charging", "refreshHz", "cellular", "installer", "lastExit", "update"] { XCTAssertNil(v[absent], absent) }
        XCTAssertNotNil(BridgeHost.json(v))
    }

    func testWordsAndNumbers() {
        XCTAssertEqual([CTRadioAccessTechnologyNR, CTRadioAccessTechnologyNRNSA, CTRadioAccessTechnologyLTE, CTRadioAccessTechnologyHSDPA, CTRadioAccessTechnologyEdge, nil].map(DeviceInfo.generation),
                       ["5g", "5g", "lte", "3g", nil, nil])
        XCTAssertEqual([ProcessInfo.ThermalState.nominal, .fair, .serious, .critical].map(DeviceInfo.word), ["nominal", "fair", "serious", "critical"])
        XCTAssertEqual(DeviceInfo.battery(level: 0.84, state: .full) as NSDictionary, ["battery": 0.8, "charging": true])
        XCTAssertEqual(DeviceInfo.battery(level: 0.05, state: .unplugged) as NSDictionary, ["battery": 0.1, "charging": false])
        XCTAssertTrue(DeviceInfo.battery(level: -1, state: .unknown).isEmpty)
        let t = Date()
        XCTAssertEqual(DeviceInfo.launchMs(from: t, to: t.addingTimeInterval(0.7404)), 740)
        for (a, b) in [(nil, t), (t, nil), (t, t.addingTimeInterval(-1)), (t, t.addingTimeInterval(3600))] { XCTAssertNil(DeviceInfo.launchMs(from: a, to: b)) }
    }

    func testAWebProcessThatEndedIsReportedByTheNextLaunchAlone() {
        let a = launch()
        a.webProcessEnded()
        XCTAssertNil(info(a)["lastExit"], "this run's own end is for the next one")
        let b = launch()
        b.webProcessEnded()   // its own, before anybody asked about the one before
        for _ in 0..<2 {      // the same for every page of a launch
            let e = info(b)["lastExit"] as? [String: Any]
            XCTAssertEqual(e?["reason"] as? String, "web_process")
            XCTAssertEqual(Double(e?["at"] as? Int ?? 0) / 1000, Date().timeIntervalSince1970, accuracy: 60)
        }
        XCTAssertNotNil(info(launch())["lastExit"])
        XCTAssertNil(info(launch())["lastExit"])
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
