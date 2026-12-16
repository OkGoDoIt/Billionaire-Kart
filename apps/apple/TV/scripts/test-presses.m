// Checks the rules in Sources/PressOrigin.h on the Mac. From this folder's parent:
//   clang -fobjc-arc -Wall -framework Foundation -ISources scripts/test-presses.m Sources/PressOrigin.m -o build/test-presses && build/test-presses
#import "PressOrigin.h"

static int fails;
static void check(const char *what, BKMaker got, BKMaker want) {
    static const char *names[] = { "the remote", "a controller", "not known yet" };
    if (got != want) fails++;
    printf("%s %s: %s\n", got == want ? "ok  " : "FAIL", what, names[got]);
}

int main(void) {
    @autoreleasepool {
        const NSUInteger A = 1u << BKButtonSelect, LEFT = 1u << BKButtonLeft, X = 1u << BKButtonPlayPause;
        NSObject *one = [NSObject new], *two = [NSObject new];
        BKPressOrigin *o = [BKPressOrigin new];
        check("a click with no controller connected", [o makerOf:BKButtonSelect time:10], BKMakerRemote);
        o.controllers = 2;
        check("a click with controllers resting: wait", [o makerOf:BKButtonSelect time:20], BKMakerUnknown);
        check("  and nothing came", [o makerOfWaiting:BKButtonSelect began:20], BKMakerRemote);
        [o controller:one down:A time:30];
        check("A, then its press", [o makerOf:BKButtonSelect time:30.01], BKMakerController);
        [o controller:one down:0 time:30.1];
        check("a press, then its A", [o makerOf:BKButtonSelect time:40], BKMakerUnknown);
        [o controller:two down:A time:40.03];
        check("  and A came", [o makerOfWaiting:BKButtonSelect began:40], BKMakerController);
        check("the remote's click while somebody has held A for a second: wait", [o makerOf:BKButtonSelect time:41], BKMakerUnknown);
        check("  and it is the remote's", [o makerOfWaiting:BKButtonSelect began:41], BKMakerRemote);
        [o controller:two down:A | LEFT time:50];
        check("another press of a stick that is held", [o makerOf:BKButtonLeft time:55], BKMakerController);
        check("the remote's Right meanwhile", [o makerOfWaiting:BKButtonRight began:55], BKMakerRemote);
        [o controllerGone:two];
        check("Left after that controller is gone", [o makerOfWaiting:BKButtonLeft began:56], BKMakerRemote);
        [o controller:one down:X time:60]; [o controller:one down:0 time:60.02];
        check("a quick X, let go before its press (which looks like Play/Pause)", [o makerOf:BKButtonPlayPause time:60.04], BKMakerController);
        check("the remote's Select at that moment", [o makerOfWaiting:BKButtonSelect began:60.04], BKMakerRemote);
    }
    printf(fails ? "%d FAILED\n" : "all ok\n", fails);
    return fails ? 1 : 0;
}
