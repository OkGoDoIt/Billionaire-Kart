import Foundation

/// The native copy of the game's save (bridge contract 3.6.1): a dumb string store, one file per key, shared by the
/// live and the bundled copy of the game. The shell never parses the values (except to read two settings for the
/// motion permission, see `GameViewController`).
///
/// - Writes are compare-and-set: `base` must equal the stored `at` if the key exists.
/// - Files hold `{"at":<ms>,"v":"<string>"}`, named after the key with `:` replaced by `~`, plus `.json`, written as
///   temp file, fsync, rename.
/// - A file that was read but does not parse counts as absent, and is renamed aside (`.<name>.unreadable-<ms>`) so a
///   later write cannot destroy it.
/// - A file, or the folder, that cannot be read (after a few short waits) stays where it is, and that key (for the
///   folder, every key) takes no writes this session: a failed read must never pass for an empty save. The next launch
///   reads it again. The desktop app does the same.
/// - Caps: 256 keys (a ghost takes one per track and engine class), 20 MB of values in total; a write that would pass
///   either is dropped.
/// - Everything is called on one thread (the main thread in the app); disk writes run in order on a private queue.
final class SaveStore {
    struct Entry: Equatable {
        let at: Int64
        let v: String
    }

    enum SetResult: Equatable {
        case written
        case conflict(Entry)      // refused: the shell's own value, to send back as store.changed {source:'conflict'}
        case invalid(String)      // bad key or stamp
        case overLimit(String)    // would pass 256 keys or 20 MB
        case unreadable           // the key's file (or the folder) is there but could not be read: no writes this session
    }

    static let maxKeys = 256
    static let maxBytes = 20 * 1024 * 1024
    static let mainKey = "billionaire-kart-v2"
    private static let keyRegex = try! NSRegularExpression(pattern: "^billionaire-kart-v2(:[A-Za-z0-9._:-]{1,120})?\\z")

    let directory: URL
    private(set) var entries: [String: Entry] = [:]
    private(set) var totalBytes = 0
    /// Keys whose file could not be read, and whether the folder itself could not be: no writes to them this session.
    private(set) var unreadable: Set<String> = []
    private(set) var allUnreadable = false
    private let io: DispatchQueue

    /// `Application Support/save/` (backed up with the device; not in UserDefaults).
    static func defaultDirectory() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("save", isDirectory: true)
    }

    init(directory: URL = SaveStore.defaultDirectory(), io: DispatchQueue = DispatchQueue(label: "com.okgodoit.billionairekart.save")) {
        self.io = io
        self.directory = directory
        load()
    }

    static func isValidKey(_ key: String) -> Bool {
        keyRegex.firstMatch(in: key, range: NSRange(key.startIndex..., in: key)) != nil
    }

    static func fileName(for key: String) -> String {
        key.replacingOccurrences(of: ":", with: "~") + ".json"
    }

    static func key(forFileName name: String) -> String? {
        guard name.hasSuffix(".json"), !name.hasPrefix(".") else { return nil }
        let key = String(name.dropLast(5)).replacingOccurrences(of: "~", with: ":")
        return isValidKey(key) ? key : nil
    }

    func get(_ key: String) -> Entry? { entries[key] }

    /// The online player's token, which the page keeps under a key of its own (`{"token":"…"}`); nil for none.
    var playerToken: String? {
        guard let text = entries[SaveStore.mainKey + ":player"]?.v, let o = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let t = o["token"] as? String, !t.isEmpty, t.utf8.count <= 1000 else { return nil }
        return t
    }

    /// Compare-and-set write (3.6.1). A key the shell does not hold is written whatever `base` says: there is nothing
    /// newer on this side to protect, and refusing would leave the page unable to ever mirror that key.
    @discardableResult
    func set(key: String, value: String, at: Int64, base: Int64) -> SetResult {
        guard SaveStore.isValidKey(key) else { return .invalid("key") }
        guard at > 0, base >= 0 else { return .invalid("stamp") }
        if allUnreadable || unreadable.contains(key) { return .unreadable }
        let old = entries[key]
        if let old, old.at != base { return .conflict(old) }
        let size = value.utf8.count
        if old == nil && entries.count >= SaveStore.maxKeys { return .overLimit("keys") }
        let newTotal = totalBytes - (old?.v.utf8.count ?? 0) + size
        if newTotal > SaveStore.maxBytes { return .overLimit("bytes") }
        let entry = Entry(at: at, v: value)
        entries[key] = entry
        totalBytes = newTotal
        let file = directory.appendingPathComponent(SaveStore.fileName(for: key))
        io.async { SaveStore.writeDurably(SaveStore.encode(entry), to: file) }
        return .written
    }

    /// A marker behind the writes already accepted, including the directory fsync.
    func finishWrites(in group: DispatchGroup) { io.async(group: group) {} }

    /// For tests and termination on the Mac.
    func flush() { io.sync {} }

    /// `{"<key>":{"v":"…","at":<ms>}}` for `BKShell.save`.
    func snapshot() -> [String: Any] {
        var out: [String: Any] = [:]
        for (k, e) in entries { out[k] = ["v": e.v, "at": e.at] }
        return out
    }

    // MARK: disk

    /// Waits before a failed read is tried again (a file can be held for a moment).
    private static let retryWaits: [TimeInterval] = [0.01, 0.05, 0.2]

    private func load() {
        let names: [String]
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            names = try SaveStore.retrying(directory.lastPathComponent + "/") {
                try FileManager.default.contentsOfDirectory(atPath: directory.path)
            }
        } catch {
            allUnreadable = true
            BKLog.say("save: the save folder cannot be read (\(SaveStore.describe(error))); nothing is written this session")
            return
        }
        var waits = SaveStore.retryWaits   // spent once: many unreadable files must not hold up the launch
        for name in names.sorted() {
            guard let key = SaveStore.key(forFileName: name) else { continue }
            let url = directory.appendingPathComponent(name)
            let data: Data
            do {
                data = try SaveStore.retrying(name, waits: waits) { try Data(contentsOf: url) }
            } catch {
                waits = []
                unreadable.insert(key)
                BKLog.say("save: \(name) cannot be read (\(SaveStore.describe(error))); left in place, and it takes no writes this session")
                continue
            }
            guard let entry = SaveStore.decode(data) else {
                // Counts as absent (3.6.1), so the next write replaces it whatever its base says: keep the file aside
                // first, so that write never destroys what may be the only copy of the player's progress.
                BKLog.say("save: \(name) does not parse (\(data.count) bytes)")
                if !setAside(url) { unreadable.insert(key) }
                continue
            }
            guard entries.count < SaveStore.maxKeys else { continue }
            entries[key] = entry
            totalBytes += entry.v.utf8.count
        }
        BKLog.say("save: loaded \(entries.count) keys, \(totalBytes) bytes from \(directory.lastPathComponent)/")
    }

    /// `fn()`, tried again after each of `waits` while it throws.
    private static func retrying<T>(_ what: String, waits: [TimeInterval] = retryWaits, _ fn: () throws -> T) throws -> T {
        for (i, wait) in waits.enumerated() {
            do { return try fn() } catch {
                BKLog.say("save: \(what) could not be read (\(describe(error))), try \(i + 1)")
                Thread.sleep(forTimeInterval: wait)
            }
        }
        return try fn()
    }

    private static func describe(_ error: Error) -> String {
        let e = error as NSError
        let posix = (e.userInfo[NSUnderlyingErrorKey] as? NSError).map { " errno \($0.code)" } ?? ""
        return "\(e.domain) \(e.code)\(posix)"
    }

    /// Renames a save file that does not parse to `.<name>.unreadable-<ms>`: hidden from `load()` (a leading
    /// dot is never a key), kept for recovery.
    private func setAside(_ url: URL) -> Bool {
        let ms = Int64(Date().timeIntervalSince1970 * 1000)
        let aside = directory.appendingPathComponent(".\(url.lastPathComponent).unreadable-\(ms)")
        if rename(url.path, aside.path) == 0 {
            BKLog.say("save: \(url.lastPathComponent) kept aside as \(aside.lastPathComponent); treated as absent")
            return true
        }
        BKLog.say("save: \(url.lastPathComponent) could not be kept aside (errno \(errno)); no writes this session")
        return false
    }

    static func encode(_ e: Entry) -> Data {
        (try? JSONSerialization.data(withJSONObject: ["at": e.at, "v": e.v], options: [.sortedKeys])) ?? Data()
    }

    static func decode(_ data: Data) -> Entry? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let v = obj["v"] as? String, let n = obj["at"] as? NSNumber else { return nil }
        let d = n.doubleValue
        guard CFGetTypeID(n) != CFBooleanGetTypeID(), d.isFinite, d > 0, d < 9.0e15, d == d.rounded() else { return nil }
        return Entry(at: Int64(d), v: v)
    }

    /// Temp file in the same folder, fsync, rename over the old file, fsync the folder.
    static func writeDurably(_ data: Data, to url: URL) {
        let dir = url.deletingLastPathComponent()
        let tmp = dir.appendingPathComponent(".\(url.lastPathComponent).\(UUID().uuidString).tmp")
        let fd = open(tmp.path, O_WRONLY | O_CREAT | O_TRUNC, 0o600)
        guard fd >= 0 else { BKLog.say("save: cannot create \(tmp.lastPathComponent) (errno \(errno))"); return }
        var ok = data.withUnsafeBytes { raw -> Bool in
            var off = 0
            while off < raw.count {
                let n = write(fd, raw.baseAddress!.advanced(by: off), raw.count - off)
                if n <= 0 { return false }
                off += n
            }
            return true
        }
        ok = ok && fsync(fd) == 0
        close(fd)
        guard ok, rename(tmp.path, url.path) == 0 else {
            BKLog.say("save: write of \(url.lastPathComponent) failed (errno \(errno))")
            unlink(tmp.path)
            return
        }
        let dfd = open(dir.path, O_RDONLY)
        if dfd >= 0 { fsync(dfd); close(dfd) }
    }
}
