import ActivityKit
import UIKit

/// A friends' room calls its player back (docs/native/amendments-apple-system.md). Somebody who shares the room's link goes to
/// Messages, where iOS stops the game within seconds. So the room stays in view as a Live Activity, with the time that the
/// seat is kept, and iOS itself goes on asking the server for news (a background URLSession, GET /api/rooms/news). When a
/// friend comes in or the race starts, the system wakes the app for a moment, and the activity says so with a sound.
///
/// Nothing is asked of the player: a Live Activity needs no permission, and the system has its own switch for it. With the
/// switch off, no connection, or an older server, nothing shows or the time just runs down, and the game is as it always was.
@MainActor final class RoomCall: NSObject, URLSessionDownloadDelegate {
    static let shared = RoomCall()
    /// A session for each of the two requests: the system wakes an app only once everything in a session is done.
    static let sessions = ["com.okgodoit.billionairekart.room-news", "com.okgodoit.billionairekart.room-start"]

    /// What one request is about. It goes with the request, because the app may be started anew for the answer.
    struct Watch: Codable, Equatable {
        var code: String, title: String, members: Int, phase: String
        /// Until when the server keeps the seat.
        var until: Date
        let server: String
        let token: String?
        /// This request is for the race alone. It runs beside the other from the start, since the system puts off requests
        /// that an app makes while nobody is looking at it.
        var onlyStart = false
    }

    struct News: Decodable {
        struct Arrival: Decodable { let n: Int, name: String? }
        let members: Int, phase: String
        let again: Bool?, gone: Bool?
        let last: Arrival?
    }

    /// What an answer means for the player.
    enum Meaning: Equatable { case joined(String?), starting, racing, nothing, over }

    private var room: GameRoom?
    private var server = "", token: () -> String? = { nil }
    private var asking = false
    private var events: [String: () -> Void] = [:]
    private var work: Task<Void, Never>?
    private lazy var urls: [URLSession] = RoomCall.sessions.map {
        let c = URLSessionConfiguration.background(withIdentifier: $0)
        c.isDiscretionary = false
        c.sessionSendsLaunchEvents = true
        c.httpCookieStorage = nil
        c.urlCache = nil
        return URLSession(configuration: c, delegate: self, delegateQueue: .main)
    }

    func attach(rooms: RoomWatch, server: String, token: @escaping () -> String?) {
        self.server = server
        self.token = token
        rooms.observe { [weak self] room in MainActor.assumeIsolated { self?.room = room } }
    }

    // MARK: the player goes and comes back

    /// Another app is coming to the front: only now may an activity begin.
    func leaving() {
        guard let room, !room.isPublic, room.hold > 0, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let until = Date().addingTimeInterval(room.hold)
        let state = RoomActivity.ContentState(title: room.title, line: RoomCall.line(members: room.members, phase: room.phase), members: room.members, until: until)
        if let running = RoomCall.activity(room.code) { return update(running, state) }
        do {
            _ = try Activity.request(attributes: RoomActivity(code: room.code), content: ActivityContent(state: state, staleDate: until))
        } catch {
            BKLog.say("room call: no activity (\(error.localizedDescription))")
        }
    }

    /// The game is off the screen: from here on the system asks.
    func left() {
        guard let room, RoomCall.activity(room.code) != nil else { return }
        asking = true
        var watch = Watch(code: room.code, title: room.title, members: room.members, phase: room.phase, until: Date().addingTimeInterval(room.hold), server: server, token: token())
        ask(watch)
        watch.onlyStart = true
        ask(watch)
    }

    func back() {
        if asking || !Activity<RoomActivity>.activities.isEmpty { stop() }
        asking = false
        for a in Activity<RoomActivity>.activities { then { await a.end(nil, dismissalPolicy: .immediate) } }
    }

    private func stop() { for s in urls { s.getAllTasks { $0.forEach { $0.cancel() } } } }

    // MARK: asking

    static func request(_ w: Watch, now: Date = Date()) -> URLRequest? {
        guard var c = URLComponents(string: w.server + "/api/rooms/news") else { return nil }
        c.queryItems = [URLQueryItem(name: "members", value: String(w.members)), URLQueryItem(name: "phase", value: w.phase),
                        URLQueryItem(name: "wait", value: String(max(1, Int(w.until.timeIntervalSince(now)))))]
            + (w.onlyStart ? [URLQueryItem(name: "only", value: "start")] : [])
        var r = URLRequest(url: c.url!)
        r.setValue(w.code, forHTTPHeaderField: "X-BK-Room")
        if let t = w.token { r.setValue(t, forHTTPHeaderField: "X-BK-Player") }
        return r
    }

    private func ask(_ w: Watch, after delay: TimeInterval = 0) {
        guard let request = RoomCall.request(w), let note = try? JSONEncoder().encode(w) else { return }
        let task = urls[w.onlyStart ? 1 : 0].downloadTask(with: request)
        task.taskDescription = String(data: note, encoding: .utf8)
        if delay > 0 { task.earliestBeginDate = Date().addingTimeInterval(delay) }
        task.resume()
        BKLog.say("room call: asking for \(w.onlyStart ? "the start" : "news") (\(w.phase), \(w.members))")
    }

    // MARK: answers

    static func meaning(_ news: News, of w: Watch, now: Date = Date()) -> Meaning {
        if news.gone == true || now >= w.until.addingTimeInterval(-2) { return .over }
        if news.again == true { return .nothing }
        if news.phase != w.phase {
            if news.phase == "racing", w.phase == "track" { return .racing }
            if news.phase == "racing" || news.phase == "track" { return .starting }
        }
        return !w.onlyStart && news.members > w.members ? .joined(news.last?.name) : .nothing
    }

    static func line(members: Int, phase: String) -> String {
        switch phase {
        case "track": return "The race is starting"
        case "racing": return "The race is on"
        default: return members > 1 ? "Ready to race" : "Waiting for friends"
        }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0, data = try? Data(contentsOf: location), note = downloadTask.taskDescription
        MainActor.assumeIsolated { answered(status: status, data: data, note: note) }
    }

    private func answered(status: Int, data: Data?, note: String?) {
        guard let w = note.flatMap({ try? JSONDecoder().decode(Watch.self, from: Data($0.utf8)) }), let a = RoomCall.activity(w.code) else { return }
        BKLog.say("room call: an answer (\(status))")
        if status == 404 { return over(a) }
        guard status == 200, let data, let news = try? JSONDecoder().decode(News.self, from: data) else { return }   // the time on the activity runs down by itself
        var next = w, state = a.content.state
        (next.members, next.phase) = (max(news.members, w.members), news.phase.isEmpty ? w.phase : news.phase)
        if news.again != true { (next.members, state.members) = (news.members, news.members) }
        switch RoomCall.meaning(news, of: w) {
        case .joined(let name):
            state.line = "\(name ?? "A friend") joined"
            update(a, state, alert: state.line)
        case .starting:
            state.line = RoomCall.line(members: news.members, phase: "track")
            // both requests hear of it: one sound
            update(a, state, alert: a.content.state.line == state.line ? nil : state.line)
        case .racing:
            state.line = RoomCall.line(members: news.members, phase: "racing")
            update(a, state)
        case .nothing: break
        case .over: return over(a)
        }
        ask(next, after: news.again == true ? 60 : 0)
    }

    private func over(_ a: Activity<RoomActivity>) {
        stop()
        then { await a.end(nil, dismissalPolicy: .immediate) }
    }

    private func update(_ a: Activity<RoomActivity>, _ state: RoomActivity.ContentState, alert: String? = nil) {
        let sound = alert.map { AlertConfiguration(title: "\($0)", body: "\(state.title)", sound: .default) }
        then { await a.update(ActivityContent(state: state, staleDate: state.until), alertConfiguration: sound) }
        if let alert { BKLog.say("room call: told the player (\(alert.hasSuffix("joined") ? "joined" : "starting"))") }
    }

    private static func activity(_ code: String) -> Activity<RoomActivity>? {
        Activity<RoomActivity>.activities.first { $0.attributes.code == code && $0.activityState == .active || $0.attributes.code == code && $0.activityState == .stale }
    }

    /// One after the other, so that the system hears "done" only once everything is shown.
    private func then(_ step: @escaping () async -> Void) {
        let before = work
        work = Task { await before?.value; await step() }
    }

    // MARK: the system woke the app

    func wake(_ session: String, _ done: @escaping () -> Void) {
        events[session] = done
        _ = urls
    }

    nonisolated func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        let id = session.configuration.identifier ?? ""
        MainActor.assumeIsolated {
            let done = events.removeValue(forKey: id)
            then { done?() }
        }
    }
}
