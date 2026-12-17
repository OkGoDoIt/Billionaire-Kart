import UIKit

/// The iPad's menu bar (iPadOS 26), and the list of keys that older ones show while Command is held. The items are the Mac's
/// (Mac/MainMenu.swift): the page says which can be chosen now (`menubar.state`) and does what one says (`menubar.choose`), in
/// src/platform/menubar.js. The Edit and Window menus are the system's own.
@MainActor final class MenuBar {
    static let shared = MenuBar()

    private struct Item {
        let id: String, title: String
        var key = ""
    }
    private static let game: [[Item]] = [
        [Item(id: "cup", title: "Continue Cup"), Item(id: "gp", title: "Grand Prix", key: "1"), Item(id: "quick", title: "Quick Race", key: "2"), Item(id: "trial", title: "Time Trial", key: "3"), Item(id: "online", title: "Online", key: "4")],
        [Item(id: "pause", title: "Pause"), Item(id: "restart", title: "Restart Race"), Item(id: "leave", title: "Leave Race")],
        [Item(id: "playTogether", title: "Play Together"), Item(id: "addFriends", title: "Add Friends"),
         Item(id: "records", title: "Records"), Item(id: "achievements", title: "Achievements"), Item(id: "leaderboards", title: "Leaderboards")],
    ]
    private static let help: [[Item]] = [
        [Item(id: "howto", title: "How to Play")],
        [Item(id: "support", title: "Support"), Item(id: "privacy", title: "Privacy Policy"), Item(id: "website", title: "Billionaire Kart Website")],
    ]

    /// An item of the game was chosen.
    var choose: (String) -> Void = { _ in }
    private var said: [String: Any]?
    private var can: [String: Any] { said?.object("items") ?? [:] }

    func attach(to bridge: BridgeHost) {
        bridge.addCaps(["menubar"])
        bridge.onNotice("menubar.state", cap: "menubar") { [weak self] a in MainActor.assumeIsolated { self?.update(a) } }
        choose = { [weak bridge] in bridge?.send(event: "menubar.choose", data: ["id": $0]) }
    }

    /// What the page last said; nil: a new page, which has said nothing.
    func update(_ a: [String: Any]?) {
        said = a
        UIMenuSystem.main.setNeedsRevalidate()
    }

    func build(_ builder: UIMenuBuilder) {
        guard builder.system == .main else { return }
        for menu in [UIMenu.Identifier.file, .format, .toolbar, .openRecent] { builder.remove(menu: menu) }
        builder.replace(menu: .preferences, with: UIMenu(options: .displayInline, children: [command(Item(id: "settings", title: "Settings…", key: ","))]))
        let game = UIMenu(title: "Game", identifier: UIMenu.Identifier("game"), children: sections(MenuBar.game))
        builder.insertSibling(game, beforeMenu: .view)
        builder.insertChild(UIMenu(options: .displayInline, children: [command(Item(id: "sound", title: "Sound"))]), atStartOfMenu: .view)
        builder.replaceChildren(ofMenu: .help) { _ in self.sections(MenuBar.help) }
    }

    #if DEBUG
    /// `-BKSelfTest menu`: what each item says on the screen the page is on, in the log.
    func describe() -> String {
        (MenuBar.game + MenuBar.help + [[Item(id: "settings", title: "Settings…", key: ","), Item(id: "sound", title: "Sound")]]).joined().map { i in
            let c = command(i)
            validate(c, busy: false)
            return c.title + (c.attributes.contains(.hidden) ? " (hidden)" : c.attributes.contains(.disabled) ? " (gray)" : "") + (c.state == .on ? " (on)" : "")
        }.joined(separator: " | ")
    }
    #endif

    private func sections(_ list: [[Item]]) -> [UIMenuElement] {
        list.map { UIMenu(options: .displayInline, children: $0.map(command)) }
    }

    private func command(_ i: Item) -> UICommand {
        let action = #selector(GameViewController.menuChosen(_:))
        return i.key.isEmpty ? UICommand(title: i.title, action: action, propertyList: i.id)
            : UIKeyCommand(title: i.title, action: action, input: i.key, modifierFlags: .command, propertyList: i.id)
    }

    /// Gray what cannot be chosen now, and hide what this copy of the game does not have.
    func validate(_ command: UICommand, busy: Bool) {
        guard let id = command.propertyList as? String else { return }
        let on = can.bool(id)
        let hidden = on == nil && (said != nil || ["website", "cup", "addFriends", "playTogether"].contains(id))
        command.attributes = hidden ? [.disabled, .hidden] : on == true && !busy ? [] : .disabled
        if id == "pause" { command.title = said?.bool("paused") == true ? "Resume" : "Pause" }
        if id == "sound" { command.state = said?.bool("sound") == false ? .off : .on }
    }

    func chosen(_ command: UICommand) {
        if let id = command.propertyList as? String, can.bool(id) == true { choose(id) }
    }
}
