import Foundation

// Controller rumble and lights on the TV are the iPhone app's own files (../Shared/Pads.swift and PadLights.swift). Those talk to
// the iPhone's BridgeHost, which is made of WebKit's headers, and the tvOS SDK has none. This is the part of it they use,
// in front of the bridge in GameController.m.

final class BridgeHost {
    typealias Args = [String: Any]
    private(set) var caps: [String] = []
    private var handlers: [String: (perSecond: Int, fn: (Args) -> Void)] = [:]
    private var times: [String: [TimeInterval]] = [:]
    private let out: (String, Args) -> Void

    init(out: @escaping (String, Args) -> Void) { self.out = out }

    func addCaps(_ list: [String]) { caps += list.filter { !caps.contains($0) } }
    func onNotice(_ cmd: String, cap: String? = nil, perSecond: Int = .max, _ fn: @escaping (Args) -> Void) { handlers[cmd] = (perSecond, fn) }
    func send(event: String, data: Args) { out(event, data) }

    /// False for a notice nobody here knows. More than `perSecond` of one in a second are dropped.
    func take(_ cmd: String, _ args: Args) -> Bool {
        guard let h = handlers[cmd] else { return false }
        if h.perSecond < .max {
            let now = ProcessInfo.processInfo.systemUptime
            var last = times[cmd, default: []].filter { now - $0 < 1 }
            if last.count >= h.perSecond { return true }
            last.append(now)
            times[cmd] = last
        }
        h.fn(args)
        return true
    }
}

/// From the iPhone's effect table (../Shared/Haptics.swift), which needs a phone's own haptics: all that a controller does.
enum HapticTable {
    static func clamp(_ k: Double) -> Double { k.isNaN ? 0 : min(1, max(0, k)) }
}

extension Dictionary where Key == String, Value == Any {
    func string(_ k: String, max: Int = 10_000) -> String? { (self[k] as? String).flatMap { $0.utf8.count <= max ? $0 : nil } }
    func bool(_ k: String) -> Bool? { (self[k] as? NSNumber).flatMap { CFGetTypeID($0) == CFBooleanGetTypeID() ? $0.boolValue : nil } }
    func number(_ k: String) -> Double? { (self[k] as? NSNumber).flatMap { CFGetTypeID($0) != CFBooleanGetTypeID() && $0.doubleValue.isFinite ? $0.doubleValue : nil } }
}

/// For GameController.m.
@objc(BKPadHost) final class PadHost: NSObject {
    private let bridge: BridgeHost
    private let pads: Pads
    private let lights: PadLights

    /// `send` gets pads.changed. `pretend`: a controller that is not there ("ps"), in a Debug build.
    @objc init(pretend: String?, send: @escaping (String, [String: Any]) -> Void) {
        bridge = BridgeHost(out: send)
        pads = Pads.attach(to: bridge, pretend: pretend)
        lights = PadLights.attach(to: bridge)
    }
    @objc var caps: [String] { bridge.caps }
    @objc func take(_ cmd: String, args: [String: Any]) -> Bool { bridge.take(cmd, args) }
    @objc func stopAll(_ reason: String) { pads.stopAll(reason: reason) }
    @objc func background() { pads.background() }
    @objc func pageChanged() { pads.pageChanged(); lights.pageChanged() }
}
