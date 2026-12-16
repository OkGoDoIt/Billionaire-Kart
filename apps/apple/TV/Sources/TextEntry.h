// tvOS's own full-screen keyboard, for a text field in the game (ui.textInput, architecture 3.6.13).
#import <UIKit/UIKit.h>

@interface BKTextEntry : NSObject <UITextFieldDelegate>
@property (nonatomic, readonly) BOOL open;
/// Opens the keyboard with `value` in it. `done` is called once: with the text on Done, or nil on Menu or `close`.
/// `maxLength` counts as the page's own field counts (UTF-16 units). NO when the keyboard could not open.
- (BOOL)openIn:(UIView *)host title:(NSString *)title value:(NSString *)value maxLength:(NSUInteger)max done:(void (^)(NSString *text))done;
/// Puts the keyboard away as Menu does.
- (void)close;
/// Whoever asked is gone: `done` is never called.
- (void)forget;
#if DEBUG
- (void)insertText:(NSString *)text;   // letter by letter, under the same rule as the keyboard's own (the driver's `type`)
#endif
@end
