import XCTest

/// The online room as the app hears of it, the ways to invite, and the suggested name (docs/native/amendments-gamecenter.md).
final class GameRoomTests: XCTestCase {
    private func room(_ more: [String: Any] = [:]) -> [String: Any] {
        ["room": ["code": "BCDF", "url": "https://billionaire-kart.okgodoit.com/?room=BCDF", "public": false, "host": true, "members": 2, "capacity": 8,
                  "phase": "lobby", "title": "Sam’s room", "joined": NSNull(), "holdMs": 120_000].merging(more) { $1 }]
    }

    func testEveryoneWhoWatchesHearsEachChangeOnce() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true }), w = RoomWatch.attach(to: bridge)
        var one: [String?] = [], two: [Int?] = []
        w.observe { one.append($0?.code) }
        func say(_ a: [String: Any]) { bridge.handle(BridgeHost.json(["v": 1, "cmd": "room.state", "args": a])!, origin: "bkapp://game") { _ in } }
        say(room())
        w.observe { two.append($0?.members) }          // late, and told at once
        say(room())                                    // nothing new
        say(room(["code": "A&BC"]))
        say(room(["code": "BCDF\n"]))
        say(room(["members": 3, "joined": "Andy"]))
        XCTAssertEqual(w.room?.joined, "Andy")
        XCTAssertEqual(w.room?.hold, 120)
        say([:])                                       // unreadable: the room stays
        say(["room": ["code": "BCDF", "url": "javascript:1"]])
        say(["room": NSNull()])
        XCTAssertEqual(one, [nil, "BCDF", "BCDF", nil])
        XCTAssertEqual(two, [2, 3, nil])
    }

    /// The page says holdMs 0 for a room that only the Players screen opened (src/platform/rooms.js).
    func testARoomThatNobodyAskedForSaysNothingOutsideTheGame() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true }), rooms = RoomWatch.attach(to: bridge)
        rooms.heard(room(["members": 1, "holdMs": 0]))
        XCTAssertEqual(rooms.room?.code, "BCDF", "Game Center, SharePlay, and two iPhones held together can still share it")
        XCTAssertEqual(rooms.room?.calls, false)
        rooms.heard(room(["members": 1, "holdMs": 120_000]))
        XCTAssertEqual(rooms.room?.calls, true, "somebody was invited")
        rooms.heard(room(["public": true]))
        XCTAssertEqual(rooms.room?.calls, false, "strangers")
    }

    func testAnInvitationCanHaveDisplaysAndNoDrivers() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true }), rooms = RoomWatch.attach(to: bridge)
        rooms.heard(room(["members": 0, "displayOnly": true]))
        XCTAssertEqual(rooms.room?.members, 0)
        XCTAssertEqual(rooms.room?.displayOnly, true)
        rooms.heard(room(["members": 1, "displayOnly": true]))
        XCTAssertEqual(rooms.room?.members, 1)
        rooms.heard(room(["members": 2]))
        XCTAssertEqual(rooms.room?.displayOnly, false)
    }

    @MainActor func testNewDocumentCannotAdvertiseTheLastPagesRoom() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true }), rooms = RoomWatch.attach(to: bridge)
        let home = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: home) }
        let versions = GameVersions(shipped: home, dir: home.appendingPathComponent("game"), origin: "https://site.test")
        let loader = LoadController(config: ShellConfig(), bridge: bridge, versions: versions)
        var codes: [String?] = [], screen: String?, endedOn: String?
        rooms.observe { codes.append($0?.code) }
        loader.onScreen = { screen = $0 }
        loader.onPageEnded = { [weak loader] _ in endedOn = loader?.lastScreen }
        rooms.heard(room())
        bridge.handle(#"{"v":1,"cmd":"app.state","args":{"screen":"onlineJoin","scanning":true}}"#,
                      origin: ShellConfig.bundledOrigin) { _ in }
        XCTAssertTrue(loader.scanning)
        loader.wentToBackground()
        loader.webContentCrashed()
        XCTAssertEqual(endedOn, "onlineJoin")  // diagnostics keep the old screen
        XCTAssertNil(screen)
        XCTAssertFalse(loader.scanning)
        XCTAssertNil(rooms.room)
        loader.cameToForeground(after: 10)
        bridge.pageChanged()  // replacement document committed
        loader.didCommit()
        XCTAssertEqual(codes, [nil, "BCDF", nil])
        rooms.heard(room())   // server restored the seat
        XCTAssertEqual(codes, [nil, "BCDF", nil, "BCDF"])
        bridge.pageChanged()  // a direct reload, without a crash
        XCTAssertNil(rooms.room)
    }

    func testWaysToInviteKeepTheirOrderAndAnswer() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true }), i = Invites.attach(to: bridge)
        bridge.shellFields = { i.shellFields }
        var anchor: CGRect?
        i.offer("shareplay", label: "SharePlay") { _, answer in answer(.failure(.invalid("no"))) }
        i.offer("gamecenter", label: "Invite friends") { a, answer in anchor = a; answer(.success("menu")) }
        XCTAssertEqual((i.shellFields["invites"] as? [[String: String]])?.map { $0["kind"] }, ["gamecenter", "shareplay"])
        XCTAssertTrue(bridge.script().contains("\"label\":\"Invite friends\""))
        func open(_ kind: String) -> String {
            var text = ""
            bridge.handle(#"{"v":1,"id":4,"cmd":"invite.open","args":{"kind":"\#(kind)","anchor":{"x":10,"y":20,"w":100,"h":40}}}"#, origin: "bkapp://game") { text = $0 ?? "" }
            return text
        }
        XCTAssertTrue(open("gamecenter").contains("\"result\":\"menu\""))
        XCTAssertEqual(anchor, CGRect(x: 10, y: 20, width: 100, height: 40))
        bridge.isForeground = { false }
        XCTAssertTrue(open("gamecenter").contains("denied"))
        bridge.isForeground = { true }
        i.withdraw("gamecenter")
        XCTAssertTrue(open("gamecenter").contains("unavailable"))
    }

    func testScreenTimeAppliesBeforeSignInAndCanChangeWhileAway() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let invites = Invites.attach(to: bridge), rooms = RoomWatch.attach(to: bridge)
        bridge.shellFields = { invites.shellFields }
        var opened = 0
        invites.offer("shareplay", label: "SharePlay") { _, answer in opened += 1; answer(.success("menu")) }
        func open() {
            bridge.handle(#"{"v":1,"id":1,"cmd":"invite.open","args":{"kind":"shareplay"}}"#, origin: ShellConfig.bundledOrigin) { _ in }
        }
        rooms.heard(room())
        open()
        XCTAssertEqual(opened, 1)
        invites.suggest(name: "Sam", from: .player)
        let limited = GameRestrictions(multiplayer: true, underage: true)
        rooms.restrictions = limited
        invites.apply(limited)
        XCTAssertNil(rooms.room)
        rooms.heard(room())
        XCTAssertNil(rooms.room)
        XCTAssertNil(invites.suggestedName)
        XCTAssertEqual(invites.shellFields["invites"] as? [[String: String]], [])
        XCTAssertTrue(bridge.script().contains(#""multiplayerRestricted":true"#))
        XCTAssertTrue(bridge.script().contains(#""communicationRestricted":true"#))
        XCTAssertFalse(bridge.script().contains("underage"))
        open()
        XCTAssertEqual(opened, 1)
        rooms.restrictions = GameRestrictions(personalized: true)
        invites.apply(rooms.restrictions)
        invites.suggest(name: "Sam", from: .player)
        XCTAssertNil(invites.suggestedName)
        rooms.heard(room(["joined": "Andy"]))
        XCTAssertEqual(rooms.room?.title, "Billionaire Kart")
        XCTAssertNil(rooms.room?.joined)
        open()
        XCTAssertEqual(opened, 2)
        invites.apply(GameRestrictions())
        invites.suggest(name: "Sam", from: .player)
        XCTAssertEqual(invites.suggestedName, "Sam")
    }

    func testTheSuggestedName() {
        XCTAssertEqual(Invites.tidy("  Max\n Power "), "Max Power")
        XCTAssertEqual(Invites.tidy("Maximilian Powerhouse"), "Maximilian Power")
        XCTAssertEqual(Invites.tidy("123456789012345👨‍👩‍👧x"), "123456789012345")     // never half of a character, and nothing after it
        XCTAssertNil(Invites.tidy(" \n"))
        let bridge = BridgeHost(isAllowedOrigin: { _ in true }), i = Invites.attach(to: bridge)
        bridge.shellFields = { i.shellFields }
        i.suggest(name: "SystemAccount", from: .computer)
        i.suggest(name: "SystemAlias", from: .gameCenter)
        XCTAssertNil(i.suggestedName)
        XCTAssertTrue(i.shellFields["suggestedName"] is NSNull)
        XCTAssertFalse(bridge.script().contains("SystemAccount"))
        XCTAssertFalse(bridge.script().contains("SystemAlias"))
        i.suggest(name: " Racer 1 ", from: .player)
        i.suggest(name: "SystemAlias", from: .gameCenter)
        i.suggest(name: nil, from: .gameCenter)
        XCTAssertEqual(i.suggestedName, "Racer 1")
        i.suggest(name: nil, from: .player)
        XCTAssertNil(i.suggestedName)
    }
}
