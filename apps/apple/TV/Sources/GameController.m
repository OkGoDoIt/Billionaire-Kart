// PERSONAL SIDELOAD ONLY. This Apple TV app loads the system's private WebKit at run time (the tvOS SDK has none),
// which the App Store does not allow (guideline 2.5.1). Never archive it, never upload it to App Store Connect or
// TestFlight, never add it to a CI upload lane. It is for the owner's own Apple TV, installed from Xcode.
//
// What it does, following the iPhone shell (apps/apple/Shared, iOS) in its simplest form:
// - always runs the game from the device, at bkapp://game/: the copy that came with the app, or a newer one it
//   downloaded (docs/native/offline-updates.md; the versions are ../Shared/GameVersions.swift, the same file as the
//   iPhone app's). A downloaded version that does not reach its title is dropped for the one before it;
// - announces window.BKShell at document start (contract 1, platform 'tvos', form 'tv', caps store, updates,
//   updates.kept, keepAwake, insets, textInput, deviceInfo), answers only the main frame of an allowed origin (3.4);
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
#import "PressOrigin.h"
#import "ThumbSteer.h"
#import "Log.h"
#import "BillionaireKart-Swift.h"
#import <GameController/GameController.h>
#import <Network/Network.h>
#import <objc/runtime.h>
#import <mach/mach_time.h>

static NSString *const kReleaseLiveOrigin = @"https://billionaire-kart.okgodoit.com";
static NSString *const kBundledOrigin = @"bkapp://game";
static const NSTimeInterval kBootTimeout = 10, kReadyTimeout = 60;            // a downloaded version's app.boot and app.ready
static const NSTimeInterval kCheckEvery = 600, kRetryAfter = 60, kSettle = 3;   // looking for a newer version
static const NSTimeInterval kLongAway = 600;                                    // away this long, and back on a menu: a newer version loads
static const NSTimeInterval kRepeatDelay = 0.38, kRepeatEvery = 0.12;   // a held direction, as src/core/input.js repeats a controller's
static const NSUInteger kDefaultMaxBytes = 64 * 1024, kStoreMaxBytes = 2500000 + 4096;

typedef NS_ENUM(NSInteger, BKPhase) { BKPhaseIdle, BKPhaseLoading, BKPhaseBooting, BKPhaseReady, BKPhaseStopped };

static BOOL IsRemote(GCController *c);
static NSTimeInterval Now(void) { return NSProcessInfo.processInfo.systemUptime; }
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

/// A press the game took when it went down.
@interface BKPress : NSObject {
@public
    BKButton button;
    NSString *key;         // the key it is for the game; nil for Menu, and for a button the game has no use for
    BOOL waiting, over;    // whose it is, is not known yet (PressOrigin.h), and it ended meanwhile
    BOOL told;             // the page heard the key go down
    NSTimeInterval began;
}
@end
@implementation BKPress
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
    NSString *_startPath;          // debug: a page to open at launch in place of the game
    NSString *_gameDir;            // debug: a folder on the Mac to run the game from
    NSString *_fakeCloud;          // debug: a folder on the Mac in iCloud's place
    NSString *_fakePad;            // debug: a controller that is not there, whose rumble goes to the log
    NSString *_player;             // the player cookie a build that still loaded the site was given (BKShell.player)
    NSURL *_opener;                // the link that opened the app
    NSString *_launchUrl;          // the same for the page, or where a new version of the game carries on (update.use)

    // bridge
    NSArray<NSString *> *_caps;
    BOOL _helloSeen;
    NSMutableArray<NSString *> *_pending;   // events waiting for the page's app.hello (max 256)
    dispatch_block_t _rebuild;
    NSMutableSet<NSString *> *_loggedDrops;

    // loading
    BKGameVersions *_versions;
    BKDeviceInfo *_device;         // what the game runs on, for its play statistics
    BKPhase _phase;
    dispatch_block_t _timer;       // a downloaded version's time to start
    BOOL _away, _endedAway;        // the app is off the screen, and the page's process ended there
    NSDate *_startedAt, *_checkAt; // no check for a newer version before _checkAt
    dispatch_block_t _nextCheck;
    NSString *_lastScreen;         // the page's last app.state screen (nil: a new page has not said)
    nw_path_monitor_t _monitor;
    int _network;                  // -1 unknown, 0 no network, 1 network

    // crashes (amendment 4)
    NSMutableArray<NSDate *> *_crashes;
    BOOL _bundledAfterCrashes, _stopped;

    // the page and the remote
    BOOL _backHandling, _keepAwake;
    NSMapTable<UIPress *, BKPress *> *_ours; // presses the game took when they went down (their end is ours too)
    NSMutableSet<UIPress *> *_late;         // of those, the ones that ended for the game when the app left: their real end may still come
    NSString *_heldKey;                     // the arrow held down now, and the timer that repeats it
    NSTimer *_heldTimer;
    UIPanGestureRecognizer *_pan;           // a finger moving on the remote's touch surface
    BKSwipeSteps *_swipe;
    BKTextEntry *_text;                     // tvOS's keyboard, while the page asks for text
    dispatch_block_t _openKeyboard;         // waits for the press that asked for it to end

    // controllers
    BKPressOrigin *_origin;                 // tells a controller's presses from the remote's
    NSMutableSet<GCController *> *_pads;    // the controllers, without the remote
    BKCloudSave *_cloud;                    // the save in iCloud
    BKPadHost *_padHost;                    // their rumble and lights
    NSMutableSet<GCController *> *_remotes; // the Siri Remote, and whatever else counts as one
    BKThumbSteer *_thumb;                   // a thumb that steers, while a race wants it
    BOOL _thumbWanted;
    double _thumbSent;

    BKStoppedView *_stoppedView;
    NSURL *_gameRoot;
    NSDate *_installEnds;                   // nil in the Simulator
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
    _ours = [NSMapTable strongToStrongObjectsMapTable];
    _late = [NSMutableSet set];
    _swipe = [BKSwipeSteps new];
    _text = [BKTextEntry new];
    _origin = [BKPressOrigin new];
    _pads = [NSMutableSet set];
    _remotes = [NSMutableSet set];
    _thumb = [BKThumbSteer new];
    _installEnds = [BKInstall ends];
    _network = -1;
    _checkAt = NSDate.distantPast;
    _liveOrigin = kReleaseLiveOrigin;
    _shellVersion = [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"0";
    _shellBuild = [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"0";
    [self readDebugArguments];
    if (_opener) _launchUrl = [BKLinks pageLink:_opener liveOrigin:_liveOrigin];

    NSURL *gameRoot = [NSBundle.mainBundle URLForResource:@"Game" withExtension:nil] ?: [NSBundle.mainBundle.bundleURL URLByAppendingPathComponent:@"Game"];
    if (_gameDir) gameRoot = [NSURL fileURLWithPath:_gameDir isDirectory:YES];
    _bundledBuild = [[NSString stringWithContentsOfURL:[gameRoot URLByAppendingPathComponent:@"version.txt"] encoding:NSUTF8StringEncoding error:nil]
                     stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet] ?: @"";
    NSURL *caches = [NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
    _store = [[BKSaveStore alloc] initWithDefaults:NSUserDefaults.standardUserDefaults ghostFolder:[caches URLByAppendingPathComponent:@"save" isDirectory:YES]];
    __weak typeof(self) me = self;
    _cloud = [BKCloudSave forTVWithFolder:caches fake:_fakeCloud arrived:^(NSString *text) { [me send:@"cloud.changed" data:@{ @"value": text }]; }];
    // tvOS keeps nothing but caches for an app; what it clears is found missing and fetched again
    _versions = [[BKGameVersions alloc] initWithShipped:gameRoot dir:[caches URLByAppendingPathComponent:@"game" isDirectory:YES] origin:_liveOrigin];
    _gameRoot = gameRoot;
    __weak typeof(self) weakSelf = self;
    _padHost = [[BKPadHost alloc] initWithPretend:_fakePad send:^(NSString *ev, NSDictionary *data) { [weakSelf send:ev data:data]; }];
    _caps = [BKGameVersions.canUpdate ? @[ @"updates", @"updates.kept" ] : @[] arrayByAddingObjectsFromArray:@[ @"store", @"keepAwake", @"insets", @"textInput", @"deviceInfo", @"links", @"shortcuts", @"remoteSteer", @"cloudSave" ]];
    _caps = [_caps arrayByAddingObjectsFromArray:_padHost.caps];
    _device = [[BKDeviceInfo alloc] initWithVersions:_versions folder:caches send:^(NSDictionary *state) { [weakSelf send:@"device.changed" data:state]; }];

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
    _scheme = [[BKBundleScheme alloc] initWithRoot:gameRoot versions:_versions];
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
    if ([_web respondsToSelector:@selector(setInspectable:)]) [_web setInspectable:YES];   // Safari on the owner's Mac; this app is on nobody else's TV
    [self.view addSubview:_web];

    _splash = [[UIView alloc] initWithFrame:self.view.bounds];
    _splash.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    _splash.backgroundColor = Night();
    [self.view addSubview:_splash];

    BKSay(@"shell: tvOS %@, version %@ (%@), bundled build %@, caps %@, live origin %@", UIDevice.currentDevice.systemVersion,
          _shellVersion, _shellBuild, [_bundledBuild substringToIndex:MIN(12, _bundledBuild.length)], [_caps componentsJoinedByString:@","], _liveOrigin);

    _monitor = nw_path_monitor_create();
    nw_path_monitor_set_queue(_monitor, dispatch_get_main_queue());
    nw_path_monitor_set_update_handler(_monitor, ^(nw_path_t path) { [weakSelf networkIs:nw_path_get_status(path) == nw_path_status_satisfied]; });   // an Apple TV's network is never metered
    nw_path_monitor_start(_monitor);

    if (_installEnds) BKSay(@"install: works until %@", _installEnds);
    for (GCController *c in GCController.controllers) [self controllerCame:c];
    NSNotificationCenter *nc = NSNotificationCenter.defaultCenter;
    [nc addObserverForName:GCControllerDidConnectNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *n) { [weakSelf controllerCame:n.object]; }];
    [nc addObserverForName:GCControllerDidDisconnectNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *n) { [weakSelf controllerLeft:n.object]; }];
    [self startReason:@"launch" shippedOnly:NO];
    // read beside the page's start, which takes longer; only an install that is older than the updates has one
    [[[cfg websiteDataStore] httpCookieStore] getAllCookies:^(NSArray<NSHTTPCookie *> *cookies) {
        NSString *host = [NSURL URLWithString:self->_liveOrigin].host;
        for (NSHTTPCookie *c in cookies) if ([c.name isEqual:@"bk_player"] && [c.domain isEqual:host]) { self->_player = c.value; [self rebuildScript]; }
    }];
#if DEBUG
    if (_cmdPath) [NSTimer scheduledTimerWithTimeInterval:0.25 target:self selector:@selector(pollCommands) userInfo:nil repeats:YES];
#endif
}

/// The app cannot run the game at all: one line for the player, the reason in the log.
- (void)fail:(NSString *)why {
    BKSay(@"FAIL: %@", why);
    UILabel *l = [[UILabel alloc] initWithFrame:self.view.bounds];
    l.text = [NSString stringWithFormat:@"Billionaire Kart can\u2019t start on tvOS %@.", UIDevice.currentDevice.systemVersion];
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
    NSString *dir = [a stringForKey:@"BKGameDir"];
    if ([dir hasPrefix:@"/"]) _gameDir = dir;
    _cmdPath = [a stringForKey:@"BKCmd"];
    _scriptPath = [a stringForKey:@"BKScript"];
    _fakePad = [a stringForKey:@"BKFakePad"];
    _fakeCloud = [a stringForKey:@"BKFakeCloud"];
    if ([a stringForKey:@"BKLink"]) _opener = [NSURL URLWithString:[a stringForKey:@"BKLink"]];
    if ([a objectForKey:@"BKInstallDays"]) _installEnds = [NSDate dateWithTimeIntervalSinceNow:[a doubleForKey:@"BKInstallDays"] * 86400 + 60];
#endif
}

/// The only place a page of the game ever comes from.
- (NSArray<NSString *> *)allowedOrigins { return @[ kBundledOrigin ]; }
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
                         @"shellVersion": _shellVersion, @"shellBuild": _shellBuild, @"caps": _caps, @"units": BKUnits.chosen ?: (id)NSNull.null,
                         @"liveOrigin": _liveOrigin, @"player": _player ?: (id)NSNull.null, @"bundledBuild": _bundledBuild,
                         @"kept": @(_versions.onKept), @"launchUrl": _launchUrl ?: (id)NSNull.null, @"save": [_store snapshot],
                         // tvOS's safe area, in points, which are CSS px here: content stays inside it, the picture fills the screen
                         @"insets": @{ @"t": @60, @"r": @80, @"b": @60, @"l": @80 } };
    NSString *fields = JSON(f) ?: @"{}", *allowed = JSON([self allowedOrigins]) ?: @"[]";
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
        "  var shell = {\n"
        "    v: f.v, platform: f.platform, os: f.os, form: f.form, store: f.store,\n"
        "    shellVersion: f.shellVersion, shellBuild: f.shellBuild, caps: f.caps.slice(), units: f.units || null,\n"
        "    mode: 'bundled', liveOrigin: f.liveOrigin, player: f.player || null,\n"
        "    bundledBuild: f.bundledBuild, kept: f.kept === true, launchUrl: f.launchUrl || null, save: f.save || {}, insets: f.insets,\n"
        "    post: function (msg) { h.postMessage(typeof msg === 'string' ? msg : JSON.stringify(msg)); },\n"
        "    listen: function (fn) { sink = fn; var q = queue; queue = []; for (var i = 0; i < q.length; i++) deliver(q[i]); }\n"
        "  };\n"
        "  Object.defineProperty(window, 'BKShell', { value: shell, writable: false, configurable: false, enumerable: true });\n"
        "})();", allowed, fields];
}

/// Before every load the app starts, and a second after a save write: later page loads get the current snapshot.
- (void)rebuildScript {
    if (_rebuild) { dispatch_block_cancel(_rebuild); _rebuild = nil; }
    id<BKWK> ucc = [[_web configuration] userContentController];
    [ucc removeAllUserScripts];
    NSString *pads = [NSString stringWithContentsOfURL:[NSBundle.mainBundle URLForResource:@"pads" withExtension:@"js"] encoding:NSUTF8StringEncoding error:nil];
#if TARGET_OS_SIMULATOR
    pads = [@"window.bkPretendPad = 'Gamepad Extended Gamepad';\n" stringByAppendingString:pads ?: @""];
#endif
    if (pads) [ucc addUserScript:[[NSClassFromString(@"WKUserScript") alloc] initWithSource:pads injectionTime:0 forMainFrameOnly:YES]];
    else BKSay(@"FAIL: pads.js is missing from the app");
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

    // Every command this app knows, with the capability it needs ("": core). All are notices but update.get, device.info, ui.textInput, and cloud.get.
    static NSDictionary *known;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        known = @{ @"app.hello": @"", @"app.boot": @"", @"app.bootFailed": @"", @"app.ready": @"", @"app.state": @"",
                   @"app.setBackHandling": @"", @"store.set": @"store", @"update.get": @"updates", @"update.use": @"updates", @"screen.keepAwake": @"keepAwake", @"ui.textInput": @"textInput", @"device.info": @"deviceInfo", @"shortcuts.state": @"shortcuts", @"remote.steer": @"remoteSteer", @"cloud.get": @"cloudSave", @"cloud.set": @"cloudSave" };
    });
    NSString *cap = known[cmd];
    if (!cap && !rid && [_padHost take:cmd args:args]) return;   // pad.rumble, pad.stop, pad.light
    if ([cmd isEqual:@"tv.pads"]) return [self pagePads:args[@"pads"]];
#if DEBUG
    if ([cmd isEqual:@"debug.log"]) { BKSay(@"page: %@", args[@"text"]); return; }
    if ([cmd isEqual:@"app.state"] || [cmd isEqual:@"app.setBackHandling"] || [cmd isEqual:@"update.use"]) BKSay(@"bridge: <- %@ %@", cmd, JSON(args));
    else if (![cmd hasPrefix:@"haptic."] && ![cmd hasPrefix:@"pad."] && ![cmd isEqual:@"tv.pads"]) BKSay(@"bridge: <- %@%@", cmd, rid ? [NSString stringWithFormat:@" #%@", rid] : @"");
#endif
    if (!cap) return [self reply:rid code:@"unsupported" message:cmd];   // an unknown notice is dropped silently
    BOOL request = [cmd isEqual:@"update.get"] || [cmd isEqual:@"device.info"] || [cmd isEqual:@"ui.textInput"] || [cmd isEqual:@"cloud.get"];
    if (cap.length && ![_caps containsObject:cap]) return [self reply:rid code:@"unsupported" message:cmd];
    if (request != (rid != nil)) return [self reply:rid code:@"invalid" message:@"a request needs an id; a notice has none"];
    if (size > ([cmd isEqual:@"store.set"] || [cmd isEqual:@"cloud.set"] ? kStoreMaxBytes : kDefaultMaxBytes)) {
        BKSay(@"bridge: %@ too large (%lu bytes)", cmd, (unsigned long)size);
        return [self reply:rid code:@"invalid" message:@"size"];
    }

    if ([cmd isEqual:@"app.hello"]) {
        _helloSeen = YES;
        NSArray *q = [_pending copy];
        [_pending removeAllObjects];
        for (NSString *t in q) [self deliver:t];
    } else if ([cmd isEqual:@"app.boot"]) {
        if (_phase == BKPhaseLoading) { _phase = BKPhaseBooting; [self expect]; }
    } else if ([cmd isEqual:@"app.bootFailed"]) {
        [self bootFailed:[NSString stringWithFormat:@"app.bootFailed %@ %@", args[@"reason"], args[@"detail"] ?: @""] broken:[args[@"reason"] isEqual:@"module"]];   // the page's word for a script that failed
    } else if ([cmd isEqual:@"app.ready"]) {
        [self pageReady];
    } else if ([cmd isEqual:@"app.state"]) {
        id s = args[@"screen"];
        if ([s isKindOfClass:NSString.class] && [s length] <= 60) [self screenIs:s];
    } else if ([cmd isEqual:@"app.setBackHandling"]) {
        if (IsBool(args[@"on"])) _backHandling = [args[@"on"] boolValue];
    } else if ([cmd isEqual:@"store.set"]) {
        [self storeSet:args];
#if BK_GAME_UPDATES
    } else if ([cmd isEqual:@"update.get"]) {
        NSString *kept = [BKGameVersions keptRace:args];
        if (!kept) return [self reply:rid code:@"invalid" message:cmd];
        __block NSDate *told = NSDate.distantPast;
        [_versions updateWithOnline:YES kept:kept.length ? kept : nil progress:^(NSInteger done, NSInteger total) {
            if (done != total && -told.timeIntervalSinceNow < 0.1) return;
            told = [NSDate date];
            [self send:@"update.progress" data:@{ @"done": @(done), @"total": @(total) }];
        } done:^(NSString *result) { [self deliver:JSON(@{ @"v": @1, @"re": rid, @"ok": @YES, @"value": @{ @"result": result } })]; }];
    } else if ([cmd isEqual:@"update.use"]) {
        // where to carry on: only an address of the game's own site, at its front page
        NSString *link = [args[@"url"] isKindOfClass:NSString.class] ? args[@"url"] : nil;
        if (link && (link.length > 400 || ![link hasPrefix:[_liveOrigin stringByAppendingString:@"/?"]])) { BKSay(@"load: update.use with a url that is not a game link, ignored"); return; }
        BKGameVersion *v = [_versions wanted];   // the one that is ready, or, on a kept version, the usual one
        if ([v.sha isEqual:_versions.running.sha]) { BKSay(@"load: update.use: no other version is ready"); return; }
        _launchUrl = link;
        [self forgetCrashes];
        [self start:v reason:@"asked for"];
#endif
    } else if ([cmd isEqual:@"screen.keepAwake"]) {
        if (!IsBool(args[@"on"])) return;
        _keepAwake = [args[@"on"] boolValue];
        UIApplication.sharedApplication.idleTimerDisabled = _keepAwake;
        BKSay(@"keepAwake: idle timer %@", _keepAwake ? @"disabled" : @"enabled");
    } else if ([cmd isEqual:@"cloud.get"]) {
        [self deliver:JSON(@{ @"v": @1, @"re": rid, @"ok": @YES, @"value": @{ @"values": [_cloud others] } })];
    } else if ([cmd isEqual:@"cloud.set"]) {
        if ([args[@"value"] isKindOfClass:NSString.class]) [_cloud set:args[@"value"]];
    } else if ([cmd isEqual:@"remote.steer"]) {
        if (IsBool(args[@"on"])) [self thumbSteers:[args[@"on"] boolValue]];
    } else if ([cmd isEqual:@"shortcuts.state"]) {
        [BKLinks shortcuts:args];
    } else if ([cmd isEqual:@"device.info"]) {
        if (args.count) return [self reply:rid code:@"invalid" message:cmd];
        [_device answerWithScreen:_web.window.screen reply:^(NSDictionary *value) { [self deliver:JSON(@{ @"v": @1, @"re": rid, @"ok": @YES, @"value": value })]; }];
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

/// Every launch, every recovery after a crash, and every change of version.
- (void)startReason:(NSString *)reason shippedOnly:(BOOL)shippedOnly {
    [_stoppedView removeFromSuperview];
    _stoppedView = nil;
    [self start:shippedOnly || _startPath ? _versions.shipped : [_versions pick] reason:reason];
}
- (void)start:(BKGameVersion *)v reason:(NSString *)reason {
    BOOL changed = _phase != BKPhaseIdle && ![v.sha isEqual:_versions.running.sha];
    [_versions loading:v];
    if (_away) [_versions left];
    _endedAway = NO;
    _phase = BKPhaseLoading;
    _startedAt = [NSDate date];
    [self showSplash:YES];
    BKSay(@"load: %@: %@ version %@", reason, v.downloaded ? @"downloaded" : @"shipped", [v.sha substringToIndex:MIN(7, v.sha.length)]);
    [self expect];
    [self rebuildScript];
    NSURLRequest *page = [NSURLRequest requestWithURL:[NSURL URLWithString:[kBundledOrigin stringByAppendingString:_startPath ?: @"/"]]];
    [_device loading];
    if (!changed) { [_web loadRequest:page]; return; }
    // WebKit hands a new page the scripts the one before it had preloaded, whatever their headers say: without this, one
    // version that cannot start would take the next ones down with it. Caches only, never the storage.
    [[[_web configuration] websiteDataStore] removeDataOfTypes:[NSSet setWithArray:@[ @"WKWebsiteDataTypeMemoryCache", @"WKWebsiteDataTypeDiskCache", @"WKWebsiteDataTypeFetchCache" ]]
        modifiedSince:NSDate.distantPast completionHandler:^{ [self->_web loadRequest:page]; }];
}

- (BOOL)starting { return _phase == BKPhaseLoading || _phase == BKPhaseBooting; }

/// Another version can take the place of the one that is running: always for a downloaded one, and for the copy the app came
/// with only while it runs as a version kept for store builds.
- (BOOL)hasOther { return _versions.running.downloaded || _versions.onKept; }

/// Only a version that another can stand in for is on the clock, and only while the player can see it.
- (void)expect {
    [self cancelTimer];
    if (![self starting] || _away || ![self hasOther]) return;
    NSTimeInterval seconds = _phase == BKPhaseLoading ? kBootTimeout : kReadyTimeout;
    NSString *why = _phase == BKPhaseLoading ? @"no app.boot in 10 s" : @"no app.ready in 60 s";
    __weak typeof(self) weakSelf = self;
    _timer = dispatch_block_create(0, ^{ [weakSelf bootFailed:why broken:NO]; });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(seconds * NSEC_PER_SEC)), dispatch_get_main_queue(), _timer);
}
- (void)cancelTimer { if (_timer) dispatch_block_cancel(_timer); _timer = nil; }

/// `broken`: the game's own code failed (GameVersions.swift failed).
- (void)bootFailed:(NSString *)why broken:(BOOL)broken {
    [self cancelTimer];
    if (![self starting]) return;
    BKSay(@"load: did not start (%@) at %@", why, [self elapsed]);
    if (![self hasOther]) return;
    [_versions failed:_versions.running why:why broken:broken];
    [self startReason:@"the version before it" shippedOnly:NO];
}

- (void)pageReady {
    BKSay(@"load: app.ready at %@", [self elapsed]);
    if (_launchUrl) { _launchUrl = nil; [self rebuildScript]; }
    if (_phase == BKPhaseReady) return;   // the page reloaded itself
    [self cancelTimer];
    _phase = BKPhaseReady;
    [_versions booted:_versions.running];
    [self checkLater:kSettle];
}

- (void)screenIs:(NSString *)screen {
    if (![screen isEqual:_lastScreen]) [self stopTyping:YES];   // the field is gone: the host has started, or the room closed
    _lastScreen = screen;
    if (_installEnds && ([screen isEqual:@"title"] || [screen isEqual:@"main"])) [BKInstall noteOver:self.view ends:_installEnds gameRoot:_gameRoot];
    if (![self inMenus]) [_swipe cancel];                       // a race has begun
    if ([screen isEqual:@"race"]) { if ([_versions stop]) _checkAt = NSDate.distantPast; return; }   // nothing competes with a race
    [self check];
}

- (void)networkIs:(BOOL)up {
    int was = _network;
    _network = up;
    if (up && was == 0) { _checkAt = NSDate.distantPast; [self check]; }
}

/// Look for a newer version, quietly, if it is time and nobody is racing.
- (void)check {
#if BK_GAME_UPDATES
    if (_phase != BKPhaseReady || _startPath || _network == 0 || [_lastScreen isEqual:@"race"] || _versions.isUpdating || _checkAt.timeIntervalSinceNow > 0) return;
    _checkAt = [NSDate dateWithTimeIntervalSinceNow:kCheckEvery];
    [_versions updateWithOnline:NO kept:nil progress:^(NSInteger done, NSInteger total) {} done:^(NSString *result) {
        if ([result isEqual:@"failed"] && self->_checkAt != NSDate.distantPast) self->_checkAt = [NSDate dateWithTimeIntervalSinceNow:kRetryAfter];
        [self checkLater:MAX(1, self->_checkAt.timeIntervalSinceNow)];
    }];
#endif
}
- (void)checkLater:(NSTimeInterval)seconds {
    if (_nextCheck) dispatch_block_cancel(_nextCheck);
    __weak typeof(self) weakSelf = self;
    _nextCheck = dispatch_block_create(0, ^{ [weakSelf check]; });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(seconds * NSEC_PER_SEC)), dispatch_get_main_queue(), _nextCheck);
}

/// The page the app knew is gone (a new document, or its process died): nothing it asked for holds any more.
- (void)forgetPage {
    [_device pageChanged];
    _helloSeen = NO;              // events wait for the next page's hello; those for the page that left are void
    [_pending filterUsingPredicate:[NSPredicate predicateWithFormat:@"SELF CONTAINS %@", @"\"link.open\""]];   // but a link somebody chose still has to arrive
    _lastScreen = nil;
    _backHandling = NO;           // Menu leaves to the Home screen until a page has a use for it
    if (_keepAwake) BKSay(@"keepAwake: idle timer enabled (the page is gone)");
    _keepAwake = NO;
    UIApplication.sharedApplication.idleTimerDisabled = NO;
    [self stopRepeat];
    [_swipe cancel];
    [self thumbSteers:NO];
    [self stopTyping:NO];
    [_padHost pageChanged];       // nothing rumbles on for it, and the next page hears which controllers there are
}

#pragma mark - navigation (3.4 navigation lock)

- (void)webView:(id)wv decidePolicyForNavigationAction:(id<BKWK>)action decisionHandler:(void (^)(NSInteger))decide {
    NSURL *url = [action request].URL;
    id<BKWK> target = [action targetFrame];
    NSString *origin = OriginOf(url);
    if (!target) { BKSay(@"nav: dropped a new-window load (%@)", url.scheme); return decide(BKPolicyCancel); }   // no browser on a TV
    if ([target isMainFrame]) {
        if ([self isAllowed:origin]) return decide(BKPolicyAllow);
        BKSay(@"nav: dropped a main-frame load to %@", url.scheme);
        return decide(BKPolicyCancel);
    }
    if ([url.scheme isEqual:@"about"] || [self isAllowed:origin]) return decide(BKPolicyAllow);
    BKSay(@"nav: blocked a subframe load (%@)", url.scheme);
    decide(BKPolicyCancel);
}

- (void)webView:(id)wv didCommitNavigation:(id)nav {
    [self forgetPage];
    [self showSplash:NO];
    BKSay(@"load: page committed at %@", [self elapsed]);
}

- (void)webView:(id)wv didFinishNavigation:(id)nav {
    [self focusWeb];
#if DEBUG
    [self runScript];
#endif
}

- (void)webView:(id)wv didFailProvisionalNavigation:(id)nav withError:(NSError *)e {
    if ([e.domain isEqual:NSURLErrorDomain] && e.code == NSURLErrorCancelled) return;   // replaced by another load
    [self bootFailed:[NSString stringWithFormat:@"load failed %@ %ld", e.domain, (long)e.code] broken:NO];
}

/// Amendment 4: three restarts a minute, then the shipped copy once, then nothing until the app is back in the
/// foreground. A downloaded version that ends before its title never counts: the one before it loads.
- (void)webViewWebContentProcessDidTerminate:(id)wv {
    if (_away) {   // the system takes memory back from apps nobody is looking at: the page loads again on return
        _endedAway = YES;
        BKSay(@"load: web content process ended while the app was away");
        return [self forgetPage];
    }
    [_device webProcessEnded];
    if ([self starting] && [self hasOther]) { [self forgetPage]; return [self bootFailed:@"the web content process ended" broken:NO]; }
    NSDate *now = [NSDate date];
    [_crashes addObject:now];
    [_crashes filterUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSDate *d, id b) { return [now timeIntervalSinceDate:d] < 60; }]];
    BKSay(@"load: web content process ended (%lu in a minute)", (unsigned long)_crashes.count);
    [self forgetPage];
    if (_bundledAfterCrashes || _stopped) {
        _stopped = YES;
        [self cancelTimer];
        _phase = BKPhaseStopped;
        [self showSplash:YES];
        BKSay(@"load: stopped after crashes; next start on Try again, or when the app comes back to the foreground");
        if (!_stoppedView) [_splash addSubview:_stoppedView = [[BKStoppedView alloc] initWithFrame:_splash.bounds gameRoot:_gameRoot]];
        return;
    }
    if (_crashes.count > 3) _bundledAfterCrashes = YES;
    [self startReason:_bundledAfterCrashes ? @"web content crash, the last try" : @"web content crash" shippedOnly:_bundledAfterCrashes];
}

// No camera, microphone, or motion for page code on a TV.
- (void)webView:(id)wv requestMediaCapturePermissionForOrigin:(id)o initiatedByFrame:(id)f type:(NSInteger)t decisionHandler:(void (^)(NSInteger))decide { decide(BKPermissionDeny); }
- (void)webView:(id)wv requestDeviceOrientationAndMotionPermissionForOrigin:(id)o initiatedByFrame:(id)f decisionHandler:(void (^)(NSInteger))decide { decide(BKPermissionDeny); }

#pragma mark - lifecycle

- (void)lifecycleIsPause:(BOOL)pause reason:(NSString *)reason {
    // tvOS does not cancel a press held while the app leaves. Its end may go to whatever is in front then, or still
    // come here: the game hears it end now, and takePresses: swallows the real end.
    if (pause) for (UIPress *p in _ours.keyEnumerator.allObjects) { [_ours objectForKey:p]->waiting = NO; [self pressUp:p]; [_late addObject:p]; }
    if (pause) {
        [_padHost stopAll:reason];
        [_cloud flush];
        [_store flush];   // any pause may be the last this app hears: changing the Apple TV's user ends it
    }
    [self send:pause ? @"app.pause" : @"app.resume" data:@{ @"reason": reason }];
    if (pause && [reason isEqual:@"background"]) {
        UIApplication.sharedApplication.idleTimerDisabled = NO;
        [_padHost background];
        // if it is closed from there, that says nothing about the version that was loading
        if (!_away) { _away = YES; if ([self starting]) [_versions left]; [self expect]; }
    }
    if (!pause && [reason isEqual:@"inactive"]) {
        UIApplication.sharedApplication.idleTimerDisabled = _keepAwake;
        [self focusWeb];
    }
}

- (void)openLink:(NSURL *)url launch:(BOOL)launch {
    if (launch && !self.viewLoaded) { _opener = url; return; }   // the first page gets it as the link that opened the app
    NSString *link = [BKLinks pageLink:url liveOrigin:_liveOrigin];
    // an event waits for the page's hello, and the page decides when it may take the player there (src/platform/links.js)
    if (link) [self send:@"link.open" data:@{ @"url": link, @"source": @"scheme" }];
}

- (void)forgetCrashes { [_crashes removeAllObjects]; _bundledAfterCrashes = NO; _stopped = NO; }

- (void)cameToForegroundAfter:(NSTimeInterval)away {
    BOOL wasStopped = _stopped, wasAway = _away;   // (the first scene comes to the front without having been away)
    _away = NO;
    [self forgetCrashes];
    if (wasStopped) return [self startReason:@"foreground after repeated crashes" shippedOnly:NO];
    if (_endedAway) return [self startReason:@"the page ended while the app was away" shippedOnly:NO];
    if (wasAway && [self starting]) { [_versions loading:_versions.running]; [self expect]; }
    BOOL onMenu = _phase == BKPhaseReady && ([_lastScreen isEqual:@"title"] || [_lastScreen isEqual:@"main"]);
    if (away >= kLongAway && onMenu && ![[_versions pick].sha isEqual:_versions.running.sha]) return [self startReason:@"back after a while" shippedOnly:NO];
    [self check];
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

static BKButton ButtonFor(UIPress *p) {
    switch (p.type) {
        case UIPressTypeUpArrow: return BKButtonUp;
        case UIPressTypeDownArrow: return BKButtonDown;
        case UIPressTypeLeftArrow: return BKButtonLeft;
        case UIPressTypeRightArrow: return BKButtonRight;
        case UIPressTypeSelect: return BKButtonSelect;
        case UIPressTypePlayPause: return BKButtonPlayPause;
        default: return BKButtonMenu;
    }
}

#if DEBUG
static NSMutableSet<GCController *> *pretended;   // the driver's own controllers (`pad`), which are snapshots
#endif
/// The Siri Remote (and the Simulator's stand-in for it, and the remote in Control Center) is a GCController too, with no
/// sticks: never a controller the game reads. The page's side of the same rule is pads.js.
static BOOL IsRemote(GCController *c) {
#if DEBUG
    if ([pretended containsObject:c]) return !c.extendedGamepad;
#endif
#if TARGET_OS_SIMULATOR
    if ([c.vendorName isEqual:@"Gamepad"]) return YES;   // the Simulator's own, as in ../Shared/Pads.swift
#endif
    return !c.extendedGamepad || [c.productCategory containsString:@"Remote"] || c.isSnapshot;
}

/// What a controller holds, as the presses tvOS makes of it: A is Select, B is Menu, and X is Play/Pause.
static NSUInteger DownNow(GCExtendedGamepad *g) {
    GCControllerDirectionPad *d = g.dpad, *s = g.leftThumbstick;
    static const float push = 0.2;   // tvOS takes a push of the stick for a direction somewhere above this
    NSUInteger on = 0;
    if (d.up.pressed || s.yAxis.value > push) on |= 1u << BKButtonUp;
    if (d.down.pressed || s.yAxis.value < -push) on |= 1u << BKButtonDown;
    if (d.left.pressed || s.xAxis.value < -push) on |= 1u << BKButtonLeft;
    if (d.right.pressed || s.xAxis.value > push) on |= 1u << BKButtonRight;
    if (g.buttonA.pressed) on |= 1u << BKButtonSelect;
    if (g.buttonB.pressed || g.buttonMenu.pressed) on |= 1u << BKButtonMenu;
    if (g.buttonX.pressed || g.buttonMenu.pressed || g.buttonOptions.pressed) on |= 1u << BKButtonPlayPause;
    return on;
}

- (void)controllerCame:(GCController *)c {
    BKSay(@"controller: %@ (%@) connected%@", c.vendorName, c.productCategory, IsRemote(c) ? @", the remote" : @"");
    if (IsRemote(c)) { [_remotes addObject:c]; [self thumbSteers:_thumbWanted]; return; }
    if ([_pads containsObject:c]) return;
    [_pads addObject:c];
    _origin.controllers = _pads.count;
    [_origin controller:c down:DownNow(c.extendedGamepad) time:Now()];
    // WebKit listens to each button by itself, and to the axes; this handler is free
    __weak typeof(self) weakSelf = self;
    __weak GCController *weakPad = c;
    c.extendedGamepad.valueChangedHandler = ^(GCExtendedGamepad *g, GCControllerElement *e) {
        typeof(self) me = weakSelf;
        GCController *pad = weakPad;
        if (me && pad) [me->_origin controller:pad down:DownNow(g) time:Now()];
    };
}
/// What every controller holds at this moment, for a press that has just come: its handler above may not have run yet.
- (void)readControllers { for (GCController *c in _pads) [_origin controller:c down:DownNow(c.extendedGamepad) time:Now()]; }
- (void)controllerLeft:(GCController *)c {
    BKSay(@"controller: %@ (%@) disconnected", c.vendorName, c.productCategory);
    [_remotes removeObject:c];
    [_pads removeObject:c];
    [_origin controllerGone:c];
    _origin.controllers = _pads.count;
}

/// The page asks for the thumb while a race is steered with it (src/platform/tv-remote.js), and hears where it goes.
- (void)thumbSteers:(BOOL)on {
    _thumbWanted = on;
    _thumbSent = 0;
    [_thumb reset];
    __weak typeof(self) weakSelf = self;
    for (GCController *c in _remotes) {
        c.microGamepad.reportsAbsoluteDpadValues = on;   // where the thumb is on the surface, not how far it has moved
        // (WebKit listens to the four buttons of this pad; the axes are free)
        GCControllerDirectionPad *pad = c.microGamepad.dpad;
        __weak GCControllerDirectionPad *d = pad;
        GCControllerAxisValueChangedHandler moved = ^(GCControllerAxisInput *axis, float value) { [weakSelf thumbAt:d.xAxis.value y:d.yAxis.value]; };
        pad.xAxis.valueChangedHandler = on ? moved : nil;
        pad.yAxis.valueChangedHandler = on ? moved : nil;
    }
}
- (void)thumbAt:(double)x y:(double)y {
    double steer = round([_thumb thumbAt:x y:y] * 50) / 50;
    if (!_thumbWanted || steer == _thumbSent) return;
    _thumbSent = steer;
    [self send:@"remote.steer" data:@{ @"x": @(steer) }];
}

/// What the page can see of the controllers (pads.js), for the log: on a real Apple TV this is the proof that the remote is not one.
- (void)pagePads:(NSArray *)pads {
    if (![pads isKindOfClass:NSArray.class]) return;
    NSMutableArray *lines = [NSMutableArray array];
    for (NSDictionary *p in pads) if ([p isKindOfClass:NSDictionary.class])
        [lines addObject:[NSString stringWithFormat:@"\"%@\" mapping \"%@\": %@", p[@"id"], p[@"mapping"], IsNumber(p[@"place"]) ? [NSString stringWithFormat:@"controller %d", [p[@"place"] intValue] + 1] : @"hidden from the game"]];
    BKSay(@"pads: WebKit shows %@", lines.count ? [lines componentsJoinedByString:@"; "] : @"none");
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

/// One press going down: what it is when the game takes it (it then never reaches WebKit or the system), else nil.
- (BKPress *)pressDown:(UIPress *)p {
    BKPress *b = [BKPress new];
    b->began = Now();
    if (!IsMenu(p)) {
        b->key = KeyFor(p);
        // a controller's other buttons make presses as well: they go no further either, so that tvOS leaves them to the Gamepad API
        if (!b->key) return _pads.count && !p.key ? b : nil;
    } else if (!_backHandling && ![UIApplication.sharedApplication respondsToSelector:@selector(suspend)]) return nil;
    b->button = ButtonFor(p);
    [self readControllers];
    switch (p.key ? BKMakerRemote : [_origin makerOf:b->button time:b->began]) {
        case BKMakerRemote: [self act:b]; break;
        case BKMakerController: BKSay(@"remote: press %ld skipped (a controller made it)", (long)p.type); break;
        case BKMakerUnknown: {
            b->waiting = YES;
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kBKPressWait * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
                if (!b->waiting) return;
                b->waiting = NO;
                [self readControllers];
                if ([self->_origin makerOfWaiting:b->button began:b->began] == BKMakerController) { BKSay(@"remote: press %ld skipped (a controller made it)", (long)b->button); return; }
                [self act:b];
                if (b->over) [self release:b];
            });
        }
    }
    return b;
}

/// The remote's press does what it is for.
- (void)act:(BKPress *)b {
    if (b->key) { b->told = YES; [self key:@"keydown" key:b->key repeat:NO]; [self startRepeat:b->key]; return; }
    if (_backHandling) { BKSay(@"remote: Menu -> app.back"); [self send:@"app.back" data:@{}]; return; }
    // Left to UIKit, the press never reaches the system with WebKit's view in front, so the app asks to go to the Home
    // screen itself, the way the system does for an unhandled Menu press (private, like WebKit here). Without that call
    // pressDown: leaves the press to UIKit.
    BKSay(@"remote: Menu at the title -> Home screen");
    [UIApplication.sharedApplication performSelector:@selector(suspend)];
}
- (void)release:(BKPress *)b {
    if (!b->told) return;
    b->told = NO;
    if ([b->key isEqual:_heldKey]) [self stopRepeat];
    [self key:@"keyup" key:b->key repeat:NO];
}

/// A press the game took is over: the page hears the key come up, and swipes count again.
- (void)pressUp:(UIPress *)p {
    BKPress *b = [_ours objectForKey:p];
    [_ours removeObjectForKey:p];
    if (b->waiting) b->over = YES; else [self release:b];
    [_swipe clickUpAtTime:Now()];
}

/// Every press of the remote comes here first (BKWindow): WebKit's own view, which holds the focus so controllers
/// reach the Gamepad API, would otherwise take the Select press for itself. Returns YES when nothing is left for
/// UIKit: then the event goes no further. A Menu press at the title is left to UIKit, which goes to the Home screen.
/// While the keyboard is open every new press is the keyboard's, but one the game took before it opened (Select held
/// on the name) still ends here: otherwise the game would count the clickpad as held for good, and ignore swipes.
/// The end of a press the game took must never reach UIKit, which did not see it begin and throws.
- (BOOL)takePresses:(UIPressesEvent *)event {
    BOOL all = YES;
#if DEBUG
    for (UIPress *p in event.allPresses) if (p.phase != UIPressPhaseStationary && p.phase != UIPressPhaseChanged)
        BKSay(@"press: type %ld key %ld %@", (long)p.type, (long)p.key.keyCode, p.phase == UIPressPhaseBegan ? @"down" : p.phase == UIPressPhaseEnded ? @"up" : @"cancelled");
#endif
    for (UIPress *p in event.allPresses) {
        if (p.phase == UIPressPhaseBegan) {
            [_late removeObject:p];
            if (_stopped && [self again:p]) { [_late addObject:p]; continue; }
            BKPress *b = _text.open ? nil : [self pressDown:p];
            if (!b) { all = NO; continue; }
            [_ours setObject:b forKey:p];
            [_swipe clickDown];
        } else if ([_ours objectForKey:p]) {
            if (p.phase != UIPressPhaseEnded && p.phase != UIPressPhaseCancelled) continue;
            [self pressUp:p];
        } else if ([_late containsObject:p]) {
            if (p.phase == UIPressPhaseEnded || p.phase == UIPressPhaseCancelled) [_late removeObject:p];
        } else {
            all = NO;
        }
    }
    dispatch_block_t open = _openKeyboard;
    if (open && !_ours.count) open();
    return all;
}

/// Try again is all there is on the screen, so Select is its press, whoever makes it: with the page gone, nothing else
/// hears a controller. Menu still leaves to the Home screen.
- (BOOL)again:(UIPress *)p {
    if (p.type != UIPressTypeSelect && p.type != UIPressTypePlayPause && ![KeyFor(p) isEqual:@"Enter"]) return NO;
    BKSay(@"load: Try again");
    [self forgetCrashes];
    [self startReason:@"Try again" shippedOnly:NO];
    return YES;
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
    NSTimeInterval t = Now();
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
// network monitor would say), `type <text>` (letters into the open keyboard), `pad add <remote|controller>`, `pad gone <n>`, and
// `pad <n> <a|b|x|menu|up|down|left|right> [ms]` (a GCController that is not there, which WebKit and this app take for a real one:
// n counts them from 0), `crash` (ends the page's process), and `link <url>` (as the system hands one over; `-BKLink <url>` is the one that opened the app. `simctl openurl` asks first).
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

- (void)padCommand:(NSArray<NSString *> *)w {
    static NSMutableArray<GCController *> *list;
    if (!list) { list = [NSMutableArray array]; pretended = [NSMutableSet set]; }
    BKSay(@"cmd: pad %@", [w componentsJoinedByString:@" "]);
    if (w.count < 2) return;
    NSNotificationCenter *nc = NSNotificationCenter.defaultCenter;
    if ([w[0] isEqual:@"add"]) {
        GCController *c = [w[1] isEqual:@"remote"] ? [GCController controllerWithMicroGamepad] : [GCController controllerWithExtendedGamepad];
        [list addObject:c]; [pretended addObject:c];
        return [nc postNotificationName:GCControllerDidConnectNotification object:c];
    }
    NSUInteger n = [[w[0] isEqual:@"gone"] ? w[1] : w[0] integerValue];
    if (n >= list.count) return;
    GCController *c = list[n];
    if ([w[0] isEqual:@"gone"]) return [nc postNotificationName:GCControllerDidDisconnectNotification object:c];
    void (^set)(float) = ^(float v) {
        GCExtendedGamepad *g = c.extendedGamepad; GCMicroGamepad *m = c.microGamepad;
        GCControllerDirectionPad *d = g ? g.dpad : m.dpad;
        if ([w[1] isEqual:@"a"]) [g ? g.buttonA : m.buttonA setValue:v];
        else if ([w[1] isEqual:@"b"]) [g.buttonB setValue:v];
        else if ([w[1] isEqual:@"x"]) [g ? g.buttonX : m.buttonX setValue:v];
        else if ([w[1] isEqual:@"menu"]) [g ? g.buttonMenu : m.buttonMenu setValue:v];
        else [d setValueForXAxis:[w[1] isEqual:@"left"] ? -v : [w[1] isEqual:@"right"] ? v : 0 yAxis:[w[1] isEqual:@"down"] ? -v : [w[1] isEqual:@"up"] ? v : 0];
    };
    set(1);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)((w.count > 2 ? w[2].doubleValue : 80) * NSEC_PER_MSEC)), dispatch_get_main_queue(), ^{ set(0); });
}

- (void)command:(NSString *)line {
    NSRange sp = [line rangeOfString:@" "];
    NSString *verb = sp.location == NSNotFound ? line : [line substringToIndex:sp.location];
    NSString *rest = sp.location == NSNotFound ? @"" : [line substringFromIndex:sp.location + 1];
    NSArray *w = [rest componentsSeparatedByString:@" "];
    double hold = w.count > 1 ? [w[1] doubleValue] : 80;
    if ([verb isEqual:@"js"]) return [self js:rest];
    if ([verb isEqual:@"net"]) { BKSay(@"cmd: %@", line); [_device pretendWithOnline:[rest isEqual:@"up"]]; return [self networkIs:[rest isEqual:@"up"]]; }
    if ([verb isEqual:@"pad"]) return [self padCommand:w];
    if ([verb isEqual:@"link"]) return [self openLink:[NSURL URLWithString:rest] launch:NO];
    if ([verb isEqual:@"crash"]) { BKSay(@"cmd: crash"); SEL kill = NSSelectorFromString(@"_killWebContentProcess"); if ([_web respondsToSelector:kill]) ((void (*)(id, SEL))[(id)_web methodForSelector:kill])(_web, kill); return; }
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
