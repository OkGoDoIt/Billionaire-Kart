import Foundation
#if GAME_UPDATES
import CryptoKit
#endif

/// The copies of the game on this device: the one the app shipped with and, in a build that may update its game, at
/// most two downloaded ones (docs/native/offline-updates.md has the rules; `apps/desktop/versions.js` and
/// `GameVersions.kt` are the same thing for the other apps).
///
/// The build setting `BK_GAME_UPDATES` decides at compile time. Without it this file holds only the shipped copy:
/// nothing that downloads, checks, or switches a version is in the app.

/// One copy of the game.
@objc(BKGameVersion) final class GameVersion: NSObject {
    /// The commit it was built from; empty when the copy does not say.
    @objc let sha: String
    @objc let downloaded: Bool
    let at: Int
    let files: [String: GameFile]
    /// A downloaded version: where each of its files is, and the pictures and sounds an older one stands in for.
    let found: [String: URL]
    let missing: [String]

    init(sha: String = "", at: Int = 0, files: [String: GameFile] = [:], found: [String: URL]? = nil, missing: [String] = []) {
        self.sha = sha
        self.at = at
        self.files = files
        self.found = found ?? [:]
        self.missing = missing
        downloaded = found != nil
    }
}

struct GameFile: Equatable {
    let hash: String
    let size: Int
}

/// `bundle.json` as the site builder writes it, checked line by line.
struct GameManifest {
    static let maxBytes = 2 << 20, maxFiles = 5000, maxFileBytes = 20 << 20, maxTotalBytes = 300 << 20

    let sha: String
    let at: Int
    let contract: Int
    let race: String
    let files: [String: GameFile]

    init?(_ data: Data?) {
        func fits(_ s: String, _ pattern: String) -> Bool { s.range(of: "\\A(?:\(pattern))\\z", options: .regularExpression) != nil }
        guard let data, data.count <= GameManifest.maxBytes,
              let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], m["v"] as? Int == 1,
              let sha = m["sha"] as? String, fits(sha, "[0-9a-f]{40}"), let at = m["at"] as? Int, let contract = m["contract"] as? Int,
              let race = m["race"] as? String, fits(race, "[0-9a-f]{8,64}"), let list = m["files"] as? [String: [Any]],
              list.count <= GameManifest.maxFiles, list["index.html"] != nil else { return nil }
        var files: [String: GameFile] = [:], total = 0
        for (path, f) in list {
            guard path.utf8.count <= 200, fits(path, "[A-Za-z0-9_][A-Za-z0-9._-]*(?:/[A-Za-z0-9_][A-Za-z0-9._-]*)*"), f.count == 2,
                  let hash = f[0] as? String, fits(hash, "[0-9a-f]{64}"), let size = f[1] as? Int,
                  (0...GameManifest.maxFileBytes).contains(size) else { return nil }
            files[path] = GameFile(hash: hash, size: size)
            total += size
        }
        guard total <= GameManifest.maxTotalBytes else { return nil }
        self.sha = sha
        self.at = at
        self.contract = contract
        self.race = race
        self.files = files
    }
}

#if !GAME_UPDATES

@objc(BKGameVersions) final class GameVersions: NSObject {
    @objc let shipped: GameVersion
    @objc var running: GameVersion { shipped }
    @objc static let canUpdate = false

    @objc init(shipped root: URL, dir: URL, origin: String) {
        let m = GameManifest(try? Data(contentsOf: root.appendingPathComponent("bundle.json")))
        shipped = GameVersion(sha: m?.sha ?? "", at: m?.at ?? 0, files: m?.files ?? [:])
        try? FileManager.default.removeItem(at: dir)   // an earlier build of the app may have left one
    }

    @objc func pick() -> GameVersion { shipped }
    @objc func loading(_ v: GameVersion) {}
    @objc func booted(_ v: GameVersion) {}
    @objc func failed(_ v: GameVersion, why: String) {}
    @objc func stop() -> Bool { false }
    /// The file for a path of a downloaded version; nil means the shipped copy answers.
    @objc func downloadedFile(_ path: String) -> URL? { nil }
}

#else

@objc(BKGameVersions) final class GameVersions: NSObject {
    /// The newest bridge contract this app speaks.
    static let contract = 1
    static let meteredMaxBytes = 10 << 20
    static let launches = 2                // launches a new version gets to reach the title
    static let atOnce = 4, fileTries = 3
    @objc static let canUpdate = true

    private struct Kept: Codable, Equatable {
        var sha: String
        var tries = 0
        /// The site serves it although it is older than the app's own copy (a rollback, or Online needed it).
        var asked = false
    }
    private struct State: Codable {
        var v = 1
        var shipped: String
        var next: Kept?
        var good: Kept?
        var bad: [String] = []
    }
    struct Failure: LocalizedError {
        let errorDescription: String?
        init(_ s: String) { errorDescription = s }
    }

    @objc let shipped: GameVersion
    private let root: URL, dir: URL, origin: String
    private let enabled: Bool
    private let pathOfHash: [String: String]
    private var state: State
    private var job: Task<String, Never>?
    private let lock = NSLock()
    private var current: GameVersion
    /// The version the page is running. Pages ask for files on other threads.
    @objc var running: GameVersion {
        get { lock.withLock { current } }
        set { lock.withLock { current = newValue } }
    }
    /// The connection costs by the byte: a big update waits, unless a player does.
    @objc var metered = false
    /// How one file is fetched from the site (path and query, most bytes); the tests put a stand-in here.
    var fetch: (String, Int) async throws -> Data

    @objc init(shipped root: URL, dir: URL, origin: String) {
        self.root = root
        self.dir = dir
        self.origin = origin
        let m = GameManifest(try? Data(contentsOf: root.appendingPathComponent("bundle.json")))
        enabled = m != nil
        shipped = GameVersion(sha: m?.sha ?? "", at: m?.at ?? 0, files: m?.files ?? [:])
        pathOfHash = Dictionary((m?.files ?? [:]).map { ($1.hash, $0) }, uniquingKeysWith: { a, _ in a })
        current = shipped
        state = State(shipped: shipped.sha)
        fetch = { try await GameVersions.get(origin: origin, path: $0, max: $1) }
        super.init()
        guard let data = try? Data(contentsOf: dir.appendingPathComponent("state.json")),
              var s = try? JSONDecoder().decode(State.self, from: data), s.v == 1 else { return }
        if s.shipped != shipped.sha {   // the app itself was updated: its own copy, unless a download is newer still
            s.shipped = shipped.sha
            s.next?.asked = false
            s.good?.asked = false
            s.bad = []
            state = s
            save()
        } else {
            state = s
        }
    }

    // MARK: which version loads

    /// The version to load now. Anything that cannot be used is dropped on the way.
    @objc func pick() -> GameVersion {
        guard enabled else { return shipped }
        for which in [\State.next, \State.good] {
            guard let want = state[keyPath: which] else { continue }
            let v = want.tries < GameVersions.launches ? open(want.sha) : nil
            if let v, v.at > shipped.at || want.asked { return v }
            let spent = want.tries >= GameVersions.launches
            BKLog.say("versions: \(want.sha.prefix(7)) dropped (\(v != nil ? "the app came with a newer one" : spent ? "it never started" : "not complete"))")
            if spent { blame(want.sha) }
            state[keyPath: which] = nil
            save()
        }
        return shipped
    }

    /// A page is being loaded from this version.
    @objc func loading(_ v: GameVersion) {
        running = v
        if state.next?.sha == v.sha {
            state.next?.tries += 1
            save()
        }
    }

    /// It reached the title: the one to go back to from now on.
    @objc func booted(_ v: GameVersion) {
        guard let next = state.next, next.sha == v.sha else { return }
        state.good = Kept(sha: next.sha, asked: next.asked)
        state.next = nil
        save()
        clean()
    }

    /// It did not. Never again this commit.
    @objc func failed(_ v: GameVersion, why: String) {
        guard v.downloaded else { return }
        BKLog.say("versions: \(v.sha.prefix(7)) would not start (\(why))")
        blame(v.sha)
        if state.next?.sha == v.sha { state.next = nil }
        if state.good?.sha == v.sha { state.good = nil }
        save()
    }

    /// The file for a path of a downloaded version; nil means the shipped copy answers, or there is none.
    @objc func downloadedFile(_ path: String) -> URL? { running.found[path] }

    private func blame(_ sha: String) {
        if !state.bad.contains(sha) { state.bad = (state.bad + [sha]).suffix(5) }
    }

    private func file(_ name: String) -> URL { dir.appendingPathComponent(name) }

    /// Where a file with this content is, or nil.
    private func have(_ f: GameFile) -> URL? {
        if let p = pathOfHash[f.hash] { return root.appendingPathComponent(p) }
        let url = file("f/" + f.hash)
        let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue
        return size == f.size ? url : nil
    }

    /// A picture or sound that only changed may lag behind: its older self stands in until it arrives. Code never does.
    private func standIn(_ path: String) -> URL? {
        shipped.files[path] != nil && GameVersions.isMedia(path) ? root.appendingPathComponent(path) : nil
    }
    static func isMedia(_ path: String) -> Bool {
        ["webp", "png", "jpg", "jpeg", "mp3", "ogg", "wav"].contains((path as NSString).pathExtension.lowercased())
    }

    /// A downloaded version with every path resolved, or nil if something it cannot do without is gone.
    private func open(_ sha: String) -> GameVersion? {
        guard let m = GameManifest(try? Data(contentsOf: file(sha + ".json"))), m.sha == sha, m.contract <= GameVersions.contract else { return nil }
        var found: [String: URL] = [:], missing: [String] = []
        for (path, f) in m.files {
            if let url = have(f) { found[path] = url; continue }
            guard let old = standIn(path) else { return nil }
            found[path] = old
            missing.append(path)
        }
        return GameVersion(sha: m.sha, at: m.at, files: m.files, found: found, missing: missing)
    }

    // MARK: getting a newer one

    /// Bring the version the site serves onto the device. Answers on the main thread: "ready" (`pick()` now gives it),
    /// "current" (nothing to do), "failed", or "store" (only a new app can run it). `online`: a player is waiting to
    /// race, so any version the site serves will do, newer or older, and changed pictures may follow later. `progress`
    /// gets the bytes done and all of them, on the main thread.
    @objc func update(online: Bool, progress: @escaping (Int, Int) -> Void, done: @escaping (String) -> Void) {
        guard enabled else { return done(online ? "store" : "current") }
        if job != nil && !online { return done("current") }
        let before = job
        before?.cancel()                       // a quiet check gives way; what it fetched is kept
        let task = Task { @MainActor [self] () -> String in
            _ = await before?.value
            do { return try await bring(online: online, progress: progress) } catch {
                BKLog.say("versions: not updated: \(Task.isCancelled ? "stopped" : error.localizedDescription)")
                return "failed"
            }
        }
        job = task
        Task { @MainActor [self] in
            let result = await task.value
            if job == task { job = nil }
            done(result)
        }
    }

    /// A race began: nothing may compete with it. True if something was stopped.
    @objc func stop() -> Bool {
        guard let job else { return false }
        job.cancel()
        return true
    }
    @objc var isUpdating: Bool { job != nil }

    @MainActor private func bring(online: Bool, progress: @escaping (Int, Int) -> Void) async throws -> String {
        let run = running
        let live = String(decoding: try await fetch("version.txt", 100), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        guard live.range(of: #"\A[0-9a-f]{40}\z"#, options: .regularExpression) != nil else { throw Failure("the site did not answer with a version") }   // a sign-in page, an error page
        if live == run.sha && run.missing.isEmpty { return "current" }
        if live == state.next?.sha && open(live) != nil { return "ready" }
        if state.bad.contains(live) { throw Failure("\(live.prefix(7)) did not start on this device before") }
        let text = try await fetch("bundle.json", GameManifest.maxBytes)
        guard let m = GameManifest(text) else { throw Failure("the site did not answer with a list of files") }
        if m.contract > GameVersions.contract { return "store" }
        // by itself the app only moves forward, or back when the site went back from a version it got here
        if !online && m.sha != run.sha && m.at <= run.at && !run.downloaded { return "current" }

        func rank(_ path: String) -> Int { !GameVersions.isMedia(path) ? 0 : standIn(path) != nil ? 2 : 1 }
        var seen = Set<String>()
        let list = m.files.filter { have($1) == nil }.sorted { (rank($0.key), $0.key) < (rank($1.key), $1.key) }
            .filter { (!online || rank($0.key) < 2) && seen.insert($0.value.hash).inserted }
        let total = list.reduce(0) { $0 + $1.value.size }
        if !online && metered && total > GameVersions.meteredMaxBytes { throw Failure("\(total) bytes can wait for a connection that is not metered") }
        BKLog.say("versions: \(m.sha.prefix(7)) on the site, \(list.count) files, \(total) bytes to fetch")
        clean(coming: m)
        try FileManager.default.createDirectory(at: file("f"), withIntermediateDirectories: true)
        var folder = dir, values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? folder.setResourceValues(values)
        progress(0, total)
        let into = file("f"), fetch = self.fetch
        var bytes = 0
        try await withThrowingTaskGroup(of: Int.self) { group in
            var rest = list[...]
            func more() {
                guard let (path, f) = rest.popFirst() else { return }
                group.addTask { try await GameVersions.bring(path, f, into: into, fetch: fetch); return f.size }
            }
            for _ in 0..<GameVersions.atOnce { more() }
            while let n = try await group.next() {
                bytes += n
                progress(bytes, total)
                more()
            }
        }
        try Task.checkCancellation()
        if m.sha == run.sha {
            BKLog.say("versions: the rest of the pictures are here")
            return "current"
        }
        try text.write(to: file(m.sha + ".json"), options: .atomic)
        guard open(m.sha) != nil else { throw Failure("not complete after all") }
        state.next = Kept(sha: m.sha, asked: m.at <= shipped.at)
        save()                                 // the switch: from here on pick() gives the new version
        BKLog.say("versions: \(m.sha.prefix(7)) is ready")
        return "ready"
    }

    /// One file, checked, then in place under its hash; tried a few times, because connections drop.
    private static func bring(_ path: String, _ f: GameFile, into folder: URL, fetch: (String, Int) async throws -> Data) async throws {
        for n in 1... {
            do {
                let data = try await fetch("\(path)?v=\(f.hash.prefix(12))", f.size)
                guard data.count == f.size, SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() == f.hash else {
                    throw Failure("\(path) is not the file that was promised")
                }
                return try data.write(to: folder.appendingPathComponent(f.hash), options: .atomic)
            } catch {
                if Task.isCancelled || n >= fileTries || (error as? CocoaError)?.code == .fileWriteOutOfSpace { throw error }
                try await Task.sleep(nanoseconds: UInt64(n) * 500_000_000)
            }
        }
    }

    private static let session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        c.urlCache = nil
        c.httpCookieStorage = nil
        c.timeoutIntervalForRequest = 30
        c.timeoutIntervalForResource = 600
        c.waitsForConnectivity = false
        return URLSession(configuration: c, delegate: NoRedirects(), delegateQueue: nil)
    }()
    private final class NoRedirects: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    }
    /// One file from the site: 200, from the address asked for, and never more than `max` bytes in memory.
    private static func get(origin: String, path: String, max: Int) async throws -> Data {
        guard let url = URL(string: origin + "/" + path) else { throw Failure("bad address") }
        let (temp, response) = try await session.download(from: url)
        defer { try? FileManager.default.removeItem(at: temp) }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw Failure("\(path): HTTP \(status)") }
        let size = (try FileManager.default.attributesOfItem(atPath: temp.path)[.size] as? NSNumber)?.intValue ?? 0
        guard size <= max else { throw Failure("\(path) is too big") }
        return try Data(contentsOf: temp)
    }

    // MARK: the folder

    private func save() {
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try JSONEncoder().encode(state).write(to: file("state.json"), options: .atomic)
        } catch { BKLog.say("versions: state not written: \(error.localizedDescription)") }
    }

    /// Remove every file that no version worth keeping uses.
    private func clean(coming: GameManifest? = nil) {
        let fm = FileManager.default
        var names: Set<String> = ["state.json", "f"], hashes = Set((coming?.files ?? [:]).values.map(\.hash))
        for sha in [state.next?.sha, state.good?.sha, running.downloaded ? running.sha : nil].compactMap({ $0 }) {
            names.insert(sha + ".json")
            GameManifest(try? Data(contentsOf: file(sha + ".json")))?.files.values.forEach { hashes.insert($0.hash) }
        }
        for n in (try? fm.contentsOfDirectory(atPath: dir.path)) ?? [] where !names.contains(n) { try? fm.removeItem(at: file(n)) }
        for n in (try? fm.contentsOfDirectory(atPath: file("f").path)) ?? [] where !hashes.contains(n) { try? fm.removeItem(at: file("f/" + n)) }
    }
}
#endif
