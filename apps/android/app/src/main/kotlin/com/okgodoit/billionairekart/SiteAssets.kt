package com.okgodoit.billionairekart

import android.content.res.AssetManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.FileNotFoundException
import java.io.InputStream

/**
 * Serves the game at https://appassets.androidplatform.net: the running version's files, which are the APK's own copy
 * (assets `site/`) unless that is a downloaded one (docs/native/offline-updates.md).
 * It answers every path on that host, with a 404 for anything missing, so no request for the shared host ever reaches
 * the network. `/` and any path ending in `/` serve that folder's index.html; `..` is refused; Range requests get 206.
 * Debug builds also serve `debugsite/` (the bridge test page) under `/__debug/`.
 */
class SiteAssets(private val assets: AssetManager, private val versions: GameVersions, private val cfg: ShellConfig) : WebViewAssetLoader.PathHandler {

    /** Handles requests from the page and from its service worker. */
    val loader: WebViewAssetLoader = WebViewAssetLoader.Builder()
        .setDomain(HOST)
        .addPathHandler("/", this)
        .build()

    override fun handle(path: String): WebResourceResponse = respond(path, null)

    /** For WebViewClient and the service worker client: null for any other host (the network handles those). */
    fun intercept(request: WebResourceRequest): WebResourceResponse? {
        val range = request.requestHeaders?.entries?.firstOrNull { it.key.equals("Range", ignoreCase = true) }?.value
        if (range == null) return loader.shouldInterceptRequest(request.url)
        val url = request.url
        if (url.scheme != "https" || url.host != HOST) return null
        return respond((url.path ?: "/").removePrefix("/"), range)
    }

    /** [path] is URL-decoded with no leading slash (WebViewAssetLoader strips the handler's "/"). */
    fun respond(path: String, range: String?): WebResourceResponse {
        val decoded = path.substringBefore('?').substringBefore('#')
        if (decoded.split('/').any { it == ".." } || decoded.contains('\\') || decoded.contains('\u0000')) return status(403, "Forbidden")
        var rel = if (decoded.isEmpty() || decoded.endsWith("/")) decoded + "index.html" else decoded
        val found = versions.running.found
        val root = if (cfg.debug && rel.startsWith("__debug/")) {
            rel = rel.removePrefix("__debug/")
            "debugsite/"
        } else {
            "site/"
        }
        val bytes = try {
            if (root == "site/" && cfg.gameFrom != null) java.net.URL(cfg.gameFrom + "/" + rel).openStream().use(InputStream::readBytes)
            else if (root == "site/" && found != null) when (val at = found[rel]) { // a downloaded version answers from its own list
                is java.io.File -> at.readBytes()
                is String -> asset(root + at)
                else -> throw FileNotFoundException(rel)
            } else asset(root + rel)
        } catch (e: java.io.IOException) {
            android.util.Log.i("BKShell", "game 404 $rel")
            return status(404, "Not Found")
        }
        val headers = mutableMapOf("Cache-Control" to "no-cache", "Accept-Ranges" to "bytes")
        val mime = mimeOf(rel)
        val r = range?.let { parseRange(it, bytes.size) }
        if (r != null) {
            val (from, to) = r
            headers["Content-Range"] = "bytes $from-$to/${bytes.size}"
            headers["Content-Length"] = (to - from + 1).toString()
            return WebResourceResponse(mime.first, mime.second, 206, "Partial Content", headers,
                ByteArrayInputStream(bytes, from, to - from + 1))
        }
        headers["Content-Length"] = bytes.size.toString()
        return WebResourceResponse(mime.first, mime.second, 200, "OK", headers, ByteArrayInputStream(bytes))
    }

    /** One file of the running version, for the app itself; null when it is not there. */
    fun file(path: String): ByteArray? = try {
        if (cfg.gameFrom != null) null
        else when (val at = versions.running.found?.get(path)) {
            is java.io.File -> at.readBytes()
            is String -> asset("site/$at")
            else -> asset("site/$path")
        }
    } catch (e: java.io.IOException) { null }

    private fun asset(path: String) = assets.open(path, AssetManager.ACCESS_STREAMING).use(InputStream::readBytes)

    private fun status(code: Int, reason: String) =
        WebResourceResponse("text/plain", "utf-8", code, reason, mapOf("Cache-Control" to "no-cache"),
            ByteArrayInputStream(ByteArray(0)))

    companion object {
        const val HOST = "appassets.androidplatform.net"

        /** (mime type, charset or null) by extension (architecture 5.1). */
        fun mimeOf(path: String): Pair<String, String?> = when (path.substringAfterLast('.', "").lowercase()) {
            "html", "htm" -> "text/html" to "utf-8"
            "js", "mjs" -> "text/javascript" to "utf-8"
            "css" -> "text/css" to "utf-8"
            "json" -> "application/json" to null
            "webmanifest" -> "application/manifest+json" to null
            "webp" -> "image/webp" to null
            "png" -> "image/png" to null
            "jpg", "jpeg" -> "image/jpeg" to null
            "svg" -> "image/svg+xml" to null
            "mp3" -> "audio/mpeg" to null
            "ogg" -> "audio/ogg" to null
            "wav" -> "audio/wav" to null
            "woff2" -> "font/woff2" to null
            "txt" -> "text/plain" to "utf-8"
            else -> "application/octet-stream" to null
        }

        /** `bytes=a-b`, `bytes=a-`, or `bytes=-n` → inclusive (from, to); null when absent or unsatisfiable. */
        fun parseRange(header: String, size: Int): Pair<Int, Int>? {
            val m = Regex("^bytes=(\\d*)-(\\d*)$").find(header.trim()) ?: return null
            val (a, b) = m.destructured
            if (size == 0) return null
            return when {
                a.isEmpty() && b.isEmpty() -> null
                a.isEmpty() -> {
                    val n = b.toLongOrNull()?.coerceAtMost(size.toLong())?.toInt() ?: return null
                    if (n <= 0) null else (size - n) to (size - 1)
                }
                else -> {
                    val from = a.toLongOrNull() ?: return null
                    if (from >= size) return null
                    val to = (b.toLongOrNull() ?: (size - 1).toLong()).coerceAtMost((size - 1).toLong())
                    if (to < from) null else from.toInt() to to.toInt()
                }
            }
        }
    }
}
