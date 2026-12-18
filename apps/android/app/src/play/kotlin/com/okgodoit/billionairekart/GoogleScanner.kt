package com.okgodoit.billionairekart

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import org.json.JSONObject

/** Play services owns the camera. Only the QR text returns to the game. */
class GoogleScanner(private val context: Context) : StorePieces.Scanner {
    private val reader by lazy {
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
        GmsBarcodeScanning.getClient(context, options)
    }
    private var ready = false
    private var latest = 0

    // Never ask for a second permission. A missing, hidden, or blocked Play service isn't offered.
    private fun permitted() = context.packageManager.run {
        hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY) &&
            checkPermission(Manifest.permission.CAMERA, "com.google.android.gms") == PackageManager.PERMISSION_GRANTED
    }

    override fun available(done: (Boolean) -> Unit) {
        // camera.status must still give the player Settings if Play services is slow or offline.
        val check = ++latest
        var answered = false
        fun finish(ok: Boolean) {
            if (answered) return
            answered = true
            // A resume can start another check before this one times out.
            if (check == latest) ready = ok
            done(check == latest && ok)
        }
        try {
            if (!permitted()) return finish(false)
            Handler(Looper.getMainLooper()).postDelayed({ finish(false) }, 750)
            ModuleInstall.getClient(context).areModulesAvailable(reader).addOnCompleteListener {
                finish(it.isSuccessful && it.result.areModulesAvailable())
            }
        } catch (_: Exception) { finish(false) }
    }

    override fun scan(done: (JSONObject) -> Unit) {
        if (!ready || !permitted()) return done(QrPicker.failed("unavailable"))
        reader.startScan().addOnCompleteListener {
            val value = when {
                it.isSuccessful -> QrPicker.text(it.result.rawValue)
                it.isCanceled || (it.exception as? MlKitException)?.errorCode == MlKitException.CODE_SCANNER_CANCELLED ->
                    QrPicker.cancelled()
                else -> QrPicker.failed("unavailable")
            }
            done(value)
        }
    }
}
