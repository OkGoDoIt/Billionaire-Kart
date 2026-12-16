import XCTest
import CoreHaptics

/// The device effect table (6.2), coalescing (6.1), the controller slot table and families (3.6.11), and how a
/// pad.rumble is split over a controller's engines (6.3).
final class HapticsAndPadsTests: XCTestCase {
    func testEveryEffectOfTheTableHasAPattern() {
        XCTAssertEqual(HapticTable.names.count, 16)
        for fx in HapticTable.names {
            for k in [0.0, 0.3, 0.5, 1.0] {
                guard let p = HapticTable.pattern(fx: fx, k: k) else { return XCTFail("\(fx) has no pattern") }
                XCTAssertTrue(!p.events.isEmpty || p.feedback != nil, "\(fx) k=\(k) plays nothing")
                for e in p.events {
                    XCTAssertTrue((0...1).contains(e.intensity), "\(fx) k=\(k) intensity \(e.intensity)")
                    XCTAssertTrue((0...1).contains(e.sharpness), "\(fx) k=\(k) sharpness \(e.sharpness)")
                    XCTAssertGreaterThanOrEqual(e.time, 0)
                    if e.kind == .continuous { XCTAssertGreaterThan(e.duration, 0, fx) }
                }
                XCTAssertFalse(HapticTable.describe(p).isEmpty)
            }
        }
        XCTAssertNil(HapticTable.pattern(fx: "confetti", k: 1))
        XCTAssertNil(HapticTable.pattern(fx: "", k: 1))
    }

    func testKIsClamped() {
        for fx in HapticTable.names {
            XCTAssertEqual(HapticTable.pattern(fx: fx, k: 7), HapticTable.pattern(fx: fx, k: 1), fx)
            XCTAssertEqual(HapticTable.pattern(fx: fx, k: -2), HapticTable.pattern(fx: fx, k: 0), fx)
            XCTAssertEqual(HapticTable.pattern(fx: fx, k: .nan), HapticTable.pattern(fx: fx, k: 0), fx)
            XCTAssertEqual(HapticTable.pattern(fx: fx, k: .infinity), HapticTable.pattern(fx: fx, k: 1), fx)
        }
    }

    func testTableNumbers() {
        XCTAssertEqual(HapticTable.pattern(fx: "tap", k: 0.5)?.events, [.tick(0, 0.35, 0.9)])
        XCTAssertEqual(HapticTable.pattern(fx: "go", k: 1)?.events, [.tick(0, 1, 0.7), .buzz(0, 0.5, 0.3, 0.12)])
        XCTAssertEqual(HapticTable.pattern(fx: "spark", k: 1)?.events.first?.intensity ?? 0, 0.6, accuracy: 1e-9)
        XCTAssertEqual(HapticTable.pattern(fx: "turbo", k: 1)?.events.last?.duration ?? 0, 0.21, accuracy: 1e-9)
        XCTAssertEqual(HapticTable.pattern(fx: "wall", k: 1)?.events.count, 1)
        XCTAssertEqual(HapticTable.pattern(fx: "wall", k: 1, hard: true)?.events.last, .buzz(0, 0.5, 0.2, 0.08))
        XCTAssertEqual(HapticTable.pattern(fx: "hit", k: 1)?.events.last?.duration, 0.52)
        XCTAssertEqual(HapticTable.pattern(fx: "hit", k: 0.7)?.events.last?.duration, 0.38)
        XCTAssertEqual(HapticTable.pattern(fx: "warning", k: 0.5)?.events.count, 2)
        XCTAssertEqual(HapticTable.pattern(fx: "warning", k: 1)?.events.count, 3)
        XCTAssertEqual(HapticTable.pattern(fx: "finish", k: 1)?.events.map(\.intensity), [0.4, 0.6, 0.9])
        XCTAssertEqual(HapticTable.pattern(fx: "boost", k: 0.6)?.curve.last?.value, 0.3)
        XCTAssertEqual(HapticTable.pattern(fx: "uiMove", k: 0.3)?.feedback, .selection)
        XCTAssertEqual(HapticTable.pattern(fx: "uiConfirm", k: 0.5)?.feedback, .light)
        XCTAssertEqual(HapticTable.pattern(fx: "uiBack", k: 0.4)?.feedback, .soft)
    }

    func testWeakerEffectsWithinAStrongerOneAreDropped() {
        var gate = HapticGate()
        let hit = HapticTable.pattern(fx: "hit", k: 1)!
        let spark = HapticTable.pattern(fx: "spark", k: 0.3)!
        XCTAssertTrue(gate.admit(peak: hit.peak, length: hit.length, now: 10))
        XCTAssertFalse(gate.admit(peak: spark.peak, length: spark.length, now: 10.2))    // within the hit, weaker
        XCTAssertTrue(gate.admit(peak: 1, length: 0.03, now: 10.3))                      // as strong: plays
        XCTAssertFalse(gate.admit(peak: spark.peak, length: spark.length, now: 10.4))    // the hit is still felt
        XCTAssertTrue(gate.admit(peak: spark.peak, length: spark.length, now: 11))        // after it: plays
        gate.reset()
        XCTAssertTrue(gate.admit(peak: 0.1, length: 0.03, now: 11.001))
    }

    func testSlotsAreLowestFreeInConnectionOrder() {
        var t = SlotTable<String>()
        XCTAssertEqual(t.add("a"), 0)
        XCTAssertEqual(t.add("b"), 1)
        XCTAssertEqual(t.add("c"), 2)
        XCTAssertEqual(t.add("a"), 0)          // already in: same slot
        XCTAssertEqual(t.remove("b"), 1)
        XCTAssertNil(t.remove("b"))
        XCTAssertEqual(t.add("d"), 1)          // lowest free
        XCTAssertEqual(t.add("e"), 3)
        XCTAssertNil(t.add("f"))               // four at most
        XCTAssertEqual(t.occupied.map(\.slot), [0, 1, 2, 3])
        XCTAssertEqual(t.occupied.map(\.id), ["a", "d", "c", "e"])
        XCTAssertEqual(t.id(at: 1), "d")
        XCTAssertNil(t.id(at: 4))
        XCTAssertNil(t.id(at: -1))
        t.remove("a")
        XCTAssertEqual(t.add("f"), 0)
    }

    func testFamilies() {
        XCTAssertEqual(PadFamily.of(category: "Xbox One", vendor: "Xbox Wireless Controller"), "xb")
        XCTAssertEqual(PadFamily.of(category: "DualSense", vendor: "DualSense Wireless Controller"), "ps")
        XCTAssertEqual(PadFamily.of(category: "DualShock 4", vendor: nil), "ps")
        XCTAssertEqual(PadFamily.of(category: "Switch Pro Controller", vendor: "Pro Controller"), "nin")
        XCTAssertEqual(PadFamily.of(category: "Nintendo Switch Joy-Con (L/R)", vendor: "Joy-Con (L/R)"), "nin")
        XCTAssertEqual(PadFamily.of(category: "MFi", vendor: "SteelSeries Nimbus+"), "other")
        XCTAssertEqual(PadFamily.of(category: nil, vendor: nil), "other")
    }

    func testRumbleIsSplitOverTheHandles() {
        // hit (6.3): strong 1, weak .8
        XCTAssertEqual(PadRumblePlan.parts(strong: 1, weak: 0.8, dual: true),
                       [.init(place: "left handle", intensity: 1, sharpness: 0.25), .init(place: "right handle", intensity: 0.8, sharpness: 0.75)])
        XCTAssertEqual(PadRumblePlan.parts(strong: 0, weak: 0.5, dual: true), [.init(place: "right handle", intensity: 0.5, sharpness: 0.75)])
        XCTAssertEqual(PadRumblePlan.parts(strong: 2, weak: -1, dual: true), [.init(place: "left handle", intensity: 1, sharpness: 0.25)])
        XCTAssertEqual(PadRumblePlan.parts(strong: 0.25, weak: 0.6, dual: false).first?.intensity, 0.6)
        XCTAssertEqual(PadRumblePlan.parts(strong: 0.5, weak: 0.5, dual: false).first?.sharpness, 0.5)
        XCTAssertEqual(PadRumblePlan.parts(strong: 0, weak: 0, dual: false), [])
    }

    func testOversizeRequestIdIsReadFromTheStart() {
        XCTAssertEqual(BridgeHost.leadingId(#"{"v":1,"id":17,"cmd":"share.open","args":{}}"#), 17)
        XCTAssertNil(BridgeHost.leadingId(#"{"v":1,"cmd":"haptic.play","args":{}}"#))
        XCTAssertNil(BridgeHost.leadingId(#"{"v":1,"id":0,"cmd":"x"}"#))
        XCTAssertNil(BridgeHost.leadingId(#"{"v":1,"cmd":"haptic.play","args":{"id":5}}"#))   // not a request's id
        XCTAssertNil(BridgeHost.leadingId(#"xx{"v":1,"id":9,"cmd":"x"}"#))
        XCTAssertEqual(BridgeHost.leadingId(#"{"v":1,"id":123456789012345}"#), 123456789012345)
        XCTAssertGreaterThanOrEqual(BridgeHost.parseLimit, 3 * 2_621_440)   // a store.set of 2.5 MiB characters, 3 bytes each at worst
    }

    /// Core Haptics accepts every pattern the table makes, and the controller's one-event rumble (no hardware needed
    /// to build a pattern; only to play one).
    func testCoreHapticsAcceptsEveryPattern() throws {
        for fx in HapticTable.names {
            for k in [0.0, 0.5, 1.0] {
                for hard in [false, true] {
                    let p = try XCTUnwrap(HapticTable.pattern(fx: fx, k: k, hard: hard))
                    if p.feedback != nil { continue }
                    XCTAssertNoThrow(try Haptics.chPattern(p), "\(fx) k=\(k) hard=\(hard)")
                }
            }
        }
        for ms in [1, 5000] {
            for part in PadRumblePlan.parts(strong: 1, weak: 0.8, dual: true) + PadRumblePlan.parts(strong: 0.3, weak: 0.6, dual: false) {
                XCTAssertNoThrow(try ControllerRumbler.pattern(part, ms: ms), "\(part.place) \(ms) ms")
            }
        }
    }

    /// Amendment 4: three reloads a minute, then the bundled copy once, then nothing until the foreground.
    func testCrashesReloadThenBundledOnceThenStop() {
        let t0 = Date(timeIntervalSince1970: 1_000_000)
        var c = CrashLimit()
        // Steady crashes 16 s apart: never five in a minute, but the bundled copy is tried only once.
        let steps = (0..<8).map { c.crashed(at: t0.addingTimeInterval(Double($0) * 16)) }
        XCTAssertEqual(steps, [.reload, .reload, .reload, .bundled, .stop, .stop, .stop, .stop])
        XCTAssertTrue(c.stopped)
        // Back in the foreground: it starts over.
        c.reset()
        XCTAssertEqual(c.crashed(at: t0.addingTimeInterval(200)), .reload)
        // The bundled copy held for an hour, then crashed: still no reload until the foreground.
        var d = CrashLimit()
        for i in 0..<3 { XCTAssertEqual(d.crashed(at: t0.addingTimeInterval(Double(i))), .reload) }
        XCTAssertEqual(d.crashed(at: t0.addingTimeInterval(3)), .bundled)
        XCTAssertEqual(d.crashed(at: t0.addingTimeInterval(3600)), .stop)
        // Crashes more than a minute apart reload every time (never more than three a minute).
        var e = CrashLimit()
        for i in 0..<10 { XCTAssertEqual(e.crashed(at: t0.addingTimeInterval(Double(i) * 61)), .reload) }
    }
}
