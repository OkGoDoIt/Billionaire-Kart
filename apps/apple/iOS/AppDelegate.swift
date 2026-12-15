import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        true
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
