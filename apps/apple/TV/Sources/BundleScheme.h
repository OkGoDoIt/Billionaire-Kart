// Serves the bundled copy of the game (the app's Game folder) at bkapp://game/, with the iPhone shell's rules
// (architecture 5.1, apps/apple/Shared/BundleSchemeHandler.swift): `/` and any path ending `/` serve that folder's
// index.html; `..` is refused; a missing file is an HTTP 404 response; every response has Content-Type,
// Content-Length, and Cache-Control: no-cache; `Range: bytes=` gets 206. A task WebKit has stopped is never answered.
#import <Foundation/Foundation.h>

@class BKGameVersions;
@interface BKBundleScheme : NSObject
- (instancetype)initWithRoot:(NSURL *)root versions:(BKGameVersions *)versions;
@end
