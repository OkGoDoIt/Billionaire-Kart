import Foundation

/// Last six foreground samples, in memory only. All calls run on the main thread.
/// A stopped page cannot report its own silence. The app's clock can, and a late
/// main timer distinguishes an unresponsive app from an unresponsive page.
final class FrameHistory {
    typealias Facts = [String: Any]
    private let start = ContinuousClock.now
    private var samples: [(at: Int, facts: Facts)] = []
    private var lastTick: Int?
    private var mainDelay = 0
    private var reported = false
    private var timer: Timer?
    private var awaitingPage: String?
    var onStall: ((_ id: String, _ facts: Facts, _ recovered: Bool) -> Void)?
    var now: Int {
        let d = start.duration(to: .now).components
        return Int(d.seconds * 1000 + d.attoseconds / 1_000_000_000_000_000)
    }

    func reset() {
        timer?.invalidate()
        timer = nil
        samples.removeAll()
        lastTick = nil
        mainDelay = 0
        reported = false
        awaitingPage = nil
    }
    deinit { timer?.invalidate() }

    func watch() {
        guard timer == nil else { return }
        let t = Timer(timeInterval: 1, repeats: true) { [weak self] _ in
            guard let self else { return }
            self.tick(at: self.now)
        }
        t.tolerance = 0.1
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    private func delay(at t: Int) -> Int {
        max(mainDelay, t - (lastTick ?? t) - 1000)
    }

    func tick(at t: Int) {
        mainDelay = delay(at: t)
        lastTick = t
        // Wait for recovery first, so a stalled operation can report its duration.
        // If the page never replies, retain what was already known on the app side.
        guard let last = samples.last, t - last.at >= 10_000 else { return }
        alert("silent", t - last.at, at: t)
    }

    func receive(_ input: Facts, at t: Int, left: Int?, thermal: String?, lowPower: Bool) {
        guard let span = input.number("span"), (0...120_000).contains(span) else { return }
        let previous = samples.last?.at
        if lastTick == nil { lastTick = t }
        var row: Facts = ["main_ms": delay(at: t), "lowPower": lowPower]
        row["left_mb"] = left
        row["thermal"] = thermal
        for key in ["span", "frames", "gap", "idle", "work", "draw", "menu", "build_ms", "calls", "triangles", "textures", "geometries", "shaders", "width", "height"] {
            if let n = input.number(key), (0...100_000_000).contains(n) { row[key] = Int(n) }
        }
        if let scene = input.string("scene"), ["lost", "restoring", "loading", "demo", "race", "showroom", "menu"].contains(scene) { row["scene"] = scene }
        if let quality = input.string("quality"), ["low", "medium", "high", "ultra"].contains(quality) { row["quality"] = quality }
        samples.append((t, row))
        if samples.count > 6 { samples.removeFirst() }
        mainDelay = 0
        guard let previous else { return }
        let main = row["main_ms"] as? Int ?? 0
        let gap = max(row["idle"] as? Int ?? 0, row["gap"] as? Int ?? 0)
        let late = max(Int(span), t - previous) - 1000
        if main >= 3000 { alert("main", main, at: t) }
        else if late >= 5000 { alert("page", late, at: t) }
        else if gap >= 5000 { alert("frames", gap, at: t) }
        else { reported = false }
    }

    func snapshot(at t: Int) -> Facts {
        var facts: Facts = ["device_ms": ProblemLog.ms(Date())]
        facts["app_build"] = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String
        guard let last = samples.last else { return facts }
        facts["sample_age"] = t - last.at
        facts["main_ms"] = delay(at: t)
        facts["samples"] = samples.map { item -> Facts in
            var row = item.facts
            row["ago"] = t - item.at
            return row
        }
        return facts
    }

    private func alert(_ signal: String, _ ms: Int, at t: Int) {
        // Save silence immediately. If a page comes back, add its first measurement
        // to the same incident, including any work that finished during the gap.
        let recovered = awaitingPage != nil && signal != "silent"
        guard !reported || recovered else { return }
        reported = true
        let id = awaitingPage ?? UUID().uuidString
        awaitingPage = signal == "silent" ? id : nil
        var facts = snapshot(at: t)
        facts["signal"] = signal
        facts["ms"] = ms
        onStall?(id, facts, recovered)
    }
}
