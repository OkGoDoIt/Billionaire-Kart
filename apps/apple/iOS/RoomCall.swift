import ActivityKit
import UIKit

/// A friends' room calls its player back (docs/native/amendments-apple-system.md). Somebody who shares the room's link goes to
/// Messages, where iOS stops the game within seconds. So the room stays in view as a Live Activity, with the time that the
/// seat is kept, and iOS itself goes on asking the server for news (a background URLSession, GET /api/rooms/news). When a
/// friend comes in or the race starts, the system wakes the app for a moment, and the activity says so with a sound.
///
/// Nothing is asked of the player: a Live Activity needs no permission, and the system has its own switch for it. With the
/// switch off, no connection, or an older server, nothing shows or the time just runs down, and the game is as it always was.
///
/// A room that merely exists is no reason: one opens with the Players screen. The page says when there is somebody to wait for
/// or to come back to (`GameRoom.calls`), and without that nothing begins, so the system never asks about it either.
@MainActor final class RoomCall: NSObject, URLSessionDownloadDelegate {
    static let shared = RoomCall()
    /// A session for each of the two requests: the system wakes an app only once everything in a session is done.
    static let sessions = ["com.okgodoit.billionairekart.room-news", "com.okgodoit.billionairekart.room-start"]

    private var room: GameRoom?
    private var server = "", token: () -> String? = { nil }
    /// A background relaunch can deliver a reply before there is a scene.
    private var backInGame = false
    private var startAnnounced: String?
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
        rooms.observe { [weak self] room in MainActor.assumeIsolated { self?.heard(room) } }
    }

    /// The page goes on for a few seconds after the player has left: long enough to hear that the last friend has gone too.
    /// No room at all says nothing here, because the system may have stopped the page while the seat is kept.
    private func heard(_ now: GameRoom?) {
        room = now
        if let now, !now.calls { endAll() }
    }

    // MARK: the player goes and comes back

    /// Another app is coming to the front: only now may an activity begin.
    func leaving() {
        guard let room, room.calls, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let until = Date().addingTimeInterval(room.hold)
        let state = RoomActivity.ContentState(title: room.title, line: RoomCall.line(members: room.members, phase: room.phase, displayOnly: room.displayOnly), members: room.members, until: until)
        if let running = RoomCall.activity(room.code) { return update(running, state) }
        do {
            _ = try Activity.request(attributes: RoomActivity(code: room.code), content: ActivityContent(state: state, staleDate: until))
        } catch {
            BKLog.say("room call: no activity (\(error.localizedDescription))")
        }
    }

    /// The game is off the screen: from here on the system asks.
    func left() {
        guard let room, room.calls, let activity = RoomCall.activity(room.code), let until = activity.content.state.until else { return }
        backInGame = false
        startAnnounced = nil
        var watch = RoomUpdate.Watch(code: room.code, activityID: activity.id, members: room.members, phase: room.phase, until: until, server: server)
        watch.hideNames = GameRestrictions.current.communication
        let player = token()
        ask(watch, token: player)
        watch.onlyStart = true
        ask(watch, token: player)
    }

    func back() {
        backInGame = true
        endAll()
    }

    private func endAll() {
        for a in Activity<RoomActivity>.activities { over(a) }
    }

    /// The player closes the game. The system gives the app a few seconds and nothing afterwards, so this waits for the end.
    nonisolated static func quit() {
        let done = DispatchSemaphore(value: 0)
        Task.detached {
            for a in Activity<RoomActivity>.activities { await a.end(nil, dismissalPolicy: .immediate) }
            done.signal()
        }
        _ = done.wait(timeout: .now() + 2)
    }

    // MARK: asking

    private func ask(_ w: RoomUpdate.Watch, token: String?, after delay: TimeInterval = 0) {
        guard let request = RoomUpdate.request(w, token: token), let note = try? JSONEncoder().encode(w) else { return }
        let task = urls[w.onlyStart ? 1 : 0].downloadTask(with: request)
        task.taskDescription = String(data: note, encoding: .utf8)
        if delay > 0 { task.earliestBeginDate = Date().addingTimeInterval(delay) }
        task.resume()
        BKLog.say("room call: asking for \(w.onlyStart ? "the start" : "news") (\(w.phase), \(w.members))")
    }

    // MARK: answers

    static func line(members: Int, phase: String, displayOnly: Bool = false) -> String {
        switch phase {
        case "track": return bkText("The race is starting")
        case "racing": return bkText("The race is on")
        default: return members > (displayOnly ? 0 : 1) ? bkText("Ready to race") : bkText("Waiting for friends")
        }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        let status = (downloadTask.response as? HTTPURLResponse)?.statusCode ?? 0, data = try? Data(contentsOf: location), note = downloadTask.taskDescription
        let player = downloadTask.originalRequest?.value(forHTTPHeaderField: "X-BK-Player")
        MainActor.assumeIsolated { answered(status: status, data: data, note: note, token: player) }
    }

    private func answered(status: Int, data: Data?, note: String?, token: String?) {
        guard !backInGame, var w = RoomUpdate.watch(note),
              let a = RoomCall.activity(w.code), a.id == w.activityID else { return }
        BKLog.say("room call: an answer (\(status))")
        let restrictions = GameRestrictions.current
        if status == 404 || restrictions.multiplayer { return over(a) }
        guard status == 200, let data, let news = try? JSONDecoder().decode(RoomUpdate.News.self, from: data) else { return }   // the time on the activity runs down by itself
        if restrictions.communication { w.hideNames = true }
        var next = w, state = a.content.state
        if w.hideNames == true { state.title = "Billionaire Kart" }
        (next.members, next.phase) = (max(news.members, w.members), news.phase.isEmpty ? w.phase : news.phase)
        if news.again != true { (next.members, state.members) = (news.members, news.members) }
        switch RoomUpdate.meaning(news, of: w) {
        case .joined(let name):
            state.line = name.map { bkText("{name} joined", ["name": $0]) } ?? bkText("A friend joined")
            update(a, state, alert: state.line)
        case .starting:
            state.line = RoomCall.line(members: news.members, phase: "track")
            // Both requests can finish before the first ActivityKit update reaches the screen.
            if startAnnounced != a.id {
                startAnnounced = a.id
                update(a, state, alert: a.content.state.line == state.line ? nil : state.line)
            }
        case .racing:
            state.line = RoomCall.line(members: news.members, phase: "racing")
            update(a, state)
        case .nothing: break
        case .over: return over(a)
        }
        ask(next, token: token, after: news.again == true ? 60 : 0)
    }

    private func over(_ a: Activity<RoomActivity>) {
        // Cancellation is asynchronous. A quick return to Messages can already have made a new activity.
        let id = a.id
        for session in urls {
            session.getAllTasks { tasks in
                for task in tasks where RoomUpdate.watch(task.taskDescription)?.activityID == id { task.cancel() }
            }
        }
        then { await a.end(nil, dismissalPolicy: .immediate) }
    }

    private func update(_ a: Activity<RoomActivity>, _ state: RoomActivity.ContentState, alert: String? = nil) {
        let sound = alert.map { AlertConfiguration(title: "\($0)", body: "\(state.title)", sound: .default) }
        then { await a.update(ActivityContent(state: state, staleDate: state.until), alertConfiguration: sound) }
        if let alert { BKLog.say("room call: told the player (\(alert.hasSuffix("joined") ? "joined" : "starting"))") }
    }

    private static func activity(_ code: String) -> Activity<RoomActivity>? {
        Activity<RoomActivity>.activities.first { $0.attributes.code == code && ($0.activityState == .active || $0.activityState == .stale) }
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
