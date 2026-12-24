import Foundation
import CoreHaptics
import QuartzCore
import UIKit

// Device haptics by named effect (architecture 3.6.10 and 6). The page names the moment (`haptic.play {fx, k}`); this
// file decides how it feels on an iPhone: Core Haptics patterns for race moments, UIKit feedback generators for menus.

/// One event of a device effect. Times and durations in seconds; intensity and sharpness 0...1.
struct HapticEvent: Equatable {
    enum Kind: String { case transient, continuous }
    var kind: Kind
    var time: Double
    var intensity: Double
    var sharpness: Double
    var duration: Double = 0

    static func tick(_ time: Double, _ intensity: Double, _ sharpness: Double) -> HapticEvent {
        HapticEvent(kind: .transient, time: time, intensity: intensity, sharpness: sharpness)
    }
    static func buzz(_ time: Double, _ intensity: Double, _ sharpness: Double, _ duration: Double) -> HapticEvent {
        HapticEvent(kind: .continuous, time: time, intensity: intensity, sharpness: sharpness, duration: duration)
    }
}

/// A point of the intensity curve (linear between points; it scales every event of the pattern).
struct HapticCurvePoint: Equatable {
    var time: Double
    var value: Double
}

/// The menu effects use UIKit's own feedback generators (6.2, iOS column).
enum HapticFeedback: String {
    case selection = "UISelectionFeedbackGenerator"
    case light = "UIImpactFeedbackGenerator(.light)"
    case soft = "UIImpactFeedbackGenerator(.soft)"
}

struct HapticPattern: Equatable {
    var events: [HapticEvent] = []
    var curve: [HapticCurvePoint] = []
    var feedback: HapticFeedback?
    /// For feedback-generator effects: the k they were asked with (their strength for coalescing).
    var feedbackLevel = 0.0

    /// The strongest moment, for coalescing (6.1).
    var peak: Double { events.isEmpty ? feedbackLevel : events.map(\.intensity).max() ?? 0 }
    /// How long the effect is felt, in seconds (a transient counts as 30 ms).
    var length: Double {
        let ends = events.map { $0.time + ($0.kind == .continuous ? $0.duration : 0.03) }
        return ends.max() ?? 0.03
    }
}

/// The effect table of 6.2 (iOS column). Pure: no engine, so the unit tests read it directly.
enum HapticTable {
    /// Every `fx` name of 6.2.
    static let names = ["tap", "count", "go", "itemGet", "spark", "turbo", "boost", "bump", "wall", "land", "hit",
                        "warning", "finish", "uiMove", "uiConfirm", "uiBack"]

    /// k is 0...1; anything else (including NaN) is clamped.
    static func clamp(_ k: Double) -> Double { k.isNaN ? 0 : min(1, max(0, k)) }

    /// The pattern for one effect, or nil for a name 6.2 does not have (ignored, 3.6.10). `hard` is the wall
    /// event's hard hit (an additive field of haptic.play, W5).
    static func pattern(fx: String, k rawK: Double, hard: Bool = false) -> HapticPattern? {
        let k = clamp(rawK)
        var p = HapticPattern()
        switch fx {
        case "tap": p.events = [.tick(0, 0.35, 0.9)]
        case "count": p.events = [.tick(0, 0.4, 0.6)]
        case "go": p.events = [.tick(0, 1, 0.7), .buzz(0, 0.5, 0.3, 0.12)]
        case "itemGet": p.events = [.tick(0, 0.5, 1), .tick(0.07, 0.5, 1)]
        case "spark": p.events = [.tick(0, 0.3 + 0.3 * k, 0.8)]
        case "turbo":
            let d = (90 + 120 * k) / 1000
            p.events = [.tick(0, 0.5 + 0.4 * k, 0.6), .buzz(0, 0.6, 0.4, d)]
            p.curve = [HapticCurvePoint(time: 0, value: 1), HapticCurvePoint(time: d, value: 0)]
        case "boost":
            p.events = [.buzz(0, 0.6, 0.3, 0.18)]
            p.curve = [HapticCurvePoint(time: 0, value: 1), HapticCurvePoint(time: 0.18, value: 0.3)]
        case "bump": p.events = [.tick(0, 0.4 + 0.4 * k, 0.5)]
        case "wall":
            p.events = [.tick(0, 0.4 + 0.6 * k, 0.7)]
            if hard { p.events.append(.buzz(0, 0.5, 0.2, 0.08)) }
        case "land": p.events = [.tick(0, 0.5 + 0.5 * k, 0.15)]
        case "hit":
            // k: 1 tumble or squash, .7 spin, .4 zap. The longer rumble is the tumble's; a full-strength hit gets it.
            let d = k >= 0.95 ? 0.52 : 0.38
            p.events = [.tick(0, 1, 0.5), .buzz(0.03, 0.8 * k, 0.2, d)]
            p.curve = [HapticCurvePoint(time: 0, value: 1), HapticCurvePoint(time: 0.03, value: 1),
                       HapticCurvePoint(time: 0.03 + d, value: 0)]
        case "warning":
            // k 1 is the strike on this player's kart: three quick ticks; else two.
            p.events = k >= 0.95 ? [.tick(0, 0.45, 1), .tick(0.08, 0.45, 1), .tick(0.16, 0.45, 1)]
                                 : [.tick(0, 0.45, 1), .tick(0.12, 0.45, 1)]
        case "finish": p.events = [.tick(0, 0.4 * k, 0.5), .tick(0.15, 0.6 * k, 0.5), .tick(0.3, 0.9 * k, 0.5)]
        case "uiMove": p.feedback = .selection; p.feedbackLevel = k
        case "uiConfirm": p.feedback = .light; p.feedbackLevel = k
        case "uiBack": p.feedback = .soft; p.feedbackLevel = k
        default: return nil
        }
        return p
    }

    /// One line for the log: every event with its intensity, sharpness, and duration.
    static func describe(_ p: HapticPattern) -> String {
        if let f = p.feedback { return f.rawValue }
        func f2(_ v: Double) -> String { String(format: "%.2f", v) }
        func ms(_ v: Double) -> String { "\(Int((v * 1000).rounded()))ms" }
        var parts = p.events.map { e -> String in
            e.kind == .transient ? "transient @\(ms(e.time)) i=\(f2(e.intensity)) s=\(f2(e.sharpness))"
                                 : "continuous @\(ms(e.time)) i=\(f2(e.intensity)) s=\(f2(e.sharpness)) d=\(ms(e.duration))"
        }
        if !p.curve.isEmpty { parts.append("curve " + p.curve.map { "\(f2($0.value))@\(ms($0.time))" }.joined(separator: ">")) }
        return parts.joined(separator: " + ")
    }
}

/// Coalescing (6.1): while an effect is being felt, a weaker one arriving within its duration is dropped. An effect as
/// strong that arrives meanwhile plays, and never shortens the window of the one still being felt.
struct HapticGate {
    private(set) var busyUntil: TimeInterval = 0
    private(set) var busyPeak = 0.0

    mutating func admit(peak: Double, length: Double, now: TimeInterval) -> Bool {
        if now < busyUntil {
            if peak < busyPeak { return false }
            busyUntil = max(busyUntil, now + length)
            busyPeak = max(busyPeak, peak)
        } else {
            busyUntil = now + length
            busyPeak = peak
        }
        return true
    }

    mutating func reset() {
        busyUntil = 0
        busyPeak = 0
    }
}

/// The phone's own haptics: one CHHapticEngine (playsHapticsOnly, auto-shutdown when idle), started lazily, stopped when
/// the app goes to the background, restarted with the next effect after any stop or reset (6.2). Announced only when
/// the hardware supports haptics (not iPad, not the Simulator).
final class Haptics {
    static let cap = "haptics"

    /// Debug builds with `-BKFakeHaptics YES` only: announce the capability and log each effect instead of playing it.
    private let logOnly: Bool
    private var engine: CHHapticEngine?
    private var running = false
    private var cache: [String: CHHapticPattern] = [:]
    private var players: [CHHapticPatternPlayer] = []
    private var gate = HapticGate()
    private var selection: UISelectionFeedbackGenerator?
    private var light: UIImpactFeedbackGenerator?
    private var soft: UIImpactFeedbackGenerator?
    private var loggedFailure = false

    private init(logOnly: Bool) { self.logOnly = logOnly }

    /// Registers `haptic.play` and `haptic.stop` and announces `haptics` when this device can play them.
    static func attach(to bridge: BridgeHost, logOnly: Bool) -> Haptics? {
        let supported = CHHapticEngine.capabilitiesForHardware().supportsHaptics
        guard supported || logOnly else { return nil }
        let h = Haptics(logOnly: logOnly)
        bridge.addCaps([cap, "haptics.prepare"])
        bridge.onNotice("haptic.prepare", cap: "haptics.prepare", perSecond: 2) { [weak h] _ in h?.prepare() }
        bridge.onNotice("haptic.play", cap: cap, perSecond: 30) { [weak h] a in h?.play(a) }
        bridge.onNotice("haptic.stop", cap: cap) { [weak h] _ in h?.stop(reason: "page") }
        #if DEBUG
        if logOnly { BKLog.say("haptics: no Taptic Engine used; effects are logged only") }
        #endif
        return h
    }

    /// Start the engine without playing an effect, while the race is still under the wipe. A reset, interruption,
    /// or failure here never prevents the first real effect from starting it again.
    func prepare() {
        guard !running, UIApplication.shared.applicationState == .active else { return }
        #if DEBUG
        if logOnly {
            running = true
            BKLog.say("haptics: engine ready (log only)")
            return
        }
        #endif
        _ = startedEngine()
    }

    private func play(_ a: [String: Any]) {
        guard let fx = a.string("fx", max: 20) else { return }
        // Patterns are cached per (fx, k to one decimal); the table clamps k.
        let k = (HapticTable.clamp(a.number("k") ?? 1) * 10).rounded() / 10
        let hard = fx == "wall" && a.bool("hard") == true
        guard let p = HapticTable.pattern(fx: fx, k: k, hard: hard) else { return }   // unknown fx: ignored
        guard UIApplication.shared.applicationState != .background else { return }
        guard gate.admit(peak: p.peak, length: p.length, now: CACurrentMediaTime()) else {
            #if DEBUG
            BKLog.say("haptics: dropped \(fx) k=\(k) (a stronger effect is playing)")
            #endif
            return
        }
        #if DEBUG
        BKLog.say("haptics: play \(fx) k=\(k)\(hard ? " hard" : ""): \(HapticTable.describe(p))")
        #endif
        #if DEBUG
        if logOnly {
            if !running {
                running = true
                BKLog.say("haptics: engine started (log only)")
            }
            return
        }
        #endif
        if let f = p.feedback { return feedback(f, k: k) }
        guard let engine = startedEngine() else { return }
        do {
            let key = "\(fx)|\(k)|\(hard)"
            let pattern: CHHapticPattern
            if let c = cache[key] { pattern = c } else {
                pattern = try Haptics.chPattern(p)
                cache[key] = pattern
            }
            let player = try engine.makePlayer(with: pattern)
            try player.start(atTime: CHHapticTimeImmediate)
            players.append(player)
            if players.count > 8 { players.removeFirst() }
        } catch {
            failed("play \(fx)", error)
        }
    }

    private func feedback(_ f: HapticFeedback, k: Double) {
        switch f {
        case .selection:
            let g = selection ?? UISelectionFeedbackGenerator()
            selection = g
            g.selectionChanged()
            g.prepare()   // a swipe through a menu ticks again at once
        case .light:
            let g = light ?? UIImpactFeedbackGenerator(style: .light)
            light = g
            g.impactOccurred()
        case .soft:
            let g = soft ?? UIImpactFeedbackGenerator(style: .soft)
            soft = g
            g.impactOccurred()
        }
    }

    private func startedEngine() -> CHHapticEngine? {
        do {
            if engine == nil {
                let e = try CHHapticEngine()
                e.playsHapticsOnly = true
                e.isAutoShutdownEnabled = true   // stops itself when idle; the next effect starts it again
                e.stoppedHandler = { [weak self] reason in
                    DispatchQueue.main.async { self?.engineStopped(Haptics.reasonName(reason)) }
                }
                e.resetHandler = { [weak self] in
                    DispatchQueue.main.async { self?.engineReset() }
                }
                engine = e
            }
            if !running, let e = engine {
                try e.start()
                running = true
                BKLog.say("haptics: engine started")
            }
            return engine
        } catch {
            failed("start", error)
            return nil
        }
    }

    private func engineStopped(_ why: String) {
        running = false
        players.removeAll()
        BKLog.say("haptics: engine stopped (\(why)); it starts again with the next effect")
    }

    private func engineReset() {
        running = false
        players.removeAll()
        BKLog.say("haptics: engine reset by the system; it starts again with the next effect")
    }

    private func failed(_ what: String, _ error: Error) {
        guard !loggedFailure else { return }
        loggedFailure = true
        BKLog.say("haptics: \(what) failed (\((error as NSError).code)); later failures are not logged")
    }

    /// `haptic.stop`, a page change, or the app pausing: stop whatever is playing.
    func stop(reason: String) {
        gate.reset()
        guard !players.isEmpty || (logOnly && running) else { return }
        for p in players { try? p.stop(atTime: CHHapticTimeImmediate) }
        players.removeAll()
        #if DEBUG
        BKLog.say("haptics: stopped (\(reason))")
        #endif
    }

    /// The app went to the background: stop the engine; the next effect after the return starts it again.
    func background() {
        stop(reason: "background")
        guard running else { return }
        running = false
        #if DEBUG
        if logOnly {
            BKLog.say("haptics: engine stopped (background, log only)")
            return
        }
        #endif
        engine?.stop(completionHandler: nil)
        BKLog.say("haptics: engine stopped (background)")
    }

    static func chPattern(_ p: HapticPattern) throws -> CHHapticPattern {
        let events = p.events.map { e -> CHHapticEvent in
            let params = [CHHapticEventParameter(parameterID: .hapticIntensity, value: Float(e.intensity)),
                          CHHapticEventParameter(parameterID: .hapticSharpness, value: Float(e.sharpness))]
            return e.kind == .transient
                ? CHHapticEvent(eventType: .hapticTransient, parameters: params, relativeTime: e.time)
                : CHHapticEvent(eventType: .hapticContinuous, parameters: params, relativeTime: e.time, duration: e.duration)
        }
        var curves: [CHHapticParameterCurve] = []
        if !p.curve.isEmpty {
            let points = p.curve.map { CHHapticParameterCurve.ControlPoint(relativeTime: $0.time, value: Float($0.value)) }
            curves.append(CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: points, relativeTime: 0))
        }
        return try CHHapticPattern(events: events, parameterCurves: curves)
    }

    static func reasonName(_ r: CHHapticEngine.StoppedReason) -> String {
        switch r {
        case .audioSessionInterrupt: return "audio session interrupted"
        case .applicationSuspended: return "app suspended"
        case .idleTimeout: return "idle"
        case .notifyWhenFinished: return "finished"
        case .engineDestroyed: return "engine destroyed"
        case .gameControllerDisconnect: return "controller disconnected"
        case .systemError: return "system error"
        @unknown default: return "reason \(r.rawValue)"
        }
    }
}
