import CoreImage.CIFilterBuiltins
import UIKit
import XCTest

final class QRPhotoTests: XCTestCase {
    @MainActor func testReadsAnOffCenterInvitationAndNeverChoosesBetweenTwoCodes() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".png")
        defer { try? FileManager.default.removeItem(at: url) }
        try Data("not an image".utf8).write(to: url)
        XCTAssertEqual(QRPhoto.read(url), ["reason": "unreadable"])

        let invitation = "https://billionaire-kart.okgodoit.com/r/BCDF?screen=TV&i=abcdefghij"
        let controller = "https://billionaire-kart.okgodoit.com/pad/#LMNP"
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 1080, height: 2400), format: format)
        func read(_ codes: [String]) throws -> [String: String] {
            let data = renderer.pngData { context in
                UIColor.white.setFill()
                context.fill(CGRect(x: 0, y: 0, width: 1080, height: 2400))
                context.cgContext.interpolationQuality = .none
                for (i, code) in codes.enumerated() {
                    let filter = CIFilter.qrCodeGenerator()
                    filter.message = Data(code.utf8)
                    let qr = filter.outputImage!
                    let image = CIContext().createCGImage(qr, from: qr.extent)!
                    UIImage(cgImage: image).draw(in: CGRect(x: 64, y: i == 0 ? 70 : 1780, width: 480, height: 480))
                }
            }
            try data.write(to: url)
            return QRPhoto.read(url)
        }
        XCTAssertEqual(try read([]), ["reason": "missing"])
        XCTAssertEqual(try read([invitation]), ["text": invitation])
        XCTAssertEqual(try read([invitation, controller]), ["reason": "multiple"])
    }
}
