import Foundation
import TVServices

// Links into the game: from the Top Shelf (../TopShelf), and from anything else that opens bkart://open/….

/// The iPhone app's ../Shared/LinkRouter.swift needs this much of its settings.
enum ShellConfig { static let releaseLiveHost = "billionaire-kart.okgodoit.com" }

@objc(BKLinks) final class Links: NSObject {
    /// A link from the system as the page knows it, at `liveOrigin`; nil when it is not one of the game's.
    @objc(pageLink:liveOrigin:) static func page(_ url: URL, liveOrigin: String) -> String? {
        let link = LinkRouter(liveOrigin: liveOrigin).translate(url)
        BKLog.say("link: \(LinkRouter.describe(url))\(link == nil ? ", not the game's" : "")")
        return link?.url
    }

    /// `shortcuts.state`: the Top Shelf offers the cup that is under way.
    @objc(shortcuts:) static func shortcuts(_ state: [String: Any]) {
        let cup = ((state["cup"] as? [String: Any])?["title"] as? String).flatMap { $0.isEmpty || $0.count > 60 ? nil : $0 }
        guard cup != ShelfNote.cup else { return }
        ShelfNote.cup = cup
        TVTopShelfContentProvider.topShelfContentDidChange()
        BKLog.say("shelf: \(cup == nil ? "no cup" : "a cup") to continue")
    }
}
