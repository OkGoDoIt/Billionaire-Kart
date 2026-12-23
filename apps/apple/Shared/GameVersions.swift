import Foundation
#if GAME_UPDATES
import CryptoKit
#endif

/// The copies of the game on this device: the one the app shipped with and, in a build that may update its game, at
/// most two downloaded ones, and one that Online asked for because a store player is on it (a kept version: it runs while
/// the player is in Online, and no launch picks it) (docs/native/offline-updates.md has the rules; `apps/desktop/versions.js` and
/// `GameVersions.kt` are the same thing for the other apps).
///
/// The build setting `BK_GAME_UPDATES` decides at compile time. With NO this file holds only the shipped copy: nothing that
/// downloads, checks, or switches a version is in the app. YES follows the site. CONTENT and FIXES are for a store: such an
/// app stays the very copy that was reviewed, but for what a signed list corrects in it (LiveLimit.swift), and the way to the
/// site's own versions is not in it.

/// One copy of the game.
@objc(BKGameVersion) final class GameVersion: NSObject {
    /// The commit it was built from; empty when the copy does not say.
    @objc let sha: String
    @objc let downloaded: Bool
    let at: Int
    let race: String
    let files: [String: GameFile]
    /// A downloaded version: where each of its files is, and the pictures and sounds an older one stands in for.
    let found: [String: URL]
    let missing: [String]

    init(sha: String = "", at: Int = 0, race: String = "", files: [String: GameFile] = [:], found: [String: URL]? = nil, missing: [String] = []) {
        self.sha = sha
        self.at = at
        self.race = race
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
    /// "" for the game itself, else the name of the one with other words and pictures (tools/build-site.mjs).
    let edition: String
    let files: [String: GameFile]

    static func fits(_ s: String, _ pattern: String) -> Bool { s.range(of: "\\A(?:\(pattern))\\z", options: .regularExpression) != nil }
    // JSON booleans bridge to NSNumber and would otherwise pass as version 1 or a one-byte file.
    static func integer(_ value: Any?) -> Int? {
        guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
        return n as? Int
    }
    /// `["<sha256>", <bytes>]`
    static func file(_ f: [Any]) -> GameFile? {
        guard f.count == 2, let hash = f[0] as? String, fits(hash, "[0-9a-f]{64}"), let size = integer(f[1]), (0...maxFileBytes).contains(size) else { return nil }
        return GameFile(hash: hash, size: size)
    }

    init?(_ data: Data?) {
        let fits = GameManifest.fits, integer = GameManifest.integer
        guard let data, data.count <= GameManifest.maxBytes,
              let m = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], integer(m["v"]) == 1,
              let sha = m["sha"] as? String, fits(sha, "[0-9a-f]{40}"), let at = integer(m["at"]), let contract = integer(m["contract"]),
              let race = m["race"] as? String, fits(race, "[0-9a-f]{8,64}"), let edition = m["edition", default: ""] as? String, let list = m["files"] as? [String: [Any]],
              list.count <= GameManifest.maxFiles, list["index.html"] != nil else { return nil }
        var files: [String: GameFile] = [:], total = 0
        for (path, f) in list {
            guard path.utf8.count <= 200, fits(path, "[A-Za-z0-9_][A-Za-z0-9._-]*(?:/[A-Za-z0-9_][A-Za-z0-9._-]*)*"),
                  let file = GameManifest.file(f) else { return nil }
            files[path] = file
            total += file.size
        }
        guard total <= GameManifest.maxTotalBytes else { return nil }
        self.sha = sha
        self.at = at
        self.contract = contract
        self.race = race
        self.edition = edition
        self.files = files
    }
}

#if !GAME_UPDATES

@objc(BKGameVersions) final class GameVersions: NSObject {
    @objc let shipped: GameVersion
    @objc var running: GameVersion { shipped }
    @objc static let canUpdate = false
    @objc var checked: [String: Any]? { nil }
    @objc var commit: String { shipped.sha }

    @objc init(shipped root: URL, dir: URL, origin: String) {
        let m = GameManifest(try? Data(contentsOf: root.appendingPathComponent("bundle.json")))
        shipped = GameVersion(sha: m?.sha ?? "", at: m?.at ?? 0, race: m?.race ?? "", files: m?.files ?? [:])
        try? FileManager.default.removeItem(at: dir)   // an earlier build of the app may have left one
    }

    /// Only an app that updates can be on another version for a race online.
    @objc var onKept: Bool { false }
    @objc func pick() -> GameVersion { shipped }
    @objc func loading(_ v: GameVersion) {}
    @objc func left() {}
    @objc func booted(_ v: GameVersion) {}
    @objc func failed(_ v: GameVersion, why: String, broken: Bool) {}
    @objc func keptCrashing(_ v: GameVersion) {}
    @objc func stop() -> Bool { false }
    /// The file for a path of a downloaded version; nil means the shipped copy answers.
    @objc func downloadedFile(_ path: String) -> URL? { nil }
}

#else

@objc(BKGameVersions) final class GameVersions: NSObject {
    /// The newest bridge contract this app speaks.
    static let contract = 1
    #if LIVE_ONLY
    static let meteredMaxBytes = 1 << 20
    #else
    static let meteredMaxBytes = 10 << 20
    #endif
    static let launches = 2                // starts a version gets to reach the title
    static let laterFor: TimeInterval = 86_400   // one that used them up is left alone this long, unless a player asks for it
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
        var kept: Visit?
        var bad: [String] = []
        var later: Later?
        #if LIVE_ONLY
        /// The newest signed list ever accepted, for each copy that this app shipped with.
        var newest: [String: Newest]?
        #endif
    }
    #if LIVE_ONLY
    private struct Newest: Codable, Equatable {
        var sha: String
        var at: Int
    }
    #endif
    /// The last version kept for store builds that was here. `started`: it has reached its title.
    private struct Visit: Codable {
        var sha: String
        var race: String
        var started = false
    }
    /// The last one that used up its tries, and when.
    private struct Later: Codable {
        var sha: String
        var at: Date
    }
    struct Failure: LocalizedError {
        let errorDescription: String?
        /// The site has no such file.
        let notThere: Bool
        init(_ s: String, notThere: Bool = false) { (errorDescription, self.notThere) = (s, notThere) }
    }

    @objc let shipped: GameVersion
    private let root: URL, dir: URL, origin: String
    private let enabled: Bool
    private let edition: String
    private let pathOfHash: [String: String]
    private var state: State
    /// Versions that did not start since this launch: not again by themselves until the next one.
    private var benched: Set<String> = []
    private var job: Task<String, Never>?
    private let lock = NSLock()
    private var current: GameVersion
    /// A kept version that is ready, for `wanted()`, and the one that is running, if one is.
    private var coming: GameVersion?, visiting: GameVersion?
    @objc var onKept: Bool { visiting != nil }
    /// The version the page is running. Pages ask for files on other threads.
    @objc var running: GameVersion {
        get { lock.withLock { current } }
        set { lock.withLock { current = newValue } }
    }
    /// The connection costs by the byte: a big update waits, unless a player does.
    @objc var metered = false
    private var lastCheck: [String: Any]?
    /// What the last quiet check came to, for device.info: {result, at}. One that was stopped came to nothing. In a store app
    /// also {ran}: the live update that is running, which the page itself does not know of.
    @objc var checked: [String: Any]? {
        #if LIVE_ONLY
        if running.downloaded { return (lastCheck ?? [:]).merging(["ran": running.sha]) { $1 } }
        #endif
        return lastCheck
    }
    /// The commit whose code is running, as the server knows it. A live update corrects one, and is none of its own.
    @objc var commit: String {
        #if LIVE_ONLY
        shipped.sha
        #else
        running.sha
        #endif
    }
    #if LIVE_ONLY
    /// Whose signature counts; the tests put their own here.
    var key = LiveKey.pem
    #endif
    /// How one file is fetched from the site (path and query, most bytes); the tests put a stand-in here.
    var fetch: (String, Int) async throws -> Data
    /// The time of day; the tests put their own here.
    var now: () -> Date = { Date() }

    @objc init(shipped root: URL, dir: URL, origin: String) {
        self.root = root
        self.dir = dir
        self.origin = origin
        let m = GameManifest(try? Data(contentsOf: root.appendingPathComponent("bundle.json")))
        enabled = m != nil
        edition = m?.edition ?? ""
        shipped = GameVersion(sha: m?.sha ?? "", at: m?.at ?? 0, race: m?.race ?? "", files: m?.files ?? [:])
        pathOfHash = Dictionary((m?.files ?? [:]).map { ($1.hash, $0) }, uniquingKeysWith: { a, _ in a })
        current = shipped
        state = State(shipped: shipped.sha)
        fetch = { try await GameVersions.get(origin: origin, path: $0, max: $1) }
        super.init()
        guard let data = try? Data(contentsOf: dir.appendingPathComponent("state.json")),
              var s = try? JSONDecoder().decode(State.self, from: data), s.v == 1 else { return }
        if s.shipped != shipped.sha {   // the app itself was updated: its own copy, unless a download is newer still
            #if LIVE_ONLY
            state.newest = s.newest       // a live update is for one copy only: of no use to this one
            save()
            clean()
            #else
            s.shipped = shipped.sha
            s.next?.asked = false
            s.good?.asked = false
            s.bad = []
            s.later = nil
            state = s
            save()
            #endif
        } else {
            state = s
        }
    }

    // MARK: which version loads

    /// The version to load now: never a kept one. Anything that cannot be used is dropped on the way.
    @objc func pick() -> GameVersion { pick(from: [\.next, \.good]) }
    private func pick(from places: [WritableKeyPath<State, Kept?>]) -> GameVersion {
        guard enabled else { return shipped }
        for which in places {
            guard let want = state[keyPath: which], !benched.contains(want.sha) else { continue }
            let v = want.tries < GameVersions.launches ? open(want.sha) : nil
            if let v, v.at > shipped.at || want.asked { return v }
            let spent = want.tries >= GameVersions.launches
            BKLog.say("versions: \(want.sha.prefix(7)) dropped (\(v != nil ? "the app came with a newer one" : spent ? "it never started" : "not complete"))")
            if spent { state.later = Later(sha: want.sha, at: now()) }
            state[keyPath: which] = nil
            save()
        }
        return shipped
    }

    /// The version the page asked for: the kept one that is ready, else the usual one. That is also the way back from a
    /// kept one.
    @objc func wanted() -> GameVersion { coming ?? pick() }

    /// A page is being loaded from this version.
    @objc func loading(_ v: GameVersion) {
        if v === coming {
            visiting = v
            coming = nil
        } else if v !== visiting { visiting = nil }
        running = v
        if state.next?.sha == v.sha {
            state.next?.tries += 1
            save()
        }
    }

    /// The player left while it was loading: if it never comes back from there, that says nothing about the version.
    @objc func left() {
        guard let next = state.next, next.sha == running.sha, next.tries > 0 else { return }
        state.next?.tries -= 1
        save()
    }

    /// It reached the title: the one to go back to from now on.
    @objc func booted(_ v: GameVersion) {
        benched.remove(v.sha)
        if let kept = state.kept, kept.sha == v.sha, !kept.started {
            state.kept?.started = true
            save()
        }
        guard let next = state.next, next.sha == v.sha else {
            if let good = state.good, good.sha == v.sha, good.tries > 0 {
                state.good?.tries = 0
                save()
            }
            return
        }
        state.good = Kept(sha: next.sha, asked: next.asked)
        state.next = nil
        state.later = nil
        save()
        clean()
    }

    /// It did not, and the one before it loads instead. `broken`: the game's own code failed. Only that, in a version that
    /// has never started and with every file intact, rules the commit out for good. Anything else (a slow start, a lost
    /// process) may be this device's moment: it gets another try at the next launch, and after two in a row a day later,
    /// or whenever a player goes online.
    @objc func failed(_ v: GameVersion, why: String, broken: Bool) {
        if v === visiting { visiting = nil }
        guard v.downloaded else { return BKLog.say("versions: \(v.sha.prefix(7)), the copy the app came with, would not start (\(why))") }
        let good = state.good?.sha == v.sha, visit = state.kept?.sha == v.sha
        let proven = good || (visit && state.kept?.started == true), damaged = sweep(v), out = damaged == 0 && broken && !proven
        BKLog.say("versions: \(v.sha.prefix(7)) would not start (\(why)\(damaged > 0 ? "; \(damaged) damaged files removed" : ""))")
        if out {
            state.bad = (state.bad + [v.sha]).suffix(5)
        } else if damaged == 0 {
            benched.insert(v.sha)
            if good { state.good?.tries += 1 }
        }
        if visit && (out || damaged > 0) { state.kept = nil }   // else the player may try it again
        for which in [\State.next, \State.good] {
            guard let it = state[keyPath: which], it.sha == v.sha, out || damaged > 0 || it.tries >= GameVersions.launches else { continue }
            state[keyPath: which] = nil      // damaged: the next check fetches what is missing, and it is as new
            if !out && damaged == 0 { state.later = Later(sha: v.sha, at: now()) }
        }
        save()
    }

    /// It reached the title, and then its page kept crashing until the shipped copy took its place. No launch picks it again:
    /// like one that used up its tries it is left alone for a day, unless a player goes online. A newer one comes at once.
    @objc func keptCrashing(_ v: GameVersion) {
        guard v.downloaded else { return }
        let damaged = sweep(v)                 // then the next check fetches what is missing, and it is as new
        BKLog.say("versions: \(v.sha.prefix(7)) kept crashing\(damaged > 0 ? "; \(damaged) damaged files removed" : "")")
        if damaged == 0 {
            benched.insert(v.sha)
            state.later = Later(sha: v.sha, at: now())
        }
        for which in [\State.next, \State.good] where state[keyPath: which]?.sha == v.sha { state[keyPath: which] = nil }
        save()
    }

    /// Removes every downloaded file of this version that is not what it should be (worn storage, a write cut short);
    /// returns how many. Reading them all is worth it only once something has gone wrong.
    private func sweep(_ v: GameVersion) -> Int {
        Set(v.files.filter { v.found[$0.key] == file("f/" + $0.value.hash) }.map(\.value.hash)).filter { hash in
            let url = file("f/" + hash)
            if let data = try? Data(contentsOf: url), GameVersions.hash(data) == hash { return false }
            try? FileManager.default.removeItem(at: url)
            return true
        }.count
    }
    private static func hash(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }

    /// The file for a path of a downloaded version; nil means the shipped copy answers, or there is none.
    @objc func downloadedFile(_ path: String) -> URL? { running.found[path] }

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

    /// A downloaded version's list of files, or nil. (A signed list is checked again each time, by the rules of the app that reads it.)
    private func manifest(_ sha: String) -> GameManifest? {
        let data = try? Data(contentsOf: file(sha + ".json"))
        #if LIVE_ONLY
        return data.flatMap { try? GameManifest(live: $0, for: shipped, edition: edition, key: key) }
        #else
        return GameManifest(data)
        #endif
    }

    /// A downloaded version with every path resolved, or nil if something it cannot do without is gone.
    private func open(_ sha: String) -> GameVersion? {
        guard let m = manifest(sha), m.sha == sha, m.contract <= GameVersions.contract, m.edition == edition else { return nil }
        var found: [String: URL] = [:], missing: [String] = []
        for (path, f) in m.files {
            if let url = have(f) { found[path] = url; continue }
            guard let old = standIn(path) else { return nil }
            found[path] = old
            missing.append(path)
        }
        return GameVersion(sha: m.sha, at: m.at, race: m.race, files: m.files, found: found, missing: missing)
    }

    // MARK: getting a newer one

    /// Bring the version the site serves onto the device. Answers on the main thread: "ready" (`pick()` now gives it),
    /// "current" (nothing to do), "failed", or "store" (only a new app can run it). `online`: a player is waiting to
    /// race, so any version the site serves will do, newer or older, and changed pictures may follow later. `kept`: not the
    /// site's version but the one it keeps for store builds with this race version, for `wanted()` only. `progress`
    /// gets the bytes done and all of them, on the main thread.
    @objc func update(online: Bool, kept: String? = nil, progress: @escaping (Int, Int) -> Void, done: @escaping (String) -> Void) {
        guard enabled else { return done(online ? "store" : "current") }
        if job != nil && !online { return done("current") }
        let before = job
        before?.cancel()                       // a quiet check gives way; what it fetched is kept
        let task = Task { @MainActor [self] () -> String in
            _ = await before?.value
            do {
                #if !LIVE_ONLY
                if let kept { return try await bringKept(kept, progress: progress) }
                #endif
                return try await bring(online: online, progress: progress)
            } catch {
                BKLog.say("versions: not updated: \(Task.isCancelled ? "stopped" : error.localizedDescription)")
                return "failed"
            }
        }
        job = task
        Task { @MainActor [self] in
            let result = await task.value
            if job == task { job = nil }
            if !online && !task.isCancelled { lastCheck = ["result": result, "at": Int(now().timeIntervalSince1970 * 1000)] }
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

    #if LIVE_ONLY
    /// What the signed list for the very copy this app came with corrects in it (docs/native/live-updates.md). The newest list
    /// ever accepted is the one that counts: nobody can bring back an older one, and an empty one takes everything back.
    @MainActor private func bring(online: Bool, progress: @escaping (Int, Int) -> Void) async throws -> String {
        let text: Data
        do { text = try await fetch("live/store/\(shipped.sha).json", LiveLimit.maxListBytes) }
        catch let e as Failure where e.notThere { return "current" }
        let m = try GameManifest(live: text, for: shipped, edition: edition, key: key)
        let newest = state.newest?[shipped.sha] ?? Newest(sha: shipped.sha, at: shipped.at), this = Newest(sha: m.sha, at: m.at)
        guard m.at > newest.at || this == newest else { throw Failure("the list \(m.sha.prefix(7)) is older than \(newest.sha.prefix(7))") }
        let back = m.files == shipped.files
        if this != newest {
            BKLog.say("versions: the site has \(back ? "taken every live update back" : "the live update \(m.sha.prefix(7))")")
            state.newest = (state.newest ?? [:]).merging([shipped.sha: this]) { $1 }
            if state.next?.sha != m.sha { state.next = nil }   // only the newest may be what the next launch starts
            if back { (state.next, state.good) = (nil, nil) }
            save()
        }
        if back {
            clean()                            // without its list it cannot start again, even if the disk was too full for the state
            return running.downloaded ? "ready" : "current"
        }
        if m.sha == running.sha && running.missing.isEmpty { return "current" }
        if state.bad.contains(m.sha) { throw Failure("\(m.sha.prefix(7)) does not work on this device") }
        if putAside(m.sha) { return "current" }
        if m.sha == state.next?.sha && open(m.sha) != nil { return "ready" }
        return try await take(m, text, over: running, online: false, progress: progress)
    }
    #else
    @MainActor private func bring(online: Bool, progress: @escaping (Int, Int) -> Void) async throws -> String {
        if online { coming = nil }
        let live = String(decoding: try await fetch("version.txt", 100), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        guard live.range(of: #"\A[0-9a-f]{40}\z"#, options: .regularExpression) != nil else { throw Failure("the site did not answer with a version") }   // a sign-in page, an error page
        let away = onKept && !(online && live == running.sha)
        let has = away ? pick(from: [\.good]) : running          // on a kept version, the usual one is what may be behind
        if live == has.sha { withdraw(live, has) }
        var run = away ? pick() : has
        if away && online && live == run.sha { return "ready" }   // it never left the device
        if live == run.sha && run.missing.isEmpty { return "current" }
        if state.bad.contains(live) {
            withdraw(live, has)
            throw Failure("\(live.prefix(7)) does not work on this device")
        }
        if !online, putAside(live) {
            withdraw(live, has)
            return "current"
        }
        if live == state.next?.sha && !benched.contains(live) && open(live) != nil { return "ready" }
        let text = try await fetch("bundle.json", GameManifest.maxBytes)
        guard let m = GameManifest(text) else { throw Failure("the site did not answer with a list of files") }
        // All checks above concern version.txt. A deploy between the two requests must not
        // replace that version with one that already failed on this device.
        guard m.sha == live else { throw Failure("the site changed during the update") }
        try sameEdition(m)
        withdraw(live, has, at: m.at)
        if away { run = pick() }
        if m.contract > GameVersions.contract { return "store" }
        // by itself the app only moves forward, or back when the site went back from a version it got here
        if !online && m.sha != run.sha && m.at <= run.at && !run.downloaded { return "current" }
        return try await take(m, text, over: run, online: online, progress: progress)
    }

    /// The site serves `live`, from the time `at` once that is known, and the player has `has`. The version that waits for the
    /// next launch may start only if it is that one or a step on the way to it. Otherwise the site went back from it, and it is
    /// dropped. So is the one to go back to, once the site serves the very copy the app came with and that is running.
    private func withdraw(_ live: String, _ has: GameVersion, at: Int = 0) {
        func drop(_ which: WritableKeyPath<State, Kept?>) {
            BKLog.say("versions: \(state[keyPath: which]?.sha.prefix(7) ?? "") dropped (the site serves \(live.prefix(7)))")
            state[keyPath: which] = nil
            save()
        }
        if let next = state.next, next.sha != live {
            let from = manifest(next.sha)?.at ?? 0
            if !(has.at < from && from < at) { drop(\.next) }
        }
        if let good = state.good, good.sha != live, has === shipped, live == has.sha { drop(\.good) }
    }

    /// Another edition has other names and pictures: an app never leaves the one it came with, whatever its address serves.
    private func sameEdition(_ m: GameManifest) throws {
        if m.edition != edition { throw Failure("the site has another edition of the game (\(m.edition.isEmpty ? "the original" : m.edition))") }
    }

    /// The version that the site keeps for store builds with this race version. It stands beside the usual ones and replaces
    /// none of them, so the way back needs no download. The last one stays on the device for the next time.
    @MainActor private func bringKept(_ race: String, progress: @escaping (Int, Int) -> Void) async throws -> String {
        coming = nil
        if running.race == race { return "current" }
        if pick().race == race { return "ready" }                // an update that has not loaded yet
        if let here = shipped.race == race ? shipped : state.kept.flatMap({ $0.race == race ? open($0.sha) : nil }), here.race == race {
            coming = here
            BKLog.say("versions: \(here.sha.prefix(7)), kept for store builds, is here already")
            return "ready"
        }
        let folder = "v/\(race)/", text = try await fetch(folder + "bundle.json", GameManifest.maxBytes)
        guard let m = GameManifest(text), m.race == race else { throw Failure("the site does not keep that version") }
        try sameEdition(m)
        if state.bad.contains(m.sha) { throw Failure("\(m.sha.prefix(7)) does not work on this device") }
        if m.contract > GameVersions.contract { return "store" }
        state.kept = nil                       // one at a time
        try await bringFiles(of: m, from: folder, online: true, progress: progress)
        try text.write(to: file(m.sha + ".json"), options: .atomic)
        guard let got = open(m.sha) else { throw Failure("not complete after all") }
        state.kept = Visit(sha: m.sha, race: race)
        save()
        coming = got
        BKLog.say("versions: \(m.sha.prefix(7)), kept for store builds, is ready")
        return "ready"
    }

    #endif

    /// It did not start here, and is not tried again by itself for now.
    private func putAside(_ sha: String) -> Bool {
        guard benched.contains(sha) || state.later.map({ $0.sha == sha && abs(now().timeIntervalSince($0.at)) < GameVersions.laterFor }) == true else { return false }
        BKLog.say("versions: \(sha.prefix(7)) did not start here; not again yet")
        return true
    }

    /// Get every file of `m`, whose list is `text`, and make it the version that loads next. `run` is the one it follows.
    @MainActor private func take(_ m: GameManifest, _ text: Data, over run: GameVersion, online: Bool, progress: @escaping (Int, Int) -> Void) async throws -> String {
        try await bringFiles(of: m, online: online, progress: progress)
        if m.sha == run.sha {
            BKLog.say("versions: the rest of the pictures are here")
            return "current"
        }
        try text.write(to: file(m.sha + ".json"), options: .atomic)
        guard open(m.sha) != nil else { throw Failure("not complete after all") }
        state.next = Kept(sha: m.sha, asked: m.at <= shipped.at)
        benched.remove(m.sha)                  // only a player going online gets here with one of those
        save()                                 // the switch: from here on pick() gives the new version
        BKLog.say("versions: \(m.sha.prefix(7)) is ready")
        return "ready"
    }

    /// Fetch every file of `m` that is not here yet from the site's `folder`.
    @MainActor private func bringFiles(of m: GameManifest, from folder: String = "", online: Bool, progress: @escaping (Int, Int) -> Void) async throws {
        func rank(_ path: String) -> Int { !GameVersions.isMedia(path) ? 0 : standIn(path) != nil ? 2 : 1 }
        var seen = Set<String>()
        let list = m.files.filter { have($1) == nil }.sorted { (rank($0.key), $0.key) < (rank($1.key), $1.key) }
            .filter { (!online || rank($0.key) < 2) && seen.insert($0.value.hash).inserted }
        let total = list.reduce(0) { $0 + $1.value.size }
        if !online && metered && total > GameVersions.meteredMaxBytes { throw Failure("\(total) bytes can wait for a connection that is not metered") }
        BKLog.say("versions: \(m.sha.prefix(7)) on the site, \(list.count) files, \(total) bytes to fetch")
        clean(coming: m)
        try FileManager.default.createDirectory(at: file("f"), withIntermediateDirectories: true)
        var home = dir, values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? home.setResourceValues(values)
        progress(0, total)
        let into = file("f"), fetch = self.fetch
        var bytes = 0
        try await withThrowingTaskGroup(of: Int.self) { group in
            var rest = list[...]
            func more() {
                guard let (path, f) = rest.popFirst() else { return }
                #if LIVE_ONLY
                let address = "live/store/f/\(f.hash)"
                #else
                let address = "\(folder)\(path)?v=\(f.hash.prefix(12))"
                #endif
                group.addTask { try await GameVersions.bring(address, f, into: into, fetch: fetch); return f.size }
            }
            for _ in 0..<GameVersions.atOnce { more() }
            while let n = try await group.next() {
                bytes += n
                progress(bytes, total)
                more()
            }
        }
        try Task.checkCancellation()
    }

    /// What `update.get` names: "" for the version the site serves now, the race version of a kept one, or nil when it is
    /// neither (then nothing is fetched).
    @objc static func keptRace(_ args: [String: Any]) -> String? {
        if args["race"] == nil && args["at"] == nil { return "" }
        guard let race = args["race"] as? String, race.range(of: #"\A[0-9a-f]{8,64}\z"#, options: .regularExpression) != nil,
              args["at"] as? String == "/v/\(race)/" else { return nil }
        return race
    }

    /// One file, checked, then in place under its hash; tried a few times, because connections drop.
    private static func bring(_ address: String, _ f: GameFile, into folder: URL, fetch: (String, Int) async throws -> Data) async throws {
        for n in 1... {
            do {
                let data = try await fetch(address, f.size)
                guard data.count == f.size, GameVersions.hash(data) == f.hash else {
                    throw Failure("\(address) is not the file that was promised")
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
        guard status == 200 else { throw Failure("\(path): HTTP \(status)", notThere: status == 404) }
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
        var names: Set<String> = ["state.json", "f"], hashes = Set((coming?.files ?? [:]).values.map(\.hash) + running.files.values.map(\.hash))
        for sha in [state.next?.sha, state.good?.sha, state.kept?.sha].compactMap({ $0 }) {
            names.insert(sha + ".json")
            manifest(sha)?.files.values.forEach { hashes.insert($0.hash) }
        }
        for n in (try? fm.contentsOfDirectory(atPath: dir.path)) ?? [] where !names.contains(n) { try? fm.removeItem(at: file(n)) }
        for n in (try? fm.contentsOfDirectory(atPath: file("f").path)) ?? [] where !hashes.contains(n) { try? fm.removeItem(at: file("f/" + n)) }
    }
}
#endif
