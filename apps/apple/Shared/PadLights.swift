import Foundation
import GameController

/// A controller's lights say whose it is: the number lights show its player's number, and a light with colors (a
/// DualSense, a DualShock 4) takes the color the game gives that player. Capability `padLights`, notice
/// `pad.light { slot, player: 1...4 or null, color: "#rrggbb" or null }`, from src/platform/pad-lights.js. The slots are
/// those of `pads.changed`: connection order, lowest free number first (Pads.swift). The Mac app has no Pads.swift, because
/// WebKit rumbles a controller there itself, so on a Mac this file sends that table: call `pageChanged()` for a new page.
///
/// WebKit numbers the controllers by its own count when it first sees them. The page sends its word later than that, and
/// again for every controller that connects, so the player's number is the one that stays.
final class PadLights {
    static let cap = "padLights"

    struct Light: Equatable {
        let slot: Int
        let player: Int?
        let color: RGB?
    }
    struct RGB: Equatable { let r, g, b: Float }

    /// A notice's arguments, or nil when any of them is not what the contract says.
    static func read(_ a: [String: Any]) -> Light? {
        guard let s = whole(a["slot"]), (0...3).contains(s) else { return nil }
        guard let p = a["player"], !(p is NSNull) else { return Light(slot: s, player: nil, color: nil) }
        guard let player = whole(p), (1...4).contains(player) else { return nil }
        return Light(slot: s, player: player, color: (a["color"] as? String).flatMap(rgb))
    }
    private static func whole(_ v: Any?) -> Int? {
        guard let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(), let i = Int(exactly: n.doubleValue) else { return nil }
        return i
    }
    private static func rgb(_ text: String) -> RGB? {
        guard text.count == 7, text.hasPrefix("#"), let n = UInt32(text.dropFirst(), radix: 16) else { return nil }
        return RGB(r: Float(n >> 16 & 255) / 255, g: Float(n >> 8 & 255) / 255, b: Float(n & 255) / 255)
    }

    private weak var bridge: BridgeHost?
    private var pads: [GCController?] = [nil, nil, nil, nil]
    private var observers: [NSObjectProtocol] = []

    static func attach(to bridge: BridgeHost) -> PadLights {
        let lights = PadLights()
        lights.bridge = bridge
        bridge.addCaps([cap])
        bridge.onNotice("pad.light", cap: cap) { [weak lights] a in if let l = PadLights.read(a) { lights?.show(l) } }
        let nc = NotificationCenter.default
        lights.observers.append(nc.addObserver(forName: .GCControllerDidConnect, object: nil, queue: .main) { [weak lights] n in
            if let c = n.object as? GCController { lights?.came(c) }
        })
        lights.observers.append(nc.addObserver(forName: .GCControllerDidDisconnect, object: nil, queue: .main) { [weak lights] n in
            guard let lights, let c = n.object as? GCController, let i = lights.pads.firstIndex(where: { $0 === c }) else { return }
            lights.pads[i] = nil
            lights.sendTable()
        })
        GCController.controllers().forEach(lights.came)
        return lights
    }
    deinit { observers.forEach(NotificationCenter.default.removeObserver) }

    private func came(_ c: GCController) {
        // the same controllers as Pads.swift counts
        guard c.extendedGamepad != nil, !pads.contains(where: { $0 === c }) else { return }
        #if targetEnvironment(simulator)
        if c.vendorName == "Gamepad" { return }
        #endif
        guard let i = pads.firstIndex(where: { $0 == nil }) else { return }
        pads[i] = c
        sendTable()
    }

    /// A new page knows no controllers yet.
    func pageChanged() { sendTable() }

    private func sendTable() {
        #if os(macOS)
        // "other": the page goes by the controller's own name, as it always has on a Mac
        let list: [[String: Any]] = pads.enumerated().compactMap { i, c in
            c.map { ["slot": i, "name": $0.vendorName ?? "", "vendor": NSNull(), "product": NSNull(), "rumble": false, "family": "other"] }
        }
        bridge?.send(event: "pads.changed", data: ["pads": list])
        #endif
    }

    private func show(_ l: Light) {
        let c = pads[l.slot]
        c?.playerIndex = l.player.flatMap { GCControllerPlayerIndex(rawValue: $0 - 1) } ?? .indexUnset
        // nobody's controller is a dim white, so that it does not look like a player's
        let color = l.color ?? RGB(r: 0.12, g: 0.12, b: 0.12)
        c?.light?.color = GCColor(red: color.r, green: color.g, blue: color.b)
        #if DEBUG
        BKLog.say("pads: light slot \(l.slot) player \(l.player.map(String.init) ?? "none") color \(color.r) \(color.g) \(color.b)"
                  + (c == nil ? " (no controller there)" : c?.light == nil ? " (number only)" : ""))
        #endif
    }
}
