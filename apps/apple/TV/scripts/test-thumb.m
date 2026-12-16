// Checks the rules in Sources/ThumbSteer.h on the Mac. From this folder's parent:
//   clang -fobjc-arc -Wall -framework Foundation -ISources scripts/test-thumb.m Sources/ThumbSteer.m -o build/test-thumb && build/test-thumb
#import "ThumbSteer.h"

static int fails;
static void check(const char *what, BOOL ok, double got) { if (!ok) fails++; printf("%s %s: %.2f\n", ok ? "ok  " : "FAIL", what, got); }

int main(void) {
    @autoreleasepool {
        BKThumbSteer *t = [BKThumbSteer new];
        double v = [t thumbAt:0.6 y:0.2]; check("a thumb that comes down on the right steers nowhere", v == 0, v);
        v = [t thumbAt:0.55 y:0.2]; check("and one that settles", v == 0, v);
        v = [t thumbAt:0.3 y:0.2]; check("a short slide left steers gently", v < -0.1 && v > -0.4, v);
        v = [t thumbAt:-0.3 y:0.2]; check("a long one is full lock", v == -1, v);
        v = [t thumbAt:-0.9 y:0.2]; check("further is still full lock", v == -1, v);
        double back = [t thumbAt:-0.6 y:0.2]; check("and the way back takes hold at once", back > -0.6 && back < 0, back);
        v = [t thumbAt:0 y:0]; check("a lifted thumb lets go", v == 0, v);
        v = [t thumbAt:-0.8 y:0]; check("the next touch starts anew", v == 0, v);
        v = [t thumbAt:-0.45 y:0.5]; check("a slide right, and up, steers right", v > 0.2 && v < 0.6, v);
    }
    printf(fails ? "%d FAILED\n" : "all ok\n", fails);
    return fails ? 1 : 0;
}
