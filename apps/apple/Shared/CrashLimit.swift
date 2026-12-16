import Foundation

/// Amendment 4: after the page's web content process ends, at most three reloads a minute, then the bundled copy once,
/// then no more reloads until the app comes back to the foreground or is launched again. Pure, so the tests drive it.
struct CrashLimit {
    enum Step: Equatable { case reload, bundled, stop }

    static let window: TimeInterval = 60
    static let reloadsPerWindow = 3

    /// Crashes within the last minute.
    private(set) var recent: [Date] = []
    /// The bundled copy was loaded because of crashes; the next crash stops, however long it held.
    private(set) var bundledTried = false
    /// Nothing reloads until `reset()` (the app back in the foreground).
    private(set) var stopped = false

    mutating func crashed(at now: Date) -> Step {
        recent = recent.filter { now.timeIntervalSince($0) < CrashLimit.window } + [now]
        if bundledTried || stopped {
            stopped = true
            return .stop
        }
        if recent.count > CrashLimit.reloadsPerWindow {
            bundledTried = true
            return .bundled
        }
        return .reload
    }

    mutating func reset() {
        recent = []
        bundledTried = false
        stopped = false
    }
}
