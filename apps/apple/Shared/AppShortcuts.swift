import AppIntents

/// The intents that need no setting up: Siri knows them by these words, and Spotlight, the Shortcuts app, and the Action
/// button list them as soon as the app is installed.
struct GameShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: RaceWithFriendsIntent(), phrases: [
            "Race with friends in \(.applicationName)",
            "Open a room in \(.applicationName)",
            "Play \(.applicationName) with friends",
        ], shortTitle: "Race with Friends", systemImageName: "person.2.fill")
        AppShortcut(intent: JoinRoomIntent(), phrases: [
            "Join a room in \(.applicationName)",
            "Join with a code in \(.applicationName)",
        ], shortTitle: "Join a Room", systemImageName: "rectangle.portrait.and.arrow.right")
        AppShortcut(intent: FindRaceIntent(), phrases: [
            "Find a race in \(.applicationName)",
            "Find an online race in \(.applicationName)",
        ], shortTitle: "Find a Race", systemImageName: "globe")
        AppShortcut(intent: QuickRaceIntent(), phrases: [
            "Start a race in \(.applicationName)",
            "Start a quick race in \(.applicationName)",
            "Quick race in \(.applicationName)",
        ], shortTitle: "Quick Race", systemImageName: "flag.checkered")
        AppShortcut(intent: TimeTrialIntent(), phrases: [
            "Start a time trial in \(.applicationName)",
            "Time trial in \(.applicationName)",
            "Race on \(\.$track) in \(.applicationName)",
            "Time trial on \(\.$track) in \(.applicationName)",
        ], shortTitle: "Time Trial", systemImageName: "stopwatch")
        AppShortcut(intent: ContinueCupIntent(), phrases: [
            "Continue my cup in \(.applicationName)",
            "Continue the cup in \(.applicationName)",
        ], shortTitle: "Continue Cup", systemImageName: "trophy")
    }

    static let shortcutTileColor: ShortcutTileColor = .navy
}
