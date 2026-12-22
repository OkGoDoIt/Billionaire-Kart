import AppKit

/// What is news in the online room for a player who is looking at another window: a friend came in, or the race starts. The
/// rules are the desktop app's (apps/desktop/room-news.js), where they are told at length. Pure, so the tests drive it.
struct RoomNews {
    enum Call: Equatable {
        /// A friend came in (`bounce`), or the number of friends in the room changed.
        case friends(Int, bounce: Bool)
        /// The race needs this player. The number is the friends in the room.
        case starting(Int)
        /// Nothing is news any more: the player is back, or there is no room.
        case clear
    }

    private struct Seen { let code: String, phase: String, friends: Int }
    private var was: Seen?
    private var told: Call?

    /// Every change of the room. `nil`: nothing to do.
    mutating func room(code: String?, phase: String, isPublic: Bool, members: Int, displayOnly: Bool = false, away: Bool) -> Call? {
        guard let code else { was = nil; return clear() }
        let before = was?.code == code ? was : nil   // another room: nothing in it is news yet
        let friends = isPublic ? 0 : max(0, members - (displayOnly ? 0 : 1))
        was = Seen(code: code, phase: phase, friends: friends)
        guard away else { return clear() }
        if phase == "track" || phase == "racing" {
            if case .starting = told { return nil }
            return before != nil && before?.phase != phase && (isPublic || friends > 0) ? tell(.starting(friends)) : nil   // alone, the player starts it
        }
        var over: Call?
        if case .starting = told { over = clear() }   // that race is over, and nobody came
        if let before, friends > before.friends { return tell(.friends(friends, bounce: true)) }
        if case .friends(let n, _) = told, n != friends { return friends > 0 ? tell(.friends(friends, bounce: false)) : clear() }
        return over
    }

    /// The player is back.
    mutating func clear() -> Call? {
        guard told != nil else { return nil }
        told = nil
        return .clear
    }

    private mutating func tell(_ c: Call) -> Call { told = c; return c }
}

/// The app's icon in the Dock calls the player back to their room: it bounces once and shows a number when a friend comes in,
/// and bounces until the player comes when the race starts. It asks for no permission.
final class DockCall {
    private var news = RoomNews()
    private var request: Int?
    private var back: NSObjectProtocol?

    init(rooms: RoomWatch) {
        back = NotificationCenter.default.addObserver(forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self else { return }
            self.show(self.news.clear())
        }
        rooms.observe { [weak self] r in
            guard let self else { return }
            self.show(self.news.room(code: r?.code, phase: r?.phase ?? "", isPublic: r?.isPublic ?? false, members: r?.members ?? 0,
                                     displayOnly: r?.displayOnly ?? false, away: !NSApp.isActive))
        }
    }

    deinit { back.map(NotificationCenter.default.removeObserver) }

    private func show(_ call: RoomNews.Call?) {
        guard let call else { return }
        BKLog.say("room news: \(call)")
        if let r = request { NSApp.cancelUserAttentionRequest(r) }
        request = nil
        var number = 0
        switch call {
        case .friends(let n, let bounce):
            number = n
            if bounce { request = NSApp.requestUserAttention(.informationalRequest) }
        case .starting(let n):
            number = n
            request = NSApp.requestUserAttention(.criticalRequest)
        case .clear: break
        }
        NSApp.dockTile.badgeLabel = number > 0 ? String(number) : nil
    }
}
