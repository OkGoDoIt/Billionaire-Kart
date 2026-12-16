#import "ThumbSteer.h"

static const double kFull = 0.7;    // this far from where it came down is full lock: a bit over a third of the surface
static const double kRest = 0.1;    // and this far is a thumb that only rests

@implementation BKThumbSteer { BOOL _down; double _from; }

- (double)thumbAt:(double)x y:(double)y {
    if (x == 0 && y == 0) { _down = NO; return 0; }
    if (!_down) { _down = YES; _from = x; }
    if (x - _from > kFull) _from = x - kFull;
    if (x - _from < -kFull) _from = x + kFull;
    double d = x - _from, far = (fabs(d) - kRest) / (kFull - kRest);
    if (far <= 0) return 0;
    return copysign(pow(MIN(far, 1), 1.3), d);   // gentle near the middle, as a controller's stick is in the game
}
- (void)reset { _down = NO; }
@end
