#import "Log.h"
#import <os/log.h>

void BKSay(NSString *format, ...) {
    static CFAbsoluteTime start;
    static os_log_t log;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        start = CFAbsoluteTimeGetCurrent();
        log = os_log_create("com.okgodoit.billionairekart.tv", "shell");
    });
    va_list ap;
    va_start(ap, format);
    NSString *text = [[NSString alloc] initWithFormat:format arguments:ap];
    va_end(ap);
    long ms = (long)((CFAbsoluteTimeGetCurrent() - start) * 1000);
    printf("BK: [+%ldms] %s\n", ms, text.UTF8String);
    fflush(stdout);
    os_log(log, "%{public}@", text);
}
