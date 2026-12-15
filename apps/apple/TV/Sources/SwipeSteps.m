#import "SwipeSteps.h"

// Distances are points: 1920 across the surface, either way.
static const double kFirst = 320;                  // travel before a swipe's first step: a sixth of the surface
static const double kNext = 300;                   // and before each step after it, counted once the gap is over
static const NSTimeInterval kGapAfterFirst = 0.3;  // a flick is over by then
static const NSTimeInterval kGap = 0.14;           // between the steps of a long drag
static const double kFlick = 140;                  // a short flick: this far,
static const NSTimeInterval kFlickTime = 0.2;      // within this time
static const NSTimeInterval kAfterClick = 0.15;    // the finger rolls as the clickpad comes up

@implementation BKSwipeSteps {
    BOOL _moving, _clicked;       // a finger is moving; the clickpad was used during this movement
    int _clicksDown;
    CGPoint _from;                // where the travel to the next step counts from
    NSTimeInterval _began, _quietUntil;
    NSInteger _steps;
}

- (void)beginAt:(CGPoint)p time:(NSTimeInterval)t {
    _moving = YES;
    _clicked = _clicksDown > 0 || t < _quietUntil;
    _steps = 0;
    _from = p;
    _began = t;
}

- (BKStep)moveTo:(CGPoint)p time:(NSTimeInterval)t {
    if (!_moving) return BKStepNone;
    if (_clicksDown > 0 || t < _quietUntil) { _from = p; return BKStepNone; }
    BKStep s = [self stepTo:p travel:_steps ? kNext : kFirst];
    if (s == BKStepNone) return s;
    _from = p;
    _quietUntil = t + (_steps++ ? kGap : kGapAfterFirst);
    return s;
}

- (BKStep)endAt:(CGPoint)p time:(NSTimeInterval)t {
    BKStep s = [self moveTo:p time:t];
    if (s == BKStepNone && _moving && !_steps && !_clicked && t - _began <= kFlickTime) s = [self stepTo:p travel:kFlick];
    [self cancel];
    return s;
}

- (void)cancel { _moving = NO; }

- (void)clickDown { _clicksDown++; _clicked = YES; }

- (void)clickUpAtTime:(NSTimeInterval)t {
    if (_clicksDown > 0) _clicksDown--;
    _quietUntil = MAX(_quietUntil, t + kAfterClick);
}

/// The direction the finger has gone most since the last step, once it has gone far enough.
- (BKStep)stepTo:(CGPoint)p travel:(double)travel {
    double dx = p.x - _from.x, dy = p.y - _from.y;
    if (MAX(fabs(dx), fabs(dy)) < travel) return BKStepNone;
    return fabs(dx) >= fabs(dy) ? (dx > 0 ? BKStepRight : BKStepLeft) : (dy > 0 ? BKStepDown : BKStepUp);
}
@end
