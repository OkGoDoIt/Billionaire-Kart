import XCTest

/// Shared across macOS and iOS. No simulator state or real network is needed to test the disk queue.
final class ProblemLogTests: XCTestCase {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("reports-\(UUID().uuidString)")
    override func tearDown() { try? FileManager.default.removeItem(at: folder) }

    /// What went wrong waits on disk until a page takes it, says how the run before ended, and keeps to the player's switch.
    func testProblemsWaitForAPage() {
        let upgrade = ProblemLog(folder: folder, server: "http://127.0.0.1:9", save: #"{"settings":{"statistics":false}}"#, facts: { [:] })
        upgrade.note("start_failed")
        XCTAssertFalse(upgrade.sharing)
        XCTAssertTrue(upgrade.pending.isEmpty)
        upgrade.share(true)
        upgrade.state("ended"); upgrade.flush()
        func log() -> ProblemLog { ProblemLog(folder: folder, server: "http://127.0.0.1:9", facts: { [:] }) }
        func kinds(_ l: ProblemLog) -> [String] { l.pending.map { "\($0["kind"]!)\($0["away"] as? Bool == true ? " away" : "")" } }
        let a = log()
        XCTAssertEqual(kinds(a), [])
        a.state("active")
        a.note("app_hang", ["ms": 3000], id: "one"); a.note("app_hang", id: "one")
        XCTAssertEqual(kinds(a), ["app_hang"], "the same report twice is one")
        a.pageEnded(away: false, phase: "ready", screen: "race"); a.flush()
        let b = log()   // the run before was in use to its end
        XCTAssertEqual(kinds(b), ["app_hang", "page_ended", "page_ended"])
        XCTAssertEqual(b.pending.last?["sure"] as? String, "likely"); XCTAssertNil(b.pending.last?["at"])
        XCTAssertNotNil(BridgeHost.json(["problems": b.pending]))
        b.taken(b.pending.compactMap { $0["id"] as? String }); b.state("background"); b.flush()
        let c = log()
        XCTAssertEqual(kinds(c), ["page_ended away"])
        c.share(false); c.note("app_hang"); c.state("ended"); c.flush()
        let d = log()
        XCTAssertEqual(kinds(d), []); XCTAssertFalse(d.sharing)
        for i in 0..<40 { d.share(true); d.note("app_hang", id: "\(i)") }
        XCTAssertEqual(d.pending.count, ProblemLog.most)
        d.flush()
    }

    @MainActor func testSlowStorageDoesNotBlockResignAndReturn() {
        let writes = DispatchQueue(label: "slow.files")
        let log = ProblemLog(folder: folder, server: "http://127.0.0.1:9", disk: writes, facts: { [:] })
        let store = SaveStore(directory: folder.appendingPathComponent("save"), io: writes)
        let gate = DispatchSemaphore(value: 0)
        let stalled = expectation(description: "writes stalled")
        writes.async {
            stalled.fulfill()
            // A synchronous regression fails this assertion instead of hanging the test.
            XCTAssertEqual(gate.wait(timeout: .now() + 5), .success)
        }
        wait(for: [stalled], timeout: 3)
        let group = DispatchGroup()
        log.state("inactive")
        store.set(key: SaveStore.mainKey, value: "new", at: 2, base: 0)
        log.state("background")
        store.finishWrites(in: group)
        log.finishWrites(in: group)
        XCTAssertEqual(group.wait(timeout: .now()), .timedOut)
        // A quick return before the previous background flush completed.
        log.state("inactive")
        log.state("active")
        log.finishWrites(in: group)
        let done = expectation(description: "progress and run state persisted")
        group.notify(queue: .main) { done.fulfill() }
        DispatchQueue.main.async { gate.signal() }
        wait(for: [done], timeout: 8)
        XCTAssertEqual(SaveStore(directory: store.directory).get(SaveStore.mainKey)?.v, "new")
        let next = ProblemLog(folder: folder, server: "http://127.0.0.1:9", facts: { [:] })
        XCTAssertEqual(next.pending.last?["sure"] as? String, "likely")
        next.share(false)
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

    func testSampledHangReportsFallbackAndUsesMostSampledBranch() {
        let json = #"{"callStackTree":{"callStackPerThread":false,"callStacks":[{"callStackRootFrames":[{"binaryName":"root","subFrames":[{"binaryName":"first","sampleCount":1},{"binaryName":"busy","sampleCount":9}]}]}]}}"#
        var context: [String: Any] = [:]
        XCTAssertEqual(Diagnostics.lines(Data(json.utf8), context: &context), ["root +0", "busy +0"])
        XCTAssertEqual(context["attributed"] as? Bool, false)
        XCTAssertEqual(context["per_thread"] as? Bool, false)
        XCTAssertEqual(context["stack_count"] as? Int, 1)
        XCTAssertEqual(context["branch_points"] as? Int, 1)
    }
}
