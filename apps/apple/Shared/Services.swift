#if os(macOS)
import AppKit
typealias ScreenController = NSViewController
#else
import UIKit
typealias ScreenController = UIViewController
#endif
import GameKit

/// Only send capabilities to the page, never the player's age.
struct GameRestrictions: Equatable {
    let multiplayer: Bool
    let communication: Bool

    init(multiplayer: Bool = false, personalized: Bool = false, underage: Bool = false) {
        self.multiplayer = multiplayer
        communication = personalized || underage
    }

    static var current: GameRestrictions {
        let player = GKLocalPlayer.local
        return GameRestrictions(multiplayer: player.isMultiplayerGamingRestricted,
                                personalized: player.isPersonalizedCommunicationRestricted, underage: player.isUnderage)
    }

    /// A signed-out GKLocalPlayer can report multiplayer as restricted before or after a failed
    /// sign-in. Guest races use our server. Only a real player or an explicit denial can change
    /// the multiplayer limit. Still honor communication restrictions on guest names.
    func refreshed(authenticated: Bool, reported: GameRestrictions, error: Error? = nil) -> GameRestrictions {
        if let failure = error as NSError?, failure.domain == GKErrorDomain,
           let code = GKError.Code(rawValue: failure.code), code == .parentalControlsBlocked || code == .underage {
            return GameRestrictions(multiplayer: true, personalized: true)
        }
        if authenticated { return reported }
        return GameRestrictions(multiplayer: multiplayer, personalized: communication || reported.communication)
    }

    var fields: [String: Any] { ["multiplayerRestricted": multiplayer, "communicationRestricted": communication] }
}

/// Signing out and restarting must not clear a confirmed multiplayer restriction.
/// Keep only a local marker, separate from the player's save and iCloud.
struct MultiplayerLimit {
    private let file: URL

    init(folder: URL) { file = folder.appendingPathComponent("multiplayer-restricted") }

    var initial: GameRestrictions {
        let blocked = FileManager.default.fileExists(atPath: file.path)
        return GameRestrictions(multiplayer: blocked, personalized: blocked)
    }

    func setBlocked(_ blocked: Bool) {
        do {
            if blocked {
                try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                try Data().write(to: file, options: .atomic)
                var url = file, values = URLResourceValues()
                values.isExcludedFromBackup = true
                try url.setResourceValues(values)
            } else {
                try FileManager.default.removeItem(at: file)
            }
        } catch { BKLog.say("services: could not save multiplayer setting (\((error as NSError).code))") }
    }
}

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
/// and progress only forward. Game Center itself keeps the best score across challenge attempts.
struct ServiceLedger {
    private(set) var unlocked = Set<String>()
    private(set) var progress: [String: Double] = [:]

    /// Game Center's own record for the player, read at sign-in: web id to percent complete.
    mutating func seed(_ percents: [String: Double]) {
        for (id, p) in percents {
            if p >= 100 { unlocked.insert(id) } else if p > (progress[id] ?? 0) { progress[id] = p }
        }
    }

    // One banner for the whole race, including later challenge and cup results. Repeated app.state
    // notices (e.g. an online room update) don't start another race. Save sync on menus stays quiet.
    private var raceOnScreen = false
    private var bannerAvailable = false

    mutating func screenChanged(_ screen: String?) {
        if screen == "race" {
            if !raceOnScreen { bannerAvailable = true }
        } else if screen != "results" && screen != "onlineResults" && screen != "cupResults" {
            bannerAvailable = false
        }
        raceOnScreen = screen == "race"
    }

    enum Unlock { case banner, silent }
    mutating func unlock(_ id: String) -> Unlock? {
        guard unlocked.insert(id).inserted else { return nil }
        guard bannerAvailable else { return .silent }
        bannerAvailable = false
        return .banner
    }
    mutating func forgetUnlock(_ id: String) { unlocked.remove(id) }

    mutating func shouldProgress(_ id: String, _ percent: Double) -> Bool {
        guard !unlocked.contains(id), percent > (progress[id] ?? 0) else { return false }
        progress[id] = percent
        return true
    }

    mutating func reset() { self = ServiceLedger() }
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
    static let caps = ["services", "services.achievements", "services.leaderboards", "services.forget"]
    static let inviteKind = "gamecenter", inviteLabel = "Invite friends"
    static let accessPointScreens: Set<String> = ["title", "main"]

    private weak var bridge: BridgeHost?
    private weak var host: ScreenController?
    #if DEBUG
    private let fake: Bool
    var fakeRestrictions = GameRestrictions()
    var onFakeScore: ((String, Int) -> Void)?
    func fakeAccount(_ id: String?, loadingAchievements: Bool = false) {
        guard fake else { return }
        setSignedIn(false, player: nil)
        if loadingAchievements { playerID = id }
        else if let id { setSignedIn(true, player: id) }
    }
    #endif
    private var ledger = ServiceLedger()
    /// Ignore replies from before a sign-out or erase even if the same player has signed back in.
    private var scoreSession = UUID()
    private let rooms: RoomWatch, invites: Invites
    private var multiplayerLimit: MultiplayerLimit?
    private let open: (URL) -> Void
    /// `GameActivities`, where the system has them.
    private var activities: NSObject?
    private(set) var signedIn = false
    /// The authenticated player, including while the first achievement read is pending.
    private var playerID: String?
    /// Game Center's sign-in screen, waiting for the title or main menu.
    private var signInScreen: ScreenController?
    private var screen: String?
    private var accessPointOn = false
    #if os(iOS)
    private var dashboardButton: UIButton?
    private var dashboardLeft: NSLayoutConstraint?, dashboardRight: NSLayoutConstraint?
    private var dashboardTop: NSLayoutConstraint?, dashboardSize: NSLayoutConstraint?
    #endif
    private var started = false
    /// Only an explicitly unsatisfied path rules out opening a board. GameKit can still sign in offline.
    var offline = false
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
            bridge.addCaps(["services.challenges", "services.friends"])
            bridge.onRequest("services.challenge", cap: "services.challenges", sideEffect: true, gap: 0) { [weak s] a, reply in s?.challenge(a, reply: reply) }
        }
        bridge.onRequest("services.status", cap: "services") { [weak s] _, reply in
            s?.refreshRestrictions()
            reply(.success(s?.statusData ?? ["kind": "gamecenter", "signedIn": false]))
        }
        // A page sends every recorded achievement at once (32 at most), so the notices allow bursts.
        bridge.onNotice("achievement.unlock", cap: "services.achievements", perSecond: 100) { [weak s] a in s?.unlock(a) }
        bridge.onNotice("achievement.progress", cap: "services.achievements", perSecond: 100) { [weak s] a in s?.progress(a) }
        bridge.onNotice("leaderboard.submit", cap: "services.leaderboards", perSecond: 5) { [weak s] a in s?.submit(a) }
        bridge.onNotice("services.forget", cap: "services.forget") { [weak s] _ in
            guard let s else { return }
            s.scoreSession = UUID()
            #if DEBUG
            if s.fake { return }
            #endif
            // A previous installation may still have a queue containing the Game Center ID.
            // It is never replayed. Delete it along with the player's other online data.
            let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            try? FileManager.default.removeItem(at: folder.appendingPathComponent("unsent-times.json"))
        }
        bridge.onRequest("services.show", cap: "services", sideEffect: true, gap: 0) { [weak s] a, reply in
            guard let s else { return reply(.failure(BridgeHost.Failure(code: "unavailable", message: "gone"))) }
            s.show(a, reply: reply)
        }
        if !fake {
            let limit = MultiplayerLimit(folder: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0])
            s.multiplayerLimit = limit
            let initial = limit.initial
            rooms.restrictions = initial
            invites.apply(initial)
        }
        s.refreshRestrictions()
        s.start()
        return s
    }

    private func refreshRestrictions(error: Error? = nil) {
        #if DEBUG
        let authenticated = fake ? playerID != nil : GKLocalPlayer.local.isAuthenticated
        let reported = fake ? fakeRestrictions : GameRestrictions.current
        #else
        let authenticated = GKLocalPlayer.local.isAuthenticated
        let reported = GameRestrictions.current
        #endif
        let current = invites.restrictions.refreshed(authenticated: authenticated, reported: reported, error: error)
        guard current != invites.restrictions else { return }
        if current.multiplayer != invites.restrictions.multiplayer { multiplayerLimit?.setBlocked(current.multiplayer) }
        rooms.restrictions = current
        invites.apply(current)
        bridge?.send(event: "services.changed", data: statusData)
        bridge?.scheduleRebuild()
    }

    private var statusData: [String: Any] {
        var d = invites.restrictions.fields
        d["kind"] = "gamecenter"
        d["signedIn"] = signedIn
        if signedIn {
            let boards = challengeBoards
            d["challenges"] = !boards.isEmpty
            d["challengeBoards"] = boards
        }
        return d
    }

    private var challengeBoards: [String] {
        guard !invites.restrictions.multiplayer else { return [] }
        guard #available(iOS 26.0, macOS 26.0, *) else { return [] }
        #if DEBUG
        if fake { return Array(GameCenterIds.challengeIds.keys) }
        #endif
        guard let activity else { return [] }
        return GameCenterIds.challengeIds.compactMap { activity.challenges.contains($0.value) ? $0.key : nil }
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
        refreshRestrictions(error: error)
        if let vc {
            if !GKLocalPlayer.local.isAuthenticated { setSignedIn(false, player: nil) }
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
            setSignedIn(false, player: nil)
            return
        }
        signInScreen = nil
        let id = player.gamePlayerID
        if signedIn, playerID != id {
            // Another player signed in while the app was away: sign the last one out first, so nothing more is reported
            // for them and the page sends this player everything the save has earned.
            BKLog.say("services: a different Game Center player signed in")
            setSignedIn(false, player: nil)
        }
        BKLog.say("services: signed in to Game Center")
        // Time trials can finish before GameKit returns the achievements. Record the
        // authenticated account now, but keep achievement sync behind the preload.
        playerID = id
        // Read what Game Center already holds first, so nothing earned before shows its banner again.
        GKAchievement.loadAchievements { [weak self] list, error in
            DispatchQueue.main.async {
                // a later callback for another player has started its own read
                guard let self, self.authenticatedPlayer == id else { return }
                var percents: [String: Double] = [:]
                for a in list ?? [] where a.identifier.hasPrefix("bk.ach.") {
                    percents[String(a.identifier.dropFirst("bk.ach.".count))] = a.percentComplete
                }
                if let error { BKLog.say("services: could not read earlier achievements (\((error as NSError).code))") }
                self.ledger.reset()
                self.ledger.seed(percents)
                BKLog.say("services: \(percents.values.filter { $0 >= 100 }.count) achievements already earned")
                self.setSignedIn(true, player: id)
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
    private func setSignedIn(_ on: Bool, player: String?) {
        let changed = on != signedIn || playerID != player
        if !on { ledger.reset() }
        if changed {
            scoreSession = UUID()
            #if os(iOS)
            dashboardButton?.removeFromSuperview()
            dashboardButton = nil
            accessPointOn = false
            #endif
        }
        signedIn = on
        playerID = on ? player : nil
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
        ledger.screenChanged(s)
        updateAccessPoint()
        presentSignInIfOnMenu()
    }

    /// The app came back to the front, or the game moved between the phone and the TV.
    func refresh() {
        refreshRestrictions()
        updateAccessPoint()
        presentSignInIfOnMenu()
        if #available(iOS 26.0, macOS 26.0, *), signedIn { activity?.load() }
    }

    /// Stay clear of the game's language button (`.language-shortcut` in styles/main.css), which has the top right corner,
    /// or the top left one in Arabic. iOS sits beside it. Apple's own badge on the Mac only takes corners: it has the other one.
    func placeAccessPoint() {
        let languageIsLeft = GameLanguage.isRightToLeft
        #if os(macOS)
        #if DEBUG
        if fake { return }
        #endif
        let trailingIsRight = NSApp.userInterfaceLayoutDirection == .leftToRight
        GKAccessPoint.shared.location = languageIsLeft == trailingIsRight ? .topTrailing : .topLeading
        #else
        guard let dashboardButton, let view = dashboardButton.superview else { return }
        let small = view.bounds.width <= 620 || view.bounds.height <= 500
        let size: CGFloat = small ? 44 : 48, edge: CGFloat = small ? 12 : 20
        dashboardTop?.constant = edge
        dashboardSize?.constant = size
        dashboardButton.layer.cornerRadius = size / 2
        dashboardLeft?.constant = edge + size + 20
        dashboardRight?.constant = -(edge + size + 20)
        (languageIsLeft ? dashboardRight : dashboardLeft)?.isActive = false
        (languageIsLeft ? dashboardLeft : dashboardRight)?.isActive = true
        #endif
    }

    private func updateAccessPoint() {
        let on = signedIn && overlaysAllowed() && Services.accessPointScreens.contains(screen ?? "")
        guard on != accessPointOn else { return }
        accessPointOn = on
        BKLog.say("services: access point \(on ? "on" : "off") (screen \(screen ?? "none"))")
        #if os(macOS)
        #if DEBUG
        if fake { return }
        #endif
        if on { placeAccessPoint() }
        GKAccessPoint.shared.parentWindow = host?.view.window
        GKAccessPoint.shared.isActive = on
        #else
        // GameOverlayUI can keep the camera classified as backgrounded even after isActive
        // goes back to false. Keep the shortcut in our own window. Only a tap opens GameKit.
        if on, dashboardButton == nil, let view = host?.view { installDashboardButton(in: view) }
        if on { placeAccessPoint() }
        dashboardButton?.isHidden = !on
        #endif
    }

    #if os(iOS)
    private func installDashboardButton(in view: UIView) {
        let button = UIButton(type: .custom)
        button.accessibilityLabel = "Game Center"
        button.accessibilityIdentifier = "gameCenterDashboard"
        button.backgroundColor = UIColor.black.withAlphaComponent(0.65)
        button.tintColor = .white
        button.layer.borderWidth = 2
        button.layer.borderColor = UIColor.white.cgColor
        button.clipsToBounds = true
        button.setImage(UIImage(systemName: "gamecontroller.fill"), for: .normal)
        button.addAction(UIAction { [weak self] _ in
            guard let self, self.accessPointOn else { return }
            self.show(["view": "dashboard"]) { _ in }
        }, for: .touchUpInside)
        view.addSubview(button)
        button.translatesAutoresizingMaskIntoConstraints = false
        let area = view.safeAreaLayoutGuide
        var below = area.topAnchor
        // below an iPad window's controls, where the game puts its own buttons (GameViewController.windowInsets)
        if #available(iOS 26.0, *), view.traitCollection.userInterfaceIdiom == .pad {
            below = view.layoutGuide(for: .safeArea(cornerAdaptation: .vertical)).topAnchor
        }
        let size = button.widthAnchor.constraint(equalToConstant: 44), top = button.topAnchor.constraint(equalTo: below)
        dashboardLeft = button.leftAnchor.constraint(equalTo: area.leftAnchor)
        dashboardRight = button.rightAnchor.constraint(equalTo: area.rightAnchor)
        NSLayoutConstraint.activate([size, button.heightAnchor.constraint(equalTo: button.widthAnchor), top])
        dashboardSize = size
        dashboardTop = top
        dashboardButton = button
        #if DEBUG
        if fake { return }
        #endif
        GKLocalPlayer.local.loadPhoto(for: .small) { [weak self, weak button] photo, _ in
            DispatchQueue.main.async {
                guard let button, self?.dashboardButton === button, let photo else { return }
                button.setImage(nil, for: .normal)
                button.setBackgroundImage(photo, for: .normal)
            }
        }
    }
    #endif

    // MARK: achievements and scores

    private func unlock(_ a: [String: Any]) {
        guard let id = a.string("id", max: 100), let gid = ServiceIds.achievement(id) else {
            return BKLog.say("services: achievement.unlock for an unknown id, dropped")
        }
        guard currentPlayer != nil else { return BKLog.say("services: unlock \(gid) not sent (not signed in)") }
        guard let presentation = ledger.unlock(id) else {
            #if DEBUG
            BKLog.say("services: unlock \(gid) already reported")
            #endif
            return
        }
        #if DEBUG
        if fake { return BKLog.say("services: unlock \(gid) \(presentation) [stand-in, not sent]") }
        #endif
        let ach = GKAchievement(identifier: gid)
        ach.percentComplete = 100
        ach.showsCompletionBanner = presentation == .banner
        BKLog.say("services: unlock \(gid)")
        let session = scoreSession
        GKAchievement.report([ach]) { [weak self] error in
            guard let error else { return }
            DispatchQueue.main.async {
                guard let self, self.scoreSession == session else { return }
                self.ledger.forgetUnlock(id)   // the page sends it again on its next load
                BKLog.say("services: unlock \(gid) failed (\((error as NSError).code))")
            }
        }
    }

    private func progress(_ a: [String: Any]) {
        guard let id = a.string("id", max: 100), let gid = ServiceIds.achievement(id), let raw = a.number("percent"),
              let percent = ServiceIds.progress(id, percent: raw) else {
            return BKLog.say("services: achievement.progress with bad arguments, dropped")
        }
        guard currentPlayer != nil, ledger.shouldProgress(id, percent) else { return }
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

    /// A change of account can happen before GameKit's callback reaches us.
    private var authenticatedPlayer: String? {
        guard let playerID else { return nil }
        #if DEBUG
        if fake { return playerID }
        #endif
        let local = GKLocalPlayer.local
        return local.isAuthenticated && local.gamePlayerID == playerID ? playerID : nil
    }

    private var currentPlayer: String? { signedIn ? authenticatedPlayer : nil }

    private func submit(_ a: [String: Any]) {
        guard let board = a.string("board", max: 100), let lid = ServiceIds.leaderboard(board), let value = a.number("value"),
              let score = ServiceIds.score(board: board, value: value) else {
            return BKLog.say("services: leaderboard.submit with bad arguments or an impossible time, dropped")
        }
        // Each board backs a challenge. A submission can consume an attempt, even on a
        // later sign-in. GameKit handles offline delivery and tracks the personal best.
        guard authenticatedPlayer != nil else { return }
        #if DEBUG
        if fake {
            onFakeScore?(lid, score)
            return BKLog.say("services: submit \(lid) \(score) hundredths [stand-in, not sent]")
        }
        #endif
        GKLeaderboard.submitScore(score, context: 0, player: GKLocalPlayer.local, leaderboardIDs: [lid]) { error in
            if let error { BKLog.say("services: submit \(lid) failed (\((error as NSError).code))") }
        }
    }

    // MARK: Game Center's own screens

    private func show(_ a: [String: Any], reply: @escaping BridgeHost.Reply) {
        let view = a.string("view", max: 20) ?? "dashboard"
        if view == "playTogether", invites.restrictions.multiplayer { return reply(.failure(.init(code: "denied", message: "multiplayer"))) }
        let friends = view == "playTogether" || view == "addFriends"
        guard friends || ["dashboard", "achievements", "leaderboard"].contains(view) else { return reply(.failure(.invalid("view"))) }
        var lid: String?
        if view == "leaderboard", let b = a.string("board", max: 100) {
            guard let id = ServiceIds.leaderboard(b) else { return reply(.failure(.invalid("board"))) }
            lid = id
        }
        // Once the system overlay is up, trigger has no error channel and the game cannot dismiss it.
        if view == "leaderboard" && offline {
            return reply(.failure(BridgeHost.Failure(code: "unavailable", message: "offline")))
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
        if friends {
            guard #available(iOS 26.0, macOS 26.0, *), view == "addFriends" || activity?.canInvite == true else {
                return reply(.failure(BridgeHost.Failure(code: "unavailable", message: view)))
            }
            if view == "addFriends" { accessPoint().triggerForFriending(handler: nil) }
            else { accessPoint().triggerForPlayTogether(handler: nil) }
            return reply(.success([:]))
        }
        // A board opens among friends. The overlay's own handler is not waited for: it is known not to come.
        if #available(iOS 18.0, macOS 15.0, *) {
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
        guard currentPlayer != nil else { return BridgeHost.Failure(code: "unavailable", message: "signed out") }
        guard let host, isFree(host) else { return BridgeHost.Failure(code: "unavailable", message: "busy") }
        return nil
    }

    /// Challenge friends to a track: Apple's own screen, for the challenge of that board.
    @available(iOS 26.0, macOS 26.0, *)
    private func challenge(_ a: [String: Any], reply: @escaping BridgeHost.Reply) {
        guard !invites.restrictions.multiplayer else { return reply(.failure(.init(code: "denied", message: "multiplayer"))) }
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
        guard let room = rooms.room, !room.isPublic, GameParty.code(room: room.code) != nil else {
            return answer(.failure(BridgeHost.Failure(code: "unavailable", message: "no room")))
        }
        if let busy { return answer(.failure(busy)) }
        #if DEBUG
        if fake {
            BKLog.say("services: invite friends [stand-in, nothing shown]")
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
            self.setSignedIn(true, player: "debug")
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
