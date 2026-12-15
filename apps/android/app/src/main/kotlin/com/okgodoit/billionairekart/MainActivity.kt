package com.okgodoit.billionairekart

import android.Manifest
import android.annotation.SuppressLint
import android.app.UiModeManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.StateListDrawable
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.InputDevice
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * The one screen: a full-screen WebView that runs the game from the live origin or from the bundled copy
 * (architecture 5.2, 10.2), with the bridge (section 3), the native save, Back, immersive mode, lifecycle events,
 * renderer-crash recovery, and the WebView version gate.
 */
class MainActivity : ComponentActivity(), Bridge.Host {

    private lateinit var cfg: ShellConfig
    private lateinit var root: FrameLayout
    private lateinit var store: SaveStore
    private lateinit var site: SiteAssets
    private lateinit var shell: Shell
    private lateinit var bridge: Bridge
    private lateinit var haptics: Haptics
    private lateinit var pads: Pads
    private lateinit var share: Share
    private lateinit var cameraAsk: ActivityResultLauncher<String>
    private var webView: WebView? = null
    /** Reload, on its screen while the load controller is stopped after repeated crashes (amendment 4). */
    private var reload: View? = null

    private val main = Handler(Looper.getMainLooper())
    private val probes = Executors.newCachedThreadPool()
    /** The save's file writes, one at a time in order, off the UI thread. */
    private val saveWriter = Executors.newSingleThreadExecutor()
    private var destroyed = false
    /** A snapshot refresh skipped while racing; done at the next screen change. */
    private var scriptStale = false
    private var keepSplash = true
    private var form = "phone"
    private var bundledBuild = ""
    private var currentOrigin: String? = null
    private var insetsCss = JSONObject().put("t", 0).put("r", 0).put("b", 0).put("l", 0)
    private var networkUp = true
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var stoppedAt = 0L
    private var foreground = false
    /** The page has been sent app.pause {inactive} (onPause, or the window lost focus to the shade or a dialog) and
        not yet the matching app.resume: each pair is sent once, whichever of the two causes comes first. */
    private var inactivePaused = false
    /** Between onStart and onStop (the activity can be seen). */
    private var started = false
    /** The renderer died while the activity was stopped: the load controller hears of it in onStart, so nothing
        probes or loads in the background where the player cannot see it. */
    private var rendererGoneWhileStopped = false
    private var lastSideEffect = -SIDE_EFFECT_GAP_MS
    /** A link that started the app or arrived before a page could take it: the next page's BKShell.launchUrl (5.6).
        Cleared once a page that had it in its snapshot reaches app.ready. */
    private var launchUrl: String? = null
    /** The current load has committed (onPageStarted) since the shell last started a load. */
    private var committed = false
    /** The web page's camera request, while the system asks the player for the camera (3.6.9). */
    private var pendingCamera: PermissionRequest? = null
    private var racing = false

    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            bridge.event("app.back")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        splash.setKeepOnScreenCondition { keepSplash }
        super.onCreate(savedInstanceState)
        cfg = ShellConfig.from(intent)
        cameraAsk = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> cameraAnswered(granted) }
        enableEdgeToEdge()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R)
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        form = detectForm()
        root = FrameLayout(this).apply { setBackgroundColor(NIGHT) }
        setContentView(root)
        immersive()

        val pkg = WebViewCompat.getCurrentWebViewPackage(this)
        val major = pkg?.versionName?.substringBefore('.')?.toIntOrNull()
        Log.i(TAG, "WebView ${pkg?.packageName} ${pkg?.versionName}; gate ${cfg.minWebViewMajor}; form $form; live ${cfg.liveOrigin}")
        if (pkg == null || (major != null && major < cfg.minWebViewMajor)) {
            showUpdateScreen(pkg?.packageName)
            keepSplash = false
            return
        }

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        store = SaveStore(File(filesDir, "save"), saveWriter)
        site = SiteAssets(assets, cfg.debug)
        bundledBuild = try { assets.open("site/version.txt").use { it.readBytes().toString(Charsets.UTF_8).trim() } } catch (e: Exception) { "" }
        serviceWorkerClient()
        shell = Shell(cfg.liveOrigin, cfg.forceBundled, cfg.startPath, !Origins.isDebugLive(cfg.liveOrigin), effects)
        networkUp = watchNetwork()
        haptics = Haptics(this, BuildConfig.DEBUG)
        pads = Pads(this, BuildConfig.DEBUG) { table -> if (webView != null) bridge.event("pads.changed", table) }
        pads.start()
        share = Share(this, BuildConfig.DEBUG)
        // A link opens once. The activity rebuilt after process death or a configuration change, or relaunched from
        // Recents, gets the original VIEW intent back: that link was already handled (or is long gone).
        if (Links.isNewLaunch(savedInstanceState != null, intent.flags)) {
            takeLink(intent, warm = false)
        } else if (intent.action == Intent.ACTION_VIEW) {
            Log.i(TAG, "link: not reopened (${if (savedInstanceState != null) "restored" else "from Recents"})")
            consumeLink()
        }
        createWebView()
        insets()
        onBackPressedDispatcher.addCallback(this, back)
        shell.start()
    }

    // ---- WebView ----------------------------------------------------------------------------------------------------

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView() {
        val wv = WebView(this)
        wv.setBackgroundColor(NIGHT)
        wv.isFocusable = true
        wv.isFocusableInTouchMode = true
        with(wv.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            textZoom = 100
            setSupportZoom(false)
            builtInZoomControls = false
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = WebSettings.getDefaultUserAgent(this@MainActivity) +
                " BillionaireKart/${BuildConfig.VERSION_NAME} (android; $form)"
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(wv.settings, false)
        }
        wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
        wv.webViewClient = Client()
        wv.webChromeClient = Chrome()
        wv.setNetworkAvailable(networkUp)
        wv.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> if (racing) gestureExclusion() }
        root.addView(wv, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        webView = wv
        bridge = Bridge(wv, cfg.allowedOrigins, this)
        bridge.attach()
        wv.requestFocus()
    }

    /** Requests from a service worker skip WebViewClient; the bundled host is answered here too, never by the network. */
    private fun serviceWorkerClient() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)) return
        val sw = ServiceWorkerControllerCompat.getInstance()
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_FILE_ACCESS)) sw.serviceWorkerWebSettings.allowFileAccess = false
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_CONTENT_ACCESS)) sw.serviceWorkerWebSettings.allowContentAccess = false
        sw.setServiceWorkerClient(object : ServiceWorkerClientCompat() {
            override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = site.intercept(request)
        })
    }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            site.intercept(request)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
            navigationLock(request.url, request.isForMainFrame)

        /** Called when a main-frame navigation commits. */
        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            if (view !== webView) return
            currentOrigin = Origins.of(url)
            bridge.pageStarted()
            haptics.stop("new page")
            pads.stopAll("new page")
            back.isEnabled = false
            keepSplash = false
            committed = true
            shell.lastScreen = null // a new page has not said where it is yet
            denyCamera("new page")
            screenDefaults()
            Log.i(TAG, "page committed: $url")
            shell.onCommit(currentOrigin)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (view !== webView || !request.isForMainFrame) return
            shell.onMainFrameError(Origins.of(request.url), "${error.errorCode} ${error.description}")
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (view !== webView || !request.isForMainFrame || response.statusCode < 500) return
            shell.onMainFrameError(Origins.of(request.url), "HTTP ${response.statusCode}")
        }

        /**
         * The default hands a key the page did not use back to the window, where Android turns an unused controller B
         * into a system Back (seen on the emulator: B produced app.back). Controller keys stop here.
         */
        override fun onUnhandledKeyEvent(view: WebView, event: KeyEvent) {
            if (isPad(event)) return
            super.onUnhandledKeyEvent(view, event)
        }

        @SuppressLint("WebViewClientOnReceivedSslError")
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel() // never proceed()
        }

        /** Crash recovery with an end (amendment 4): the load controller decides whether a fresh WebView loads at all. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.e(TAG, "renderer gone: crashed=${detail.didCrash()} priorityAtExit=${detail.rendererPriorityAtExit()}")
            if (view !== webView) return true
            haptics.stop("renderer gone")
            pads.stopAll("renderer gone")
            back.isEnabled = false
            // a link still waiting for the dead page's hello rides in the next page's snapshot instead
            bridge.queuedLink()?.let { launchUrl = it; Log.i(TAG, "link: for the next page (renderer gone before hello)") }
            bridge.detach()
            root.removeView(view)
            view.destroy()
            webView = null
            // No page is committed now: a link that arrives before the next commit waits as launchUrl, not in a queue
            // the next page's start would clear.
            committed = false
            createWebView() // empty until the controller loads into it
            // The dead page's race settings go with it: free to turn, may sleep, no gesture strips, no camera ask.
            denyCamera("renderer gone")
            screenDefaults()
            if (!started) {
                // In the background (the system takes a hidden renderer back under memory pressure): the new, empty
                // WebView stays paused like the old one was, and the reload waits until the player comes back.
                webView?.onPause()
                rendererGoneWhileStopped = true
                Log.i(TAG, "renderer gone in the background: reload when the app comes back")
                return true
            }
            shell.onRendererGone()
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onPermissionRequest(request: PermissionRequest) = cameraRequest(request)

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (pendingCamera === request) pendingCamera = null
        }

        override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback) {
            callback.invoke(origin, false, false)
        }

        override fun onConsoleMessage(m: ConsoleMessage): Boolean {
            if (BuildConfig.DEBUG) Log.i("BKConsole", "${m.messageLevel()} ${m.message()} (${m.sourceId()}:${m.lineNumber()})")
            return BuildConfig.DEBUG
        }
    }

    /**
     * Navigation lock (3.4): the frames may go only to allowed origins. Other https links open in the browser (phones;
     * nothing on TV); every other scheme is dropped. /admin on the live origin opens in the browser.
     */
    private fun navigationLock(url: Uri, mainFrame: Boolean): Boolean {
        val origin = Origins.of(url)
        if (origin != null && origin in cfg.allowedOrigins) {
            val path = (url.path ?: "").lowercase() // the server's routing ignores case: /Admin is /admin
            if (origin != Origins.BUNDLED && (path == "/admin" || path.startsWith("/admin/"))) {
                openBrowser(url)
                return true
            }
            return false
        }
        if (mainFrame && url.scheme == "https") openBrowser(url)
        else Log.i(TAG, "dropped navigation to ${url.scheme}: (main frame $mainFrame)")
        return true
    }

    private fun openBrowser(url: Uri): Boolean {
        if (form == "tv" || url.scheme != "https") return false
        if (!sideEffectAllowed()) return false
        return try {
            CustomTabsIntent.Builder().build().launchUrl(this, url)
            true
        } catch (e: ActivityNotFoundException) {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
                true
            } catch (e2: ActivityNotFoundException) { false }
        }
    }

    /** Side effects (browser, share sheet, save picture) only in the foreground and at most one per 2 s in all (3.4). */
    private fun sideEffectAllowed(): Boolean {
        val now = SystemClock.elapsedRealtime()
        if (!foreground || now - lastSideEffect < SIDE_EFFECT_GAP_MS) return false
        lastSideEffect = now
        return true
    }

    // ---- Bridge host ------------------------------------------------------------------------------------------------

    private fun caps(): JSONArray {
        val caps = JSONArray().put("store").put("live").put("liveLink").put("insets").put("motionGranted").put("links").put("keepAwake")
        if (form != "tv") caps.put("openExternal").put("share").put("chrome")
        if (form != "tv" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) caps.put("saveImage")
        if (form == "phone" || form == "tablet") {
            caps.put("orientation")
            if (!isInMultiWindowMode) caps.put("orientation.lock") // the system holds no lock for a window beside another app
        }
        if (haptics.available) caps.put("haptics")
        // Controllers come and go while a page is open, and caps are read once per page: the page rumbles a pad
        // through the app only when pads.changed says it can, so announcing this with no pad connected changes nothing.
        caps.put("padRumble")
        return caps
    }

    override fun snapshot(): JSONObject = JSONObject()
        .put("platform", "android")
        .put("os", "android")
        .put("form", form)
        .put("store", BuildConfig.STORE)
        .put("shellVersion", BuildConfig.VERSION_NAME)
        .put("shellBuild", BuildConfig.VERSION_CODE.toString())
        .put("caps", caps())
        .put("liveOrigin", cfg.liveOrigin)
        .put("liveAvailable", shell.liveAvailable)
        .put("bundledBuild", bundledBuild)
        .put("launchUrl", launchUrl ?: JSONObject.NULL)
        .put("save", store.snapshotJson())
        .put("insets", insetsCss)

    override fun onCommand(cmd: String, args: JSONObject, id: Long?, origin: String): Boolean {
        when (cmd) {
            "app.hello", "app.boot", "app.bootFailed", "app.ready" -> {
                if (cmd != "app.hello" || BuildConfig.DEBUG) Log.i(TAG, "$cmd from $origin ${if (args.length() > 0) args else ""}")
                shell.onMessage(cmd, origin)
                if (cmd == "app.ready" && launchUrl != null) {
                    Log.i(TAG, "link: launchUrl delivered")
                    launchUrl = null
                    bridge.installScript() // at once: a reload the page starts next must not route the link again
                }
                // insets can change between the snapshot and the page's first message; hand over the current ones
                if (cmd == "app.hello") {
                    bridge.event("screen.insets", insetsCss)
                    bridge.event("pads.changed", pads.table())
                }
            }
            "app.state" -> {
                shell.lastScreen = args.optString("screen").ifEmpty { null }
                if (scriptStale && shell.lastScreen != "race") {
                    scriptStale = false
                    Log.i(TAG, "snapshot refresh after the race")
                    bridge.installScriptSoon()
                }
            }
            "app.setBackHandling" -> back.isEnabled = args.optBoolean("on", false)
            "screen.orientation" -> orientation(args.opt("lock") as? String ?: return true)
            "screen.chrome" -> chrome(args.opt("racing") as? Boolean ?: return true)
            "screen.keepAwake" -> keepAwake(args.opt("on") as? Boolean ?: return true)
            "share.open", "media.saveImage" -> {
                if (form == "tv" || (cmd == "media.saveImage" && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q)) return false
                val reply = bridge.current ?: return true
                if (id == null) return true
                // a sheet already open: present but not right now (3.2, as iOS); background or the 2 s gap: denied (3.4)
                if (share.busy) {
                    bridge.error(reply, id, "unavailable", "busy")
                    return true
                }
                if (!sideEffectAllowed()) {
                    bridge.error(reply, id, "denied", "not now")
                    return true
                }
                val answer = { o: Share.Outcome ->
                    if (o.result != null) bridge.reply(reply, id, JSONObject().put("result", o.result))
                    else bridge.error(reply, id, o.code ?: "failed", o.message)
                }
                if (cmd == "share.open") share.open(args, answer) else share.saveImage(args, answer)
            }
            "store.set" -> storeSet(args)
            "haptic.play" -> {
                val fx = args.opt("fx") as? String ?: return true
                val k = (args.opt("k") as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return true
                haptics.play(fx, k.coerceIn(0.0, 1.0), args.optBoolean("hard", false), webView)
            }
            "haptic.stop" -> haptics.stop("haptic.stop")
            "pad.rumble" -> {
                val slot = (args.opt("slot") as? Number)?.toInt()?.takeIf { it in 0..3 } ?: return true
                fun unit(name: String) = (args.opt(name) as? Number)?.toDouble()?.takeIf { it.isFinite() }?.coerceIn(0.0, 1.0)
                val strong = unit("strong") ?: return true
                val weak = unit("weak") ?: return true
                val ms = (args.opt("ms") as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return true
                pads.rumble(slot, strong, weak, ms.coerceIn(0.0, 5000.0).toLong())
            }
            "pad.stop" -> {
                val slot = (args.opt("slot") as? Number)?.toInt()
                if (slot == null) pads.stopAll("pad.stop") else if (slot in 0..3) pads.stop(slot)
            }
            "nav.goLive" -> {
                val then = args.optString("then", "title")
                if (!shell.mayGoLive(origin)) {
                    Log.w(TAG, "nav.goLive ignored (origin $origin, screen ${shell.lastScreen})")
                    return true
                }
                // amendment 11: a link the bundled page could not follow goes along, checked like a link from outside
                if (args.has("url")) {
                    val link = Links.liveLink(args.opt("url") as? String, cfg.liveOrigin)
                    if (link == null) {
                        Log.w(TAG, "nav.goLive ignored: not a game link")
                        return true
                    }
                    Log.i(TAG, "link: nav.goLive with ${link.take(200)}")
                    shell.goLive(then) { launchUrl = link }
                } else shell.goLive(then)
            }
            "app.openExternal" -> {
                if (form == "tv") return false
                val reply = bridge.current ?: return true
                val url = args.optString("url")
                val uri = Uri.parse(url)
                when {
                    id == null -> {}
                    uri.scheme != "https" || uri.host.isNullOrEmpty() -> bridge.error(reply, id, "invalid", "https only")
                    openBrowser(uri) -> bridge.reply(reply, id, JSONObject())
                    else -> bridge.error(reply, id, "denied", "not now")
                }
            }
            else -> return false
        }
        return true
    }

    private fun storeSet(args: JSONObject) {
        val key = args.opt("key") as? String
        val value = args.opt("value") as? String
        val at = SaveStore.stamp(args.opt("at"))
        val base = SaveStore.stamp(args.opt("base"), allowZero = true)
        if (key == null || value == null || at == null || base == null) {
            Log.w(TAG, "store.set dropped: bad args")
            return
        }
        when (val r = store.set(key, value, at, base)) {
            SaveStore.Result.Accepted -> {
                Log.i(TAG, "store.set $key (${value.length} chars) at $at")
                refreshScriptSoon()
            }
            is SaveStore.Result.Conflict -> {
                Log.i(TAG, "store.set $key refused: base $base, stored at ${r.stored.at}")
                bridge.event("store.changed", JSONObject().put("key", key).put("value", r.stored.v)
                    .put("at", r.stored.at).put("source", "conflict"))
            }
            is SaveStore.Result.Rejected -> Log.w(TAG, "store.set $key dropped: ${r.reason}")
        }
    }

    /**
     * The document-start snapshot is rebuilt 1 s after a store write or an insets change, so a load the page starts
     * itself sees current values. While racing (the game writes hints mid-race) that rebuild, a JSON copy of every
     * stored key, waits for the next screen change; a reload meanwhile gets an older snapshot, which compare-and-set
     * and the boot reconcile already handle (5.4).
     */
    private fun refreshScriptSoon() {
        if (shell.lastScreen != "race") return bridge.installScriptSoon()
        if (!scriptStale) Log.i(TAG, "snapshot refresh held until the race ends")
        scriptStale = true
    }

    // ---- Links (3.6.3, 5.6) -----------------------------------------------------------------------------------------

    /**
     * An App Link or a bkart:// link. Cold (the app is starting): it becomes the first page's launchUrl. Warm: the page
     * gets `link.open`; a page still loading gets it as soon as it says hello; with no page committed yet it rides in
     * the next page's snapshot. A room or Online link that reaches the bundled copy on its title or main menu first tries
     * the live game, the only copy that can play online (amendment 2); if the site does not answer, the bundled page
     * gets the link and says it cannot reach the online server.
     */
    private fun takeLink(intent: Intent?, warm: Boolean) {
        if (intent?.action != Intent.ACTION_VIEW) return
        consumeLink()
        val link = Links.translate(intent.dataString, cfg.liveOrigin)
        if (link == null) {
            Log.i(TAG, "link: ignored ${intent.data?.scheme}://${intent.data?.host} link")
            return
        }
        Log.i(TAG, "link: ${link.url.take(200)} (${link.source}, ${if (warm) "warm" else "cold"})")
        if (!warm || webView == null) {
            launchUrl = link.url
            return
        }
        if (Links.wantsLive(link.url) && onBundledMenu()) {
            val checking = shell.liveForLink({ launchUrl = link.url }, { onBundledMenu() }) { went ->
                if (went) Log.i(TAG, "link: the live game loads with it") else deliverLink(link)
            }
            if (checking) {
                Log.i(TAG, "link: bundled copy on the menu; checking the live game first")
                return
            }
        }
        deliverLink(link)
    }

    /** The activity's intent no longer carries the link, so nothing that reads it later opens the link again. */
    private fun consumeLink() {
        setIntent(Intent(intent).setData(null).setAction(Intent.ACTION_MAIN))
    }

    private fun deliverLink(link: Links.Link) {
        if (destroyed || webView == null) return
        if (bridge.helloSeen || committed) {
            Log.i(TAG, "link: link.open to the page${if (bridge.helloSeen) "" else " (after its hello)"}")
            bridge.event("link.open", JSONObject().put("url", link.url).put("source", link.source))
        } else {
            Log.i(TAG, "link: for the next page")
            launchUrl = link.url
            bridge.installScript()
        }
    }

    /** The bundled copy is showing its title or main menu, or has not said where it is yet (amendment 2). */
    private fun onBundledMenu(): Boolean {
        if (currentOrigin != Origins.BUNDLED || shell.phase != Shell.Phase.BUNDLED) return false
        val s = shell.lastScreen
        return s == null || s == "title" || s == "main"
    }

    // ---- Camera (3.6.9): only for the QR scan on the online join screen -------------------------------------------

    private fun cameraRequest(request: PermissionRequest) {
        val origin = Origins.of(request.origin?.toString())
        val ok = request.resources.toList() == listOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE) &&
            origin != null && origin in cfg.allowedOrigins && origin == currentOrigin &&
            shell.lastScreen == "onlineJoin" && form != "tv" && foreground
        if (!ok) {
            Log.i(TAG, "denied web permission ${request.resources.joinToString()} for ${request.origin} (screen ${shell.lastScreen})")
            request.deny()
            return
        }
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            Log.i(TAG, "camera granted to the join screen")
            request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            return
        }
        denyCamera("a newer request")
        pendingCamera = request
        Log.i(TAG, "camera: asking the player")
        cameraAsk.launch(Manifest.permission.CAMERA)
    }

    private fun cameraAnswered(granted: Boolean) {
        val r = pendingCamera ?: return
        pendingCamera = null
        if (granted && shell.lastScreen == "onlineJoin" && webView != null) {
            Log.i(TAG, "camera granted to the join screen (the player allowed it)")
            r.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        } else {
            Log.i(TAG, "camera denied (${if (granted) "left the join screen" else "the player said no"})")
            r.deny()
        }
    }

    private fun denyCamera(why: String) {
        val r = pendingCamera ?: return
        pendingCamera = null
        Log.i(TAG, "camera request dropped: $why")
        try { r.deny() } catch (_: Exception) {}
    }

    // ---- Screen commands (3.6.8) ------------------------------------------------------------------------------------

    /** `screen.orientation`: held sideways for a race on phones and tablets; never on TV, ChromeOS, or beside another app. */
    private fun orientation(lock: String) {
        if (form != "phone" && form != "tablet") return
        val want = if (lock == "landscape" && !isInMultiWindowMode) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        if (requestedOrientation != want) {
            requestedOrientation = want
            Log.i(TAG, "orientation ${if (want == ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED) "free" else "landscape"}")
        }
    }

    /** `screen.chrome`: bars stay hidden always; while racing the edge Back gesture also keeps off the thumbs' strips. */
    private fun chrome(on: Boolean) {
        if (racing == on) return
        racing = on
        immersive()
        gestureExclusion()
    }

    private fun gestureExclusion() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || form == "tv") return
        val wv = webView ?: return
        if (!racing || wv.width == 0) {
            wv.systemGestureExclusionRects = emptyList()
            return
        }
        // the system honours at most 200 dp of height per edge: the lower part, where the thumbs steer and fire
        val d = resources.displayMetrics.density
        val strip = (200 * d).toInt()
        val top = maxOf(0, wv.height - strip)
        wv.systemGestureExclusionRects = listOf(Rect(0, top, strip, wv.height), Rect(maxOf(0, wv.width - strip), top, wv.width, wv.height))
    }

    /** `screen.keepAwake`: the screen stays on while the page asks (a race), on every form. */
    private fun keepAwake(on: Boolean) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    /** A new page starts with the screen as the menus have it: free to turn, may sleep, no gesture exclusion. */
    private fun screenDefaults() {
        orientation("any")
        keepAwake(false)
        chrome(false)
    }

    // ---- Load controller effects ------------------------------------------------------------------------------------

    private val effects = object : Shell.Effects {
        override fun now() = SystemClock.elapsedRealtime()
        override fun networkUp() = networkUp
        override fun probe(done: (Boolean) -> Unit) {
            var answered = false
            val finish = { ok: Boolean -> if (!answered) { answered = true; done(ok) } }
            main.postDelayed({ finish(false) }, PROBE_MS)
            val url = cfg.liveOrigin + "/version.txt"
            try {
                probes.execute {
                    val ok = probeOnce(url)
                    main.post { if (!destroyed) finish(ok) }
                }
            } catch (e: java.util.concurrent.RejectedExecutionException) { /* destroyed */ }
        }
        override fun load(url: String) {
            val wv = webView ?: return
            scriptStale = false
            committed = false
            bridge.installScript()
            wv.loadUrl(url)
        }
        override fun stopLoading() { webView?.stopLoading() }
        override fun after(ms: Long, fn: () -> Unit): () -> Unit {
            val r = Runnable(fn)
            main.postDelayed(r, ms)
            return { main.removeCallbacks(r) }
        }
        override fun liveAvailableChanged(available: Boolean) {
            bridge.installScript()
            if (currentOrigin == Origins.BUNDLED) bridge.event("app.liveAvailable", JSONObject().put("available", available))
        }
        override fun stopped(on: Boolean) = showStopped(on)
        override fun log(message: String) { Log.i(TAG, "load: $message") }
    }

    private fun probeOnce(url: String): Boolean {
        val t0 = SystemClock.elapsedRealtime()
        return try {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = PROBE_MS.toInt()
            c.readTimeout = PROBE_MS.toInt()
            c.useCaches = false
            c.instanceFollowRedirects = false
            c.setRequestProperty("Cache-Control", "no-store")
            try {
                val code = c.responseCode
                val body = if (code == 200) c.inputStream.bufferedReader().use { r ->
                    val buf = CharArray(200)
                    val n = r.read(buf)
                    if (n > 0) String(buf, 0, n).trim() else ""
                } else ""
                val ok = code == 200 && SHA.matches(body)
                Log.i(TAG, "probe $url: HTTP $code ${if (ok) "ok" else "not a version"} in ${SystemClock.elapsedRealtime() - t0} ms")
                ok
            } finally { c.disconnect() }
        } catch (e: Exception) {
            Log.i(TAG, "probe $url failed in ${SystemClock.elapsedRealtime() - t0} ms: ${e.javaClass.simpleName} ${e.message}")
            false
        }
    }

    private fun watchNetwork(): Boolean {
        val cm = getSystemService(ConnectivityManager::class.java) ?: return true
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                val up = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                    caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                main.post { setNetwork(up) }
            }
            override fun onLost(network: Network) { main.post { setNetwork(false) } }
        }
        cm.registerDefaultNetworkCallback(cb)
        networkCallback = cb
        val caps = cm.activeNetwork?.let { cm.getNetworkCapabilities(it) }
        return caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
    }

    private fun setNetwork(up: Boolean) {
        if (destroyed || up == networkUp) return
        networkUp = up
        webView?.setNetworkAvailable(up)
        shell.onNetwork(up)
    }

    // ---- Lifecycle --------------------------------------------------------------------------------------------------

    override fun onStart() {
        super.onStart()
        started = true
        val wv = webView ?: return
        wv.onResume()
        if (rendererGoneWhileStopped) {
            rendererGoneWhileStopped = false
            // the empty WebView loads now; if the crash budget is spent, onForeground below starts again (amendment 4)
            if (shell.onRendererGone()) return
        }
        if (stoppedAt > 0) {
            bridge.event("app.resume", JSONObject().put("reason", "background"))
            shell.onForeground(SystemClock.elapsedRealtime() - stoppedAt) // also the restart after a crash stop
        }
    }

    override fun onResume() {
        super.onResume()
        foreground = true
        // back from a pause; with the shade or a dialog still over the window, the resume waits for its focus
        if (hasWindowFocus()) resumeInactive()
    }

    override fun onPause() {
        foreground = false
        pauseInactive()
        super.onPause()
    }

    /**
     * app.pause {inactive}: the player is not looking at the game. onPause covers leaving the app; on Android 10+ the
     * notification shade, a system dialog, or another app's window taking focus beside ours only takes the window's
     * focus, so that counts too (the page pauses a local race on every reason).
     */
    private fun pauseInactive() {
        if (webView == null || inactivePaused) return
        inactivePaused = true
        haptics.stop("pause")
        pads.stopAll("pause")
        bridge.event("app.pause", JSONObject().put("reason", "inactive"))
    }

    private fun resumeInactive() {
        if (webView == null || !inactivePaused) return
        inactivePaused = false
        bridge.event("app.resume", JSONObject().put("reason", "inactive"))
    }

    override fun onStop() {
        started = false
        webView?.let {
            bridge.event("app.pause", JSONObject().put("reason", "background"))
            it.onPause() // drives document.hidden; never pauseTimers(), which is process-wide
            CookieManager.getInstance().flush()
            stoppedAt = SystemClock.elapsedRealtime()
        }
        super.onStop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        takeLink(intent, warm = true) // consumes the link: the activity's intent keeps no VIEW data
    }

    override fun onDestroy() {
        destroyed = true
        if (::share.isInitialized) share.close()
        pendingCamera = null
        networkCallback?.let { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(it) }
        webView?.let { bridge.detach(); root.removeView(it); it.destroy() }
        webView = null
        if (::pads.isInitialized) pads.close()
        if (::haptics.isInitialized) haptics.stop("closing")
        probes.shutdownNow()
        saveWriter.shutdown() // queued save files still get written
        main.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    // ---- Input ------------------------------------------------------------------------------------------------------

    /**
     * Game controllers never produce system Back (10.2): their keys go straight to the WebView, which feeds the Gamepad
     * API, and a BACK the system made up as a fallback for an unhandled controller button is swallowed. A TV remote's
     * Back (D-pad or keyboard source) still reaches the OnBackPressedCallback. While Reload shows, a controller's A
     * presses it and its other buttons do nothing: handed on unused, B would leave the app as a system Back.
     */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (BuildConfig.DEBUG && event.action == KeyEvent.ACTION_DOWN) {
            Log.d(TAG, "key ${KeyEvent.keyCodeToString(event.keyCode)} source 0x${Integer.toHexString(event.source)} flags 0x${Integer.toHexString(event.flags)}")
        }
        if (event.keyCode == KeyEvent.KEYCODE_BACK && (event.flags and KeyEvent.FLAG_FALLBACK) != 0) return true
        val wv = webView
        if (isPad(event) && wv != null) {
            val button = reload
            if (button == null) wv.dispatchKeyEvent(event)
            else if (event.keyCode == KeyEvent.KEYCODE_BUTTON_A) button.dispatchKeyEvent(asSelect(event))
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    /** The same press as a remote's select key, which the system's own buttons know. */
    private fun asSelect(e: KeyEvent) = KeyEvent(e.downTime, e.eventTime, e.action, KeyEvent.KEYCODE_DPAD_CENTER,
        e.repeatCount, e.metaState, e.deviceId, e.scanCode, e.flags, e.source)

    private fun isPad(event: KeyEvent): Boolean {
        val src = event.source
        return (src and InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD ||
            (src and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK
    }

    // ---- Screen -----------------------------------------------------------------------------------------------------

    private fun immersive() {
        val c = WindowCompat.getInsetsController(window, window.decorView)
        c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        c.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            immersive()
            if (foreground) resumeInactive()
        } else if (foreground) {
            pauseInactive()
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        immersive()
    }

    /**
     * `screen.insets` in CSS px (cutout and any bar swiped in); on TV a fixed 5% overscan margin (3.6.8). The soft
     * keyboard is room taken from the bottom of the WebView: edge-to-edge (forced at target 36) means adjustResize no
     * longer resizes the window, and without this the keyboard covers the name field in landscape.
     */
    private fun insets() {
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, wi ->
            val ime = wi.getInsets(WindowInsetsCompat.Type.ime()).bottom
            if (root.paddingBottom != ime) root.setPadding(0, 0, 0, ime)
            val css = if (form == "tv") {
                JSONObject().put("t", 27).put("r", 48).put("b", 27).put("l", 48)
            } else {
                val d = resources.displayMetrics.density
                val i = wi.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
                fun px(v: Int) = Math.round(v / d * 10) / 10.0
                JSONObject().put("t", px(i.top)).put("r", px(i.right)).put("b", px(i.bottom)).put("l", px(i.left))
            }
            if (css.toString() != insetsCss.toString()) {
                insetsCss = css
                Log.i(TAG, "insets $css")
                bridge.event("screen.insets", css)
                refreshScriptSoon()
            }
            wi
        }
    }

    private fun detectForm(): String {
        val ui = getSystemService(UiModeManager::class.java)
        val pm = packageManager
        return when {
            ui?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
                pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK) -> "tv"
            pm.hasSystemFeature("org.chromium.arc") ||
                pm.hasSystemFeature("com.google.android.play.feature.HPE_EXPERIENCE") -> "desktop"
            resources.configuration.smallestScreenWidthDp >= 600 -> "tablet"
            else -> "phone"
        }
    }

    // ---- WebView version gate ---------------------------------------------------------------------------------------

    /** The game needs Chromium 111+ (color-mix, :has, dvh, import maps). Below that: one native screen. DRAFT words. */
    /** [provider]: the package that supplies WebView here (Chrome on Android 8 and 9, else Android System WebView). */
    private fun showUpdateScreen(provider: String?) {
        val id = provider ?: WEBVIEW_PACKAGE
        val name = try {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(id, 0)).toString()
        } catch (e: Exception) { getString(R.string.update_provider_fallback) }
        val line = TextView(this).apply {
            text = getString(R.string.update_line, name)
            setTextColor(0xCCFFFFFF.toInt())
            textSize = 17f
            gravity = Gravity.CENTER
            setPadding(0, dp(12f), 0, 0)
        }
        messageScreen(R.string.update_heading, line, R.string.update_button) { button ->
            if (!openStoreListing(id)) {
                // no store and no browser on this device: say where to update instead of a button that does nothing
                button.visibility = View.GONE
                line.text = getString(R.string.update_no_store, name)
            }
        }
    }

    /**
     * After repeated crashes nothing reloads by itself: what happened, and a button that starts the game again, as in
     * the iPhone app. Only a press that begins and ends on the button counts (the views' own rule), so the finger or key
     * that was steering when the game died does nothing. The empty WebView below is hidden, so it cannot take the focus.
     */
    private fun showStopped(on: Boolean) {
        reload?.let { root.removeView(it.parent as View) }
        reload = null
        webView?.visibility = if (on) View.INVISIBLE else View.VISIBLE
        if (on) {
            keepSplash = false // the crashes may have come before any page
            reload = messageScreen(R.string.stopped_heading, null, R.string.stopped_button) { shell.restartAfterStop("Reload") }
        } else webView?.requestFocus()
    }

    private fun dp(v: Float) = Math.round(v * resources.displayMetrics.density)

    /** One of the app's own screens over the night background: a heading, at most one line, and one button (returned). */
    private fun messageScreen(heading: Int, line: TextView?, label: Int, press: (View) -> Unit): View {
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(32f), dp(32f), dp(32f), dp(32f))
        }
        col.addView(TextView(this).apply {
            setText(heading)
            setTextColor(0xFFFFFFFF.toInt())
            textSize = 28f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            ViewCompat.setAccessibilityHeading(this, true)
        })
        line?.let { col.addView(it) }
        val button = Button(this).apply {
            setText(label)
            isAllCaps = false
            textSize = 20f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(INK)
            stateListAnimator = null // the drawable below carries the game's own drop shadow
            background = gameButton()
            setPadding(dp(36f + RING), dp(14f + RING), dp(36f + RING), dp(14f + RING) + dp(PRESS))
            setOnClickListener(press)
            // A remote or a keyboard finds it focused. With a controller connected it shows the ring in touch mode too;
            // on touch alone there is no ring to explain.
            isFocusedByDefault = true
            isFocusableInTouchMode = ::pads.isInitialized && pads.connected
        }
        col.addView(button, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            .apply { topMargin = dp(28f - RING) })
        root.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        button.requestFocus()
        return button
    }

    /**
     * The game's button (styles/menu.css .btn): a white face, an ink border, and a hard drop shadow; down when pressed;
     * the gold ring around it when focused (.btn.focus). [RING] dp on every side are the ring's room, and [PRESS] dp more
     * below are for the press.
     */
    private fun gameButton(): StateListDrawable {
        val border = dp(3f)
        val shadow = dp(5f)
        val room = dp(RING)
        val radius = border * 5f
        fun face() = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xFFFFFFFF.toInt(), 0xFFE8ECF7.toInt())).apply {
            cornerRadius = radius
            setStroke(border, INK)
        }
        fun shade() = GradientDrawable().apply { setColor(0x6B000000); cornerRadius = radius }
        fun ring(on: Boolean) = GradientDrawable().apply {
            cornerRadius = radius + room * 0.7f
            if (on) setStroke(dp(3.7f), GOLD)
        }
        val drop = dp(PRESS)
        fun layers(y: Int, focused: Boolean) = LayerDrawable(arrayOf(shade(), face(), ring(focused))).apply {
            setLayerInset(0, room, room + shadow, room, room + drop - shadow)
            setLayerInset(1, room, room + y, room, room + drop - y)
            setLayerInset(2, 0, y, 0, drop - y)
        }
        val pressed = android.R.attr.state_pressed
        val focused = android.R.attr.state_focused
        return StateListDrawable().apply {
            addState(intArrayOf(pressed, focused), layers(drop, true))
            addState(intArrayOf(pressed), layers(drop, false))
            addState(intArrayOf(focused), layers(0, true))
            addState(intArrayOf(), layers(0, false))
        }
    }

    /** Opens the provider's store page; false when this device has neither a store nor a browser. */
    private fun openStoreListing(id: String): Boolean {
        for (url in listOf("market://details?id=$id", "https://play.google.com/store/apps/details?id=$id")) {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                return true
            } catch (e: ActivityNotFoundException) { /* try the next */ }
        }
        Log.w(TAG, "no store or browser to update WebView")
        return false
    }

    companion object {
        private const val TAG = "BKShell"
        private const val NIGHT = 0xFF0B1026.toInt()
        private const val INK = 0xFF12142B.toInt()
        private const val GOLD = 0xFFFFD23C.toInt()
        /** dp around the app's own button for its focus ring: the ring and the gap inside it. */
        private const val RING = 6f
        /** dp the button goes down while pressed. */
        private const val PRESS = 3f
        private const val PROBE_MS = 3_000L
        private const val SIDE_EFFECT_GAP_MS = 2_000L
        private val SHA = Regex("^[0-9a-f]{7,40}$")
        private const val WEBVIEW_PACKAGE = "com.google.android.webview"
    }
}
