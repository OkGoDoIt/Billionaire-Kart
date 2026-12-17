import Foundation

/// What the iPhone, iPad, and Mac apps add around the game in the same way: the save in iCloud, the ways in from outside, and
/// SharePlay. Each view controller has one, made before the first page loads.
@MainActor final class SystemFeatures {
    private let cloud: CloudSave
    private let power: PlayPower
    let sharePlay: SharePlay
    /// What can be gone on with now, for the icon's menu or the Dock's.
    private(set) var ways: [WayIn] = [WayIn.trial]
    // iOS keeps dynamic shortcuts across launches. Replace a stale room even on a fresh save.
    var onWays: (([WayIn]) -> Void)? { didSet { onWays?(ways) } }

    /// `open` takes a link as the system's own do, at any time.
    init(bridge: BridgeHost, config: ShellConfig, device: DeviceInfo, problems: ProblemLog, rooms: RoomWatch, invites: Invites, icon: URL, open: @escaping (URL) -> Void) {
        power = PlayPower(bridge: bridge)
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let arrived = { [weak bridge] (text: String) -> Void in bridge?.send(event: "cloud.changed", data: ["value": text]) }
        #if DEBUG
        let store: CloudStore = config.fakeCloud.map { FolderStore(folder: URL(fileURLWithPath: $0)) } ?? UbiquitousStore()
        #else
        let store: CloudStore = UbiquitousStore()
        #endif
        cloud = CloudSave(store: store, idFile: CloudDeviceId(folder: folder), arrived: arrived)
        let person = CloudPerson(store: store)
        cloud.alsoChanged = { person.look(newAccount: $0 == .account) }
        device.askAccount = { [weak problems] in problems?.sharing == true ? person.ask() : nil }
        problems.onSharingOff = { person.stop() }
        person.changed = { [weak device] in device?.accountChanged($0) }
        bridge.onNotice("cloud.forget", cap: "cloudSave") { _ in person.forget() }
        sharePlay = SharePlay(rooms: rooms, invites: invites, icon: icon, open: open)
        bridge.addCaps(["cloudSave", "shortcuts"])
        bridge.onRequest("cloud.get", cap: "cloudSave") { [cloud] _, reply in reply(.success(["values": cloud.others()])) }
        bridge.onNotice("cloud.set", cap: "cloudSave", maxBytes: CloudSave.maxBytes + 4096) { [cloud] a in
            if let text = a.string("value", max: CloudSave.maxBytes) { cloud.set(text) }
        }
        bridge.onNotice("shortcuts.state", cap: "shortcuts") { [weak self] a in
            MainActor.assumeIsolated {
                guard let self else { return }
                let now = WayIn.current(a)
                guard now != self.ways else { return }
                self.ways = now
                self.onWays?(now)
            }
        }
        WaysIn.take = open
    }

    /// The app is leaving the screen, or ending.
    func flush() { cloud.flush() }
}
