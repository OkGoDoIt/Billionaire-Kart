import AppKit

/// The menu bar. The items of the game (Grand Prix, Pause, Support, and so on) have an id: the page says which of them can be
/// chosen now (`menubar.state`) and does what one says (`menubar.choose`), in src/platform/menubar.js. Until a page has
/// spoken they are all gray, and one that a page never names is not in this copy of the game, so it is hidden.
///
/// No Edit menu: a room code is typed straight into the game, and the one text field takes the Command keys by itself
/// (`GameWebView`).
final class MainMenu: NSObject, NSMenuItemValidation {
    let bar = NSMenu()
    /// An item of the game was chosen.
    var choose: (String) -> Void = { _ in }

    private var items: [String: NSMenuItem] = [:]
    private var can: [String: Bool] = [:]

    init(name: String = "Billionaire Kart") {
        super.init()
        menu(name, [
            item("About \(name)", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            .separator(),
            game("settings", "Settings…", ","),
            .separator(),
            item("Hide \(name)", #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            .separator(),
            item("Quit \(name)", #selector(NSApplication.terminate(_:)), "q"),
        ])
        menu("Game", [
            game("cup", "Continue Cup"),
            game("gp", "Grand Prix", "1"), game("quick", "Quick Race", "2"), game("trial", "Time Trial", "3"), game("online", "Online", "4"),
            .separator(),
            game("pause", "Pause"), game("restart", "Restart Race"), game("leave", "Leave Race"),
            .separator(),
            game("playTogether", "Play Together"), game("addFriends", "Add Friends"),
            game("records", "Records"), game("achievements", "Achievements"), game("leaderboards", "Leaderboards"),
        ])
        menu("View", [
            game("sound", "Sound"),
            .separator(),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),   // AppKit turns it into Exit Full Screen
        ])
        NSApp?.windowsMenu = menu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
            item("Close", #selector(NSWindow.performClose(_:)), "w"),
            .separator(),
            item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
        ])
        NSApp?.helpMenu = menu("Help", [
            game("howto", "How to Play"),
            .separator(),
            game("support", "Support"), game("privacy", "Privacy Policy"), game("website", "Billionaire Kart Website"),
        ])
        for id in ["website", "cup", "addFriends", "playTogether"] { items[id]?.isHidden = true }   // until the page names them
        update(nil)
    }

    /// What the page last said (`menubar.state`); nil: a new page, which has said nothing.
    func update(_ a: [String: Any]?) {
        let now = a?.object("items") ?? [:]
        can = items.keys.reduce(into: [:]) { $0[$1] = now.bool($1) }
        if a != nil { for (id, item) in items { item.isHidden = can[id] == nil } }
        items["pause"]?.title = a?.bool("paused") == true ? "Resume" : "Pause"
        items["sound"]?.state = a?.bool("sound") == false ? .off : .on
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        guard let id = item.representedObject as? String else { return true }
        return can[id] == true && NSApp.keyWindow?.attachedSheet == nil
    }

    @objc private func chosen(_ sender: NSMenuItem) {
        if let id = sender.representedObject as? String { choose(id) }
    }

    @discardableResult
    private func menu(_ title: String, _ list: [NSMenuItem]) -> NSMenu {
        let m = NSMenu(title: title), top = NSMenuItem()
        list.forEach(m.addItem)
        top.submenu = m
        bar.addItem(top)
        return m
    }

    private func game(_ id: String, _ title: String, _ key: String = "") -> NSMenuItem {
        let i = item(title, #selector(chosen(_:)), key)
        i.target = self
        i.representedObject = id
        items[id] = i
        return i
    }

    private func item(_ title: String, _ action: Selector, _ key: String = "", _ with: NSEvent.ModifierFlags = .command) -> NSMenuItem {
        let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
        if !key.isEmpty { i.keyEquivalentModifierMask = with }
        return i
    }
}
