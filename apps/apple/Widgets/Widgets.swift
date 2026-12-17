import AppIntents
import SwiftUI
import WidgetKit

/// What the system shows of the game outside it: the room's Live Activity, and buttons for Control Center, the Lock Screen,
/// and the Action button (iOS 18).
@main struct GameWidgets: WidgetBundle {
    var body: some Widget {
        RoomActivityWidget()
        if #available(iOS 18.0, *) {
            FriendsControl()
            QuickRaceControl()
            TimeTrialControl()
            ContinueCupControl()
        }
    }
}

@available(iOS 18.0, *) struct FriendsControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.okgodoit.billionairekart.friends") {
            ControlWidgetButton(action: RaceWithFriendsIntent()) { Label("Race with Friends", systemImage: WayIn.friends.symbol) }
        }
        .displayName("Race with Friends")
    }
}

@available(iOS 18.0, *) struct QuickRaceControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.okgodoit.billionairekart.quick") {
            ControlWidgetButton(action: QuickRaceIntent()) { Label("Quick Race", systemImage: WayIn.quick.symbol) }
        }
        .displayName("Quick Race")
    }
}

@available(iOS 18.0, *) struct TimeTrialControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.okgodoit.billionairekart.trial") {
            ControlWidgetButton(action: TimeTrialIntent()) { Label("Time Trial", systemImage: WayIn.trial.symbol) }
        }
        .displayName("Time Trial")
    }
}

@available(iOS 18.0, *) struct ContinueCupControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "com.okgodoit.billionairekart.cup") {
            ControlWidgetButton(action: ContinueCupIntent()) { Label("Continue Cup", systemImage: "trophy") }
        }
        .displayName("Continue Cup")
    }
}
