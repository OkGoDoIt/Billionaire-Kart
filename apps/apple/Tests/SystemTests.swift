import XCTest

/// iCloud by hand: every device sees the same keys, and each hears of what another one wrote when it is told to.
private final class Cloud {
    final class Device: CloudStore {
        unowned let cloud: Cloud
        var changed: (([String]?) -> Void)?
        var full: (() -> Void)?
        init(_ cloud: Cloud) { self.cloud = cloud }
        func start() {}
        func all() -> [String: Any] { cloud.keys }
        func set(_ key: String, _ value: [String: Any]) { cloud.keys[key] = value }
        func remove(_ key: String) { cloud.keys[key] = nil }
    }
    var keys: [String: [String: Any]] = [:]
}

final class CloudSaveTests: XCTestCase {
    private var folders: [URL] = []
    override func tearDown() { folders.forEach { try? FileManager.default.removeItem(at: $0) } }

    private func folder() -> URL {
        let f = FileManager.default.temporaryDirectory.appendingPathComponent("bk-cloud-\(UUID().uuidString)")
        folders.append(f)
        return f
    }

    func testEachDeviceWritesItsOwnCopyAndHearsTheOthers() {
        let cloud = Cloud(), a = Cloud.Device(cloud), b = Cloud.Device(cloud), home = folder()
        var heard: [String] = []
        let phone = CloudSave(store: a, idFile: CloudDeviceId(folder: home)) { heard.append($0) }
        let mac = CloudSave(store: b, idFile: CloudDeviceId(folder: folder())) { _ in XCTFail("nobody told the Mac") }
        XCTAssertNotEqual(phone.id, mac.id)
        XCTAssertEqual(CloudDeviceId(folder: home).read(), phone.id)   // the same at the next launch
        phone.set("phone"); phone.flush()
        mac.set("mac 1"); mac.set("mac 2"); mac.flush()
        XCTAssertEqual(cloud.keys.count, 2)                            // two at once: nobody overwrites anybody
        XCTAssertEqual(mac.others(), ["phone"])
        a.changed?(["save.\(mac.id)"])
        a.changed?(["save.\(mac.id)"])                                 // told twice, passed on once
        XCTAssertEqual(heard, ["mac 2"])
    }

    func testAnotherAccountGetsThisDevicesCopy() {
        let cloud = Cloud(), store = Cloud.Device(cloud)
        let c = CloudSave(store: store, idFile: CloudDeviceId(folder: folder())) { _ in }
        c.set("mine"); c.flush()
        cloud.keys = ["save.ffffffffffff": ["v": "theirs", "at": 1.0]]
        store.changed?(nil)
        XCTAssertEqual(cloud.keys["save.\(c.id)"]?["v"] as? String, "mine")
        XCTAssertEqual(c.others(), ["theirs"])
    }

    func testACopyOfThisDeviceFromABackupGetsAPlaceOfItsOwn() {
        let cloud = Cloud(), store = Cloud.Device(cloud)
        var heard: [String] = []
        let c = CloudSave(store: store, idFile: CloudDeviceId(folder: folder())) { heard.append($0) }
        let first = c.id
        c.set("mine"); c.flush()
        cloud.keys["save.\(first)"] = ["v": "the old phone's", "at": 2.0]
        store.changed?(["save.\(first)"])
        XCTAssertNotEqual(c.id, first)
        XCTAssertEqual(heard, ["the old phone's"])
        XCTAssertEqual(cloud.keys["save.\(first)"]?["v"] as? String, "the old phone's")
        XCTAssertEqual(cloud.keys["save.\(c.id)"]?["v"] as? String, "mine")
    }

    func testOnlyOldCopiesThatWereTakenInMakeRoom() {
        let cloud = Cloud(), store = Cloud.Device(cloud)
        for i in 0..<20 { cloud.keys["save.\(String(format: "%012x", i))"] = ["v": "copy \(i)", "at": Double(i)] }
        let c = CloudSave(store: store, idFile: CloudDeviceId(folder: folder())) { _ in }
        c.set("mine"); c.flush()
        XCTAssertEqual(cloud.keys.count, 21)                           // none of them has been read yet
        XCTAssertEqual(c.others().count, 20)
        c.set("mine and theirs"); c.flush()
        XCTAssertEqual(cloud.keys.count, CloudSave.keepOthers + 1)
        XCTAssertNil(cloud.keys["save.000000000000"])
        XCTAssertNotNil(cloud.keys["save.\(String(format: "%012x", 19))"])
        c.set(String(repeating: "x", count: CloudSave.maxBytes + 1)); c.flush()
        XCTAssertEqual(cloud.keys["save.\(c.id)"]?["v"] as? String, "mine and theirs")
    }
}

final class WaysInTests: XCTestCase {
    func testTheIconsMenuHasTheMostPressingFirst() {
        let all = WayIn.current(["room": ["code": "BCDF", "title": "Sam’s room"], "cup": ["title": "Unicorn Cup", "race": 3, "races": 4],
                                 "track": ["id": "crypto-cove", "name": "Crypto Cove", "best": 83.4567]])
        XCTAssertEqual(all.map(\.line), ["Back to the Room: Sam’s room", "Continue Cup: Unicorn Cup, race 3 of 4", "Time Trial: Crypto Cove, 1:23.457 to beat"])
        XCTAssertEqual(all.map(\.url.absoluteString), ["bkart://open/?room=BCDF", "bkart://open/?go=cup", "bkart://open/?go=trial&track=crypto-cove"])
        XCTAssertEqual(WayIn.current(["room": NSNull(), "cup": NSNull(), "track": NSNull()]), [.trial])
        XCTAssertEqual(WayIn.current(["room": ["code": "../x"], "track": ["id": "a&b", "name": "x"]]), [.trial])
        let links = LinkRouter(liveOrigin: "https://site.test")
        for way in all + [.friends, .quick, .trial] { XCTAssertNotNil(links.translate(way.url), way.id) }
    }

    func testALinkFromBeforeTheWindowWaitsForIt() {
        WaysIn.take = nil
        WaysIn.open(WaysIn.go("quick"))
        var got: [URL] = []
        WaysIn.take = { got.append($0) }
        WaysIn.open(WaysIn.trial("davos"))
        WaysIn.take = { got.append($0) }
        XCTAssertEqual(got.map(\.absoluteString), ["bkart://open/?go=quick", "bkart://open/?go=trial&track=davos"])
        WaysIn.take = nil
    }

    func testRoomAndPadLinks() {
        let links = LinkRouter(liveOrigin: "https://site.test")
        func go(_ s: String) -> String? { links.translate(URL(string: s)!)?.url }
        XCTAssertEqual(go("https://billionaire-kart.okgodoit.com/r/BCDF?i=abc"), "https://site.test/r/BCDF?i=abc")
        XCTAssertEqual(go("https://billionaire-kart.okgodoit.com/pad/#BCDF"), "https://site.test/pad/#BCDF")
        XCTAssertEqual(go("bkart://open/pad/#BCDF"), "https://site.test/pad/#BCDF")
        XCTAssertNil(go("https://billionaire-kart.okgodoit.com/r/BCDFG"))
        XCTAssertNil(go("https://billionaire-kart.okgodoit.com/pad/x"))
        XCTAssertTrue(LinkRouter.isPad(URL(string: "https://billionaire-kart.okgodoit.com/pad/#BCDF")!))
        XCTAssertFalse(LinkRouter.isPad(URL(string: "https://billionaire-kart.okgodoit.com/play?room=BCDF")!))
    }
}

@MainActor final class RoomCallTests: XCTestCase {
    private func watch(_ phase: String = "lobby", members: Int = 1, start: Bool = false) -> RoomCall.Watch {
        RoomCall.Watch(code: "BCDF", title: "Sam’s room", members: members, phase: phase, until: Date(timeIntervalSince1970: 2000), server: "https://site.test", token: "t", onlyStart: start)
    }
    private func news(_ json: String) -> RoomCall.News { try! JSONDecoder().decode(RoomCall.News.self, from: Data(json.utf8)) }

    func testWhatAnAnswerMeans() {
        let now = Date(timeIntervalSince1970: 1000)
        func m(_ json: String, _ w: RoomCall.Watch, at: Date? = nil) -> RoomCall.Meaning { RoomCall.meaning(news(json), of: w, now: at ?? now) }
        XCTAssertEqual(m(#"   {"members":2,"phase":"lobby","last":{"n":2,"name":"Sam"}}"#, watch()), .joined("Sam"))
        XCTAssertEqual(m(#"{"members":2,"phase":"lobby","last":null}"#, watch()), .joined(nil))
        XCTAssertEqual(m(#"{"members":2,"phase":"lobby"}"#, watch(start: true)), .nothing)
        XCTAssertEqual(m(#"{"members":3,"phase":"racing"}"#, watch(members: 2)), .starting)
        XCTAssertEqual(m(#"{"members":2,"phase":"racing"}"#, watch("track", members: 2)), .racing)
        XCTAssertEqual(m(#"{"members":2,"phase":"track"}"#, watch("racing", members: 2)), .starting)
        XCTAssertEqual(m(#"{"members":0,"phase":"","again":true}"#, watch()), .nothing)
        XCTAssertEqual(m(#"{"members":0,"phase":"","gone":true}"#, watch()), .over)
        XCTAssertEqual(m(#"{"members":0,"phase":"","again":true}"#, watch(), at: Date(timeIntervalSince1970: 1999)), .over)
    }

    func testTheCodeAndTheTokenStayOutOfTheAddress() {
        let r = RoomCall.request(watch(start: true), now: Date(timeIntervalSince1970: 1000))!
        XCTAssertEqual(r.url?.absoluteString, "https://site.test/api/rooms/news?members=1&phase=lobby&wait=1000&only=start")
        XCTAssertEqual(r.value(forHTTPHeaderField: "X-BK-Room"), "BCDF")
        XCTAssertEqual(r.value(forHTTPHeaderField: "X-BK-Player"), "t")
    }

    func testTheTokenComesFromTheSave() {
        let store = SaveStore(directory: FileManager.default.temporaryDirectory.appendingPathComponent("bk-token-\(UUID().uuidString)"))
        XCTAssertNil(store.playerToken)
        store.set(key: "billionaire-kart-v2:player", value: #"{"token":"abc"}"#, at: 1, base: 0)
        XCTAssertEqual(store.playerToken, "abc")
        store.set(key: "billionaire-kart-v2:player", value: #"{"token":""}"#, at: 2, base: 1)
        XCTAssertNil(store.playerToken)
    }
}
