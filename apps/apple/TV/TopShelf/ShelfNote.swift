import Foundation

/// What the app leaves for its Top Shelf, in the folder that the two share.
enum ShelfNote {
    private static let store = UserDefaults(suiteName: "group.com.okgodoit.billionairekart.tv")

    /// The name of the cup that can be continued, or nil.
    static var cup: String? {
        get { store?.string(forKey: "cup") }
        set { store?.set(newValue, forKey: "cup") }
    }
}
