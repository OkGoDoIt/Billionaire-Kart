// Checks the rules in Sources/SwipeSteps.h on the Mac, with made-up finger movements. From this folder:
//   clang -fobjc-arc -Wall -framework Foundation -framework CoreGraphics -ISources scripts/test-swipes.m Sources/SwipeSteps.m -o build/test-swipes && build/test-swipes
#import "SwipeSteps.h"

static int fails;
static void check(NSString *what, NSString *got, NSString *want) {
    BOOL ok = [got isEqual:want];
    if (!ok) fails++;
    printf("%s %s: %s%s\n", ok ? "ok  " : "FAIL", what.UTF8String, got.length ? got.UTF8String : "no step", ok ? "" : [@", not " stringByAppendingString:want].UTF8String);
}
static NSString *Letter(BKStep s) { return s == BKStepNone ? @"" : @[ @"U", @"D", @"L", @"R" ][s - 1]; }

static double now = 100;
static CGPoint at;
/// The finger goes from where it is to `x, y` in `seconds`, seen 60 times a second.
static NSString *go(BKSwipeSteps *s, double x, double y, double seconds) {
    NSMutableString *out = [NSMutableString string];
    int n = MAX(1, (int)round(seconds * 60));
    CGPoint from = at;
    for (int i = 1; i <= n; i++) {
        now += seconds / n;
        at = CGPointMake(from.x + (x - from.x) * i / n, from.y + (y - from.y) * i / n);
        [out appendString:Letter([s moveTo:at time:now])];
    }
    return out;
}
static BKSwipeSteps *touch(void) { at = CGPointZero; now += 1; BKSwipeSteps *s = [BKSwipeSteps new]; [s beginAt:at time:now]; return s; }
static NSString *lift(BKSwipeSteps *s) { return Letter([s endAt:at time:now]); }

int main(void) {
    @autoreleasepool {
        NSString *a, *b;
        BKSwipeSteps *s = touch(); a = go(s, 900, 80, 0.15); check(@"a hard flick right", [a stringByAppendingString:lift(s)], @"R");
        s = touch(); a = go(s, -30, -700, 0.25); check(@"a flick up", [a stringByAppendingString:lift(s)], @"U");
        s = touch(); a = go(s, 20, 120, 0.1); check(@"a short quick flick down", [a stringByAppendingString:lift(s)], @"D");
        s = touch(); a = go(s, 900, 0, 0.15); b = go(s, 905, 4, 2); check(@"a flick, then the finger rests", [NSString stringWithFormat:@"%@%@%@", a, b, lift(s)], @"R");
        s = touch(); a = go(s, 60, 30, 0.1); check(@"a tap that slides a little", [a stringByAppendingString:lift(s)], @"");
        s = touch(); a = go(s, 150, 0, 1.5); check(@"a finger that settles slowly", [a stringByAppendingString:lift(s)], @"");
        s = touch(); a = go(s, 1800, 0, 2); check(@"a long drag across the surface in 2 s", [a stringByAppendingString:lift(s)], @"RRRRR");
        s = touch(); a = go(s, 500, 0, 0.2); b = go(s, 500, 800, 0.9); check(@"right, then down without lifting", [NSString stringWithFormat:@"%@%@%@", a, b, lift(s)], @"RDD");
        s = touch(); [s clickDown]; a = go(s, 120, 40, 0.1); [s clickUpAtTime:now]; b = go(s, 260, 60, 0.12); check(@"a click whose finger rolls", [NSString stringWithFormat:@"%@%@%@", a, b, lift(s)], @"");
        s = touch(); a = go(s, 100, 0, 0.05); [s clickDown]; b = go(s, 700, 0, 0.3); [s clickUpAtTime:now]; check(@"a click in the middle of a movement", [NSString stringWithFormat:@"%@%@%@", a, b, lift(s)], @"");
        at = CGPointZero; now += 1; s = [BKSwipeSteps new]; [s clickDown]; [s beginAt:at time:now]; a = go(s, 600, 0, 0.8); [s clickUpAtTime:now]; check(@"an edge held down while the finger moves", [a stringByAppendingString:lift(s)], @"");
        s = touch(); [s clickDown]; go(s, 30, 0, 0.1); [s clickUpAtTime:now]; go(s, 35, 0, 0.5); a = go(s, 700, 0, 0.2); check(@"a click, then a flick without lifting", [a stringByAppendingString:lift(s)], @"R");
        s = touch(); go(s, 100, 0, 0.05); [s cancel]; a = go(s, 900, 0, 0.3); check(@"nothing after cancel (a race began)", [a stringByAppendingString:lift(s)], @"");
    }
    printf(fails ? "%d FAILED\n" : "all ok\n", fails);
    return fails ? 1 : 0;
}
