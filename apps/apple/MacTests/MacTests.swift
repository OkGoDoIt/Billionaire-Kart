import XCTest
import Carbon.HIToolbox

/// What the Mac app decides by itself: where its window goes, how full screen is asked for, and where a picture is saved.
final class MacTests: XCTestCase {
    private let laptop = CGRect(x: 0, y: 70, width: 1512, height: 870)
    private let monitor = CGRect(x: 1512, y: 0, width: 2560, height: 1415)

    func testTheFirstWindowIsSixteenByTenInTheMiddle() {
        let big = WindowPlace.start(saved: nil, areas: [monitor], titleBar: 32)
        XCTAssertEqual(big.frame.size, CGSize(width: 1280, height: 832))
        XCTAssertEqual(big.frame.midX, monitor.midX, accuracy: 1)
        XCTAssertFalse(big.fullScreen)
        let small = WindowPlace.start(saved: nil, areas: [laptop], titleBar: 32)
        XCTAssertTrue(laptop.contains(small.frame))
        XCTAssertEqual(small.width / (small.height - 32), 1.6, accuracy: 0.01)
    }

    func testARememberedWindowComesBackWhole() {
        let was = WindowPlace(CGRect(x: 2000, y: 200, width: 1000, height: 700), fullScreen: true)
        XCTAssertEqual(WindowPlace.start(saved: was, areas: [laptop, monitor], titleBar: 32), was)
        // half off the screen: moved back onto it; too big for it: made to fit
        let off = WindowPlace.start(saved: WindowPlace(CGRect(x: 1300, y: -300, width: 1000, height: 700), fullScreen: false), areas: [laptop], titleBar: 32)
        XCTAssertTrue(laptop.contains(off.frame))
        XCTAssertEqual(off.frame.size, CGSize(width: 1000, height: 700))
        let huge = WindowPlace.start(saved: WindowPlace(CGRect(x: 100, y: 100, width: 2560, height: 1415), fullScreen: false), areas: [laptop], titleBar: 32)
        XCTAssertEqual(huge.frame, laptop)
    }

    func testAWindowOnAScreenThatIsGoneStartsOver() {
        let was = WindowPlace(CGRect(x: 2000, y: 200, width: 1000, height: 700), fullScreen: true)
        let now = WindowPlace.start(saved: was, areas: [CGRect(x: 0, y: 70, width: 1440, height: 800)], titleBar: 32)
        XCTAssertNotEqual(now.frame, was.frame)
        XCTAssertTrue(now.fullScreen)
        XCTAssertNil(WindowPlace.read(URL(fileURLWithPath: "/nowhere/window.json")))
    }

    func testWindowPlaceSurvivesTheFile() {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("bk-\(UUID().uuidString)/window.json")
        let place = WindowPlace(CGRect(x: 10, y: 20, width: 900, height: 600), fullScreen: true)
        place.write(file)
        XCTAssertEqual(WindowPlace.read(file), place)
        try? Data("{\"x\":1}".utf8).write(to: file)
        XCTAssertNil(WindowPlace.read(file))
        try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
    }

    func testTheLastWishForFullScreenWins() {
        var w = FullScreenWish()
        XCTAssertFalse(w.want(false))     // it already is
        XCTAssertTrue(w.want(true))
        XCTAssertFalse(w.want(false))     // the system would ignore it now
        XCTAssertTrue(w.ended(on: true))  // so it is asked when the change is over
        XCTAssertFalse(w.ended(on: false))
        XCTAssertFalse(w.isOn)
        w.began()                         // the green button
        XCTAssertFalse(w.want(true))
        XCTAssertFalse(w.ended(on: true)) // already as wished
        XCTAssertTrue(w.isOn)
    }

    func testAPictureNeverReplacesAnother() {
        let folder = URL(fileURLWithPath: "/d")
        XCTAssertEqual(Pictures.freePlace(for: "card.jpg", in: folder) { _ in false }.lastPathComponent, "card.jpg")
        XCTAssertEqual(Pictures.freePlace(for: "card.jpg", in: folder) { ["card.jpg", "card (2).jpg"].contains($0.lastPathComponent) }.lastPathComponent, "card (3).jpg")
    }

    func testOnlyPicturesAreTakenAndTheirNamesAreHarmless() {
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
        XCTAssertEqual(Pictures.decode(["mime": "image/png", "base64": png, "name": "../../a b.jpg"])?.name, "a b.png")
        XCTAssertEqual(Pictures.decode(["mime": "image/png", "base64": png, "name": ".."])?.name, "billionaire-kart.png")
        XCTAssertNil(Pictures.decode(["mime": "image/png", "base64": Data("hello".utf8).base64EncodedString(), "name": "a.png"]))
        XCTAssertNil(Pictures.decode(["mime": "text/html", "base64": png, "name": "a.html"]))
    }

    private func gameItems(_ m: MainMenu) -> [String: NSMenuItem] {
        Dictionary(uniqueKeysWithValues: m.bar.items.flatMap { $0.submenu?.items ?? [] }.compactMap { i in (i.representedObject as? String).map { ($0, i) } })
    }

    func testTheMenuFollowsThePage() {
        let m = MainMenu(), items = gameItems(m)
        XCTAssertEqual(m.bar.items.map { $0.submenu?.title }, ["Billionaire Kart", "Game", "Edit", "View", "Player", "Race", "Window", "Help"])
        for item in m.bar.items.flatMap({ $0.submenu?.items ?? [] }) where !item.isSeparatorItem && item.submenu == nil { XCTAssertNotNil(item.action, item.title) }
        XCTAssertFalse(items.values.contains { m.validateMenuItem($0) }, "nothing can be chosen before a page has spoken")
        XCTAssertTrue(items["cup"]!.isHidden)
        XCTAssertEqual(m.bar.items.first?.submenu?.items.first?.action, m.bar.items.last?.submenu?.items.last?.action)
        m.update(["items": ["pause": true, "leave": true, "restart": false], "net": true, "watching": true])
        XCTAssertEqual(items["pause"]?.title, "Open Race Menu")
        XCTAssertEqual(items["leave"]?.title, "Stop Watching")
        XCTAssertFalse(m.validateMenuItem(items["restart"]!))
        m.update(["items": ["pause": true, "gp": false], "paused": true, "sound": false])
        XCTAssertTrue(m.validateMenuItem(items["pause"]!))
        XCTAssertFalse(m.validateMenuItem(items["gp"]!))
        XCTAssertFalse(items["gp"]!.isHidden)
        XCTAssertTrue(items["website"]!.isHidden, "a page that never names it has none")
        XCTAssertEqual(items["pause"]!.title, "Resume")
        XCTAssertEqual(items["sound"]!.state, .off)
        m.update(["items": ["cup": true, "addFriends": false]])
        XCTAssertTrue(m.validateMenuItem(items["cup"]!))
        XCTAssertFalse(items["cup"]!.isHidden)
        XCTAssertFalse(m.validateMenuItem(items["addFriends"]!))
        XCTAssertFalse(items["addFriends"]!.isHidden)
        XCTAssertTrue(items["playTogether"]!.isHidden)
        m.update(nil)
        XCTAssertFalse(m.validateMenuItem(items["pause"]!))
        XCTAssertEqual(items["pause"]!.title, "Pause")
    }

    func testRebuildingMenuForLanguagePreservesTheActivePageState() {
        let m = MainMenu()
        m.update(["items": ["pause": true, "gp": false], "paused": true, "sound": false])
        m.rebuild()
        let items = gameItems(m)
        XCTAssertTrue(m.validateMenuItem(items["pause"]!))
        XCTAssertFalse(m.validateMenuItem(items["gp"]!))
        XCTAssertFalse(items["gp"]!.isHidden)
        XCTAssertTrue(items["website"]!.isHidden)
        XCTAssertEqual(items["pause"]!.title, bkText("Resume"))
        XCTAssertEqual(items["sound"]!.state, .off)
    }

    func testAChosenItemSaysItsId() {
        let m = MainMenu()
        var said: [String] = []
        m.choose = { said.append($0) }
        for (id, item) in gameItems(m) { _ = (item.target as? NSObject)?.perform(item.action, with: item); XCTAssertEqual(said.last, id) }
        XCTAssertEqual(Set(said), Set(gameItems(m).keys))
        XCTAssertTrue(Set(["keyboard", "pad", "localName", "onlineName", "rescue", "join", "gcInvite", "shareResult"]).isSubset(of: said))
    }

    /// The same stories as apps/desktop/test/room-news.test.js.
    func testTheDockCallsAPlayerBackToTheirRoom() {
        func play(_ steps: [(String, Int, Bool)], isPublic: Bool = false) -> [RoomNews.Call] {
            var n = RoomNews()
            return steps.compactMap { phase, members, away in n.room(code: phase == "gone" ? nil : "BCDF", phase: phase, isPublic: isPublic, members: members, away: away) }
        }
        XCTAssertEqual(play([("lobby", 1, false), ("lobby", 2, false)]), [], "nothing while the player looks")
        XCTAssertEqual(play([("lobby", 1, false), ("lobby", 2, true), ("lobby", 3, true), ("lobby", 2, true), ("lobby", 2, false), ("lobby", 1, true)]),
                       [.friends(1, bounce: true), .friends(2, bounce: true), .friends(1, bounce: false), .clear])
        XCTAssertEqual(play([("lobby", 2, true), ("track", 2, true), ("racing", 2, true), ("results", 2, true), ("track", 2, true), ("gone", 0, true)]),
                       [.starting(1), .clear, .starting(1), .clear])
        XCTAssertEqual(play([("lobby", 1, true), ("lobby", 5, true), ("racing", 5, true)], isPublic: true), [.starting(0)], "strangers are no news, the race is")
        XCTAssertEqual(play([("lobby", 1, true), ("track", 1, true)]), [], "nobody else is there: the player started it")
        var n = RoomNews()
        _ = n.room(code: "BCDF", phase: "lobby", isPublic: false, members: 1, away: true)
        XCTAssertNil(n.room(code: "GHJK", phase: "racing", isPublic: false, members: 4, away: true), "another room")
    }

    func testTheFirstDriverCallsAnEmptyDisplayBack() {
        var n = RoomNews()
        func room(_ members: Int, displayOnly: Bool = true) -> RoomNews.Call? {
            n.room(code: "BCDF", phase: "lobby", isPublic: false, members: members, displayOnly: displayOnly, away: true)
        }
        XCTAssertNil(room(0))
        XCTAssertEqual(room(1), .friends(1, bounce: true))
        XCTAssertNil(room(2, displayOnly: false))  // taking a seat here adds no friend
        XCTAssertEqual(room(1, displayOnly: false), .clear)
    }

    func testPageLossWithdrawsBothTheRoomAndControllerHandoff() {
        let bridge = BridgeHost(isAllowedOrigin: { _ in true })
        let rooms = RoomWatch.attach(to: bridge), pads = PadOffer.attach(to: bridge) { _ in true }
        var offers = 0
        pads.activate = { _ in offers += 1 }  // no real Handoff in tests
        let url = "https://site.test/pad/#BCDF"
        func offer() {
            let message = BridgeHost.json(["v": 1, "cmd": "pad.offer", "args": ["url": url]])!
            bridge.handle(message, origin: ShellConfig.bundledOrigin) { _ in }
        }
        rooms.heard(["room": ["code": "GHJK", "url": "https://site.test/r/GHJK"]])
        XCTAssertNotNil(rooms.room)
        offer()
        offer()
        XCTAssertEqual(offers, 1)
        bridge.pageChanged()
        XCTAssertNil(rooms.room)
        offer()
        XCTAssertEqual(offers, 2, "A replacement page can offer the same code again")
        withExtendedLifetime(pads) {}
    }

    func testTheSuggestedNameIsAPersonsFirstName() {
        for (full, want) in [("Sam Rivera", "Sam"), ("  Zoë  K", "Zoë"), ("山田太郎", "山田太郎"), ("Administrator", nil), ("Guest User", nil), ("sam@example.com", nil), ("", nil), ("1234", nil), ("Wolfeschlegelsteinhausen B", nil)] as [(String, String?)] {
            XCTAssertEqual(ThisMac.firstName(of: full), want, full)
        }
    }

    func testTheKeysSayWhatIsPrintedOnThem() throws {
        func layout(_ id: String) throws -> TISInputSource {
            let found = TISCreateInputSourceList([kTISPropertyInputSourceID as String: "com.apple.keylayout." + id] as CFDictionary, true)?.takeRetainedValue() as? [TISInputSource]
            return try XCTUnwrap(found?.first, id)
        }
        let us = ThisMac.keys(of: try layout("US")), french = ThisMac.keys(of: try layout("French")), german = ThisMac.keys(of: try layout("German"))
        XCTAssertEqual(["KeyW", "KeyA", "KeyZ", "Digit1", "Slash"].map { us[$0] }, ["W", "A", "Z", "1", "/"])
        XCTAssertEqual(["KeyW", "KeyA", "KeyQ", "KeyZ", "Semicolon"].map { french[$0] }, ["Z", "Q", "A", "W", "M"])
        XCTAssertEqual(["KeyY", "KeyZ", "Minus", "Semicolon"].map { german[$0] }, ["Z", "Y", "ß", "Ö"])
    }

    func testSharingTheNextPictureDoesNotReplaceAnAttachmentBeingRead() throws {
        let one = try ShareMenu.file(Data([1]), name: "result.jpg")
        defer { try? FileManager.default.removeItem(at: one.deletingLastPathComponent()) }
        let two = try ShareMenu.file(Data([2]), name: "result.jpg")
        defer { try? FileManager.default.removeItem(at: two.deletingLastPathComponent()) }
        XCTAssertEqual(try Data(contentsOf: one), Data([1]))
        XCTAssertEqual(try Data(contentsOf: two), Data([2]))
    }

    func testAPictureIsSharedWithItsLinkInTheWords() {
        let link = URL(string: "https://x.example/s/abc")!, file = URL(fileURLWithPath: "/tmp/card.jpg")
        let room = ShareMenu.Content(link: link, title: "Sam wants to race you").items
        XCTAssertEqual(room.count, 1)
        XCTAssertEqual((room.first as? NSPreviewRepresentingActivityItem)?.item as? NSURL, link as NSURL)
        XCTAssertEqual((room.first as? NSPreviewRepresentingActivityItem)?.title, "Sam wants to race you")
        XCTAssertEqual(ShareMenu.Content(text: "Join", link: link).items.first as? NSString, "Join")
        XCTAssertEqual(ShareMenu.Content(text: "Fifth", link: link, picture: file).items as? [NSObject], [file as NSURL, "Fifth https://x.example/s/abc" as NSString])
        XCTAssertEqual(ShareMenu.Content(picture: file).items.count, 1)
        XCTAssertTrue(ShareMenu.Content().items.isEmpty)
    }

    func testDeviceFactsOfAMac() {
        let versions = GameVersions(shipped: FileManager.default.temporaryDirectory, dir: FileManager.default.temporaryDirectory.appendingPathComponent("bk-none-\(UUID().uuidString)"), origin: "http://localhost:1")
        let device = DeviceInfo(versions: versions, folder: FileManager.default.temporaryDirectory.appendingPathComponent("bk-\(UUID().uuidString)")) { _ in }
        let told = expectation(description: "answer")
        device.answer(screen: nil) { v in
            XCTAssertTrue((v["model"] as? String ?? "").contains("Mac") || (v["model"] as? String ?? "").contains("Virtual"), "\(v["model"] ?? "none")")
            XCTAssertNotNil((v["osVersion"] as? String)?.range(of: #"^\d+\.\d+(\.\d+)?$"#, options: .regularExpression))
            told.fulfill()
        }
        wait(for: [told], timeout: 5)
    }
}
