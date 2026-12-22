import AppKit

/// The system's share menu at the button that was pressed, with Copy Link first. Choosing where to share answers the page:
/// what the player does in Messages or Mail after that is their own affair.
final class ShareMenu: NSObject, NSSharingServicePickerDelegate {
    /// What goes out: words, a link, and a picture as a file.
    struct Content {
        var text: String?, link: URL?, picture: URL?
        /// What the menu itself shows above a link: its name, and a picture. Neither is sent.
        var title = "Billionaire Kart", icon: NSImage?

        /// What the system is given. Beside a picture the link goes into the words: the menu's heading would only count the two.
        var items: [Any] {
            if let picture { return [picture as NSURL, [text, link?.absoluteString].compactMap { $0 }.joined(separator: " ") as NSString].filter { ($0 as? NSString)?.length != 0 } }
            // the system takes the link out of its preview; without one it would ask the website for a heading
            let preview = link.map { NSPreviewRepresentingActivityItem(item: $0 as NSURL, title: title, image: icon, icon: icon) }
            return [text.map { $0 as NSString }, preview].compactMap { $0 }
        }
    }

    private let picker: NSSharingServicePicker
    private let content: Content
    private let done: (String) -> Void
    private lazy var copy = NSSharingService(title: bkText("Copy Link"), image: NSImage(systemSymbolName: "link", accessibilityDescription: nil) ?? NSImage(), alternateImage: nil) { [content] in
        guard let link = content.link else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.writeObjects([link as NSURL])
        NSPasteboard.general.setString(link.absoluteString, forType: .string)
    }

    init(_ content: Content, done: @escaping (String) -> Void) {
        self.content = content
        self.done = done
        picker = NSSharingServicePicker(items: content.items)
        super.init()
        picker.delegate = self
    }

    func show(at rect: CGRect, of view: NSView) { picker.show(relativeTo: rect, of: view, preferredEdge: .minY) }

    func sharingServicePicker(_ picker: NSSharingServicePicker, sharingServicesForItems items: [Any], proposedSharingServices proposed: [NSSharingService]) -> [NSSharingService] {
        #if DEBUG
        BKLog.say("share: \(items.map { type(of: $0) }) to \(proposed.map(\.title).joined(separator: ", "))")
        #endif
        return content.link == nil ? proposed : [copy] + proposed
    }

    func sharingServicePicker(_ picker: NSSharingServicePicker, didChoose service: NSSharingService?) {
        done(service == nil ? "cancelled" : service === copy ? "copied" : "shared")
    }

    /// A shared picture is a temporary file so that it arrives with its name.
    static func file(_ data: Data, name: String) throws -> URL {
        // The picker closes as soon as a service is chosen. It can still be reading the file when
        // the player shares another result, so give each handoff a separate temporary directory.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("share", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(name)
        try data.write(to: url)
        return url
    }
}
