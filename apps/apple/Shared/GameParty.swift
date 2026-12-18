import GameKit

/// A friends' room as Game Center knows it: an activity with a party code (iOS and macOS 26). The race itself runs on our own
/// server; Game Center carries only the invitation.
///
/// Apple's rule for a party code: two equal parts of 2 to 6 with a dash, either all digits or all from an alphabet that lacks
/// eight of the letters in our room codes. So a room's party code is its number: the four letters read in base 20, as six
/// digits ("BCDF" is 000-443). A party that began in Apple's Games app has a code of Apple's own ("2MP4-9CMF").
enum GameParty {
    static let letters = Array("BCDFGHJKLMNPQRSTVWXZ")   // server/src/BillionaireKart.Server/Rooms: Wire.RoomCodeLetters
    static let site = "https://" + ShellConfig.releaseLiveHost + "/play"

    static func code(room: String) -> String? {
        let digits = room.compactMap { letters.firstIndex(of: $0) }
        guard digits.count == 4, room.count == 4 else { return nil }
        let s = String(format: "%06d", digits.reduce(0) { $0 * letters.count + $1 })
        return s.prefix(3) + "-" + s.suffix(3)
    }

    /// The room a party code stands for; nil for one of Apple's.
    static func room(code: String) -> String? {
        let parts = code.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 2, parts.allSatisfy({ $0.count == 3 && $0.allSatisfy { $0.isASCII && $0.isNumber } }),
              var n = Int(parts.joined()), n < 160_000 else { return nil }
        var out = ""
        for _ in 0..<4 {
            out = String(letters[n % letters.count]) + out
            n /= letters.count
        }
        return out
    }

    /// Where an activity leads, as a game link like any other; nil for one this app does not know.
    static func link(activity: String, partyCode: String?, properties: [String: String]) -> URL? {
        switch activity {
        case GameCenterIds.friendsActivity:
            guard let partyCode, !partyCode.isEmpty else { return URL(string: site + "?go=friends") }
            // the address that Apple itself gives to a device without activities. The page reads the room in a number of ours;
            // for one of Apple's codes it asks the server, and the first to arrive opens the room
            let halves = partyCode.split(separator: "-", omittingEmptySubsequences: false)
            guard halves.count == 2, (2...6).contains(halves[0].count), halves[0].count == halves[1].count,
                  halves.allSatisfy({ $0.allSatisfy { "0123456789CFGHJMPQRVWX".contains($0) } }) else { return nil }
            return URL(string: site + "?a=\(activity)&c=\(partyCode)")
        case GameCenterIds.trialActivity:
            guard let board = GameCenterIds.boardIds.first(where: { $0.value == properties["board"] })?.key,
                  let track = board.split(separator: "_", maxSplits: 1).last else { return URL(string: site + "?go=trial") }
            return URL(string: site + "?go=trial&track=\(track)&cc=\(GameCenterIds.boardClass)")
        default:
            return nil
        }
    }
}

/// The activity that stands for the room the player is in. It lives as long as the player is there.
struct PartySeat<Activity> {
    let activity: Activity
    /// The room it stands for. Unknown at first for one of Apple's codes: it is the room that the player lands in next.
    private(set) var room: String?
    private var arrived: Bool
    private let since: Date
    /// How long the way from an invitation into its room may take. The game may have to start first.
    static var patience: TimeInterval { 90 }

    init(activity: Activity, code: String, inRoom: String?, now: Date = Date()) {
        self.activity = activity
        room = GameParty.room(code: code)
        arrived = room != nil && room == inRoom
        since = now
    }

    /// Follows the player into a room, or out of one. False once the activity is over.
    mutating func follow(_ now: String?, at time: Date = Date()) -> Bool {
        if arrived { return now == room }
        guard time.timeIntervalSince(since) < Self.patience else { return false }
        if let now, room == nil || room == now {
            room = now
            arrived = true
        }
        return true
    }
}

/// Game Center's activities and challenges, for a signed-in player.
@available(iOS 26.0, macOS 26.0, *)
final class GameActivities: NSObject, GKLocalPlayerListener {
    /// An activity leads here: the player tapped an invitation or a challenge, in the Games app or in a notification.
    private let open: (URL) -> Void
    /// What App Store Connect has was read.
    private let loaded: () -> Void
    private var listening = false
    private var loadID: UUID?
    private var friends: GKGameActivityDefinition?
    /// The challenges that exist, by their ids.
    private(set) var challenges = Set<String>()
    private var seat: PartySeat<GKGameActivity>?
    private var room: String?

    init(open: @escaping (URL) -> Void, loaded: @escaping () -> Void) {
        self.open = open
        self.loaded = loaded
    }

    var canInvite: Bool { friends != nil }

    /// The player is signed in. Apple: an activity that opened the game waits until then, and listening earlier does not help.
    func signedIn() {
        if !listening {
            listening = true
            GKLocalPlayer.local.register(self)
        }
        load()
    }

    func signedOut() {
        loadID = nil
        seat?.activity.end()
        seat = nil
        friends = nil
        challenges = []
    }

    /// Reads the definitions, until it has worked once (there may be no connection at launch).
    func load() {
        guard loadID == nil, friends == nil || !Set(GameCenterIds.challengeIds.values).isSubset(of: challenges) else { return }
        let id = UUID()
        loadID = id
        let player = GKLocalPlayer.local.gamePlayerID
        GKGameActivityDefinition.loadGameActivityDefinitions(IDs: [GameCenterIds.friendsActivity]) { [weak self] list, error in
            GKChallengeDefinition.loadChallengeDefinitions { challenges, challengeError in
                DispatchQueue.main.async {
                    guard let self, self.loadID == id else { return }
                    self.loadID = nil
                    guard GKLocalPlayer.local.isAuthenticated, GKLocalPlayer.local.gamePlayerID == player else { return }
                    self.friends = list?.first { $0.identifier == GameCenterIds.friendsActivity } ?? self.friends
                    if let challenges { self.challenges = Set(challenges.map(\.identifier)) }
                    for e in [error, challengeError].compactMap({ $0 }) { BKLog.say("services: could not read activities (\((e as NSError).code))") }
                    BKLog.say("services: room activity \(self.friends == nil ? "missing" : "ready"), \(self.challenges.count) challenges")
                    self.loaded()
                }
            }
        }
    }

    // MARK: the room

    func follow(_ now: String?) {
        room = now
        guard var s = seat else { return }
        if s.follow(now) { return seat = s }
        s.activity.end()
        seat = nil
    }

    /// The activity for the room, begun with the first invitation from it.
    func activity(for code: String) -> GKGameActivity? {
        if let seat, seat.room == code { return seat.activity }
        guard let friends, let party = GameParty.code(room: code) else { return nil }
        seat?.activity.end()
        seat = nil
        do {
            let a = try GKGameActivity.start(definition: friends, partyCode: party)
            seat = PartySeat(activity: a, code: party, inRoom: code)
            return a
        } catch {
            BKLog.say("services: the room's activity did not start (\((error as NSError).code))")
            return nil
        }
    }

    // MARK: arriving

    func player(_ player: GKPlayer, wantsToPlay activity: GKGameActivity, completionHandler: @escaping (Bool) -> Void) {
        DispatchQueue.main.async {
            let id = activity.activityDefinition.identifier
            if id == GameCenterIds.friendsActivity, GameRestrictions.current.multiplayer { return completionHandler(false) }
            guard let url = GameParty.link(activity: id, partyCode: activity.partyCode, properties: activity.properties) else {
                BKLog.say("services: an activity this app does not know, \(id)")
                return completionHandler(false)
            }
            BKLog.say("services: Game Center opens \(id)")
            if id == GameCenterIds.friendsActivity, let code = activity.partyCode {
                self.seat?.activity.end()
                activity.start()
                self.seat = PartySeat(activity: activity, code: code, inRoom: self.room)
            }
            self.open(url)
            completionHandler(true)
        }
    }
}
