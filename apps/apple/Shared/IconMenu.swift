import Foundation

/// The changing part of the icon's menu and the Dock's (capability `shortcuts`).
extension WayIn {
    /// What can be gone on with, as the page last said (`shortcuts.state`), the most pressing first: the room, the cup that
    /// was left half way, and the last Time Trial with the time to beat.
    static func current(_ a: [String: Any]) -> [WayIn] {
        var out: [WayIn] = []
        if let r = a.object("room"), let code = r.string("code", max: 4), code.range(of: #"^[A-Z]{4}\z"#, options: .regularExpression) != nil {
            out.append(WayIn(id: "room", title: bkText("Back to the Room", system: true), detail: r.string("title", max: 80), symbol: "arrow.uturn.backward", url: WaysIn.room(code)))
        }
        if let c = a.object("cup"), let title = c.string("title", max: 80) {
            var detail = title
            if let race = c.number("race").flatMap(Int.init(exactly:)), let races = c.number("races").flatMap(Int.init(exactly:)),
               race > 0, race <= races { detail = bkText("{cup}, race {race} of {races}", ["cup": title, "race": String(race), "races": String(races)], system: true) }
            out.append(WayIn(id: "cup", title: bkText("Continue Cup", system: true), detail: detail, symbol: "trophy", url: WaysIn.go("cup")))
        }
        if let t = a.object("track"), let id = t.string("id", max: 60), id.range(of: #"^[a-z0-9-]+\z"#, options: .regularExpression) != nil,
           let name = t.string("name", max: 80) {
            let detail = t.number("best").map { bkText("{track}, {time} to beat", ["track": name, "time": time($0)], system: true) } ?? name
            out.append(WayIn(id: "trial", title: bkText("Time Trial", system: true), detail: detail, symbol: "stopwatch", url: WaysIn.trial(id)))
        } else {
            out.append(trial)
        }
        return out
    }

    /// As the game writes times (src/core/util.js): 1:23.456.
    static func time(_ seconds: Double) -> String {
        let ms = Int((max(0, min(seconds, 35_999)) * 1000).rounded())
        return String(format: "%d:%02d.%03d", ms / 60_000, ms / 1000 % 60, ms % 1000)
    }
}
