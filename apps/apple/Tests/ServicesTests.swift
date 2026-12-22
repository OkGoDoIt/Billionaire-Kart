import XCTest
import GameKit
#if os(iOS)
import UIKit
#endif

/// Game Center (3.6.12, 7.1): web ids map to the ids BillionaireKart.gamekit defines, times become hundredths, and
/// the reported-set sends each thing once.
final class ServicesTests: XCTestCase {
    func testGuestMultiplayerDoesNotRequireGameCenter() {
        let guest = GameRestrictions(), unavailable = GameRestrictions(multiplayer: true, personalized: true)
        let cancelled = NSError(domain: GKErrorDomain, code: GKError.Code.cancelled.rawValue)
        for error: Error? in [nil, cancelled, URLError(.notConnectedToInternet)] {
            let limits = guest.refreshed(authenticated: false, reported: unavailable, error: error)
            XCTAssertFalse(limits.multiplayer)
            XCTAssertTrue(limits.communication)
        }
        for code in [GKError.Code.parentalControlsBlocked, .underage] {
            let denied = NSError(domain: GKErrorDomain, code: code.rawValue)
            XCTAssertTrue(guest.refreshed(authenticated: false, reported: guest, error: denied).multiplayer)
            XCTAssertFalse(guest.refreshed(authenticated: false, reported: unavailable,
                                           error: NSError(domain: "other", code: denied.code)).multiplayer)
        }
    }

    func testConfirmedRestrictionSurvivesColdLaunchUntilLifted() {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let limit = MultiplayerLimit(folder: folder)
        XCTAssertFalse(limit.initial.multiplayer)
        limit.setBlocked(true)
        let afterRestart = MultiplayerLimit(folder: folder).initial
        XCTAssertTrue(afterRestart.refreshed(authenticated: false, reported: GameRestrictions()).multiplayer)
        let lifted = afterRestart.refreshed(authenticated: true, reported: GameRestrictions())
        limit.setBlocked(lifted.multiplayer)
        XCTAssertFalse(MultiplayerLimit(folder: folder).initial.multiplayer)
    }

    #if DEBUG
    #if os(iOS)
    @MainActor func testDashboardStaysInTheGameWindowAndOffTheCamera() {
        let host = ScreenController(), bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let services = Services.attach(to: bridge, host: host, fake: true, rooms: RoomWatch.attach(to: bridge),
                                       invites: Invites.attach(to: bridge), open: { _ in })
        services.screenChanged("title")
        let button = host.view.subviews.first { $0.accessibilityIdentifier == "gameCenterDashboard" } as? UIButton
        XCTAssertEqual(button?.isHidden, false)
        XCTAssertTrue(button?.allControlEvents.contains(.touchUpInside) == true)
        services.screenChanged("onlineJoin")
        XCTAssertEqual(button?.isHidden, true)
        XCTAssertTrue(services.signedIn)
        services.screenChanged("main")
        XCTAssertEqual(button?.isHidden, false)
        services.overlaysAllowed = { false }
        services.refresh()
        XCTAssertEqual(button?.isHidden, true)
        services.overlaysAllowed = { true }
        services.refresh()
        XCTAssertEqual(button?.isHidden, false)
        services.screenChanged(nil)
        XCTAssertEqual(button?.isHidden, true)
    }

    /// The game's language button has the top right corner, and the top left one in Arabic. Its size and margin
    /// follow the breakpoints of .language-shortcut in styles/main.css.
    @MainActor func testDashboardSitsBesideTheLanguageButton() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).bundle")
        defer {
            GameLanguage.use(nil)
            try? FileManager.default.removeItem(at: folder)
        }
        for tag in ["ar", "es"] { try FileManager.default.createDirectory(at: folder.appendingPathComponent(tag + ".lproj"), withIntermediateDirectories: true) }
        let app = try XCTUnwrap(Bundle(url: folder))
        let host = ScreenController(), bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let services = Services.attach(to: bridge, host: host, fake: true, rooms: RoomWatch.attach(to: bridge),
                                       invites: Invites.attach(to: bridge), open: { _ in })
        GameLanguage.use("es", in: app)
        services.screenChanged("main")
        let button = try XCTUnwrap(host.view.subviews.first { $0.accessibilityIdentifier == "gameCenterDashboard" })
        for (width, height, size, edge) in [(402.0, 874.0, 44.0, 12.0), (874, 402, 44, 12), (1024, 1366, 48, 20)] {
            host.view.frame = CGRect(x: 0, y: 0, width: width, height: height)
            for tag in ["es", "ar", "es"] {
                GameLanguage.use(tag, in: app)
                services.placeAccessPoint()
                host.view.layoutIfNeeded()
                XCTAssertEqual(button.frame.size, CGSize(width: size, height: size))
                XCTAssertEqual(button.frame.minY, edge, accuracy: 0.5)
                XCTAssertEqual(tag == "ar" ? button.frame.minX : width - button.frame.maxX, edge + size + 20, accuracy: 0.5, tag)
            }
        }
    }
    #endif

    @MainActor func testScreenTimeChangesWhileAwayReachTheCurrentPageAndTheNextOne() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let invites = Invites.attach(to: bridge), rooms = RoomWatch.attach(to: bridge)
        bridge.shellFields = { invites.shellFields }
        let host = ScreenController()
        let services = Services.attach(to: bridge, host: host, fake: true, rooms: rooms, invites: invites, open: { _ in })
        func status() -> String {
            var text = ""
            bridge.handle(#"{"v":1,"id":1,"cmd":"services.status","args":{}}"#, origin: ShellConfig.bundledOrigin) { text = $0 ?? "" }
            return text
        }
        services.fakeAccount(nil)
        services.fakeRestrictions = GameRestrictions(multiplayer: true, underage: true)
        services.refresh()
        XCTAssertTrue(status().contains(#""multiplayerRestricted":false"#))
        XCTAssertTrue(bridge.script().contains(#""multiplayerRestricted":false"#))
        XCTAssertFalse(rooms.restrictions.multiplayer)
        // An authenticated account's limits apply even before achievements finish loading.
        services.fakeAccount("restricted", loadingAchievements: true)
        services.refresh()
        XCTAssertEqual(rooms.restrictions, services.fakeRestrictions)
        XCTAssertTrue(bridge.pending.last(where: { $0.ev == "services.changed" })?.text.contains(#""communicationRestricted":true"#) == true)
        XCTAssertTrue(bridge.script().contains(#""multiplayerRestricted":true"#))
        XCTAssertTrue(status().contains(#""multiplayerRestricted":true"#))
        services.fakeAccount(nil)
        services.fakeRestrictions = GameRestrictions()
        XCTAssertTrue(status().contains(#""multiplayerRestricted":true"#))
        services.fakeAccount("unrestricted")
        XCTAssertTrue(status().contains(#""communicationRestricted":false"#))
        XCTAssertFalse(rooms.restrictions.multiplayer)
    }
    #endif

    func testAchievementIdsMapOnlyKnownOnes() {
        XCTAssertEqual(GameCenterIds.achievements.count, 32)
        XCTAssertEqual(Set(GameCenterIds.achievements).count, 32)
        XCTAssertEqual(ServiceIds.achievement("first_race"), "bk.ach.first_race")
        XCTAssertEqual(ServiceIds.achievement("diversified"), "bk.ach.diversified")
        XCTAssertNil(ServiceIds.achievement("nope"))
        XCTAssertNil(ServiceIds.achievement("bk.ach.first_race"))
        XCTAssertNil(ServiceIds.achievement("FIRST_RACE"))
        XCTAssertNil(ServiceIds.achievement(""))
        XCTAssertTrue(GameCenterIds.progress.isSubset(of: Set(GameCenterIds.achievements)))
    }

    func testEveryKnownIdMapsToADistinctGameCenterId() {
        let ach = GameCenterIds.achievements.compactMap(ServiceIds.achievement)
        let boards = GameCenterIds.boardFloorMs.keys.compactMap(ServiceIds.leaderboard)
        XCTAssertEqual(ach.count, GameCenterIds.achievements.count)
        XCTAssertEqual(boards.count, GameCenterIds.boardFloorMs.count)
        XCTAssertEqual(Set(ach + boards).count, ach.count + boards.count)
        for id in ach + boards {   // Game Center ids: letters, digits, '.', '_', '-'; at most 100 characters
            XCTAssertTrue(id.hasPrefix("bk."), id)
            XCTAssertLessThanOrEqual(id.count, 100, id)
            XCTAssertNotNil(id.range(of: #"^[A-Za-z0-9._-]+$"#, options: .regularExpression), id)
        }
        XCTAssertTrue(boards.allSatisfy { $0.range(of: "^bk\\.tt150_[a-z_]+$", options: .regularExpression) != nil })   // App Store Connect refuses a hyphen
        XCTAssertTrue(GameCenterIds.boardFloorMs.values.allSatisfy { $0 > 0 && $0 < GameCenterIds.boardMaxMs })
    }

    #if DEBUG
    @MainActor
    func testOfflineBoardDoesNotReachGameCenter() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true }), host = ScreenController()
        let services = Services.attach(to: bridge, host: host, fake: true, rooms: RoomWatch.attach(to: bridge),
                                       invites: Invites.attach(to: bridge), open: { _ in })
        func show() -> String {
            var answer = ""
            bridge.handle(#"{"v":1,"id":1,"cmd":"services.show","args":{"view":"leaderboard","board":"tt150_davos"}}"#,
                          origin: "bkapp://game") { answer = $0 ?? "" }
            return answer
        }
        withExtendedLifetime(host) {
            services.offline = true
            XCTAssertTrue(show().contains(#""message":"offline""#))
            services.offline = false
            // A headless test runner may be inactive, but the network must no longer veto the request.
            let reply = show()
            XCTAssertTrue(reply.contains(#""ok":true"#) || reply.contains(#""message":"busy""#), reply)
        }
    }
    #endif

    func testLeaderboardIdsAndScores() {
        XCTAssertEqual(GameCenterIds.boardFloorMs.count, 13)
        XCTAssertEqual(ServiceIds.leaderboard("tt150_davos"), "bk.tt150_davos")
        XCTAssertEqual(ServiceIds.leaderboard("tt150_silicon-valley"), "bk.tt150_silicon_valley")
        XCTAssertEqual(ServiceIds.leaderboard("tt150_apple-park"), "bk.tt150_cupertino")   // no company's name in an id that can never change
        XCTAssertNil(ServiceIds.leaderboard("tt100_apple-park"))
        XCTAssertNil(ServiceIds.leaderboard("apple-park"))
        let floor = GameCenterIds.boardFloorMs["tt150_apple-park"]!
        XCTAssertEqual(ServiceIds.score(board: "tt150_apple-park", value: 102_736), 10_274)   // 1:42.736 -> 1:42.74
        XCTAssertEqual(ServiceIds.score(board: "tt150_apple-park", value: 102_734), 10_273)
        XCTAssertEqual(ServiceIds.score(board: "tt150_apple-park", value: Double(floor)), floor / 10)
        XCTAssertNil(ServiceIds.score(board: "tt150_apple-park", value: Double(floor - 1)))       // faster than anyone drives
        XCTAssertNil(ServiceIds.score(board: "tt150_apple-park", value: 102_736.5))              // not whole milliseconds
        XCTAssertNil(ServiceIds.score(board: "tt150_apple-park", value: Double(GameCenterIds.boardMaxMs + 1)))
        XCTAssertNil(ServiceIds.score(board: "tt150_apple-park", value: .infinity))
        XCTAssertNil(ServiceIds.score(board: "tt150_nowhere", value: 102_736))
    }

    func testProgressOnlyForCountingAchievements() {
        XCTAssertEqual(ServiceIds.progress("wins_25", percent: 48), 48)
        XCTAssertNil(ServiceIds.progress("first_race", percent: 50))
        XCTAssertNil(ServiceIds.progress("wins_25", percent: 0))
        XCTAssertNil(ServiceIds.progress("wins_25", percent: 100))
        XCTAssertNil(ServiceIds.progress("wins_25", percent: .nan))
    }

    func testOneBannerAcrossRaceAndResultsWithoutLosingUnlocks() {
        var ledger = ServiceLedger()
        ledger.seed(["stalled": 100])
        XCTAssertEqual(ledger.unlock("coins_1000"), .silent)   // sign-in sync
        ledger.screenChanged("race")
        XCTAssertNil(ledger.unlock("stalled"))                 // already earned
        XCTAssertEqual(ledger.unlock("rocket_start"), .banner)
        ledger.screenChanged("race")
        XCTAssertEqual(ledger.unlock("clean_audit"), .silent)
        XCTAssertEqual(ledger.unlock("first_race"), .silent)
        XCTAssertEqual(ledger.unlock("first_win"), .silent)
        ledger.screenChanged("results")
        XCTAssertEqual(ledger.unlock("challenge_beaten"), .silent)
        XCTAssertEqual(ledger.unlock("cup_seed"), .silent)
        ledger.forgetUnlock("rocket_start")
        XCTAssertEqual(ledger.unlock("rocket_start"), .silent) // retry
        XCTAssertEqual(ledger.unlocked.count, 8)

        ledger.screenChanged("race")
        ledger.screenChanged("onlineResults")                  // online reports after the screen changes
        XCTAssertEqual(ledger.unlock("going_public"), .banner)
        XCTAssertEqual(ledger.unlock("unicorn_status"), .silent)
        ledger.screenChanged("race")
        ledger.screenChanged("main")
        XCTAssertEqual(ledger.unlock("wins_25"), .silent)
        ledger.screenChanged("race")
        ledger.reset()
        XCTAssertEqual(ledger.unlock("first_win"), .silent)    // different account
    }

    func testLedgerSendsEachThingOnce() {
        var l = ServiceLedger()
        l.seed(["first_race": 100, "wins_25": 40])
        XCTAssertNil(l.unlock("first_race"))           // Game Center already has it: no second banner
        XCTAssertNotNil(l.unlock("first_win"))
        XCTAssertNil(l.unlock("first_win"))
        l.forgetUnlock("first_win")                            // a report failed: the next page load tries again
        XCTAssertNotNil(l.unlock("first_win"))
        XCTAssertFalse(l.shouldProgress("wins_25", 40))
        XCTAssertTrue(l.shouldProgress("wins_25", 44))
        XCTAssertFalse(l.shouldProgress("wins_25", 41))        // never backwards
        XCTAssertFalse(l.shouldProgress("first_race", 50))     // earned already
        XCTAssertNil(l.unlock("first_race"))
        l.reset()
        XCTAssertNotNil(l.unlock("first_race"))
    }

    #if DEBUG
    @MainActor func testOnlyCurrentAttemptsReachGameCenterEvenBeforeChallengesLoad() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true }), host = ScreenController()
        let services = Services.attach(to: bridge, host: host, fake: true, rooms: RoomWatch.attach(to: bridge),
                                       invites: Invites.attach(to: bridge), open: { _ in })
        var scores: [Int] = []
        services.onFakeScore = { board, score in
            XCTAssertEqual(board, "bk.tt150_davos")
            scores.append(score)
        }
        func finish(_ time: Int) {
            bridge.handle(#"{"v":1,"cmd":"leaderboard.submit","args":{"board":"tt150_davos","value":\#(time)}}"#,
                          origin: ShellConfig.bundledOrigin) { _ in }
        }
        // The invitation UI can't offer challenges yet. Equal and slower finishes still count.
        services.fakeRestrictions = GameRestrictions(multiplayer: true)
        services.refresh()
        services.offline = true
        finish(95_000)
        finish(95_000)
        finish(96_000)
        services.fakeAccount(nil)
        finish(94_000)
        // Signed in, but the achievement preload hasn't returned yet. The fifth
        // notice must count now, without replaying the finish while signed out.
        services.fakeAccount("another player", loadingAchievements: true)
        XCTAssertFalse(services.signedIn)
        XCTAssertEqual(scores, [9500, 9500, 9600])
        finish(97_000)
        XCTAssertEqual(scores, [9500, 9500, 9600, 9700])
        services.fakeAccount("another player")
        services.offline = false
        services.refresh()
        XCTAssertEqual(scores, [9500, 9500, 9600, 9700])
    }
    #endif

    /// Every room code must make a code that Apple takes, and lead back to its room on the other phone.
    func testEveryRoomHasAPartyCode() {
        XCTAssertEqual(GameParty.code(room: "BBBB"), "000-000")
        XCTAssertEqual(GameParty.code(room: "BCDF"), "000-443")   // the website reads the same (docs/native/amendments-gamecenter.md)
        XCTAssertEqual(GameParty.code(room: "ZZZZ"), "159-999")
        for n in stride(from: 0, to: 160_000, by: 7) {
            let room = String([8000, 400, 20, 1].map { GameParty.letters[n / $0 % 20] })
            guard let code = GameParty.code(room: room) else { return XCTFail(room) }
            XCTAssertEqual(GameParty.room(code: code), room)
            if #available(iOS 26.0, macOS 26.0, *), n % 49 == 0 { XCTAssertTrue(GKGameActivity.isValidPartyCode(code), code) }
        }
        for bad in ["", "BCD", "BCDFG", "ABCD", "bcdf", "B-DF"] { XCTAssertNil(GameParty.code(room: bad), bad) }
        for other in ["160-000", "2MP4-9CMF", "12-34", "0000-0443", "000443", "000-44", "٠٠٠-٤٤٣"] { XCTAssertNil(GameParty.room(code: other), other) }
    }

    func testWhereAnActivityLeads() {
        func link(_ id: String, _ code: String? = nil, _ p: [String: String] = [:]) -> String? {
            GameParty.link(activity: id, partyCode: code, properties: p)?.absoluteString.replacingOccurrences(of: GameParty.site, with: "")
        }
        XCTAssertEqual(link("bk.activity.friends", "000-443"), "?a=bk.activity.friends&c=000-443")
        XCTAssertEqual(link("bk.activity.friends", "2MP4-9CMF"), "?a=bk.activity.friends&c=2MP4-9CMF")   // begun in the Games app
        XCTAssertEqual(link("bk.activity.friends"), "?go=friends")
        for bad in ["x&go=menu", "00-444", "BC-DF", "000443", "٠٠٠-٤٤٣", "2222222-3333333"] {
            XCTAssertNil(link("bk.activity.friends", bad), bad)
        }
        XCTAssertEqual(link("bk.activity.trial", nil, ["board": "bk.tt150_cupertino"]), "?go=trial&track=apple-park&cc=150")
        XCTAssertEqual(link("bk.activity.trial", nil, ["board": "bk.tt150_nowhere"]), "?go=trial")
        XCTAssertNil(link("bk.activity.other", "000-443"))
        for id in GameCenterIds.boardIds.values {
            let url = GameParty.link(activity: "bk.activity.trial", partyCode: nil, properties: ["board": id])!
            XCTAssertNotNil(LinkRouter(liveOrigin: ShellConfig.releaseLiveOrigin).translate(url), id)   // as a link from anywhere
        }
        XCTAssertEqual(Set(GameCenterIds.challengeIds.keys), Set(GameCenterIds.boardIds.keys))
        XCTAssertEqual(Set(GameCenterIds.challengeIds.values).count, GameCenterIds.challengeIds.count)
    }

    func testTheActivityLivesAsLongAsItsRoom() {
        let t = Date()
        // begun with an invitation from the room
        var own = PartySeat(activity: 0, code: "000-443", inRoom: "BCDF", now: t)
        XCTAssertTrue(own.follow("BCDF", at: t))
        XCTAssertFalse(own.follow(nil, at: t))
        // tapped on another phone: through the title, perhaps out of another room, and into its own
        var friend = PartySeat(activity: 0, code: "000-443", inRoom: "GHJK", now: t)
        XCTAssertTrue(friend.follow(nil, at: t.addingTimeInterval(5)))
        XCTAssertTrue(friend.follow("BCDF", at: t.addingTimeInterval(9)))
        XCTAssertTrue(friend.follow("BCDF", at: t.addingTimeInterval(900)))
        XCTAssertFalse(friend.follow("GHJK", at: t.addingTimeInterval(901)))
        // Apple's own code: the room is the one the player lands in
        var apple = PartySeat(activity: 0, code: "2MP4-9CMF", inRoom: nil, now: t)
        XCTAssertNil(apple.room)
        XCTAssertTrue(apple.follow("KLMN", at: t.addingTimeInterval(5)))
        XCTAssertEqual(apple.room, "KLMN")
        // the room was gone: one entered much later is another matter
        var late = PartySeat(activity: 0, code: "2MP4-9CMF", inRoom: nil, now: t)
        XCTAssertFalse(late.follow("KLMN", at: t.addingTimeInterval(600)))
    }
}
