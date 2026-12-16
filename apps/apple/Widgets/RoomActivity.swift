import ActivityKit
import Foundation

/// The friends' room on the Lock Screen and in the Dynamic Island while its player is in another app. The app keeps it
/// (iOS/RoomCall.swift) and the extension draws it (RoomActivityView.swift).
struct RoomActivity: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// "Sam's room".
        var title: String
        /// What is going on: "Waiting for friends", "Sam joined".
        var line: String
        var members: Int
        /// How long the player's seat is kept; nil when there is nothing to go back to.
        var until: Date?
    }

    let code: String
}
