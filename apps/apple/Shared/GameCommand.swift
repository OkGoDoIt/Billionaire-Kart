/// Game commands shared by the Mac and iPad menu bars. Each group is separated by a divider.
/// IDs are the contract with src/platform/menubar.js. Platform-owned actions stay in each shell.
struct GameCommand {
    let id: String
    let title: String
    let key: String

    init(_ id: String, _ title: String, _ key: String = "") {
        self.id = id
        self.title = title
        self.key = key
    }

    static let game: [[GameCommand]] = [
        [.init("cup", "Continue Cup"),
         .init("gp", "Grand Prix", "1"),
         .init("quick", "Quick Race", "2"),
         .init("trial", "Time Trial", "3"),
         .init("online", "Online", "4")],
        [.init("create", "Race with Friends"),
         .init("find", "Find a Race"),
         .init("join", "Join with a Code…"),
         .init("watchMenu", "Watch a Race…"),
         .init("playTogether", "Play Together"),
         .init("addFriends", "Add Friends…")],
        [.init("shareRoom", "Share Room Link…"),
         .init("qr", "Show Room Code"),
         .init("gcInvite", "Invite Game Center Friends…"),
         .init("screens", "Choose Screen…"),
         .init("rules", "Change Rules…"),
         .init("watchOnly", "Watch Only"),
         .init("takeSeat", "Join as Racer"),
         .init("start", "Start Race"),
         .init("leaveRoom", "Leave Room")],
    ]

    static let player: [[GameCommand]] = [
        [.init("onlineName", "Change Online Name…"),
         .init("localName", "Change Local Name…"),
         .init("roomName", "Change Name for Friends…"),
         .init("changeRacer", "Change Racer…")],
        [.init("keyboard", "Keyboard Settings…"),
         .init("pad", "Controller Settings…"),
         .init("pair", "Pair a Phone…")],
        [.init("records", "Records"),
         .init("onlineBoard", "Rich List"),
         .init("achievements", "Achievements"),
         .init("leaderboards", "Leaderboards")],
    ]

    static let race: [[GameCommand]] = [
        [.init("pause", "Pause"),
         .init("rescue", "Rescue Kart"),
         .init("phones", "Players…"),
         .init("raceHelp", "How to Play"),
         .init("raceSettings", "Settings…")],
        [.init("again", "Race Again"),
         .init("tracks", "Change Track…"),
         .init("next", "Next Race"),
         .init("standings", "Final Standings"),
         .init("replayCup", "Replay Cup"),
         .init("racers", "Change Racer…"),
         .init("shareResult", "Share Result…"),
         .init("main", "Main Menu")],
        [.init("restart", "Restart Race"),
         .init("leave", "Quit to Main Menu")],
    ]

    static let help: [[GameCommand]] = [
        [.init("howto", "How to Play"),
         .init("items", "Item Guide"),
         .init("tv", "Play on TV…")],
        [.init("support", "Support"),
         .init("privacy", "Privacy Policy"),
         .init("website", "Billionaire Kart Website")],
    ]

    static let optional: Set<String> = ["website", "tv", "cup", "addFriends", "playTogether", "roomName", "gcInvite", "watchOnly", "takeSeat",
                   "screens", "again", "tracks", "next", "standings", "replayCup", "racers", "shareResult", "main"]
    static func title(_ id: String, state: [String: Any]?) -> String? {
        let paused = state?.bool("paused") == true, online = state?.bool("net") == true, watching = state?.bool("watching") == true
        switch id {
        case "pause": return paused ? (watching ? "Resume Watching" : "Resume") : (online ? "Open Race Menu" : "Pause")
        case "leave": return watching ? "Stop Watching" : online ? "Leave Race" : "Quit to Main Menu"
        case "leaveRoom": return watching ? "Stop Watching" : "Leave Room"
        default: return nil
        }
    }
}
