// The tvOS SDK has no WebKit headers or framework. The system WebKit is inside tvOS all the same: this app loads it
// at run time (dlopen) and talks to it through the Objective-C runtime. These declarations name the WebKit methods the
// app calls; every WebKit object is an `id` cast to `id<BKWK>`. Personal sideload use only (see README.md): this is
// exactly why the app can never go to the App Store.
#import <UIKit/UIKit.h>
#import <dlfcn.h>

@protocol BKWK <NSObject>
@optional
// WKWebView
- (instancetype)initWithFrame:(CGRect)frame configuration:(id)configuration;
- (id)loadRequest:(NSURLRequest *)request;
- (void)stopLoading;
- (NSURL *)URL;
- (UIScrollView *)scrollView;
- (void)setNavigationDelegate:(id)delegate;
- (void)setUIDelegate:(id)delegate;
- (void)setInspectable:(BOOL)inspectable;
- (void)setUnderPageBackgroundColor:(UIColor *)color;
- (void)callAsyncJavaScript:(NSString *)body arguments:(NSDictionary *)args inFrame:(id)frame inContentWorld:(id)world
          completionHandler:(void (^)(id result, NSError *error))done;
- (id)configuration;
// WKWebViewConfiguration
- (id)userContentController;
- (void)setURLSchemeHandler:(id)handler forURLScheme:(NSString *)scheme;
- (void)setMediaTypesRequiringUserActionForPlayback:(NSUInteger)types;
- (void)setAllowsInlineMediaPlayback:(BOOL)allow;
- (void)setApplicationNameForUserAgent:(NSString *)name;
- (void)setWebsiteDataStore:(id)store;
- (id)preferences;
- (void)setJavaScriptCanOpenWindowsAutomatically:(BOOL)allow;
// WKUserContentController
- (void)addScriptMessageHandler:(id)handler name:(NSString *)name;
- (void)addUserScript:(id)script;
- (void)removeAllUserScripts;
// WKUserScript
- (instancetype)initWithSource:(NSString *)source injectionTime:(NSInteger)time forMainFrameOnly:(BOOL)mainOnly;
// WKScriptMessage, WKFrameInfo, WKSecurityOrigin
- (id)body;
- (id)frameInfo;
- (BOOL)isMainFrame;
- (id)securityOrigin;
- (NSString *)protocol;
- (NSString *)host;
- (NSInteger)port;
// WKURLSchemeTask
- (NSURLRequest *)request;
- (void)didReceiveResponse:(NSURLResponse *)response;
- (void)didReceiveData:(NSData *)data;
- (void)didFinish;
// WKNavigationAction, WKNavigationResponse
- (id)targetFrame;
- (BOOL)isForMainFrame;
- (NSURLResponse *)response;
// WKContentWorld, WKWebsiteDataStore (class methods, called on the Class)
+ (id)pageWorld;
+ (id)defaultDataStore;
// WKWebViewConfiguration, WKWebsiteDataStore, WKHTTPCookieStore
- (id)websiteDataStore;
- (id)httpCookieStore;
- (void)removeDataOfTypes:(NSSet<NSString *> *)types modifiedSince:(NSDate *)date completionHandler:(void (^)(void))done;
- (void)getAllCookies:(void (^)(NSArray<NSHTTPCookie *> *cookies))done;
@end

/// Loads the system WebKit once; YES when WKWebView exists afterwards.
static inline BOOL BKLoadWebKit(void) {
    static BOOL ok;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        dlopen("/System/Library/Frameworks/WebKit.framework/WebKit", RTLD_NOW);
        ok = NSClassFromString(@"WKWebView") != nil;
    });
    return ok;
}

/// WKNavigationActionPolicy / WKNavigationResponsePolicy / WKPermissionDecision values.
enum { BKPolicyCancel = 0, BKPolicyAllow = 1, BKPermissionDeny = 2 };
