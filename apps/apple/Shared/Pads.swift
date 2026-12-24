import Foundation
import CoreHaptics
import GameController

// Controllers (architecture 3.6.11, 6.3): the slot table the page matches its Gamepad objects against
// (`pads.changed`), and controller rumble rendered on each controller's own haptic engines (`pad.rumble`, `pad.stop`).

/// Slots in connection order, lowest free number first (the rule WebKit uses for `Gamepad.index`), four at most.
struct SlotTable<ID: Hashable> {
    static var size: Int { 4 }
    private(set) var ids: [ID?] = Array(repeating: nil, count: 4)

    /// The new pad's slot (its old one if it is already in), or nil when all four are taken.
    mutating func add(_ id: ID) -> Int? {
        if let s = slot(of: id) { return s }
        guard let i = ids.firstIndex(where: { $0 == nil }) else { return nil }
        ids[i] = id
        return i
    }

    /// Frees the pad's slot and returns it.
    @discardableResult
    mutating func remove(_ id: ID) -> Int? {
        guard let s = slot(of: id) else { return nil }
        ids[s] = nil
        return s
    }

    func slot(of id: ID) -> Int? { ids.firstIndex { $0 == id } }
    func id(at slot: Int) -> ID? { slot >= 0 && slot < ids.count ? ids[slot] : nil }
    var occupied: [(slot: Int, id: ID)] { ids.enumerated().compactMap { i, id in id.map { (i, $0) } } }
}

enum PadFamily {
    /// 'xb' | 'ps' | 'nin' | 'other', from GCController's product category and vendor name.
    static func of(category: String?, vendor: String?) -> String {
        let s = ((category ?? "") + " " + (vendor ?? "")).lowercased()
        if s.contains("xbox") { return "xb" }
        if s.contains("dualsense") || s.contains("dualshock") || s.contains("playstation") { return "ps" }
        if s.contains("switch") || s.contains("joy-con") || s.contains("nintendo") { return "nin" }
        return "other"
    }
}

/// How one `pad.rumble` is felt (6.3 numbers unchanged): on a pad with two handle motors the strong magnitude drives
/// the left handle (low, heavy: sharpness .25) and the weak one the right handle (light: sharpness .75), as WebKit does
/// on the Mac; a pad with one engine gets the larger magnitude, its sharpness weighted between the two.
enum PadRumblePlan {
    struct Part: Equatable {
        let place: String   // "left handle" | "right handle" | "controller"
        let intensity: Double
        let sharpness: Double
    }

    static let strongSharpness = 0.25
    static let weakSharpness = 0.75

    static func parts(strong: Double, weak: Double, dual: Bool) -> [Part] {
        let s = HapticTable.clamp(strong), w = HapticTable.clamp(weak)
        if dual {
            var out: [Part] = []
            if s > 0 { out.append(Part(place: "left handle", intensity: s, sharpness: strongSharpness)) }
            if w > 0 { out.append(Part(place: "right handle", intensity: w, sharpness: weakSharpness)) }
            return out
        }
        guard s + w > 0 else { return [] }
        let sharp = (s * strongSharpness + w * weakSharpness) / (s + w)
        return [Part(place: "controller", intensity: max(s, w), sharpness: (sharp * 100).rounded() / 100)]
    }

    static func describe(_ parts: [Part], ms: Int) -> String {
        parts.isEmpty ? "nothing to play"
            : parts.map { String(format: "%@ i=%.2f s=%.2f", $0.place, $0.intensity, $0.sharpness) }.joined(separator: " + ")
              + " for \(ms) ms"
    }
}

/// Plays rumble on one controller.
protocol PadRumbler: AnyObject {
    var canRumble: Bool { get }
    var dual: Bool { get }
    /// Replaces whatever is playing (as the Gamepad API's playEffect does).
    func rumble(_ parts: [PadRumblePlan.Part], ms: Int)
    /// Start the engines ahead of the first rumble, which would otherwise come late.
    func prepare()
    func stop()
    /// Stop the engines too (background, disconnect); they start again with the next rumble.
    func shutdown()
}

/// A real controller's haptic engines: two on `.leftHandle` and `.rightHandle` when it has both, else one on
/// `.default`; created and started lazily.
final class ControllerRumbler: PadRumbler {
    private let haptics: GCDeviceHaptics?
    private let localities: [GCHapticsLocality]
    private var engines: [GCHapticsLocality: CHHapticEngine] = [:]
    private var running = Set<GCHapticsLocality>()
    private var players: [CHHapticPatternPlayer] = []
    private var loggedFailure = false
    let dual: Bool

    init(_ controller: GCController) {
        haptics = controller.haptics
        let locs = controller.haptics?.supportedLocalities ?? []
        if locs.contains(.leftHandle) && locs.contains(.rightHandle) {
            localities = [.leftHandle, .rightHandle]
            dual = true
        } else if !locs.isEmpty {
            localities = [.default]
            dual = false
        } else {
            localities = []
            dual = false
        }
    }

    var canRumble: Bool { haptics != nil && !localities.isEmpty }

    func prepare() {
        for loc in localities { _ = startedEngine(loc) }
    }

    func rumble(_ parts: [PadRumblePlan.Part], ms: Int) {
        stop()
        guard canRumble, ms > 0 else { return }
        for part in parts {
            let loc: GCHapticsLocality = part.place == "left handle" ? .leftHandle : part.place == "right handle" ? .rightHandle : .default
            guard let engine = startedEngine(loc) else { continue }
            do {
                let player = try engine.makePlayer(with: ControllerRumbler.pattern(part, ms: ms))
                try player.start(atTime: CHHapticTimeImmediate)
                players.append(player)
            } catch {
                failed("play", error)
            }
        }
    }

    /// One continuous event for the whole rumble.
    static func pattern(_ part: PadRumblePlan.Part, ms: Int) throws -> CHHapticPattern {
        let params = [CHHapticEventParameter(parameterID: .hapticIntensity, value: Float(part.intensity)),
                      CHHapticEventParameter(parameterID: .hapticSharpness, value: Float(part.sharpness))]
        let event = CHHapticEvent(eventType: .hapticContinuous, parameters: params, relativeTime: 0,
                                  duration: Double(ms) / 1000)
        return try CHHapticPattern(events: [event], parameters: [])
    }

    private func startedEngine(_ loc: GCHapticsLocality) -> CHHapticEngine? {
        if engines[loc] == nil {
            guard let e = haptics?.createEngine(withLocality: loc) else {
                failed("engine", NSError(domain: "pads", code: 1))
                return nil
            }
            e.playsHapticsOnly = true
            e.isAutoShutdownEnabled = true   // saves the controller's battery when idle; the next rumble starts it again
            e.stoppedHandler = { [weak self] _ in DispatchQueue.main.async { self?.running.remove(loc) } }
            e.resetHandler = { [weak self] in DispatchQueue.main.async { self?.running.remove(loc) } }
            engines[loc] = e
        }
        guard let e = engines[loc] else { return nil }
        if !running.contains(loc) {
            do {
                try e.start()
                running.insert(loc)
            } catch {
                failed("start", error)
                return nil
            }
        }
        return e
    }

    private func failed(_ what: String, _ error: Error) {
        guard !loggedFailure else { return }
        loggedFailure = true
        BKLog.say("pads: rumble \(what) failed (\((error as NSError).code)); later failures are not logged")
    }

    func stop() {
        for p in players { try? p.stop(atTime: CHHapticTimeImmediate) }
        players.removeAll()
    }

    func shutdown() {
        stop()
        for (_, e) in engines { e.stop(completionHandler: nil) }
        running.removeAll()
    }
}

#if DEBUG
/// `-BKFakePad <family>` (Debug only): a controller that is not there; its rumble goes to the log.
final class LogRumbler: PadRumbler {
    let canRumble = true
    let dual = true
    private var playing = false
    private let slot: () -> Int

    init(slot: @escaping () -> Int) { self.slot = slot }

    func rumble(_ parts: [PadRumblePlan.Part], ms: Int) {
        playing = ms > 0 && !parts.isEmpty
        BKLog.say("pads: [pretend] slot \(slot()) plays \(PadRumblePlan.describe(parts, ms: ms))")
    }

    func stop() {
        guard playing else { return }
        playing = false
        BKLog.say("pads: [pretend] slot \(slot()) stopped")
    }

    func prepare() {}

    func shutdown() {
        stop()
    }
}
#endif

/// The slot table, `pads.changed`, and the rumble commands. Announces `padRumble` on every iPhone and iPad: the
/// capability list is fixed when a page loads, and a controller switched on after that must still rumble; which pads
/// can rumble is each entry's `rumble` field.
final class Pads {
    static let cap = "padRumble"

    private struct Pad {
        /// What the page matches against its Gamepad `id` ("" when the controller has no vendor name).
        let name: String
        /// For the log.
        let label: String
        let family: String
        let rumbler: PadRumbler
    }

    private weak var bridge: BridgeHost?
    private var slots = SlotTable<String>()
    private let batteries = PadBatteries()
    private var pads: [String: Pad] = [:]
    private var observers: [NSObjectProtocol] = []

    private init(bridge: BridgeHost) { self.bridge = bridge }

    static func attach(to bridge: BridgeHost, pretend: String?) -> Pads {
        let p = Pads(bridge: bridge)
        p.batteries.onChange = { [weak p] in p?.sendTable() }
        bridge.addCaps([cap])
        bridge.onNotice("pad.rumble", cap: cap, perSecond: 30) { [weak p] a in p?.rumble(a) }
        bridge.onNotice("pad.stop", cap: cap) { [weak p] a in
            if let n = a.number("slot") {
                guard n == n.rounded(), n >= 0, n < Double(SlotTable<String>.size) else { return }
                p?.stop(slot: Int(n))
            } else {
                p?.stopAll(reason: "page")
            }
        }
        let nc = NotificationCenter.default
        p.observers.append(nc.addObserver(forName: .GCControllerDidConnect, object: nil, queue: .main) { [weak p] n in
            if let c = n.object as? GCController { p?.connected(c) }
        })
        p.observers.append(nc.addObserver(forName: .GCControllerDidDisconnect, object: nil, queue: .main) { [weak p] n in
            if let c = n.object as? GCController { p?.disconnected(key: Pads.key(c)) }
        })
        for c in GCController.controllers() { p.connected(c) }
        #if DEBUG
        if let family = pretend { p.addPretend(family: family) }
        bridge.onNotice("debug.fakePad") { [weak p] a in
            guard let p else { return }
            if a.bool("on") == false { p.disconnected(key: "pretend") } else { p.addPretend(family: a.string("family", max: 10) ?? "xb") }
        }
        #endif
        return p
    }

    deinit { observers.forEach(NotificationCenter.default.removeObserver) }

    private static func key(_ c: GCController) -> String { "\(ObjectIdentifier(c).hashValue)" }

    // MARK: the slot table

    private func connected(_ c: GCController) {
        // The pads WebKit offers the page as gamepads are the extended gamepads; the rest get no slot.
        guard c.extendedGamepad != nil else { return }
        #if targetEnvironment(simulator)
        // every Simulator has a pretend "Gamepad", which the game would take for a controller in somebody's hands
        if c.vendorName == "Gamepad" { return }
        #endif
        // WebKit names a pad "<vendorName> Extended Gamepad"; with no vendor name there is nothing the page could
        // match, so the name stays empty (the page then maps it only when it is the one pad) and the log says the
        // product category.
        add(key: Pads.key(c), name: c.vendorName ?? "", label: c.vendorName ?? c.productCategory,
            family: PadFamily.of(category: c.productCategory, vendor: c.vendorName), rumbler: ControllerRumbler(c), controller: c)
    }

    private func add(key: String, name: String, label: String, family: String, rumbler: PadRumbler, controller: GCController? = nil) {
        guard pads[key] == nil else { return }
        guard let slot = slots.add(key) else {
            BKLog.say("pads: \(label) connected, but all four slots are taken")
            return
        }
        batteries.watch(controller, slot: slot)
        pads[key] = Pad(name: name, label: label, family: family, rumbler: rumbler)
        rumbler.prepare()
        BKLog.say("pads: \(label) connected in slot \(slot) (\(family), \(rumbler.canRumble ? "rumble" : "no rumble"))")
        sendTable()
    }

    private func disconnected(key: String) {
        guard let pad = pads[key] else { return }
        pad.rumbler.shutdown()
        pads.removeValue(forKey: key)
        let slot = slots.remove(key) ?? -1
        batteries.watch(nil, slot: slot)
        BKLog.say("pads: \(pad.label) disconnected from slot \(slot)")
        sendTable()
    }

    #if DEBUG
    private func addPretend(family: String) {
        let names = ["xb": "Xbox Wireless Controller", "ps": "DualSense Wireless Controller", "nin": "Pro Controller",
                     "other": "Game Controller"]
        let f = names[family] == nil ? "other" : family
        let name = names[f] ?? "Game Controller"
        add(key: "pretend", name: name, label: name, family: f,
            rumbler: LogRumbler(slot: { [weak self] in self?.slots.slot(of: "pretend") ?? -1 }))
    }
    #endif

    /// `pads.changed` (3.6.11): every pad with a slot. Queued by the bridge until the page has said app.hello.
    private func sendTable() {
        let list: [[String: Any]] = slots.occupied.compactMap { entry in
            guard let p = pads[entry.id] else { return nil }
            var info: [String: Any] = ["slot": entry.slot, "name": p.name, "vendor": NSNull(), "product": NSNull(),
                                       "rumble": p.rumbler.canRumble, "family": p.family]
            if batteries.low.contains(entry.slot) { info["lowBattery"] = true }
            return info
        }
        bridge?.send(event: "pads.changed", data: ["pads": list])
        #if DEBUG
        let text = list.map { "\($0["slot"]!) \($0["name"]!) \($0["family"]!)\(($0["rumble"] as? Bool) == true ? " rumble" : "")" }
        BKLog.say("pads: pads.changed [\(text.joined(separator: "; "))]")
        #endif
    }

    // MARK: rumble

    private func rumble(_ a: [String: Any]) {
        guard let n = a.number("slot"), n == n.rounded(), n >= 0, n < Double(SlotTable<String>.size),
              let strong = a.number("strong"), let weak = a.number("weak"), let msRaw = a.number("ms") else { return }
        let slot = Int(n)
        guard let key = slots.id(at: slot), let pad = pads[key], pad.rumbler.canRumble else { return }
        let ms = Int(min(5000, max(0, msRaw)).rounded())
        if ms == 0 { return stop(slot: slot) }
        let parts = PadRumblePlan.parts(strong: strong, weak: weak, dual: pad.rumbler.dual)
        #if DEBUG
        BKLog.say(String(format: "pads: rumble slot %d strong %.2f weak %.2f %d ms -> ", slot,
                         HapticTable.clamp(strong), HapticTable.clamp(weak), ms) + PadRumblePlan.describe(parts, ms: ms))
        #endif
        pad.rumbler.rumble(parts, ms: ms)
    }

    func stop(slot: Int) {
        guard let key = slots.id(at: slot) else { return }
        pads[key]?.rumbler.stop()
    }

    /// The page asked, the app paused, or the page went away: every pad stops.
    func stopAll(reason: String) {
        guard !pads.isEmpty else { return }
        for (_, p) in pads { p.rumbler.stop() }
        #if DEBUG
        BKLog.say("pads: all stopped (\(reason))")
        #endif
    }

    /// The app went to the background: the pads stop and their engines too.
    func background() {
        for (_, p) in pads { p.rumbler.shutdown() }
    }

    /// A new page: nothing keeps rumbling for it, and it gets the table once it says hello.
    func pageChanged() {
        stopAll(reason: "page changed")
        sendTable()
    }
}
