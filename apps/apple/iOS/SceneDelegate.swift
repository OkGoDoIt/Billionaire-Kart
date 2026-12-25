import UIKit

/// One window, one game view controller. Forwards links (cold and warm) and the scene lifecycle (3.6.0, 5.6).
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var game: GameViewController?
    private var backgroundedAt: Date?
    /// On the way to the front, and not there yet.
    private var returning: DispatchWorkItem?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        if GameLanguage.use(nil) { UIMenuSystem.main.setNeedsRebuild() }
        let vc = GameViewController()
        for ctx in options.urlContexts { vc.receiveLink(ctx.url, warm: false) }
        if let item = options.shortcutItem { vc.receive(item, warm: false) }
        for activity in options.userActivities where activity.activityType == NSUserActivityTypeBrowsingWeb {
            if let url = activity.webpageURL { vc.receiveLink(url, warm: false) }
        }
        let window = UIWindow(windowScene: windowScene)
        window.backgroundColor = GameViewController.night
        window.rootViewController = vc
        window.makeKeyAndVisible()
        self.window = window
        game = vc
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for ctx in URLContexts { game?.receiveLink(ctx.url, warm: true) }
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        game?.receive(shortcutItem, warm: true)
        completionHandler(true)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        guard userActivity.activityType == NSUserActivityTypeBrowsingWeb, let url = userActivity.webpageURL else { return }
        game?.receiveLink(url, warm: true)
    }

    func sceneWillResignActive(_ scene: UIScene) {
        game?.lifecycle(pause: true, reason: "inactive")
        RoomCall.shared.leaving()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        returning?.cancel()
        returning = nil
        if backgroundedAt == nil { backgroundedAt = Date() }
        RoomCall.shared.left()
        game?.lifecycle(pause: true, reason: "background")
    }

    func sceneWillEnterForeground(_ scene: UIScene) {
        game?.lifecycle(pause: false, reason: "background")
        // Something in front of the game (a call, an alert) can keep it from becoming active: then it goes on as well.
        let w = DispatchWorkItem { [weak self] in self?.returned() }
        returning = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: w)
    }

    /// The game is really in front. A page that iOS ended meanwhile loads again only now: one that began to load while the
    /// app was still on its way, and could go straight back, came up and was never given another frame (#701).
    private func returned() {
        guard let w = returning else { return }
        w.cancel()
        returning = nil
        let away = backgroundedAt.map { Date().timeIntervalSince($0) } ?? 0
        backgroundedAt = nil
        game?.cameToForeground(after: away)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        game?.lifecycle(pause: false, reason: "inactive")
        returned()
        RoomCall.shared.back()
    }
}
