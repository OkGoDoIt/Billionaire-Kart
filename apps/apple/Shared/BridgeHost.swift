import Foundation
import WebKit

/// The native end of the bridge contract, version 1 (architecture section 3).
///
/// - Announces `window.BKShell` with a document-start user script, main frame only, defined only when
///   `location.origin` is an allowed origin (3.1). The script is rebuilt before every load the shell starts, after
///   store writes (debounced 1 s), and when asked (`rebuildScripts()`).
/// - Receives page messages through `webkit.messageHandlers.bk` (a `WKScriptMessageHandlerWithReply`): main frame and
///   exact allowed origin only, size caps, shape checks, then the registered handler for the command (3.2, 3.4).
/// - Sends replies through the reply handler and events with `callAsyncJavaScript("window.__bkIn(m)")`; events wait
///   in a queue (max 256) until the current page has said `app.hello`.
final class BridgeHost: NSObject, WKScriptMessageHandlerWithReply {
    struct Failure: Error {
        let code: String      // unsupported | invalid | denied | cancelled | unavailable | failed
        let message: String
        static func invalid(_ m: String) -> Failure { Failure(code: "invalid", message: m) }
    }
    typealias Args = [String: Any]
    typealias Reply = (Result<Args, Failure>) -> Void

    private struct Handler {
        let cap: String?
        let isRequest: Bool
        let maxBytes: Int
        /// Set for a side effect: the least time between two of them.
        let gap: TimeInterval?
        let perSecond: Int?
        let notice: ((Args) -> Void)?
        let request: ((Args, @escaping Reply) -> Void)?
    }

    static let messageName = "bk"
    static let defaultMaxBytes = 64 * 1024
    /// The ordinary ceiling (store.set: 2.5 MiB of the page's characters, up to 3 UTF-8 bytes each).
    static let parseLimit = 3 * 2_621_440 + 4096
    /// Only hosts registering a larger request (iOS movies) need a larger parser. Each handler keeps its own cap.
    private var envelopeLimit = BridgeHost.parseLimit

    weak var webView: WKWebView?
    private weak var userContent: WKUserContentController?
    let isAllowedOrigin: (String) -> Bool
    /// Static BKShell fields except `mode` and the functions; called at every rebuild.
    var shellFields: () -> Args = { [:] }
    /// The app is frontmost (side-effect commands are refused otherwise).
    var isForeground: () -> Bool = { true }
    /// Called when the current page says app.hello.
    var onHello: (() -> Void)?
    private var pageObservers: [() -> Void] = []

    private(set) var caps: [String] = []
    private var handlers: [String: Handler] = [:]
    /// Events waiting for the current page's app.hello: (event name, message text).
    private(set) var pending: [(ev: String, text: String)] = []
    private var helloSeen = false
    private var lastSideEffect: [String: Date] = [:]
    /// The clock; the tests put their own here.
    var now: () -> Date = { Date() }
    private var rateWindows: [String: (start: Date, count: Int)] = [:]
    private var loggedDrops = Set<String>()
    private var rebuildWork: DispatchWorkItem?
    private let scripts = DispatchQueue(label: "com.okgodoit.billionairekart.scripts")

    init(isAllowedOrigin: @escaping (String) -> Bool) {
        self.isAllowedOrigin = isAllowedOrigin
        super.init()
        onNotice("app.hello") { [weak self] _ in self?.helloReceived() }
    }

    // MARK: registration

    /// The old page can no longer announce its departure, including after a web process crash.
    func onPageChanged(_ fn: @escaping () -> Void) {
        pageObservers.append(fn)
    }

    func addCaps(_ list: [String]) {
        for c in list where !caps.contains(c) { caps.append(c) }
    }

    /// A notice (no reply). `perSecond` drops excess calls (3.4).
    func onNotice(_ cmd: String, cap: String? = nil, maxBytes: Int = BridgeHost.defaultMaxBytes, perSecond: Int? = nil,
                  _ fn: @escaping (Args) -> Void) {
        handlers[cmd] = Handler(cap: cap, isRequest: false, maxBytes: maxBytes, gap: nil, perSecond: perSecond,
                                notice: fn, request: nil)
    }

    /// A request (exactly one reply). `sideEffect` commands are refused (`denied`) in the background, and each within
    /// `gap` seconds of the last time (amendment 68).
    func onRequest(_ cmd: String, cap: String? = nil, maxBytes: Int = BridgeHost.defaultMaxBytes, sideEffect: Bool = false, gap: TimeInterval = 2,
                   _ fn: @escaping (Args, @escaping Reply) -> Void) {
        envelopeLimit = max(envelopeLimit, maxBytes)
        handlers[cmd] = Handler(cap: cap, isRequest: true, maxBytes: maxBytes, gap: sideEffect ? gap : nil, perSecond: nil,
                                notice: nil, request: fn)
    }

    func install(in controller: WKUserContentController) {
        userContent = controller
        controller.addScriptMessageHandler(self, contentWorld: .page, name: BridgeHost.messageName)
        NotificationCenter.default.addObserver(self, selector: #selector(localeChanged),
                                               name: NSLocale.currentLocaleDidChangeNotification, object: nil)
    }

    /// Refresh the next document's preferences without reloading an active game.
    @objc private func localeChanged() {
        DispatchQueue.main.async { [weak self] in self?.scheduleRebuild() }
    }

    // MARK: the BKShell script

    func rebuildScripts() {
        rebuildWork?.cancel()
        rebuildWork = nil
        if userContent != nil { installScript(script()) }
    }

    /// A reload started by the page can race a pending save or restriction change.
    func prepareForNavigation() {
        if rebuildWork != nil { rebuildScripts() }
    }

    private func installScript(_ source: String) {
        guard let ucc = userContent else { return }
        ucc.removeAllUserScripts()
        ucc.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page))
    }

    /// Snapshot on main after a quiet second. Encoding up to 20 MB of saves
    /// should not stall a menu. Only the latest snapshot can reach WebKit.
    func scheduleRebuild() {
        rebuildWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.userContent != nil, let ticket = self.rebuildWork else { return }
            let fields = self.snapshot(), origins = self.allowedOriginsForScript
            self.scripts.async { [weak self] in
                guard !ticket.isCancelled else { return }
                let source = BridgeHost.script(fields, origins)
                DispatchQueue.main.async { [weak self] in
                    guard let self, self.rebuildWork === ticket else { return }
                    self.rebuildWork = nil
                    self.installScript(source)
                }
            }
        }
        rebuildWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1, execute: work)
    }

    private func snapshot() -> Args {
        var fields = shellFields()
        fields["v"] = 1
        fields["caps"] = caps
        fields["languages"] = Units.languages
        fields["region"] = Units.region ?? NSNull()
        fields["regionOverride"] = Units.regionOverride ?? NSNull()
        return fields
    }

    func script() -> String { BridgeHost.script(snapshot(), allowedOriginsForScript) }

    private static func script(_ fields: Args, _ allowedOriginsForScript: [String]) -> String {
        let json = BridgeHost.json(fields) ?? "{}"
        let allowed = BridgeHost.jsonArray(allowedOriginsForScript) ?? "[]"
        return """
        (function () {
          var ALLOWED = \(allowed);
          if (ALLOWED.indexOf(location.origin) < 0 || window.top !== window) return;
          var f = \(json);
          var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bk;
          if (!h) return;
          var queue = [], sink = null;
          function deliver(s) {
            if (typeof s !== 'string') return;
            if (sink) { try { sink(s); } catch (e) { setTimeout(function () { throw e; }); } }
            else if (queue.length < 256) queue.push(s);
          }
          Object.defineProperty(window, '__bkIn', { value: deliver, writable: false, configurable: false });
          var shell = {
            v: f.v, platform: f.platform, os: f.os, form: f.form, store: f.store,
            shellVersion: f.shellVersion, shellBuild: f.shellBuild, caps: f.caps.slice(), units: f.units || null,
            mode: 'bundled', liveOrigin: f.liveOrigin, player: f.player || null,
            bundledBuild: f.bundledBuild, kept: f.kept === true, launchUrl: f.launchUrl || null, save: f.save || {}, otherAudio: f.otherAudio === true,
            problems: f.problems || [], trail: f.trail || null,
            post: function (msg) {
              if (typeof msg !== 'string') msg = JSON.stringify(msg);
              h.postMessage(msg).then(deliver, function () {});
            },
            listen: function (fn) {
              sink = fn;
              var q = queue; queue = [];
              for (var i = 0; i < q.length; i++) deliver(q[i]);
            }
          };
          for (var k in f) if (!(k in shell)) shell[k] = f[k];   // what came later: invites, suggestedName
          Object.defineProperty(window, 'BKShell', { value: shell, writable: false, configurable: false, enumerable: true });
        })();
        """
    }

    /// Set by the owner: the exact origins the script may announce BKShell on.
    var allowedOriginsForScript: [String] = []

    // MARK: events

    private var lastScreenshot: ContinuousClock.Instant?

    /// iOS can announce a single capture twice, a few milliseconds apart. Send the first
    /// immediately and ignore its echoes without extending the window for the next capture.
    func screenshot(at now: ContinuousClock.Instant = .now) {
        if let lastScreenshot, now - lastScreenshot < .milliseconds(50) { return }
        lastScreenshot = now
        send(event: "app.screenshot")
    }

    /// Sends an event to the current page now if it has said hello, else queues it (max 256, oldest dropped).
    func send(event: String, data: Args = [:]) {
        guard let text = BridgeHost.json(["v": 1, "ev": event, "data": data]) else { return }
        if helloSeen { deliver(text) } else {
            pending.append((event, text))
            if pending.count > 256 { pending.removeFirst(pending.count - 256) }
        }
    }

    /// A new main-frame document: it has not said hello yet. Events queued for the page that left are dropped (its
    /// pause, resume, and store.changed say nothing true about the new page, whose BKShell snapshot is
    /// current), except link.open: a link the player tapped still has to reach whichever page says hello next.
    func pageChanged() {
        helloSeen = false
        pending.removeAll { $0.ev != "link.open" }
        for notify in pageObservers { notify() }
    }

    private func helloReceived() {
        helloSeen = true
        let queued = pending
        pending = []
        for item in queued { deliver(item.text) }
        onHello?()
    }

    private func deliver(_ text: String) {
        guard let wv = webView, let url = wv.url, let origin = ShellConfig.origin(of: url), isAllowedOrigin(origin) else { return }
        wv.callAsyncJavaScript("window.__bkIn && window.__bkIn(m)", arguments: ["m": text], in: nil, in: .page) { _ in }
    }

    // MARK: inbound

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let frame = message.frameInfo
        let origin = frame.securityOrigin.originString
        guard frame.isMainFrame else {
            drop("not the main frame", origin: origin)
            replyHandler(nil, nil)
            return
        }
        guard isAllowedOrigin(origin) else {
            drop("origin not allowed", origin: origin)
            replyHandler(nil, nil)
            return
        }
        guard let body = message.body as? String else {
            drop("not a string", origin: origin)
            replyHandler(nil, nil)
            return
        }
        handle(body, origin: origin) { reply in replyHandler(reply, nil) }
    }

    private func drop(_ why: String, origin: String) {
        let key = why + " " + origin
        if loggedDrops.insert(key).inserted { BKLog.say("bridge: dropped a message (\(why), from \(origin))") }
    }

    /// Parses and dispatches one message; `answer` is called exactly once (nil for notices and dropped messages).
    func handle(_ body: String, origin: String, answer: @escaping (String?) -> Void) {
        let size = body.utf8.count
        if size > envelopeLimit {
            // Amendment 5: a request over its limit is answered `invalid`, never dropped in silence. The web layer
            // writes "v" and "id" first, so the id is read from the start of the text.
            BKLog.say("bridge: a \(size)-byte message is over every limit")
            if let id = BridgeHost.leadingId(body) {
                answer(BridgeHost.json(["v": 1, "re": id, "ok": false, "error": ["code": "invalid", "message": "size"]]))
            } else {
                answer(nil)
            }
            return
        }
        guard let data = body.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let cmd = obj["cmd"] as? String else {
            BKLog.say("bridge: dropped an unreadable message (\(size) bytes)")
            answer(nil)
            return
        }
        var id: Int?
        if let raw = obj["id"] {
            guard let n = raw as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(), n.doubleValue == n.doubleValue.rounded(),
                  n.doubleValue > 0, n.doubleValue < 9.0e15 else {
                answer(nil)
                return
            }
            id = n.intValue
        }
        func fail(_ f: Failure) {
            guard let id else { answer(nil); return }
            answer(BridgeHost.json(["v": 1, "re": id, "ok": false, "error": ["code": f.code, "message": f.message]]))
        }
        guard (obj["v"] as? NSNumber)?.intValue == 1 else { return fail(.invalid("v")) }
        let args: Args
        if let a = obj["args"] {
            guard let d = a as? Args else { return fail(.invalid("args")) }
            args = d
        } else { args = [:] }

        #if DEBUG
        if cmd == "app.state" || cmd == "app.setBackHandling" || cmd == "nav.goLive" {
            BKLog.say("bridge: <- \(cmd) \(BridgeHost.json(args) ?? "")")
        } else if cmd != "debug.log" && cmd != "haptic.play" && cmd != "pad.rumble" {   // those two log themselves
            BKLog.say("bridge: <- \(cmd)\(id.map { " #\($0)" } ?? "")")
        }
        #endif
        guard let h = handlers[cmd] else {
            if id == nil { answer(nil); return }   // an unknown notice is dropped silently
            return fail(Failure(code: "unsupported", message: cmd))
        }
        guard h.isRequest == (id != nil) else { return fail(.invalid("a request needs an id; a notice has none")) }
        if let cap = h.cap, !caps.contains(cap) { return fail(Failure(code: "unsupported", message: cmd)) }
        if size > h.maxBytes {
            BKLog.say("bridge: \(cmd) too large (\(size) bytes)")
            return fail(.invalid("size"))
        }
        if let per = h.perSecond {
            let now = Date()
            var w = rateWindows[cmd] ?? (now, 0)
            if now.timeIntervalSince(w.start) >= 1 { w = (now, 0) }
            w.count += 1
            rateWindows[cmd] = w
            if w.count > per { answer(nil); return }
        }
        if !h.isRequest {
            answer(nil)
            h.notice?(args)
            return
        }
        guard let id else { return }
        // WebKit raises an exception when a reply handler is called twice, and some system callbacks (the share
        // sheet's) can fire more than once: a request is answered once, and later answers are dropped.
        var answered = false
        let once: (String?) -> Void = { text in
            guard !answered else { return BKLog.say("bridge: a second answer to \(cmd) #\(id) dropped") }
            answered = true
            answer(text)
        }
        func failOnce(_ f: Failure) {
            once(BridgeHost.json(["v": 1, "re": id, "ok": false, "error": ["code": f.code, "message": f.message]]))
        }
        if let gap = h.gap {
            let now = self.now()
            guard isForeground(), now.timeIntervalSince(lastSideEffect[cmd] ?? .distantPast) >= gap else {
                return failOnce(Failure(code: "denied", message: "rate"))
            }
            lastSideEffect[cmd] = now
        }
        h.request?(args) { result in
            switch result {
            case .success(let value): once(BridgeHost.json(["v": 1, "re": id, "ok": true, "value": value]))
            case .failure(let f): failOnce(f)
            }
        }
    }

    /// The request id of a message too large to parse, read only where the web layer writes it: the text starts
    /// `{"v":1,"id":<n>`. Anything else (a notice, an `"id"` inside args) gives nil.
    static func leadingId(_ body: String) -> Int? {
        let head = String(body.prefix(200))
        guard let re = try? NSRegularExpression(pattern: #"^\{\s*"v"\s*:\s*1\s*,\s*"id"\s*:\s*([1-9][0-9]{0,14})\s*[,}]"#),
              let m = re.firstMatch(in: head, range: NSRange(head.startIndex..., in: head)),
              let r = Range(m.range(at: 1), in: head) else { return nil }
        return Int(head[r])
    }

    // MARK: JSON helpers

    static func json(_ obj: [String: Any]) -> String? {
        guard JSONSerialization.isValidJSONObject(obj),
              let d = try? JSONSerialization.data(withJSONObject: obj, options: [.fragmentsAllowed]) else { return nil }
        return String(data: d, encoding: .utf8)
    }

    static func jsonArray(_ list: [String]) -> String? {
        guard let d = try? JSONSerialization.data(withJSONObject: list) else { return nil }
        return String(data: d, encoding: .utf8)
    }

}

extension WKSecurityOrigin {
    /// "scheme://host[:port]", the form the allow-list uses.
    var originString: String { port == 0 ? "\(self.protocol)://\(host)" : "\(self.protocol)://\(host):\(port)" }
}

// MARK: argument readers (3.4: every command validates types and ranges)

extension Dictionary where Key == String, Value == Any {
    func string(_ k: String, max: Int = 10_000) -> String? {
        guard let s = self[k] as? String, s.utf8.count <= max else { return nil }
        return s
    }
    func bool(_ k: String) -> Bool? {
        guard let n = self[k] as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return nil }
        return n.boolValue
    }
    func number(_ k: String) -> Double? {
        guard let n = self[k] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(), n.doubleValue.isFinite else { return nil }
        return n.doubleValue
    }
    func object(_ k: String) -> [String: Any]? { self[k] as? [String: Any] }
}
