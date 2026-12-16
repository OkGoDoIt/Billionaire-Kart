#import "BundleScheme.h"
#import "WebKitRuntime.h"
#import "Log.h"
#import "BillionaireKart-Swift.h"

@implementation BKBundleScheme {
    NSString *_root;
    BKGameVersions *_versions;
    NSMutableSet<NSValue *> *_live;   // tasks WebKit has not stopped
    dispatch_queue_t _queue;
}

- (instancetype)initWithRoot:(NSURL *)root versions:(BKGameVersions *)versions {
    if ((self = [super init])) {
        _versions = versions;
        _root = root.URLByStandardizingPath.path;
        _live = [NSMutableSet set];
        _queue = dispatch_queue_create("com.okgodoit.billionairekart.tv.bundle", DISPATCH_QUEUE_CONCURRENT);
    }
    return self;
}

static NSString *Mime(NSString *path) {
    static NSDictionary *m;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        m = @{ @"html": @"text/html; charset=utf-8", @"htm": @"text/html; charset=utf-8",
               @"js": @"text/javascript; charset=utf-8", @"mjs": @"text/javascript; charset=utf-8",
               @"css": @"text/css; charset=utf-8", @"json": @"application/json", @"webmanifest": @"application/manifest+json",
               @"webp": @"image/webp", @"png": @"image/png", @"jpg": @"image/jpeg", @"jpeg": @"image/jpeg", @"gif": @"image/gif",
               @"svg": @"image/svg+xml", @"ico": @"image/x-icon", @"mp3": @"audio/mpeg", @"ogg": @"audio/ogg",
               @"wav": @"audio/wav", @"m4a": @"audio/mp4", @"woff2": @"font/woff2", @"woff": @"font/woff",
               @"txt": @"text/plain; charset=utf-8", @"wasm": @"application/wasm" };
    });
    return m[path.pathExtension.lowercaseString] ?: @"application/octet-stream";
}

/// The file for a request URL, or nil when it is not on bkapp://game or tries to leave the folder.
- (NSString *)fileFor:(NSURL *)url {
    if (![url.scheme.lowercaseString isEqual:@"bkapp"] || ![url.host.lowercaseString isEqual:@"game"]) return nil;
    NSString *path = url.path ?: @"";   // percent-decoded
    if (!path.length || url.hasDirectoryPath) path = [([path hasSuffix:@"/"] ? path : [path stringByAppendingString:@"/"]) stringByAppendingString:@"index.html"];
    NSMutableArray *parts = [NSMutableArray array];
    for (NSString *p in [path componentsSeparatedByString:@"/"]) {
        if (!p.length) continue;
        if ([p isEqual:@".."] || [p isEqual:@"."]) return nil;
        [parts addObject:p];
    }
    if (_versions.running.downloaded) return [_versions downloadedFile:[parts componentsJoinedByString:@"/"]].path;   // a downloaded version answers from its own list
    NSString *file = [[_root stringByAppendingPathComponent:[parts componentsJoinedByString:@"/"]] stringByStandardizingPath];
    return [file hasPrefix:[_root stringByAppendingString:@"/"]] ? file : nil;
}

/// One `bytes=a-b`, `bytes=a-`, or `bytes=-n` range. NO when the header is not a single byte range (whole file).
/// *lo > *hi when the range cannot be satisfied.
static BOOL ParseRange(NSString *header, long long total, long long *lo, long long *hi) {
    NSString *h = [header stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet].lowercaseString;
    if (![h hasPrefix:@"bytes="] || [h containsString:@","]) return NO;
    NSArray *ends = [[h substringFromIndex:6] componentsSeparatedByString:@"-"];
    if (ends.count != 2) return NO;
    NSString *a = ends[0], *b = ends[1];
    if (!a.length) {
        long long n = b.longLongValue;
        if (n <= 0) return NO;
        *lo = MAX(0, total - n); *hi = total - 1;
        return YES;
    }
    *lo = a.longLongValue;
    if (*lo >= total) { *lo = 1; *hi = 0; return YES; }
    *hi = b.length ? MIN(b.longLongValue, total - 1) : total - 1;
    return YES;
}

- (void)webView:(id)webView startURLSchemeTask:(id<BKWK>)task {
    NSValue *tid = [NSValue valueWithNonretainedObject:task];
    [_live addObject:tid];
    NSURL *url = [task request].URL;
    NSString *range = [[task request] valueForHTTPHeaderField:@"Range"];
    dispatch_async(_queue, ^{
        NSInteger status = 200;
        NSMutableDictionary *headers = [@{ @"Cache-Control": @"no-cache" } mutableCopy];
        NSData *body = nil;
        NSString *file = url ? [self fileFor:url] : nil;
        BOOL dir = NO;
        if (!file || ![[NSFileManager defaultManager] fileExistsAtPath:file isDirectory:&dir] || dir) {
            BKSay(@"bundle: 404 %@", url.path);
            status = 404; body = [@"Not found" dataUsingEncoding:NSUTF8StringEncoding];
            headers[@"Content-Type"] = @"text/plain; charset=utf-8";
        } else {
            // by the name asked for: a downloaded file is stored under its hash
            headers[@"Content-Type"] = Mime(!url.path.length || url.hasDirectoryPath ? @"index.html" : url.path);
            headers[@"Accept-Ranges"] = @"bytes";
            long long total = [[[NSFileManager defaultManager] attributesOfItemAtPath:file error:nil] fileSize], lo = 0, hi = 0;
            if (range && ParseRange(range, total, &lo, &hi)) {
                NSFileHandle *fh = lo <= hi ? [NSFileHandle fileHandleForReadingAtPath:file] : nil;
                if (!fh) {
                    status = 416; body = [NSData data];
                    headers[@"Content-Range"] = [NSString stringWithFormat:@"bytes */%lld", total];
                } else {
                    [fh seekToFileOffset:(unsigned long long)lo];
                    body = [fh readDataOfLength:(NSUInteger)(hi - lo + 1)];
                    [fh closeFile];
                    status = 206;
                    headers[@"Content-Range"] = [NSString stringWithFormat:@"bytes %lld-%lld/%lld", lo, lo + (long long)body.length - 1, total];
                }
            } else {
                body = [NSData dataWithContentsOfFile:file options:NSDataReadingMappedIfSafe error:nil] ?: [NSData data];
            }
        }
        headers[@"Content-Length"] = [NSString stringWithFormat:@"%lu", (unsigned long)body.length];
        dispatch_async(dispatch_get_main_queue(), ^{
            if (![self->_live containsObject:tid]) return;   // stopped by WebKit
            [self->_live removeObject:tid];
            NSHTTPURLResponse *r = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:status HTTPVersion:@"HTTP/1.1" headerFields:headers];
            [task didReceiveResponse:r];
            if (body.length) [task didReceiveData:body];
            [task didFinish];
        });
    });
}

- (void)webView:(id)webView stopURLSchemeTask:(id)task {
    [_live removeObject:[NSValue valueWithNonretainedObject:task]];
}
@end
