import Foundation
import WebKit

/// Serves the game at `bkapp://game/`: the running version's files, the app's own `Game` folder unless that is a
/// downloaded one (docs/native/offline-updates.md).
/// `/` and any path ending `/` serve that folder's index.html; `..` is refused; a missing file is an HTTP 404 response;
/// every response carries status, Content-Type, Content-Length, and Cache-Control: no-cache; `Range: bytes=` gets 206.
/// Files are read off the main thread; a task WebKit has stopped is never answered.
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    let root: URL
    /// The running version, when it is a downloaded one: its file for a path ("src/main.js"), and whether it is.
    var downloaded: () -> ((String) -> URL?)? = { nil }
    private var live = Set<ObjectIdentifier>()
    private let queue = DispatchQueue(label: "com.okgodoit.billionairekart.bundle", qos: .userInitiated, attributes: .concurrent)

    init(root: URL) {
        self.root = root.standardizedFileURL
    }

    static let mimeTypes: [String: String] = [
        "html": "text/html; charset=utf-8", "htm": "text/html; charset=utf-8",
        "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8",
        "css": "text/css; charset=utf-8", "json": "application/json",
        "webmanifest": "application/manifest+json",
        "webp": "image/webp", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif",
        "svg": "image/svg+xml", "ico": "image/x-icon",
        "mp3": "audio/mpeg", "ogg": "audio/ogg", "wav": "audio/wav", "m4a": "audio/mp4",
        "woff2": "font/woff2", "woff": "font/woff", "txt": "text/plain; charset=utf-8", "wasm": "application/wasm",
    ]

    static func mimeType(for path: String) -> String {
        let ext = (path as NSString).pathExtension.lowercased()
        return mimeTypes[ext] ?? "application/octet-stream"
    }

    /// The file for a request URL, or nil when the URL is not on bkapp://game or tries to leave the folder.
    func fileURL(for url: URL) -> URL? {
        guard url.scheme?.lowercased() == ShellConfig.bundledScheme, url.host?.lowercased() == ShellConfig.bundledHost
        else { return nil }
        var path = url.path   // percent-decoded
        if path.isEmpty || url.hasDirectoryPath { path = (path.hasSuffix("/") ? path : path + "/") + "index.html" }
        let parts = path.split(separator: "/", omittingEmptySubsequences: true)
        guard !parts.isEmpty, !path.utf8.contains(0), !parts.contains(where: { $0 == ".." || $0 == "." }) else { return nil }
        let relative = parts.joined(separator: "/")
        if let find = downloaded() { return find(relative) }
        // The root is already standardized and the components are relative. Tell Foundation
        // this is a file so it needn't probe each ancestor during a burst of module loads.
        return root.appendingPathComponent(relative, isDirectory: false)
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        live.insert(id)
        let request = task.request
        guard let url = request.url else {
            finish(task, id: id, status: 400, headers: [:], body: Data())
            return
        }
        let range = request.value(forHTTPHeaderField: "Range")
        queue.async { [weak self] in
            guard let self else { return }
            let (status, headers, body) = self.respond(url: url, range: range)
            DispatchQueue.main.async { self.finish(task, id: id, status: status, headers: headers, body: body) }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        live.remove(ObjectIdentifier(task))
    }

    private func finish(_ task: WKURLSchemeTask, id: ObjectIdentifier, status: Int, headers: [String: String], body: Data) {
        guard live.remove(id) != nil, let url = task.request.url else { return }
        guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)
        else { return }
        task.didReceive(response)
        if !body.isEmpty { task.didReceive(body) }
        task.didFinish()
    }

    /// Status, headers, and body for one request (runs off the main thread).
    func respond(url: URL, range: String?) -> (Int, [String: String], Data) {
        func missing() -> (Int, [String: String], Data) {
            BKLog.say("bundle: 404 \(url.path)")
            let body = Data("Not found".utf8)
            return (404, ["Content-Type": "text/plain; charset=utf-8", "Content-Length": "\(body.count)",
                          "Cache-Control": "no-cache"], body)
        }
        guard let file = fileURL(for: url) else { return missing() }
        // by the name asked for: a downloaded file is stored under its hash
        let name = url.path.isEmpty || url.hasDirectoryPath ? "index.html" : url.path
        var headers = ["Content-Type": BundleSchemeHandler.mimeType(for: name), "Cache-Control": "no-cache",
                       "Accept-Ranges": "bytes"]
        if let range, let attributes = try? FileManager.default.attributesOfItem(atPath: file.path),
           attributes[.type] as? FileAttributeType == .typeRegular,
           let total = (attributes[.size] as? NSNumber)?.intValue,
           let (lo, hi) = BundleSchemeHandler.parseRange(range, total: total) {
            guard lo <= hi, let fh = try? FileHandle(forReadingFrom: file) else {
                headers["Content-Range"] = "bytes */\(total)"
                headers["Content-Length"] = "0"
                return (416, headers, Data())
            }
            defer { try? fh.close() }
            try? fh.seek(toOffset: UInt64(lo))
            let body = (try? fh.read(upToCount: hi - lo + 1)) ?? Data()
            headers["Content-Range"] = "bytes \(lo)-\(lo + body.count - 1)/\(total)"
            headers["Content-Length"] = "\(body.count)"
            return (206, headers, body)
        }
        guard let body = try? Data(contentsOf: file, options: .mappedIfSafe) else { return missing() }
        headers["Content-Length"] = "\(body.count)"
        return (200, headers, body)
    }

    /// One `bytes=a-b`, `bytes=a-`, or `bytes=-n` range, clamped to the file. Returns (lo, hi) with lo > hi when the
    /// range cannot be satisfied, nil when the header is not a single byte range (then the whole file is sent).
    static func parseRange(_ header: String, total: Int) -> (Int, Int)? {
        let h = header.trimmingCharacters(in: .whitespaces).lowercased()
        guard h.hasPrefix("bytes="), !h.contains(",") else { return nil }
        let spec = h.dropFirst(6)
        let ends = spec.split(separator: "-", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        guard ends.count == 2 else { return nil }
        if ends[0].isEmpty {
            guard let n = Int(ends[1]), n > 0 else { return nil }
            return (max(0, total - n), total - 1)
        }
        guard let a = Int(ends[0]) else { return nil }
        if a >= total { return (1, 0) }
        let b = ends[1].isEmpty ? total - 1 : min(Int(ends[1]) ?? (total - 1), total - 1)
        return (a, b)
    }
}
