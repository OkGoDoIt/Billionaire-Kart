// The one screen of the Apple TV app: a full-screen web view running the game, the bridge (architecture 3), live and
// bundled loading (5.2), the save (3.6.1), and Siri Remote presses turned into the keys the game reads on a TV.
#import <UIKit/UIKit.h>

@interface BKGameController : UIViewController
/// Scene lifecycle (3.6.0): the page hears app.pause / app.resume with this reason.
- (void)lifecycleIsPause:(BOOL)pause reason:(NSString *)reason;
/// Back in the foreground after `away` seconds: the crash limit starts over, and a bundled page may check the live copy.
- (void)cameToForegroundAfter:(NSTimeInterval)away;
/// A press event, before any view sees it (BKWindow). YES: the game took every press in it.
- (BOOL)takePresses:(UIPressesEvent *)event;
@end
