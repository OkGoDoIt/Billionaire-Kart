import Foundation

/// Strings supplied by the shell use the app's language, including before the game has loaded.
/// Substitute once so a player's name with braces can never be interpreted as another field.
func bkText(_ english: String, _ values: [String: String] = [:]) -> String {
    let localized = NSLocalizedString(english, comment: "")
    if values.isEmpty { return localized }
    return localized.replacing(#/\{([A-Za-z]+)\}/#) { match in
        values[String(match.1)] ?? String(match.0)
    }
}

/// The ways into the game from outside it: the icon's menu, the Dock, Siri, Shortcuts, Control Center, and a notice. Each is
/// a link to a place in the game (`?go=`, src/platform/go.js), and takes the same way as a link that was tapped.
enum WaysIn {
    static func link(_ query: [(String, String)]) -> URL {
        var c = URLComponents(string: "bkart://open/")!
        c.queryItems = query.map { URLQueryItem(name: $0.0, value: $0.1) }
        return c.url!
    }
    static func go(_ place: String) -> URL { link([("go", place)]) }
    static func trial(_ track: String?) -> URL { link([("go", "trial")] + (track.map { [("track", $0)] } ?? [])) }
    static func room(_ code: String) -> URL { link([("room", code)]) }

    // MARK: from an intent, which may run before there is a window

    private static var waiting: URL?
    /// The game's window takes links from here on, and the one that came before it.
    static var take: ((URL) -> Void)? {
        didSet {
            guard let take, let url = waiting else { return }
            waiting = nil
            take(url)
        }
    }

    static func open(_ url: URL) {
        if let take { take(url) } else { waiting = url }
    }
}

/// One entry of the icon's menu and of the Dock's.
struct WayIn: Equatable {
    let id: String, title: String, detail: String?, symbol: String, url: URL

    /// On one line, for a menu with no second one.
    var line: String { detail.map { bkText("{title}: {detail}", ["title": title, "detail": $0]) } ?? title }

    static let friends = WayIn(id: "friends", title: bkText("Race with Friends"), detail: nil, symbol: "person.2.fill", url: WaysIn.go("friends"))
    static let quick = WayIn(id: "quick", title: bkText("Quick Race"), detail: nil, symbol: "flag.checkered", url: WaysIn.go("quick"))
    static let trial = WayIn(id: "trial", title: bkText("Time Trial"), detail: nil, symbol: "stopwatch", url: WaysIn.trial(nil))
}
