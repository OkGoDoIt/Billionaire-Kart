import XCTest
import GameController

/// iCloud by hand: every device sees the same keys, and each hears of what another one wrote when it is told to.
private final class Cloud {
    final class Device: CloudStore {
        unowned let cloud: Cloud
        var changed: ((CloudChange) -> Void)?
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
        a.changed?(.keys(["save.\(mac.id)"]))
        a.changed?(.keys(["save.\(mac.id)"]))                                 // told twice, passed on once
        XCTAssertEqual(heard, ["mac 2"])
    }

    func testAnotherAccountGetsThisDevicesCopy() {
        let cloud = Cloud(), store = Cloud.Device(cloud)
        let c = CloudSave(store: store, idFile: CloudDeviceId(folder: folder())) { _ in }
        c.set("mine"); c.flush()
        cloud.keys = ["save.ffffffffffff": ["v": "theirs", "at": 1.0]]
        store.changed?(.account)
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
        store.changed?(.keys(["save.\(first)"]))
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

final class CloudPersonTests: XCTestCase {
    /// One device's view of it, with its own clock.
    private final class Person {
        let store: Cloud.Device, it: CloudPerson
        var timers: [() -> Void] = [], heard: [String?] = []
        init(_ cloud: Cloud) {
            let store = Cloud.Device(cloud)
            var add: ((@escaping () -> Void) -> Void)!
            self.store = store
            it = CloudPerson(store: store) { _, fn in add(fn) }
            add = { [unowned self] in self.timers.append($0) }
            it.changed = { [unowned self] in self.heard.append($0) }
        }
        func wait() { let t = timers; timers = []; t.forEach { $0() } }
    }

    func testMadeOnceWhenWantedAndTheSameOnEveryDevice() throws {
        let cloud = Cloud(), phone = Person(cloud)
        phone.wait()
        XCTAssertTrue(cloud.keys.isEmpty)               // nobody asked: statistics are off
        XCTAssertNil(phone.it.ask())
        XCTAssertNil(phone.it.ask())
        XCTAssertEqual(phone.timers.count, 1)
        phone.wait()
        let id = try XCTUnwrap(phone.it.ask())
        XCTAssertEqual(id.count, 32)
        XCTAssertEqual(phone.heard, [id])
        XCTAssertEqual(Person(cloud).it.ask(), id)
    }

    func testTurningOffCancelsAWaitingLookupAndIgnoresAccountChanges() {
        let cloud = Cloud(), phone = Person(cloud)
        XCTAssertNil(phone.it.ask())
        phone.it.stop()
        phone.wait()
        XCTAssertTrue(cloud.keys.isEmpty)
        let other = String(repeating: "a", count: 32)
        cloud.keys[CloudPerson.key] = ["id": other, "at": 5.0, "gen": 0]
        phone.it.look(newAccount: true)
        XCTAssertTrue(phone.heard.isEmpty)
        XCTAssertEqual(phone.it.ask(), other)
        phone.it.stop()
        XCTAssertEqual(phone.heard, [nil])
        phone.it.forget()   // deletion works with statistics off too
        XCTAssertNil(cloud.keys[CloudPerson.key]?["id"])
        XCTAssertEqual(cloud.keys[CloudPerson.key]?["gen"] as? Int, 1)
    }

    func testPendingRequestsCannotRecreateADeletedCodeOrUseTheNextAccount() {
        let cloud = Cloud(), phone = Person(cloud), other = Person(cloud)
        XCTAssertNil(phone.it.ask())
        other.it.forget()
        phone.it.look(newAccount: false)
        phone.wait()
        XCTAssertNil(cloud.keys[CloudPerson.key]?["id"])
        XCTAssertNil(phone.it.ask())
        let stale = phone.timers.removeFirst()
        cloud.keys.removeAll()
        phone.it.look(newAccount: true)
        stale()
        XCTAssertTrue(cloud.keys.isEmpty)
        phone.wait()
        XCTAssertNotNil(phone.it.ask())
    }

    func testTheOlderOneWinsWhereTwoWereMade() {
        let here = Cloud(), phone = Person(here), old = String(repeating: "a", count: 32), new = String(repeating: "b", count: 32)
        _ = phone.it.ask(); phone.wait()
        here.keys[CloudPerson.key] = ["id": old, "at": 5.0, "gen": 0]
        phone.it.look(newAccount: false)
        XCTAssertEqual(phone.it.ask(), old)
        here.keys[CloudPerson.key] = ["id": new, "at": 9.0, "gen": 0]   // a device that was away wrote its own over it
        phone.it.look(newAccount: false)
        XCTAssertEqual(here.keys[CloudPerson.key]?["id"] as? String, old)
        here.keys[CloudPerson.key] = ["id": new, "at": 9.0, "gen": 0]   // but another account's is another person
        phone.it.look(newAccount: true)
        XCTAssertEqual(phone.it.ask(), new)
    }

    func testDeletedIsDeletedOnEveryDevice() {
        let cloud = Cloud(), phone = Person(cloud)
        _ = phone.it.ask(); phone.wait()
        let mac = Person(cloud), before = mac.it.ask()!, stale = cloud.keys[CloudPerson.key]!
        phone.it.forget()
        phone.wait()
        XCTAssertNil(cloud.keys[CloudPerson.key]?["id"])
        mac.it.look(newAccount: false)
        XCTAssertEqual(mac.heard, [nil])
        cloud.keys[CloudPerson.key] = stale             // a device from before the deletion
        mac.it.look(newAccount: false)
        XCTAssertNil(cloud.keys[CloudPerson.key]?["id"])
        XCTAssertNil(mac.it.ask())                      // asked for again: a new one
        mac.wait()
        XCTAssertNotEqual(mac.it.ask(), before)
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
        let corrupt = WayIn.current(["cup": ["title": "Cup", "race": 1e50, "races": 4]])
        XCTAssertEqual(corrupt.first?.detail, "Cup")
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

    #if os(macOS)  // This target includes the same intents as the iPhone and iPad apps.
    @MainActor func testTheOnlineShortcutsAndCupControlReachTheRightPlaceColdAndWarm() async throws {
        WaysIn.take = nil
        defer { WaysIn.take = nil }
        let links = LinkRouter(liveOrigin: "https://site.test")
        var got: [String] = []
        _ = try await JoinRoomIntent().perform()
        WaysIn.take = { if let to = links.translate($0) { got.append(to.url) } }
        _ = try await FindRaceIntent().perform()
        _ = try await ContinueCupIntent().perform()
        XCTAssertEqual(got, ["https://site.test/?go=join", "https://site.test/?go=find", "https://site.test/?go=cup"])
    }
    #endif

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

final class RoomCallTests: XCTestCase {
    private func watch(_ phase: String = "lobby", members: Int = 1, start: Bool = false) -> RoomUpdate.Watch {
        RoomUpdate.Watch(code: "BCDF", activityID: "test-room", members: members, phase: phase, until: Date(timeIntervalSince1970: 2000), server: "https://site.test", onlyStart: start)
    }
    private func news(_ json: String) -> RoomUpdate.News { try! JSONDecoder().decode(RoomUpdate.News.self, from: Data(json.utf8)) }

    #if os(iOS)
    @MainActor func testOneGuestMakesAnEmptyDisplayReady() {
        XCTAssertEqual(RoomCall.line(members: 0, phase: "lobby", displayOnly: true), "Waiting for friends")
        XCTAssertEqual(RoomCall.line(members: 1, phase: "lobby", displayOnly: true), "Ready to race")
        XCTAssertEqual(RoomCall.line(members: 1, phase: "lobby"), "Waiting for friends")
    }
    #endif

    func testWhatAnAnswerMeans() {
        let now = Date(timeIntervalSince1970: 1000)
        func m(_ json: String, _ w: RoomUpdate.Watch, at: Date? = nil) -> RoomUpdate.Meaning { RoomUpdate.meaning(news(json), of: w, now: at ?? now) }
        XCTAssertEqual(m(#"   {"members":2,"phase":"lobby","last":{"n":2,"name":"Sam"}}"#, watch()), .joined("Sam"))
        XCTAssertEqual(m(#"{"members":1,"phase":"lobby"}"#, watch(members: 0)), .joined(nil))
        var restricted = watch()
        restricted.hideNames = true
        XCTAssertEqual(m(#"{"members":2,"phase":"lobby","last":{"n":2,"name":"Sam"}}"#, restricted), .joined(nil))
        XCTAssertEqual(m(#"{"members":2,"phase":"lobby","last":null}"#, watch()), .joined(nil))
        XCTAssertEqual(m(#"{"members":2,"phase":"lobby"}"#, watch(start: true)), .nothing)
        XCTAssertEqual(m(#"{"members":3,"phase":"racing"}"#, watch(members: 2)), .starting)
        XCTAssertEqual(m(#"{"members":2,"phase":"racing"}"#, watch("track", members: 2)), .racing)
        XCTAssertEqual(m(#"{"members":2,"phase":"track"}"#, watch("racing", members: 2)), .starting)
        XCTAssertEqual(m(#"{"members":0,"phase":"","again":true}"#, watch()), .nothing)
        XCTAssertEqual(m(#"{"members":0,"phase":"","gone":true}"#, watch()), .over)
        XCTAssertEqual(m(#"{"members":0,"phase":"","again":true}"#, watch(), at: Date(timeIntervalSince1970: 1999)), .over)
    }

    func testTheCodeAndTheTokenStayOutOfTheAddress() throws {
        let w = watch(start: true)
        let r = try XCTUnwrap(RoomUpdate.request(w, token: "test-token", now: Date(timeIntervalSince1970: 1000)))
        XCTAssertEqual(r.url?.absoluteString, "https://site.test/api/rooms/news?members=1&phase=lobby&wait=1000&only=start")
        XCTAssertEqual(r.value(forHTTPHeaderField: "X-BK-Room"), "BCDF")
        XCTAssertEqual(r.value(forHTTPHeaderField: "X-BK-Player"), "test-token")
        let note = String(decoding: try JSONEncoder().encode(w), as: UTF8.self)
        XCTAssertFalse(note.contains("test-token"))
        XCTAssertEqual(RoomUpdate.watch(note), w)
        XCTAssertNil(RoomUpdate.watch("not JSON"))
        XCTAssertNil(RoomUpdate.request(w, token: nil, now: w.until))
        let noPlayer = try XCTUnwrap(RoomUpdate.request(watch(), token: nil, now: Date(timeIntervalSince1970: 1000)))
        XCTAssertNil(noPlayer.value(forHTTPHeaderField: "X-BK-Player"))
    }

    func testTheTokenComesFromTheSave() {
        let store = SaveStore(directory: FileManager.default.temporaryDirectory.appendingPathComponent("bk-token-\(UUID().uuidString)"))
        defer { store.flush(); try? FileManager.default.removeItem(at: store.directory) }
        XCTAssertNil(store.playerToken)
        store.set(key: "billionaire-kart-v2:player", value: #"{"token":"abc"}"#, at: 1, base: 0)
        XCTAssertEqual(store.playerToken, "abc")
        store.set(key: "billionaire-kart-v2:player", value: #"{"token":""}"#, at: 2, base: 1)
        XCTAssertNil(store.playerToken)
    }
}

final class PlayPowerTests: XCTestCase {
    func testPowerIsAvailableBeforeStatisticsAndAfterReload() throws {
        let b = BridgeHost(isAllowedOrigin: { _ in true }), notices = NotificationCenter()
        var now = PlayPower.State(lowPower: true, thermal: .fair)
        let watch = PlayPower(bridge: b, notices: notices) { now }
        func query() throws -> BridgeHost.Args {
            var text: String?
            b.handle(#"{"v":1,"id":4,"cmd":"device.now","args":{}}"#, origin: "bkapp://game") { text = $0 }
            let reply = try XCTUnwrap(JSONSerialization.jsonObject(with: Data((text ?? "").utf8)) as? BridgeHost.Args)
            return try XCTUnwrap(reply["value"] as? BridgeHost.Args)
        }
        XCTAssertEqual(b.caps, ["power"])
        let first = try query()
        XCTAssertEqual(Set(first.keys), ["thermal", "lowPower"])
        XCTAssertEqual(first.bool("lowPower"), true)
        XCTAssertEqual(first["thermal"] as? String, "fair")
        now = .init(lowPower: false, thermal: .serious)
        notices.post(name: ProcessInfo.thermalStateDidChangeNotification, object: nil)
        XCTAssertEqual(watch.last, now)
        b.pageChanged()
        now = .init(lowPower: true, thermal: .nominal)
        XCTAssertEqual(try query()["thermal"] as? String, "nominal")
        now = .init(lowPower: false, thermal: .nominal)
        notices.post(name: .NSProcessInfoPowerStateDidChange, object: nil)
        XCTAssertEqual(watch.last, now)
    }
}

final class PadBatteryTests: XCTestCase {
    func testOnlyARealDischargingReadingCanWarnAndItClearsOnChargeOrDisconnect() {
        XCTAssertFalse(PadBatteries.isLow(state: .charging, level: 0.05))
        XCTAssertFalse(PadBatteries.isLow(state: .full, level: 0))
        XCTAssertFalse(PadBatteries.isLow(state: .unknown, level: 0))
        for level: Float in [-1, .nan, 0.16, 1] { XCTAssertFalse(PadBatteries.isLow(state: .discharging, level: level)) }
        let watch = PadBatteries()
        var level: Float = 0.2, charging = false, changes = [Set<Int>]()
        watch.onChange = { [weak watch] in changes.append(watch?.low ?? []) }
        watch.watch(slot: 3) { PadBatteries.isLow(state: charging ? .charging : .discharging, level: level) }
        watch.watch(slot: 1) { PadBatteries.isLow(state: .discharging, level: 0) }
        XCTAssertEqual(watch.low, [1])
        level = 0.15; watch.check()
        level = 0.10; watch.check()
        charging = true; watch.check()
        XCTAssertEqual(changes, [[1, 3], [1]])
        watch.watch(nil, slot: 1)
        watch.watch(slot: 1) { false }
        watch.check()
        XCTAssertTrue(watch.low.isEmpty)
        XCTAssertEqual(changes.count, 2)
    }
}
