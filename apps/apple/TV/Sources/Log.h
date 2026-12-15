// One log line per event, prefixed "BK:", to stdout (read with `simctl launch --stdout=<file>`) and the unified log
// (subsystem com.okgodoit.billionairekart.tv), as the iPhone shell does. Never log save contents.
#import <Foundation/Foundation.h>

void BKSay(NSString *format, ...) NS_FORMAT_FUNCTION(1, 2);
