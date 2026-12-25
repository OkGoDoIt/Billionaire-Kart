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

    #if os(iOS)
    @MainActor func testWebKitExitKeepsTheLastSixForegroundSamples() throws {
        func open() -> ProblemLog { ProblemLog(folder: folder, server: "http://127.0.0.1:9", facts: { [:] }) }
        let log = open(), bridge = BridgeHost(isAllowedOrigin: { _ in true })
        log.listen(on: bridge)
        log.state("active")
        func sample() {
            bridge.handle(#"{"v":1,"cmd":"problems.sample","args":{"span":1000,"frames":58,"draw":7,"scene":"demo","name":"private","room":"ABCD","gap":-200}}"#, origin: "bkapp://game") { _ in }
        }
        sample()
        log.state("inactive")
        sample()
        XCTAssertNil(log.frames.snapshot(at: log.frames.now)["samples"])
        log.state("active")
        sample()
        for i in 0..<5 { log.frames.receive(["span": 1000, "frames": i], at: log.frames.now, left: 100, thermal: "fair", lowPower: false) }
        log.pageEnded(away: false, phase: "ready", screen: "options")
        log.flush()
        XCTAssertNil(log.frames.snapshot(at: log.frames.now)["samples"])
        let next = open()
        let report = try XCTUnwrap(next.pending.first)
        let history = try XCTUnwrap(report["samples"] as? [[String: Any]])
        XCTAssertEqual(history.count, 6)
        XCTAssertEqual(history.first?["frames"] as? Int, 58)
        XCTAssertEqual(history.first?["draw"] as? Int, 7)
        XCTAssertNil(history.first?["gap"])
        XCTAssertFalse(try XCTUnwrap(BridgeHost.json(report)).contains("private"))
        log.share(false)
        sample()
        XCTAssertNil(log.frames.snapshot(at: log.frames.now)["samples"])
        XCTAssertTrue(open().pending.isEmpty)
        next.share(false)
    }

    func testForegroundStallsDistinguishPageFramesAndNativeDelay() throws {
        let history = FrameHistory()
        var reports = [[String: Any]]()
        history.onStall = { _, report, _ in reports.append(report) }
        func sample(_ t: Int, gap: Int = 16) {
            history.receive(["span": 1000, "gap": gap], at: t, left: nil, thermal: "nominal", lowPower: false)
        }
        sample(0)
        for t in 1...7 { history.tick(at: t * 1000) }
        sample(7000)
        sample(8000, gap: 7000) // delayed animation frame from the same stall
        history.tick(at: 9000)
        sample(9000)
        sample(15000) // main timer did not get a turn
        history.reset()
        for i in 0...8 {
            history.tick(at: i * 1000)
            sample(i * 1000, gap: i == 8 ? 5700 : 16)
        }
        XCTAssertEqual((reports.last?["samples"] as? [[String: Any]])?.count, 6)
        history.reset()
        sample(0)
        for t in 1...15 { history.tick(at: t * 1000) }
        XCTAssertEqual(reports.compactMap { $0["signal"] as? String }, ["page", "main", "frames", "silent"])
        XCTAssertEqual(reports.last?["sample_age"] as? Int, 10000)
        history.reset()
        history.tick(at: 100000)
        sample(100000)
        XCTAssertEqual(reports.count, 4)
    }

    @MainActor func testPageRecoveryCompletesOneDurableStallBeforeDelivery() throws {
        let log = ProblemLog(folder: folder, server: "http://127.0.0.1:9", facts: { [:] })
        let bridge = BridgeHost(isAllowedOrigin: { _ in true })
        log.listen(on: bridge)
        log.state("active")
        log.frames.receive(["span": 0], at: 0, left: nil, thermal: nil, lowPower: false)
        for t in 1...12 { log.frames.tick(at: t * 1000) }
        let id = try XCTUnwrap(log.pending.first?["id"] as? String)
        XCTAssertEqual(log.pending.first?["signal"] as? String, "silent")
        XCTAssertTrue(bridge.pending.isEmpty)
        log.frames.receive(["span": 12300, "draw": 11900], at: 12300, left: nil, thermal: nil, lowPower: false)
        XCTAssertEqual(log.pending.count, 1)
        XCTAssertEqual(log.pending.first?["id"] as? String, id)
        XCTAssertEqual(log.pending.first?["signal"] as? String, "page")
        XCTAssertEqual(log.pending.first?["ms"] as? Int, 11300)
        XCTAssertEqual(bridge.pending.first?.ev, "problems.stall")
        XCTAssertTrue(try XCTUnwrap(bridge.pending.first?.text).contains(id))
        log.flush()
        let next = ProblemLog(folder: folder, server: "http://127.0.0.1:9", facts: { [:] })
        XCTAssertEqual((next.pending.first?["samples"] as? [[String: Any]])?.last?["draw"] as? Int, 11900)
        log.share(false)
        next.share(false)
    }
    #endif

    func testAStackFromMetricKitIsReadFromTheThreadThatFailed() {
        let json = #"{"callStackPerThread":true,"callStacks":[{"threadAttributed":false,"callStackRootFrames":[{"binaryName":"idle","offsetIntoBinaryTextSegment":1}]},{"threadAttributed":true,"callStackRootFrames":[{"binaryName":"libsystem_kernel.dylib","offsetIntoBinaryTextSegment":40,"subFrames":[{"binaryName":"BillionaireKart","offsetIntoBinaryTextSegment":123}]}]}]}"#
        var context = [String: Any]()
        let uuid = UUID().uuidString
        let annotated = json.replacingOccurrences(of: #""offsetIntoBinaryTextSegment":123"#, with: #""binaryUUID":"\#(uuid)","offsetIntoBinaryTextSegment":123"#)
        XCTAssertEqual(Diagnostics.lines(Data(annotated.utf8), context: &context), ["libsystem_kernel.dylib +40", "BillionaireKart +123"])
        XCTAssertEqual(context["app_image"] as? String, uuid)
        XCTAssertEqual(Diagnostics.name(type: 1, signal: 11), "EXC_BAD_ACCESS SIGSEGV")
    }

    func testAHangIsReadFromTheMainThreadEvenWhenAWorkerIsMarked() {
        let json = #"{"callStackPerThread":true,"callStacks":[{"threadAttributed":true,"callStackRootFrames":[{"binaryName":"libsystem_pthread.dylib","subFrames":[{"binaryName":"BillionaireKart","offsetIntoBinaryTextSegment":7}]}]},{"threadAttributed":false,"callStackRootFrames":[{"binaryName":"dyld","offsetIntoBinaryTextSegment":2,"subFrames":[{"binaryName":"UIKitCore","offsetIntoBinaryTextSegment":9}]}]}]}"#
        var context: [String: Any] = [:]
        XCTAssertEqual(Diagnostics.lines(Data(json.utf8), context: &context, hang: true), ["dyld +2", "UIKitCore +9"])
        XCTAssertEqual(context["main_thread"] as? Bool, true)
        XCTAssertEqual(Diagnostics.lines(Data(json.utf8), context: &context), ["libsystem_pthread.dylib +0", "BillionaireKart +7"])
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
