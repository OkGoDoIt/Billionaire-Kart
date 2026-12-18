import XCTest

/// The native save store (architecture 3.6.1): compare-and-set, durable files, the snapshot, and the caps.
final class SaveStoreTests: XCTestCase {
    private var dir: URL!

    override func setUp() {
        super.setUp()
        dir = FileManager.default.temporaryDirectory.appendingPathComponent("savestore-\(UUID().uuidString)", isDirectory: true)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: dir)
        super.tearDown()
    }

    private func reopen() -> SaveStore {
        let store = SaveStore(directory: dir)
        // Drain asynchronous writes before tearDown removes the fixture directory.
        addTeardownBlock { store.flush() }
        return store
    }

    func testFirstWriteNeedsBaseZeroAndSurvivesReopen() {
        let s = reopen()
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "{\"a\":1}", at: 1000, base: 0), .written)
        s.flush()
        let again = reopen()
        XCTAssertEqual(again.get("billionaire-kart-v2"), SaveStore.Entry(at: 1000, v: "{\"a\":1}"))
        let snap = again.snapshot()["billionaire-kart-v2"] as? [String: Any]
        XCTAssertEqual(snap?["v"] as? String, "{\"a\":1}")
        XCTAssertEqual((snap?["at"] as? NSNumber)?.int64Value, 1000)
    }

    func testConsecutiveWritesChainAndStaleWritesAreRefused() {
        let s = reopen()
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "one", at: 1000, base: 0), .written)
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "two", at: 2000, base: 1000), .written)
        // A writer that last saw 1000 (or believes the key is absent) is refused and gets the stored value back.
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "old", at: 3000, base: 1000),
                       .conflict(SaveStore.Entry(at: 2000, v: "two")))
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "old", at: 3000, base: 0),
                       .conflict(SaveStore.Entry(at: 2000, v: "two")))
        XCTAssertEqual(s.get("billionaire-kart-v2")?.v, "two")
        s.flush()
        XCTAssertEqual(reopen().get("billionaire-kart-v2")?.v, "two")
    }

    func testAbsentKeyAcceptsAnyBase() {
        let s = reopen()
        XCTAssertEqual(s.set(key: "billionaire-kart-v2:ghost:a:150", value: "g", at: 5, base: 4), .written)
    }

    func testKeysOutsideThePatternAreRejected() {
        let s = reopen()
        for bad in ["bk-install", "billionaire-kart-v1", "billionaire-kart-v2:", "billionaire-kart-v2:../x",
                    "billionaire-kart-v2:a/b", "billionaire-kart-v2:" + String(repeating: "x", count: 121),
                    "billionaire-kart-v2\n", "billionaire-kart-v2:ghost\n", "billionaire-kart-v2\r\n"] {
            XCTAssertEqual(s.set(key: bad, value: "x", at: 1, base: 0), .invalid("key"), bad)
        }
        XCTAssertEqual(s.set(key: "billionaire-kart-v2:ghost:silicon-valley:150", value: "x", at: 1, base: 0), .written)
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "x", at: 0, base: 0), .invalid("stamp"))
    }

    func testFileNamesAndFormat() throws {
        let s = reopen()
        s.set(key: "billionaire-kart-v2:ghost:t1:150", value: "abc", at: 42, base: 0)
        s.flush()
        let file = dir.appendingPathComponent("billionaire-kart-v2~ghost~t1~150.json")
        let obj = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any]
        XCTAssertEqual(obj?["v"] as? String, "abc")
        XCTAssertEqual((obj?["at"] as? NSNumber)?.int64Value, 42)
        let leftovers = try FileManager.default.contentsOfDirectory(atPath: dir.path).filter { $0.hasSuffix(".tmp") }
        XCTAssertEqual(leftovers, [])
    }

    func testUnparseableFileCountsAsAbsent() throws {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try Data("{\"at\":1,\"v\":".utf8).write(to: dir.appendingPathComponent("billionaire-kart-v2.json"))
        try Data("{\"at\":7,\"v\":\"ok\"}".utf8).write(to: dir.appendingPathComponent("billionaire-kart-v2~ghost~x~150.json"))
        try Data("{}".utf8).write(to: dir.appendingPathComponent("unrelated.json"))
        let s = reopen()
        XCTAssertNil(s.get("billionaire-kart-v2"))
        XCTAssertEqual(s.get("billionaire-kart-v2:ghost:x:150")?.v, "ok")
        XCTAssertEqual(s.entries.count, 1)
        // The damaged file is kept aside for recovery, out of the store's way.
        let names = try FileManager.default.contentsOfDirectory(atPath: dir.path)
        XCTAssertFalse(names.contains("billionaire-kart-v2.json"))
        let aside = names.filter { $0.hasPrefix(".billionaire-kart-v2.json.unreadable-") }
        XCTAssertEqual(aside.count, 1)
        XCTAssertEqual(try Data(contentsOf: dir.appendingPathComponent(aside[0])), Data("{\"at\":1,\"v\":".utf8))
        // Absent, so a first write with base 0 repairs it, and the kept copy is left alone.
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "fresh", at: 9, base: 0), .written)
        s.flush()
        XCTAssertEqual(reopen().get("billionaire-kart-v2")?.v, "fresh")
        XCTAssertTrue(FileManager.default.fileExists(atPath: dir.appendingPathComponent(aside[0]).path))
    }

    func testAFileThatCannotBeReadStaysAndTakesNoWritesThisSession() throws {
        let first = reopen()
        XCTAssertEqual(first.set(key: "billionaire-kart-v2", value: "progress", at: 5, base: 0), .written)
        first.flush()
        let file = dir.appendingPathComponent("billionaire-kart-v2.json")
        let stored = try Data(contentsOf: file)
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: file.path)
        XCTAssertThrowsError(try Data(contentsOf: file))   // the read really fails here

        let s = reopen()
        XCTAssertNil(s.get("billionaire-kart-v2"))
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "fresh", at: 9, base: 0), .unreadable)
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "fresh", at: 10, base: 9), .unreadable)
        XCTAssertEqual(s.set(key: "billionaire-kart-v2:ghost:x:150", value: "g", at: 9, base: 0), .written)   // other keys work
        s.flush()
        let names = try FileManager.default.contentsOfDirectory(atPath: dir.path)
        XCTAssertEqual(names.sorted(), ["billionaire-kart-v2.json", "billionaire-kart-v2~ghost~x~150.json"])

        // Readable again at the next launch: nothing was lost, and writes work.
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
        XCTAssertEqual(try Data(contentsOf: file), stored)
        let next = reopen()
        XCTAssertEqual(next.get("billionaire-kart-v2"), SaveStore.Entry(at: 5, v: "progress"))
        XCTAssertEqual(next.set(key: "billionaire-kart-v2", value: "more", at: 11, base: 5), .written)
    }

    func testADamagedFileThatCouldNotBeKeptAsideIsNeverOverwritten() throws {
        let fm = FileManager.default
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let file = dir.appendingPathComponent("billionaire-kart-v2.json")
        let original = Data(#"{"at":true,"v":"recover me"}"#.utf8)
        try original.write(to: file)
        try fm.setAttributes([.posixPermissions: 0o500], ofItemAtPath: dir.path)
        let s = reopen()
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: dir.path)
        XCTAssertEqual(s.set(key: SaveStore.mainKey, value: "fresh", at: 9, base: 0), .unreadable)
        s.flush()
        XCTAssertEqual(try Data(contentsOf: file), original)
        XCTAssertNil(SaveStore.decode(Data(#"{"at":0.5,"v":"x"}"#.utf8)))
    }

    func testAFolderThatCannotBeReadTakesNoWrites() throws {
        let first = reopen()
        first.set(key: "billionaire-kart-v2", value: "progress", at: 5, base: 0)
        first.flush()
        try FileManager.default.setAttributes([.posixPermissions: 0o300], ofItemAtPath: dir.path)   // writable, not listable
        let s = reopen()
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "fresh", at: 9, base: 0), .unreadable)
        s.flush()
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: dir.path)
        XCTAssertEqual(reopen().get("billionaire-kart-v2")?.v, "progress")
    }

    func testKeyCap() {
        XCTAssertEqual(SaveStore.maxKeys, 256)   // sixteen tracks with a ghost in each of four classes, and room to grow
        let s = reopen()
        for i in 0..<SaveStore.maxKeys - 1 {
            XCTAssertEqual(s.set(key: "billionaire-kart-v2:k\(i)", value: "x", at: 1, base: 0), .written)
        }
        XCTAssertEqual(s.set(key: "billionaire-kart-v2", value: "x", at: 1, base: 0), .written)   // the last key that fits
        XCTAssertEqual(s.set(key: "billionaire-kart-v2:one-more", value: "x", at: 1, base: 0), .overLimit("keys"))
        XCTAssertEqual(s.set(key: "billionaire-kart-v2:k0", value: "y", at: 2, base: 1), .written)  // updates still work
    }

    func testByteCap() {
        let s = reopen()
        let twoMB = String(repeating: "a", count: 2_000_000)
        for i in 0..<10 {
            XCTAssertEqual(s.set(key: "billionaire-kart-v2:g\(i)", value: twoMB, at: 1, base: 0), .written)
        }
        XCTAssertEqual(s.totalBytes, 20_000_000)
        XCTAssertEqual(s.set(key: "billionaire-kart-v2:g10", value: String(repeating: "b", count: 1_000_000), at: 1, base: 0),
                       .overLimit("bytes"))
        // Replacing a value with a smaller one frees room.
        XCTAssertEqual(s.set(key: "billionaire-kart-v2:g0", value: "small", at: 2, base: 1), .written)
        XCTAssertEqual(s.totalBytes, 18_000_005)
    }

    func testValuesWithUnicodeAndQuotesRoundTrip() {
        let s = reopen()
        let v = "{\"name\":\"Zoë \\\"Z\\\" 🏎\",\"line\":\"a\u{2028}b\"}"
        s.set(key: "billionaire-kart-v2", value: v, at: 1_734_000_000_000, base: 0)
        s.flush()
        XCTAssertEqual(reopen().get("billionaire-kart-v2"), SaveStore.Entry(at: 1_734_000_000_000, v: v))
    }
}
