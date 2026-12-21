import UIKit

/// The iPad's menu bar (iPadOS 26), and the list of keys that older ones show while Command is held. The items are the Mac's
/// (Mac/MainMenu.swift): the page says which can be chosen now (`menubar.state`) and does what one says (`menubar.choose`), in
/// src/platform/menubar.js. The Edit and Window menus are the system's own.
@MainActor final class MenuBar {
    static let shared = MenuBar()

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
        builder.replace(menu: .preferences, with: UIMenu(options: .displayInline, children: [command(GameCommand("settings", "Settings…", ","))]))
        let game = UIMenu(title: bkText("Game"), identifier: UIMenu.Identifier("game"), children: sections(GameCommand.game))
        builder.insertSibling(game, beforeMenu: .edit)
        let player = UIMenu(title: bkText("Player"), identifier: UIMenu.Identifier("player"), children: sections(GameCommand.player))
        builder.insertSibling(player, afterMenu: .view)
        builder.insertSibling(UIMenu(title: bkText("Race"), identifier: UIMenu.Identifier("race"), children: sections(GameCommand.race)), afterMenu: player.identifier)
        builder.insertChild(UIMenu(options: .displayInline, children: [command(GameCommand("sound", "Sound"))]), atStartOfMenu: .view)
        builder.replaceChildren(ofMenu: .help) { _ in self.sections(GameCommand.help) + [
            UIMenu(options: .displayInline, children: [UICommand(title: bkText("About Billionaire Kart"), action: #selector(GameViewController.showAbout(_:)))])
        ] }
    }

    #if DEBUG
    /// `-BKSelfTest menu`: what each item says on the screen the page is on, in the log.
    func describe() -> String {
        (GameCommand.game + GameCommand.player + GameCommand.race + GameCommand.help + [[GameCommand("settings", "Settings…", ","), GameCommand("sound", "Sound")]]).joined().map { i in
            let c = command(i)
            validate(c, busy: false)
            return c.title + (c.attributes.contains(.hidden) ? " (hidden)" : c.attributes.contains(.disabled) ? " (gray)" : "") + (c.state == .on ? " (on)" : "")
        }.joined(separator: " | ")
    }
    #endif

    private func sections(_ list: [[GameCommand]]) -> [UIMenuElement] {
        list.map { UIMenu(options: .displayInline, children: $0.map(command)) }
    }

    private func command(_ i: GameCommand) -> UICommand {
        let action = #selector(GameViewController.menuChosen(_:))
        return i.key.isEmpty ? UICommand(title: bkText(i.title), action: action, propertyList: i.id)
            : UIKeyCommand(title: bkText(i.title), action: action, input: i.key, modifierFlags: .command, propertyList: i.id)
    }

    /// Gray what cannot be chosen now, and hide what this copy of the game does not have.
    func validate(_ command: UICommand, busy: Bool) {
        guard let id = command.propertyList as? String else { return }
        let on = can.bool(id)
        let hidden = on == nil && (said != nil || GameCommand.optional.contains(id))
        command.attributes = hidden ? [.disabled, .hidden] : on == true && !busy ? [] : .disabled
        if let title = GameCommand.title(id, state: said) { command.title = bkText(title) }
        if id == "sound" { command.state = said?.bool("sound") == false ? .off : .on }
    }

    func chosen(_ command: UICommand) {
        if let id = command.propertyList as? String, can.bool(id) == true { choose(id) }
    }
}
