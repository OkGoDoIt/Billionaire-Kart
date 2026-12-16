import Foundation

/// The save on all of a player's devices, through iCloud's key-value store (docs/native/amendments-apple-system.md).
///
/// - Every device writes one key of its own, `save.<id>`, and reads everybody's. So two devices at once, one that was away for
///   weeks, and an old version of the app can never overwrite what another one earned. The page merges (src/platform/cloud.js)
///   and sends the result back as this device's new copy.
/// - The id is made up here and says nothing about the device. It stays out of backups: a new phone set up from the old
///   one's backup must not write in the old one's place. If it happens all the same, this device takes a new id.
/// - With no iCloud account, or iCloud switched off, the system keeps what is written here and nothing else changes. When an
///   account is added or changed, this device's copy goes to it and what is there comes here.
/// - iCloud holds 1 MB for an app. Copies of devices that are long gone make room, oldest first, once this device has
///   taken them in. A device that comes back after that writes its copy again.
/// - Used by the iPhone, iPad, and Mac apps through `attach`, and by the Apple TV app directly (Objective-C).
/// - Everything is called on the main thread.
@objc(BKCloudSave) final class CloudSave: NSObject {
    static let prefix = "save."
    /// The largest copy taken from the page, in bytes of UTF-8: its 200,000 characters at worst.
    static let maxBytes = 600_000
    static let keepOthers = 12, room = 900_000
    /// Writes wait this long for the next one.
    static let settle: TimeInterval = 2

    private let store: CloudStore
    private let idFile: CloudDeviceId
    private(set) var id: String
    /// Another device's copy arrived: for the page, if it runs.
    private let arrived: (String) -> Void
    /// This device's copy as the page last sent it, and whether it still has to be written.
    private var mine: String?
    private var write: DispatchWorkItem?
    /// The copies the page has been given, by key: only these may be thrown away.
    private var given: [String: String] = [:]

    init(store: CloudStore, idFile: CloudDeviceId, arrived: @escaping (String) -> Void) {
        self.store = store
        self.idFile = idFile
        self.arrived = arrived
        id = idFile.read()
        super.init()
        store.changed = { [weak self] change in self?.changed(change) }
        store.full = { [weak self] in self?.full() }
        store.start()
    }

    /// `folder`: one the app owns that lasts (on an Apple TV only Caches can be written; a lost id costs one old copy).
    @objc convenience init(folder: URL, arrived: @escaping (String) -> Void) {
        self.init(store: UbiquitousStore(), idFile: CloudDeviceId(folder: folder), arrived: arrived)
    }

    private var key: String { CloudSave.prefix + id }

    /// Every other device's copy. The page asks once, when it starts.
    @objc func others() -> [String] {
        let all = copies().filter { $0.key != key }
        for c in all { given[c.key] = c.text }
        if !all.isEmpty { BKLog.say("cloud: \(all.count) other copies, \(all.reduce(0) { $0 + $1.text.utf8.count }) bytes") }
        return all.map(\.text)
    }

    /// This device's copy, as the page has it now.
    @objc func set(_ text: String) {
        guard text.utf8.count <= CloudSave.maxBytes else { return BKLog.say("cloud: a copy of \(text.utf8.count) bytes is too large, not sent") }
        mine = text
        write?.cancel()
        let w = DispatchWorkItem { [weak self] in self?.put() }
        write = w
        DispatchQueue.main.asyncAfter(deadline: .now() + CloudSave.settle, execute: w)
    }

    /// Write what is waiting (the app is leaving the screen).
    @objc func flush() {
        guard write != nil else { return }
        put()
    }

    private struct Copy { let key: String, text: String, at: Double }

    private func copies() -> [Copy] {
        store.all().compactMap { key, value in
            guard key.hasPrefix(CloudSave.prefix), let d = value as? [String: Any], let text = d["v"] as? String, let at = d["at"] as? Double else { return nil }
            return Copy(key: key, text: text, at: at)
        }.sorted { $0.at > $1.at }
    }

    private func put() {
        write?.cancel()
        write = nil
        guard let mine else { return }
        let all = copies()
        if all.first(where: { $0.key == key })?.text != mine {
            store.set(key, ["v": mine, "at": Date().timeIntervalSince1970])
            BKLog.say("cloud: wrote this device's copy (\(mine.utf8.count) bytes)")
        }
        tidy(all.filter { $0.key != key }, keep: CloudSave.keepOthers, room: CloudSave.room - mine.utf8.count)
    }

    /// Throw away the oldest of the others' copies that this device has taken in: all but `keep`, and what does not fit in `room`.
    private func tidy(_ others: [Copy], keep: Int, room: Int) {
        var used = 0
        for (i, c) in others.enumerated() {
            used += c.text.utf8.count
            guard i >= keep || used > room, given[c.key] == c.text else { continue }
            BKLog.say("cloud: an old copy makes room")
            store.remove(c.key)
            given[c.key] = nil
        }
    }

    /// Other things in the same store that want to hear of changes.
    var alsoChanged: ((CloudChange) -> Void)?

    private func changed(_ change: CloudChange) {
        let all = copies()
        if case .keys(let keys) = change, keys.contains(key), let there = all.first(where: { $0.key == key }), there.text != mine {
            // another device writes here: a copy of this one, or this one from before it was set up again
            id = idFile.renew()
            BKLog.say("cloud: this device's place is taken, a new one")
        }
        for c in all where c.key != key && given[c.key] != c.text {
            given[c.key] = c.text
            arrived(c.text)
        }
        if mine != nil, !all.contains(where: { $0.key == key && $0.text == mine }) { put() }
        alsoChanged?(change)
    }

    /// iCloud is full, which only many old copies can make it: keep the three newest and write again.
    private func full() {
        BKLog.say("cloud: no more room")
        tidy(copies().filter { $0.key != key }, keep: 3, room: CloudSave.room)
    }
}

enum CloudChange: Equatable {
    case keys([String])
    /// The first sync, or no more room: anything may have changed.
    case everything
    case account
}

/// Where the copies are: iCloud, or a folder in a debug build (`-BKFakeCloud`).
protocol CloudStore: AnyObject {
    /// What changed from outside, on the main thread.
    var changed: ((CloudChange) -> Void)? { get set }
    /// The last write did not fit.
    var full: (() -> Void)? { get set }
    func start()
    func all() -> [String: Any]
    func set(_ key: String, _ value: [String: Any])
    func remove(_ key: String)
}

final class UbiquitousStore: CloudStore {
    private let store = NSUbiquitousKeyValueStore.default
    var changed: ((CloudChange) -> Void)?
    var full: (() -> Void)?

    func start() {
        NotificationCenter.default.addObserver(forName: NSUbiquitousKeyValueStore.didChangeExternallyNotification, object: store, queue: .main) { [weak self] n in
            let why = (n.userInfo?[NSUbiquitousKeyValueStoreChangeReasonKey] as? NSNumber)?.intValue
            let keys = n.userInfo?[NSUbiquitousKeyValueStoreChangedKeysKey] as? [String]
            BKLog.say("cloud: changed from outside (reason \(why.map(String.init) ?? "?"), \(keys?.count ?? 0) keys)")
            if why == NSUbiquitousKeyValueStoreQuotaViolationChange { self?.full?() }
            self?.changed?(why == NSUbiquitousKeyValueStoreAccountChange ? .account : why == NSUbiquitousKeyValueStoreServerChange ? .keys(keys ?? []) : .everything)
        }
        store.synchronize()   // asks for what is new; the answer is the notification
    }

    func all() -> [String: Any] { store.dictionaryRepresentation }
    func set(_ key: String, _ value: [String: Any]) { store.set(value, forKey: key) }
    func remove(_ key: String) { store.removeObject(forKey: key) }
}

#if DEBUG
/// `-BKFakeCloud <folder on the Mac>`: the copies are files there, so that two simulators, or a simulator and the Mac app, can
/// share a save with no iCloud account.
final class FolderStore: CloudStore {
    private let folder: URL
    private var seen: [String: Data] = [:]
    var changed: ((CloudChange) -> Void)?
    var full: (() -> Void)?

    init(folder: URL) { self.folder = folder }

    private func read() -> [String: Data] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        return names.reduce(into: [:]) { $0[$1] = try? Data(contentsOf: folder.appendingPathComponent($1)) }
    }

    func start() {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        seen = read()
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            guard let self else { return }
            let now = self.read(), keys = now.filter { self.seen[$0.key] != $0.value }.map(\.key)
            self.seen = now
            if !keys.isEmpty { self.changed?(.keys(keys)) }
        }
    }

    func all() -> [String: Any] { read().compactMapValues { try? JSONSerialization.jsonObject(with: $0) } }
    func set(_ key: String, _ value: [String: Any]) {
        let d = try? JSONSerialization.data(withJSONObject: value)
        seen[key] = d
        try? d?.write(to: folder.appendingPathComponent(key), options: .atomic)
    }
    func remove(_ key: String) {
        seen[key] = nil
        try? FileManager.default.removeItem(at: folder.appendingPathComponent(key))
    }
}
#endif

/// This device's id, in a file that no backup takes along.
struct CloudDeviceId {
    let file: URL

    init(folder: URL) { file = folder.appendingPathComponent("cloud-id") }

    func read() -> String {
        if let s = try? String(contentsOf: file, encoding: .utf8), s.range(of: #"^[0-9a-f]{12}\z"#, options: .regularExpression) != nil { return s }
        return renew()
    }

    func renew() -> String {
        let id = String(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(12))
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? Data(id.utf8).write(to: file, options: .atomic)
        var url = file, values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? url.setResourceValues(values)
        return id
    }
}
