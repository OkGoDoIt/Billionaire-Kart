// PERSONAL SIDELOAD ONLY. This Apple TV app loads the system's private WebKit at run time (the tvOS SDK has none),
// which the App Store does not allow (guideline 2.5.1). Never archive it, never upload it to App Store Connect or
// TestFlight, never add it to a CI upload lane. It is for the owner's own Apple TV, installed from Xcode.
//
// What it does, following the iPhone shell (apps/apple/Shared, iOS) in its simplest form:
// - serves the stamped bundled copy at bkapp://game/ and always starts there; checks <liveOrigin>/version.txt once the
//   bundled title is up and tells the page app.liveAvailable; loads the live copy only when the page asks
//   (nav.goLive), watched: no commit in 8 s, no app.boot 5 s after commit, a failed load, or app.bootFailed sends it
//   back to the bundled copy, once, so it never loops (5.2, amendment 3);
// - announces window.BKShell at document start (contract 1, platform 'tvos', form 'tv', caps store, live, keepAwake,
//   insets, textInput), answers only the main frame of an allowed origin (3.4);
// - keeps the one save with compare-and-set (3.6.1, SaveStore.h says where);
// - turns Siri Remote presses into the keys the game reads from a TV remote (src/core/input.js): arrows, Enter,
//   MediaPlayPause, with no key code, as an Android TV remote arrives, repeating while a direction is held; Menu is
//   the game's Back (app.back) while the game has a use for it, and at the title it leaves to the Home screen as tvOS
//   expects;
// - turns swipes on the remote's touch surface into the same arrows, in the menus only (SwipeSteps.h);
// - opens tvOS's own keyboard when the page asks for text (ui.textInput, TextEntry.h);
// - keeps the web view first responder so controllers reach the Gamepad API (no native controller bridge);
// - recovers when the web content process dies, at most three reloads a minute, then a stop (amendment 4).
#import "GameController.h"
#import "WebKitRuntime.h"
#import "BundleScheme.h"
#import "SaveStore.h"
#import "SwipeSteps.h"
#import "TextEntry.h"
#import "Log.h"
#import <GameController/GameController.h>
#import <Network/Network.h>
#import <objc/runtime.h>
#import <mach/mach_time.h>

static NSString *const kReleaseLiveOrigin = @"https://billionaire-kart.okgodoit.com";
static NSString *const kBundledOrigin = @"bkapp://game";
static const NSTimeInterval kNetworkCheckGap = 10;                       // checks made because the network is back: at most one in this time
static const NSTimeInterval kProbeTimeout = 3, kCommitTimeout = 8, kBootTimeout = 5;
static const NSTimeInterval kRepeatDelay = 0.38, kRepeatEvery = 0.12;   // a held direction, as src/core/input.js repeats a controller's
static const NSUInteger kDefaultMaxBytes = 64 * 1024, kStoreMaxBytes = 2500000 + 4096;

typedef NS_ENUM(NSInteger, BKPhase) { BKPhaseIdle, BKPhaseBundled, BKPhaseLiveLoading, BKPhaseLive, BKPhaseDebug };

static BOOL IsRemote(GCController *c);
static UIColor *Night(void) { return [UIColor colorWithRed:0x0b / 255.0 green:0x10 / 255.0 blue:0x26 / 255.0 alpha:1]; }

static NSString *JSON(id obj) {
    if (![NSJSONSerialization isValidJSONObject:obj]) return nil;
    NSData *d = [NSJSONSerialization dataWithJSONObject:obj options:NSJSONWritingFragmentsAllowed error:nil];
    return d ? [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding] : nil;
}

/// "scheme://host[:port]" for a URL; nil without a scheme and host.
static NSString *OriginOf(NSURL *url) {
    if (!url.scheme.length || !url.host.length) return nil;
    NSString *o = [NSString stringWithFormat:@"%@://%@", url.scheme.lowercaseString, url.host.lowercaseString];
    return url.port ? [o stringByAppendingFormat:@":%@", url.port] : o;
}

static BOOL IsNumber(id n) { return [n isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)n) != CFBooleanGetTypeID() && isfinite([n doubleValue]); }
static BOOL IsBool(id n) { return [n isKindOfClass:NSNumber.class] && CFGetTypeID((__bridge CFTypeRef)n) == CFBooleanGetTypeID(); }

#if DEBUG
// Debug only: the private calls a remote or keyboard press is made with (see "driving the app without a remote").
typedef void *(*BKCreateKeyFn)(CFAllocatorRef, uint64_t, uint32_t, uint32_t, Boolean, uint32_t);
@interface UIApplication (BKPrivate)
- (void)_enqueueHIDEvent:(void *)event;
@end
#endif
@interface UIApplication (BKHome)
- (void)suspend;   // private: what the system does with a Menu press no app view handles
@end

@interface BKGameController () <UIGestureRecognizerDelegate>
@end

@implementation BKGameController {
    UIView<BKWK> *_web;
    UIView *_splash;
    BKSaveStore *_store;
    BKBundleScheme *_scheme;
    NSString *_liveOrigin, *_bundledBuild, *_shellVersion, *_shellBuild;
    BOOL _debug;
    NSString *_startPath;          // debug: a page to open at launch, watchdog off
    BOOL _startLive;               // debug: that page is on the live origin

    // bridge
    NSArray<NSString *> *_caps;
    BOOL _helloSeen;
    NSMutableArray<NSString *> *_pending;   // events waiting for the page's app.hello (max 256)
    dispatch_block_t _rebuild;
    NSMutableSet<NSString *> *_loggedDrops;

    // loading (5.2)
    BKPhase _phase;
    NSInteger _attempt;
    id _watched;                   // the WKNavigation of a watched live load
    BOOL _committed, _sawBoot, _liveAvailable, _bundledProbeDone, _goLiveInFlight;
    dispatch_block_t _timer;
    NSDate *_startedAt;
    NSString *_lastScreen;         // the page's last app.state screen (nil: a new page has not said)
    NSInteger _probeFailures;
    NSDate *_nextProbe;
    dispatch_block_t _recheck;     // amendment 3: checks 1, 5, and 15 minutes after a failed live load
    NSInteger _rechecksDone;
    BOOL _recheckWaiting;
    nw_path_monitor_t _monitor;
    int _network;                  // -1 unknown, 0 no network, 1 network
    BOOL _networkBack;             // the network came back: the next live check does not wait
    NSDate *_networkCheckedAt;     // when the last check of that kind ran

    // crashes (amendment 4)
    NSMutableArray<NSDate *> *_crashes;
    BOOL _bundledAfterCrashes, _stopped;

    // the page and the remote
    BOOL _backHandling, _keepAwake;
    NSMutableSet<UIPress *> *_ours;         // presses the game took when they went down (their end is ours too)
    NSString *_heldKey;                     // the arrow held down now, and the timer that repeats it
    NSTimer *_heldTimer;
    UIPanGestureRecognizer *_pan;           // a finger moving on the remote's touch surface
    BKSwipeSteps *_swipe;
    BKTextEntry *_text;                     // tvOS's keyboard, while the page asks for text
    dispatch_block_t _openKeyboard;         // waits for the press that asked for it to end
#if DEBUG
    NSString *_cmdPath, *_scriptPath;
    NSDate *_cmdStamp;
#endif
}

#pragma mark - setup

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = Night();
    _pending = [NSMutableArray array];
    _loggedDrops = [NSMutableSet set];
    _crashes = [NSMutableArray array];
    _ours = [NSMutableSet set];
    _swipe = [BKSwipeSteps new];
    _text = [BKTextEntry new];
    _network = -1;
    _networkCheckedAt = NSDate.distantPast;
    _nextProbe = NSDate.distantPast;
    _liveOrigin = kReleaseLiveOrigin;
    _shellVersion = [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"0";
    _shellBuild = [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"0";
    [self readDebugArguments];

    NSURL *gameRoot = [NSBundle.mainBundle URLForResource:@"Game" withExtension:nil] ?: [NSBundle.mainBundle.bundleURL URLByAppendingPathComponent:@"Game"];
    _bundledBuild = [[NSString stringWithContentsOfURL:[gameRoot URLByAppendingPathComponent:@"version.txt"] encoding:NSUTF8StringEncoding error:nil]
                     stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet] ?: @"";
    NSURL *caches = [NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
    _store = [[BKSaveStore alloc] initWithDefaults:NSUserDefaults.standardUserDefaults ghostFolder:[caches URLByAppendingPathComponent:@"save" isDirectory:YES]];
    _caps = @[ @"store", @"live", @"keepAwake", @"insets", @"textInput" ];

    if (!BKLoadWebKit()) { [self fail:@"WebKit could not be loaded"]; return; }
    Class WV = NSClassFromString(@"WKWebView"), CFG = NSClassFromString(@"WKWebViewConfiguration");
    // WebKit's delegate protocols are not all registered at run time; add the ones that are, as the probe did.
    for (NSString *p in @[ @"WKScriptMessageHandler", @"WKNavigationDelegate", @"WKUIDelegate", @"WKURLSchemeHandler" ]) {
        Protocol *pr = objc_getProtocol(p.UTF8String);
        if (pr) { class_addProtocol(BKGameController.class, pr); class_addProtocol(BKBundleScheme.class, pr); }
    }
    id<BKWK> cfg = [CFG new];
    [cfg setMediaTypesRequiringUserActionForPlayback:0];   // the game's sound starts without a gesture
    [cfg setAllowsInlineMediaPlayback:YES];
    [cfg setApplicationNameForUserAgent:[NSString stringWithFormat:@"BillionaireKart/%@ (tvos; tv)", _shellVersion]];
    [[cfg preferences] setJavaScriptCanOpenWindowsAutomatically:NO];
    _scheme = [[BKBundleScheme alloc] initWithRoot:gameRoot];
    [cfg setURLSchemeHandler:_scheme forURLScheme:@"bkapp"];
    [[cfg userContentController] addScriptMessageHandler:self name:@"bk"];

    _web = [[WV alloc] initWithFrame:self.view.bounds configuration:cfg];
    if (!_web) { [self fail:@"WKWebView could not be made"]; return; }
    _web.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _web.opaque = NO;
    _web.backgroundColor = Night();
    if ([_web respondsToSelector:@selector(setUnderPageBackgroundColor:)]) [_web setUnderPageBackgroundColor:Night()];
    UIScrollView *sv = [_web scrollView];
    sv.backgroundColor = Night();
    sv.scrollEnabled = NO;
    sv.bounces = NO;
    sv.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;   // the whole 1920x1080, no safe area
    _web.insetsLayoutMarginsFromSafeArea = NO;
    [_web setNavigationDelegate:self];
    [_web setUIDelegate:self];
    if (_debug && [_web respondsToSelector:@selector(setInspectable:)]) [_web setInspectable:YES];
    [self.view addSubview:_web];

    _splash = [[UIView alloc] initWithFrame:self.view.bounds];
    _splash.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _splash.backgroundColor = Night();
    [self.view addSubview:_splash];

    BKSay(@"shell: tvOS %@, version %@ (%@), bundled build %@, caps %@, live origin %@", UIDevice.currentDevice.systemVersion,
          _shellVersion, _shellBuild, [_bundledBuild substringToIndex:MIN(12, _bundledBuild.length)], [_caps componentsJoinedByString:@","], _liveOrigin);

    __weak typeof(self) weakSelf = self;
    _monitor = nw_path_monitor_create();
    nw_path_monitor_set_queue(_monitor, dispatch_get_main_queue());
    nw_path_monitor_set_update_handler(_monitor, ^(nw_path_t path) { [weakSelf networkIs:nw_path_get_status(path) == nw_path_status_satisfied]; });
    nw_path_monitor_start(_monitor);

    for (GCController *c in GCController.controllers) BKSay(@"controller: %@ (%@)%@", c.vendorName, c.productCategory, IsRemote(c) ? @", the remote" : @"");
    [NSNotificationCenter.defaultCenter addObserverForName:GCControllerDidConnectNotification object:nil queue:nil usingBlock:^(NSNotification *n) {
        GCController *c = n.object;
        BKSay(@"controller: %@ (%@) connected%@", c.vendorName, c.productCategory, IsRemote(c) ? @", the remote" : @"");
    }];
    [self startReason:@"launch"];
#if DEBUG
    if (_cmdPath) [NSTimer scheduledTimerWithTimeInterval:0.25 target:self selector:@selector(pollCommands) userInfo:nil repeats:YES];
#endif
}

/// The app cannot run the game at all: one line for the player, the reason in the log.
- (void)fail:(NSString *)why {
    BKSay(@"FAIL: %@", why);
    UILabel *l = [[UILabel alloc] initWithFrame:self.view.bounds];
    l.text = @"Billionaire Kart can\u2019t start on this version of tvOS.";
    l.font = [UIFont systemFontOfSize:48 weight:UIFontWeightSemibold];
    l.textColor = UIColor.whiteColor; l.textAlignment = NSTextAlignmentCenter;
    [self.view addSubview:l];
}

- (void)readDebugArguments {
#if DEBUG
    _debug = YES;
    NSUserDefaults *a = NSUserDefaults.standardUserDefaults;   // launch arguments: -Name value
    NSString *live = [a stringForKey:@"BKLiveURL"];
    if (live) {
        if ([live rangeOfString:@"^http://localhost:\\d{2,5}\\z" options:NSRegularExpressionSearch].location != NSNotFound) _liveOrigin = live;
        else BKSay(@"config: ignored -BKLiveURL %@ (must be http://localhost:<port>)", live);
    }
    NSString *path = [a stringForKey:@"BKStartPath"];
    if (path && [path rangeOfString:@"^/[A-Za-z0-9._~/?&=%,:+-]{0,300}\\z" options:NSRegularExpressionSearch].location != NSNotFound && ![path containsString:@".."]) _startPath = path;
    _startLive = [a boolForKey:@"BKStartLive"];
    _cmdPath = [a stringForKey:@"BKCmd"];
    _scriptPath = [a stringForKey:@"BKScript"];
#endif
}

- (NSArray<NSString *> *)allowedOrigins {
    return [_liveOrigin isEqual:kReleaseLiveOrigin] ? @[ kReleaseLiveOrigin, kBundledOrigin ] : @[ kReleaseLiveOrigin, kBundledOrigin, _liveOrigin ];
}
- (BOOL)isAllowed:(NSString *)origin { return origin && [[self allowedOrigins] containsObject:origin]; }

- (NSArray *)preferredFocusEnvironments { return _web ? @[ _web ] : @[]; }

/// The web view (its content view) takes the keyboard and controllers, so WebKit's Gamepad API sees connected pads.
- (void)focusWeb {
    if (!_web || _text.open) return;
    if ([_web becomeFirstResponder]) return;
    for (UIView *v in _web.scrollView.subviews) if ([NSStringFromClass(v.class) isEqual:@"WKContentView"]) [v becomeFirstResponder];
}

- (void)showSplash:(BOOL)on {
    if (on) { _splash.alpha = 1; _splash.hidden = NO; }
    else if (!_splash.hidden) [UIView animateWithDuration:0.15 animations:^{ self->_splash.alpha = 0; } completion:^(BOOL done) { self->_splash.hidden = YES; }];
}

#pragma mark - BKShell (3.1)

- (NSString *)script {
    NSDictionary *f = @{ @"v": @1, @"platform": @"tvos", @"os": @"tvos", @"form": @"tv", @"store": _debug ? @"dev" : @"direct",
                         @"shellVersion": _shellVersion, @"shellBuild": _shellBuild, @"caps": _caps,
                         @"liveOrigin": _liveOrigin, @"liveAvailable": @(_liveAvailable), @"bundledBuild": _bundledBuild,
                         @"launchUrl": NSNull.null, @"save": [_store snapshot],
                         // tvOS's safe area, in points, which are CSS px here: content stays inside it, the picture fills the screen
                         @"insets": @{ @"t": @60, @"r": @80, @"b": @60, @"l": @80 } };
    NSString *fields = JSON(f) ?: @"{}", *allowed = JSON([self allowedOrigins]) ?: @"[]", *bundled = JSON(@[ kBundledOrigin ]);
    return [NSString stringWithFormat:@
        "(function () {\n"
        "  var ALLOWED = %@;\n"
        "  if (ALLOWED.indexOf(location.origin) < 0 || window.top !== window) return;\n"
        "  var f = %@;\n"
        "  var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.bk;\n"
        "  if (!h) return;\n"
        "  var queue = [], sink = null;\n"
        "  function deliver(s) {\n"
        "    if (typeof s !== 'string') return;\n"
        "    if (sink) { try { sink(s); } catch (e) { setTimeout(function () { throw e; }); } }\n"
        "    else if (queue.length < 256) queue.push(s);\n"
        "  }\n"
        "  Object.defineProperty(window, '__bkIn', { value: deliver, writable: false, configurable: false });\n"
        "  var mode = location.origin === %@[0] ? 'bundled' : 'live';\n"
        "  var shell = {\n"
        "    v: f.v, platform: f.platform, os: f.os, form: f.form, store: f.store,\n"
        "    shellVersion: f.shellVersion, shellBuild: f.shellBuild, caps: f.caps.slice(),\n"
        "    mode: mode, liveOrigin: f.liveOrigin, liveAvailable: mode === 'bundled' ? !!f.liveAvailable : false,\n"
        "    bundledBuild: f.bundledBuild, launchUrl: null, save: f.save || {}, insets: f.insets,\n"
        "    post: function (msg) { h.postMessage(typeof msg === 'string' ? msg : JSON.stringify(msg)); },\n"
        "    listen: function (fn) { sink = fn; var q = queue; queue = []; for (var i = 0; i < q.length; i++) deliver(q[i]); }\n"
        "  };\n"
        "  Object.defineProperty(window, 'BKShell', { value: shell, writable: false, configurable: false, enumerable: true });\n"
        "})();", allowed, fields, bundled];
}

/// Before every load the app starts, and a second after a save write: later page loads get the current snapshot.
- (void)rebuildScript {
    if (_rebuild) { dispatch_block_cancel(_rebuild); _rebuild = nil; }
    id<BKWK> ucc = [[_web configuration] userContentController];
    [ucc removeAllUserScripts];
    [ucc addUserScript:[[NSClassFromString(@"WKUserScript") alloc] initWithSource:[self script] injectionTime:0 /* document start */ forMainFrameOnly:YES]];
}
- (void)scheduleRebuild {
    if (_rebuild) dispatch_block_cancel(_rebuild);
    __weak typeof(self) weakSelf = self;
    _rebuild = dispatch_block_create(0, ^{ [weakSelf rebuildScript]; });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), _rebuild);
}

#pragma mark - bridge: page to app (3.2, 3.4)

- (void)userContentController:(id)ucc didReceiveScriptMessage:(id<BKWK>)message {
    id<BKWK> frame = [message frameInfo], so = [frame securityOrigin];
    NSString *origin = [so port] ? [NSString stringWithFormat:@"%@://%@:%ld", [so protocol], [so host], (long)[so port]] : [NSString stringWithFormat:@"%@://%@", [so protocol], [so host]];
    NSString *why = ![frame isMainFrame] ? @"not the main frame" : ![self isAllowed:origin] ? @"origin not allowed" : ![[message body] isKindOfClass:NSString.class] ? @"not a string" : nil;
    if (why) {
        if ([_loggedDrops containsObject:[why stringByAppendingString:origin]]) return;
        [_loggedDrops addObject:[why stringByAppendingString:origin]];
        BKSay(@"bridge: dropped a message (%@, from %@)", why, origin);
        return;
    }
    [self handle:[message body]];
}

- (void)reply:(NSNumber *)rid code:(NSString *)code message:(NSString *)message {
    if (rid) [self deliver:JSON(@{ @"v": @1, @"re": rid, @"ok": @NO, @"error": @{ @"code": code, @"message": message } })];
}

- (void)handle:(NSString *)body {
    NSUInteger size = [body lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
    if (size > kStoreMaxBytes) {   // over every limit: not parsed; a request is still answered (amendment 5)
        NSRegularExpression *re = [NSRegularExpression regularExpressionWithPattern:@"^\\{\\s*\"v\"\\s*:\\s*1\\s*,\\s*\"id\"\\s*:\\s*([1-9][0-9]{0,14})\\s*[,}]" options:0 error:nil];
        NSString *head = [body substringToIndex:MIN(200, body.length)];
        NSTextCheckingResult *m = [re firstMatchInString:head options:0 range:NSMakeRange(0, head.length)];
        BKSay(@"bridge: a %lu-byte message is over every limit", (unsigned long)size);
        if (m) [self reply:@([[head substringWithRange:[m rangeAtIndex:1]] longLongValue]) code:@"invalid" message:@"size"];
        return;
    }
    NSData *utf8 = [body dataUsingEncoding:NSUTF8StringEncoding];   // nil for a string with half a surrogate pair
    NSDictionary *obj = utf8 ? [NSJSONSerialization JSONObjectWithData:utf8 options:0 error:nil] : nil;
    NSString *cmd = [obj isKindOfClass:NSDictionary.class] ? obj[@"cmd"] : nil;
    if (![cmd isKindOfClass:NSString.class]) { BKSay(@"bridge: dropped an unreadable message (%lu bytes)", (unsigned long)size); return; }
    NSNumber *rid = nil;
    if (obj[@"id"]) {
        if (!IsNumber(obj[@"id"])) { BKSay(@"bridge: dropped a message whose id is not a number"); return; }
        double d = [obj[@"id"] doubleValue];
        if (d != floor(d) || d <= 0 || d >= 9.0e15) return;
        rid = @((long long)d);
    }
    if (![obj[@"v"] isEqual:@1]) return [self reply:rid code:@"invalid" message:@"v"];
    NSDictionary *args = obj[@"args"] ?: @{};
    if (![args isKindOfClass:NSDictionary.class]) return [self reply:rid code:@"invalid" message:@"args"];

    // Every command this app knows, with the capability it needs (empty: core). All but ui.textInput are notices.
    static NSDictionary *known;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        known = @{ @"app.hello": @"", @"app.boot": @"", @"app.bootFailed": @"", @"app.ready": @"", @"app.state": @"",
                   @"app.setBackHandling": @"", @"store.set": @"store", @"nav.goLive": @"live", @"screen.keepAwake": @"keepAwake", @"ui.textInput": @"textInput" };
    });
    NSString *cap = known[cmd];
#if DEBUG
    if ([cmd isEqual:@"debug.log"]) { BKSay(@"page: %@", args[@"text"]); return; }
    if ([cmd isEqual:@"app.state"] || [cmd isEqual:@"app.setBackHandling"] || [cmd isEqual:@"nav.goLive"]) BKSay(@"bridge: <- %@ %@", cmd, JSON(args));
    else if (![cmd isEqual:@"haptic.play"] && ![cmd isEqual:@"haptic.stop"]) BKSay(@"bridge: <- %@%@", cmd, rid ? [NSString stringWithFormat:@" #%@", rid] : @"");
#endif
    if (!cap) return [self reply:rid code:@"unsupported" message:cmd];   // an unknown notice is dropped silently
    BOOL request = [cmd isEqual:@"ui.textInput"];
    if (request != (rid != nil)) return [self reply:rid code:@"invalid" message:@"a request needs an id; a notice has none"];
    if (cap.length && ![_caps containsObject:cap]) return;
    if (size > ([cmd isEqual:@"store.set"] ? kStoreMaxBytes : kDefaultMaxBytes)) {
        BKSay(@"bridge: %@ too large (%lu bytes)", cmd, (unsigned long)size);
        return [self reply:rid code:@"invalid" message:@"size"];
    }

    if ([cmd isEqual:@"app.hello"]) {
        _helloSeen = YES;
        NSArray *q = [_pending copy];
        [_pending removeAllObjects];
        for (NSString *t in q) [self deliver:t];
    } else if ([cmd isEqual:@"app.boot"]) {
        if (_phase == BKPhaseLiveLoading && !_sawBoot) { _sawBoot = YES; [self cancelTimer]; BKSay(@"load: app.boot at %@", [self elapsed]); }
    } else if ([cmd isEqual:@"app.bootFailed"]) {
        BKSay(@"load: app.bootFailed (%@) in phase %ld", args[@"reason"], (long)_phase);
        if (_phase == BKPhaseLiveLoading) [self toBundled:@"app.bootFailed"];
    } else if ([cmd isEqual:@"app.ready"]) {
        [self pageReady];
    } else if ([cmd isEqual:@"app.state"]) {
        id s = args[@"screen"];
        if ([s isKindOfClass:NSString.class] && [s length] <= 60) [self screenIs:s];
    } else if ([cmd isEqual:@"app.setBackHandling"]) {
        if (IsBool(args[@"on"])) _backHandling = [args[@"on"] boolValue];
    } else if ([cmd isEqual:@"store.set"]) {
        [self storeSet:args];
    } else if ([cmd isEqual:@"nav.goLive"]) {
        NSString *then = args[@"then"];
        if ([then isEqual:@"title"] || [then isEqual:@"online"]) [self goLive:then];
    } else if ([cmd isEqual:@"screen.keepAwake"]) {
        if (!IsBool(args[@"on"])) return;
        _keepAwake = [args[@"on"] boolValue];
        UIApplication.sharedApplication.idleTimerDisabled = _keepAwake;
        BKSay(@"keepAwake: idle timer %@", _keepAwake ? @"disabled" : @"enabled");
    } else if ([cmd isEqual:@"ui.textInput"]) {
        [self textInput:args rid:rid];
    }
}

- (void)storeSet:(NSDictionary *)a {
    id key = a[@"key"], value = a[@"value"], at = a[@"at"], base = a[@"base"];
    if (![key isKindOfClass:NSString.class] || [key length] > 200 || ![value isKindOfClass:NSString.class] || !IsNumber(at) || !IsNumber(base)
        || [at doubleValue] <= 0 || [at doubleValue] >= 9.0e15 || [base doubleValue] < 0 || [base doubleValue] >= 9.0e15
        || [at doubleValue] != floor([at doubleValue]) || [base doubleValue] != floor([base doubleValue])) {
        BKSay(@"store.set: invalid arguments, dropped");
        return;
    }
    BKSaveEntry *mine = nil;
    NSString *why = nil;
    long long a1 = [at longLongValue], b1 = [base longLongValue];
    switch ([_store setKey:key value:value at:a1 base:b1 conflict:&mine why:&why]) {
        case BKSetWritten:
            BKSay(@"store.set: wrote %@ at=%lld base=%lld (%lu bytes)", key, a1, b1, (unsigned long)[value lengthOfBytesUsingEncoding:NSUTF8StringEncoding]);
            [self scheduleRebuild];
            break;
        case BKSetConflict:
            BKSay(@"store.set: refused %@: base %lld is not the stored stamp %lld; sent store.changed", key, b1, mine.at);
            [self send:@"store.changed" data:@{ @"key": key, @"value": mine.v, @"at": @(mine.at), @"source": @"conflict" }];
            break;
        case BKSetInvalid: BKSay(@"store.set: invalid %@, dropped", why); break;
        case BKSetOverLimit: BKSay(@"store.set: over the %@ limit, dropped %@", why, key); break;
    }
}

#pragma mark - bridge: app to page

/// Sends an event now if the page has said hello, else keeps it for the page that does (max 256, oldest dropped).
- (void)send:(NSString *)ev data:(NSDictionary *)data {
    NSString *text = JSON(@{ @"v": @1, @"ev": ev, @"data": data ?: @{} });
    if (!text) return;
    if (_helloSeen) { [self deliver:text]; return; }
    [_pending addObject:text];
    if (_pending.count > 256) [_pending removeObjectsInRange:NSMakeRange(0, _pending.count - 256)];
}

- (void)deliver:(NSString *)text {
    if (!text || ![self isAllowed:OriginOf([_web URL])]) return;
    [_web callAsyncJavaScript:@"window.__bkIn && window.__bkIn(m)" arguments:@{ @"m": text } inFrame:nil
               inContentWorld:[NSClassFromString(@"WKContentWorld") pageWorld] completionHandler:^(id r, NSError *e) {}];
}

#pragma mark - loading (5.2)

- (NSString *)elapsed { return [NSString stringWithFormat:@"%ld ms", (long)(-[_startedAt timeIntervalSinceNow] * 1000)]; }

/// START: every launch and every recovery after a crash. The Apple TV app always starts on the bundled copy.
- (void)startReason:(NSString *)reason {
    _attempt++;
    [self cancelTimer];
    [self cancelRechecks];
    _watched = nil;
    _phase = BKPhaseIdle;
    _startedAt = [NSDate date];
    _liveAvailable = NO;
    _bundledProbeDone = NO;
    _goLiveInFlight = NO;
    [self showSplash:YES];
    BKSay(@"load: start (%@)", reason);
    if (_startPath) {
        _phase = BKPhaseDebug;
        NSString *base = _startLive ? _liveOrigin : kBundledOrigin;
        BKSay(@"load: debug start path %@%@, watchdog off", base, _startPath);
        [self load:[base stringByAppendingString:_startPath]];
        return;
    }
    [self toBundled:reason];
}

- (void)toBundled:(NSString *)reason {
    if (_phase == BKPhaseBundled) return;   // final for this attempt
    [self cancelTimer];
    BOOL liveFailed = _phase == BKPhaseLiveLoading;
    _phase = BKPhaseBundled;
    if (liveFailed) {   // the probe said yes but the live copy did not load (amendment 3)
        _liveAvailable = NO;
        _bundledProbeDone = YES;
        [self scheduleRecheck];
    }
    BKSay(@"load: BUNDLED (%@) at %@", reason, [self elapsed]);
    [self load:[kBundledOrigin stringByAppendingString:@"/"]];
}

- (void)loadLive:(NSString *)path {
    _phase = BKPhaseLiveLoading;
    _committed = NO;
    _sawBoot = NO;
    _startedAt = [NSDate date];
    BKSay(@"load: live %@%@", _liveOrigin, path);
    [self load:[_liveOrigin stringByAppendingString:path]];
    __weak typeof(self) weakSelf = self;
    [self arm:kCommitTimeout block:^{
        BKGameController *s = weakSelf;
        if (!s || s->_phase != BKPhaseLiveLoading || s->_committed) return;
        [s->_web stopLoading];
        [s toBundled:@"not committed in 8 s"];
    }];
}

- (void)load:(NSString *)s {
    NSURL *url = [NSURL URLWithString:s];
    if (!url) return;
    [self rebuildScript];
    _watched = [_web loadRequest:[NSURLRequest requestWithURL:url cachePolicy:NSURLRequestUseProtocolCachePolicy timeoutInterval:30]];
}

- (void)pageReady {
    BKSay(@"load: app.ready (phase %ld) at %@", (long)_phase, [self elapsed]);
    if (_phase == BKPhaseLiveLoading) {
        [self cancelTimer];
        [self cancelRechecks];
        _phase = BKPhaseLive;
        _probeFailures = 0;
        _nextProbe = NSDate.distantPast;
    } else if (_phase == BKPhaseBundled && !_bundledProbeDone) {
        _bundledProbeDone = YES;
        [self probeForLive:@"bundled page ready"];
    }
}

/// A bundled page on the title or main menu (or one that has not said where it is): never mid-race.
- (BOOL)bundledOnMenu {
    return _phase == BKPhaseBundled && (!_lastScreen || [_lastScreen isEqual:@"title"] || [_lastScreen isEqual:@"main"]);
}

- (void)goLive:(NSString *)then {
    if (![self bundledOnMenu] || _goLiveInFlight) { BKSay(@"load: nav.goLive %@ ignored (phase %ld, screen %@)", then, (long)_phase, _lastScreen); return; }
    BKSay(@"load: nav.goLive %@", then);
    _goLiveInFlight = YES;
    NSInteger a = _attempt;
    [self probe:^(BOOL ok, NSString *why) {
        if (a != self->_attempt) return;
        self->_goLiveInFlight = NO;
        if (self->_phase != BKPhaseBundled) return;
        if (ok) { self->_probeFailures = 0; [self loadLive:[then isEqual:@"online"] ? @"/?go=online" : @"/"]; }
        else { BKSay(@"load: live probe failed (%@)", why); [self setLiveAvailable:NO]; }
    }];
}

- (void)probeForLive:(NSString *)trigger {
    if (![self bundledOnMenu] || [_nextProbe timeIntervalSinceNow] > 0) return;
    NSInteger a = _attempt;
    [self probe:^(BOOL ok, NSString *why) {
        if (a != self->_attempt || self->_phase != BKPhaseBundled) return;
        BKSay(@"load: probe (%@) %@", trigger, ok ? @"ok" : [@"failed: " stringByAppendingString:why]);
        if (ok) { self->_probeFailures = 0; self->_nextProbe = NSDate.distantPast; }
        else {
            static const NSTimeInterval backoff[] = { 60, 300, 900 };
            self->_nextProbe = [NSDate dateWithTimeIntervalSinceNow:backoff[MIN(self->_probeFailures, 2)]];
            self->_probeFailures++;
        }
        [self setLiveAvailable:ok];
    }];
}

- (void)setLiveAvailable:(BOOL)v {
    if (v == _liveAvailable) return;
    _liveAvailable = v;
    if (_phase == BKPhaseBundled) [self send:@"app.liveAvailable" data:@{ @"available": @(v) }];
    [self rebuildScript];
}

- (void)scheduleRecheck {
    static const NSTimeInterval delays[] = { 60, 300, 900 };
    if (_recheck) dispatch_block_cancel(_recheck);
    _recheckWaiting = NO;
    if (_rechecksDone >= 3) return;
    NSInteger a = _attempt;
    __weak typeof(self) weakSelf = self;
    _recheck = dispatch_block_create(0, ^{
        BKGameController *s = weakSelf;
        if (!s || a != s->_attempt || s->_phase != BKPhaseBundled) return;
        if (![s bundledOnMenu]) { s->_recheckWaiting = YES; return; }   // runs when the page is back on a menu
        [s runRecheck];
    });
    BKSay(@"load: live check %ld in %.0f s", (long)_rechecksDone + 1, delays[_rechecksDone]);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(delays[_rechecksDone] * NSEC_PER_SEC)), dispatch_get_main_queue(), _recheck);
}

- (void)runRecheck {
    _recheckWaiting = NO;
    _rechecksDone++;
    NSInteger a = _attempt;
    [self probe:^(BOOL ok, NSString *why) {
        if (a != self->_attempt || self->_phase != BKPhaseBundled) return;
        BKSay(@"load: live check %ld after a failed live load: %@", (long)self->_rechecksDone, ok ? @"ok" : why);
        [self setLiveAvailable:ok];
        if (!ok) [self scheduleRecheck];
    }];
}

- (void)cancelRechecks {
    if (_recheck) dispatch_block_cancel(_recheck);
    _recheck = nil;
    _rechecksDone = 0;
    _recheckWaiting = NO;
}

- (void)screenIs:(NSString *)screen {
    if (![screen isEqual:_lastScreen]) [self stopTyping:YES];   // the field is gone: the host has started, or the room closed
    _lastScreen = screen;
    if (![self inMenus]) [_swipe cancel];                       // a race has begun
    if (_networkBack) [self checkNetworkBack];
    else if (_recheckWaiting && [self bundledOnMenu]) [self runRecheck];
}

- (void)networkIs:(BOOL)up {
    int was = _network;
    _network = up;
    if (!up) _networkBack = NO;
    if (up && was == 0) { _networkBack = YES; [self checkNetworkBack]; }
}

/// The network came back after being gone: the next live check skips its 1, 5, or 15 minute wait, once, and at most
/// every 10 seconds. Like the others it runs on the title or the main menu only, and loads nothing by itself.
- (void)checkNetworkBack {
    if (!_networkBack || ![self bundledOnMenu]) return;   // runs when the page is back on a menu (screenIs:)
    NSTimeInterval wait = kNetworkCheckGap + [_networkCheckedAt timeIntervalSinceNow];
    if (wait > 0) {
        __weak typeof(self) weakSelf = self;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)((wait + 0.05) * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ [weakSelf checkNetworkBack]; });
        return;
    }
    _networkBack = NO;
    _networkCheckedAt = [NSDate date];
    if (_recheck && _rechecksDone < 3) {   // a live load failed and its next check is waiting: that one, now
        dispatch_block_cancel(_recheck);
        BKSay(@"load: the network is back, live check %ld now", (long)_rechecksDone + 1);
        return [self runRecheck];
    }
    _nextProbe = NSDate.distantPast;
    [self probeForLive:@"network back"];
}

- (void)arm:(NSTimeInterval)seconds block:(dispatch_block_t)fn {
    [self cancelTimer];
    _timer = dispatch_block_create(0, fn);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(seconds * NSEC_PER_SEC)), dispatch_get_main_queue(), _timer);
}
- (void)cancelTimer { if (_timer) dispatch_block_cancel(_timer); _timer = nil; }

/// GET <liveOrigin>/version.txt, no-store, 3 s: OK only for HTTP 200 with a commit SHA as the body (a captive portal
/// or an error page fails). Calls back once, on the main thread.
- (void)probe:(void (^)(BOOL ok, NSString *why))done {
    static NSURLSession *session;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        NSURLSessionConfiguration *c = NSURLSessionConfiguration.ephemeralSessionConfiguration;
        c.requestCachePolicy = NSURLRequestReloadIgnoringLocalAndRemoteCacheData;
        c.URLCache = nil;
        c.timeoutIntervalForRequest = kProbeTimeout;
        c.timeoutIntervalForResource = kProbeTimeout;
        session = [NSURLSession sessionWithConfiguration:c];
    });
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:[_liveOrigin stringByAppendingString:@"/version.txt"]]
                                                       cachePolicy:NSURLRequestReloadIgnoringLocalAndRemoteCacheData timeoutInterval:kProbeTimeout];
    [req setValue:@"no-store" forHTTPHeaderField:@"Cache-Control"];
    __block BOOL finished = NO;
    void (^finish)(BOOL, NSString *) = ^(BOOL ok, NSString *why) {
        dispatch_async(dispatch_get_main_queue(), ^{ if (finished) return; finished = YES; done(ok, why); });
    };
    NSURLSessionDataTask *task = [session dataTaskWithRequest:req completionHandler:^(NSData *data, NSURLResponse *r, NSError *e) {
        if (e) return finish(NO, e.localizedDescription);
        NSInteger status = [r isKindOfClass:NSHTTPURLResponse.class] ? ((NSHTTPURLResponse *)r).statusCode : 0;
        NSString *body = [[[NSString alloc] initWithData:data ?: [NSData data] encoding:NSUTF8StringEncoding] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        BOOL sha = body != nil && [body rangeOfString:@"^[0-9a-f]{7,40}\\z" options:NSRegularExpressionSearch].location != NSNotFound;
        finish(status == 200 && sha, status == 200 ? (sha ? @"ok" : @"body is not a version") : [NSString stringWithFormat:@"HTTP %ld", (long)status]);
    }];
    [task resume];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)((kProbeTimeout + 0.2) * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ [task cancel]; finish(NO, @"timeout"); });
}

/// The page the app knew is gone (a new document, or its process died): nothing it asked for holds any more.
- (void)forgetPage {
    _helloSeen = NO;              // events wait for the next page's hello; those for the page that left are void
    [_pending removeAllObjects];
    _lastScreen = nil;
    _backHandling = NO;           // Menu leaves to the Home screen until a page has a use for it
    if (_keepAwake) BKSay(@"keepAwake: idle timer enabled (the page is gone)");
    _keepAwake = NO;
    UIApplication.sharedApplication.idleTimerDisabled = NO;
    [self stopRepeat];
    [_swipe cancel];
    [self stopTyping:NO];
}

#pragma mark - navigation (3.4 navigation lock, 5.2 watchdog)

- (void)webView:(id)wv decidePolicyForNavigationAction:(id<BKWK>)action decisionHandler:(void (^)(NSInteger))decide {
    NSURL *url = [action request].URL;
    id<BKWK> target = [action targetFrame];
    NSString *origin = OriginOf(url);
    if (!target) { BKSay(@"nav: dropped a new-window load (%@)", url.scheme); return decide(BKPolicyCancel); }   // no browser on a TV
    if ([target isMainFrame]) {
        BOOL live = [origin isEqual:_liveOrigin] || [origin isEqual:kReleaseLiveOrigin];
        if ([self isAllowed:origin] && !(live && ([url.path isEqual:@"/admin"] || [url.path hasPrefix:@"/admin/"]))) return decide(BKPolicyAllow);
        BKSay(@"nav: dropped a main-frame load to %@", url.scheme);
        return decide(BKPolicyCancel);
    }
    if ([url.scheme isEqual:@"about"] || [self isAllowed:origin]) return decide(BKPolicyAllow);
    BKSay(@"nav: blocked a subframe load (%@)", url.scheme);
    decide(BKPolicyCancel);
}

- (void)webView:(id)wv decidePolicyForNavigationResponse:(id<BKWK>)nr decisionHandler:(void (^)(NSInteger))decide {
    NSURLResponse *r = [nr response];
    if ([nr isForMainFrame] && [r isKindOfClass:NSHTTPURLResponse.class] && ((NSHTTPURLResponse *)r).statusCode >= 500
        && _phase == BKPhaseLiveLoading && !_committed) {
        NSInteger status = ((NSHTTPURLResponse *)r).statusCode;
        dispatch_async(dispatch_get_main_queue(), ^{ [self toBundled:[NSString stringWithFormat:@"HTTP %ld", (long)status]]; });
        return decide(BKPolicyCancel);
    }
    decide(BKPolicyAllow);
}

- (void)webView:(id)wv didCommitNavigation:(id)nav {
    [self forgetPage];
    [self showSplash:NO];
    if (nav != _watched) return;
    _committed = YES;
    BKSay(@"load: page committed (phase %ld) at %@", (long)_phase, [self elapsed]);
    if (_phase != BKPhaseLiveLoading) return;
    [self cancelTimer];
    if (_sawBoot) return;
    __weak typeof(self) weakSelf = self;
    [self arm:kBootTimeout block:^{
        BKGameController *s = weakSelf;
        if (s && s->_phase == BKPhaseLiveLoading && !s->_sawBoot) [s toBundled:@"no app.boot within 5 s of commit"];
    }];
}

- (void)webView:(id)wv didFinishNavigation:(id)nav {
    [self focusWeb];
#if DEBUG
    [self runScript];
#endif
}

- (void)webView:(id)wv didFailProvisionalNavigation:(id)nav withError:(NSError *)e {
    if (nav != _watched || ([e.domain isEqual:NSURLErrorDomain] && e.code == NSURLErrorCancelled)) return;
    BKSay(@"load: load failed (%@ %ld) in phase %ld", e.domain, (long)e.code, (long)_phase);
    if (_phase == BKPhaseLiveLoading) [self toBundled:[NSString stringWithFormat:@"provisional failure %ld", (long)e.code]];
}

/// Amendment 4: three restarts a minute, then the bundled copy once more, then nothing until the app is back in
/// the foreground. (Every restart is the bundled copy here: the Apple TV app always starts there.)
- (void)webViewWebContentProcessDidTerminate:(id)wv {
    NSDate *now = [NSDate date];
    [_crashes addObject:now];
    [_crashes filterUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSDate *d, id b) { return [now timeIntervalSinceDate:d] < 60; }]];
    BKSay(@"load: web content process ended (%lu in a minute)", (unsigned long)_crashes.count);
    [self forgetPage];
    if (_bundledAfterCrashes || _stopped) {
        _stopped = YES;
        _attempt++;
        [self cancelTimer];
        [self cancelRechecks];
        _phase = BKPhaseIdle;
        [self showSplash:YES];
        BKSay(@"load: stopped after crashes; next start when the app comes back to the foreground");
        return;
    }
    if (_crashes.count > 3) _bundledAfterCrashes = YES;
    [self startReason:_bundledAfterCrashes ? @"web content crash, the last try" : @"web content crash"];
}

// No camera, microphone, or motion for page code on a TV.
- (void)webView:(id)wv requestMediaCapturePermissionForOrigin:(id)o initiatedByFrame:(id)f type:(NSInteger)t decisionHandler:(void (^)(NSInteger))decide { decide(BKPermissionDeny); }
- (void)webView:(id)wv requestDeviceOrientationAndMotionPermissionForOrigin:(id)o initiatedByFrame:(id)f decisionHandler:(void (^)(NSInteger))decide { decide(BKPermissionDeny); }

#pragma mark - lifecycle

- (void)lifecycleIsPause:(BOOL)pause reason:(NSString *)reason {
    // tvOS does not cancel a press held while the app leaves, and its end goes to whatever is in front then
    if (pause) for (UIPress *p in _ours.allObjects) [self pressUp:p];
    [self send:pause ? @"app.pause" : @"app.resume" data:@{ @"reason": reason }];
    if (pause && [reason isEqual:@"background"]) {
        UIApplication.sharedApplication.idleTimerDisabled = NO;
        [_store flush];
    }
    if (!pause && [reason isEqual:@"inactive"]) {
        UIApplication.sharedApplication.idleTimerDisabled = _keepAwake;
        [self focusWeb];
    }
}

- (void)cameToForegroundAfter:(NSTimeInterval)away {
    BOOL wasStopped = _stopped;
    [_crashes removeAllObjects];
    _bundledAfterCrashes = NO;
    _stopped = NO;
    if (wasStopped) return [self startReason:@"foreground after repeated crashes"];
    if (away >= 60) [self probeForLive:[NSString stringWithFormat:@"foreground after %.0f s", away]];
}

#pragma mark - the Siri Remote

/// The key a TV remote's press stands for in the game, as an Android TV remote arrives in a WebView (no key code;
/// src/core/input.js KEY_FALLBACK). Nil for presses the game has no use for. Menu is handled apart (Back).
static NSString *KeyFor(UIPress *p) {
    switch (p.type) {
        case UIPressTypeUpArrow: return @"ArrowUp";
        case UIPressTypeDownArrow: return @"ArrowDown";
        case UIPressTypeLeftArrow: return @"ArrowLeft";
        case UIPressTypeRightArrow: return @"ArrowRight";
        case UIPressTypeSelect: return @"Enter";
        case UIPressTypePlayPause: return @"MediaPlayPause";
        default: break;
    }
    switch (p.key.keyCode) {   // a keyboard paired to the Apple TV
        case UIKeyboardHIDUsageKeyboardUpArrow: return @"ArrowUp";
        case UIKeyboardHIDUsageKeyboardDownArrow: return @"ArrowDown";
        case UIKeyboardHIDUsageKeyboardLeftArrow: return @"ArrowLeft";
        case UIKeyboardHIDUsageKeyboardRightArrow: return @"ArrowRight";
        case UIKeyboardHIDUsageKeyboardReturnOrEnter: case UIKeyboardHIDUsageKeypadEnter: return @"Enter";
        default: return nil;
    }
}

/// Menu on the Siri Remote (press type 5; the Simulator's remote sends 17), or Escape on a keyboard.
static BOOL IsMenu(UIPress *p) {
    return p.type == UIPressTypeMenu || p.type == 17 || p.key.keyCode == UIKeyboardHIDUsageKeyboardEscape;
}

/// A controller also drives tvOS menus with presses; the game already reads it through the Gamepad API, so a press
/// that a connected controller is making right now is not sent again as a key.
static BOOL IsRemote(GCController *c) {
    // the Siri Remote (and the Simulator's stand-in for it) is never a controller the game reads
    return !c.extendedGamepad || [c.productCategory containsString:@"Remote"] || c.isSnapshot;
}
static BOOL FromController(UIPress *p) {
    for (GCController *c in GCController.controllers) {
        GCExtendedGamepad *g = c.extendedGamepad;
        if (IsRemote(c)) continue;
        GCControllerDirectionPad *d = g.dpad, *s = g.leftThumbstick;
        switch (p.type) {
            case UIPressTypeUpArrow: if (d.up.pressed || s.yAxis.value > 0.5) return YES; break;
            case UIPressTypeDownArrow: if (d.down.pressed || s.yAxis.value < -0.5) return YES; break;
            case UIPressTypeLeftArrow: if (d.left.pressed || s.xAxis.value < -0.5) return YES; break;
            case UIPressTypeRightArrow: if (d.right.pressed || s.xAxis.value > 0.5) return YES; break;
            case UIPressTypeSelect: if (g.buttonA.pressed) return YES; break;
            case UIPressTypeMenu: if (g.buttonB.pressed || g.buttonMenu.pressed) return YES; break;
            case UIPressTypePlayPause: if (g.buttonMenu.pressed || g.buttonOptions.pressed) return YES; break;
            default: break;
        }
    }
    return NO;
}

- (void)key:(NSString *)type key:(NSString *)key repeat:(BOOL)again {
    static NSDictionary *codes;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ codes = @{ @"ArrowUp": @38, @"ArrowDown": @40, @"ArrowLeft": @37, @"ArrowRight": @39, @"Enter": @13, @"MediaPlayPause": @179 }; });
    [_web callAsyncJavaScript:@"var e = new KeyboardEvent(t, { key: k, code: '', keyCode: c, which: c, repeat: r, bubbles: true, cancelable: true });"
                               "(document.activeElement || document.body || window).dispatchEvent(e);"
                    arguments:@{ @"t": type, @"k": key, @"c": codes[key] ?: @0, @"r": @(again) } inFrame:nil
               inContentWorld:[NSClassFromString(@"WKContentWorld") pageWorld] completionHandler:^(id r, NSError *e) {}];
}

/// A direction held down keeps moving, as a held controller direction does in the game's menus.
- (void)startRepeat:(NSString *)key {
    [self stopRepeat];
    if (![key hasPrefix:@"Arrow"]) return;
    _heldKey = key;
    __weak typeof(self) weakSelf = self;
    _heldTimer = [[NSTimer alloc] initWithFireDate:[NSDate dateWithTimeIntervalSinceNow:kRepeatDelay] interval:kRepeatEvery repeats:YES
                                             block:^(NSTimer *t) { [weakSelf key:@"keydown" key:key repeat:YES]; }];
    [NSRunLoop.mainRunLoop addTimer:_heldTimer forMode:NSRunLoopCommonModes];
}
- (void)stopRepeat {
    [_heldTimer invalidate];
    _heldTimer = nil;
    _heldKey = nil;
}

/// One press going down: YES when the game takes it (it then never reaches WebKit or the system).
- (BOOL)pressDown:(UIPress *)p {
    if (IsMenu(p)) {
        if (!_backHandling) {
            // Left to UIKit, the press never reaches the system with WebKit's view in front, so the app asks to go
            // to the Home screen itself, the way the system does for an unhandled Menu press (private, like WebKit
            // here). Without that call the press goes on to UIKit as before.
            BKSay(@"remote: Menu at the title -> Home screen");
            UIApplication *app = UIApplication.sharedApplication;
            if (![app respondsToSelector:@selector(suspend)]) return NO;
            if (!FromController(p)) [app performSelector:@selector(suspend)];
            return YES;
        }
        if (!FromController(p)) { BKSay(@"remote: Menu -> app.back"); [self send:@"app.back" data:@{}]; }
        return YES;
    }
    NSString *key = KeyFor(p);
    if (!key) return NO;
    if (FromController(p)) BKSay(@"remote: press %ld skipped (a controller is pressing it)", (long)p.type);
    else { [self key:@"keydown" key:key repeat:NO]; [self startRepeat:key]; }
    return YES;
}

/// A press the game took is over: the page hears the key come up, and swipes count again.
- (void)pressUp:(UIPress *)p {
    [_ours removeObject:p];
    NSString *key = IsMenu(p) ? nil : KeyFor(p);
    if (key && [key isEqual:_heldKey]) [self stopRepeat];
    if (key) [self key:@"keyup" key:key repeat:NO];
    [_swipe clickUpAtTime:NSProcessInfo.processInfo.systemUptime];
}

/// Every press of the remote comes here first (BKWindow): WebKit's own view, which holds the focus so controllers
/// reach the Gamepad API, would otherwise take the Select press for itself. Returns YES when nothing is left for
/// UIKit: then the event goes no further. A Menu press at the title is left to UIKit, which goes to the Home screen.
/// While the keyboard is open every new press is the keyboard's, but one the game took before it opened (Select held
/// on the name) still ends here: otherwise the game would count the clickpad as held for good, and ignore swipes.
- (BOOL)takePresses:(UIPressesEvent *)event {
    BOOL all = YES;
#if DEBUG
    for (UIPress *p in event.allPresses) if (p.phase != UIPressPhaseStationary && p.phase != UIPressPhaseChanged)
        BKSay(@"press: type %ld key %ld %@", (long)p.type, (long)p.key.keyCode, p.phase == UIPressPhaseBegan ? @"down" : p.phase == UIPressPhaseEnded ? @"up" : @"cancelled");
#endif
    for (UIPress *p in event.allPresses) {
        if (p.phase == UIPressPhaseBegan) {
            if (_text.open || ![self pressDown:p]) { all = NO; continue; }
            [_ours addObject:p];
            [_swipe clickDown];
        } else if ([_ours containsObject:p]) {
            if (p.phase != UIPressPhaseEnded && p.phase != UIPressPhaseCancelled) continue;
            [self pressUp:p];
        } else {
            all = NO;
        }
    }
    dispatch_block_t open = _openKeyboard;
    if (open && !_ours.count) open();
    return all;
}

#pragma mark - swipes on the remote's touch surface

/// A menu is up: the only place a swipe means anything. Never a race (a swipe must not steer), and never the title,
/// which any press leaves, so that picking the remote up does not.
- (BOOL)inMenus { return _lastScreen && ![_lastScreen isEqual:@"race"] && ![_lastScreen isEqual:@"title"]; }

/// On the window, so that it sees the touch surface whichever view WebKit gives the focus.
- (void)viewDidAppear:(BOOL)animated {
    [super viewDidAppear:animated];
    if (_pan || !self.view.window) return;
    _pan = [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(panned:)];
    _pan.allowedTouchTypes = @[ @(UITouchTypeIndirect) ];
    _pan.delegate = self;
    [self.view.window addGestureRecognizer:_pan];
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)g shouldRecognizeSimultaneouslyWithGestureRecognizer:(UIGestureRecognizer *)other { return YES; }

- (void)panned:(UIPanGestureRecognizer *)g {
    CGPoint p = [g translationInView:g.view];
    NSTimeInterval t = NSProcessInfo.processInfo.systemUptime;
    BKStep step = BKStepNone;
    if (![self inMenus] || _text.open) { [_swipe cancel]; return; }
    switch (g.state) {
        case UIGestureRecognizerStateBegan: [_swipe beginAt:CGPointZero time:t]; step = [_swipe moveTo:p time:t]; break;
        case UIGestureRecognizerStateChanged: step = [_swipe moveTo:p time:t]; break;
        case UIGestureRecognizerStateEnded: step = [_swipe endAt:p time:t]; break;
        default: [_swipe cancel]; break;
    }
    if (step == BKStepNone) return;
    NSString *key = step == BKStepUp ? @"ArrowUp" : step == BKStepDown ? @"ArrowDown" : step == BKStepLeft ? @"ArrowLeft" : @"ArrowRight";
#if DEBUG
    BKSay(@"swipe: %@ at %.0f,%.0f", key, p.x, p.y);
#endif
    [self key:@"keydown" key:key repeat:NO];
    [self key:@"keyup" key:key repeat:NO];
}

#pragma mark - typing (ui.textInput)

/// {title, value, maxLength} -> {value} on Done, `cancelled` on Menu. `rect` is for an app whose keyboard leaves the
/// field in view; tvOS's covers the screen.
- (void)textInput:(NSDictionary *)a rid:(NSNumber *)rid {
    id title = a[@"title"], value = a[@"value"], max = a[@"maxLength"];
    if (![title isKindOfClass:NSString.class] || [title length] > 100 || ![value isKindOfClass:NSString.class]
        || !IsNumber(max) || [max doubleValue] < 1 || [max doubleValue] > 1000) return [self reply:rid code:@"invalid" message:@"args"];
    if (_text.open || _openKeyboard || ![self inMenus]) return [self reply:rid code:@"unavailable" message:@"not now"];
    __weak typeof(self) weakSelf = self;
    dispatch_block_t open = dispatch_block_create(0, ^{ [weakSelf openKeyboard:title value:value max:[max unsignedIntegerValue] rid:rid]; });
    _openKeyboard = open;
    // The press that chose the field is usually still down: it ends first, so the game sees it end and the keyboard
    // does not take it for its own. A press whose end never comes must not hold the keyboard back.
    if (!_ours.count) return open();
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        typeof(self) s = weakSelf;
        if (s && s->_openKeyboard == open) open();
    });
}

- (void)openKeyboard:(NSString *)title value:(NSString *)value max:(NSUInteger)max rid:(NSNumber *)rid {
    _openKeyboard = nil;
    if (![self inMenus]) return [self reply:rid code:@"unavailable" message:@"not now"];
    [self stopRepeat];
    __weak typeof(self) weakSelf = self;
    BOOL ok = [_text openIn:self.view title:title value:value maxLength:max done:^(NSString *text) {
        typeof(self) s = weakSelf;
        if (!s) return;
        BKSay(@"typing: %@", text ? @"done" : @"cancelled");
        if (text) [s deliver:JSON(@{ @"v": @1, @"re": rid, @"ok": @YES, @"value": @{ @"value": text } })];
        else [s reply:rid code:@"cancelled" message:@"closed"];
        [s focusWeb];   // controllers reach the Gamepad API through the web view again
    }];
    BKSay(@"typing: keyboard %@", ok ? @"open" : @"could not open");
    if (!ok) { [self reply:rid code:@"failed" message:@"no keyboard"]; [self focusWeb]; }
}

/// Puts the keyboard away with nothing changed. `tell` NO: the page that asked is gone, and the next page's request
/// numbers start over.
- (void)stopTyping:(BOOL)tell {
    if (!tell) { _openKeyboard = nil; [_text forget]; }
    if (!_text.open) return;
    [_text close];
    if (!tell) [self focusWeb];
}

#pragma mark - Debug only: driving the app without a remote

#if DEBUG
// -BKScript <file>: a JavaScript file on the Mac, run as an async function body in every main-frame page after it
// loads; the result is logged. -BKCmd <file>: a file on the Mac polled four times a second; when it changes, each line
// runs: `remote <up|down|left|right|select|menu|playpause> [ms]`, `key <Enter|Escape|ArrowUp|…> [ms]`, `hid <page> <usage> [ms]` (hex) (a
// press made with the same HID events a remote or keyboard makes), `js <code>` (logged), `wait <ms>`, `net <up|down>` (what the
// network monitor would say), `type <text>` (letters into the open keyboard).
- (void)runScript {
    NSString *js = _scriptPath ? [NSString stringWithContentsOfFile:_scriptPath encoding:NSUTF8StringEncoding error:nil] : nil;
    if (!js) return;
    BKSay(@"script: running %@ on %@", _scriptPath.lastPathComponent, [_web URL].absoluteString);
    [self js:js];
}

- (void)js:(NSString *)js {
    [_web callAsyncJavaScript:js arguments:@{} inFrame:nil inContentWorld:[NSClassFromString(@"WKContentWorld") pageWorld] completionHandler:^(id r, NSError *e) {
        if (e) BKSay(@"js: error %@", e.userInfo[@"WKJavaScriptExceptionMessage"] ?: e.localizedDescription);
        else BKSay(@"js: %@", r);
    }];
}

- (void)pollCommands {
    NSDate *m = [NSFileManager.defaultManager attributesOfItemAtPath:_cmdPath error:nil].fileModificationDate;
    if (!m || [m isEqualToDate:_cmdStamp]) return;
    BOOL first = _cmdStamp == nil;
    _cmdStamp = m;
    if (first) return;   // what was there at launch is old
    NSString *text = [NSString stringWithContentsOfFile:_cmdPath encoding:NSUTF8StringEncoding error:nil];
    double delay = 0;
    for (NSString *line in [text componentsSeparatedByString:@"\n"]) {
        if (!line.length) continue;
        if ([line hasPrefix:@"wait "]) { delay += [[line substringFromIndex:5] doubleValue]; continue; }
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(delay * NSEC_PER_MSEC)), dispatch_get_main_queue(), ^{ [self command:line]; });
    }
}

- (void)command:(NSString *)line {
    NSRange sp = [line rangeOfString:@" "];
    NSString *verb = sp.location == NSNotFound ? line : [line substringToIndex:sp.location];
    NSString *rest = sp.location == NSNotFound ? @"" : [line substringFromIndex:sp.location + 1];
    NSArray *w = [rest componentsSeparatedByString:@" "];
    double hold = w.count > 1 ? [w[1] doubleValue] : 80;
    if ([verb isEqual:@"js"]) return [self js:rest];
    if ([verb isEqual:@"net"]) { BKSay(@"cmd: %@", line); return [self networkIs:[rest isEqual:@"up"]]; }
    if ([verb isEqual:@"type"]) { BKSay(@"cmd: %@", line); return [_text insertText:rest]; }
    NSDictionary *usage = [verb isEqual:@"remote"]
        ? @{ @"menu": @0x40, @"select": @0x41, @"up": @0x42, @"down": @0x43, @"left": @0x44, @"right": @0x45, @"playpause": @0xCD }
        : @{ @"Enter": @0x28, @"Escape": @0x29, @"ArrowRight": @0x4F, @"ArrowLeft": @0x50, @"ArrowDown": @0x51, @"ArrowUp": @0x52 };
    NSNumber *u = [verb isEqual:@"remote"] || [verb isEqual:@"key"] ? usage[w.firstObject] : nil;
    uint32_t page = [verb isEqual:@"remote"] ? 0x0C : 0x07;
    if ([verb isEqual:@"hid"] && w.count >= 2) {   // hid <page> <usage> [ms], both hex: any HID key event
        page = (uint32_t)strtoul([w[0] UTF8String], NULL, 16);
        u = @(strtoul([w[1] UTF8String], NULL, 16));
        hold = w.count > 2 ? [w[2] doubleValue] : 80;
    }
    if (!u) { BKSay(@"cmd: unknown %@", line); return; }
    static BKCreateKeyFn create;
    if (!create) create = (BKCreateKeyFn)dlsym(RTLD_DEFAULT, "IOHIDEventCreateKeyboardEvent");
    UIApplication *app = UIApplication.sharedApplication;
    if (!create || ![app respondsToSelector:@selector(_enqueueHIDEvent:)]) { BKSay(@"cmd: HID events unavailable"); return; }
    void *down = create(kCFAllocatorDefault, mach_absolute_time(), page, u.unsignedIntValue, true, 0);
    [app _enqueueHIDEvent:down];
    CFRelease(down);
    BKSay(@"cmd: %@", line);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(hold * NSEC_PER_MSEC)), dispatch_get_main_queue(), ^{
        void *up = create(kCFAllocatorDefault, mach_absolute_time(), page, u.unsignedIntValue, false, 0);
        [app _enqueueHIDEvent:up];
        CFRelease(up);
    });
}
#endif
@end
