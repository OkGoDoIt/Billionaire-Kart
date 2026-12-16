#import "SaveStore.h"
#import "Log.h"

static const NSUInteger kMaxKeys = 256;
static const NSUInteger kMaxBytes = 20 * 1024 * 1024;
static const NSUInteger kMaxKeptBytes = 400 * 1024;   // values held in user defaults, as UTF-8 data
static NSString *const kPrefix = @"save:";            // user defaults key = prefix + save key

@implementation BKSaveEntry
- (instancetype)initWithAt:(long long)at v:(NSString *)v { if ((self = [super init])) { _at = at; _v = [v copy]; } return self; }
@end

@implementation BKSaveStore {
    NSUserDefaults *_defaults;
    NSURL *_folder;
    NSMutableDictionary<NSString *, BKSaveEntry *> *_entries;
    dispatch_queue_t _io;
}

+ (BOOL)isValidKey:(NSString *)key {
    static NSRegularExpression *re;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ re = [NSRegularExpression regularExpressionWithPattern:@"^billionaire-kart-v2(:[A-Za-z0-9._:-]{1,120})?\\z" options:0 error:nil]; });
    return key.length && [re firstMatchInString:key options:0 range:NSMakeRange(0, key.length)] != nil;
}

+ (BOOL)isGhostKey:(NSString *)key { return [key containsString:@":ghost:"]; }

static NSString *FileName(NSString *key) { return [[key stringByReplacingOccurrencesOfString:@":" withString:@"~"] stringByAppendingString:@".json"]; }

static BKSaveEntry *Decode(id obj) {
    if (![obj isKindOfClass:NSDictionary.class]) return nil;
    id v = obj[@"v"], at = obj[@"at"];
    if ([v isKindOfClass:NSData.class]) v = [[NSString alloc] initWithData:v encoding:NSUTF8StringEncoding];   // as user defaults hold it
    if (![v isKindOfClass:NSString.class] || ![at isKindOfClass:NSNumber.class]) return nil;
    double d = [at doubleValue];
    if (!isfinite(d) || d <= 0 || d >= 9.0e15) return nil;
    return [[BKSaveEntry alloc] initWithAt:(long long)d v:v];
}

- (instancetype)initWithDefaults:(NSUserDefaults *)defaults ghostFolder:(NSURL *)folder {
    if (!(self = [super init])) return nil;
    _defaults = defaults;
    _folder = folder;
    _entries = [NSMutableDictionary dictionary];
    _io = dispatch_queue_create("com.okgodoit.billionairekart.tv.save", DISPATCH_QUEUE_SERIAL);
    [[NSFileManager defaultManager] createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:nil];
    [self load];
    return self;
}

- (void)load {
    NSDictionary *all = [_defaults dictionaryRepresentation];
    for (NSString *dk in all) {
        if (![dk hasPrefix:kPrefix]) continue;
        NSString *key = [dk substringFromIndex:kPrefix.length];
        BKSaveEntry *e = Decode(all[dk]);
        if ([BKSaveStore isValidKey:key] && ![BKSaveStore isGhostKey:key] && e) _entries[key] = e;
    }
    NSArray *names = [[[NSFileManager defaultManager] contentsOfDirectoryAtPath:_folder.path error:nil] sortedArrayUsingSelector:@selector(compare:)];
    for (NSString *name in names) {
        if (![name hasSuffix:@".json"] || [name hasPrefix:@"."] || _entries.count >= kMaxKeys) continue;
        NSString *key = [[name substringToIndex:name.length - 5] stringByReplacingOccurrencesOfString:@"~" withString:@":"];
        if (![BKSaveStore isValidKey:key] || ![BKSaveStore isGhostKey:key]) continue;
        NSData *data = [NSData dataWithContentsOfURL:[_folder URLByAppendingPathComponent:name]];
        BKSaveEntry *e = data ? Decode([NSJSONSerialization JSONObjectWithData:data options:0 error:nil]) : nil;
        if (e) _entries[key] = e; else BKSay(@"save: %@ does not parse; treated as absent", name);
    }
    BKSay(@"save: loaded %lu keys (%lu bytes kept, %lu in ghosts)", (unsigned long)_entries.count,
          (unsigned long)[self bytesKept:YES], (unsigned long)[self bytesKept:NO]);
}

/// Bytes of values in user defaults (kept = YES) or in ghost files (NO).
- (NSUInteger)bytesKept:(BOOL)kept {
    NSUInteger n = 0;
    for (NSString *k in _entries) if ([BKSaveStore isGhostKey:k] != kept) n += [_entries[k].v lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
    return n;
}

- (BKSetResult)setKey:(NSString *)key value:(NSString *)value at:(long long)at base:(long long)base
             conflict:(BKSaveEntry **)mine why:(NSString **)why {
    if (![BKSaveStore isValidKey:key]) { if (why) *why = @"key"; return BKSetInvalid; }
    if (at <= 0 || base < 0) { if (why) *why = @"stamp"; return BKSetInvalid; }
    NSData *utf8 = [value dataUsingEncoding:NSUTF8StringEncoding];
    if (!utf8) { if (why) *why = @"value (not valid Unicode)"; return BKSetInvalid; }
    BKSaveEntry *old = _entries[key];
    if (old && old.at != base) { if (mine) *mine = old; return BKSetConflict; }
    BOOL ghost = [BKSaveStore isGhostKey:key];
    NSUInteger size = utf8.length, oldSize = [old.v lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
    if (!old && _entries.count >= kMaxKeys) { if (why) *why = @"256 keys"; return BKSetOverLimit; }
    if ([self bytesKept:YES] + [self bytesKept:NO] - oldSize + size > kMaxBytes) { if (why) *why = @"20 MB"; return BKSetOverLimit; }
    if (!ghost && [self bytesKept:YES] - oldSize + size > kMaxKeptBytes) { if (why) *why = @"400 KB kept"; return BKSetOverLimit; }
    BKSaveEntry *e = [[BKSaveEntry alloc] initWithAt:at v:value];
    _entries[key] = e;
    if (!ghost) {
        // data, not a string: a property list stores a string with any accented letter as UTF-16, twice the size counted here
        [_defaults setObject:@{ @"at": @(at), @"v": utf8 } forKey:[kPrefix stringByAppendingString:key]];
    } else {
        NSData *data = [NSJSONSerialization dataWithJSONObject:@{ @"at": @(at), @"v": value } options:NSJSONWritingSortedKeys error:nil];
        NSURL *file = [_folder URLByAppendingPathComponent:FileName(key)];
        dispatch_async(_io, ^{
            NSError *err;
            if (![data writeToURL:file options:NSDataWritingAtomic error:&err]) BKSay(@"save: write of %@ failed (%@)", file.lastPathComponent, err.localizedDescription);
        });
    }
    return BKSetWritten;
}

- (NSDictionary *)snapshot {
    NSMutableDictionary *out = [NSMutableDictionary dictionary];
    for (NSString *k in _entries) out[k] = @{ @"v": _entries[k].v, @"at": @(_entries[k].at) };
    return out;
}

- (void)flush {
    dispatch_sync(_io, ^{});
    [_defaults synchronize];
}
@end
