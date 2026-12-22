import UIKit

/// One window, one game view controller. Forwards links (cold and warm) and the scene lifecycle (3.6.0, 5.6).
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var game: GameViewController?
    private var backgroundedAt: Date?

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
        backgroundedAt = Date()
        RoomCall.shared.left()
        game?.lifecycle(pause: true, reason: "background")
    }

    func sceneWillEnterForeground(_ scene: UIScene) {
        let away = backgroundedAt.map { Date().timeIntervalSince($0) } ?? 0
        backgroundedAt = nil
        game?.lifecycle(pause: false, reason: "background")
        game?.cameToForeground(after: away)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        game?.lifecycle(pause: false, reason: "inactive")
        RoomCall.shared.back()
    }
}
