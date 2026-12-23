package com.okgodoit.billionairekart

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Presentation
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Point
import android.hardware.display.DeviceProductInfo
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.view.Display
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * Play on TV: the Android half of [TvSwitch]. The one running WebView moves into a [Presentation] on the TV and back, so
 * the race, the save, and the sound go on, and the phone shows the game's own controller page in a second WebView that
 * knows only this app. As on iPhone (apps/apple/Shared/ExternalDisplay.swift), except where Android differs:
 *
 * - A second screen can be the back of the phone. [SecondScreen.verdict] says which one is a TV.
 * - The TV's window never takes the focus. Android would send every controller and key to it, and the activity, which
 *   pauses the race when it loses the focus, would do so. The activity hands keys and sticks on ([key], [motion]).
 * - The game moves only into a window that is already on the screen, in one step. Otherwise its page is hidden for a
 *   moment, which pauses a race and silences the game.
 * - A WebView keeps the phone's density, so it is laid out at the size the page should have and scaled to the window.
 */
class TvDisplay(private val activity: Activity, private val host: Host, private val debug: Boolean) {
    interface Host {
        val game: WebView?
        /** The game's place on the phone. The controller goes there too. */
        val home: FrameLayout
        fun intercept(request: WebResourceRequest): WebResourceResponse?
        fun event(name: String, data: JSONObject)
        /** A race in progress waits for Resume, and only its sound comes back, unless something else holds that, too. */
        fun pauseRace()
        /** The controller has another size: its edges are somewhere else. */
        fun laidOut()
        /** Ends the page's process when [view] gets no answer from it: the player touches this one now. */
        fun watch(view: WebView)
        /** The game is on the other screen now: the rotation, the insets, the rates, and whether the phone may sleep. */
        fun moved()
    }

    private val main = Handler(Looper.getMainLooper())
    private val displays = activity.getSystemService(DisplayManager::class.java)
    private val power = activity.getSystemService(PowerManager::class.java)
    private val prefs by lazy { activity.getSharedPreferences("tv", Context.MODE_PRIVATE) }
    private var window: TvWindow? = null
    private var controller: Controller? = null
    private var insets = JSONObject()
    private var closed = false

    private val effects = object : TvSwitch.Effects {
        override fun after(ms: Long, fn: () -> Unit): () -> Unit {
            val r = Runnable { if (!closed) fn() }
            main.postDelayed(r, ms)
            return { main.removeCallbacks(r) }
        }
        override fun prepare() = this@TvDisplay.prepare()
        override fun open(screen: SecondScreen) = this@TvDisplay.open(screen)
        override fun move(screen: SecondScreen) = this@TvDisplay.move()
        override fun home() = this@TvDisplay.home()
        override fun resized(screen: SecondScreen) { fit(); host.moved() } // its rate may be another one, too
        override fun report(data: JSONObject) = host.event("display.changed", data)
        override fun pauseRace() = host.pauseRace()
        override fun now() = SystemClock.elapsedRealtime()
        override fun locked() = power?.isInteractive == false
        override fun log(message: String) { Log.i(TAG, message) }
    }

    private val memory = object : TvSwitch.Memory {
        override var used: String?
            get() = prefs.getString("used", null)
            set(v) { prefs.edit().putString("used", v).apply() }
        override var asks: Set<String>
            get() = prefs.getStringSet("asks", null)?.toSet() ?: emptySet()
            set(v) { prefs.edit().putStringSet("asks", v).apply() }
        override var quick: String?
            get() = prefs.getString("quick", null)
            set(v) { prefs.edit().putString("quick", v).apply() }
    }

    private val switch = TvSwitch(effects, memory, debug)
    /** The game is on the TV, and the phone is its controller. */
    val away get() = switch.away
    /** Pictures a second of the TV the game is on; 0 on the phone. */
    val hz get() = if (away) switch.screen?.hz ?: 0f else 0f
    /** What the player touches now. */
    val touched: View? get() = if (away) controller?.view else host.game

    private val listener = object : DisplayManager.DisplayListener {
        // A TV that went and came back in one go can keep its id, and then nothing about it looks new.
        override fun onDisplayAdded(id: Int) { if (away && switch.screen?.id == id) switch.windowGone("connected anew", tvGone = true); scan() }
        override fun onDisplayRemoved(id: Int) { if (away && switch.screen?.id == id) switch.windowGone("the screen is gone", tvGone = true); scan() }
        override fun onDisplayChanged(id: Int) = scan()
    }

    fun start() {
        displays?.registerDisplayListener(listener, main)
        scan()
    }

    fun close() {
        displays?.unregisterDisplayListener(listener)
        if (away) home()
        closed = true
        main.removeCallbacksAndMessages(null)
        dropController()
        window?.leave()
        window = null
    }

    // ---- which screen ------------------------------------------------------------------------------------------------

    /** Reads every screen anew: events can come late, twice, or merged, and an id can be used again. */
    fun scan() {
        if (closed || displays == null) return
        val own = ContextCompat.getDisplayOrDefault(activity).displayId
        switch.screens(displays.displays.filter { it.displayId != own }.mapNotNull(::read), own)
    }

    private val told = HashSet<String>()

    private fun read(d: Display): SecondScreen? = try {
        val size = Point()
        @Suppress("DEPRECATION") d.getRealSize(size) // the way it is turned now; there is no other call before Android 11
        val s = SecondScreen(d.displayId, d.name ?: "", kind(d), size.x, size.y, d.mode.refreshRate,
            offered = d.flags and Display.FLAG_PRESENTATION != 0, private = d.flags and Display.FLAG_PRIVATE != 0,
            on = d.isValid && d.state != Display.STATE_OFF)
        if (told.add("$s")) Log.i(TAG, "tv: found $s: ${s.verdict(debug)}")
        s
    } catch (e: RuntimeException) { // it went away while it was read
        Log.w(TAG, "tv: a screen could not be read: ${e.message}")
        null
    }

    /** `Display.getType` is hidden but open to apps (UnsupportedAppUsage, Android 8 to 17). Without it, the same word is in `toString`. */
    @SuppressLint("DiscouragedPrivateApi", "PrivateApi")
    private fun kind(d: Display): SecondScreen.Kind {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            d.deviceProductInfo?.connectionToSinkType == DeviceProductInfo.CONNECTION_TO_SINK_BUILT_IN) return SecondScreen.Kind.BUILT_IN
        val type = try { Display::class.java.getMethod("getType").invoke(d) as? Int } catch (e: ReflectiveOperationException) { null }
        return SecondScreen.Kind.of(type, d.toString())
    }

    // ---- from the activity ---------------------------------------------------------------------------------------------

    fun page(name: String?) = switch.page(name)
    fun front(on: Boolean) = switch.front(on)
    fun background() = switch.background()
    /** The game's WebView has died and is gone from the screen, or a new one is on its way. */
    fun pageEnded() = switch.pageEnded()
    fun hello() = switch.report(hello = true)
    fun use(args: JSONObject) {
        when (args.opt("target")) {
            "external" -> switch.use(true)
            "device" -> switch.use(false)
            else -> Log.i(TAG, "tv: display.use with bad arguments, dropped")
        }
    }
    fun controls(args: JSONObject) {
        val data = TvControls.of(args) ?: return Log.i(TAG, "tv: display.controls with bad arguments, dropped").let {}
        switch.controls()
        controller?.show(data)
    }

    /** A thumb can go up while something covers the phone. */
    fun release() {
        if (!away) return
        controller?.release()
        host.event("display.input", TvControls.released())
    }

    /** The phone's own insets, for the controller: `{t, r, b, l}` in CSS pixels. */
    fun insets(css: JSONObject) {
        insets = css
        controller?.insets()
    }

    /** Keys go to the phone's window. Everything the system does not want for itself is the game's. */
    fun key(event: KeyEvent): Boolean = away && host.game?.dispatchKeyEvent(event) == true

    /** Sticks and the D-pad of a controller. Not `dispatchGenericMotionEvent`, which needs a focus the TV's window never has. */
    fun motion(event: MotionEvent): Boolean = away && host.game?.onGenericMotionEvent(event) == true

    /** Debug builds: press the controller from a script (`debug.tvButton`), as on iPhone. */
    fun press(name: String) { controller?.press(name) }

    // ---- the TV's window ---------------------------------------------------------------------------------------------

    private var windows = 0

    /**
     * Android 11 remembers the size of a screen for as long as the app runs, and closes a window at once that starts with an
     * old one. After a TV had changed its size, the game could not go back to it. It remembers one size for each
     * configuration, so every window gets one of its own: a network code that no carrier has, which changes nothing else.
     * It comes from the application, because the activity's would have the phone's own size mixed in. Android 8 did not need
     * this in a test and works with it. 9 and 10 close the window in the same way and were not tried.
     */
    private fun fresh(): Context = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) activity else object : ContextWrapper(activity) {
        override fun createDisplayContext(display: Display): Context = activity.applicationContext.createDisplayContext(display)
            .createConfigurationContext(Configuration().apply { mnc = 1000 + ++windows % 1000 })
    }

    private inner class TvWindow(display: Display) : Presentation(fresh(), display, R.style.Theme_BK_Tv) {
        val frame = FrameLayout(activity)

        override fun onCreate(savedInstanceState: Bundle?) {
            super.onCreate(savedInstanceState)
            frame.setBackgroundColor(NIGHT)
            frame.clipChildren = false
            frame.layoutDirection = View.LAYOUT_DIRECTION_LTR
            setContentView(frame, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            setCancelable(false)
            val w = window ?: return
            w.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            WindowCompat.setDecorFitsSystemWindows(w, false)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                w.attributes = w.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS }
                w.setPreferMinimalPostProcessing(true) // the TV's game mode, where it has one
            }
            // a phone's desktop on the TV has bars of its own
            WindowCompat.getInsetsController(w, w.decorView).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsetsCompat.Type.systemBars())
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) { // before, a new mode closed the window
                fun Display.Mode.plain() = Mode(modeId, physicalWidth, physicalHeight, refreshRate)
                val id = SecondScreen.fasterMode(display.supportedModes.map { it.plain() }, display.mode.plain())
                if (id != 0) {
                    Log.i(TAG, "tv: asking for mode $id in place of ${display.mode}")
                    w.attributes = w.attributes.apply { preferredDisplayModeId = id }
                }
            }
            frame.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob -> if (r - l != or - ol || b - t != ob - ot) fit() }
        }

        /** The first picture is about to be drawn: from the next turn on, a view put here is on the screen at once. */
        fun whenUp(fn: () -> Unit) {
            frame.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
                override fun onPreDraw(): Boolean {
                    if (frame.viewTreeObserver.isAlive) frame.viewTreeObserver.removeOnPreDrawListener(this)
                    main.post { if (this@TvDisplay.window === this@TvWindow && frame.isAttachedToWindow) fn() }
                    return true
                }
            })
        }

        // Android closes this window by itself when the screen goes, and before Android 12 also when its size changes,
        // with onDisplayRemoved, or with only cancel. The game has to be out of it before it closes.
        override fun onDisplayRemoved() { gone("the screen is gone", tvGone = true); super.onDisplayRemoved() }
        override fun cancel() { gone("cancelled"); super.cancel() }
        override fun dismiss() { gone("dismissed"); super.dismiss() }
        // the one thing Android 17 promises when it closes the window for reasons of its own
        override fun onStop() { gone("stopped"); super.onStop() }

        /** Google Cast sends a picture only when it changes, and a TV that missed one stays black: a dot no one can see keeps
            a paused race and a still menu coming. */
        fun stir() {
            val dot = View(activity)
            var on = false
            frame.addView(dot, FrameLayout.LayoutParams(2, 2, Gravity.BOTTOM or Gravity.LEFT))
            main.post(object : Runnable {
                override fun run() {
                    if (this@TvDisplay.window !== this@TvWindow) return
                    on = !on
                    dot.setBackgroundColor(if (on) NIGHT else NIGHT + 1)
                    dot.bringToFront()
                    main.postDelayed(this, STIR_MS)
                }
            })
        }

        private fun gone(why: String, tvGone: Boolean = false) {
            if (this@TvDisplay.window !== this) return
            if (Looper.myLooper() != Looper.getMainLooper()) { main.post { gone(why, tvGone) }; return }
            // the switch brings the game home, which closes this window; it is still up until then
            switch.windowGone(why, tvGone || displays?.getDisplay(display.displayId) == null)
            if (this@TvDisplay.window === this) this@TvDisplay.window = null
        }

        /** Closes it without a word to the switch. */
        fun leave() {
            if (this@TvDisplay.window === this) this@TvDisplay.window = null
            try { super.dismiss() } catch (e: RuntimeException) { Log.w(TAG, "tv: the window did not close cleanly: ${e.message}") }
        }

        /** After a show() that failed: Android has started to listen for this window's screen, and dismiss() would not end that. */
        fun abandon() {
            if (this@TvDisplay.window === this) this@TvDisplay.window = null
            try { super.onStop() } catch (e: RuntimeException) { /* it had not got that far */ }
        }
    }

    private fun open(screen: SecondScreen): Boolean {
        window?.leave()
        val display = displays?.getDisplay(screen.id) ?: return false
        var w: TvWindow? = null
        return try {
            w = TvWindow(display)
            window = w
            w.show()
            w.whenUp { switch.windowUp() }
            if (screen.kind == SecondScreen.Kind.CAST) w.stir()
            true
        } catch (e: RuntimeException) {
            // InvalidDisplayException as a rule: another window is still there, or the app is not in front for the moment.
            // Some phones throw a plain RuntimeException.
            Log.i(TAG, "tv: no window on ${screen.name}: ${e.javaClass.simpleName} ${e.message}")
            w?.abandon()
            window = null
            false
        }
    }

    private fun move(): Boolean {
        val game = host.game ?: return false
        val w = window ?: return false
        try {
            // One step, with nothing in between: see the class comment.
            (game.parent as? ViewGroup)?.removeView(game)
            w.frame.addView(game, FrameLayout.LayoutParams(1, 1, Gravity.TOP or Gravity.LEFT))
        } catch (e: RuntimeException) {
            Log.w(TAG, "tv: the game did not move: ${e.message}")
            return false // the switch calls home, which puts it back
        }
        density = game.resources.displayMetrics.density
        fit()
        game.visibility = View.VISIBLE
        game.requestFocus()
        // what the page really has: newer WebViews may follow the screen they are on
        game.evaluateJavascript("window.devicePixelRatio") { answer ->
            val real = answer?.toFloatOrNull()
            if (away && real != null && real > 0f && Math.abs(real - density) > 0.01f) {
                Log.i(TAG, "tv: the page has a density of $real, not $density")
                density = real
                fit()
            }
        }
        controller?.view?.bringToFront()
        main.post { if (!closed) host.moved() } // the switch says that the game is away once this returns
        return true
    }

    private var density = 1f

    /** Lays the game out at the size its page should have, and scales it to the window. */
    private fun fit() {
        val game = host.game ?: return
        val frame = window?.frame ?: return
        if (game.parent !== frame || frame.width == 0 || frame.height == 0) return
        val (w, h) = SecondScreen.css(frame.width, frame.height)
        val lp = game.layoutParams
        lp.width = Math.round(w * density)
        lp.height = Math.round(h * density)
        game.layoutParams = lp
        game.pivotX = 0f
        game.pivotY = 0f
        game.scaleX = frame.width / lp.width.toFloat()
        game.scaleY = frame.height / lp.height.toFloat()
        Log.i(TAG, "tv: ${frame.width}x${frame.height}, the page has ${Math.round(w)}x${Math.round(h)}")
    }

    private fun home() {
        val game = host.game
        if (game != null && game.parent !== host.home) {
            controller?.release()
            (game.parent as? ViewGroup)?.removeView(game)
            game.scaleX = 1f
            game.scaleY = 1f
            host.home.addView(game, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            host.event("display.input", TvControls.released())
        }
        dropController()
        window?.leave()
        window = null
        game?.requestFocus()
        main.post { if (!closed) host.moved() }
    }

    // ---- the controller on the phone ---------------------------------------------------------------------------------

    private fun prepare() {
        dropController()
        // under the game, so that it is ready to be seen and out of sight
        controller = try { Controller().also { host.home.addView(it.view, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)) } }
        catch (e: RuntimeException) { Log.w(TAG, "tv: no controller: ${e.message}"); null }
        if (controller == null) main.post { switch.controllerFailed("it could not be made") }
    }

    private fun dropController() {
        val c = controller ?: return
        controller = null
        c.close()
    }

    /** Only the controller page of the game on this device: no bridge, no save, no network. */
    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    private inner class Controller {
        val view = WebView(activity)
        private var proxy: JavaScriptReplyProxy? = null
        private var latest: JSONObject? = null
        private var alive = true

        init {
            view.setBackgroundColor(NIGHT)
            view.overScrollMode = View.OVER_SCROLL_NEVER
            view.isVerticalScrollBarEnabled = false
            view.isHorizontalScrollBarEnabled = false
            with(view.settings) {
                javaScriptEnabled = true
                domStorageEnabled = false // the save lives in the game's storage at the same address
                textZoom = 100
                setSupportZoom(false)
                allowFileAccess = false
                allowContentAccess = false
                setGeolocationEnabled(false)
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) WebSettingsCompat.setAlgorithmicDarkeningAllowed(view.settings, false)
            view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
            view.webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? =
                    host.intercept(r) ?: WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
                override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = r.url.toString() != PAGE
                override fun onUnhandledKeyEvent(v: WebView, e: KeyEvent) {}
                override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean {
                    // All pages of an app share one process, so the game's is gone too and says so itself, before or after this.
                    alive = false
                    main.postDelayed({ if (controller === this@Controller) switch.controllerFailed("its process ended") }, 500)
                    return true
                }
            }
            view.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> host.laidOut() }
            host.watch(view)
            WebViewCompat.addWebMessageListener(view, "BKTvPad", setOf(Origins.BUNDLED)) { _, message, _, mainFrame, reply ->
                if (mainFrame && controller === this) message.data?.let { heard(it, reply) }
            }
            // The page was written for the iPhone app's message handler: the same one here.
            WebViewCompat.addDocumentStartJavaScript(view, SCRIPT, setOf(Origins.BUNDLED))
            view.loadUrl(PAGE)
        }

        private fun heard(text: String, reply: JavaScriptReplyProxy) {
            if (text.length > 1024) return
            val m = try { JSONObject(text) } catch (e: Exception) { return }
            when (m.opt("action")) {
                "ready" -> {
                    proxy = reply
                    insets()
                    latest?.let(::show)
                    switch.controllerReady()
                }
                "failed" -> switch.controllerFailed("the page could not show it")
                "mirror" -> if (away) switch.use(false, here = true)
                else -> if (away) TvControls.input(m)?.let { host.event("display.input", it) }
            }
        }

        fun show(data: JSONObject) { latest = data; send(JSONObject().put("show", data)) }
        fun release() = send(JSONObject().put("release", true))
        fun insets() = send(JSONObject().put("insets", insets))
        fun press(name: String) { if (debug) view.evaluateJavascript("($PRESS)(${JSONObject.quote(name)})", null) }

        private fun send(data: JSONObject) {
            if (alive) try { proxy?.postMessage(data.toString()) } catch (e: RuntimeException) { Log.w(TAG, "tv: controller: ${e.message}") }
        }

        fun close() {
            alive = false
            proxy = null
            (view.parent as? ViewGroup)?.removeView(view)
            view.destroy()
        }
    }

    companion object {
        private const val TAG = "BKShell"
        private const val NIGHT = 0xFF0B1026.toInt()
        private const val STIR_MS = 500L
        private const val PAGE = Origins.BUNDLED + "/pad/"

        /** This device can put the game on a TV: a phone or a tablet, not a TV, a computer, or a car. */
        fun supported(context: Context, form: String): Boolean = (form == "phone" || form == "tablet") &&
            !context.packageManager.hasSystemFeature(PackageManager.FEATURE_AUTOMOTIVE) &&
            context.getSystemService(DisplayManager::class.java) != null &&
            WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)

        private val SCRIPT = """
(function () {
  if (window !== window.top || location.href !== '$PAGE') return;
  var app = window.BKTvPad;
  if (!app) return;
  function say(m) { app.postMessage(JSON.stringify(m)); }
  window.webkit = { messageHandlers: { tvPad: { postMessage: say } } };
  app.onmessage = function (e) {
    var m = JSON.parse(e.data);
    if (m.insets) for (var k in m.insets) document.documentElement.style.setProperty('--safe-' + k, m.insets[k] + 'px');
    if (!m.show && !m.release) return;
    Promise.resolve().then(function () { return window.tvPad(m.show || null); }).catch(function (err) {
      console.error(err);
      if (m.show) say({ action: 'failed' });
    });
  };
})();
""".trimIndent()

        /** Debug builds only: operates the real controller page, as the iPhone app's debugPress does. */
        private val PRESS = """
function (name) {
  var pad = window.BKPad, t = pad.controls;
  function pointer(el, type, id, x, y) { el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, clientX: x || 100, clientY: y || 100 })); }
  if (name === 'release') return window.tvPad(null);
  if (name === 'here') return document.querySelector('.pad-disconnect').click();
  if (name === 'pause') return document.querySelector('.pad-pause, button.pad-back').click();
  if (name === 'confirm') return document.querySelector('.pad-ok').click();
  if (name === 'item') { pointer(t.$.steerZone, 'pointerdown', 2); return pointer(t.$.steerZone, 'pointerup', 2); }
  if (name === 'gas' || name === 'brake') {
    var r = t.$.foot.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    pointer(t.$.pedalZone, 'pointerdown', 1, x, y);
    if (name === 'brake') pointer(t.$.pedalZone, 'pointermove', 1, x, y + 100);
    return;
  }
  if (name === 'steerRight' || name === 'steerLeft') {
    pointer(t.$.steerZone, 'pointerdown', 2);
    return pointer(t.$.steerZone, 'pointermove', 2, name === 'steerRight' ? 250 : -50);
  }
  var b = document.querySelector('[data-k="' + name + '"]');
  pointer(b, 'pointerdown', 1);
  pointer(b, 'pointerup', 1);
}
""".trim()
    }
}
