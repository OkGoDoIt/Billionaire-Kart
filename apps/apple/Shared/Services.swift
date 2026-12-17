#if os(macOS)
import AppKit
typealias ScreenController = NSViewController
#else
import UIKit
typealias ScreenController = UIViewController
#endif
import GameKit

/// Web ids to Game Center ids and units (architecture 7.1). Only what BillionaireKart.gamekit defines is ever
/// reported (`GameCenterIds`, generated from the game's content).
enum ServiceIds {
    /// `bk.ach.<id>` for a known web achievement id, else nil.
    static func achievement(_ web: String) -> String? {
        GameCenterIds.achievements.contains(web) ? "bk.ach.\(web)" : nil
    }

    /// The Game Center id of a known Time Trial board, else nil.
    static func leaderboard(_ board: String) -> String? {
        GameCenterIds.boardIds[board]
    }

    /// The boards keep hundredths of a second (Game Center's finest elapsed-time format); the game sends milliseconds.
    static func hundredths(ms: Int) -> Int { (ms + 5) / 10 }

    /// The score to submit for `value` milliseconds on `board`: nil unless the board is known and the value is a whole
    /// number of milliseconds between the board's floor and its slowest accepted time.
    static func score(board: String, value: Double) -> Int? {
        guard let floor = GameCenterIds.boardFloorMs[board], value.isFinite, value == value.rounded(),
              value >= Double(floor), value <= Double(GameCenterIds.boardMaxMs) else { return nil }
        return hundredths(ms: Int(value))
    }

    /// A progress percent the app passes on: only for the counting achievements, strictly between 0 and 100.
    static func progress(_ web: String, percent: Double) -> Double? {
        guard GameCenterIds.progress.contains(web), percent.isFinite, percent > 0, percent < 100 else { return nil }
        return percent
    }
}

/// What this app has already told Game Center for the signed-in player (the reported-set of 3.6.12): an unlock once,
/// progress only forward, and a score only when it beats the last one submitted.
struct ServiceLedger {
    private(set) var unlocked = Set<String>()
    private(set) var progress: [String: Double] = [:]
    private(set) var best: [String: Int] = [:]

    /// Game Center's own record for the player, read at sign-in: web id to percent complete.
    mutating func seed(_ percents: [String: Double]) {
        for (id, p) in percents {
            if p >= 100 { unlocked.insert(id) } else if p > (progress[id] ?? 0) { progress[id] = p }
        }
    }

    mutating func shouldUnlock(_ id: String) -> Bool { unlocked.insert(id).inserted }
    mutating func forgetUnlock(_ id: String) { unlocked.remove(id) }

    mutating func shouldProgress(_ id: String, _ percent: Double) -> Bool {
        guard !unlocked.contains(id), percent > (progress[id] ?? 0) else { return false }
        progress[id] = percent
        return true
    }

    /// Lower is better.
    mutating func shouldSubmit(_ board: String, _ score: Int) -> Bool {
        if let b = best[board], b <= score { return false }
        best[board] = score
        return true
    }
    mutating func forgetScore(_ board: String, _ score: Int) { if best[board] == score { best[board] = nil } }

    mutating func reset() { self = ServiceLedger() }
}

/// Time Trial bests that Game Center does not have yet: set while signed out, or refused. They are kept in a file and sent
/// after the next sign-in. They belong to whoever was signed in last, or to the first player who is.
struct UnsentScores: Codable, Equatable {
    private(set) var player: String?
    private(set) var scores: [String: Int] = [:]

    /// Lower is better.
    mutating func add(_ board: String, _ score: Int) { scores[board] = min(score, scores[board] ?? score) }
    mutating func sent(_ board: String, _ score: Int) { if scores[board] == score { scores[board] = nil } }
    mutating func signedIn(_ id: String) {
        if let player, player != id { scores = [:] }
        player = id
    }

    static func read(_ file: URL) -> UnsentScores {
        (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(UnsentScores.self, from: $0) } ?? UnsentScores()
    }
    func write(_ file: URL) {
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        do { try JSONEncoder().encode(self).write(to: file, options: .atomic) } catch { BKLog.say("services: the unsent times were not kept (\((error as NSError).code))") }
    }
}

/// Game Center (architecture 3.6.12, 7.2): sign-in at launch with its screen shown only on the title or main menu
/// (lead decision), the access point only there too, achievements, Time Trial scores, and Game Center's own screens.
/// Debug builds with `-BKFakeGameCenter YES` stand in a signed-in player that never reaches Game Center: every unlock,
/// progress step, score, and screen is written to the log instead (the Simulator has no signed-in account). The stand-in
/// and everything it logs are compiled only into Debug builds. With it, `-BKFakeSignIn <seconds>` signs in later, and
/// `-BKFakeActivity friends=<party code>` or `trial=<board's Game Center id>` is an invitation or a challenge that opened the game.
///
/// With iOS and macOS 26 also: inviting friends into the room, arriving from an invitation or a challenge, and challenging
/// friends to a track (GameParty.swift).
final class Services: NSObject, GKGameCenterControllerDelegate {
    static let caps = ["services", "services.achievements", "services.leaderboards"]
    static let inviteKind = "gamecenter", inviteLabel = "Invite friends"
    static let accessPointScreens: Set<String> = ["title", "main"]

    private weak var bridge: BridgeHost?
    private weak var host: ScreenController?
    #if DEBUG
    private let fake: Bool
    #endif
    private var ledger = ServiceLedger()
    private static let unsentFile = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("unsent-times.json")
    private lazy var unsent = UnsentScores.read(Services.unsentFile) {
        didSet { if unsent != oldValue { unsent.write(Services.unsentFile) } }
    }
    private let rooms: RoomWatch, invites: Invites
    private let open: (URL) -> Void
    /// `GameActivities`, where the system has them.
    private var activities: NSObject?
    private(set) var signedIn = false
    private(set) var alias: String?
    /// Game Center's id for the signed-in player (`gamePlayerID`): another id is another player.
    private var playerID: String?
    /// Game Center's sign-in screen, waiting for the title or main menu.
    private var signInScreen: ScreenController?
    private var screen: String?
    private var accessPointOn = false
    private var started = false
    /// False while something else owns the screen's corners (the game is on the TV).
    var overlaysAllowed: () -> Bool = { true }

    private init(bridge: BridgeHost, host: ScreenController, fake: Bool, rooms: RoomWatch, invites: Invites, open: @escaping (URL) -> Void) {
        self.bridge = bridge
        self.host = host
        self.rooms = rooms
        self.invites = invites
        self.open = open
        #if DEBUG
        self.fake = fake
        #endif
    }

    /// Announces `services` with achievements and leaderboards, registers its commands, and starts signing in. `open` takes a
    /// game link, as from anywhere else.
    static func attach(to bridge: BridgeHost, host: ScreenController, fake: Bool, rooms: RoomWatch, invites: Invites,
                       open: @escaping (URL) -> Void) -> Services {
        let s = Services(bridge: bridge, host: host, fake: fake, rooms: rooms, invites: invites, open: open)
        bridge.addCaps(caps)
        if #available(iOS 26.0, macOS 26.0, *) {
            bridge.addCaps(["services.challenges"])
            bridge.onRequest("services.challenge", cap: "services.challenges") { [weak s] a, reply in s?.challenge(a, reply: reply) }
        }
        bridge.onRequest("services.status", cap: "services") { [weak s] _, reply in
            reply(.success(s?.statusData ?? ["kind": "gamecenter", "signedIn": false]))
        }
        // A page sends every recorded achievement at once (32 at most), so the notices allow bursts.
        bridge.onNotice("achievement.unlock", cap: "services.achievements", perSecond: 100) { [weak s] a in s?.unlock(a) }
        bridge.onNotice("achievement.progress", cap: "services.achievements", perSecond: 100) { [weak s] a in s?.progress(a) }
        bridge.onNotice("leaderboard.submit", cap: "services.leaderboards", perSecond: 5) { [weak s] a in s?.submit(a) }
        bridge.onRequest("services.show", cap: "services") { [weak s] a, reply in
            guard let s else { return reply(.failure(BridgeHost.Failure(code: "unavailable", message: "gone"))) }
            s.show(a, reply: reply)
        }
        s.start()
        return s
    }

    private var statusData: [String: Any] {
        var d: [String: Any] = ["kind": "gamecenter", "signedIn": signedIn]
        if signedIn { d["challenges"] = hasChallenges }
        return d
    }

    private var hasChallenges: Bool {
        guard #available(iOS 26.0, macOS 26.0, *) else { return false }
        #if DEBUG
        if fake { return true }
        #endif
        return activity?.challenges.isEmpty == false
    }

    @available(iOS 26.0, macOS 26.0, *)
    private var activity: GameActivities? { activities as? GameActivities }

    // MARK: signing in

    private func start() {
        guard !started else { return }
        started = true
        #if DEBUG
        if fake { return pretend() }
        #endif
        if #available(iOS 26.0, macOS 26.0, *) {
            let a = GameActivities(open: open) { [weak self] in self?.activitiesLoaded() }
            activities = a
            rooms.observe { [weak a] room in a?.follow(room.flatMap { $0.isPublic ? nil : $0.code }) }
        }
        BKLog.say("services: signing in to Game Center")
        GKLocalPlayer.local.authenticateHandler = { [weak self] vc, error in
            DispatchQueue.main.async { self?.authenticated(vc, error) }
        }
    }

    private func authenticated(_ vc: ScreenController?, _ error: Error?) {
        if let vc {
            signInScreen = vc
            BKLog.say("services: Game Center has a sign-in screen; it waits for the title or main menu")
            presentSignInIfOnMenu()
            return
        }
        let player = GKLocalPlayer.local
        guard player.isAuthenticated else {
            signInScreen = nil
            let why = (error as NSError?).map { "\($0.domain) \($0.code)" } ?? "no error"
            BKLog.say("services: not signed in to Game Center (\(why))")
            setSignedIn(false, alias: nil, player: nil)
            return
        }
        signInScreen = nil
        let id = player.gamePlayerID
        if signedIn, playerID != id {
            // Another player signed in while the app was away: sign the last one out first, so nothing more is reported
            // for them and the page sends this player everything the save has earned.
            BKLog.say("services: a different Game Center player signed in")
            setSignedIn(false, alias: nil, player: nil)
        }
        BKLog.say("services: signed in to Game Center")
        // Read what Game Center already holds first, so nothing earned before shows its banner again.
        GKAchievement.loadAchievements { [weak self] list, error in
            DispatchQueue.main.async {
                // a later callback for another player has started its own read
                guard let self, GKLocalPlayer.local.isAuthenticated, GKLocalPlayer.local.gamePlayerID == id else { return }
                var percents: [String: Double] = [:]
                for a in list ?? [] where a.identifier.hasPrefix("bk.ach.") {
                    percents[String(a.identifier.dropFirst("bk.ach.".count))] = a.percentComplete
                }
                if let error { BKLog.say("services: could not read earlier achievements (\((error as NSError).code))") }
                self.ledger.reset()
                self.ledger.seed(percents)
                BKLog.say("services: \(percents.values.filter { $0 >= 100 }.count) achievements already earned")
                self.setSignedIn(true, alias: GKLocalPlayer.local.displayName, player: id)
            }
        }
    }

    /// The room can be an activity, and there are challenges, once App Store Connect has them.
    private func activitiesLoaded() {
        guard #available(iOS 26.0, macOS 26.0, *), signedIn else { return }
        if activity?.canInvite == true { offerInvite() }
        bridge?.send(event: "services.changed", data: statusData)
    }

    private func offerInvite() {
        invites.offer(Services.inviteKind, label: Services.inviteLabel) { [weak self] _, answer in self?.invite(answer) }
    }

    /// `player` is Game Center's id for the player; a change of player while signed in must go through signed out first.
    private func setSignedIn(_ on: Bool, alias: String?, player: String?) {
        let changed = on != signedIn || (on && alias != self.alias)
        if !on { ledger.reset() }
        signedIn = on
        self.alias = on ? alias : nil
        playerID = on ? player : nil
        if on, let player {
            unsent.signedIn(player)
            sendScores()
        }
        updateAccessPoint()
        guard changed else { return }
        bridge?.send(event: "services.changed", data: statusData)
        if !on { invites.withdraw(Services.inviteKind) }
        guard #available(iOS 26.0, macOS 26.0, *) else { return }
        if on { activity?.signedIn() } else { activity?.signedOut() }
    }

    private func presentSignInIfOnMenu() {
        // the title or the main menu only: never over a race or any other screen, never while the game is on the TV
        guard let vc = signInScreen, Services.accessPointScreens.contains(screen ?? ""), let host,
              isFree(host), overlaysAllowed()
        else { return }
        signInScreen = nil
        BKLog.say("services: showing Game Center's sign-in screen on \(screen ?? "?")")
        present(vc, over: host)
    }

    // MARK: what the page is showing (app.state, from LoadController)

    /// The page's screen (nil while a new page has not said).
    func screenChanged(_ s: String?) {
        screen = s
        updateAccessPoint()
        presentSignInIfOnMenu()
    }

    /// The app came back to the front, or the game moved between the phone and the TV.
    func refresh() {
        updateAccessPoint()
        presentSignInIfOnMenu()
        sendScores()
        if #available(iOS 26.0, macOS 26.0, *), signedIn { activity?.load() }
    }

    private func updateAccessPoint() {
        let on = signedIn && overlaysAllowed() && Services.accessPointScreens.contains(screen ?? "")
        guard on != accessPointOn else { return }
        accessPointOn = on
        #if DEBUG
        if fake { return BKLog.say("services: access point \(on ? "on" : "off") (screen \(screen ?? "none")) [stand-in, not drawn]") }
        #endif
        BKLog.say("services: access point \(on ? "on" : "off") (screen \(screen ?? "none"))")
        // the other corner has the logo, and an iPad window's own buttons
        if on { GKAccessPoint.shared.location = .topTrailing }
        #if os(macOS)
        GKAccessPoint.shared.parentWindow = host?.view.window
        #endif
        GKAccessPoint.shared.isActive = on
    }

    // MARK: achievements and scores

    private func unlock(_ a: [String: Any]) {
        guard let id = a.string("id", max: 100), let gid = ServiceIds.achievement(id) else {
            return BKLog.say("services: achievement.unlock for an unknown id, dropped")
        }
        guard signedIn else { return BKLog.say("services: unlock \(gid) not sent (not signed in)") }
        guard ledger.shouldUnlock(id) else {
            #if DEBUG
            BKLog.say("services: unlock \(gid) already reported")
            #endif
            return
        }
        #if DEBUG
        if fake { return BKLog.say("services: unlock \(gid) [stand-in, not sent]") }
        #endif
        let ach = GKAchievement(identifier: gid)
        ach.percentComplete = 100
        ach.showsCompletionBanner = true
        BKLog.say("services: unlock \(gid)")
        GKAchievement.report([ach]) { [weak self] error in
            guard let error else { return }
            DispatchQueue.main.async {
                self?.ledger.forgetUnlock(id)   // the page sends it again on its next load
                BKLog.say("services: unlock \(gid) failed (\((error as NSError).code))")
            }
        }
    }

    private func progress(_ a: [String: Any]) {
        guard let id = a.string("id", max: 100), let gid = ServiceIds.achievement(id), let raw = a.number("percent"),
              let percent = ServiceIds.progress(id, percent: raw) else {
            return BKLog.say("services: achievement.progress with bad arguments, dropped")
        }
        guard signedIn, ledger.shouldProgress(id, percent) else { return }
        #if DEBUG
        if fake { return BKLog.say("services: progress \(gid) \(Int(percent))% [stand-in, not sent]") }
        #endif
        let ach = GKAchievement(identifier: gid)
        ach.percentComplete = percent
        ach.showsCompletionBanner = false
        BKLog.say("services: progress \(gid) \(Int(percent))%")
        GKAchievement.report([ach]) { error in
            if let error { BKLog.say("services: progress \(gid) failed (\((error as NSError).code))") }
        }
    }

    private func submit(_ a: [String: Any]) {
        guard let board = a.string("board", max: 100), let lid = ServiceIds.leaderboard(board), let value = a.number("value"),
              let score = ServiceIds.score(board: board, value: value) else {
            return BKLog.say("services: leaderboard.submit with bad arguments or an impossible time, dropped")
        }
        if let b = ledger.best[board], b <= score { return BKLog.say("services: score for \(lid) not sent (not better than \(b))") }
        unsent.add(board, score)
        guard signedIn else { return BKLog.say("services: score for \(lid) waits for a sign-in") }
        sendScores()
    }

    /// Every time that Game Center does not have: after a sign-in, with a new best, and when the app comes back to the front.
    /// The ledger keeps one that is on its way from going twice.
    private func sendScores() {
        guard signedIn, let player = playerID else { return }
        for (board, score) in unsent.scores {
            guard let lid = ServiceIds.leaderboard(board) else { unsent.sent(board, score); continue }
            guard ledger.shouldSubmit(board, score) else { continue }
            #if DEBUG
            if fake {
                unsent.sent(board, score)
                BKLog.say("services: submit \(lid) \(score) hundredths [stand-in, not sent]")
                continue
            }
            #endif
            BKLog.say("services: submit \(lid) \(score) hundredths")
            GKLeaderboard.submitScore(score, context: 0, player: GKLocalPlayer.local, leaderboardIDs: [lid]) { [weak self] error in
                DispatchQueue.main.async {
                    guard let self, self.playerID == player else { return }   // another player by now: theirs are sent by themselves
                    if let error {
                        self.ledger.forgetScore(board, score)
                        BKLog.say("services: submit \(lid) failed (\((error as NSError).code)), kept for later")
                    } else { self.unsent.sent(board, score) }
                }
            }
        }
    }

    // MARK: Game Center's own screens

    private func show(_ a: [String: Any], reply: @escaping BridgeHost.Reply) {
        let view = a.string("view", max: 20) ?? "dashboard"
        guard ["dashboard", "achievements", "leaderboard"].contains(view) else { return reply(.failure(.invalid("view"))) }
        var lid: String?
        if view == "leaderboard", let b = a.string("board", max: 100) {
            guard let id = ServiceIds.leaderboard(b) else { return reply(.failure(.invalid("board"))) }
            lid = id
        }
        if let busy { return reply(.failure(busy)) }
        guard let host else { return }
        let what = "show \(view)\(lid.map { " \($0)" } ?? "")"
        #if DEBUG
        if fake {
            BKLog.say("services: \(what) [stand-in, nothing shown]")
            return reply(.success([:]))
        }
        #endif
        BKLog.say("services: \(what)")
        // A board opens among friends. The overlay's own handler is not waited for: it is known not to come.
        if #available(iOS 26.0, macOS 26.0, *) {
            let point = accessPoint()
            switch view {
            case "achievements": point.trigger(state: .achievements) {}
            case "leaderboard":
                if let lid { point.trigger(leaderboardID: lid, playerScope: .friendsOnly, timeScope: .allTime, handler: nil) }
                else { point.trigger(state: .leaderboards) {} }
            default: point.trigger(state: .dashboard) {}
            }
            return reply(.success([:]))
        }
        let vc: GKGameCenterViewController
        switch view {
        case "achievements": vc = GKGameCenterViewController(state: .achievements)
        case "leaderboard":
            if let lid { vc = GKGameCenterViewController(leaderboardID: lid, playerScope: .friendsOnly, timeScope: .allTime) }
            else { vc = GKGameCenterViewController(state: .leaderboards) }
        default: vc = GKGameCenterViewController(state: .dashboard)
        }
        vc.gameCenterDelegate = self
        present(vc, over: host) { reply(.success([:])) }
    }

    /// Game Center's overlay comes up in the window that the access point knows, shown or not.
    private func accessPoint() -> GKAccessPoint {
        GKAccessPoint.shared.parentWindow = host?.view.window
        return GKAccessPoint.shared
    }

    /// Nil when an overlay may come up now, else why not.
    private var busy: BridgeHost.Failure? {
        guard signedIn else { return BridgeHost.Failure(code: "unavailable", message: "signed out") }
        guard let host, isFree(host) else { return BridgeHost.Failure(code: "unavailable", message: "busy") }
        return nil
    }

    /// Challenge friends to a track: Apple's own screen, for the challenge of that board.
    @available(iOS 26.0, macOS 26.0, *)
    private func challenge(_ a: [String: Any], reply: @escaping BridgeHost.Reply) {
        guard let board = a.string("board", max: 100), let id = GameCenterIds.challengeIds[board] else { return reply(.failure(.invalid("board"))) }
        if let busy { return reply(.failure(busy)) }
        #if DEBUG
        if fake {
            BKLog.say("services: challenge \(id) [stand-in, nothing shown]")
            return reply(.success([:]))
        }
        #endif
        guard activity?.challenges.contains(id) == true else {
            return reply(.failure(BridgeHost.Failure(code: "unavailable", message: "no such challenge")))
        }
        BKLog.say("services: challenge \(id)")
        accessPoint().trigger(challengeDefinitionID: id) {}
        reply(.success([:]))
    }

    /// Invite friends into the room: Apple's friend list, with the room's party code in the invitation.
    private func invite(_ answer: @escaping (Result<String, BridgeHost.Failure>) -> Void) {
        guard let room = rooms.room, !room.isPublic, let party = GameParty.code(room: room.code) else {
            return answer(.failure(BridgeHost.Failure(code: "unavailable", message: "no room")))
        }
        if let busy { return answer(.failure(busy)) }
        #if DEBUG
        if fake {
            BKLog.say("services: invite friends with party code \(party) [stand-in, nothing shown]")
            return answer(.success("menu"))
        }
        #endif
        guard #available(iOS 26.0, macOS 26.0, *), let running = activity?.activity(for: room.code) else {
            return answer(.failure(BridgeHost.Failure(code: "failed", message: "activity")))
        }
        BKLog.say("services: invite friends")
        accessPoint().trigger(gameActivity: running) {}
        answer(.success("menu"))
    }

    #if DEBUG
    /// The stand-in player, and what `-BKFakeSignIn` and `-BKFakeActivity` ask for.
    private func pretend() {
        func arg(_ name: String) -> String? {
            let all = ProcessInfo.processInfo.arguments
            return all.firstIndex(of: name).flatMap { $0 + 1 < all.count ? all[$0 + 1] : nil }
        }
        let signIn = { [weak self] in
            guard let self else { return }
            BKLog.say("services: stand-in player signed in (debug; nothing reaches Game Center)")
            self.setSignedIn(true, alias: "Debug Player", player: "debug")
            self.offerInvite()
            guard let a = arg("-BKFakeActivity")?.split(separator: "=", maxSplits: 1).map(String.init), a.count == 2,
                  let url = GameParty.link(activity: "bk.activity." + a[0], partyCode: a[1], properties: ["board": a[1]]) else { return }
            BKLog.say("services: Game Center opens bk.activity.\(a[0]) [stand-in]")
            self.open(url)
        }
        if let late = arg("-BKFakeSignIn").flatMap(Double.init) { DispatchQueue.main.asyncAfter(deadline: .now() + late, execute: signIn) } else { signIn() }
    }
    #endif

    func gameCenterViewControllerDidFinish(_ gameCenterViewController: GKGameCenterViewController) {
        #if os(macOS)
        GKDialogController.shared().dismiss(self)
        #else
        gameCenterViewController.dismiss(animated: true)
        #endif
    }

    /// The app is in front, with nothing of its own over the game.
    private func isFree(_ host: ScreenController) -> Bool {
        #if os(macOS)
        return NSApp.isActive && host.view.window?.attachedSheet == nil
        #else
        return host.presentedViewController == nil && UIApplication.shared.applicationState == .active
        #endif
    }

    private func present(_ vc: ScreenController, over host: ScreenController, done: (() -> Void)? = nil) {
        #if os(macOS)
        // On a Mac, Game Center's screens have a presenter of their own.
        if let screen = vc as? NSViewController & GKViewController {
            GKDialogController.shared().parentWindow = host.view.window
            GKDialogController.shared().present(screen)
        } else {
            host.presentAsSheet(vc)
        }
        done?()
        #else
        host.present(vc, animated: true, completion: done)
        #endif
    }
}
