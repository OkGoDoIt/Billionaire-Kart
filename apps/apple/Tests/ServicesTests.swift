import XCTest

/// Game Center (3.6.12, 7.1): web ids map to the ids BillionaireKart.gamekit defines, times become hundredths, and
/// the reported-set sends each thing once.
final class ServicesTests: XCTestCase {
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

    func testLedgerSendsEachThingOnce() {
        var l = ServiceLedger()
        l.seed(["first_race": 100, "wins_25": 40])
        XCTAssertFalse(l.shouldUnlock("first_race"))           // Game Center already has it: no second banner
        XCTAssertTrue(l.shouldUnlock("first_win"))
        XCTAssertFalse(l.shouldUnlock("first_win"))
        l.forgetUnlock("first_win")                            // a report failed: the next page load tries again
        XCTAssertTrue(l.shouldUnlock("first_win"))
        XCTAssertFalse(l.shouldProgress("wins_25", 40))
        XCTAssertTrue(l.shouldProgress("wins_25", 44))
        XCTAssertFalse(l.shouldProgress("wins_25", 41))        // never backwards
        XCTAssertFalse(l.shouldProgress("first_race", 50))     // earned already
        XCTAssertTrue(l.shouldSubmit("tt150_davos", 9_500))
        XCTAssertFalse(l.shouldSubmit("tt150_davos", 9_500))
        XCTAssertFalse(l.shouldSubmit("tt150_davos", 9_600))   // slower
        XCTAssertTrue(l.shouldSubmit("tt150_davos", 9_400))
        l.forgetScore("tt150_davos", 9_500)                    // an older one failed: the newer one stands
        XCTAssertFalse(l.shouldSubmit("tt150_davos", 9_400))
        l.forgetScore("tt150_davos", 9_400)
        XCTAssertTrue(l.shouldSubmit("tt150_davos", 9_400))
        l.reset()
        XCTAssertTrue(l.shouldUnlock("first_race"))
    }

    func testATimeSetWhileSignedOutWaitsForItsPlayer() {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("unsent-\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: file) }
        var u = UnsentScores.read(file)
        XCTAssertEqual(u.scores, [:])
        u.add("tt150_davos", 9_500); u.add("tt150_davos", 9_400); u.add("tt150_davos", 9_600)
        u.write(file)
        u = UnsentScores.read(file)                            // the app was closed meanwhile
        XCTAssertEqual(u.scores, ["tt150_davos": 9_400])
        u.signedIn("A"); XCTAssertEqual(u.scores.count, 1)     // the first player to sign in: theirs
        u.sent("tt150_davos", 9_500); XCTAssertEqual(u.scores.count, 1)   // an older one arrived: the better one still waits
        u.sent("tt150_davos", 9_400); XCTAssertEqual(u.scores, [:])
        u.add("tt150_davos", 9_300)
        u.signedIn("A"); XCTAssertEqual(u.scores.count, 1)
        u.signedIn("B"); XCTAssertEqual(u.scores, [:])         // somebody else's phone now
    }
}
