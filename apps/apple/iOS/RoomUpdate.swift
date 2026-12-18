import Foundation

/// The background request and the room changes that matter while the player is away.
/// Keep player credentials out of the URL, the task description, and the Live Activity.
enum RoomUpdate {
    /// What one request is about. It goes with the request, because the app may be started anew for the answer.
    struct Watch: Codable, Equatable {
        let code: String, activityID: String
        var members: Int, phase: String
        /// Until when the server keeps the seat.
        var until: Date
        let server: String
        /// This request is for the race alone. It runs beside the other from the start, since the system puts off requests
        /// that an app makes while nobody is looking at it.
        var onlyStart = false
        /// A background relaunch can happen before Game Center has signed in again.
        var hideNames: Bool?
    }

    struct News: Decodable {
        struct Arrival: Decodable { let n: Int, name: String? }
        let members: Int, phase: String
        let again: Bool?, gone: Bool?
        let last: Arrival?
    }

    /// What an answer means for the player.
    enum Meaning: Equatable { case joined(String?), starting, racing, nothing, over }

    static func watch(_ note: String?) -> Watch? {
        note.flatMap { try? JSONDecoder().decode(Watch.self, from: Data($0.utf8)) }
    }

    static func request(_ w: Watch, token: String?, now: Date = Date()) -> URLRequest? {
        guard w.until > now, var c = URLComponents(string: w.server + "/api/rooms/news") else { return nil }
        c.queryItems = [URLQueryItem(name: "members", value: String(w.members)), URLQueryItem(name: "phase", value: w.phase),
                        URLQueryItem(name: "wait", value: String(max(1, Int(w.until.timeIntervalSince(now)))))]
            + (w.onlyStart ? [URLQueryItem(name: "only", value: "start")] : [])
        guard let url = c.url else { return nil }
        var r = URLRequest(url: url)
        r.setValue(w.code, forHTTPHeaderField: "X-BK-Room")
        if let token { r.setValue(token, forHTTPHeaderField: "X-BK-Player") }
        return r
    }

    static func meaning(_ news: News, of w: Watch, now: Date = Date()) -> Meaning {
        if news.gone == true || now >= w.until.addingTimeInterval(-2) { return .over }
        if news.again == true { return .nothing }
        if news.phase != w.phase {
            if news.phase == "racing", w.phase == "track" { return .racing }
            if news.phase == "racing" || news.phase == "track" { return .starting }
        }
        return !w.onlyStart && news.members > w.members ? .joined(w.hideNames == true ? nil : news.last?.name) : .nothing
    }
}
