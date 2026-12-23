import ActivityKit
import SwiftUI
import WidgetKit

/// The room, on the Lock Screen and in the Dynamic Island. A tap goes back to it.
struct RoomActivityWidget: Widget {
    private static let night = Color(red: 0x0b / 255.0, green: 0x10 / 255.0, blue: 0x26 / 255.0)
    private static let mint = Color(red: 0x2e / 255.0, green: 0xe6 / 255.0, blue: 0xa6 / 255.0)

    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RoomActivity.self) { context in
            HStack(spacing: 14) {
                Self.flag.font(.title)
                Self.words(context)
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 4) {
                    Self.people(context)
                    Self.clock(context).font(.footnote)
                }
            }
            .padding(16)
            .foregroundStyle(.white)
            .activityBackgroundTint(Self.night)
            .activitySystemActionForegroundColor(.white)
            .widgetURL(WaysIn.room(context.attributes.code))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Self.flag.font(.title2).padding(.leading, 4) }
                DynamicIslandExpandedRegion(.center) { Self.words(context).frame(maxWidth: .infinity, alignment: .leading) }
                DynamicIslandExpandedRegion(.trailing) {
                    VStack(alignment: .trailing, spacing: 4) {
                        Self.people(context)
                        Self.clock(context).font(.footnote)
                    }.padding(.trailing, 4)
                }
            } compactLeading: {
                Self.flag
            } compactTrailing: {
                Self.people(context)
            } minimal: {
                Self.flag
            }
            .keylineTint(Self.mint)
            .widgetURL(WaysIn.room(context.attributes.code))
        }
    }

    private static var flag: some View { Image(systemName: "flag.checkered").foregroundStyle(mint).accessibilityHidden(true) }

    private static func words(_ context: ActivityViewContext<RoomActivity>) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(context.state.title).font(.headline)
            Text(line(context)).font(.subheadline).opacity(0.85)
        }
        .fixedSize(horizontal: false, vertical: true)   // a long name takes a second line
    }

    /// If the system never woke the app again, the time ran down with nobody there, and the server has closed the room.
    private static func line(_ context: ActivityViewContext<RoomActivity>) -> String {
        context.isStale && context.state.members <= 1 ? bkText("That room has closed.") : context.state.line
    }

    private static func people(_ context: ActivityViewContext<RoomActivity>) -> some View {
        Label("\(context.state.members)", systemImage: "person.2.fill")
            .labelStyle(.titleAndIcon).font(.subheadline.weight(.semibold)).monospacedDigit()
            .accessibilityLabel(bkText("{count} in the room", ["count": String(context.state.members)]))
    }

    /// The time the seat is still kept, counted down by the system.
    @ViewBuilder private static func clock(_ context: ActivityViewContext<RoomActivity>) -> some View {
        let now = Date.now
        if let until = context.state.until, until > now, !context.isStale {
            Text(timerInterval: now...until, countsDown: true)
                .monospacedDigit().multilineTextAlignment(.trailing).frame(width: 52, alignment: .trailing).opacity(0.85)
        }
    }
}
