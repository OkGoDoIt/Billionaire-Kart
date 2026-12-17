package com.okgodoit.billionairekart

import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewRenderProcess
import androidx.webkit.WebViewRenderProcessClient

/**
 * A page that hangs, which Android does not count as a crash: without this the player has to force the app to stop.
 * WebView says that a page has left a touch or a key unanswered about 5 s after it, and again every 5 s while that lasts.
 * The second time in a row ends the page's process, and the crash recovery there is (onRenderProcessGone) does the rest.
 */
class Hang {
    private var times = 0

    /** The page does not answer. [counts]: the game was up and in front. True: end it. */
    fun unresponsive(counts: Boolean): Boolean {
        times = if (counts) times + 1 else 0
        return times >= TIMES
    }

    fun responsive() { times = 0 }

    companion object {
        const val TIMES = 2

        /** Watches [view]; [counts] is asked at each word, and [ending] hears before the page's process is ended. */
        fun watch(view: WebView, counts: () -> Boolean, ending: () -> Unit) {
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_VIEW_RENDERER_CLIENT_BASIC_USAGE) ||
                !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_VIEW_RENDERER_TERMINATE)) return
            val hang = Hang()
            WebViewCompat.setWebViewRenderProcessClient(view, object : WebViewRenderProcessClient() {
                override fun onRenderProcessUnresponsive(view: WebView, renderer: WebViewRenderProcess?) {
                    if (!hang.unresponsive(counts()) || renderer == null) return
                    hang.responsive()
                    ending()
                    renderer.terminate()
                }
                override fun onRenderProcessResponsive(view: WebView, renderer: WebViewRenderProcess?) = hang.responsive()
            })
        }
    }
}
