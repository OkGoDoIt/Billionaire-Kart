import AVFAudio

/// The player's own music or podcast, and headphones that are pulled out (iPhone and iPad). The game's sound is made by
/// WebKit, in a process of its own; here it is only looked at, and the page decides (`src/audio/audio.js`). While something
/// else plays, the page mixes with it and leaves out its music.
final class AudioWatch {
    /// Something else is playing.
    private(set) var others = false
    var onChange: ((Bool) -> Void)?
    var onUnplugged: (() -> Void)?

    /// The system's answer, the timer, and where the notices come from; the tests put their own here.
    private let read: () -> Bool
    private let later: (TimeInterval, DispatchWorkItem) -> Void
    private let notices: NotificationCenter
    private var observers: [NSObjectProtocol] = []
    private var inFront = false
    private var next: DispatchWorkItem?
    static let every: TimeInterval = 2

    init(read: @escaping () -> Bool = { AVAudioSession.sharedInstance().secondaryAudioShouldBeSilencedHint },
         later: @escaping (TimeInterval, DispatchWorkItem) -> Void = { DispatchQueue.main.asyncAfter(deadline: .now() + $0, execute: $1) },
         notices: NotificationCenter = .default) {
        self.read = read
        self.later = later
        self.notices = notices
        others = read()
        log("at launch")
        observers.append(notices.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] n in
            if AudioWatch.unplugged(n.userInfo) { self?.onUnplugged?() }
        })
        // A headset can start another app's music without the player ever leaving the game.
        observers.append(notices.addObserver(forName: AVAudioSession.silenceSecondaryAudioHintNotification, object: nil, queue: .main) { [weak self] _ in
            if let self, self.inFront { self.check() }
        })
    }

    deinit { observers.forEach(notices.removeObserver) }

    /// The app is in front, or on its way there. Called before the page hears of it: once the game's own sound starts, whatever
    /// began to play meanwhile would stop. From here on, for as long as something plays, look whether it still does. That
    /// also puts a wrong answer right: the game's own sound does not count as soon as it mixes.
    func look() {
        inFront = true
        check()
        log("in front")
    }

    private func check() {
        next?.cancel()
        next = nil
        let on = read()
        if on != others {
            others = on
            BKLog.say("audio: \(on ? "something else is playing" : "nothing else is playing")")
            onChange?(on)
        }
        guard on else { return }
        let w = DispatchWorkItem { [weak self] in self?.check() }
        next = w
        later(AudioWatch.every, w)
    }

    /// Both of the system's answers, for a look at a real phone: the Simulator gives neither. The hint leaves out sound that
    /// mixes, which the game does not stop.
    private func log(_ when: String) {
        let s = AVAudioSession.sharedInstance()
        BKLog.say("audio: \(when): others \(others) (hint \(s.secondaryAudioShouldBeSilencedHint), other playing \(s.isOtherAudioPlaying))")
    }

    /// The app left the front.
    func rest() {
        inFront = false
        next?.cancel()
        next = nil
    }

    /// What the player was listening with is gone. (A TV or a car that goes away is not that.)
    static func unplugged(_ info: [AnyHashable: Any]?) -> Bool {
        guard let reason = info?[AVAudioSessionRouteChangeReasonKey] as? UInt, reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue,
              let before = info?[AVAudioSessionRouteChangePreviousRouteKey] as? AVAudioSessionRouteDescription else { return false }
        return before.outputs.contains { wasWorn($0.portType) }
    }

    static func wasWorn(_ port: AVAudioSession.Port) -> Bool {
        [.headphones, .bluetoothA2DP, .bluetoothLE, .bluetoothHFP, .usbAudio].contains(port)
    }
}
