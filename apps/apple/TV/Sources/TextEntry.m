#import "TextEntry.h"

@implementation BKTextEntry {
    UITextField *_field;
    NSUInteger _max;
    void (^_done)(NSString *);
}

- (BOOL)open { return _field != nil; }

/// `s` cut to at most `max` UTF-16 units, never through the middle of a character.
static NSString *Cut(NSString *s, NSUInteger max) {
    return s.length <= max ? s : [s substringToIndex:[s rangeOfComposedCharacterSequenceAtIndex:max].location];
}

- (BOOL)openIn:(UIView *)host title:(NSString *)title value:(NSString *)value maxLength:(NSUInteger)max done:(void (^)(NSString *))done {
    if (_field) return NO;
    // tvOS opens its keyboard over the whole screen when a field takes the input, so the field itself is never seen
    UITextField *f = [[UITextField alloc] initWithFrame:CGRectMake(0, 0, 600, 60)];
    f.alpha = 0;
    f.delegate = self;
    f.placeholder = title;         // the keyboard shows it as its heading
    f.text = Cut(value, max);
    f.returnKeyType = UIReturnKeyDone;
    f.autocapitalizationType = UITextAutocapitalizationTypeWords;
    f.autocorrectionType = UITextAutocorrectionTypeNo;
    f.spellCheckingType = UITextSpellCheckingTypeNo;
    [host addSubview:f];
    _field = f;
    _max = max;
    _done = [done copy];
    if ([f becomeFirstResponder]) return YES;
    _done = nil;
    [self drop];
    return NO;
}

- (void)close { if (_field) [self finish:nil]; }
- (void)forget { _done = nil; }

- (void)drop {
    UITextField *f = _field;
    _field = nil;
    f.delegate = nil;
    [f resignFirstResponder];
    [f removeFromSuperview];
}

- (void)finish:(NSString *)text {
    void (^done)(NSString *) = _done;
    _done = nil;
    [self drop];
    if (done) done(text);
}

- (BOOL)textField:(UITextField *)f shouldChangeCharactersInRange:(NSRange)range replacementString:(NSString *)s {
    if (NSMaxRange(range) > f.text.length) return NO;
    NSString *next = [f.text stringByReplacingCharactersInRange:range withString:s];
    if (next.length <= _max || next.length < f.text.length) return YES;
    if (s.length > 1) f.text = Cut(next, _max);   // dictation, or a suggestion: what fits of it
    return NO;
}

- (BOOL)textFieldShouldReturn:(UITextField *)f { [f resignFirstResponder]; return YES; }

- (void)textFieldDidEndEditing:(UITextField *)f reason:(UITextFieldDidEndEditingReason)reason {
    if (f != _field) return;
    [self finish:reason == UITextFieldDidEndEditingReasonCommitted ? Cut(f.text ?: @"", _max) : nil];
}

#if DEBUG
- (void)insertText:(NSString *)text {
    for (NSUInteger i = 0; i < text.length; i++) {
        NSString *c = [text substringWithRange:NSMakeRange(i, 1)];
        if ([self textField:_field shouldChangeCharactersInRange:NSMakeRange(_field.text.length, 0) replacementString:c]) [_field insertText:c];
    }
}
#endif
@end
