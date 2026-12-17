import Foundation

/// A random value that says which devices are one person's, for the play statistics (`account` in device.info): 32 hex
/// characters, made here once and kept in the player's own iCloud beside the save. It comes from nothing else: not from the
/// Apple Account, Game Center, or the device.
///
/// - It is made only when the page asks for what the statistics hold, so a player who has them off never gets one, and only
///   after a while, because another device's may still be on its way from iCloud.
/// - The first one made wins. A device that made its own meanwhile takes over the older one.
/// - "Delete my online data" removes it on every device (`gen`): one from before that never comes back.
/// - Everything is called on the main thread.
final class CloudPerson {
    static let key = "person"
    static let wait: TimeInterval = 30

    struct Mark: Equatable {
        /// nil: deleted, and not made again yet.
        var id: String?
        var at: Double
        /// How often it was deleted.
        var gen: Int

        init(id: String?, at: Double, gen: Int) { (self.id, self.at, self.gen) = (id, at, gen) }
        init?(_ v: Any?) {
            guard let d = v as? [String: Any], let at = d["at"] as? Double, let gen = d["gen"] as? Int, gen >= 0, gen < Int.max else { return nil }
            let id = d["id"] as? String
            guard id == nil || id?.range(of: #"^[0-9a-f]{32}\z"#, options: .regularExpression) != nil else { return nil }
            self.init(id: id, at: at, gen: gen)
        }
        var value: [String: Any] { ["at": at, "gen": gen].merging(id.map { ["id": $0] } ?? [:]) { $1 } }

        /// Which of two counts, on every device alike.
        static func winner(_ a: Mark, _ b: Mark) -> Mark {
            if a.gen != b.gen { return a.gen > b.gen ? a : b }
            guard let x = a.id else { return b }
            guard let y = b.id else { return a }
            return (a.at, x) <= (b.at, y) ? a : b
        }
    }

    private let store: CloudStore
    private let later: (TimeInterval, @escaping () -> Void) -> Void
    private var mark: Mark?
    private var wanted = false
    private var waiting: UUID?
    /// It arrived, changed, or is gone.
    var changed: ((String?) -> Void)?

    init(store: CloudStore, later: @escaping (TimeInterval, @escaping () -> Void) -> Void = { DispatchQueue.main.asyncAfter(deadline: .now() + $0, execute: $1) }) {
        self.store = store
        self.later = later
    }

    /// The statistics are on and want it. nil while there is none: `changed` says when there is.
    func ask() -> String? {
        if !wanted { mark = Mark(store.all()[CloudPerson.key]) }
        wanted = true
        if mark?.id == nil { makeLater() }
        return mark?.id
    }

    /// Turning statistics off on this device must also cancel a lookup already in progress.
    func stop() {
        wanted = false
        waiting = nil
        if mark?.id != nil { changed?(nil) }
        mark = nil
    }

    func forget() {
        let gen = max(mark?.gen ?? 0, Mark(store.all()[CloudPerson.key])?.gen ?? 0)
        stop()
        let deleted = Mark(id: nil, at: Date().timeIntervalSince1970, gen: gen + 1)
        store.set(CloudPerson.key, deleted.value)
        BKLog.say("cloud: the statistics' code is gone")
    }

    private func makeLater() {
        guard waiting == nil else { return }
        let ticket = UUID()
        waiting = ticket
        later(CloudPerson.wait) { [weak self] in
            guard let self, self.waiting == ticket else { return }
            self.waiting = nil
            guard self.wanted, self.mark?.id == nil else { return }
            let id = (0..<16).map { _ in String(format: "%02x", UInt8.random(in: .min ... .max)) }.joined()
            self.mark = Mark(id: id, at: Date().timeIntervalSince1970, gen: self.mark?.gen ?? 0)
            self.store.set(CloudPerson.key, self.mark!.value)
            self.changed?(id)
        }
    }

    /// iCloud changed. `newAccount`: what is there now is somebody else's, and this device's old one is not for them.
    func look(newAccount: Bool) {
        guard wanted else { return }
        let there = Mark(store.all()[CloudPerson.key]), before = mark?.id
        if newAccount {
            waiting = nil
            mark = there
        } else {
            guard let there else { return }
            if there.gen > (mark?.gen ?? 0) { waiting = nil }   // deletion on another device
            mark = mark.map { Mark.winner($0, there) } ?? there
            if let mark, mark != there { store.set(CloudPerson.key, mark.value) }
        }
        if mark?.id != before { changed?(mark?.id) }
        if mark?.id == nil, newAccount { makeLater() }
    }
}
