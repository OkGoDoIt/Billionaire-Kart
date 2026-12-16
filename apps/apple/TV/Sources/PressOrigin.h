// Whose press is it? On an Apple TV a controller's button also arrives as a press, just like the remote's, and the game
// already reads controllers through the Gamepad API. A press says nothing about where it came from, so its moment does:
// a controller's button goes down within a moment of the press it makes, before it or after it, because the two take
// different ways here. No UIKit: GameController.m says what happens, and this says whose it was (scripts/test-presses.m).
#import <Foundation/Foundation.h>

/// What a press stands for, whoever made it.
typedef NS_ENUM(NSInteger, BKButton) { BKButtonUp, BKButtonDown, BKButtonLeft, BKButtonRight, BKButtonSelect, BKButtonMenu, BKButtonPlayPause, BKButtonCount };
typedef NS_ENUM(NSInteger, BKMaker) { BKMakerRemote, BKMakerController, BKMakerUnknown };

/// How long a press may wait for the controller's button that made it.
extern const NSTimeInterval kBKPressWait;

@interface BKPressOrigin : NSObject
/// How many controllers are connected (the remote is not one). With none, every press is the remote's, at once.
@property (nonatomic) NSUInteger controllers;
/// A controller's buttons now: `down` holds a bit for each BKButton. A direction counts from a light push of the stick.
/// `controller` is the same object for the same controller.
- (void)controller:(id<NSObject>)controller down:(NSUInteger)down time:(NSTimeInterval)t;
- (void)controllerGone:(id<NSObject>)controller;
/// A press has begun. Unknown: ask `makerOfWaiting:` again kBKPressWait later.
- (BKMaker)makerOf:(BKButton)button time:(NSTimeInterval)t;
/// The last word on a press that began at `began`.
- (BKMaker)makerOfWaiting:(BKButton)button began:(NSTimeInterval)began;
@end
