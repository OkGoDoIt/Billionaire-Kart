import AVFoundation
import UIKit

extension LoadController {
    func registerCameraAccess(status: @escaping () -> AVAuthorizationStatus = { AVCaptureDevice.authorizationStatus(for: .video) },
                              open: @escaping (URL, @escaping (Bool) -> Void) -> Void = { UIApplication.shared.open($0, completionHandler: $1) }) {
        bridge.addCaps(["cameraAccess"])
        // Reading authorization never asks for it. Only a player on the keypad can leave for Settings.
        bridge.onRequest("camera.status", cap: "cameraAccess") { [weak self] a, reply in
            guard let self, a.isEmpty, self.lastScreen == "onlineJoin", !self.scanning else {
                return reply(.failure(.invalid("camera.status")))
            }
            let state: String
            switch status() {
            case .denied: state = "denied"
            case .restricted: state = "restricted"
            case .authorized: state = "granted"
            case .notDetermined: state = "prompt"
            @unknown default: state = "unknown"
            }
            reply(.success(["state": state]))
        }
        bridge.onRequest("camera.openSettings", cap: "cameraAccess", sideEffect: true) { [weak self] a, reply in
            guard let self, a.isEmpty, self.lastScreen == "onlineJoin", !self.scanning,
                  status() == .denied,
                  let url = URL(string: UIApplication.openSettingsURLString) else {
                return reply(.failure(.init(code: "denied", message: "camera.openSettings")))
            }
            open(url) { ok in
                reply(ok ? .success([:]) : .failure(.init(code: "failed", message: "open")))
            }
        }
    }
}
