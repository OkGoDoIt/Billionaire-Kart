// When a finger moving on the Siri Remote's touch surface moves the menu focus. No UIKit here: the pan recognizer in
// GameController.m says where the finger is, and this says which steps that makes (scripts/test-swipes.m checks it).
// - One flick is one step, however far it goes.
// - A finger that keeps travelling makes more steps, at a calm rate; one that rests makes none.
// - A click never makes a step: while the clickpad is down, and for a moment after, the finger's travel is dropped.
#import <Foundation/Foundation.h>

typedef NS_ENUM(NSInteger, BKStep) { BKStepNone, BKStepUp, BKStepDown, BKStepLeft, BKStepRight };

@interface BKSwipeSteps : NSObject
/// A finger starts to move, at the point all later points count from. Points are the recognizer's: a finger that
/// crosses the whole surface travels about 1920 by 1080. Times are seconds on one clock.
- (void)beginAt:(CGPoint)p time:(NSTimeInterval)t;
- (BKStep)moveTo:(CGPoint)p time:(NSTimeInterval)t;
/// The finger lifts: a flick too short for a step of its own still makes one if it was quick.
- (BKStep)endAt:(CGPoint)p time:(NSTimeInterval)t;
/// The finger is gone, or the game has no use for it: nothing more until the next beginAt.
- (void)cancel;
/// The clickpad went down, or came up.
- (void)clickDown;
- (void)clickUpAtTime:(NSTimeInterval)t;
@end
