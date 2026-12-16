// How far a thumb sliding on the Siri Remote steers. No UIKit and no controller here: GameController.m says where the thumb
// is, and this says what that means (scripts/test-thumb.m checks it).
// - A thumb steers by how far it has slid from where it came down, so one that only rests on the remote goes straight on.
// - Sliding back to where it started is straight ahead again. Past full lock the start moves along, so turning back takes
//   hold at once, as the game's touch controls do.
// - A lifted thumb lets go of the steering.
#import <Foundation/Foundation.h>

@interface BKThumbSteer : NSObject
/// The thumb is at `x`, `y`: -1 to 1 across the touch surface, and exactly 0, 0 when nobody touches it. Returns the steering, -1 (left) to 1.
- (double)thumbAt:(double)x y:(double)y;
- (void)reset;
@end
