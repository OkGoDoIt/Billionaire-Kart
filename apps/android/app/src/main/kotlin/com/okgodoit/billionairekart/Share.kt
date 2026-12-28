package com.okgodoit.billionairekart

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.service.chooser.ChooserAction
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.Executors

/**
 * `share.open`, `share.video`, and `media.saveImage` on Android phones and tablets.
 * - Share: the system share sheet (`ACTION_SEND` in `Intent.createChooser`). With a link, the words and the link are what
 *   is sent, because that is what a friend can tap: the sheet shows them with the title and a small picture, and has a
 *   Copy link button first (Android 14). A picture that comes with a link goes to the apps that take only pictures.
 *   Without a link the picture itself is sent, with the words as its caption. Pictures are FileProvider `content://` URIs
 *   (authority `<package>.files`, `xml/file_paths.xml`: only `cacheDir/share/`). The chooser's IntentSender callback says
 *   a target was picked ('shared', and `via` which one); the sheet closing without one is 'cancelled'.
 * - Share video: just the locally recorded file, through the same chooser and temporary read grant.
 * - Save picture: MediaStore insert into `Pictures/Billionaire Kart` (API 29+, no storage permission), pending until
 *   the bytes are written. Below API 29 the capability is not announced.
 * One sheet at a time. The caller checks the foreground and rate limits picture saves.
 */
class Share(private val activity: ComponentActivity, private val debug: Boolean, private val copyLabel: () -> String) {

    /** [result] 'shared' | 'cancelled' | 'saved', or [code] one of the contract's error codes. [via]: the component that
        was picked ("com.whatsapp/.ContactPicker"), never a person or a conversation; null when Android does not say. */
    data class Outcome(val result: String? = null, val code: String? = null, val message: String = "", val via: String? = null) {
        /** The reply's value; `via` is left out when it is null. */
        fun value(): JSONObject = JSONObject().put("result", result).apply { if (via != null) put("via", via) }
    }

    data class Attachment(val mime: String, val bytes: ByteArray, val name: String)

    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private var pending: ((Outcome) -> Unit)? = null
    private var chosen = false
    private var closed = false

    /** The sheet (or the app picked in it, which runs in our task) closed. With no target picked: cancelled. The
        chooser's callback broadcast can land just after the sheet closes, so it gets a moment. (The 2 s side-effect
        gap keeps a new share from starting inside that moment.) */
    private val sheet = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        main.postDelayed({ if (!chosen) finish(Outcome("cancelled")) }, CALLBACK_GRACE_MS)
    }

    /** A target was picked: 'shared' now, not when the player comes back from that app (which can take minutes). */
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (pending == null) return
            chosen = true
            if (intent.action == ACTION_COPY) return copy(intent.getStringExtra(Intent.EXTRA_TEXT) ?: return)
            val via = intentChosen(intent)
            if (debug) Log.i(TAG, "share target: $via")
            finish(Outcome("shared", via = via))
        }
    }

    init {
        ContextCompat.registerReceiver(activity, receiver, IntentFilter(ACTION_CHOSEN).apply { addAction(ACTION_COPY) }, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    val busy get() = pending != null

    /** Copy link, in the sheet. Android says itself that something was copied. */
    private fun copy(link: String) {
        activity.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText(null, link))
        finish(Outcome("copied"))
    }

    /** `share.open {title?, text?, url?, image?, thumb?}`. [thumb]: a small picture for the sheet, when there is no image. */
    fun open(args: JSONObject, done: (Outcome) -> Unit) {
        val title = (args.opt("title") as? String)?.take(TEXT_MAX)?.ifBlank { null }
        val link = shareLink(args.opt("url") as? String)
        val text = shareText(args.opt("text") as? String, link)
        val thumb = (args.opt("thumb") as? JSONObject)?.let(::decodeImage)
        val image = when (val im = args.opt("image")) {
            null, JSONObject.NULL -> null
            is JSONObject -> decodeImage(im) ?: return done(Outcome(code = "invalid", message = "bad image"))
            else -> return done(Outcome(code = "invalid", message = "bad image"))
        }
        if (image == null && text == null) return done(Outcome(code = "invalid", message = "nothing to share"))
        present(done, title, link, text, image, thumb)
    }

    fun video(args: JSONObject, done: (Outcome) -> Unit) = present(done, video = args)

    private fun present(done: (Outcome) -> Unit, title: String? = null, link: String? = null, text: String? = null,
                        image: Attachment? = null, thumb: Attachment? = null, video: JSONObject? = null) {
        if (pending != null) return done(Outcome(code = "unavailable", message = "busy")) // 3.2: present, not right now
        pending = done
        chosen = false
        io.execute {
            val attachment = if (video == null) image else decodeVideo(video)
            if (video != null && attachment == null) {
                main.post { finish(Outcome(code = "invalid", message = "bad video")) }
                return@execute
            }
            val mime = attachment?.mime
            val uri = try {
                (attachment ?: if (link != null) thumb ?: icon() else null)?.let { im ->
                    val dir = File(activity.cacheDir, "share")
                    dir.mkdirs()
                    dir.listFiles()?.forEach { it.delete() } // only the latest file is kept
                    // Never reuse an earlier video's URI while its read grant might still be active.
                    val f = if (video == null) File(dir, im.name) else File.createTempFile("billionaire-kart-", "." + im.name.substringAfterLast('.'), dir)
                    f.writeBytes(im.bytes)
                    FileProvider.getUriForFile(activity, activity.packageName + ".files", f)
                }
            } catch (e: Exception) {
                Log.w(TAG, "share file not written: ${e.message}")
                main.post { finish(Outcome(code = "failed", message = "write failed")) }
                return@execute
            }
            main.post {
                if (closed) return@post
                if (!activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))
                    return@post finish(Outcome(code = "denied", message = "not now"))
                fun send(typeName: String, stream: Boolean) = Intent(Intent.ACTION_SEND).apply {
                    type = typeName
                    if (text != null) putExtra(Intent.EXTRA_TEXT, text)
                    if (title != null) putExtra(Intent.EXTRA_TITLE, title)
                    if (uri != null) {
                        if (stream) putExtra(Intent.EXTRA_STREAM, uri)
                        clipData = ClipData.newRawUri(null, uri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                }
                val send = if (mime != null && link == null) send(mime, true) else send("text/plain", false)
                val callback = PendingIntent.getBroadcast(
                    activity, 0, Intent(ACTION_CHOSEN).setPackage(activity.packageName),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
                )
                try {
                    val chooser = Intent.createChooser(send, null, callback.intentSender)
                    if (mime != null && link != null) chooser.putExtra(Intent.EXTRA_ALTERNATE_INTENTS, arrayOf(send(mime, true)))
                    if (link != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) chooser.putExtra(Intent.EXTRA_CHOOSER_CUSTOM_ACTIONS, arrayOf(copyAction(link)))
                    sheet.launch(chooser)
                    Log.i(TAG, "share sheet open (${if (link != null) "link" else mime ?: "text"})")
                } catch (e: Exception) {
                    Log.w(TAG, "share sheet failed: ${e.message}")
                    finish(Outcome(code = "failed", message = "no share sheet"))
                }
            }
        }
    }

    @androidx.annotation.RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun copyAction(link: String) = ChooserAction.Builder(Icon.createWithResource(activity, R.drawable.ic_link), copyLabel(),
        PendingIntent.getBroadcast(activity, 1, Intent(ACTION_COPY).setPackage(activity.packageName).putExtra(Intent.EXTRA_TEXT, link),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)).build()

    /** The game's own icon, for a link that brings no picture. */
    private fun icon(): Attachment? = try {
        Attachment("image/png", activity.resources.openRawResource(R.drawable.ic_launcher_art).use { it.readBytes() }, "billionaire-kart.png")
    } catch (e: Exception) { null }

    /** `media.saveImage {mime, base64, name}` into Pictures/Billionaire Kart. */
    fun saveImage(args: JSONObject, done: (Outcome) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return done(Outcome(code = "unsupported", message = "API < 29"))
        val image = decodeImage(args) ?: return done(Outcome(code = "invalid", message = "bad image"))
        io.execute {
            val outcome = save(image)
            main.post { if (!closed) done(outcome) }
        }
    }

    @androidx.annotation.RequiresApi(Build.VERSION_CODES.Q)
    private fun save(image: Attachment): Outcome {
        val resolver = activity.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, image.name)
            put(MediaStore.Images.Media.MIME_TYPE, image.mime)
            put(MediaStore.Images.Media.RELATIVE_PATH, ALBUM)
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val uri = try {
            resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
        } catch (e: Exception) {
            Log.w(TAG, "picture not saved: ${e.message}")
            null
        } ?: return Outcome(code = "failed", message = "insert failed")
        return try {
            resolver.openOutputStream(uri)?.use { it.write(image.bytes) } ?: throw IllegalStateException("no stream")
            resolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
            Log.i(TAG, "picture saved: $ALBUM/${image.name} (${image.bytes.size} bytes) $uri")
            Outcome("saved")
        } catch (e: Exception) {
            Log.w(TAG, "picture not saved: ${e.message}")
            try { resolver.delete(uri, null, null) } catch (_: Exception) {}
            Outcome(code = "failed", message = "write failed")
        }
    }

    private fun finish(outcome: Outcome) {
        val done = pending ?: return
        pending = null
        Log.i(TAG, "share: ${outcome.result ?: outcome.code}")
        done(outcome)
    }

    fun close() {
        closed = true
        pending = null
        main.removeCallbacksAndMessages(null)
        try { activity.unregisterReceiver(receiver) } catch (_: Exception) {}
        io.shutdown()
    }

    private fun intentChosen(intent: Intent): String? =
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_CHOSEN_COMPONENT, android.content.ComponentName::class.java)?.flattenToShortString()
        else @Suppress("DEPRECATION") (intent.getParcelableExtra<android.content.ComponentName>(Intent.EXTRA_CHOSEN_COMPONENT))?.flattenToShortString()

    companion object {
        private const val TAG = "BKShare"
        const val ALBUM = "Pictures/Billionaire Kart"
        private const val ACTION_CHOSEN = "com.okgodoit.billionairekart.SHARE_CHOSEN"
        private const val ACTION_COPY = "com.okgodoit.billionairekart.SHARE_COPY"
        private const val CALLBACK_GRACE_MS = 400L
        const val TEXT_MAX = 2000
        /** A share card is a few hundred K; the message itself is held to 4 MB (3.2). */
        const val IMAGE_MAX = 3 * 1024 * 1024
        private val MIMES = mapOf("image/jpeg" to "jpg", "image/png" to "png")

        /** `{mime, base64, name}` → the picture, or null when anything about it is wrong. */
        fun decodeImage(o: JSONObject): Attachment? {
            val mime = (o.opt("mime") as? String)?.lowercase() ?: return null
            val ext = MIMES[mime] ?: return null
            val b64 = o.opt("base64") as? String ?: return null
            if (b64.isEmpty() || b64.length > IMAGE_MAX / 3 * 4 + 4) return null
            val bytes = try { java.util.Base64.getDecoder().decode(b64) } catch (e: IllegalArgumentException) { return null }
            if (!looksLike(mime, bytes)) return null
            return Attachment(mime, bytes, fileName(o.opt("name") as? String, ext))
        }

        private const val VIDEO_MAX = 12 * 1024 * 1024
        const val VIDEO_BASE64_MAX = VIDEO_MAX / 3 * 4

        /** Accept only MediaRecorder's local movie, never a caller-provided file path, URI, or caption. */
        fun decodeVideo(o: JSONObject): Attachment? {
            if (o.keys().asSequence().any { it != "mime" && it != "base64" && it != "anchor" }) return null
            if (o.has("anchor") && o.opt("anchor") !is JSONObject) return null
            val mime = o.opt("mime") as? String ?: return null
            if (mime != "video/mp4" && mime != "video/webm") return null
            val b64 = o.opt("base64") as? String ?: return null
            if (b64.isEmpty() || b64.length > VIDEO_BASE64_MAX || b64.length % 4 != 0) return null
            val b = try { java.util.Base64.getDecoder().decode(b64) } catch (e: IllegalArgumentException) { return null }
            if (b.size !in 24..VIDEO_MAX) return null
            val header = ByteBuffer.wrap(b).int
            val valid = if (mime == "video/mp4") {
                // ISO BMFF file type box with room for a following box.
                header in 16..(b.size - 8) && String(b, 4, 4, Charsets.US_ASCII) == "ftyp" &&
                    String(b, 8, 4, Charsets.US_ASCII) in listOf("isom", "iso5", "iso6", "mp41", "mp42", "avc1")
            } else {
                // EBML header and the WebM DocType element (Matroska also uses EBML).
                header == 0x1A45DFA3 && String(b, 4, minOf(128, b.size - 4), Charsets.ISO_8859_1).contains("\u0042\u0082\u0084webm")
            }
            if (!valid) return null
            return Attachment(mime, b, "billionaire-kart." + mime.substringAfter('/'))
        }

        private fun looksLike(mime: String, b: ByteArray): Boolean = when (mime) {
            "image/jpeg" -> b.size > 3 && b[0] == 0xFF.toByte() && b[1] == 0xD8.toByte() && b[2] == 0xFF.toByte()
            "image/png" -> b.size > 8 && b[0] == 0x89.toByte() && b[1] == 'P'.code.toByte() && b[2] == 'N'.code.toByte() && b[3] == 'G'.code.toByte()
            else -> false
        }

        /** A plain file name with the picture's own extension; never a path. */
        fun fileName(name: String?, ext: String): String {
            val base = (name ?: "").substringAfterLast('/').substringAfterLast('\\').substringBeforeLast('.')
                .replace(Regex("[^A-Za-z0-9 _-]"), "").trim().take(80)
            return (base.ifEmpty { "billionaire-kart" }) + "." + ext
        }

        /** The link, if it is one that may be shared. */
        fun shareLink(url: String?): String? = url?.trim()?.takeIf { it.startsWith("https://") || it.startsWith("http://localhost:") }?.take(TEXT_MAX)

        /** The words and the link for apps that take text: "<text>\n<url>", either alone, or null. */
        fun shareText(text: String?, url: String?): String? {
            val t = text?.trim()?.take(TEXT_MAX)?.ifEmpty { null }
            val u = shareLink(url)
            return when {
                t != null && u != null -> if (t.contains(u)) t else "$t\n$u"
                else -> t ?: u
            }
        }
    }
}
