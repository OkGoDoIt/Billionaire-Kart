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
                let stack = Diagnostics.lines(c.callStackTree.jsonRepresentation())
                let words = [c.terminationReason, Diagnostics.name(type: c.exceptionType?.intValue, signal: c.signal?.intValue), c.virtualMemoryRegionInfo.map { String($0.prefix(120)) }]
                add("app_crash", at: p.timeStampEnd, message: words.compactMap { $0 }.joined(separator: ", "), stack: stack, meta: c.metaData)
            }
            for h in p.hangDiagnostics ?? [] {
                add("app_hang", at: p.timeStampEnd, message: "", stack: Diagnostics.lines(h.callStackTree.jsonRepresentation()), meta: h.metaData,
                    more: ["ms": Int(h.hangDuration.converted(to: .milliseconds).value)])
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
        if !message.isEmpty { d["message"] = message }
        d["stack"] = stack.joined(separator: "\n")
        // what tells two faults apart: the first frames of the app's own code, or of whatever was running
        let own = stack.filter { $0.hasPrefix("BillionaireKart ") || $0.hasPrefix("Billionaire Kart ") }
        d["top"] = (own.isEmpty ? stack : own).prefix(3).joined(separator: " < ")
        d["app_build"] = build   // the build that crashed, which an update may have replaced since
        d["app_system"] = system
        let id = "\(kind)-\(ProblemLog.ms(at))-\(abs(stack.joined().utf8.reduce(5381) { ($0 << 5) &+ $0 &+ Int($1) }) % 100_000)"   // the same report handed over twice is one
        let all = d
        DispatchQueue.main.async { self.log.note(kind, all, at: at, id: id) }
    }

    /// The thread that failed, as "binary +offset" lines from the innermost frame out, 24 at most. (Names come from the
    /// build's dSYM; Xcode's Organizer shows them.)
    static func lines(_ json: Data) -> [String] {
        guard var tree = (try? JSONSerialization.jsonObject(with: json)) as? [String: Any] else { return [] }
        if let inner = tree["callStackTree"] as? [String: Any] { tree = inner }
        let stacks = tree["callStacks"] as? [[String: Any]] ?? []
        guard let stack = stacks.first(where: { $0["threadAttributed"] as? Bool == true }) ?? stacks.first else { return [] }
        var out: [String] = [], level = stack["callStackRootFrames"] as? [[String: Any]] ?? []
        while let f = level.first, out.count < 24 {
            out.append("\(f["binaryName"] as? String ?? "?") +\((f["offsetIntoBinaryTextSegment"] as? NSNumber)?.int64Value ?? 0)")
            level = f["subFrames"] as? [[String: Any]] ?? []
        }
        return out
    }

    static func name(type: Int?, signal: Int?) -> String? {
        let types = [1: "EXC_BAD_ACCESS", 2: "EXC_BAD_INSTRUCTION", 3: "EXC_ARITHMETIC", 5: "EXC_SOFTWARE", 6: "EXC_BREAKPOINT", 10: "EXC_CRASH", 11: "EXC_RESOURCE", 12: "EXC_GUARD"]
        let signals = [4: "SIGILL", 5: "SIGTRAP", 6: "SIGABRT", 8: "SIGFPE", 9: "SIGKILL", 10: "SIGBUS", 11: "SIGSEGV"]
        let words = [type.map { types[$0] ?? "exception \($0)" }, signal.map { signals[$0] ?? "signal \($0)" }].compactMap { $0 }
        return words.isEmpty ? nil : words.joined(separator: " ")
    }
}
