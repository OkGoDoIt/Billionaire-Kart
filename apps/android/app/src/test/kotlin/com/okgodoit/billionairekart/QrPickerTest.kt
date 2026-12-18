package com.okgodoit.billionairekart

import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.junit.Assert.assertEquals
import org.junit.Test

class QrPickerTest {
    @Test fun smallRoomCodeInTallPhoneScreenshot() {
        val width = 739
        val height = 1600
        val pixels = IntArray(width * height) { 0xff173372.toInt() }
        val room = "https://billionaire-kart.okgodoit.com/r/BCDF?screen=04AC13BD02&i=abcdefghij"
        val qr = QRCodeWriter().encode(room, BarcodeFormat.QR_CODE, 180, 180)
        for (x in 0 until qr.width) for (y in 0 until qr.height)
            pixels[(60 + y) * width + 41 + x] = if (qr[x, y]) 0xff12142b.toInt() else -1
        assertEquals(room, QrPicker.read(width, height, pixels).getString("text"))
    }

    @Test fun oneCodeInAnyCornerAndNoGuessingBetweenTwo() {
        val w = 1280
        val h = 800
        val pixels = IntArray(w * h) { 0xff142240.toInt() }
        fun add(link: String, left: Int, top: Int) {
            val qr = QRCodeWriter().encode(link, BarcodeFormat.QR_CODE, 288, 288)
            for (x in 0 until qr.width) for (y in 0 until qr.height)
                pixels[(top + x) * w + left + qr.height - 1 - y] = if (qr[x, y]) 0xff12142b.toInt() else -1
        }
        fun read() = QrPicker.read(w, h, pixels)
        assertEquals("missing", read().getString("reason"))
        val room = "https://billionaire-kart.okgodoit.com/r/BCDF?screen=04AC13BD02&i=abcdefghij"
        val pad = "https://billionaire-kart.okgodoit.com/pad/#LMNP"
        add(room, 974, 35)
        assertEquals(room, read().getString("text"))
        add(pad, 12, 460)
        assertEquals("multiple", read().getString("reason"))
        pixels.fill(-1)
        add(pad, 12, 460)
        assertEquals(pad, read().getString("text"))
    }
}
