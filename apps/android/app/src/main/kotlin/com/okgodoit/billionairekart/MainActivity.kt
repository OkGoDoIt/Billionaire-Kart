package com.okgodoit.billionairekart

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.LocaleManager
import android.app.UiModeManager
import android.app.admin.DevicePolicyManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Rect
import android.graphics.Typeface
import android.media.AudioManager
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.StateListDrawable
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.provider.Settings
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.LocaleList
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.InputDevice
import android.view.MotionEvent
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
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsClient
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
import androidx.webkit.WebViewOutcomeReceiver
import androidx.webkit.WebViewStartUpConfig
import androidx.webkit.WebViewStartUpResult
import androidx.webkit.WebViewStartupException
import org.json.JSONArray
import org.json.JSONObject
import org.xmlpull.v1.XmlPullParser
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/**
 * The one screen: a full-screen WebView that runs the game from the device (docs/native/offline-updates.md), with the bridge (section 3), the native save, Back, immersive mode, lifecycle events,
 * renderer-crash recovery, and the WebView version gate.
 */
class MainActivity : ComponentActivity(), Bridge.Host {

    private lateinit var cfg: ShellConfig
    private lateinit var root: FrameLayout
    private lateinit var store: SaveStore
    private lateinit var site: SiteAssets
    private lateinit var versions: GameVersions
    private lateinit var shell: Shell
    private lateinit var bridge: Bridge
    private lateinit var haptics: Haptics
    private lateinit var pads: Pads
    private lateinit var share: Share
    private lateinit var qr: QrPicker
    private lateinit var device: DeviceInfo
    private lateinit var problems: ProblemLog
    private lateinit var power: Power
    private lateinit var race: RaceMode
    private lateinit var sound: Sound
    private lateinit var rooms: RoomKeeper
    private lateinit var shortcuts: Shortcuts
    private lateinit var edition: Distribution
    /** Play on TV, on a device that can. */
    private var tv: TvDisplay? = null
    private lateinit var cameraAsk: ActivityResultLauncher<Array<String>>
    private lateinit var noticesAsk: ActivityResultLauncher<String>
    private var webView: WebView? = null
    /** Reload, on its screen while the load controller is stopped after repeated crashes (amendment 4). */
    private var reload: View? = null

    private val main = Handler(Looper.getMainLooper())
    /** The save's file writes, one at a time in order, off the UI thread. */
    private val saveWriter = Executors.newSingleThreadExecutor()
    private var destroyed = false
    private val restarts by lazy { Restarts(noBackupFilesDir) }
    /** The app is going to start again in a new process ([startAgain]). */
    private var again = false
    /** A snapshot refresh skipped while racing; done at the next screen change. */
    private var scriptStale = false
    private var keepSplash = true
    private var form = "phone"
    private var bundledBuild = ""
    private var currentOrigin: String? = null
    /** The phone's own, and what the game has: on a TV they differ. */
    private var deviceInsets = JSONObject().put("t", 0).put("r", 0).put("b", 0).put("l", 0)
    private var insetsCss = JSONObject().put("t", 0).put("r", 0).put("b", 0).put("l", 0)
    private var networkUp = true
    /** There is a network, whether or not Android could confirm that it reaches the internet. */
    private var connected = true
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var stoppedAt = 0L
    private var foreground = false
    /** Window focus and sound share one inactive pause. Only the last reason ending can wake the page. */
    private val pauseWhy = mutableSetOf<PauseWhy>()
    /** The player does not see the game (onPause, or the shade or a dialog has the window's focus), or must not hear it
        (a call, headphones pulled out). */
    private enum class PauseWhy { WINDOW, SOUND }
    /** Between onStart and onStop (the activity can be seen). */
    private var started = false
    private val lastSideEffect = HashMap<String, Long>()
    /** A link that started the app or arrived before a page could take it: the next page's BKShell.launchUrl (5.6).
        Cleared once a page that had it in its snapshot reaches app.ready. */
    private var launchUrl: String? = null
    // A locale-scoped resource lookup for app-owned dialogs and share actions. The activity,
    // shortcuts, notifications and BKShell.languages continue to use the real OS preferences.
    private var gameStrings: Context = this
    private lateinit var preferences: LocaleHints

    private fun readPreferences(): LocaleHints {
        fun LocaleList.values() = (0 until size()).map { get(it) }
        val format = Locale.getDefault(Locale.Category.FORMAT)
        val app = resources.configuration.locales.values() // includes per-app locales first
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // An app set to e.g. French can mask an explicit system measurement choice.
            // Read both lists only on launch and on configuration changes, never on each save.
            try {
                val manager = getSystemService(LocaleManager::class.java)
                if (manager != null) return localeHints(manager.applicationLocales.values() + app, manager.systemLocales.values(), format)
            } catch (_: RuntimeException) { /* Some TV builds lack the system service. */ }
        }
        return localeHints(app, app, format)
    }

    private val installedLanguages by lazy {
        val names = mutableListOf<String>()
        resources.getXml(R.xml.bk_locales).use { xml ->
            while (xml.next() != XmlPullParser.END_DOCUMENT) {
                if (xml.eventType == XmlPullParser.START_TAG && xml.name == "locale") {
                    xml.getAttributeValue("http://schemas.android.com/apk/res/android", "name")?.let(names::add)
                }
            }
        }
        names
    }

    private fun useGameLanguage(request: String?) {
        gameStrings = Links.installedLanguage(request, installedLanguages)?.let { tag ->
            createConfigurationContext(Configuration().apply { setLocale(Locale.forLanguageTag(tag)) })
        } ?: this
    }

    /** The current load has committed (onPageStarted) since the shell last started a load. */
    private var committed = false
    /** The web page's camera request, while the system asks the player for the camera (3.6.9). */
    private var pendingCamera: PermissionRequest? = null
    private var askingCamera = false
    private var scanning = false
    private var racing = false
    private var networkRace = false
    /** What the page last asked of `screen.orientation`: a phone that is unfolded and closed again gets it back. */
    private var wantedLock = "any"
    /** A friend came into the room while the player was away, and a notice could have said so: ask once they are back. */
    private var askForNotices = false

    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            bridge.event("app.back")
        }
        // Android 14 and later: the finger is still on its way, and the page shows where it leads
        override fun handleOnBackStarted(backEvent: BackEventCompat) = preview("start", backEvent)
        override fun handleOnBackProgressed(backEvent: BackEventCompat) = preview("move", backEvent)
        override fun handleOnBackCancelled() { bridge.event("app.backPreview", JSONObject().put("state", "cancel")) }
        private fun preview(state: String, e: BackEventCompat) = bridge.event("app.backPreview", JSONObject().put("state", state)
            .put("p", Math.round(e.progress * 1000) / 1000.0).put("edge", if (e.swipeEdge == BackEventCompat.EDGE_RIGHT) "right" else "left"))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        splash.setKeepOnScreenCondition { keepSplash }
        super.onCreate(savedInstanceState)
        preferences = readPreferences()
        cfg = ShellConfig.from(intent)
        // An interrupted permission dialog returns an empty result, distinct from an actual refusal.
        cameraAsk = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            cameraAnswered(it[Manifest.permission.CAMERA])
        }
        noticesAsk = registerForActivityResult(ActivityResultContracts.RequestPermission()) { Log.i(TAG, "notices ${if (it) "allowed" else "not allowed"}") }
        enableEdgeToEdge()
        volumeControlStream = AudioManager.STREAM_MUSIC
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
            if (intent.action == Intent.ACTION_VIEW && Links.isNewLaunch(savedInstanceState != null, intent.flags)) {
                Links.translate(intent.dataString, cfg.liveOrigin)?.let { useGameLanguage(it.entryLanguage()) }
            }
            showUpdateScreen(pkg?.packageName)
            keepSplash = false
            return
        }

        if (Links.isNewLaunch(savedInstanceState != null, intent.flags) && toWebsite(intent)) {
            finish()
            return
        }

        // what needs no web engine; the rest waits for it and for the disk, side by side ([begin])
        haptics = Haptics(this, BuildConfig.DEBUG)
        pads = Pads(this, BuildConfig.DEBUG) { table -> if (webView != null) bridge.event("pads.changed", table) }
        pads.start()
        share = Share(this, BuildConfig.DEBUG) { gameStrings.getString(R.string.share_copy) }
        qr = QrPicker(this) { foreground && !destroyed }
        rooms = RoomKeeper(applicationContext)
        // Capture this before onStart cancels the room notices. A launcher restart after Android reclaimed
        // the process can lack both a saved activity and the WebView's last localStorage write.
        val seat = when {
            savedInstanceState != null -> savedInstanceState.getString(ROOM)?.let {
                Room.Seat(it, savedInstanceState.getLong(ROOM_UNTIL), cfg.liveOrigin)
            }
            intent.action == Intent.ACTION_MAIN -> rooms.interrupted()
            else -> null
        }
        power = Power(applicationContext, send = { ev, data -> if (webView != null) bridge.event(ev, data) }, changed = { race.apply() })
        race = RaceMode(this, power, tvHz = { tv?.hz ?: 0f }) { webView }
        power.start()
        sound = Sound(applicationContext, onOther = ::otherMusic, onPause = { if (it) pauseInactive(PauseWhy.SOUND) else resumeInactive(PauseWhy.SOUND) })
        // a TV's game mode: no picture processing between the kart and the eye, for as long as the game is up
        if (form == "tv" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) window.setPreferMinimalPostProcessing(true)

        var waiting = 2
        val ready = { if (--waiting == 0 && !destroyed) begin(savedInstanceState != null, seat) }
        saveWriter.execute {
            val shippedList = try { assets.open("site/bundle.json").use { it.readBytes().toString(Charsets.UTF_8) } } catch (e: Exception) { null }
            val saves = SaveStore(File(filesDir, "save"), saveWriter)
            val copies = GameVersions(shippedList, File(noBackupFilesDir, "game"), cfg.liveOrigin, cfg.updates,
                post = { fn -> main.post { if (!destroyed) fn() } }, log = { Log.i(TAG, it) })
            main.post { store = saves; versions = copies; ready() }
        }
        startEngine(ready)
    }

    /**
     * Starts the web engine without holding up the main thread more than it must. Nothing else of android.webkit may be
     * used before [done]. If it cannot be started this way, or says nothing for long, the first WebView starts it, as it
     * always did.
     */
    private fun startEngine(done: () -> Unit) {
        var told = false
        val once = { if (!told) { told = true; done() } }
        if (!cfg.earlyEngine) { main.post(once); return }
        try {
            val config = WebViewStartUpConfig.Builder { task -> thread(name = "webview-start") { task.run() } }.build()
            WebViewCompat.startUpWebView(applicationContext, config, object : WebViewOutcomeReceiver<WebViewStartUpResult, WebViewStartupException> {
                override fun onResult(result: WebViewStartUpResult) = once()
                override fun onError(error: WebViewStartupException) { Log.w(TAG, "web engine: ${error.message}"); once() }
            })
            main.postDelayed({ once() }, ENGINE_WAIT_MS)
        } catch (e: Exception) {
            Log.w(TAG, "web engine: ${e.message}")
            main.post(once)
        }
    }

    /** The engine and the files are there: the first page. */
    private fun begin(restored: Boolean, seat: Room.Seat?) {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        site = SiteAssets(assets, versions, cfg)
        bundledBuild = versions.shipped.sha
        serviceWorkerClient()
        shell = Shell(versions, cfg.startPath, effects)
        networkUp = watchNetwork()
        shell.onNetwork(connected)
        device = DeviceInfo(applicationContext, versions) { state -> if (webView != null) bridge.event("device.changed", state) }
        shortcuts = Shortcuts(applicationContext, site::file)
        edition = Distribution(this, object : DistributionHost {
            override val racing get() = shell.lastScreen == "race"
            override val onTitle get() = foreground && shell.onMenu
            override val metered get() = versions.metered
            override val origin get() = cfg.liveOrigin
            override fun event(name: String, data: JSONObject) { if (webView != null) bridge.event(name, data) }
            override fun offer(version: String, yes: () -> Unit, no: () -> Unit) =
                showOffer(gameStrings.getString(R.string.app_new_line, version), yes, no)
            override fun open(link: String) { if (webView == null) launchUrl = link else deliverLink(Links.Link(link, "store")) }
            override fun post(fn: () -> Unit) { main.post { if (!destroyed) fn() } }
        })
        // A link opens once. The activity rebuilt after process death or a configuration change, or relaunched from
        // Recents, gets the original VIEW intent back: that link was already handled (or is long gone).
        if (Links.isNewLaunch(restored, intent.flags)) {
            takeLink(intent, warm = false)
        } else if (intent.action == Intent.ACTION_VIEW) {
            Log.i(TAG, "link: not reopened (${if (restored) "restored" else "from Recents"})")
            consumeLink()
        }
        problems = Problems.start(applicationContext, cfg, versions, form, saveWriter, main) { bridge.installScriptSoon() }
        if (seat != null) launchUrl = seat.launch(cfg.liveOrigin, System.currentTimeMillis(), launchUrl)
        createWebView()
        if (canPlayOnTv) tv = TvDisplay(this, tvHost, BuildConfig.DEBUG).also { it.start() }
        tvFront() // the focus can come while the engine is still starting
        insets()
        onBackPressedDispatcher.addCallback(this, back)
        if (started) watchScreenshots(true) // onStart usually ran before the engine finished
        else { // left again within the blink of the start
            problems.state("background")
            webView?.onPause()
            stoppedAt = SystemClock.elapsedRealtime()
            shell.onBackground()
        }
        shell.start()
    }

    private fun roomLink(code: String) = cfg.liveOrigin + "/" + Room.back(code)

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (!::rooms.isInitialized) return
        rooms.room?.let { outState.putString(ROOM, it.code); outState.putLong(ROOM_UNTIL, System.currentTimeMillis() + it.holdMs) }
    }

    /** Somebody else's music started or stopped while the game is up. */
    private fun otherMusic(on: Boolean) {
        if (webView == null) return // the first page's snapshot has it
        bridge.event("audio.otherPlaying", JSONObject().put("on", on))
        bridge.installScriptSoon()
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
        watchHang(wv)
        wv.setNetworkAvailable(networkUp)
        wv.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> if (racing) gestureExclusion() }
        root.addView(wv, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        webView = wv
        bridge = Bridge(wv, cfg.allowedOrigins, this)
        bridge.attach()
        wv.requestFocus()
    }

    private fun watchHang(wv: WebView) =
        Hang.watch(wv, counts = { foreground && shell.phase == Shell.Phase.READY }) { Log.e(TAG, "the page does not answer: starting it again") }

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
            device.pageStarted()
            haptics.stop("new page")
            pads.stopAll("new page")
            pads.lightsOff()
            race.stop()
            back.isEnabled = false
            keepSplash = false
            committed = true
            tv?.page(null)
            scanning = false
            denyCamera("new page")
            qr.discard()
            screenDefaults()
            Log.i(TAG, "page committed: $currentOrigin")
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (view !== webView || !request.isForMainFrame) return
            shell.onMainFrameError("${error.errorCode} ${error.description}")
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
            val screen = shell.lastScreen
            haptics.stop("renderer gone")
            pads.stopAll("renderer gone")
            back.isEnabled = false
            // a link still waiting for the dead page's hello rides in the next page's snapshot instead
            bridge.queuedLink()?.let { launchUrl = it; Log.i(TAG, "link: for the next page (renderer gone before hello)") }
            if (launchUrl == null) rooms.room?.let { launchUrl = roomLink(it.code); Log.i(TAG, "link: the next page goes back to the room") }
            if (!started) rooms.pageGone()
            bridge.detach()
            (view.parent as? ViewGroup)?.removeView(view) // it may be on the TV
            view.destroy()
            webView = null
            tv?.pageEnded()
            // No page is committed now: a link that arrives before the next commit waits as launchUrl, not in a queue
            // the next page's start would clear.
            committed = false
            createWebView() // empty until the controller loads into it
            // The dead page's race settings go with it: free to turn, may sleep, no gesture strips, no camera ask.
            scanning = false
            denyCamera("renderer gone")
            qr.discard()
            screenDefaults()
            race.stop()
            race.newView()
            if (!started) {
                // In the background (the system takes a hidden renderer back under memory pressure): the new, empty
                // WebView stays paused like the old one was, and the reload waits until the player comes back.
                webView?.onPause()
                Log.i(TAG, "renderer gone in the background: reload when the app comes back")
            }
            problems.pageEnded(Problems.renderer(this@MainActivity, detail, away = !started, screen)) // before the next page is loaded, which is told
            shell.onRendererGone(detail.didCrash())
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
     * nothing on TV), the game's own website included; every other scheme is dropped.
     */
    private fun navigationLock(url: Uri, mainFrame: Boolean): Boolean {
        val origin = Origins.of(url)
        if (origin != null && origin in cfg.allowedOrigins) return false
        if (mainFrame && url.scheme == "https") openBrowser(url)
        else Log.i(TAG, "dropped navigation to ${url.scheme}: (main frame $mainFrame)")
        return true
    }

    private fun openBrowser(url: Uri): Boolean {
        if (form == "tv" || url.scheme != "https") return false
        if (!sideEffectAllowed("app.openExternal")) return false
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

    /** Side effects (browser, share sheet, save picture) only in the foreground, and each at most once per 2 s. The share
     *  sheet needs no gap: there is one at a time, and only the player closes it (amendment 68). */
    private fun sideEffectAllowed(cmd: String): Boolean {
        if (!foreground) return false
        if (cmd == "share.open" || cmd == "share.video") return true
        val now = SystemClock.elapsedRealtime()
        if (now - (lastSideEffect[cmd] ?: -SIDE_EFFECT_GAP_MS) < SIDE_EFFECT_GAP_MS) return false
        lastSideEffect[cmd] = now
        return true
    }

    // ---- Bridge host ------------------------------------------------------------------------------------------------

    private fun caps(): JSONArray {
        val caps = JSONArray().put("store").put("insets").put("motionGranted").put("links").put("keepAwake").put("deviceInfo").put("problems").put("graphicsLost")
        if (versions.enabled) caps.put("updates").put("updates.kept")
        if (form != "tv") {
            caps.put("openExternal").put("cameraAccess").put("share").put("chrome").put("firstName").put("qrPhoto")
            if (edition.scanner != null) caps.put("qrSystem")
        }
        if (form != "tv" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) caps.put("saveImage")
        if (form == "phone" || form == "tablet") {
            caps.put("orientation").put("shareVideo")
            // Phones only, and never a window beside another app. The game asks the player to turn a tablet.
            if (form == "phone" && !isInMultiWindowMode) caps.put("orientation.lock")
        }
        if (canPlayOnTv) caps.put("externalDisplay").put("display.controller").put("display.automatic")
        if (canSeeScreenshots()) caps.put("screenshots")
        if (haptics.available) caps.put("haptics")
        // Controllers come and go while a page is open, and caps are read once per page: the page rumbles a pad
        // through the app only when pads.changed says it can, so announcing this with no pad connected changes nothing.
        caps.put("padRumble")
        if (pads.hasLights) caps.put("padLights")
        caps.put("rooms").put("audioMix").put("power").put("frameRate")
        if (power.hasModes) caps.put("gameMode")
        if (form != "tv") caps.put("shortcuts")
        if (form != "tv" && shortcuts.canPin) caps.put("shortcuts.pin")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && form != "tv") caps.put("backPreview")
        for (what in pickers.offered) caps.put("system.$what")
        for (c in edition.caps) caps.put(c)
        return caps
    }

    private val pickers by lazy { Pickers(this, form) }

    private val canPlayOnTv by lazy { TvDisplay.supported(this, form) }

    /** The player cookie an earlier build of the app, which loaded the site, was given. */
    private val oldPlayer: String? by lazy {
        CookieManager.getInstance().getCookie(cfg.liveOrigin)?.split("; ")?.firstOrNull { it.startsWith("bk_player=") }?.substringAfter('=')
    }

    override fun snapshot(): JSONObject = JSONObject()
        .put("platform", "android")
        .put("os", "android")
        .put("form", form)
        .put("store", BuildConfig.STORE)
        .put("shellVersion", BuildConfig.VERSION_NAME)
        .put("shellBuild", BuildConfig.VERSION_CODE.toString())
        .put("caps", caps())
        .put("units", preferences.units ?: JSONObject.NULL)
        .put("region", preferences.region ?: JSONObject.NULL)
        .put("regionOverride", preferences.regionOverride ?: JSONObject.NULL)
        .put("languages", JSONArray(preferences.languages))
        .put("liveOrigin", cfg.liveOrigin)
        .put("player", oldPlayer ?: JSONObject.NULL)
        .put("bundledBuild", bundledBuild)
        .put("kept", versions.visiting != null)
        .put("launchUrl", launchUrl ?: JSONObject.NULL)
        .put("insets", insetsCss)
        .put("problems", problems.pending())
        .put("trail", problems.lastTrail ?: JSONObject.NULL)
        .put("otherAudio", sound.other)

    override fun save(): String = store.snapshotJson()

    override fun onCommand(cmd: String, args: JSONObject, id: Long?, origin: String): Boolean {
        when (cmd) {
            "app.hello", "app.boot", "app.bootFailed", "app.ready" -> {
                if (cmd != "app.hello" || BuildConfig.DEBUG) Log.i(TAG, "$cmd from $origin ${if (args.length() > 0) args else ""}")
                shell.onMessage(cmd, args.optString("reason") + " " + args.optString("detail"))
                // A reload can have an old document-start snapshot. Send the current state at hello, before the
                // title can play, and repeat held pauses at ready for pages that start listening later.
                if (cmd == "app.hello") bridge.event("audio.otherPlaying", JSONObject().put("on", sound.other))
                if (cmd == "app.hello" || cmd == "app.ready") {
                    if (!started) bridge.event("app.pause", JSONObject().put("reason", "background"))
                    if (pauseWhy.isNotEmpty()) {
                        if (started && cmd == "app.ready") problems.state("inactive")
                        bridge.event("app.pause", JSONObject().put("reason", "inactive"))
                    }
                }
                // A warm link can be deferred until a race ends. Follow the page that actually started.
                if (cmd == "app.ready") useGameLanguage(args.opt("language") as? String)
                if (cmd == "app.ready" && shell.onMenu) edition.screen()
                if (cmd == "app.ready" && launchUrl != null) {
                    Log.i(TAG, "link: launchUrl delivered")
                    launchUrl = null
                    bridge.installScript() // at once: a reload the page starts next must not route the link again
                }
                // insets can change between the snapshot and the page's first message; hand over the current ones
                if (cmd == "app.hello") {
                    bridge.event("screen.insets", insetsCss)
                    bridge.event("pads.changed", pads.table())
                    power.tell()
                    tv?.hello()
                }
            }
            "app.graphicsLost" -> {
                Log.i(TAG, "$cmd from $origin")
                shell.onMessage(cmd)
            }
            "app.state" -> {
                shell.lastScreen = args.optString("screen").ifEmpty { null }
                // Older game copies only reported the screen, without a scanning flag.
                scanning = shell.lastScreen == "onlineJoin" && args.optBoolean("scanning", true)
                if (!scanning) denyCamera("left the scanner")
                if (shell.lastScreen != "onlineJoin" || scanning) qr.discard()
                // over the network: other players, or phones that steer a race on the TV
                networkRace = args.opt("mode") == "online" || form == "tv"
                if (started) race.screen(shell.lastScreen, networkRace)
                shell.lastScreen?.let { tv?.page(it) }
                if (shell.lastScreen != null) edition.screen()
                if (scriptStale && shell.lastScreen != "race") {
                    scriptStale = false
                    Log.i(TAG, "snapshot refresh after the race")
                    bridge.installScriptSoon()
                }
            }
            "problems.taken", "problems.trail", "problems.sharing" -> problems.onCommand(cmd, args)
            "app.setBackHandling" -> back.isEnabled = args.optBoolean("on", false)
            "screen.orientation" -> orientation(args.opt("lock") as? String ?: return true)
            "screen.frameRate" -> race.cap((args.opt("hz") as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return true)
            "room.state" -> rooms.state(Room.of(args.optJSONObject("room")))
            "shortcuts.state" -> if (form != "tv") shortcuts.set(args)
            "shortcut.pin" -> {
                val reply = bridge.current ?: return true
                if (id == null) return true
                if (form == "tv" || !sideEffectAllowed(cmd)) return false
                if (shortcuts.pin(args.optString("track"), args.optString("name"))) bridge.reply(reply, id, JSONObject().put("result", "asked"))
                else bridge.error(reply, id, "failed", "not pinned")
            }
            "system.open" -> {
                val reply = bridge.current ?: return true
                if (id == null) return true
                if (!sideEffectAllowed(cmd)) bridge.error(reply, id, "denied", "not now")
                else if (pickers.open(args.optString("what"))) bridge.reply(reply, id, JSONObject())
                else bridge.error(reply, id, "unsupported", "system.open")
            }
            "pad.light" -> {
                val slot = (args.opt("slot") as? Number)?.toInt()?.takeIf { it in 0..7 } ?: return true
                pads.light(slot, (args.opt("player") as? Number)?.toInt()?.takeIf { it in 1..4 }, PadLights.color(args.opt("color")))
            }
            "display.use" -> tv?.use(args) ?: return false
            "display.controls" -> tv?.controls(args) ?: return false
            // Debug builds, never announced: press the controller from a script
            "debug.tvButton" -> if (BuildConfig.DEBUG) tv?.press(args.optString("name")) else return false
            "screen.chrome" -> chrome(args.opt("racing") as? Boolean ?: return true)
            "screen.keepAwake" -> keepAwake(args.opt("on") as? Boolean ?: return true)
            "share.open", "share.video", "media.saveImage" -> {
                if (form == "tv" || (cmd == "media.saveImage" && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q)) return false
                if (cmd == "share.video" && form != "phone" && form != "tablet") return false
                val reply = bridge.current ?: return true
                if (id == null) return true
                // a sheet already open: present but not right now (3.2, as iOS); background, or a picture saved twice within 2 s: denied
                if (share.busy) {
                    bridge.error(reply, id, "unavailable", "busy")
                    return true
                }
                if (!sideEffectAllowed(cmd)) {
                    bridge.error(reply, id, "denied", "not now")
                    return true
                }
                val answer = { o: Share.Outcome ->
                    if (o.result != null) bridge.reply(reply, id, o.value())
                    else bridge.error(reply, id, o.code ?: "failed", o.message)
                }
                when (cmd) {
                    "share.open" -> share.open(args, answer)
                    "share.video" -> share.video(args, answer)
                    else -> share.saveImage(args, answer)
                }
            }
            "store.set" -> storeSet(args)
            "haptic.play" -> {
                val fx = args.opt("fx") as? String ?: return true
                val k = (args.opt("k") as? Number)?.toDouble()?.takeIf { it.isFinite() } ?: return true
                haptics.play(fx, k.coerceIn(0.0, 1.0), args.optBoolean("hard", false), tv?.touched ?: webView)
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
            "identity.firstName" -> {
                val reply = bridge.current ?: return true
                if (id == null) return true
                if (args.length() > 0) bridge.error(reply, id, "invalid", cmd)
                else {
                    val offer = PlayerName.offer(form, shell.lastScreen, foreground && hasWindowFocus()) { PlayerName.device(this) }
                    if (offer == null) bridge.error(reply, id, "denied", "not now")
                    else bridge.reply(reply, id, offer)
                }
            }
            "device.info" -> {
                val reply = bridge.current ?: return true
                if (id == null) return true
                if (args.length() > 0) bridge.error(reply, id, "invalid", cmd)
                else device.answer(ViewCompat.getDisplay(root)?.let { d -> d.supportedModes.maxOfOrNull { it.refreshRate } }) { if (webView != null) bridge.reply(reply, id, it) }
            }
            "device.now" -> {
                val reply = bridge.current ?: return true
                if (id != null) bridge.reply(reply, id, power.current(form))
            }
            "update.get" -> {
                if (!versions.enabled) return false
                val reply = bridge.current ?: return true
                if (id == null) return true
                val kept = GameVersions.keptRace(args)
                if (kept == null) {
                    bridge.error(reply, id, "invalid", cmd)
                    return true
                }
                var told = 0L
                versions.update(online = true, kept = kept.ifEmpty { null }, progress = { done, total ->
                    val now = SystemClock.elapsedRealtime()
                    if (done == total || now - told >= 100) {
                        told = now
                        bridge.event("update.progress", JSONObject().put("done", done).put("total", total))
                    }
                }) { result ->
                    if (webView != null) bridge.reply(reply, id, JSONObject().put("result", result))
                    if (result == "store") edition.needed() // only a newer app can go online
                }
            }
            "update.use" -> {
                val link = if (args.has("url")) Links.liveLink(args.opt("url") as? String, cfg.liveOrigin) else null
                if (args.has("url") && link == null) Log.w(TAG, "update.use ignored: not a game link")
                else if (!shell.use { if (link != null) launchUrl = link }) Log.i(TAG, "update.use: no other version is ready")
            }
            "camera.status", "camera.openSettings", "qr.photo", "qr.scan" -> {
                if (form == "tv" || (cmd == "qr.scan" && edition.scanner == null)) return false
                val reply = bridge.current ?: return true
                when {
                    id == null -> {}
                    args.length() != 0 || origin != currentOrigin || shell.lastScreen != "onlineJoin" || scanning ->
                        bridge.error(reply, id, "invalid", cmd)
                    cmd == "camera.status" -> cameraStatus { bridge.reply(reply, id, it) }
                    askingCamera || !hasWindowFocus() || !sideEffectAllowed(cmd) ->
                        bridge.error(reply, id, "denied", cmd)
                    cmd == "qr.scan" && !mayDelegate(cameraState()) -> bridge.reply(reply, id, QrPicker.failed("unavailable"))
                    cmd == "qr.photo" || cmd == "qr.scan" -> {
                        val scanner = if (cmd == "qr.scan") edition.scanner else null
                        qr.open(scanner) { bridge.reply(reply, id, it) }
                    }
                    cameraState() != "denied" -> bridge.error(reply, id, "denied", cmd)
                    else -> try {
                        qr.discard()
                        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
                        bridge.reply(reply, id, JSONObject())
                    } catch (_: Exception) {
                        bridge.error(reply, id, "failed", cmd)
                    }
                }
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
            else -> {
                val reply = bridge.current ?: return false
                return edition.command(cmd, args) { value -> if (id != null && webView != null) bridge.reply(reply, id, value) }
            }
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
     * the next page's snapshot. The page decides what it means and when, and never interrupts a race for it.
     */
    private fun takeLink(intent: Intent?, warm: Boolean) {
        if (intent?.action != Intent.ACTION_VIEW) return
        if (warm && toWebsite(intent)) return consumeLink()
        consumeLink()
        val link = Links.translate(intent.dataString, cfg.liveOrigin)
        if (link == null) {
            Log.i(TAG, "link: ignored ${intent.data?.scheme}://${intent.data?.host} link")
            return
        }
        Log.i(TAG, "link: received (${link.source}, ${if (warm) "warm" else "cold"})")
        if (!warm || webView == null) {
            launchUrl = link.url
            useGameLanguage(link.entryLanguage())
            return
        }
        deliverLink(link)
    }

    /**
     * A link to the website's front page or a card image goes to the browser. The front page and a room link (`/?room=`) share the
     * path that the manifest's filter matches, and before Android 15 no filter can tell them apart. Named, because the
     * system would hand the link straight back to this app. False when it is no such link, or there is no browser (a TV).
     */
    private fun toWebsite(intent: Intent): Boolean {
        if (intent.action != Intent.ACTION_VIEW || !Links.isWebsite(intent.dataString)) return false
        val browser = CustomTabsClient.getPackageName(this, null) ?: return false
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, intent.data).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(browser))
            Log.i(TAG, "link: the website, on to $browser")
            true
        } catch (e: ActivityNotFoundException) { false }
    }

    /** The activity's intent no longer carries the link, so nothing that reads it later opens the link again. */
    private fun consumeLink() {
        setIntent(Intent(intent).setData(null).setAction(Intent.ACTION_MAIN))
    }

    private fun deliverLink(link: Links.Link) {
        if (destroyed || webView == null) return
        if (!shell.blind && (bridge.helloSeen || committed)) { // a page without a picture is not coming back
            Log.i(TAG, "link: link.open to the page${if (bridge.helloSeen) "" else " (after its hello)"}")
            bridge.event("link.open", JSONObject().put("url", link.url).put("source", link.source))
        } else {
            Log.i(TAG, "link: for the next page")
            launchUrl = link.url
            bridge.installScript()
        }
    }

    // ---- Camera (3.6.9): only for the QR scan on the online join screen -------------------------------------------

    private fun canGrantCamera(request: PermissionRequest): Boolean {
        val origin = Origins.of(request.origin?.toString())
        return request.resources.toList() == listOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE) &&
            origin != null && origin in cfg.allowedOrigins && origin == currentOrigin &&
            scanning && shell.lastScreen == "onlineJoin" && form != "tv" && foreground && webView != null
    }

    private fun cameraRequest(request: PermissionRequest) {
        if (!canGrantCamera(request)) {
            Log.i(TAG, "denied web permission ${request.resources.joinToString()} for ${request.origin} (screen ${shell.lastScreen})")
            request.deny()
            return
        }
        denyCamera("a newer request")
        if (cameraState() == "restricted") return request.deny()
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            Log.i(TAG, "camera granted to the join screen")
            request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            return
        }
        pendingCamera = request
        if (askingCamera) return
        askingCamera = true
        Log.i(TAG, "camera: asking the player")
        try { cameraAsk.launch(arrayOf(Manifest.permission.CAMERA)) }
        catch (_: ActivityNotFoundException) { cameraAnswered(null) }
    }

    // A false rationale flag can also mean "never asked". Only offer Settings after an actual refusal.
    private var cameraRefused = false
    private fun cameraState(): String {
        val permission = Manifest.permission.CAMERA
        try {
            if (packageManager.isPermissionRevokedByPolicy(permission, packageName) ||
                getSystemService(DevicePolicyManager::class.java)?.getCameraDisabled(null) == true) return "restricted"
        } catch (_: SecurityException) { return "unknown" }
        if (checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) {
            cameraRefused = false
            return "granted"
        }
        return if (!cameraRefused || shouldShowRequestPermissionRationale(permission)) "prompt" else "denied"
    }

    private fun mayDelegate(state: String) = !askingCamera && cameraRefused && (state == "prompt" || state == "denied")

    private fun cameraStatus(reply: (JSONObject) -> Unit) {
        val state = cameraState()
        val scanner = edition.scanner
        if (scanner == null || !mayDelegate(state)) return reply(JSONObject().put("state", state))
        scanner.available { available ->
            if (!destroyed) {
                val now = cameraState()
                val answer = JSONObject().put("state", now)
                if (available && mayDelegate(now)) answer.put("scanner", true)
                reply(answer)
            }
        }
    }

    private fun cameraAnswered(granted: Boolean?) {
        askingCamera = false
        cameraRefused = granted == false
        if (granted != true) return denyCamera(if (cameraRefused) "the player said no" else "request interrupted")
        // The permission activity may deliver its answer just before onResume.
        if (foreground) finishCameraRequest()
    }

    private fun finishCameraRequest() {
        val request = pendingCamera ?: return
        if (askingCamera) return
        if (!canGrantCamera(request) || checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
            return denyCamera("no longer allowed")
        pendingCamera = null
        request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
    }

    private fun denyCamera(why: String) {
        val r = pendingCamera ?: return
        pendingCamera = null
        Log.i(TAG, "camera request dropped: $why")
        try { r.deny() } catch (_: Exception) {}
    }

    // ---- Screen commands (3.6.8) ------------------------------------------------------------------------------------

    /**
     * `screen.orientation`: held sideways for a race on phones; never on TV, ChromeOS, or beside another app. Nor on a
     * tablet: Android does not turn a large screen for an app, so one that is held upright shows the race as a band
     * across a black screen.
     */
    private fun orientation(lock: String) {
        wantedLock = lock
        if (form != "phone") return
        val want = if (lock == "landscape" && !isInMultiWindowMode && tv?.away != true) // the controller works either way up
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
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
        val wv = tv?.touched ?: webView ?: return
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

    private var awake = false

    /** `screen.keepAwake`: the screen stays on while the page asks (a race), on every form. With the game on a TV it always does:
        a phone that goes to sleep ends the cast, and turns the picture on a cable off. */
    private fun keepAwake(on: Boolean) {
        awake = on
        if (on || tv?.away == true) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private val tvHost = object : TvDisplay.Host {
        override val game get() = webView
        override val home get() = root
        override fun intercept(request: WebResourceRequest) = site.intercept(request)
        override fun event(name: String, data: JSONObject) { if (webView != null) bridge.event(name, data) }
        override fun pauseRace() {
            event("app.pause", JSONObject().put("reason", "overlay"))
            // with the window's focus gone or a call coming in, the end of that brings the sound back
            if (foreground && pauseWhy.isEmpty()) event("app.resume", JSONObject().put("reason", "overlay"))
        }
        override fun laidOut() { if (racing) gestureExclusion() }
        override fun watch(view: WebView) = watchHang(view)
        override fun moved() {
            val wv = webView ?: return
            offer?.let { // the offer's screen stays on the phone, over the controller, or over the game's place
                (it.tag as View).bringToFront()
                wv.visibility = if (tv?.away == true) View.VISIBLE else View.INVISIBLE
            }
            orientation(wantedLock)
            keepAwake(awake)
            gestureExclusion()
            sendInsets()
            race.apply()
        }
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
        override fun load(url: String, changed: Boolean) {
            val wv = webView ?: return
            if (changed) wv.clearCache(true) // caches only, never the storage
            scriptStale = false
            committed = false
            bridge.installScript()
            device.loading()
            wv.loadUrl(url)
        }
        override fun after(ms: Long, fn: () -> Unit): () -> Unit {
            val r = Runnable(fn)
            main.postDelayed(r, ms)
            return { main.removeCallbacks(r) }
        }
        override val front get() = foreground
        override fun restart(asked: Boolean): Boolean {
            if (!again) {
                if (!asked && !restarts.may()) return false
                again = true
                problem("reloaded", "", "webgl")
                problems.restarting()
            }
            // once everything the game has saved is on the disk, unless the player has left meanwhile: then when they are back
            saveWriter.execute { main.post { if (foreground && !destroyed) startAgain() } }
            return true
        }
        override fun stopped(on: Boolean) {
            if (on && committed) { // a page that has only lost its picture still plays its music
                tv?.pageEnded()
                webView?.loadUrl("about:blank")
            }
            showStopped(on)
            if (on) problems.send() // no page is coming to take them
        }
        override fun problem(kind: String, message: String, reason: String?) = problems.note(kind, JSONObject().put("message", message).put("reason", reason).put("ran", versions.running.sha).put("copy", DeviceInfo.copy(versions)))
        override fun log(message: String) { Log.i(TAG, "load: $message") }
    }

    /** Ends this process for a new one, where the picture works again. A link that no page has taken goes along, or else the
        friends' room the player is in. */
    private fun startAgain() {
        val link = launchUrl ?: rooms.room?.let { roomLink(it.code) }
        Log.i(TAG, "no picture: starting the app again${if (link != null) ", with a link" else ""}")
        haptics.stop("starting again")
        pads.stopAll("starting again")
        tv?.close()
        startActivity(RestartActivity.intent(this, link, cfg.liveOrigin))
    }

    private fun watchNetwork(): Boolean {
        val cm = getSystemService(ConnectivityManager::class.java) ?: return true
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                val up = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                    caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                val metered = !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
                val there = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                main.post { versions.metered = metered; setNetwork(up, there) }
            }
            override fun onLost(network: Network) { main.post { setNetwork(false, false) } }
        }
        cm.registerDefaultNetworkCallback(cb)
        networkCallback = cb
        val caps = cm.activeNetwork?.let { cm.getNetworkCapabilities(it) }
        connected = caps != null
        return caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
    }

    private fun setNetwork(up: Boolean, there: Boolean) {
        if (destroyed) return
        if (there != connected) {
            connected = there
            shell.onNetwork(there)
        }
        if (up == networkUp) return
        networkUp = up
        webView?.setNetworkAvailable(up)
    }

    // ---- Lifecycle --------------------------------------------------------------------------------------------------

    /** Android 14 tells an app that a screenshot of it was taken: only the fact, never the picture. Phones and tablets. */
    private fun canSeeScreenshots() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && (form == "phone" || form == "tablet")

    /** An Activity.ScreenCaptureCallback while the app is on the screen; older Androids do not know the class. */
    private var screenshots: Any? = null

    private fun watchScreenshots(on: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || !canSeeScreenshots()) return
        (screenshots as? Activity.ScreenCaptureCallback)?.let { unregisterScreenCaptureCallback(it) }
        screenshots = if (!on) null else Activity.ScreenCaptureCallback { if (webView != null) bridge.event("app.screenshot") }
            .also { registerScreenCaptureCallback(mainExecutor, it) }
    }

    override fun onStart() {
        super.onStart()
        started = true
        if (::pads.isInitialized) pads.visible(true)
        if (::sound.isInitialized) sound.start() // before the page hears that it is back, and makes a sound itself
        if (webView != null) watchScreenshots(true)
        if (::rooms.isInitialized) askForNotices = rooms.shouldAsk(rooms.back())
        val wv = webView ?: return
        wv.onResume()
        wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
        if (stoppedAt > 0) {
            bridge.event("app.resume", JSONObject().put("reason", "background"))
            if (PauseWhy.SOUND in pauseWhy) bridge.event("app.pause", JSONObject().put("reason", "inactive")) // back, but in the middle of a call
            shell.onForeground(SystemClock.elapsedRealtime() - stoppedAt) // also the restart after a crash stop, or of a page that ended meanwhile
            race.screen(shell.lastScreen, networkRace)
            stoppedAt = 0
        }
    }

    override fun onResume() {
        super.onResume()
        foreground = true
        if (::shell.isInitialized) shell.onFront()
        finishCameraRequest()
        if (::qr.isInitialized) qr.resume()
        if (::power.isInitialized) power.resumed()
        if (::shell.isInitialized && shell.onMenu) edition.screen()
        if (askForNotices) {
            askForNotices = false
            noticesAsk.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        // back from a pause; with the shade or a dialog still over the window, the resume waits for its focus
        if (hasWindowFocus()) resumeInactive(PauseWhy.WINDOW)
        tvFront()
    }

    override fun onPause() {
        foreground = false
        pauseInactive(PauseWhy.WINDOW)
        tvFront()
        super.onPause()
    }

    /**
     * app.pause {inactive}: the player is not looking at the game. onPause covers leaving the app; on Android 10+ the
     * notification shade, a system dialog, or another app's window taking focus beside ours only takes the window's
     * focus, so that counts too (the page pauses a local race on every reason). [Sound] has reasons of its own.
     */
    private fun pauseInactive(why: PauseWhy) {
        if (!pauseWhy.add(why) || pauseWhy.size > 1 || webView == null) return
        if (started) problems.state("inactive")
        haptics.stop("pause")
        pads.stopAll("pause")
        tv?.release()
        bridge.event("app.pause", JSONObject().put("reason", "inactive"))
    }

    private fun resumeInactive(why: PauseWhy) {
        if (!pauseWhy.remove(why) || pauseWhy.isNotEmpty() || webView == null) return
        if (started) problems.state("active")
        bridge.event("app.resume", JSONObject().put("reason", "inactive"))
    }

    override fun onStop() {
        started = false
        denyCamera("backgrounded")
        if (::pads.isInitialized) pads.visible(false)
        watchScreenshots(false)
        webView?.let {
            bridge.event("app.pause", JSONObject().put("reason", "background"))
            it.onPause() // drives document.hidden; never pauseTimers(), which is process-wide
            tv?.background() // Android leaves the last picture on the TV; without this window it shows the phone again
            stoppedAt = SystemClock.elapsedRealtime()
            problems.state("background")
            shell.onBackground()
            race.stop()
            // hidden pages are the first to go when memory is short: not this one, while friends are on their way
            if (!isFinishing && !isChangingConfigurations && rooms.leave(cfg.liveOrigin)) it.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
            // A paused race, a cup, and a room all need this process to be here when the player returns.
            if (shell.onMenu && rooms.room == null) edition.left()
        }
        if (::sound.isInitialized) sound.stop()
        super.onStop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.action != Intent.ACTION_VIEW) return // the app's icon: a link that is still waiting for the engine stays
        setIntent(intent)
        takeLink(intent, warm = true) // consumes the link: the activity's intent keeps no VIEW data
    }

    override fun onDestroy() {
        destroyed = true
        if (::share.isInitialized) share.close()
        if (::qr.isInitialized) qr.discard()
        if (::device.isInitialized) device.close()
        pendingCamera = null
        networkCallback?.let { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(it) }
        tv?.close()
        webView?.let { bridge.detach(); root.removeView(it); it.destroy() }
        webView = null
        if (::pads.isInitialized) pads.close()
        if (::power.isInitialized) power.close()
        if (::race.isInitialized) race.stop()
        if (::edition.isInitialized) edition.close()
        if (isFinishing && ::rooms.isInitialized) RoomKeeper.quiet(applicationContext)
        if (::haptics.isInitialized) haptics.stop("closing")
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
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0 && ::sound.isInitialized) sound.touched()
        if (event.keyCode == KeyEvent.KEYCODE_BACK && (event.flags and KeyEvent.FLAG_FALLBACK) != 0) return true
        val wv = webView
        if (isPad(event) && wv != null) {
            val button = reload
            if (offer != null) return when (event.keyCode) { // either of two buttons: the D-pad moves between them
                KeyEvent.KEYCODE_BUTTON_A -> super.dispatchKeyEvent(asSelect(event))
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> super.dispatchKeyEvent(event)
                else -> true
            }
            if (button == null) wv.dispatchKeyEvent(event) // wherever it is
            else if (event.keyCode == KeyEvent.KEYCODE_BUTTON_A) button.dispatchKeyEvent(asSelect(event))
            return true
        }
        // With the game on the TV, the phone's window has the keyboard's and a remote's keys, and only the controller in it.
        if (reload == null && offer == null && !event.isSystem && tv?.key(event) == true) return true
        return super.dispatchKeyEvent(event)
    }

    /** A controller's sticks, and its D-pad where that is an axis. */
    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
        if (reload == null && offer == null && event.isFromSource(InputDevice.SOURCE_JOYSTICK) && tv?.motion(event) == true) true else super.dispatchGenericMotionEvent(event)

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN && ::sound.isInitialized) sound.touched()
        return super.dispatchTouchEvent(event)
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
        main.removeCallbacks(focusGone)
        if (hasFocus) {
            immersive()
            // The game panel can change the system's game mode without ever pausing the activity.
            if (foreground && ::power.isInitialized) power.resumed()
            if (foreground) resumeInactive(PauseWhy.WINDOW)
        } else if (foreground) {
            main.postDelayed(focusGone, FOCUS_GONE_MS)
        }
        tvFront()
    }

    /** The game may move to a TV by itself only while the player has it in front of them, with none of the app's own screens over it. */
    private fun tvFront() { tv?.front(foreground && hasWindowFocus() && offer == null && reload == null) }

    /** The focus goes for a moment while the screen turns, which must not pause a race: only a loss that lasts counts. */
    private val focusGone = Runnable { if (foreground && !hasWindowFocus()) pauseInactive(PauseWhy.WINDOW) }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val next = readPreferences()
        if (!::preferences.isInitialized || next != preferences) {
            preferences = next
            if (webView != null) refreshScriptSoon()
        }
        immersive()
        refold()
        tv?.scan() // the window itself may be on another screen now
    }

    /**
     * A folding phone is a phone when it is closed and a tablet when it is open, so the game's rules change with it: what
     * it calls itself, the room for thumbs, and whether a race may be held sideways. Only those two ever swap.
     */
    private fun refold() {
        val now = detectForm()
        if (now == form || setOf(now, form) != setOf("phone", "tablet")) return
        Log.i(TAG, "form: $form is now a $now")
        form = now
        if (now == "phone") orientation(wantedLock)
        else if (requestedOrientation != ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        if (webView == null) return
        if (racing) gestureExclusion()
        ViewCompat.requestApplyInsets(root)
        race.apply() // the inner screen has rates of its own
        bridge.event("screen.form", JSONObject().put("form", form))
        refreshScriptSoon()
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
            deviceInsets = if (form == "tv") TV_INSETS else {
                val d = resources.displayMetrics.density
                val i = wi.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
                fun px(v: Int) = Math.round(v / d * 10) / 10.0
                JSONObject().put("t", px(i.top)).put("r", px(i.right)).put("b", px(i.bottom)).put("l", px(i.left))
            }
            tv?.insets(deviceInsets)
            sendInsets()
            wi
        }
    }

    private fun sendInsets() {
        val css = if (tv?.away == true) TV_INSETS else deviceInsets
        if (css.toString() == insetsCss.toString()) return
        insetsCss = css
        Log.i(TAG, "insets $css")
        bridge.event("screen.insets", css)
        refreshScriptSoon()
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
        } catch (e: Exception) { gameStrings.getString(R.string.update_provider_fallback) }
        val line = TextView(this).apply {
            text = gameStrings.getString(R.string.update_line, name)
            setTextColor(0xCCFFFFFF.toInt())
            textSize = 17f
            gravity = Gravity.CENTER
            setPadding(0, dp(12f), 0, 0)
        }
        messageScreen(R.string.update_heading, line, R.string.update_button) { button ->
            if (!openStoreListing(id)) {
                // no store and no browser on this device: say where to update instead of a button that does nothing
                button.visibility = View.GONE
                line.text = gameStrings.getString(R.string.update_no_store, name)
            }
        }
    }

    /**
     * After repeated crashes nothing reloads by itself: what happened, and a button that starts the game again, as in
     * the iPhone app. Only a press that begins and ends on the button counts (the views' own rule), so the finger or key
     * that was steering when the game died does nothing. The empty WebView below is hidden, so it cannot take the focus.
     */
    private fun showStopped(on: Boolean) {
        reload?.let { root.removeView(it.tag as View) }
        reload = null
        offer?.let { root.removeView(it.tag as View) }
        offer = null
        webView?.visibility = if (on) View.INVISIBLE else View.VISIBLE
        if (on) {
            keepSplash = false // the crashes may have come before any page
            reload = messageScreen(R.string.stopped_heading, null, R.string.stopped_button) { shell.restartAfterStop("Reload") }
        } else webView?.requestFocus()
        tvFront()
    }

    private var offer: View? = null

    /** A newer app is there: at the title, never over anything else, with a way to leave it for later. */
    private fun showOffer(line: String, yes: () -> Unit, no: () -> Unit) {
        if (offer != null || reload != null) return
        fun close() { offer?.let { root.removeView(it.tag as View) }; offer = null; webView?.visibility = View.VISIBLE; webView?.requestFocus(); tvFront() }
        val text = TextView(this).apply { this.text = line; setTextColor(0xCCFFFFFF.toInt()); textSize = 17f; gravity = Gravity.CENTER; setPadding(0, dp(12f), 0, 0) }
        if (tv?.away != true) webView?.visibility = View.INVISIBLE // else it covers the controller, and the TV keeps its picture
        offer = messageScreen(R.string.app_new_heading, text, R.string.update_button, R.string.app_new_later to { close(); no() }) { close(); yes() }
        tvFront()
    }

    private fun dp(v: Float) = Math.round(v * resources.displayMetrics.density)

    /** One of the app's own screens over the night background: a heading, at most one line, and one button (returned). */
    private fun messageScreen(heading: Int, line: TextView?, label: Int, other: Pair<Int, () -> Unit>? = null, press: (View) -> Unit): View {
        val col = LinearLayout(this).apply {
            layoutDirection = gameStrings.resources.configuration.layoutDirection
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(32f), dp(32f), dp(32f), dp(32f))
        }
        col.addView(TextView(this).apply {
            text = gameStrings.getText(heading)
            setTextColor(0xFFFFFFFF.toInt())
            textSize = 28f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            ViewCompat.setAccessibilityHeading(this, true)
        })
        line?.let { col.addView(it) }
        fun button(label: Int, press: (View) -> Unit) = Button(this).apply {
            text = gameStrings.getText(label)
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
            isFocusableInTouchMode = ::pads.isInitialized && pads.connected
        }
        val button = button(label, press).apply { isFocusedByDefault = true; tag = col } // the tag: what to take away again
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
        row.addView(button)
        other?.let { (text, act) -> row.addView(button(text) { act() }) }
        col.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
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
        private const val SIDE_EFFECT_GAP_MS = 2_000L
        private const val ROOM = "bk.room"
        private const val ROOM_UNTIL = "bk.roomUntil"
        private const val ENGINE_WAIT_MS = 6_000L
        private const val FOCUS_GONE_MS = 400L
        /** A TV may cut off 5% at every edge and does not say so: of 960 by 540, as on Android TV. */
        private val TV_INSETS = JSONObject().put("t", 27).put("r", 48).put("b", 27).put("l", 48)
        private const val WEBVIEW_PACKAGE = "com.google.android.webview"
    }
}
