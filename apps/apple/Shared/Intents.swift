import AppIntents

// What Siri, Shortcuts, Spotlight, the Action button, and Control Center can start. Each opens the game at a place (WaysIn).
// The widgets' extension has this file too, because its controls name the intents; they always run in the app itself.

struct RaceWithFriendsIntent: AppIntent {
    static let title: LocalizedStringResource = "Race with Friends"
    static let description = IntentDescription("Opens a private room to share with friends.")
    static let openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        WaysIn.open(WayIn.friends.url)
        return .result()
    }
}

struct JoinRoomIntent: AppIntent {
    static let title: LocalizedStringResource = "Join a Room"
    static let description = IntentDescription("Shows nearby rooms and lets you enter a room code.")
    static let openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        WaysIn.open(WaysIn.go("join"))
        return .result()
    }
}

struct FindRaceIntent: AppIntent {
    static let title: LocalizedStringResource = "Find a Race"
    static let description = IntentDescription("Looks for a public race online.")
    static let openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        WaysIn.open(WaysIn.go("find"))
        return .result()
    }
}

struct QuickRaceIntent: AppIntent {
    static let title: LocalizedStringResource = "Quick Race"
    static let description = IntentDescription("Starts a race against the billionaires.")
    static let openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        WaysIn.open(WayIn.quick.url)
        return .result()
    }
}

struct TimeTrialIntent: AppIntent {
    static let title: LocalizedStringResource = "Time Trial"
    static let description = IntentDescription("Races your best time on a track.")
    static let openAppWhenRun = true

    @Parameter(title: "Track") var track: TrackChoice?

    static var parameterSummary: some ParameterSummary { Summary("Time Trial on \(\.$track)") }

    @MainActor func perform() async throws -> some IntentResult {
        WaysIn.open(WaysIn.trial(track?.gameId))
        return .result()
    }
}

struct ContinueCupIntent: AppIntent {
    static let title: LocalizedStringResource = "Continue Cup"
    static let description = IntentDescription("Goes on with the cup you left.")
    static let openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        WaysIn.open(WaysIn.go("cup"))
        return .result()
    }
}
