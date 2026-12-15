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
        var path = comps.percentEncodedPath
        if path.isEmpty { path = "/" }
        guard path.hasPrefix("/"), !path.contains(".."), path.count <= 512 else { return nil }
        var out = liveOrigin + path
        if let q = comps.percentEncodedQuery { out += "?" + q }
        if let f = comps.percentEncodedFragment { out += "#" + f }
        guard out.utf8.count <= 60_000, URL(string: out) != nil else { return nil }
        return (out, source)
    }

    /// A room link or `?go=online`: in bundled-first mode these still start on the live origin (5.2 step 1).
    static func needsLive(_ link: String?) -> Bool {
        guard let link, let comps = URLComponents(string: link) else { return false }
        let items = comps.queryItems ?? []
        if let room = items.first(where: { $0.name == "room" })?.value,
           roomRegex.firstMatch(in: room, range: NSRange(room.startIndex..., in: room)) != nil { return true }
        return items.contains { $0.name == "go" && $0.value == "online" }
    }
}
