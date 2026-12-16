// Billionaire Kart for Apple TV. PERSONAL SIDELOAD ONLY: this app loads the system's private WebKit at run time
// (the tvOS SDK has none), which the App Store does not allow. Never archive it, never upload it to App Store Connect
// or TestFlight, never add it to a CI upload lane. It is for the owner's own Apple TV, installed from Xcode.
// The game itself is the same web game the iPhone app runs; everything is in GameController.m.
#import <UIKit/UIKit.h>
#import "GameController.h"
#import "Log.h"

@interface BKAppDelegate : UIResponder <UIApplicationDelegate>
@end
@implementation BKAppDelegate
- (UISceneConfiguration *)application:(UIApplication *)app configurationForConnectingSceneSession:(UISceneSession *)session
                              options:(UISceneConnectionOptions *)options {
    UISceneConfiguration *c = [[UISceneConfiguration alloc] initWithName:@"Default" sessionRole:session.role];
    c.delegateClass = NSClassFromString(@"BKSceneDelegate");
    return c;
}
/// tvOS ends the app when somebody else becomes the Apple TV's user: what is still on its way to the disk goes now.
- (void)applicationWillTerminate:(UIApplication *)app {
    BKSay(@"app: ending");
    for (UIWindowScene *scene in app.connectedScenes) if ([scene isKindOfClass:UIWindowScene.class])
        [(BKGameController *)scene.windows.firstObject.rootViewController lifecycleIsPause:YES reason:@"background"];
}
@end

/// The window hands every remote press to the game before any view sees it.
@interface BKWindow : UIWindow
@end
@implementation BKWindow
- (void)sendEvent:(UIEvent *)event {
    if (event.type == UIEventTypePresses && [(BKGameController *)self.rootViewController takePresses:(UIPressesEvent *)event]) return;
#if DEBUG
    if (event.type == UIEventTypeTouches) for (UITouch *t in event.allTouches) if (t.phase == UITouchPhaseBegan || t.phase == UITouchPhaseEnded || t.phase == UITouchPhaseCancelled) {
        CGPoint p = [t locationInView:nil];
        BKSay(@"touch: type %ld phase %ld at %.0f,%.0f in %@", (long)t.type, (long)t.phase, p.x, p.y, NSStringFromClass(t.view.class));
    }
#endif
    [super sendEvent:event];
}
@end

/// One window, one game. Forwards the scene lifecycle to the page (3.6.0): inactive and background pause a race.
@interface BKSceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end
@implementation BKSceneDelegate {
    BKGameController *_game;
    NSDate *_backgroundedAt;
}
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    _game = [BKGameController new];
    self.window = [[BKWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.backgroundColor = UIColor.blackColor;
    self.window.rootViewController = _game;
    if (options.URLContexts.count) [_game openLink:options.URLContexts.anyObject.URL launch:YES];
    [self.window makeKeyAndVisible];
}
- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)contexts { [_game openLink:contexts.anyObject.URL launch:NO]; }
- (void)sceneDidDisconnect:(UIScene *)scene { BKSay(@"scene: disconnected"); }
- (void)sceneWillResignActive:(UIScene *)scene { BKSay(@"scene: will resign active"); [_game lifecycleIsPause:YES reason:@"inactive"]; }
- (void)sceneDidEnterBackground:(UIScene *)scene {
    BKSay(@"scene: in the background");
    _backgroundedAt = [NSDate date];
    [_game lifecycleIsPause:YES reason:@"background"];
}
- (void)sceneWillEnterForeground:(UIScene *)scene {
    NSTimeInterval away = _backgroundedAt ? -[_backgroundedAt timeIntervalSinceNow] : 0;
    _backgroundedAt = nil;
    BKSay(@"scene: coming to the foreground (away %.0f s)", away);
    [_game lifecycleIsPause:NO reason:@"background"];
    [_game cameToForegroundAfter:away];
}
- (void)sceneDidBecomeActive:(UIScene *)scene { BKSay(@"scene: active"); [_game lifecycleIsPause:NO reason:@"inactive"]; }
@end

int main(int argc, char *argv[]) {
    @autoreleasepool { return UIApplicationMain(argc, argv, nil, NSStringFromClass(BKAppDelegate.class)); }
}
