import AppKit
import Carbon.HIToolbox

/// What the Mac knows and a web page cannot ask for: what its user is called, what is printed on its keys, and the player's
/// other devices.
enum ThisMac {
    private static let nobody: Set<String> = ["administrator", "admin", "guest", "user", "mac", "root", "owner", "test"]

    /// The first name of the Mac's user, whole, for the name field of a friends' room; nil for an account that is nobody's in
    /// particular. The rules are the desktop app's (firstName in apps/desktop/mac.js).
    static func firstName(of full: String = NSFullUserName()) -> String? {
        let words = full.components(separatedBy: .whitespacesAndNewlines.union(.controlCharacters)).filter { !$0.isEmpty }
        guard let word = words.first, !nobody.contains(word.lowercased()), word.utf16.count <= 16,
              word.range(of: #"^\p{L}[\p{L}\p{M}.'’-]*\z"#, options: .regularExpression) != nil else { return nil }
        return word
    }

    /// The keys whose print differs from one keyboard to another: the Mac's number for a key, and the page's name for it
    /// (`KeyboardEvent.code`).
    private static let codes: [Int: String] = [
        kVK_ANSI_A: "KeyA", kVK_ANSI_B: "KeyB", kVK_ANSI_C: "KeyC", kVK_ANSI_D: "KeyD", kVK_ANSI_E: "KeyE", kVK_ANSI_F: "KeyF", kVK_ANSI_G: "KeyG",
        kVK_ANSI_H: "KeyH", kVK_ANSI_I: "KeyI", kVK_ANSI_J: "KeyJ", kVK_ANSI_K: "KeyK", kVK_ANSI_L: "KeyL", kVK_ANSI_M: "KeyM", kVK_ANSI_N: "KeyN",
        kVK_ANSI_O: "KeyO", kVK_ANSI_P: "KeyP", kVK_ANSI_Q: "KeyQ", kVK_ANSI_R: "KeyR", kVK_ANSI_S: "KeyS", kVK_ANSI_T: "KeyT", kVK_ANSI_U: "KeyU",
        kVK_ANSI_V: "KeyV", kVK_ANSI_W: "KeyW", kVK_ANSI_X: "KeyX", kVK_ANSI_Y: "KeyY", kVK_ANSI_Z: "KeyZ",
        kVK_ANSI_0: "Digit0", kVK_ANSI_1: "Digit1", kVK_ANSI_2: "Digit2", kVK_ANSI_3: "Digit3", kVK_ANSI_4: "Digit4",
        kVK_ANSI_5: "Digit5", kVK_ANSI_6: "Digit6", kVK_ANSI_7: "Digit7", kVK_ANSI_8: "Digit8", kVK_ANSI_9: "Digit9",
        kVK_ANSI_Minus: "Minus", kVK_ANSI_Equal: "Equal", kVK_ANSI_LeftBracket: "BracketLeft", kVK_ANSI_RightBracket: "BracketRight",
        kVK_ANSI_Backslash: "Backslash", kVK_ANSI_Semicolon: "Semicolon", kVK_ANSI_Quote: "Quote", kVK_ANSI_Grave: "Backquote",
        kVK_ANSI_Comma: "Comma", kVK_ANSI_Period: "Period", kVK_ANSI_Slash: "Slash", kVK_ISO_Section: "IntlBackslash",
    ]

    /// What each key says: { KeyW: "Z" } on a French keyboard. Where the letters are not Latin (Japanese, Russian), the Latin
    /// ones that the same Mac types with. Main thread only, as the system asks.
    static func keys(of source: TISInputSource? = TISCopyCurrentASCIICapableKeyboardLayoutInputSource()?.takeRetainedValue()) -> [String: String] {
        guard let source, let p = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData) else { return [:] }
        let data = Unmanaged<CFData>.fromOpaque(p).takeUnretainedValue() as Data
        return data.withUnsafeBytes { raw in
            guard let layout = raw.bindMemory(to: UCKeyboardLayout.self).baseAddress else { return [:] }
            return codes.reduce(into: [:]) { out, key in
                var dead: UInt32 = 0, n = 0, chars = [UniChar](repeating: 0, count: 4)
                guard UCKeyTranslate(layout, UInt16(key.key), UInt16(kUCKeyActionDisplay), 0, UInt32(LMGetKbdType()),
                                     OptionBits(kUCKeyTranslateNoDeadKeysMask), &dead, chars.count, &n, &chars) == noErr, n > 0 else { return }
                let typed = String(utf16CodeUnits: chars, count: n), big = typed.uppercased()
                let print = big.count == typed.count ? big : typed   // ß has no single capital
                if print.count == 1, print.rangeOfCharacter(from: .whitespacesAndNewlines.union(.controlCharacters)) == nil { out[key.value] = print }
            }
        }
    }
}

/// The page hears what is printed on the keys (`keyboard.layout`) when it says hello, and when the player changes the keyboard.
final class KeyboardLayout {
    private weak var bridge: BridgeHost?
    private var told: [String: String] = [:]
    private var changes: NSObjectProtocol?

    init(bridge: BridgeHost) {
        self.bridge = bridge
        changes = NotificationCenter.default.addObserver(forName: NSTextInputContext.keyboardSelectionDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self, ThisMac.keys() != self.told else { return }
            self.tell()
        }
    }

    deinit { changes.map(NotificationCenter.default.removeObserver) }

    func tell() {
        told = ThisMac.keys()
        bridge?.send(event: "keyboard.layout", data: ["keys": told])
    }
}

/// Phones as controllers: while the Join screen shows its code, the player's own iPhone and iPad offer the same page
/// (Handoff), so there is nothing to scan (`pad.offer`).
final class PadOffer {
    private var activity: NSUserActivity?
    var activate: (NSUserActivity) -> Void = { $0.becomeCurrent() }

    static func attach(to bridge: BridgeHost, allowed: @escaping (URL) -> Bool) -> PadOffer {
        let o = PadOffer()
        bridge.addCaps(["padOffer"])
        bridge.onPageChanged { [weak o] in o?.offer(nil) }
        bridge.onNotice("pad.offer", cap: "padOffer") { [weak o] a in
            o?.offer(a.string("url", max: 400).flatMap(URL.init(string:)).flatMap { $0.path.hasPrefix("/pad") && allowed($0) ? $0 : nil })
        }
        return o
    }

    private func offer(_ url: URL?) {
        guard url != activity?.webpageURL else { return }
        activity?.invalidate()
        activity = nil
        guard let url else { return }
        let a = NSUserActivity(activityType: NSUserActivityTypeBrowsingWeb)
        a.title = "Billionaire Kart"
        a.webpageURL = url
        activate(a)
        activity = a
        BKLog.say("pads: offered to the player's own phone")
    }
}
