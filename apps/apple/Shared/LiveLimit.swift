#if LIVE_ONLY
import CryptoKit
import Foundation

/// What an app from a store takes from the signed list of live files, and what it refuses (docs/native/live-updates.md). These
/// rules are part of the app that the store looked at, so nothing the server says can widen them. The publisher keeps to the
/// same ones (tools/live-limit.mjs), and tools/live-limit.cases.json is the table that the tests of both read.
enum LiveLimit {
    static let maxListBytes = 256 << 10
    /// Scripts and style sheets in one list, together. More than that is a new version for the store.
    static let maxScripts = 25
    /// Never by a list, in any app: the pages, other people's code, what talks to the phone, what the store looked at closely,
    /// and what holds a player's progress and choices.
    private static let never = ["vendor/", "pad/", "src/platform/", "src/content/", "src/core/save.js", "src/core/tally.js",
                                "src/core/erase.js", "src/core/edition.js", "offline-shell.js"]

    static func allows(_ path: String) -> Bool {
        if never.contains(where: { path == $0 || $0.hasSuffix("/") && path.hasPrefix($0) }) { return false }
        #if LIVE_FIXES
        if isScript(path) { return true }
        #endif
        return path == "i18n/live.json" || path.range(of: #"\.(webp|png|jpe?g|mp3|ogg|wav)\z"#, options: .regularExpression) != nil
    }
    static func isScript(_ path: String) -> Bool { path.hasSuffix(".js") || path.hasSuffix(".css") }
}

extension GameManifest {
    /// The copy the app shipped with, as a signed list corrects it: the first line is the signature of everything after it. What
    /// the list does not name stays the app's own file. Throws why it is refused.
    init(live data: Data, for app: GameVersion, edition: String, key: String) throws {
        func refuse(_ why: String) -> GameVersions.Failure { GameVersions.Failure("the list for this app is refused: \(why)") }
        guard data.count <= LiveLimit.maxListBytes, let end = data.firstIndex(of: 10) else { throw refuse("not a signed list") }
        let text = Data(data[data.index(after: end)...])
        guard let signature = Data(base64Encoded: data[..<end]).flatMap({ try? P256.Signing.ECDSASignature(derRepresentation: $0) }),
              try P256.Signing.PublicKey(pemRepresentation: key).isValidSignature(signature, for: text) else { throw refuse("not our signature") }
        guard let list = (try? JSONSerialization.jsonObject(with: text)) as? [String: Any], GameManifest.integer(list["v"]) == 1 else { throw refuse("another form of list") }
        guard list["build"] as? String == app.sha else { throw refuse("for another build") }
        guard !edition.isEmpty, list["edition"] as? String == edition else { throw refuse("another edition") }
        guard list["race"] as? String == app.race else { throw refuse("another race version") }
        guard let sha = list["sha"] as? String, GameManifest.fits(sha, "[0-9a-f]{40}"), let at = GameManifest.integer(list["at"]), at > 0 else { throw refuse("no name or no time") }
        guard let changes = list["files"] as? [String: Any] else { throw refuse("no files") }
        var files = app.files
        for (path, value) in changes {
            guard files[path] != nil else { throw refuse("the app has no \(path)") }
            guard LiveLimit.allows(path) else { throw refuse("\(path) is not for a live update") }
            guard let file = (value as? [Any]).flatMap(GameManifest.file) else { throw refuse("\(path) has no proper hash and size") }
            files[path] = file
        }
        let scripts = changes.keys.filter(LiveLimit.isScript).count
        guard scripts <= LiveLimit.maxScripts else { throw refuse("\(scripts) scripts and style sheets") }
        (self.sha, self.at, contract, race, self.edition, self.files) = (sha, at, GameVersions.contract, app.race, edition, files)
    }
}
#endif
