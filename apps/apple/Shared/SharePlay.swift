import Combine
import CoreTransferable
import GroupActivities
import ImageIO
#if os(iOS)
import LinkPresentation
import UIKit
#endif

/// A friends' room as something people on a FaceTime call do together. It carries only the room's link: our server runs the
/// race as ever, and the call goes on beside it.
struct RaceTogether: GroupActivity {
    static let activityIdentifier = "com.okgodoit.billionairekart.room"

    let code: String
    let title: String
    let url: URL

    var metadata: GroupActivityMetadata {
        get async {
            var m = GroupActivityMetadata()
            m.type = .generic
            m.title = "Billionaire Kart"
            m.subtitle = title
            m.fallbackURL = url   // a friend without the app races on the website
            m.previewImage = SharePlay.picture
            return m
        }
    }
}

/// SharePlay (docs/native/amendments-apple-system.md). Nothing starts because somebody happens to be on a call: the room gets
/// a SharePlay button then, the share sheet has one always, and two iPhones held together offer the room while it is open.
/// Whoever says yes to the system's question gets the room's link, like any other link: it waits for a race to end.
@MainActor final class SharePlay {
    /// The game's icon, for the system's own cards.
    nonisolated(unsafe) fileprivate(set) static var picture: CGImage?

    /// A session is on. The game's sound must then stay the kind that plays alone: SharePlay supports no other.
    nonisolated(unsafe) private(set) static var active = false

    private let invites: Invites
    /// A room's link from the call.
    private let open: (URL) -> Void
    private let calls = GroupStateObserver()
    private var room: GameRoom?
    private var session: GroupSession<RaceTogether>?
    private var watching: Set<AnyCancellable> = []
    private var ending: AnyCancellable?
    /// The room of the session, once this player has been in it: leaving it then leaves the session too.
    private var entered: String?
    #if os(iOS)
    private weak var host: UIViewController?
    #endif

    init(rooms: RoomWatch, invites: Invites, icon: URL, open: @escaping (URL) -> Void) {
        self.invites = invites
        self.open = open
        if let source = CGImageSourceCreateWithURL(icon as CFURL, nil) { SharePlay.picture = CGImageSourceCreateImageAtIndex(source, 0, nil) }
        rooms.observe { [weak self] room in MainActor.assumeIsolated { self?.changed(room) } }
        calls.$isEligibleForGroupSession.removeDuplicates().receive(on: DispatchQueue.main)
            .sink { [weak self] on in MainActor.assumeIsolated { self?.offer(onCall: on) } }.store(in: &watching)
        Task { [weak self] in
            for await session in RaceTogether.sessions() { self?.joined(session) }
        }
    }

    static func activity(_ room: GameRoom) -> RaceTogether? {
        room.isPublic ? nil : RaceTogether(code: room.code, title: room.title, url: room.url)
    }

    // MARK: offering

    private func offer(onCall: Bool) {
        BKLog.say("shareplay: \(onCall ? "on a call" : "no call")")
        guard onCall else { return invites.withdraw("shareplay") }
        invites.offer("shareplay", label: "SharePlay") { [weak self] _, answer in
            guard let self, let activity = self.room.flatMap(SharePlay.activity) else {
                return answer(.failure(BridgeHost.Failure(code: "unavailable", message: "no room")))
            }
            Task { @MainActor in
                // the system asks whether this is for the whole call, unless the player has told it already
                switch await activity.prepareForActivation() {
                case .activationPreferred:
                    guard !self.invites.restrictions.multiplayer else { return answer(.success("cancelled")) }
                    let ok = (try? await activity.activate()) == true
                    answer(ok ? .success("sent") : .failure(BridgeHost.Failure(code: "failed", message: "shareplay")))
                default: answer(.success("cancelled"))
                }
            }
        }
    }

    private func changed(_ room: GameRoom?) {
        self.room = room
        if let session {
            if room?.code == session.activity.code { entered = room?.code }
            else if entered != nil { leave() }
        }
        #if os(iOS)
        host?.activityItemsConfiguration = room.flatMap(SharePlay.activity).map(SharePlay.configuration)
        #endif
    }

    // MARK: a session

    private func joined(_ session: GroupSession<RaceTogether>) {
        guard !invites.restrictions.multiplayer else { return }
        BKLog.say("shareplay: a session for a room")
        let activity = session.activity
        self.session = session
        SharePlay.active = true
        entered = room?.code == activity.code ? activity.code : nil
        ending = session.$state.receive(on: DispatchQueue.main).sink { [weak self, weak session] state in
            guard case .invalidated = state else { return }
            MainActor.assumeIsolated { if let self, self.session === session { self.forget() } }
        }
        session.join()
        if entered == nil { open(WaysIn.room(activity.code)) }
    }

    /// Only for this player: the others race on.
    private func leave() {
        session?.leave()
        forget()
    }

    private func forget() {
        (session, ending, entered) = (nil, nil, nil)
        SharePlay.active = false
    }

    #if os(iOS)
    // MARK: the share sheet, and two iPhones held together

    /// The screen that the system asks what there is to share when two iPhones are held together.
    func attach(to host: UIViewController) {
        self.host = host
        host.activityItemsConfiguration = room.flatMap(SharePlay.activity).map(SharePlay.configuration)
    }

    /// The share sheet. For the open room's link it has SharePlay in it. Its header is the card that a friend will see (who
    /// invites, and the picture that the page made); what is sent is the link alone.
    func sheet(link: String?, text: String?, title: String?, picture: UIImage?, items: [Any]) -> UIActivityViewController {
        guard let link, let url = URL(string: link), let activity = room.flatMap(SharePlay.activity), url.path().contains(activity.code) || url.query()?.contains(activity.code) == true else {
            return UIActivityViewController(activityItems: items, applicationActivities: nil)
        }
        let c = SharePlay.configuration(activity, link: url, text: text, title: title, card: picture)
        return UIActivityViewController(activityItemsConfiguration: c)
    }

    private static func configuration(_ activity: RaceTogether) -> UIActivityItemsConfiguration { configuration(activity, link: activity.url, text: nil, title: nil) }

    private static func configuration(_ activity: RaceTogether, link: URL, text: String?, title: String?, card: UIImage? = nil) -> UIActivityItemsConfiguration {
        let room = NSItemProvider(object: link as NSURL)
        room.registerGroupActivity(activity)
        let c = UIActivityItemsConfiguration(itemProviders: (text.map { [NSItemProvider(object: $0 as NSString)] } ?? []) + [room])
        let head = LPLinkMetadata()
        head.title = title ?? "Billionaire Kart"
        head.originalURL = link
        if let card { head.imageProvider = NSItemProvider(object: card) }
        if let icon = card ?? picture.map(UIImage.init(cgImage:)) { head.iconProvider = NSItemProvider(object: icon) }
        c.metadataProvider = { key in
            switch key {
            case .title: return head.title
            case .linkPresentationMetadata: return head
            default: return nil
            }
        }
        return c
    }
    #endif
}
