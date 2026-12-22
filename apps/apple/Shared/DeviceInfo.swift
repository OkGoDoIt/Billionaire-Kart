import Foundation
import Network
#if os(macOS)
import AppKit
import Security
typealias DeviceScreen = NSScreen
#else
import UIKit
typealias DeviceScreen = UIScreen
#endif
#if os(iOS)
import CoreTelephony
#endif

/// What the game runs on, for its play statistics: the answer to `device.info`, and `device.changed` while something in
/// it changes (docs/native/amendments.md, "What the game runs on"). The Apple TV and Mac apps share this file.
///
/// Nothing here runs before a page first asks, so a player who turned statistics off costs nothing; the two exceptions
/// are the clock at the first load and a web process that ended. Every field is optional: what cannot be known is left
/// out, never guessed. No permission, no identifier of the device or of its owner (`account` is a random value of our own,
/// CloudPerson.swift), no name of the device or the carrier, and nothing on Apple's list
/// of APIs that need a reason (PrivacyInfo.xcprivacy): the start of the process is its entry in the process table.
@objc(BKDeviceInfo) final class DeviceInfo: NSObject {
    /// The network's first answer normally takes milliseconds; the page's answer never waits longer for it.
    private static let networkWait: TimeInterval = 0.5
    /// A longer launch is a clock that was set meanwhile, or a process the system started ahead of the player.
    private static let longestLaunch: TimeInterval = 60

    private let versions: GameVersions
    private let note: URL
    /// When the first page was asked to load (main thread).
    private var loadedAt: Date?

    /// Everything from here on is used on this queue only.
    private let queue: DispatchQueue
    private let changes: DeviceChanges
    private var network: NWPathMonitor?
    private var networkKnown = false
    private lazy var lastExit: [String: Any]? = takeNote()
    #if os(iOS)
    /// Made on a mobile network only: where there is no modem, asking for it can hang for seconds at a time.
    private var radio: CTTelephonyNetworkInfo?
    #endif
    private var account: String?
    /// What says which devices are one person's: asked on the main thread, with every answer.
    var askAccount: (() -> String?)?
    #if DEBUG
    private var offline = false
    #endif

    /// `folder`: where the end of a web process is noted for the next launch. `send` gets device.changed on the main thread.
    @objc init(versions: GameVersions, folder: URL, send: @escaping ([String: Any]) -> Void) {
        self.versions = versions
        note = folder.appendingPathComponent("last-exit.json")
        let queue = DispatchQueue(label: "com.okgodoit.billionairekart.device")
        self.queue = queue
        changes = DeviceChanges(send: { state in DispatchQueue.main.async { send(state) } },
                                later: { queue.asyncAfter(deadline: .now() + $0, execute: $1) })
    }

    // MARK: before anyone asks

    /// A page is asked to load: the first time ends the launch.
    @objc func loading() { if loadedAt == nil { loadedAt = Date() } }

    /// A new document: it hears of changes once it has asked.
    @objc func pageChanged() { queue.async { self.changes.page(nil) } }

    /// The web process ended while the player was looking. The page that is loaded next is told, and a launch that comes
    /// before any page has asked.
    @objc func webProcessEnded() {
        let now = Int(Date().timeIntervalSince1970 * 1000)
        queue.async {
            self.lastExit = ["reason": "web_process", "at": now]
            try? FileManager.default.createDirectory(at: self.note.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? JSONSerialization.data(withJSONObject: ["reason": "web_process", "at": now]).write(to: self.note, options: .atomic)
        }
    }

    func forgetExit() {
        queue.async {
            self.lastExit = nil
            self.account = nil
            self.changes.page(nil)
            try? FileManager.default.removeItem(at: self.note)
        }
    }

    private func takeNote() -> [String: Any]? {
        guard let data = try? Data(contentsOf: note) else { return nil }
        try? FileManager.default.removeItem(at: note)
        guard let n = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], n["reason"] as? String == "web_process",
              let at = n["at"] as? Int else { return nil }
        return ["reason": "web_process", "at": at]
    }

    // MARK: the answer

    /// On the main thread, and so is `reply`.
    @objc func answer(screen: DeviceScreen?, reply: @escaping ([String: Any]) -> Void) {
        var v: [String: Any] = ["maker": "Apple", "osVersion": DeviceInfo.systemVersion,
                                "memoryMb": Int(ProcessInfo.processInfo.physicalMemory >> 20),
                                "copy": versions.onKept ? "kept" : versions.running.downloaded ? "downloaded" : "shipped"]
        if let hz = screen?.maximumFramesPerSecond, hz > 0 { v["refreshHz"] = hz }
        if let checked = versions.checked { v["update"] = checked }
        let loadedAt = self.loadedAt, account = askAccount?()
        queue.async { [self] in
            self.account = account
            v["model"] = DeviceInfo.model()
            v["launchMs"] = DeviceInfo.launchMs(from: DeviceInfo.processStart(), to: loadedAt)
            v["lastExit"] = lastExit
            try? FileManager.default.removeItem(at: note)   // told
            v["installer"] = DeviceInfo.installer()
            #if arch(arm64)
            v["arch"] = "arm64"
            #elseif arch(x86_64)
            v["arch"] = "x64"
            #endif
            #if targetEnvironment(simulator)
            v["emulator"] = true
            #endif
            watch()
            if let path = network?.currentPath, networkKnown, path.status == .satisfied { v["dataSaver"] = path.isConstrained }
            let state = self.state()
            changes.page(state)
            let all = v.merging(state) { $1 }
            DispatchQueue.main.async { reply(all) }
        }
    }

    /// `account` arrived, changed, or is gone.
    func accountChanged(_ id: String?) {
        queue.async {
            self.account = id
            self.changes.saw(self.state())
        }
    }

    /// What can change while the game runs, as it is now. Without a network there is nothing to say of its kind.
    private func state() -> [String: Any] {
        let p = ProcessInfo.processInfo
        var s: [String: Any] = ["lowPower": p.isLowPowerModeEnabled]
        s["thermal"] = DeviceInfo.word(for: p.thermalState)
        // The page merges updates with the previous answer. An explicit null clears its old value.
        s["account"] = account ?? NSNull()
        guard networkKnown, let path = network?.currentPath else { return s }
        var up = path.status == .satisfied
        #if DEBUG
        if offline { up = false }
        #endif
        let kind = !up ? "none" : path.usesInterfaceType(.wifi) ? "wifi" : path.usesInterfaceType(.wiredEthernet) ? "wired"
            : path.usesInterfaceType(.cellular) ? "cellular" : "other"
        s["network"] = kind
        if up { s["metered"] = path.isExpensive }
        #if os(iOS)
        if kind == "cellular" {
            let radio = self.radio ?? CTTelephonyNetworkInfo()
            self.radio = radio
            s["cellular"] = DeviceInfo.generation(radio.dataServiceIdentifier.flatMap { radio.serviceCurrentRadioAccessTechnology?[$0] })
        }
        #endif
        return s
    }

    /// From the first request on.
    private func watch() {
        guard network == nil else { return }
        let monitor = NWPathMonitor(), first = DispatchSemaphore(value: 0)
        let look: () -> Void = { [weak self] in self?.queue.async { if let self { self.changes.saw(self.state()) } } }
        monitor.pathUpdateHandler = { [weak self] _ in
            first.signal()
            self?.queue.async { self?.networkKnown = true }
            look()
        }
        network = monitor
        monitor.start(queue: DispatchQueue(label: "com.okgodoit.billionairekart.device.network"))
        networkKnown = first.wait(timeout: .now() + DeviceInfo.networkWait) == .success
        var names: [NSNotification.Name] = [ProcessInfo.thermalStateDidChangeNotification, .NSProcessInfoPowerStateDidChange]
        #if os(iOS)
        names.append(.CTServiceRadioAccessTechnologyDidChange)
        #endif
        for name in names { NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { _ in look() } }
    }

    #if DEBUG
    /// The Simulator has only the Mac's own network: the debug switches that pretend it went away reach this too.
    @objc func pretend(online: Bool) {
        queue.async {
            self.offline = !online
            self.changes.saw(self.state())
        }
    }
    #endif

    // MARK: single facts

    /// What a report says that goes to the server without a page (ProblemLog): the same facts under the same names.
    static func facts(os: String, form: String, version: String, build: String) -> [String: Any] {
        var v: [String: Any] = ["os": os, "form": form, "version": version, "build": build, "maker": "Apple", "osVersion": systemVersion]
        v["model"] = model()
        #if STORE_EDITION
        v["edition"] = "store"
        #endif
        #if targetEnvironment(simulator)
        v["emulator"] = true
        #endif
        return v
    }

    private static var systemVersion: String {
        #if os(macOS)
        let v = ProcessInfo.processInfo.operatingSystemVersion
        return "\(v.majorVersion).\(v.minorVersion)" + (v.patchVersion > 0 ? ".\(v.patchVersion)" : "")
        #else
        return UIDevice.current.systemVersion
        #endif
    }

    /// "iPhone18,3" or "Mac17,9": the hardware, not the name the player gave it.
    private static func model() -> String? {
        #if targetEnvironment(simulator)
        return ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"]
        #else
        #if os(macOS)
        let name = "hw.model"   // on a Mac, hw.machine is the processor's kind
        #else
        let name = "hw.machine"
        #endif
        var size = 0
        guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 1 else { return nil }
        var text = [CChar](repeating: 0, count: size)
        guard sysctlbyname(name, &text, &size, nil, 0) == 0 else { return nil }
        return String(cString: text)
        #endif
    }

    /// When this process started, by the wall clock. Nil when the system started it ahead of the player (prewarming).
    private static func processStart() -> Date? {
        guard ProcessInfo.processInfo.environment["ActivePrewarm"] != "1" else { return nil }
        var info = kinfo_proc(), size = MemoryLayout<kinfo_proc>.stride
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&mib, UInt32(mib.count), &info, &size, nil, 0) == 0, size > 0 else { return nil }
        let t = info.kp_proc.p_un.__p_starttime
        return t.tv_sec > 0 ? Date(timeIntervalSince1970: Double(t.tv_sec) + Double(t.tv_usec) / 1e6) : nil
    }

    static func launchMs(from start: Date?, to loaded: Date?) -> Int? {
        guard let start, let loaded, case let s = loaded.timeIntervalSince(start), s >= 0, s < longestLaunch else { return nil }
        return Int((s * 1000).rounded())
    }

    static func word(for t: ProcessInfo.ThermalState) -> String? {
        switch t {
        case .nominal: return "nominal"
        case .fair: return "fair"
        case .serious: return "serious"
        case .critical: return "critical"
        @unknown default: return nil
        }
    }

    /// TestFlight, where BKShell.store says "appstore". On iOS its receipt is a sandbox one, and the app carries no profile,
    /// as a build installed from Xcode does. On the Mac Apple signs it with a certificate made for TestFlight.
    private static func installer() -> String? {
        #if os(iOS) && !targetEnvironment(simulator)
        if Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt",
           Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision") == nil { return "testflight" }
        #elseif os(macOS)
        if isTestFlight(Bundle.main.bundleURL) { return "testflight" }
        #endif
        return nil
    }

    #if os(macOS)
    static func isTestFlight(_ app: URL) -> Bool {
        var code: SecStaticCode?, rule: SecRequirement?
        guard SecStaticCodeCreateWithPath(app as CFURL, [], &code) == errSecSuccess, let code,
              SecRequirementCreateWithString("anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.25.1]" as CFString, [], &rule) == errSecSuccess
        else { return false }
        // who signed it, not every file of the game again
        return SecStaticCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSDoNotValidateExecutable | kSecCSDoNotValidateResources), rule) == errSecSuccess
    }
    #endif

    #if os(iOS)
    /// The generation of the data connection; nil for 2G, which the contract has no word for.
    static func generation(_ technology: String?) -> String? {
        switch technology {
        case CTRadioAccessTechnologyNR, CTRadioAccessTechnologyNRNSA: return "5g"
        case CTRadioAccessTechnologyLTE: return "lte"
        case CTRadioAccessTechnologyWCDMA, CTRadioAccessTechnologyHSDPA, CTRadioAccessTechnologyHSUPA, CTRadioAccessTechnologyeHRPD,
             CTRadioAccessTechnologyCDMAEVDORev0, CTRadioAccessTechnologyCDMAEVDORevA, CTRadioAccessTechnologyCDMAEVDORevB: return "3g"
        default: return nil
        }
    }
    #endif
}

/// When device.changed goes: only to a page that has asked, only when something changed, at most one a second, and the
/// last state always gets through. Pure, so the tests drive it; used on one queue.
final class DeviceChanges {
    static let gap: TimeInterval = 1

    private let send: ([String: Any]) -> Void
    private let later: (TimeInterval, @escaping () -> Void) -> Void
    private let now: () -> Date
    /// What the page knows; nil until it asks.
    private var told: NSDictionary?
    private var last: [String: Any] = [:]
    private var sentAt = Date.distantPast
    private var waiting = false

    init(send: @escaping ([String: Any]) -> Void, later: @escaping (TimeInterval, @escaping () -> Void) -> Void, now: @escaping () -> Date = { Date() }) {
        self.send = send
        self.later = later
        self.now = now
    }

    /// The page has asked and was told this; nil: a new page, which has not.
    func page(_ state: [String: Any]?) {
        // A delayed notification from the previous page must never replace a newer answer
        // (in particular, after the player has turned off statistics or changed accounts).
        last = state ?? [:]
        told = state.map { $0 as NSDictionary }
    }

    func saw(_ state: [String: Any]) {
        last = state
        guard !waiting, let told, !told.isEqual(to: state) else { return }
        let since = now().timeIntervalSince(sentAt)
        if since >= 0, since < DeviceChanges.gap {
            waiting = true
            return later(DeviceChanges.gap - since) { [weak self] in
                guard let self else { return }
                self.waiting = false
                self.saw(self.last)
            }
        }
        sentAt = now()
        page(state)
        send(state)
    }
}
