import XCTest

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
        let huge = WindowPlace.start(saved: WindowPlace(monitor, fullScreen: false), areas: [laptop], titleBar: 32)
        XCTAssertFalse(laptop.contains(CGPoint(x: huge.frame.maxX + 1, y: huge.frame.midY)))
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
        XCTAssertEqual(m.bar.items.map { $0.submenu?.title }, ["Billionaire Kart", "Game", "View", "Window", "Help"])
        for item in m.bar.items.flatMap({ $0.submenu?.items ?? [] }) where !item.isSeparatorItem { XCTAssertNotNil(item.action, item.title) }
        XCTAssertFalse(items.values.contains { m.validateMenuItem($0) }, "nothing can be chosen before a page has spoken")
        XCTAssertEqual(items.filter(\.value.isHidden).map(\.key), ["website"])
        m.update(["items": ["pause": true, "gp": false], "paused": true, "sound": false])
        XCTAssertTrue(m.validateMenuItem(items["pause"]!))
        XCTAssertFalse(m.validateMenuItem(items["gp"]!))
        XCTAssertFalse(items["gp"]!.isHidden)
        XCTAssertTrue(items["website"]!.isHidden, "a page that never names it has none")
        XCTAssertEqual(items["pause"]!.title, "Resume")
        XCTAssertEqual(items["sound"]!.state, .off)
        m.update(nil)
        XCTAssertFalse(m.validateMenuItem(items["pause"]!))
        XCTAssertEqual(items["pause"]!.title, "Pause")
    }

    func testAChosenItemSaysItsId() {
        let m = MainMenu()
        var said: [String] = []
        m.choose = { said.append($0) }
        for (id, item) in gameItems(m) { _ = (item.target as? NSObject)?.perform(item.action, with: item); XCTAssertEqual(said.last, id) }
        XCTAssertEqual(Set(said), ["settings", "gp", "quick", "trial", "online", "pause", "restart", "leave", "records", "achievements", "leaderboards", "sound", "howto", "support", "privacy", "website"])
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
