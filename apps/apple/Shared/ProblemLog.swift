import Foundation
#if os(iOS)
import UIKit
import os
#endif

/// What went wrong outside the page, kept on disk until it has reached the server (docs/problems.md, "From the apps"): how
/// a page's process ended, every reload the app decided on, a start that failed, how the run before this one ended, and
/// what MetricKit brings (Diagnostics.swift).
///
/// The next page gets the list at its first line (BKShell.problems), sends it with the play statistics, and answers
/// `problems.taken`. What no page has taken after `patience`, because none came up, goes from here. The player's switch
/// for statistics holds: the page says `problems.sharing`, and while it is off nothing is kept and nothing is sent.
/// It also keeps a copy of the page's own trail (src/core/flight.js): WebKit writes localStorage to the disk a moment later,
/// so what is only there can be lost with the app. Everything on the main thread, but the writing.
final class ProblemLog {
    static let most = 20, patience: TimeInterval = 45

    private let file: URL, run: URL, trailFile: URL
    private let address: URL?
    /// What the app is, for a report that goes without a page.
    private let facts: () -> [String: Any]
    private let disk: DispatchQueue
    private(set) var sharing = true
    /// Stop any delayed device lookup when the player switches off statistics.
    var onSharingOff: (() -> Void)?
    /// The oldest first: { id, kind, at?, … }, plain JSON.
    private(set) var pending: [[String: Any]] = []
    /// The page's trail as it is now, and the one of a page that did not end as it should, which is for the next page.
    private var trail = ""
    private(set) var lastTrail: String?
    /// What BKShell carries of this has changed.
    var onChange: () -> Void = {}
    private var waiting: DispatchWorkItem?
    private var sending: URLSessionDataTask?
    private let allowed: () -> Bool
    /// The system's last word that memory is short.
    private var warnedAt: Date?
    #if os(iOS)
    let frames = FrameHistory()
    private var active = false
    #endif

    init(folder: URL, server: String, save: String? = nil, allowed: @escaping () -> Bool = { true },
         disk: DispatchQueue = DispatchQueue(label: "com.okgodoit.billionairekart.problems"), facts: @escaping () -> [String: Any]) {
        self.allowed = allowed
        self.disk = disk
        file = folder.appendingPathComponent("problems.json")
        run = folder.appendingPathComponent("run.json")
        trailFile = folder.appendingPathComponent("trail.txt")
        address = URL(string: server + "/api/problem")
        self.facts = facts
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if let saved = (try? Data(contentsOf: file)).flatMap({ try? JSONSerialization.jsonObject(with: $0) }) as? [String: Any] {
            sharing = saved["sharing"] as? Bool ?? true
            pending = saved["list"] as? [[String: Any]] ?? []
        }
        if let left = try? String(contentsOf: trailFile, encoding: .utf8), !left.isEmpty { lastTrail = left }
        // First upgrade from a version without the log: the save may already opt out. Check that before
        // the first launch can report anything, even if the game never loads.
        if let save, let object = (try? JSONSerialization.jsonObject(with: Data(save.utf8))) as? [String: Any],
           let settings = object["settings"] as? [String: Any], settings["statistics"] as? Bool == false {
            share(false)
        }
        if !allowed() { share(false) }
        lookBack()
        #if os(iOS)
        NotificationCenter.default.addObserver(forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self, self.sharing, self.allowed() else { return }
            self.warnedAt = Date()
            BKLog.say("memory: the system asks for some back; \(ProblemLog.memoryLeft().map(String.init) ?? "?") MB left for the app")
        }
        #endif
    }

    // MARK: the run before this one

    /// How the app stands, written down at each change: the next launch reads what the last one was.
    func state(_ state: String) {
        #if os(iOS)
        active = state == "active"
        if !active { frames.reset() }
        #endif
        guard sharing, allowed() else { return }
        let data = try? JSONSerialization.data(withJSONObject: ["state": state, "at": ProblemLog.ms(Date())])
        // A permission prompt or an app switch must never wait behind trail writes.
        disk.async { [run] in try? data?.write(to: run, options: .atomic) }
    }

    func finishWrites(in group: DispatchGroup) { disk.async(group: group) {} }
    func flush() { disk.sync {} }

    /// An app that was in use, and did not say that it was being put away, was ended: by a crash, or by the system (in the
    /// foreground that is memory), or the whole device went off. MetricKit may name it later. One that was off the screen was
    /// closed by the player or the system, as every app is.
    private func lookBack() {
        guard let last = (try? Data(contentsOf: run)).flatMap({ try? JSONSerialization.jsonObject(with: $0) }) as? [String: Any],
              let state = last["state"] as? String else { return }
        if state == "active" { note("page_ended", ["by": "app", "sure": "likely"], at: nil) }
        else if state != "ended" { note("page_ended", ["by": "app", "away": true], at: nil) }
    }

    // MARK: the list

    func note(_ kind: String, _ details: [String: Any] = [:], at: Date? = Date(), id: String = UUID().uuidString) {
        guard sharing, allowed(), !pending.contains(where: { $0["id"] as? String == id }) else { return }
        var p = details
        p["kind"] = kind
        p["id"] = id
        if let at { p["at"] = ProblemLog.ms(at) }
        if kind == "page_ended", let lastTrail {
            for (key, value) in ProblemLog.summary(lastTrail) { p[key] = value }
        }
        pending.append(p)
        if pending.count > ProblemLog.most { pending.removeFirst(pending.count - ProblemLog.most) }
        BKLog.say("problem: \(kind) \(details["message"] as? String ?? details["by"] as? String ?? "")")
        save()
        onChange()
        wait()
    }

    /// The page's process ended. `away`: off the screen, where the system takes memory back whenever it likes.
    func pageEnded(away: Bool, phase: String, screen: String?) {
        var p: [String: Any] = ["by": "web_process", "away": away, "phase": phase]
        p["screen"] = screen
        p["left_mb"] = ProblemLog.memoryLeft()   // the app's own allowance, not the page's: Apple tells nobody that one
        p["warned"] = warnedAt.map { Int(Date().timeIntervalSince($0)) }
        p["thermal"] = DeviceInfo.word(for: ProcessInfo.processInfo.thermalState)
        #if os(iOS)
        if !away { p.merge(frames.snapshot(at: frames.now)) { current, _ in current } }
        frames.reset()
        #endif
        if !trail.isEmpty { lastTrail = trail }
        note("page_ended", p)
    }

    private func keep(trail text: String) {
        guard (sharing && allowed()) || text.isEmpty else { return }
        trail = text
        disk.async { [trailFile] in try? Data(text.utf8).write(to: trailFile, options: .atomic) }
        if lastTrail != nil {
            lastTrail = nil
            onChange()
        }
    }

    func taken(_ ids: [String]) {
        let n = pending.count
        pending.removeAll { ids.contains($0["id"] as? String ?? "") }
        guard pending.count != n else { return }
        save()
        onChange()
    }

    func share(_ on: Bool) {
        if on && !allowed() { return }
        guard on != sharing || (!on && (!pending.isEmpty || lastTrail != nil)) else { return }
        sharing = on
        if !on {
            onSharingOff?()
            warnedAt = nil
            #if os(iOS)
            frames.reset()
            #endif
            pending = []
            keep(trail: "")
            disk.async { [run] in try? FileManager.default.removeItem(at: run) }
            waiting?.cancel()
            sending?.cancel()
        }
        save()
        if !on { flush() }   // persist the switch before a subsequent launch can read the last run
        onChange()
    }

    private func save() {
        let data = try? JSONSerialization.data(withJSONObject: ["sharing": sharing, "list": pending])
        disk.async { [file] in try? data?.write(to: file, options: .atomic) }
    }

    // MARK: without a page

    /// Give a page its time to take them; then they go from here.
    func wait() {
        waiting?.cancel()
        guard !pending.isEmpty else { return }
        let w = DispatchWorkItem { [weak self] in self?.send() }
        waiting = w
        DispatchQueue.main.asyncAfter(deadline: .now() + ProblemLog.patience, execute: w)
    }

    /// Remember the stage even if WebKit never comes back. Omit visitor IDs and link information.
    static func summary(_ text: String) -> [String: Any] {
        guard let t = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] else { return [:] }
        var d: [String: Any] = [:]
        for key in ["doing", "track", "step", "online", "mem", "most"] { d[key] = t[key] }
        d["build"] = (t["v"] as? [String: Any])?["build"]
        return d
    }

    /// A large stack must never block or lose other reports. Send one at a time, dropping it from disk only on success.
    func send() {
        guard sharing, allowed(), sending == nil, let address else { return }
        taken(pending.filter { $0["away"] as? Bool == true }.compactMap { $0["id"] as? String })
        guard var d = pending.first(where: { $0["kind"] as? String != "exits" }), let id = d.removeValue(forKey: "id") as? String else { return }
        let now = ProblemLog.ms(Date()), ended = d["kind"] as? String == "page_ended"
        if ended {
            d["sure"] = d["sure"] ?? "certain"
            d["doing"] = d["doing"] ?? "starting"
            d["kind"] = nil
        }
        let event: [String: Any] = ["id": id, "n": ended ? "crash" : d["kind"] as? String == "stall" ? "freeze" : "app_problem", "t": d["at"] ?? now, "p": d]
        var request = URLRequest(url: address)
        request.httpMethod = "POST"
        request.timeoutInterval = 15
        request.httpShouldHandleCookies = false
        request.setValue("text/plain", forHTTPHeaderField: "Content-Type")
        guard let body = try? JSONSerialization.data(withJSONObject: ["sent": now, "app": facts(), "list": [event]]) else { return }
        request.httpBody = body
        sending = URLSession.shared.dataTask(with: request) { [weak self] _, response, _ in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            DispatchQueue.main.async {
                guard let self else { return }
                self.sending = nil
                BKLog.say("problem: sent without a page (\(status))")
                if (200..<300).contains(status) {
                    self.taken([id])
                    self.send()
                }
            }
        }
        sending?.resume()
    }

    /// The page's words.
    func listen(on bridge: BridgeHost) {
        #if os(iOS)
        bridge.addCaps(["frameHistory"])
        bridge.onNotice("problems.sample", cap: "frameHistory", maxBytes: 1024, perSecond: 4) { [weak self] a in
            guard let self else { return }
            if a.bool("reset") == true { self.frames.reset(); return }
            guard self.active, self.sharing, self.allowed() else { return }
            let device = ProcessInfo.processInfo
            self.frames.receive(a, at: self.frames.now, left: Self.memoryLeft(),
                                thermal: DeviceInfo.word(for: device.thermalState), lowPower: device.isLowPowerModeEnabled)
            self.frames.watch()
        }
        frames.onStall = { [weak self, weak bridge] id, sample, recovered in
            guard let self, self.active, self.sharing, self.allowed() else { return }
            var report = sample
            report.merge(Self.summary(self.trail)) { current, _ in current }
            report["warned"] = self.warnedAt.map { Int(Date().timeIntervalSince($0)) }
            if recovered {
                if let index = self.pending.firstIndex(where: { $0["id"] as? String == id }) {
                    self.pending[index].merge(report) { _, latest in latest }
                    self.pending[index]["at"] = report["device_ms"]
                    self.save()
                    self.onChange()
                }
            } else {
                self.note("stall", report, id: id)
            }
            guard report["signal"] as? String != "silent" else { return }
            // The live page adds its trail and visit. If it never replies, send() uses the same ID.
            report["uid"] = id
            bridge?.send(event: "problems.stall", data: report)
        }
        #endif
        bridge.onNotice("problems.taken", cap: "problems") { [weak self] a in self?.taken((a["ids"] as? [Any] ?? []).prefix(64).compactMap { $0 as? String }) }
        bridge.onNotice("problems.trail", cap: "problems") { [weak self] a in if let text = a.string("text", max: 32_768) { self?.keep(trail: text) } }
        bridge.onNotice("problems.sharing", cap: "problems") { [weak self] a in if let on = a.bool("on") { self?.share(on) } }
    }

    // MARK: facts

    static func ms(_ d: Date) -> Int { Int(d.timeIntervalSince1970 * 1000) }

    /// What this process may still use before the system ends it, in MB; nil where the system does not say.
    static func memoryLeft() -> Int? {
        #if os(iOS) && !targetEnvironment(simulator)
        let left = os_proc_available_memory()
        return left > 0 ? left >> 20 : nil
        #else
        return nil
        #endif
    }
}
