import Foundation

/// The player's save in iCloud, shared with their iPhone, iPad, and Mac (../Shared/CloudSave.swift), for GameController.m.
///
/// The app runs as the person whose profile the Apple TV is on (the entitlement com.apple.developer.user-management), and tvOS then
/// gives it that person's iCloud, local storage, and preferences, and nobody else's. So there is nothing here that could
/// mix two people up, and nothing to check. A person with no iCloud account has the save on this Apple TV only.
extension CloudSave {
    /// `fake`: a folder on the Mac in iCloud's place (Debug, -BKFakeCloud).
    @objc static func forTV(folder: URL, fake: String?, arrived: @escaping (String) -> Void) -> CloudSave {
        #if DEBUG
        if let fake { return CloudSave(store: FolderStore(folder: URL(fileURLWithPath: fake)), idFile: CloudDeviceId(folder: folder), arrived: arrived) }
        #endif
        return CloudSave(folder: folder, arrived: arrived)
    }
}
