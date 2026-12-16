import AppKit

/// The Mac app: one window with the game in it. Closing the window quits.
@main
final class AppDelegate: NSObject, NSApplicationDelegate {
    private static let delegate = AppDelegate()   // the application holds it weakly

    static func main() {
        NSApplication.shared.delegate = delegate
        NSApplication.shared.run()
    }

    /// Made before the app has finished launching: a link that opens the app arrives in between.
    private lazy var game = GameViewController()

    func applicationWillFinishLaunching(_ notification: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
        NSApp.mainMenu = MainMenu.make()
        _ = game
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        game.openWindow()
        NSApp.activate()
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls { game.receiveLink(url) }
    }

    func application(_ application: NSApplication, continue userActivity: NSUserActivity,
                     restorationHandler: @escaping ([any NSUserActivityRestoring]) -> Void) -> Bool {
        guard userActivity.activityType == NSUserActivityTypeBrowsingWeb, let url = userActivity.webpageURL else { return false }
        game.receiveLink(url)
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) { game.willQuit() }
}
