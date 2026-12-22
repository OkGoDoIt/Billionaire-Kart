import AppKit

/// The menu bar. The items of the game (Grand Prix, Pause, Support, and so on) have an id: the page says which of them can be
/// chosen now (`menubar.state`) and does what one says (`menubar.choose`), in src/platform/menubar.js. Until a page has
/// spoken they are all gray, and one that a page never names is not in this copy of the game, so it is hidden.
final class MainMenu: NSObject, NSMenuItemValidation {
    let bar = NSMenu()
    /// An item of the game was chosen.
    var choose: (String) -> Void = { _ in }

    private var items: [String: NSMenuItem] = [:]
    private var can: [String: Bool] = [:]
    private var state: [String: Any]?
    private let name: String

    init(name: String = "Billionaire Kart") {
        self.name = name
        super.init()
        rebuild()
    }

    /// AppKit keeps the menu bar installed. Replace its labels without dropping the last
    /// command availability, selection handler or sound state supplied by the current page.
    func rebuild() {
        bar.removeAllItems()
        items.removeAll()
        let services = NSMenuItem(title: bkText("Services"), action: nil, keyEquivalent: "")
        services.submenu = NSMenu(title: bkText("Services"))
        NSApp?.servicesMenu = services.submenu
        func about() -> NSMenuItem {
            let entry = item(bkText("About {app}", ["app": name]), #selector(showAbout(_:)))
            entry.target = self
            return entry
        }
        menu(name, [
            about(), .separator(),
            game("settings", "Settings…", ","),
            .separator(), services, .separator(),
            item(bkText("Hide {app}", ["app": name]), #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            .separator(),
            item(bkText("Quit {app}", ["app": name]), #selector(NSApplication.terminate(_:)), "q"),
        ])
        // Game takes the place of File in this single-window game.
        menu("Game", sections(GameCommand.game) + [.separator(), item("Close Window", #selector(NSWindow.performClose(_:)), "w")])
        menu("Edit", [
            item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]),
            .separator(), item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a"),
        ])
        menu("View", [
            game("sound", "Sound"),
            .separator(),
            item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        menu("Player", sections(GameCommand.player))
        menu("Race", sections(GameCommand.race))
        NSApp?.windowsMenu = menu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
            .separator(),
            item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
        ])
        NSApp?.helpMenu = menu("Help", sections(GameCommand.help) + [.separator(), about()])
        items["howto"]?.keyEquivalent = "/"
        items["howto"]?.keyEquivalentModifierMask = [.command, .shift]
        for id in GameCommand.optional { items[id]?.isHidden = true }
        let symbols = ["keyboard": "keyboard", "pad": "gamecontroller", "pair": "iphone", "gp": "trophy",
                       "quick": "flag.checkered", "trial": "stopwatch", "online": "globe", "records": "chart.bar",
                       "rescue": "lifepreserver", "restart": "arrow.clockwise", "shareResult": "square.and.arrow.up",
                       "shareRoom": "square.and.arrow.up", "qr": "qrcode", "rules": "slider.horizontal.3", "onlineName": "person",
                       "howto": "questionmark.circle", "support": "lifepreserver", "privacy": "hand.raised", "website": "safari"]
        for (id, symbol) in symbols { items[id]?.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
        update(state)
    }

    /// What the page last said (`menubar.state`); nil: a new page, which has said nothing.
    func update(_ a: [String: Any]?) {
        state = a
        let now = a?.object("items") ?? [:]
        can = items.keys.reduce(into: [:]) { $0[$1] = now.bool($1) }
        if a != nil { for (id, item) in items { item.isHidden = can[id] == nil } }
        for id in ["pause", "leave", "leaveRoom"] {
            if let title = GameCommand.title(id, state: a) { items[id]?.title = bkText(title) }
        }
        let icon = a?.bool("paused") == true ? "play" : a?.bool("net") == true ? "list.bullet" : "pause"
        items["pause"]?.image = NSImage(systemSymbolName: icon, accessibilityDescription: nil)
        items["sound"]?.state = a?.bool("sound") == false ? .off : .on
    }

    // AppKit supplies the app icon, marketing version, and build number from the signed bundle.
    @objc private func showAbout(_ sender: NSMenuItem) {
        let homepage = NSAttributedString(string: bkText("Billionaire Kart Homepage"), attributes: [
            .link: ShellConfig.releaseLiveOrigin + "/", .font: NSFont.systemFont(ofSize: NSFont.systemFontSize),
        ])
        NSApp.orderFrontStandardAboutPanel(options: [.credits: homepage])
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
        let m = NSMenu(title: bkText(title)), top = NSMenuItem()
        list.forEach(m.addItem)
        top.submenu = m
        bar.addItem(top)
        return m
    }

    private func sections(_ groups: [[GameCommand]]) -> [NSMenuItem] {
        var list: [NSMenuItem] = []
        for group in groups {
            if !list.isEmpty { list.append(.separator()) }
            list += group.map { game($0.id, $0.title, $0.key) }
        }
        return list
    }

    private func game(_ id: String, _ title: String, _ key: String = "") -> NSMenuItem {
        let i = item(title, #selector(chosen(_:)), key)
        i.target = self
        i.representedObject = id
        items[id] = i
        return i
    }

    private func item(_ title: String, _ action: Selector, _ key: String = "", _ with: NSEvent.ModifierFlags = .command) -> NSMenuItem {
        let i = NSMenuItem(title: bkText(title), action: action, keyEquivalent: key)
        if !key.isEmpty { i.keyEquivalentModifierMask = with }
        return i
    }
}
