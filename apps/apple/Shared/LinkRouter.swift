import Foundation

/// Turns every inbound link into an https URL on the live origin (3.6.3, 5.6):
/// - universal link `https://billionaire-kart.okgodoit.com/<path>?<query>#<fragment>` → same path on `liveOrigin`
///   (identical in Release; a Debug build pointed at a local server maps it there);
/// - `bkart://open/<path>?<query>#<fragment>` → `<liveOrigin>/<path>?<query>#<fragment>`.
/// Anything else is ignored. The page decides what the link means (`parseGameLink` in the web layer).
struct LinkRouter {
    let liveOrigin: String
    var releaseHost = ShellConfig.releaseLiveHost

    static let roomRegex = try! NSRegularExpression(pattern: "^[BCDFGHJKLMNPQRSTVWXZ]{4}\\z")
    static let challengeRegex = try! NSRegularExpression(pattern: "^[A-Za-z0-9]{10,16}\\z")

    /// (url on liveOrigin, source) or nil.
    func translate(_ url: URL) -> (url: String, source: String)? {
        guard let comps = URLComponents(url: url, resolvingAgainstBaseURL: false), let scheme = comps.scheme?.lowercased()
        else { return nil }
        let source: String
        switch scheme {
        case "bkart":
            guard comps.host?.lowercased() == "open" else { return nil }
            source = "scheme"
        case "https":
            guard comps.host?.lowercased() == releaseHost, comps.port == nil else { return nil }
            source = "universal"
        default:
            return nil
        }
        guard let out = onLiveOrigin(comps) else { return nil }
        return (out, source)
    }

    /// The `url` of `nav.goLive` (amendment 11): a game link the bundled page was handed and could not follow. It
    /// passes the same checks as a link from outside: the app's live origin or the production origin, and a path the
    /// game knows. Returns it on `liveOrigin`, or nil.
    func fromPage(_ s: String) -> String? {
        guard s.utf8.count <= 60_000, let comps = URLComponents(string: s), let scheme = comps.scheme?.lowercased(),
              let host = comps.host?.lowercased() else { return nil }
        let origin = comps.port.map { "\(scheme)://\(host):\($0)" } ?? "\(scheme)://\(host)"
        let release = "https://" + releaseHost
        guard origin == liveOrigin || origin == release, comps.user == nil, comps.password == nil else { return nil }
        return onLiveOrigin(comps)
    }

    /// The paths a game link can have (5.6): `/` (room, challenge, online, progress), `/s/<id>` (a challenge), and
    /// `/t/<id>/` (a track).
    static let pathRegex = try! NSRegularExpression(pattern: #"^(/|/s/[A-Za-z0-9_-]{1,64}/?|/t/[A-Za-z0-9_-]{1,64}/?)\z"#)

    static func isGamePath(_ path: String) -> Bool {
        pathRegex.firstMatch(in: path, range: NSRange(path.startIndex..., in: path)) != nil
    }

    /// The link's path, query, and fragment on `liveOrigin`, if the path is one the game knows.
    private func onLiveOrigin(_ comps: URLComponents) -> String? {
        var path = comps.percentEncodedPath
        if path.isEmpty { path = "/" }
        guard LinkRouter.isGamePath(path) else { return nil }
        var out = liveOrigin + path
        if let q = comps.percentEncodedQuery { out += "?" + q }
        if let f = comps.percentEncodedFragment { out += "#" + f }
        guard out.utf8.count <= 60_000, URL(string: out) != nil else { return nil }
        return out
    }

    /// For the log: scheme, host, path, and the names of the query items, never their values or the fragment (a
    /// `#moved=` link carries the player's save; room codes stay out of the log too).
    static func describe(_ url: URL) -> String {
        guard let c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return "(unreadable)" }
        let names = (c.queryItems ?? []).map(\.name)
        var out = "\(c.scheme ?? "?")://\(c.host ?? "")\(c.path.isEmpty ? "/" : String(c.path.prefix(80)))"
        if !names.isEmpty { out += " [\(names.prefix(8).joined(separator: ","))]" }
        if c.fragment != nil { out += " #…" }
        return out
    }

    /// A room link, a friend's challenge, or `?go=online`: the bundled copy has no server, so in bundled-first mode these
    /// still start on the live origin (5.2 step 1). Read as the page reads them (`parseGameLink`): a room code in either
    /// case, a challenge as `/?c=<id>` or `/s/<id>`.
    static func needsLive(_ link: String?) -> Bool {
        guard let link, let comps = URLComponents(string: link) else { return false }
        if comps.path.hasPrefix("/s/") {
            let id = comps.path.dropFirst(3)
            return matches(challengeRegex, String(id.hasSuffix("/") ? id.dropLast() : id))
        }
        guard comps.path.isEmpty || comps.path == "/" else { return false }
        let items = comps.queryItems ?? []
        func value(_ name: String) -> String { items.first { $0.name == name }?.value ?? "" }
        return matches(roomRegex, value("room").uppercased()) || matches(challengeRegex, value("c")) || value("go") == "online"
    }

    private static func matches(_ regex: NSRegularExpression, _ s: String) -> Bool {
        regex.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
    }
}
