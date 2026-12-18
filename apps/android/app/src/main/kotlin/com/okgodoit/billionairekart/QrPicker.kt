package com.okgodoit.billionairekart

import android.content.ContentResolver
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.NotFoundException
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.multi.qrcode.QRCodeMultiReader
import java.io.IOException
import java.util.concurrent.Callable
import kotlin.concurrent.thread
import org.json.JSONObject

/** One player-initiated scan or photo choice at a time. The system picker may stop the activity,
 * and its result may arrive before onResume. Only the original keypad can receive the answer. */
class QrPicker(private val activity: ComponentActivity, private val foreground: () -> Boolean) {
    private val main = Handler(Looper.getMainLooper())
    private var reading: CancellationSignal? = null
    private var pending: ((JSONObject) -> Unit)? = null
    private var held: JSONObject? = null
    private var busy = false

    private val picker = activity.registerForActivityResult(PickVisualMedia()) { uri ->
        if (uri == null || pending == null) finish(cancelled())
        else selected(uri)
    }

    // No deadline for the player. A cloud provider, however, may stall after selection.
    private fun selected(uri: Uri) {
        val signal = CancellationSignal()
        reading = signal
        val timeout = Runnable {
            if (reading === signal) {
                stopReading()
                finish(failed("unreadable"))
            }
        }
        main.postDelayed(timeout, 15_000)
        thread(name = "qr-photo") {
            val result = try { decode(uri, signal) }
            catch (_: Exception) { failed("unreadable") }
            catch (_: OutOfMemoryError) { failed("unreadable") } // Some codecs need room for the original as well.
            main.post {
                main.removeCallbacks(timeout)
                if (reading === signal) {
                    reading = null
                    finish(result)
                }
            }
        }
    }

    private fun stopReading() {
        val signal = reading ?: return
        reading = null
        busy = false
        signal.cancel()
    }

    fun open(scanner: StorePieces.Scanner?, reply: (JSONObject) -> Unit) {
        // They edited the code while a photo was loading, then asked to pick again.
        if (reading != null) discard()
        if (busy) return reply(failed("unavailable"))
        pending = reply
        busy = true
        try {
            if (scanner != null) scanner.scan(::finish)
            else picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly))
        } catch (_: Exception) { finish(failed("unavailable")) }
    }

    private fun finish(result: JSONObject) {
        busy = false
        if (pending == null) return
        held = result
        resume()
    }

    fun resume() {
        val answer = held ?: return
        if (!foreground()) return
        val reply = pending
        discard()
        reply?.invoke(answer)
    }

    // Keep the slot until the system answers, so a cancelled picker can't answer a newer request.
    fun discard() { pending = null; held = null; stopReading() }

    private fun decode(uri: Uri, signal: CancellationSignal): JSONObject {
        if (uri.scheme != ContentResolver.SCHEME_CONTENT || uri.host == activity.packageName + ".files")
            return failed("unreadable")
        val resolver = activity.contentResolver
        // Decode one bounded, full-frame thumbnail. QR finder patterns work at any rotation.
        val image = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val source = ImageDecoder.createSource(Callable {
                resolver.openTypedAssetFileDescriptor(uri, "image/*", null, signal) ?: throw IOException()
            })
            ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val side = maxOf(info.size.width, info.size.height)
                if (side > MAX_SIDE) decoder.setTargetSize(
                    (info.size.width.toLong() * MAX_SIDE / side).toInt().coerceAtLeast(1),
                    (info.size.height.toLong() * MAX_SIDE / side).toInt().coerceAtLeast(1))
            }
        } else {
            val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openFileDescriptor(uri, "r", signal)?.use { file ->
                BitmapFactory.decodeFileDescriptor(file.fileDescriptor, null, options)
                signal.throwIfCanceled()
                options.inJustDecodeBounds = false
                options.inSampleSize = 1
                while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize > MAX_SIDE)
                    options.inSampleSize *= 2
                BitmapFactory.decodeFileDescriptor(file.fileDescriptor, null, options)
            } ?: return failed("unreadable")
        }
        val width = image.width
        val height = image.height
        val pixels = try {
            signal.throwIfCanceled()
            if (maxOf(width, height) > MAX_SIDE + 1) return failed("unreadable")
            IntArray(width * height).also { image.getPixels(it, 0, width, 0, 0, width, height) }
        } finally { image.recycle() }
        return read(width, height, pixels)
    }

    companion object {
        private const val MAX_SIDE = 1600
        fun cancelled(): JSONObject = JSONObject().put("cancelled", true)
        fun failed(reason: String): JSONObject = JSONObject().put("reason", reason)
        fun text(value: String?): JSONObject =
            if (value.isNullOrBlank() || value.length > 2048) failed("unreadable") else JSONObject().put("text", value)

        internal fun read(width: Int, height: Int, pixels: IntArray): JSONObject {
            val image = BinaryBitmap(HybridBinarizer(RGBLuminanceSource(width, height, pixels)))
            // A small code in a tall screenshot can fit between the default finder scan lines.
            val codes = try {
                QRCodeMultiReader().decodeMultiple(image, mapOf(DecodeHintType.TRY_HARDER to true))
            } catch (_: NotFoundException) { return failed("missing") }
            return when (codes.size) {
                0 -> failed("missing")
                1 -> text(codes[0].text)
                else -> failed("multiple")
            }
        }
    }
}
