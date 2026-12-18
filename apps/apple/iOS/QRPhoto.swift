import CoreImage
import ImageIO
import PhotosUI
import UniformTypeIdentifiers
import Vision

/// The player picks one photo or screenshot. Photos grants access to that file alone. Only
/// the QR text goes back to the join screen, which handles it just like a camera result.
@MainActor final class QRPhoto: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private var picker: PHPickerViewController?
    private var progress: Progress?
    private var reply: BridgeHost.Reply?

    func register(on loader: LoadController, present: @escaping (PHPickerViewController) -> Bool) {
        loader.bridge.addCaps(["qrPhoto"])
        // Like Share, the player must close the previous sheet before asking again.
        loader.bridge.onRequest("qr.photo", cap: "qrPhoto", sideEffect: true, gap: 0) { [weak self, weak loader] args, reply in
            guard let self, let loader, args.isEmpty, loader.lastScreen == "onlineJoin", !loader.scanning else {
                return reply(.failure(.invalid("qr.photo")))
            }
            // Typing cancels the page's interest in a selection. If Photos is still
            // fetching that image from iCloud, the next pick takes its place immediately.
            if self.progress != nil { self.cancel() }
            guard self.picker == nil else { return reply(.success(["reason": "unavailable"])) }
            var config = PHPickerConfiguration()
            config.filter = .images
            config.selectionLimit = 1
            config.preferredAssetRepresentationMode = .current
            let picker = PHPickerViewController(configuration: config)
            self.picker = picker
            self.reply = reply
            picker.delegate = self
            guard present(picker) else { return self.finish(["reason": "unavailable"]) }
            // UIKit can reject a presentation during another overlay's transition
            // without ever calling the completion. Never time out a visible picker.
            DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self, weak picker] in
                if let picker { self?.checkPresentation(of: picker) }
            }
        }
    }

    func checkPresentation(of sheet: PHPickerViewController) {
        guard picker === sheet, progress == nil, sheet.presentingViewController == nil,
              !sheet.isBeingPresented, sheet.viewIfLoaded?.window == nil else { return }
        finish(["reason": "unavailable"])
    }

    func cancel() { finish(["cancelled": true]) }

    private func finish(_ result: BridgeHost.Args) {
        guard let sheet = picker else { return }
        picker = nil
        progress?.cancel()
        progress = nil
        sheet.delegate = nil
        if sheet.presentingViewController != nil && !sheet.isBeingDismissed { sheet.dismiss(animated: true) }
        let done = reply
        reply = nil
        done?(.success(result))
    }

    func presentationControllerDidDismiss(_ controller: UIPresentationController) {
        if controller.presentedViewController === picker && progress == nil { cancel() }
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        guard self.picker === picker, progress == nil else { return }
        guard let item = results.first?.itemProvider else { return cancel() }
        picker.dismiss(animated: true)
        load(item, for: picker)
    }

    func load(_ item: NSItemProvider, for picker: PHPickerViewController) {
        // The temporary URL expires when the provider's callback returns. Read on that
        // background queue. A new request always has a different picker, even on the same keypad.
        progress = item.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { [weak self, weak picker] url, _ in
            let result = autoreleasepool { Self.read(url) }
            DispatchQueue.main.async {
                guard let self, let picker, self.picker === picker else { return }
                guard UIApplication.shared.applicationState == .active else { return self.cancel() }
                self.finish(result)
            }
        }
        // A cloud-only photo can stall while downloading. Keep the keypad usable.
        DispatchQueue.main.asyncAfter(deadline: .now() + 45) { [weak self, weak picker] in
            guard let self, let picker, self.picker === picker else { return }
            self.finish(["reason": "unavailable"])
        }
    }

    /// Fit the whole photo into a bounded bitmap, respecting its orientation. A screenshot
    /// can have its code in a corner, outside the live viewfinder's center square.
    nonisolated static func read(_ file: URL?) -> [String: String] {
        let options = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                       kCGImageSourceCreateThumbnailWithTransform: true,
                       kCGImageSourceThumbnailMaxPixelSize: 2048] as CFDictionary
        guard let file, let source = CGImageSourceCreateWithURL(file as CFURL, nil), CGImageSourceGetCount(source) > 0,
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options) else { return ["reason": "unreadable"] }
        let request = VNDetectBarcodesRequest()
        request.symbologies = [.qr]
        let codes: [String?]
        if (try? VNImageRequestHandler(cgImage: image).perform([request])) != nil,
           let matches = request.results, !matches.isEmpty {
            codes = matches.map(\.payloadStringValue)
        } else {
            // Vision can fail to load its model or return no observations on the same
            // input. Core Image's QR detector works without that model.
            guard let detector = CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])
            else { return ["reason": "unavailable"] }
            codes = detector.features(in: CIImage(cgImage: image)).map { ($0 as? CIQRCodeFeature)?.messageString }
        }
        guard !codes.isEmpty else { return ["reason": "missing"] }
        guard codes.count == 1 else { return ["reason": "multiple"] }
        guard let text = codes[0], !text.isEmpty else { return ["reason": "unreadable"] }
        return ["text": text]
    }
}
