// The native copy of the game's save (bridge contract 3.6.1), shared by the live and the bundled copy of the game.
// A dumb string store with compare-and-set; the app never reads the values.
//
// Where it lives on an Apple TV, which keeps almost nothing an app writes:
// - The main save and every other key that is not a ghost: in the app's user defaults, the only local storage tvOS
//   promises not to purge (Apple documents 500 KB for it). These keys share a budget of 400 KB of values,
//   stored as UTF-8 data so that the file is no larger than the count.
// - Time-trial ghosts (keys containing ":ghost:"): one file each in Library/Caches/save/, which tvOS may empty while
//   the app is not running when the device is short of space. A lost ghost costs a replay, never a record: the best
//   times are in the main save, and the page writes a ghost back from its own copy when it still has one.
// - All keys together: at most 256 keys and 20 MB (architecture 3.4; a ghost takes one key per track and
//   engine class). A write that would pass a limit is dropped.
#import <Foundation/Foundation.h>

@interface BKSaveEntry : NSObject
@property (nonatomic, readonly) long long at;
@property (nonatomic, readonly, copy) NSString *v;
@end

typedef NS_ENUM(NSInteger, BKSetResult) {
    BKSetWritten,
    BKSetConflict,    // refused: `*mine` is the app's own value, sent back as store.changed {source:'conflict'}
    BKSetInvalid,     // bad key, stamp, or value
    BKSetOverLimit,   // would pass 256 keys, 20 MB, or the 400 KB kept in user defaults
};

@interface BKSaveStore : NSObject
+ (BOOL)isValidKey:(NSString *)key;
+ (BOOL)isGhostKey:(NSString *)key;
- (instancetype)initWithDefaults:(NSUserDefaults *)defaults ghostFolder:(NSURL *)folder;
/// Compare-and-set (3.6.1, amendment 1): written when `base` equals the stored stamp, or when the key is absent
/// (whatever `base` says).
- (BKSetResult)setKey:(NSString *)key value:(NSString *)value at:(long long)at base:(long long)base
             conflict:(BKSaveEntry **)mine why:(NSString **)why;
/// {"<key>": {"v": "...", "at": <ms>}} for BKShell.save.
- (NSDictionary *)snapshot;
/// Waits for queued ghost files and pushes user defaults to disk (before the app is suspended).
- (void)flush;
@end
