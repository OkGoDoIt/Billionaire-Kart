import XCTest

final class DiagnosticSettingsTests: XCTestCase {
    func testUpgradeAndExternalChoice() {
        let suite = "Settings-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let saved = #"{"settings":{"statistics":false}}"#
        let fresh = DiagnosticSettings(defaults: defaults, save: nil)
        XCTAssertTrue(fresh.allowed)
        XCTAssertNil(fresh.choice)
        let settings = DiagnosticSettings(defaults: defaults, save: saved)
        XCTAssertFalse(settings.allowed)
        XCTAssertEqual(defaults.object(forKey: "shareDiagnostics") as? Bool, false)
        let changed = expectation(description: "Settings can change while the game is visible")
        settings.changed = { on in XCTAssertTrue(on); changed.fulfill() }
        defaults.set(true, forKey: "shareDiagnostics")
        wait(for: [changed], timeout: 2)
        settings.refresh()
        settings.set(false, migrating: true)
        XCTAssertTrue(DiagnosticSettings(defaults: defaults, save: saved).allowed)
        settings.changed = nil
        settings.set(false, migrating: false)
        XCTAssertFalse(DiagnosticSettings(defaults: defaults, save: nil).allowed)
    }

    func testColdOptOutClearsNativeReportsBeforeAnyPageLoads() {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let first = ProblemLog(folder: folder, server: "http://127.0.0.1:9", facts: { [:] })
        first.note("start_failed")
        first.state("active")
        first.flush()
        let next = ProblemLog(folder: folder, server: "http://127.0.0.1:9", allowed: { false },
                              facts: { XCTFail("A disabled app must never prepare a report"); return [:] })
        next.share(true) // stale page
        next.note("app_crash")
        next.send()
        XCTAssertFalse(next.sharing)
        XCTAssertTrue(next.pending.isEmpty)
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.appendingPathComponent("run.json").path))
        XCTAssertTrue(ProblemLog(folder: folder, server: "", facts: { [:] }).pending.isEmpty)
    }
}
