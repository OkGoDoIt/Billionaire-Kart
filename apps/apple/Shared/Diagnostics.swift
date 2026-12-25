import Foundation
import MetricKit

/// What the system itself has recorded about this app, as MetricKit hands it over: a crash or a hang at the next launch, with
/// its stack, and once a day how often the app was ended and why, which is the only place that names the memory limit. It is
/// about the app's own process: the web content process, which runs the game, is WebKit's, and Apple reports on it to nobody.
/// TestFlight and App Store installs get these; the Simulator does not.
final class Diagnostics: NSObject, MXMetricManagerSubscriber {
    private let log: ProblemLog

    init(log: ProblemLog) {
        self.log = log
        super.init()
        MXMetricManager.shared.add(self)
        #if os(iOS)
        if #available(iOS 27.0, *) { watchMemory() }
        #endif
    }

    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        for p in payloads {
            for c in p.crashDiagnostics ?? [] {
                var context: [String: Any] = ["since": ProblemLog.ms(p.timeStampBegin)]
                let stack = Diagnostics.lines(c.callStackTree.jsonRepresentation(), context: &context)
                let words = [Diagnostics.name(type: c.exceptionType?.intValue, signal: c.signal?.intValue)]
                add("app_crash", at: p.timeStampEnd, message: words.compactMap { $0 }.joined(separator: ", "), stack: stack, meta: c.metaData, more: context)
            }
            for h in p.hangDiagnostics ?? [] {
                var context: [String: Any] = ["ms": Int(h.hangDuration.converted(to: .milliseconds).value),
                                              "since": ProblemLog.ms(p.timeStampBegin)]
                let stack = Diagnostics.lines(h.callStackTree.jsonRepresentation(), context: &context, hang: true)
                add("app_hang", at: p.timeStampEnd, message: "", stack: stack, meta: h.metaData, more: context)
            }
        }
    }

    #if os(iOS)
    func didReceive(_ payloads: [MXMetricPayload]) {
        for p in payloads {
            guard let exits = p.applicationExitMetrics else { continue }
            let f = exits.foregroundExitData, b = exits.backgroundExitData
            var d: [String: Any] = [
                "foreground": ["normal": f.cumulativeNormalAppExitCount, "memory": f.cumulativeMemoryResourceLimitExitCount, "access": f.cumulativeBadAccessExitCount,
                               "abnormal": f.cumulativeAbnormalExitCount, "instruction": f.cumulativeIllegalInstructionExitCount, "watchdog": f.cumulativeAppWatchdogExitCount],
                "background": ["normal": b.cumulativeNormalAppExitCount, "memory": b.cumulativeMemoryResourceLimitExitCount, "pressure": b.cumulativeMemoryPressureExitCount,
                               "cpu": b.cumulativeCPUResourceLimitExitCount, "watchdog": b.cumulativeAppWatchdogExitCount],
                "since": ProblemLog.ms(p.timeStampBegin),
            ]
            if let m = p.memoryMetrics { d["peak_mb"] = Int(m.peakMemoryUsage.converted(to: .mebibytes).value) }
            d["app_build"] = p.metaData?.applicationBuildVersion
            let id = "exits-\(ProblemLog.ms(p.timeStampEnd))"
            DispatchQueue.main.async { self.log.note("exits", d, at: p.timeStampEnd, id: id) }
        }
    }

    /// New in iOS 27, and only in its new form: where the app stood when it ran into its memory limit.
    @available(iOS 27.0, *)
    private func watchMemory() {
        let manager = MetricManager()
        Task.detached { [weak self] in
            for await report in manager.diagnosticReports {
                guard case .memoryException(let m) = report.result else { continue }
                var lines: [String] = []
                m.callStackTree.forEachFrame { f in if lines.count < 24 { lines.append("\(f.binaryName(from: m.callStackTree) ?? "?") +\(f.offsetIntoBinaryTextSegment ?? 0)") } }
                let found = lines
                self?.add("app_crash", at: report.timeRange.end, message: "over the memory limit", stack: found, build: report.environment.applicationBuildVersion, system: nil)
            }
        }
    }
    #endif

    private func add(_ kind: String, at: Date, message: String, stack: [String], meta: MXMetaData?, more: [String: Any] = [:]) {
        add(kind, at: at, message: message, stack: stack, build: meta?.applicationBuildVersion, system: meta?.osVersion, more: more)
    }

    private func add(_ kind: String, at: Date, message: String, stack: [String], build: String?, system: String?, more: [String: Any] = [:]) {
        var d = more
        d["until"] = ProblemLog.ms(at)
        if !message.isEmpty { d["message"] = message }
        d["stack"] = stack.joined(separator: "\n")
        // what tells two faults apart: the first frames of the app's own code, or of whatever was running
        let own = stack.filter { $0.hasPrefix("BillionaireKart ") || $0.hasPrefix("Billionaire Kart ") }
        d["top"] = (own.isEmpty ? stack : own).prefix(3).joined(separator: " < ")
        d["app_build"] = build   // the build that crashed, which an update may have replaced since
        d["app_system"] = system
        let id = "\(kind)-\(ProblemLog.ms(at))-\(stack.joined().utf8.reduce(5381) { ($0 << 5) &+ $0 &+ Int($1) }.magnitude % 100_000)"   // the same report handed over twice is one
        let all = d
        DispatchQueue.main.async { self.log.note(kind, all, at: at, id: id) }
    }

    static func lines(_ json: Data) -> [String] {
        var ignored: [String: Any] = [:]
        return lines(json, context: &ignored)
    }

    /// A sampled hang can be a tree across the entire process. Keep attribution explicit: the first stack is a fallback.
    /// A hang is the main thread's, and MetricKit has marked a worker instead (#704). `hang` prefers the thread that
    /// began in dyld, as only the main one does, and `main_thread` says that it was found.
    static func lines(_ json: Data, context: inout [String: Any], hang: Bool = false) -> [String] {
        guard var tree = (try? JSONSerialization.jsonObject(with: json)) as? [String: Any] else { return [] }
        if let inner = tree["callStackTree"] as? [String: Any] { tree = inner }
        let stacks = tree["callStacks"] as? [[String: Any]] ?? []
        context["stack_count"] = stacks.count
        context["per_thread"] = tree["callStackPerThread"] as? Bool
        let attributed = stacks.first { $0["threadAttributed"] as? Bool == true }
        context["attributed"] = attributed != nil
        let main = !hang ? nil : stacks.first { (($0["callStackRootFrames"] as? [[String: Any]])?.first?["binaryName"] as? String) == "dyld" }
        if hang { context["main_thread"] = main != nil }
        guard let stack = main ?? attributed ?? stacks.first else { return [] }
        var out: [String] = [], level = stack["callStackRootFrames"] as? [[String: Any]] ?? []
        var branches = 0
        func samples(_ frame: [String: Any]) -> Int { frame["sampleCount"] as? Int ?? 0 }
        while out.count < 24, let f = level.max(by: { samples($0) < samples($1) }) {
            if level.count > 1 { branches += 1 }
            // Match offsets against the dSYM for this app binary, even after an update.
            if let name = f["binaryName"] as? String, name == "BillionaireKart" || name == "Billionaire Kart",
               let uuid = f["binaryUUID"] as? String, let image = UUID(uuidString: uuid) {
                context["app_image"] = image.uuidString
            }
            out.append("\(f["binaryName"] as? String ?? "?") +\((f["offsetIntoBinaryTextSegment"] as? NSNumber)?.int64Value ?? 0)")
            level = f["subFrames"] as? [[String: Any]] ?? []
        }
        context["branch_points"] = branches
        return out
    }

    static func name(type: Int?, signal: Int?) -> String? {
        let types = [1: "EXC_BAD_ACCESS", 2: "EXC_BAD_INSTRUCTION", 3: "EXC_ARITHMETIC", 5: "EXC_SOFTWARE", 6: "EXC_BREAKPOINT", 10: "EXC_CRASH", 11: "EXC_RESOURCE", 12: "EXC_GUARD"]
        let signals = [4: "SIGILL", 5: "SIGTRAP", 6: "SIGABRT", 8: "SIGFPE", 9: "SIGKILL", 10: "SIGBUS", 11: "SIGSEGV"]
        let words = [type.map { types[$0] ?? "exception \($0)" }, signal.map { signals[$0] ?? "signal \($0)" }].compactMap { $0 }
        return words.isEmpty ? nil : words.joined(separator: " ")
    }
}
