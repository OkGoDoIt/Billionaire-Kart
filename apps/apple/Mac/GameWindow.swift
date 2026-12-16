import AppKit
import WebKit

/// The game takes every key. One it has no use for ends here, where a plain window would beep, let Escape leave full
/// screen, or move the keyboard's focus.
final class GameWindow: NSWindow {
    override func keyDown(with event: NSEvent) {}
    override func cancelOperation(_ sender: Any?) {}
    override var canBecomeKey: Bool { true }   // also without a title bar (debug.size)
}

/// A web view that behaves as a game: no menu on a right click, no word looked up on a hard press. With no Edit menu to
/// carry them, the Command keys of a text field are answered here, as the desktop app does.
final class GameWebView: WKWebView {
    private static let edits: [String: Selector] = [
        "x": #selector(NSText.cut(_:)), "c": #selector(NSText.copy(_:)), "v": #selector(NSText.paste(_:)), "a": #selector(NSText.selectAll(_:)),
        "z": Selector(("undo:")), "shift z": Selector(("redo:")),
    ]

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let held = event.modifierFlags.intersection([.command, .control, .option])
        let key = (event.modifierFlags.contains(.shift) ? "shift " : "") + (event.charactersIgnoringModifiers ?? "").lowercased()
        if held == .command, let edit = GameWebView.edits[key] { return NSApp.sendAction(edit, to: nil, from: self) }
        return super.performKeyEquivalent(with: event)
    }

    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) { menu.removeAllItems() }
    override func quickLook(with event: NSEvent) {}
}

/// Where the window goes and whether it fills the screen, as window.json remembers it (the desktop app's window.js has the
/// same rules). Pure, so the tests drive it.
struct WindowPlace: Codable, Equatable {
    /// The game's own size the first time, without the title bar: 16:10.
    static let first = CGSize(width: 1280, height: 800)
    static let smallest = CGSize(width: 640, height: 400)

    var x: Double, y: Double, width: Double, height: Double
    var fullScreen = false

    var frame: CGRect { CGRect(x: x, y: y, width: width, height: height) }

    init(_ frame: CGRect, fullScreen: Bool) {
        (x, y, width, height) = (frame.minX, frame.minY, frame.width, frame.height)
        self.fullScreen = fullScreen
    }

    /// `areas`: the usable part of each screen, the main one first. A remembered frame counts only if a usable piece of it
    /// is on a screen; it is then moved, and made smaller if need be, so that all of it is.
    static func start(saved: WindowPlace?, areas: [CGRect], titleBar: CGFloat) -> WindowPlace {
        let main = areas.first ?? CGRect(origin: .zero, size: first)
        if let saved, saved.width >= smallest.width, saved.height >= smallest.height,
           let area = areas.max(by: { overlap($0, saved.frame) < overlap($1, saved.frame) }), overlap(area, saved.frame) >= 64 * 64 {
            let w = min(saved.width, area.width), h = min(saved.height, area.height)
            let at = CGPoint(x: min(max(saved.x, area.minX), area.maxX - w), y: min(max(saved.y, area.minY), area.maxY - h))
            return WindowPlace(CGRect(origin: at, size: CGSize(width: w, height: h)), fullScreen: saved.fullScreen)
        }
        // nine tenths of a small screen, still 16:10
        let scale = min(1, main.width * 0.9 / first.width, (main.height * 0.9 - titleBar) / first.height)
        let w = (first.width * scale).rounded(), h = (first.height * scale).rounded() + titleBar
        return WindowPlace(CGRect(x: (main.midX - w / 2).rounded(), y: (main.midY - h / 2).rounded(), width: w, height: h),
                           fullScreen: saved?.fullScreen ?? false)
    }

    private static func overlap(_ a: CGRect, _ b: CGRect) -> CGFloat {
        let i = a.intersection(b)
        return i.isNull ? 0 : i.width * i.height
    }

    static func read(_ file: URL) -> WindowPlace? {
        guard let data = try? Data(contentsOf: file), let p = try? JSONDecoder().decode(WindowPlace.self, from: data),
              [p.x, p.y, p.width, p.height].allSatisfy(\.isFinite) else { return nil }
        return p
    }

    func write(_ file: URL) {
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? JSONEncoder().encode(self).write(to: file, options: .atomic)
    }
}

/// What to ask of the window when full screen is wanted or not. The system animates each change and ignores a second one
/// meanwhile, so the last wish waits for the end of it. Pure, so the tests drive it.
struct FullScreenWish {
    private(set) var isOn = false
    private(set) var changing = false
    private var wanted: Bool?

    /// True: toggle the window now.
    mutating func want(_ on: Bool) -> Bool {
        if changing { wanted = on; return false }
        guard on != isOn else { return false }
        changing = true
        return true
    }

    /// The system began a change, whoever asked for it.
    mutating func began() { changing = true }

    /// The change is over. True: toggle again, for a wish that came meanwhile.
    mutating func ended(on: Bool) -> Bool {
        isOn = on
        changing = false
        guard let w = wanted else { return false }
        wanted = nil
        return want(w)
    }
}

/// Owns the window: its place, full screen (the green button, Control-Command-F, and the game's own option), and its memory.
final class WindowControl: NSObject, NSWindowDelegate {
    let window: NSWindow
    private let file: URL
    private var full = FullScreenWish()
    /// The last frame outside full screen.
    private var frame: CGRect
    private var saving: DispatchWorkItem?

    /// `window.changed` of the bridge: 'windowed' or 'fullscreen'.
    var onMode: (String) -> Void = { _ in }
    /// The window has the keyboard, or lost it.
    var onKey: (Bool) -> Void = { _ in }
    /// Something of the window can be seen, or it is minimized, hidden, or covered.
    var onSeen: (Bool) -> Void = { _ in }

    var mode: String { full.isOn ? "fullscreen" : "windowed" }
    private(set) var seen = true
    private let startsFull: Bool

    init(content: NSViewController, file: URL) {
        self.file = file
        let style: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable]
        let bar = NSWindow.frameRect(forContentRect: .zero, styleMask: style).height
        let screens = [NSScreen.main].compactMap { $0 } + NSScreen.screens.filter { $0 != NSScreen.main }
        let place = WindowPlace.start(saved: WindowPlace.read(file), areas: screens.map(\.visibleFrame), titleBar: bar)
        startsFull = place.fullScreen
        frame = place.frame
        window = GameWindow(contentRect: NSWindow.contentRect(forFrameRect: frame, styleMask: style), styleMask: style, backing: .buffered, defer: false)
        super.init()
        window.title = "Billionaire Kart"
        window.isReleasedWhenClosed = false
        window.isRestorable = false   // window.json remembers it
        window.collectionBehavior = [.fullScreenPrimary]
        window.contentMinSize = WindowPlace.smallest
        // the title bar is the game's night blue
        window.appearance = NSAppearance(named: .darkAqua)
        window.titlebarAppearsTransparent = true
        window.backgroundColor = GameViewController.night
        window.contentViewController = content
        window.setFrame(frame, display: false)   // a content view controller brings its view's size along
        window.delegate = self
    }

    func show() {
        window.makeKeyAndOrderFront(nil)
        if startsFull { setMode("fullscreen") }
    }

    func setMode(_ mode: String) {
        guard mode == "fullscreen" || mode == "windowed" else { return }
        if full.want(mode == "fullscreen") { window.toggleFullScreen(nil) }
    }

    func save() {
        saving?.cancel()
        saving = nil
        WindowPlace(frame, fullScreen: full.isOn).write(file)
    }

    private func saveSoon() {
        saving?.cancel()
        let w = DispatchWorkItem { [weak self] in self?.save() }
        saving = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5, execute: w)
    }

    private func moved() {
        guard !full.isOn, !full.changing, !window.isMiniaturized else { return }
        frame = window.frame
        saveSoon()
    }

    private func ended(on: Bool) {
        let again = full.ended(on: on)
        BKLog.say("window: \(mode)")
        onMode(mode)
        saveSoon()
        if again { window.toggleFullScreen(nil) }
    }

    func windowDidMove(_ n: Notification) { moved() }
    func windowDidResize(_ n: Notification) { moved() }
    func windowWillEnterFullScreen(_ n: Notification) { full.began() }
    func windowWillExitFullScreen(_ n: Notification) { full.began() }
    func windowDidEnterFullScreen(_ n: Notification) { ended(on: true) }
    func windowDidExitFullScreen(_ n: Notification) { ended(on: false) }
    func windowDidFailToEnterFullScreen(_ window: NSWindow) { ended(on: false) }
    func windowDidFailToExitFullScreen(_ window: NSWindow) { ended(on: true) }
    func windowDidBecomeKey(_ n: Notification) { onKey(true) }
    func windowDidResignKey(_ n: Notification) { onKey(false) }
    func windowDidChangeOcclusionState(_ n: Notification) {
        let now = window.occlusionState.contains(.visible)
        guard now != seen else { return }
        seen = now
        onSeen(now)
    }
}
