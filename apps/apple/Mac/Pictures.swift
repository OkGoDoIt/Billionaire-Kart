import AppKit

/// A picture the page hands over (a shared or saved result), and a free place for it in Downloads. The rules are the
/// iPhone app's and, for the name, the desktop app's (downloads.js).
enum Pictures {
    static let maxBytes = 4 * 1024 * 1024

    static func decode(_ a: [String: Any]) -> (data: Data, name: String)? {
        guard let mime = a.string("mime", max: 40), let ext = ["image/jpeg": "jpg", "image/png": "png"][mime],
              let text = a.string("base64", max: maxBytes), let data = Data(base64Encoded: text, options: .ignoreUnknownCharacters),
              NSImage(data: data) != nil else { return nil }
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-_ "))
        let stem = ((a.string("name", max: 120) ?? "") as NSString).deletingPathExtension
            .unicodeScalars.filter(allowed.contains).map(String.init).joined().trimmingCharacters(in: .whitespaces)
        return (data, (stem.isEmpty ? "billionaire-kart" : stem) + "." + ext)
    }

    /// "card.jpg", then "card (2).jpg", and so on.
    static func freePlace(for name: String, in folder: URL, taken: (URL) -> Bool) -> URL {
        let stem = (name as NSString).deletingPathExtension, ext = (name as NSString).pathExtension
        for n in 1..<1000 {
            let url = folder.appendingPathComponent(n == 1 ? name : "\(stem) (\(n)).\(ext)")
            if !taken(url) { return url }
        }
        return folder.appendingPathComponent("\(stem) (\(Int(Date().timeIntervalSince1970))).\(ext)")
    }

    static func save(_ data: Data, name: String) throws -> URL {
        let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
        let url = freePlace(for: name, in: folder) { FileManager.default.fileExists(atPath: $0.path) }
        try data.write(to: url, options: .withoutOverwriting)
        return url
    }
}
