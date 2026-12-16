#import "PressOrigin.h"

const NSTimeInterval kBKPressWait = 0.06;              // a controller's button that comes after its press
static const NSTimeInterval kBefore = 0.15;            // one that came before it

@implementation BKPressOrigin {
    NSMapTable<id<NSObject>, NSNumber *> *_down;       // what each controller holds now
    NSTimeInterval _last[BKButtonCount];               // when any controller last pressed this
}

- (instancetype)init {
    if (!(self = [super init])) return nil;
    _down = [NSMapTable mapTableWithKeyOptions:NSPointerFunctionsStrongMemory | NSPointerFunctionsObjectPointerPersonality valueOptions:NSPointerFunctionsStrongMemory];
    for (int i = 0; i < BKButtonCount; i++) _last[i] = -1e9;
    return self;
}

- (void)controller:(id<NSObject>)c down:(NSUInteger)down time:(NSTimeInterval)t {
    NSUInteger fresh = down & ~[_down objectForKey:c].unsignedIntegerValue;
    for (int i = 0; i < BKButtonCount; i++) if (fresh & (1u << i)) _last[i] = t;
    [_down setObject:@(down) forKey:c];
}
- (void)controllerGone:(id<NSObject>)c { [_down removeObjectForKey:c]; }

/// A stick or D-pad that is held keeps making presses of its own, so a held direction is a controller's. A held button
/// is not: somebody who holds A to accelerate must not swallow the remote's Select.
- (BOOL)holds:(BKButton)b {
    if (b > BKButtonRight) return NO;
    for (id c in _down) if ([_down objectForKey:c].unsignedIntegerValue & (1u << b)) return YES;
    return NO;
}

- (BKMaker)makerOf:(BKButton)b time:(NSTimeInterval)t {
    if (!_controllers) return BKMakerRemote;
    return [self holds:b] || t - _last[b] <= kBefore ? BKMakerController : BKMakerUnknown;
}
- (BKMaker)makerOfWaiting:(BKButton)b began:(NSTimeInterval)began {
    return [self holds:b] || _last[b] >= began - kBefore ? BKMakerController : BKMakerRemote;
}
@end
