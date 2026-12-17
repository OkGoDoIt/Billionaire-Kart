import Foundation

/// Automatic graphics can save power before frames start dropping. The page needs just these two values, even
/// with statistics off. It decides whether to draw less and when to restore the player's usual quality.
final class PlayPower {
    struct State: Equatable {
        let lowPower: Bool
        let thermal: ProcessInfo.ThermalState

        static func current() -> State {
            let p = ProcessInfo.processInfo
            return State(lowPower: p.isLowPowerModeEnabled, thermal: p.thermalState)
        }

        var data: BridgeHost.Args { ["lowPower": lowPower, "thermal": DeviceInfo.word(for: thermal) ?? "nominal"] }
    }

    private let notices: NotificationCenter
    private var observers: [NSObjectProtocol] = []
    private(set) var last: State

    init(bridge: BridgeHost, notices: NotificationCenter = .default, read: @escaping () -> State = State.current) {
        self.notices = notices
        last = read()
        bridge.addCaps(["power"])
        // A new page asks after installing its listener, so a reload or an early notification loses nothing.
        bridge.onRequest("device.now", cap: "power") { [weak self] _, reply in
            let now = read()
            self?.last = now
            reply(.success(now.data))
        }
        for name in [ProcessInfo.thermalStateDidChangeNotification, .NSProcessInfoPowerStateDidChange] {
            observers.append(notices.addObserver(forName: name, object: nil, queue: .main) { [weak self, weak bridge] _ in
                guard let self else { return }
                let state = read()
                guard state != self.last else { return }
                self.last = state
                bridge?.send(event: "device.power", data: state.data)
            })
        }
    }

    deinit { observers.forEach(notices.removeObserver) }
}
