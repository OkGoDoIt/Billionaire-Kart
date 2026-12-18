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

    init(name: String = "Billionaire Kart") {
        super.init()
        let services = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        services.submenu = NSMenu(title: "Services")
        NSApp?.servicesMenu = services.submenu
        func about() -> NSMenuItem {
            let entry = item("About \(name)", #selector(showAbout(_:)))
            entry.target = self
            return entry
        }
        menu(name, [
            about(), .separator(),
            game("settings", "Settings…", ","),
            .separator(), services, .separator(),
            item("Hide \(name)", #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            item("Show All", #selector(NSApplication.unhideAllApplications(_:))),
            .separator(),
            item("Quit \(name)", #selector(NSApplication.terminate(_:)), "q"),
        ])
        // Game takes the place of File in this single-window game.
        menu("Game", [
            game("cup", "Continue Cup"),
            game("gp", "Grand Prix", "1"), game("quick", "Quick Race", "2"), game("trial", "Time Trial", "3"), game("online", "Online", "4"),
            .separator(), game("create", "Race with Friends"), game("find", "Find a Race"), game("join", "Join with a Code…"),
            game("watchMenu", "Watch a Race…"), game("playTogether", "Play Together"), game("addFriends", "Add Friends…"),
            .separator(), game("shareRoom", "Share Room Link…"), game("qr", "Show Room Code"), game("gcInvite", "Invite Game Center Friends…"),
            game("screens", "Choose Screen…"), game("rules", "Change Rules…"), game("watchOnly", "Watch Only"),
            game("takeSeat", "Join as Racer"), game("start", "Start Race"), game("leaveRoom", "Leave Room"),
            .separator(), item("Close Window", #selector(NSWindow.performClose(_:)), "w"),
        ])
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
        menu("Player", [
            game("onlineName", "Change Online Name…"), game("localName", "Change Local Name…"), game("roomName", "Change Name for Friends…"),
            game("roomRacer", "Change Racer…"), .separator(),
            game("keyboard", "Keyboard Settings…"), game("pad", "Controller Settings…"), game("pair", "Pair a Phone…"),
            .separator(), game("records", "Records"), game("onlineBoard", "Rich List"), game("achievements", "Achievements"), game("leaderboards", "Leaderboards"),
        ])
        menu("Race", [
            game("pause", "Pause"), game("rescue", "Rescue Kart"), game("phones", "Join with a Phone…"),
            game("raceHelp", "How to Play"), game("raceSettings", "Settings…"),
            .separator(), game("again", "Race Again"), game("tracks", "Change Track…"), game("next", "Next Race"),
            game("standings", "Final Standings"), game("replayCup", "Replay Cup"), game("racers", "Change Racer…"),
            game("shareResult", "Share Result…"), game("main", "Main Menu"),
            .separator(), game("restart", "Restart Race"), game("leave", "Quit to Main Menu"),
        ])
        NSApp?.windowsMenu = menu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
            .separator(),
            item("Bring All to Front", #selector(NSApplication.arrangeInFront(_:))),
        ])
        let help = game("howto", "How to Play", "/")
        help.keyEquivalentModifierMask = [.command, .shift]
        NSApp?.helpMenu = menu("Help", [
            help, game("items", "Item Guide"), .separator(),
            game("support", "Support"), game("privacy", "Privacy Policy"), game("website", "Billionaire Kart Website"),
            .separator(), about(),
        ])
        for id in ["website", "cup", "addFriends", "playTogether", "roomName", "gcInvite", "watchOnly", "takeSeat",
                   "screens", "again", "tracks", "next", "standings", "replayCup", "racers", "shareResult", "main"] {
            items[id]?.isHidden = true
        }
        let symbols = ["keyboard": "keyboard", "pad": "gamecontroller", "pair": "iphone", "gp": "trophy",
                       "quick": "flag.checkered", "trial": "stopwatch", "online": "globe", "records": "chart.bar",
                       "rescue": "lifepreserver", "restart": "arrow.clockwise", "shareResult": "square.and.arrow.up",
                       "shareRoom": "square.and.arrow.up", "qr": "qrcode", "rules": "slider.horizontal.3", "onlineName": "person",
                       "howto": "questionmark.circle", "support": "lifepreserver", "privacy": "hand.raised", "website": "safari"]
        for (id, symbol) in symbols { items[id]?.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil) }
        update(nil)
    }

    /// What the page last said (`menubar.state`); nil: a new page, which has said nothing.
    func update(_ a: [String: Any]?) {
        let now = a?.object("items") ?? [:]
        can = items.keys.reduce(into: [:]) { $0[$1] = now.bool($1) }
        if a != nil { for (id, item) in items { item.isHidden = can[id] == nil } }
        let paused = a?.bool("paused") == true, online = a?.bool("net") == true, watching = a?.bool("watching") == true
        items["pause"]?.title = paused ? (watching ? "Resume Watching" : "Resume") : (online ? "Open Race Menu" : "Pause")
        items["pause"]?.image = NSImage(systemSymbolName: paused ? "play" : online ? "list.bullet" : "pause", accessibilityDescription: nil)
        items["leave"]?.title = watching ? "Stop Watching" : online ? "Leave Race" : "Quit to Main Menu"
        items["leaveRoom"]?.title = watching ? "Stop Watching" : "Leave Room"
        items["sound"]?.state = a?.bool("sound") == false ? .off : .on
    }

    // AppKit supplies the app icon, marketing version, and build number from the signed bundle.
    @objc private func showAbout(_ sender: NSMenuItem) {
        let homepage = NSAttributedString(string: "Billionaire Kart Homepage", attributes: [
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
