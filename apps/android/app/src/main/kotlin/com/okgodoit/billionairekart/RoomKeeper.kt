package com.okgodoit.billionairekart

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * A friends' room while its player is in another app, sending the invitation.
 *
 * Android 14 and later stop an app ten seconds after it left the screen, and its connection closes. So a short foreground
 * service ([RoomService], about three minutes, Android's limit) keeps the page going, and the page goes on telling of the
 * room. After that, or when Android has ended the page, the room is asked after about once a minute ([RoomJob]) for as
 * long as the server keeps the seat. A friend who joins and a race that starts are said in a notification; without the
 * permission for those everything else is the same.
 *
 * What is known is kept in the app's preferences, because the process may be a new one by then.
 */
class RoomKeeper(private val context: Context) {
    private val prefs = context.getSharedPreferences("room", Context.MODE_PRIVATE)
    private val notices = NotificationManagerCompat.from(context)

    var room: Room? = null
        private set
    var away = false
        private set
    /** Captured on a cold launch only, before back() clears the state used by the service. */
    fun interrupted(): Room.Seat? = prefs.getString("code", null)?.let {
        Room.Seat(it, prefs.getLong("until", 0), prefs.getString("origin", null))
    }

    /** `room.state`. */
    fun state(now: Room?) {
        val before = room
        room = now?.takeIf { !it.public }
        if (room?.calls != true) { // left, closed, or the last friend has gone: nothing to come back to
            if (away || before?.calls == true) quiet(context)
            away = false
            return
        }
        if (away) { if (before != null) tell(before, room!!) else save(room!!) }
    }

    /** The game left the screen. [origin]: the server. True: the page is kept going for a while. */
    fun leave(origin: String): Boolean {
        val r = room?.takeIf { it.calls } ?: return false
        away = true
        prefs.edit().putString("origin", origin).putLong("until", System.currentTimeMillis() + r.holdMs).remove("missed").apply()
        save(r)
        return try {
            RoomService.wanted = true
            context.startForegroundService(Intent(context, RoomService::class.java))
            // A process killed with its foreground service receives no timeout callback. Arrange the
            // handover now, while the process is alive. Back cancels the job on a short visit away.
            if (r.holdMs > RoomService.MAX_MS) RoomJob.next(context, after = RoomService.MAX_MS)
            Log.i(TAG, "room: kept open while away")
            true
        } catch (e: Exception) { // Android says no to a service now and then (ForegroundServiceStartNotAllowedException)
            Log.w(TAG, "room: not kept open: ${e.message}")
            RoomJob.next(context)
            false
        }
    }

    /** The page ended while the player was away: from here on the server is asked. */
    fun pageGone() { if (away) RoomJob.next(context) }

    /** The game is back in front. True: somebody came in meanwhile. */
    fun back(): Boolean {
        val heard = prefs.getBoolean("missed", false) && kept(context) != null
        away = false
        quiet(context)
        return heard
    }

    private fun save(r: Room) = save(prefs, r)

    private fun tell(before: Room, now: Room) {
        save(now)
        val news = now.newsSince(before) ?: return showOpen(context, now).let {}
        if (news is Room.News.Joined) prefs.edit().putBoolean("missed", true).apply()
        say(context, news, now)
    }

    val mayNotify get() = notices.areNotificationsEnabled()

    /**
     * Whether to ask for the permission: once, when the player comes back and finds that a friend came in meanwhile,
     * which is the moment a word about it would have helped. Before Android 13 there is nothing to ask.
     */
    fun shouldAsk(heard: Boolean): Boolean {
        if (!heard || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || prefsAsked.getBoolean("notifications", false)) return false
        if (context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return false
        prefsAsked.edit().putBoolean("notifications", true).apply()
        return true
    }
    private val prefsAsked get() = context.getSharedPreferences("asked", Context.MODE_PRIVATE)

    companion object {
        private const val TAG = "BKRoom"
        private const val OPEN = "room-open"
        private const val NEWS = "room-news"
        const val OPEN_ID = 1
        private const val NEWS_ID = 2

        private fun save(prefs: android.content.SharedPreferences, r: Room) = prefs.edit().putString("code", r.code).putInt("members", r.members)
            .putString("phase", r.phase).putString("joined", r.joined).putInt("count", r.count ?: -1).putLong("holdMs", r.holdMs).apply()

        /** The room as it was last known, while its seat is still kept; null: none. */
        fun kept(context: Context): Room? {
            val p = context.getSharedPreferences("room", Context.MODE_PRIVATE)
            val code = p.getString("code", null) ?: return null
            if (!Room.CODE.matches(code) || System.currentTimeMillis() >= p.getLong("until", 0)) return null
            return Room(code, false, p.getInt("members", 1), p.getString("phase", null) ?: "lobby", p.getString("joined", null), p.getInt("count", -1).takeIf { it >= 0 }, p.getLong("holdMs", 0))
        }

        fun quiet(context: Context) {
            // Also invalidate any answer already on its way from RoomJob, and forget the last guest.
            context.getSharedPreferences("room", Context.MODE_PRIVATE).edit().clear().apply()
            RoomService.stop(context)
            context.getSystemService(JobScheduler::class.java)?.cancel(RoomJob.ID)
            NotificationManagerCompat.from(context).run { cancel(OPEN_ID); cancel(NEWS_ID) }
        }

        private fun channels(context: Context) {
            val nm = context.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(OPEN, context.getString(R.string.room_channel_open), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            nm.createNotificationChannel(NotificationChannel(NEWS, context.getString(R.string.room_channel_news), NotificationManager.IMPORTANCE_HIGH))
        }

        private fun notice(context: Context, channel: String, code: String): NotificationCompat.Builder {
            channels(context)
            val open = Intent(Intent.ACTION_VIEW, Uri.parse("bkart://open/" + Room.back(code)), context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            return NotificationCompat.Builder(context, channel).setSmallIcon(R.drawable.ic_mark).setColor(context.getColor(R.color.bk_mark))
                .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
                .setCategory(NotificationCompat.CATEGORY_SOCIAL)
        }

        private fun here(context: Context, members: Int) =
            if (members > 1) context.resources.getQuantityString(R.plurals.room_here, members, members) else context.getString(R.string.room_waiting)

        fun openNotice(context: Context, r: Room): Notification = notice(context, OPEN, r.code)
            .setContentTitle(context.getString(R.string.room_open, r.code)).setContentText(here(context, r.members))
            .setOngoing(true).setOnlyAlertOnce(true).setTimeoutAfter(left(context)).build()

        private fun left(context: Context) = (context.getSharedPreferences("room", Context.MODE_PRIVATE).getLong("until", 0) - System.currentTimeMillis()).coerceAtLeast(1000)

        private fun post(context: Context, id: Int, n: Notification) {
            val nm = NotificationManagerCompat.from(context)
            try { if (nm.areNotificationsEnabled()) nm.notify(id, n) } catch (e: SecurityException) { Log.i(TAG, "room: no permission for a notice") }
        }

        /** The quiet notice with how many are there; only where it shows already, so that a short look elsewhere shows none. */
        fun showOpen(context: Context, r: Room) {
            val shown = context.getSystemService(NotificationManager::class.java).activeNotifications.any { it.id == OPEN_ID }
            if (shown) post(context, OPEN_ID, openNotice(context, r))
        }

        fun say(context: Context, news: Room.News, r: Room) {
            val title = when (news) {
                is Room.News.Starting -> context.getString(R.string.room_starting)
                is Room.News.Joined -> news.name?.let { context.getString(R.string.room_joined, it) } ?: context.getString(R.string.room_joined_friend)
            }
            Log.i(TAG, "room: ${if (news is Room.News.Joined) "somebody joined" else "the race is starting"} (${r.members} there)")
            post(context, NEWS_ID, notice(context, NEWS, r.code).setContentTitle(title).setContentText(here(context, r.members))
                .setAutoCancel(true).setTimeoutAfter(left(context)).build())
            showOpen(context, r)
        }

        /** From the job: what the server says now. */
        fun heard(context: Context, before: Room, now: Room) {
            val p = context.getSharedPreferences("room", Context.MODE_PRIVATE)
            save(p, now)
            // the page says who came last by name, the server also by number: the first answer only sets the number
            val news = now.newsSince(before) ?: return showOpen(context, now)
            if (news is Room.News.Joined) p.edit().putBoolean("missed", true).apply()
            say(context, news, now)
        }
    }
}

/** Keeps the page going for as long as Android allows, which is about three minutes. */
class RoomService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private val over = Runnable { finish() }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val room = RoomKeeper.kept(this)
        // started is a promise to show a notice, even if there is nothing left to keep
        val notice = RoomKeeper.openNotice(this, room ?: Room("----", false, 1, "lobby", null, null, 0))
        try {
            ServiceCompat.startForeground(this, RoomKeeper.OPEN_ID, notice,
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE else 0)
        } catch (e: Exception) { Log.w("BKRoom", "room: no service: ${e.message}"); room?.let { RoomJob.next(this) }; stopSelf(); return START_NOT_STICKY }
        up = true
        if (room == null || !wanted) { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf() }
        else { main.removeCallbacks(over); main.postDelayed(over, MAX_MS) }
        return START_NOT_STICKY
    }

    /** Android 14: the time is up. */
    override fun onTimeout(startId: Int) = finish()

    private fun finish() {
        Log.i("BKRoom", "room: the page may stop now; the server is asked from here on")
        main.removeCallbacks(over)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH) // the notice stays, and is the way back
        stopSelf()
    }

    /** The player closed the game in the list of recent apps: that is not "away". */
    override fun onTaskRemoved(rootIntent: Intent?) = RoomKeeper.quiet(this)

    override fun onDestroy() { up = false; main.removeCallbacks(over); super.onDestroy() }

    companion object {
        const val MAX_MS = 170_000L
        private var up = false
        var wanted = false

        /** A service that is stopped between its start and its notice takes the whole app down with it: it stops itself then. */
        fun stop(context: Context) {
            wanted = false
            if (up) context.stopService(Intent(context, RoomService::class.java))
        }
    }
}

/** Asks the server about the room once, and comes again in a minute, until the seat is given up. */
class RoomJob : JobService() {
    private val main = Handler(Looper.getMainLooper())
    private var active: JobParameters? = null

    override fun onStartJob(params: JobParameters): Boolean {
        val before = RoomKeeper.kept(this) ?: return false
        val prefs = getSharedPreferences("room", MODE_PRIVATE)
        val origin = prefs.getString("origin", null) ?: return false
        val until = prefs.getLong("until", 0)
        active = params
        thread(name = "room-news", isDaemon = true) {
            val answer = try { ask(origin, before) } catch (e: Exception) { Log.i("BKRoom", "room: no answer: ${e.message}"); before }
            main.post {
                if (active !== params) return@post
                active = null
                jobFinished(params, false)
                if (until != prefs.getLong("until", 0)) return@post // back, or away a second time
                val current = RoomKeeper.kept(this) ?: return@post
                if (current != before) return@post next(this) // a newer update already arrived from the page
                if (answer == null) return@post RoomKeeper.quiet(this).also { Log.i("BKRoom", "room: closed") }
                if (answer != before) RoomKeeper.heard(this, before, answer)
                next(this)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean { active = null; return true }

    /** The room as it is now, or null when it is gone. */
    private fun ask(origin: String, r: Room): Room? {
        val c = URL("$origin/api/rooms/news?members=${r.members}&phase=${r.phase}&wait=0").openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15_000; c.readTimeout = 15_000; c.instanceFollowRedirects = false
            c.setRequestProperty("X-BK-Room", r.code)
            token()?.let { c.setRequestProperty("X-BK-Player", it) }
            return when (c.responseCode) {
                200 -> Room.ofNews(JSONObject(c.inputStream.use { String(it.readNBytesOrAll(64 * 1024)) }), r)
                404 -> null
                else -> r
            }
        } finally { c.disconnect() }
    }

    /** Who the player is online: the page keeps it in the app's save. */
    private fun token(): String? = try {
        SaveStore.peek(File(filesDir, "save"), "billionaire-kart-v2:player")?.let { JSONObject(it.v).optString("token") }?.takeIf { TOKEN.matches(it) }
    } catch (e: Exception) { null }

    companion object {
        const val ID = 1
        private const val EVERY_MS = 60_000L
        private val TOKEN = Regex("[A-Za-z0-9_.-]{1,400}")

        fun next(context: Context, after: Long = 0) {
            RoomKeeper.kept(context) ?: return
            val job = JobInfo.Builder(ID, ComponentName(context, RoomJob::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(after + EVERY_MS).setOverrideDeadline(after + EVERY_MS * 2).build()
            try { context.getSystemService(JobScheduler::class.java)?.schedule(job) }
            catch (_: IllegalStateException) { Log.i("BKRoom", "room: cannot schedule news right now") }
        }

        private fun java.io.InputStream.readNBytesOrAll(max: Int): ByteArray {
            val out = java.io.ByteArrayOutputStream(); val buf = ByteArray(4096)
            while (out.size() < max) { val n = read(buf); if (n < 0) break; out.write(buf, 0, n) }
            return out.toByteArray()
        }
    }
}
