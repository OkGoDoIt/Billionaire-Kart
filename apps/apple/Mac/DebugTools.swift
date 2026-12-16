#if DEBUG
import AppKit

/// Debug builds only, never announced: notices a test script (-BKScript) uses to press real keys, click, use the menu bar,
/// and resize the window, all through AppKit, and to write to the log.
enum DebugTools {
    static func attach(to bridge: BridgeHost, window: NSWindow, network: @escaping (Bool) -> Void) {
        bridge.onNotice("debug.log") { a in BKLog.say("page: \(a.string("text", max: 60_000) ?? "?")") }
        bridge.onNotice("debug.network") { a in if let on = a.bool("on") { network(on) } }
        // debug.key {code: the Mac's key code, chars, mods: "cmd ctrl alt shift", down?: only this half}
        bridge.onNotice("debug.key") { a in
            guard let code = a.number("code") else { return }
            let chars = a.string("chars", max: 8) ?? "", mods = a.string("mods", max: 40) ?? ""
            var flags: NSEvent.ModifierFlags = []
            for (word, flag) in [("cmd", NSEvent.ModifierFlags.command), ("ctrl", .control), ("alt", .option), ("shift", .shift)] where mods.contains(word) { flags.insert(flag) }
            for down in a.bool("down").map({ [$0] }) ?? [true, false] {
                if let e = NSEvent.keyEvent(with: down ? .keyDown : .keyUp, location: .zero, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime,
                                            windowNumber: window.windowNumber, context: nil, characters: chars, charactersIgnoringModifiers: chars,
                                            isARepeat: a.bool("again") ?? false, keyCode: UInt16(code)) { NSApp.postEvent(e, atStart: false) }
            }
        }
        // debug.click {x, y: in the page, right}
        bridge.onNotice("debug.click") { a in
            guard let x = a.number("x"), let y = a.number("y"), let h = window.contentView?.bounds.height else { return }
            let right = a.bool("right") ?? false
            for type in right ? [NSEvent.EventType.rightMouseDown, .rightMouseUp] : [.mouseMoved, .leftMouseDown, .leftMouseUp] {
                if let e = NSEvent.mouseEvent(with: type, location: NSPoint(x: x, y: h - y), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                              windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1) { NSApp.postEvent(e, atStart: false) }
            }
        }
        bridge.onNotice("debug.menu") { a in
            guard let title = a.string("title", max: 100) else { return }
            for top in NSApp.mainMenu?.items ?? [] {
                if let i = top.submenu?.indexOfItem(withTitle: title), i >= 0 { top.submenu?.update(); top.submenu?.performActionForItem(at: i); return }
            }
            BKLog.say("debug: no menu item \(title)")
        }
        bridge.onNotice("debug.menus") { _ in
            for top in NSApp.mainMenu?.items ?? [] {
                top.submenu?.update()
                BKLog.say("menu: \(top.submenu?.title ?? ""): " + (top.submenu?.items ?? []).map { $0.isSeparatorItem ? "-" : $0.title + ($0.isEnabled ? "" : " (off)") + ($0.isHidden ? " (hidden)" : $0.isAlternate ? " (alternate)" : "") + " [\($0.keyEquivalentModifierMask.rawValue >> 16) \($0.keyEquivalent)]" }.joined(separator: " | "))
            }
        }
        // debug.open {menu: "Game"}: shows one menu for two seconds, to take a picture of it
        bridge.onNotice("debug.open") { a in
            guard let m = NSApp.mainMenu?.items.compactMap(\.submenu).first(where: { $0.title == a.string("menu", max: 40) }), let frame = window.contentView.map({ window.convertToScreen($0.frame) }) else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { m.cancelTracking() }
            m.popUp(positioning: nil, at: NSPoint(x: frame.minX + 40, y: frame.maxY - 40), in: nil)
        }
        // debug.size {w, h, bare: no title bar and square corners, for the store's pictures}
        bridge.onNotice("debug.size") { a in
            if a.bool("bare") == true { window.styleMask = .borderless }
            if let w = a.number("w"), let h = a.number("h") { window.setContentSize(NSSize(width: w, height: h)) }
        }
        // debug.forget: as on a new Mac at the next start (the page clears its own storage first)
        bridge.onNotice("debug.forget") { _ in
            try? FileManager.default.removeItem(at: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("save"))
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { exit(0) }
        }
        bridge.onNotice("debug.restore") { _ in window.deminiaturize(nil) }
        bridge.onNotice("debug.focus") { a in
            if a.bool("on") == false { NSApp.deactivate() } else { NSApp.activate() }
        }
    }
}
#endif
