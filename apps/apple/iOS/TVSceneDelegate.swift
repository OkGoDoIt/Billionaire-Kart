import UIKit

/// The external display's scene (role `windowExternalDisplayNonInteractive`): created by the system when a TV or
/// monitor is attached and, on iOS 27 and later, only while the game's scene accessory is switched on (9.2). It owns
/// nothing itself: it hands the scene to `ExternalDisplay`, which puts the game's window on it.
final class TVSceneDelegate: UIResponder, UIWindowSceneDelegate {
    static let configurationName = "TV"

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let s = scene as? UIWindowScene else { return }
        BKLog.say("tv scene: connected (\(session.role.rawValue))")
        ExternalDisplay.shared?.sceneConnected(s)
    }

    func windowScene(_ windowScene: UIWindowScene, didUpdate previousCoordinateSpace: UICoordinateSpace,
                     interfaceOrientation previousInterfaceOrientation: UIInterfaceOrientation,
                     traitCollection previousTraitCollection: UITraitCollection) {
        ExternalDisplay.shared?.sceneChanged(windowScene)
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        guard let s = scene as? UIWindowScene else { return }
        BKLog.say("tv scene: disconnected")
        ExternalDisplay.shared?.sceneDisconnected(s)
    }
}
