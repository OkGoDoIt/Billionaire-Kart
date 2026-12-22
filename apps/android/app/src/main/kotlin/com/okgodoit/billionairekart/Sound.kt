package com.okgodoit.billionairekart

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log

/**
 * The game's sound among the phone's other sounds.
 * - The player's own music or podcast goes on. The page hears `audio.otherPlaying {on: true}` (and `BKShell.otherAudio`
 *   before its first note), leaves its own music out, and keeps the engines and effects. The game does not ask for the
 *   audio focus then: asking is what would stop the other app.
 * - With nothing else playing the game asks for the focus, for as long as it is in front.
 * - A call, an alarm, or an assistant pauses the game, and so do headphones that are pulled out. The end of the call
 *   brings the sound back, and so does the player's next touch or key, in case the system never says that it ended.
 *
 * [onOther] hears when somebody else's music starts or stops, [onPause] when a reason to be quiet comes or goes.
 * Whether others play can only be asked while the game itself is silent, so it is asked before the game comes back.
 */
class Sound(private val context: Context, private val onOther: (Boolean) -> Unit, private val onPause: (Boolean) -> Unit) {
    private val audio = context.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
    private val rules = SoundRules()
    /** The game has focus or has a pending request, including a return during a call. */
    private var asked = false
    private var front = false
    private var quietSince = 0L

    val other get() = rules.other

    private val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(attributes)
        .setAcceptsDelayedFocusGain(true)
        .setOnAudioFocusChangeListener({ change -> focus(change) }, main)
        .build()

    /** An AudioManager.OnModeChangedListener (Android 12): a call is heard of even when others have the focus. */
    private var modes: Any? = null
    private val unplugged = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) { if (front) said("headphones out", rules.unplugged()) }
    }

    /** The game comes to the front and has not made a sound yet: at the launch, and before the page hears that it is back. */
    fun start() {
        if (audio == null || front) return
        front = true
        set(rules.arrived(playing = audio.isMusicActive, call = inCall(audio.mode)))
        if (!rules.other) ask()
        context.registerReceiver(unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
            modes = AudioManager.OnModeChangedListener { m -> if (front) said("audio mode $m", rules.call(inCall(m))) }.also { audio.addOnModeChangedListener(context.mainExecutor, it) }
    }

    /** The game left the screen: whoever was interrupted may go on. */
    fun stop() {
        if (audio == null || !front) return
        front = false
        audio.abandonAudioFocusRequest(request)
        asked = false
        try { context.unregisterReceiver(unplugged) } catch (_: Exception) {}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) (modes as? AudioManager.OnModeChangedListener)?.let { audio.removeOnModeChangedListener(it) }
        modes = null
        set(rules.left())
    }

    /** A touch or a key: the player plays on, whatever it was that had made the game quiet. */
    fun touched() {
        if (!rules.quiet || SystemClock.elapsedRealtime() - quietSince < TOUCH_AFTER_MS || audio == null || inCall(audio.mode)) return
        said("the player goes on", rules.touched())
        if (!rules.other) ask()
    }

    private fun ask() {
        if (asked) return
        // A phone call can lock focus while the game comes back. Keep the request
        // queued so Android can grant it and deliver future interruptions.
        val result = audio?.requestAudioFocus(request)
        asked = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED || result == AudioManager.AUDIOFOCUS_REQUEST_DELAYED
        if (result == AudioManager.AUDIOFOCUS_REQUEST_DELAYED) said("focus delayed", rules.focusDelayed())
        else Log.i(TAG, "sound: focus ${if (asked) "granted" else "refused"}")
    }

    private fun focus(change: Int) {
        if (!front || audio == null) return
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> said("focus back", rules.focusBack(inCall(audio.mode)))
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> said("focus lost for a moment", rules.focusAway())
            // for good: the player started something else, from the shade or with a button on the headphones
            AudioManager.AUDIOFOCUS_LOSS -> { asked = false; said("focus lost", rules.focusTaken()) }
            // AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK: the system turns the game down by itself
        }
    }

    private fun said(why: String, change: SoundRules.Change) {
        Log.i(TAG, "sound: $why")
        set(change)
    }

    private fun set(c: SoundRules.Change) {
        c.other?.let { Log.i(TAG, "sound: other music $it"); onOther(it) }
        c.quiet?.let { if (it) quietSince = SystemClock.elapsedRealtime(); onPause(it) }
    }

    companion object {
        private const val TAG = "BKShell"
        /** The finger that was steering when the call came is no answer to it. */
        private const val TOUCH_AFTER_MS = 800L
        /** A phone call that rings or is on. Not MODE_IN_COMMUNICATION: friends who talk over an app while they race. */
        fun inCall(mode: Int) = mode == AudioManager.MODE_RINGTONE || mode == AudioManager.MODE_IN_CALL
    }
}

/** What is heard, and why not: plain Kotlin, so the JVM tests can play every case. Each answer says only what changed. */
class SoundRules {
    data class Change(val other: Boolean? = null, val quiet: Boolean? = null)

    var other = false
        private set
    private val why = mutableSetOf<String>()
    val quiet get() = why.isNotEmpty()

    private fun change(fn: () -> Unit): Change {
        val o = other; val q = quiet
        fn()
        return Change(other.takeIf { it != o }, quiet.takeIf { it != q })
    }

    /** In front, and silent so far. */
    fun arrived(playing: Boolean, call: Boolean) = change { why.clear(); other = playing && !call; if (call) why += CALL }
    fun left() = change { why.clear() }
    fun call(on: Boolean) = change { if (on) why += CALL else { why -= CALL; why -= FOCUS } }
    fun focusAway() = change { why += FOCUS }
    fun focusDelayed() = change { why += DELAYED }
    fun focusBack(inCall: Boolean) = change {
        why -= DELAYED
        why -= FOCUS
        if (!inCall) why -= CALL // Android 8–11 have no mode listener.
    }
    fun focusTaken() = change { why -= DELAYED; why -= FOCUS; other = true }
    fun unplugged() = change { why += UNPLUGGED }
    fun touched() = change { why.clear() }

    private companion object { const val CALL = "call"; const val FOCUS = "focus"; const val DELAYED = "delayed"; const val UNPLUGGED = "unplugged" }
}
