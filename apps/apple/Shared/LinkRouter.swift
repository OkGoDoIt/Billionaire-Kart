import Foundation

/// Turns every inbound link into an https URL on the live origin (3.6.3, 5.6):
/// - universal link `https://billionaire-kart.okgodoit.com/<path>?<query>#<fragment>` → same path on `liveOrigin`
///   (identical in Release; a Debug build pointed at a local server maps it there);
/// - `bkart://open/<path>?<query>#<fragment>` → `<liveOrigin>/<path>?<query>#<fragment>`.
/// Anything else is ignored. The page decides what the link means (`parseGameLink` in the web layer).
struct LinkRouter {
    let liveOrigin: String
    var releaseHost = ShellConfig.releaseLiveHost

    /// (url on liveOrigin, source) or nil.
    func translate(_ url: URL) -> (url: String, source: String)? {
        guard let comps = URLComponents(url: url, resolvingAgainstBaseURL: false), let scheme = comps.scheme?.lowercased(),
              comps.user == nil, comps.password == nil, comps.port == nil
        else { return nil }
        let source: String
        switch scheme {
        case "bkart":
            guard comps.host?.lowercased() == "open" else { return nil }
            source = "scheme"
        case "https":
            guard comps.host?.lowercased() == releaseHost else { return nil }
            source = "universal"
        default:
            return nil
        }
        guard let out = onLiveOrigin(comps) else { return nil }
        return (out, source)
    }

    /// The `url` of `update.use`: where the new version of the game should carry on. It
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

    /// The paths a game link can have (5.6): `/` and the game's own address `/play` (room, challenge, online, race,
    /// progress), `/r/<code>` (a room's invitation), `/s/<id>` (a challenge), `/t/<id>/` (a track), and `/pad/#<code>`, the code
    /// that a screen shows for a phone to drive with.
    static let pathRegex = try! NSRegularExpression(pattern: #"^(/|/play/?|/r/[A-Za-z]{4}/?|/[st]/[A-Za-z0-9_-]{1,64}/?|/pad/?)\z"#)

    /// A phone as a controller: only a phone or a tablet can be one.
    static func isPad(_ url: URL) -> Bool { ["/pad", "/pad/"].contains(url.path(percentEncoded: true)) }

    static func isGamePath(_ path: String) -> Bool {
        pathRegex.firstMatch(in: path, range: NSRange(path.startIndex..., in: path)) != nil
    }

    /// Use the first lang *on the validated launch URL*. Keep the original URL intact for the game,
    /// which owns regional aliases, saved choices, pack fallbacks and deferring warm links during a race.
    static func entryLanguage(_ launchUrl: String) -> String? {
        URLComponents(string: launchUrl)?.queryItems?.first { $0.name == "lang" }?.value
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
        let path = c.path.hasPrefix("/r/") ? "/r/…" : String(c.path.prefix(80))
        var out = "\(c.scheme ?? "?")://\(c.host ?? "")\(path.isEmpty ? "/" : path)"
        if !names.isEmpty { out += " [\(names.prefix(8).joined(separator: ","))]" }
        if c.fragment != nil { out += " #…" }
        return out
    }
}
