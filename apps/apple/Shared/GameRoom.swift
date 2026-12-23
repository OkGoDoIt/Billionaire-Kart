import Foundation

/// The online room the player is in, as the page last said (`room.state`).
struct GameRoom: Equatable {
    /// `lobby`, `track`, `racing`, or `results`.
    let phase: String
    let code: String
    let url: URL
    let isPublic: Bool, isHost: Bool, displayOnly: Bool
    let members: Int, capacity: Int
    /// What to call it: "Sam's room".
    let title: String
    /// The last player who came in.
    let joined: String?
    /// How long the server keeps this player's seat while they are away. 0: nobody is there and nobody was invited, as in a
    /// room that only the Players screen opened, so there is nothing to come back to.
    let hold: TimeInterval
    /// Is the room worth a word outside the game?
    var calls: Bool { !isPublic && hold > 0 }

    init?(_ a: [String: Any]?, allowNames: Bool = true) {
        guard let a, let code = a.string("code", max: 4),
              code.range(of: #"^[A-Z]{4}\z"#, options: .regularExpression) != nil, let link = a.string("url", max: 400), let url = URL(string: link),
              ["http", "https"].contains(url.scheme?.lowercased()) else { return nil }
        self.code = code
        self.url = url
        phase = a.string("phase", max: 20) ?? "lobby"
        isPublic = a.bool("public") == true
        isHost = a.bool("host") == true
        displayOnly = a.bool("displayOnly") == true
        // A shared display can keep an invitation open with no drivers yet.
        members = Int(min(99, max(0, a.number("members") ?? 1)))
        capacity = Int(min(99, max(1, a.number("capacity") ?? 8)))
        title = allowNames ? a.string("title", max: 80) ?? "Billionaire Kart" : "Billionaire Kart"
        joined = allowNames ? a.string("joined", max: 80) : nil
        hold = min(86_400, max(0, (a.number("holdMs") ?? 0) / 1000))
    }
}

/// Who wants to know about the room: Game Center, SharePlay, the Dock, notices. One command has one handler, so all of them
/// listen here.
final class RoomWatch {
    private(set) var room: GameRoom?
    var restrictions = GameRestrictions() {
        didSet { if restrictions.multiplayer || restrictions.communication { heard(["room": NSNull()]) } }
    }
    private var observers: [(GameRoom?) -> Void] = []

    static func attach(to bridge: BridgeHost) -> RoomWatch {
        let w = RoomWatch()
        // A replacement page might never reach the title to clear the last room.
        bridge.onPageChanged { [weak w] in w?.heard(["room": NSNull()]) }
        bridge.addCaps(["rooms"])
        bridge.onNotice("room.state", cap: "rooms") { [weak w] a in w?.heard(a) }
        return w
    }

    /// Called at once with the room as it is, and at every change.
    func observe(_ fn: @escaping (GameRoom?) -> Void) {
        observers.append(fn)
        fn(room)
    }

    /// `{ room: null }` is the player leaving; anything unreadable changes nothing.
    func heard(_ a: [String: Any]) {
        let now = restrictions.multiplayer ? nil : GameRoom(a.object("room"), allowNames: !restrictions.communication)
        guard now != room, now != nil || a["room"] is NSNull else { return }
        room = now
        for fn in observers { fn(now) }
    }
}

/// The app's own ways to invite friends into the room (`BKShell.invites`, one button each beside Share link), and the name it
/// suggests for the player (`BKShell.suggestedName`). Several parts of the app add to both.
final class Invites {
    /// Opens the system's screen at `anchor` (the button, in the page's points) and answers `sent`, `cancelled`, or `menu`
    /// where nobody can know what the player did there.
    typealias Open = (_ anchor: CGRect?, _ answer: @escaping (Result<String, BridgeHost.Failure>) -> Void) -> Void
    /// Only a name chosen for the game may cross the bridge. A suggestion can be sent to a friends' room.
    enum NameSource { case player, computer, gameCenter }

    private struct Way { let kind: String, label: String, open: Open }
    /// The order of the buttons.
    private static let order = ["gamecenter", "shareplay"]

    private weak var bridge: BridgeHost?
    private var ways: [Way] = []
    private(set) var suggestedName: String?

    static func attach(to bridge: BridgeHost) -> Invites {
        let i = Invites()
        i.bridge = bridge
        bridge.addCaps(["invite", "suggestedName"])
        bridge.onRequest("invite.open", cap: "invite", sideEffect: true, gap: 0) { [weak i] a, reply in i?.open(a, reply: reply) }
        return i
    }

    /// For `BKShell`.
    var shellFields: [String: Any] {
        var fields = restrictions.fields
        fields["invites"] = list
        fields["suggestedName"] = suggestedName ?? NSNull()
        return fields
    }

    private(set) var restrictions = GameRestrictions()

    func apply(_ next: GameRestrictions) {
        let before = list
        restrictions = next
        if next.communication { suggest(name: nil, from: .player) }
        tell(before)
    }

    private var list: [[String: String]] { restrictions.multiplayer ? [] : ways.map { ["kind": $0.kind, "label": $0.label] } }

    // MARK: ways to invite

    func offer(_ kind: String, label: String, open: @escaping Open) {
        let before = list
        ways.removeAll { $0.kind == kind }
        ways.append(Way(kind: kind, label: label, open: open))
        let place = { (w: Way) in Invites.order.firstIndex(of: w.kind) ?? Invites.order.count }
        ways.sort { place($0) < place($1) }
        tell(before)
    }

    func withdraw(_ kind: String) {
        let before = list
        ways.removeAll { $0.kind == kind }
        tell(before)
    }

    private func tell(_ before: [[String: String]]) {
        guard list != before else { return }
        bridge?.send(event: "invites.changed", data: ["invites": list])
        bridge?.scheduleRebuild()   // and for the next page
    }

    private func open(_ a: [String: Any], reply: @escaping BridgeHost.Reply) {
        guard !restrictions.multiplayer else { return reply(.failure(.init(code: "denied", message: "multiplayer"))) }
        guard let kind = a.string("kind", max: 40) else { return reply(.failure(.invalid("kind"))) }
        guard let way = ways.first(where: { $0.kind == kind }) else {
            return reply(.failure(BridgeHost.Failure(code: "unavailable", message: kind)))
        }
        var anchor: CGRect?
        if let r = a.object("anchor"), let x = r.number("x"), let y = r.number("y"), let w = r.number("w"), let h = r.number("h") {
            anchor = CGRect(x: x, y: y, width: max(1, w), height: max(1, h))
        }
        way.open(anchor) { reply($0.map { ["result": $0] }) }
    }

    // MARK: the player's name

    /// An account name or alias stays in its system UI, even if no name has been chosen.
    func suggest(name: String?, from source: NameSource) {
        guard source == .player else { return }
        let next = restrictions.communication ? nil : name.flatMap(Invites.tidy)
        guard suggestedName != next else { return }
        suggestedName = next
        bridge?.send(event: "identity.changed", data: ["suggestedName": suggestedName ?? NSNull()])
        bridge?.scheduleRebuild()
    }

    /// One line of at most 16 characters as the page counts them, never half of one.
    static func tidy(_ name: String) -> String? {
        let words = name.components(separatedBy: .whitespacesAndNewlines.union(.controlCharacters)).filter { !$0.isEmpty }
        var out = ""
        for c in words.joined(separator: " ") {
            guard out.utf16.count + c.utf16.count <= 16 else { break }
            out.append(c)
        }
        out = out.trimmingCharacters(in: .whitespaces)
        return out.isEmpty ? nil : out
    }
}
