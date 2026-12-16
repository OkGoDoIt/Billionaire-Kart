import Foundation

/// What the iPhone, iPad, and Mac apps add around the game in the same way: the save in iCloud, the ways in from outside, and
/// SharePlay. Each view controller has one, made before the first page loads.
@MainActor final class SystemFeatures {
    private let cloud: CloudSave
    let sharePlay: SharePlay
    /// What can be gone on with now, for the icon's menu or the Dock's.
    private(set) var ways: [WayIn] = [WayIn.trial]
    var onWays: (([WayIn]) -> Void)?

    /// `open` takes a link as the system's own do, at any time.
    init(bridge: BridgeHost, config: ShellConfig, rooms: RoomWatch, invites: Invites, icon: URL, open: @escaping (URL) -> Void) {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let arrived = { [weak bridge] (text: String) -> Void in bridge?.send(event: "cloud.changed", data: ["value": text]) }
        #if DEBUG
        cloud = config.fakeCloud.map { CloudSave(store: FolderStore(folder: URL(fileURLWithPath: $0)), idFile: CloudDeviceId(folder: folder), arrived: arrived) }
            ?? CloudSave(folder: folder, arrived: arrived)
        #else
        cloud = CloudSave(folder: folder, arrived: arrived)
        #endif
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
