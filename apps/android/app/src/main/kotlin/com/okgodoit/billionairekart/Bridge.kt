package com.okgodoit.billionairekart

import android.annotation.SuppressLint
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ScriptHandler
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * The Android side of the bridge contract, version 1 (architecture section 3).
 *
 * - `window.BKShell` is defined by a document-start script (WebViewCompat.addDocumentStartJavaScript) that returns at
 *   once unless it runs in the top frame of an allowed origin. It carries a snapshot (the save, insets)
 *   and is re-installed before every load the shell starts and after store writes (debounced 1 s), so a load the page starts itself also sees current values.
 * - Transport: WebViewCompat.addWebMessageListener("BKNative", exact origin rules). Messages are taken only from the
 *   main frame of an allowed origin. Never addJavascriptInterface.
 * - Shell → page: through the JavaScriptReplyProxy of the page's most recent message. Events wait in a native queue
 *   (max 256) until the page's `app.hello`.
 */
class Bridge(
    private val webView: WebView,
    private val allowedOrigins: Set<String>,
    private val host: Host,
) {
    interface Host {
        /** The fields of `BKShell` other than v, mode, post, listen, and save, as of now. */
        fun snapshot(): JSONObject
        /** `BKShell.save` as JSON text: it is the big one, and the store has it ready. */
        fun save(): String
        /** A notice (id == null) or a request from the main frame of [origin]. Return true when handled. */
        fun onCommand(cmd: String, args: JSONObject, id: Long?, origin: String): Boolean
    }

    private val main = Handler(Looper.getMainLooper())
    private var script: ScriptHandler? = null
    private var proxy: JavaScriptReplyProxy? = null
    /** The current page has said app.hello: events reach it now (before that they wait in the queue). */
    var helloSeen = false
        private set
    private var detached = false
    /** Messages waiting for the page's hello: (event name or null, JSON). */
    private val queue = ArrayDeque<Pair<String?, String>>()
    private val loggedDrops = HashSet<String>()
    private val reinstall = Runnable { installScript() }

    val supported: Boolean =
        WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)

    @SuppressLint("RequiresFeature")
    fun attach() {
        if (!supported) {
            Log.e(TAG, "this WebView lacks DOCUMENT_START_SCRIPT or WEB_MESSAGE_LISTENER; no bridge")
            return
        }
        WebViewCompat.addWebMessageListener(webView, "BKNative", allowedOrigins) { _, message, sourceOrigin, isMainFrame, replyProxy ->
            onPostMessage(message, sourceOrigin, isMainFrame, replyProxy)
        }
        installScript()
    }

    /** Re-installs the document-start script now with a fresh snapshot (before every load the shell starts). */
    @SuppressLint("RequiresFeature")
    fun installScript() {
        if (!supported || detached) return
        main.removeCallbacks(reinstall)
        script?.remove()
        script = WebViewCompat.addDocumentStartJavaScript(webView, buildScript(host.snapshot(), host.save()), allowedOrigins)
    }

    /** Re-installs the script one second from now (after store writes; coalesces bursts). */
    fun installScriptSoon() {
        if (detached) return
        main.removeCallbacks(reinstall)
        main.postDelayed(reinstall, 1000)
    }

    /** The WebView is about to be destroyed (renderer gone, activity destroyed): nothing may touch it after this. */
    @SuppressLint("RequiresFeature")
    fun detach() {
        if (detached) return
        detached = true
        main.removeCallbacks(reinstall)
        try { script?.remove() } catch (e: Exception) { Log.w(TAG, "script remove failed: ${e.message}") }
        script = null
        proxy = null
        queue.clear()
    }

    /**
     * A new main-frame document: earlier reply channels and queued events belonged to the old page, except a link the
     * old page never took (it had not said hello): that waits for the new page, as on iOS (a version that does
     * not start, or moved.js replacing the page, must not lose it).
     */
    fun pageStarted() {
        proxy = null
        helloSeen = false
        queue.retainAll { it.first == LINK_OPEN }
    }

    /** The URL of the newest link still waiting for a hello, or null (the WebView is going away: see detach). */
    fun queuedLink(): String? = queue.lastOrNull { it.first == LINK_OPEN }?.let {
        try { JSONObject(it.second).getJSONObject("data").optString("url").ifEmpty { null } } catch (e: Exception) { null }
    }

    fun event(name: String, data: JSONObject = JSONObject()) {
        // The activity reports current audio and pauses at hello. Replaying an old resume could wake a new page mid-call.
        // Where the game is shown comes with hello, too, and a thumb that moved before it is no news to anyone.
        if (!helloSeen && (name == "app.pause" || name == "app.resume" || name == "audio.otherPlaying" || name.startsWith("display."))) return
        send(JSONObject().put("v", 1).put("ev", name).put("data", data).toString(), name)
    }

    fun reply(proxyFor: JavaScriptReplyProxy, id: Long, value: JSONObject) {
        post(proxyFor, JSONObject().put("v", 1).put("re", id).put("ok", true).put("value", value).toString())
    }

    fun error(proxyFor: JavaScriptReplyProxy, id: Long, code: String, message: String) {
        post(proxyFor, JSONObject().put("v", 1).put("re", id).put("ok", false)
            .put("error", JSONObject().put("code", code).put("message", message)).toString())
    }

    /** The reply channel of the request being handled (valid during [Host.onCommand]). */
    var current: JavaScriptReplyProxy? = null
        private set

    private fun send(json: String, ev: String? = null) {
        if (detached) return
        val p = proxy
        if (p != null && helloSeen) post(p, json)
        else if (queue.size < QUEUE_MAX) queue.addLast(ev to json)
    }

    @SuppressLint("RequiresFeature")
    private fun post(p: JavaScriptReplyProxy, json: String) {
        try { p.postMessage(json) } catch (e: Exception) { Log.w(TAG, "post failed: ${e.message}") }
    }

    private fun onPostMessage(message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, replyProxy: JavaScriptReplyProxy) {
        if (detached) return
        val origin = Origins.of(sourceOrigin)
        if (!isMainFrame || origin == null || origin !in allowedOrigins) {
            val key = "${if (isMainFrame) "main" else "subframe"} $origin"
            if (loggedDrops.add(key)) Log.w(TAG, "dropped a message from $key (only the main frame of an allowed origin may talk)")
            return
        }
        val text = if (message.type == WebMessageCompat.TYPE_STRING) message.data else null
        if (text == null) return drop("non-string message")
        if (text.length > LARGEST_MAX || (text.length > IMAGE_MAX && !text.take(96).contains("\"cmd\":\"share.video\""))) {
            // Only the video request can exceed the ordinary parse limit. A request still gets its answer (3.2); the web layer writes
            // {"v":1,"id":N,"cmd":…} with id near the start.
            val id = ID_NEAR_START.find(text.take(64))?.groupValues?.get(1)?.toLongOrNull()?.takeIf { it > 0 }
            if (id != null) error(replyProxy, id, "invalid", "oversize") else drop("oversize message")
            return
        }
        val msg = try { JSONObject(text) } catch (e: Exception) { return drop("not JSON") }
        val cmd = msg.opt("cmd") as? String ?: return drop("no cmd")
        val id = (msg.opt("id") as? Number)?.toLong()?.takeIf { it > 0 }
        if (text.length > (LIMITS[cmd] ?: MESSAGE_MAX)) {
            if (id != null) error(replyProxy, id, "invalid", "oversize")
            return
        }
        val args = when (val a = msg.opt("args")) {
            null, JSONObject.NULL -> JSONObject()
            is JSONObject -> a
            else -> { if (id != null) error(replyProxy, id, "invalid", "args must be an object"); return }
        }
        if (proxy !== replyProxy) proxy = replyProxy
        if (cmd == "app.hello" && !helloSeen) {
            helloSeen = true
            while (queue.isNotEmpty()) post(replyProxy, queue.removeFirst().second)
        }
        current = replyProxy
        val handled = try { host.onCommand(cmd, args, id, origin) } catch (e: Exception) {
            Log.e(TAG, "$cmd failed", e)
            if (id != null) error(replyProxy, id, "failed", e.message ?: "error")
            true
        } finally { current = null }
        if (!handled && id != null) error(replyProxy, id, "unsupported", cmd)
    }

    private fun drop(why: String) {
        if (loggedDrops.add(why)) Log.w(TAG, "dropped: $why")
    }

    /** The document-start script. Its first lines return unless this is the top frame of an allowed origin. */
    private fun buildScript(snapshot: JSONObject, save: String): String {
        val allowed = org.json.JSONArray(allowedOrigins.toList()).toString()
        return """
(function () {
  if (window !== window.top) return;
  if ($allowed.indexOf(location.origin) < 0) return;
  var nat = window.BKNative;
  if (!nat || window.BKShell) return;
  var s = $snapshot;
  var fn = null, q = [];
  function give(m) {
    if (fn) { try { fn(m); } catch (e) { setTimeout(function () { throw e; }); } }
    else if (q.length < 256) q.push(m);
  }
  nat.onmessage = function (e) { give(typeof e.data === 'string' ? e.data : String(e.data)); };
  window.BKShell = {
    v: 1, platform: s.platform, os: s.os, form: s.form, store: s.store,
    shellVersion: s.shellVersion, shellBuild: s.shellBuild, caps: s.caps, languages: s.languages, units: s.units || null,
    region: s.region || null, regionOverride: s.regionOverride || null,
    mode: 'bundled', liveOrigin: s.liveOrigin, player: s.player || null,
    bundledBuild: s.bundledBuild, kept: s.kept === true, launchUrl: s.launchUrl, save: $save, insets: s.insets,
    problems: s.problems || [], trail: s.trail || null,
    otherAudio: s.otherAudio === true,
    post: function (m) { nat.postMessage(String(m)); },
    listen: function (f) { fn = f; while (q.length) give(q.shift()); }
  };
})();
""".trimIndent()
    }

    companion object {
        private const val TAG = "BKBridge"
        const val QUEUE_MAX = 256
        private const val LINK_OPEN = "link.open"
        const val MESSAGE_MAX = 64 * 1024
        private const val IMAGE_MAX = 4 * 1024 * 1024
        /** Per-command size limits (3.2); every other message is held to [MESSAGE_MAX]. */
        val LIMITS = mapOf(
            "store.set" to (2.5 * 1024 * 1024).toInt(),
            "share.open" to IMAGE_MAX,
            "media.saveImage" to IMAGE_MAX,
            "share.video" to Share.VIDEO_BASE64_MAX + 4096,
        )
        val LARGEST_MAX = LIMITS.values.max()
        private val ID_NEAR_START = Regex("\"id\":(\\d{1,15})[,}]")
    }
}
