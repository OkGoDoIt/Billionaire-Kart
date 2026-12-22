import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        true
    }

    /// A request of the room's has an answer, and the app may have been started for it alone, with no window.
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        guard RoomCall.sessions.contains(identifier) else { return completionHandler() }
        RoomCall.shared.wake(identifier, completionHandler)
    }

    /// The player swiped the game away: nobody is waiting in a room any more.
    func applicationWillTerminate(_ application: UIApplication) { RoomCall.quit() }

    override func buildMenu(with builder: UIMenuBuilder) {
        super.buildMenu(with: builder)
        if UIDevice.current.userInterfaceIdiom == .pad { MenuBar.shared.build(builder) }
    }

    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        // iOS 17-26: a TV or monitor arrives as a scene with the external display role (Info.plist); iOS 27 sends
        // it only through the scene accessory the game view controller registers (ExternalDisplay).
        if session.role == .windowExternalDisplayNonInteractive {
            let config = UISceneConfiguration(name: TVSceneDelegate.configurationName, sessionRole: session.role)
            config.delegateClass = TVSceneDelegate.self
            return config
        }
        return UISceneConfiguration(name: "Default", sessionRole: session.role)
    }
}
