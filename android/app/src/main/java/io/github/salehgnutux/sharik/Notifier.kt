package io.github.salehgnutux.sharik

import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import androidx.core.app.Person

object Notifier {
    const val RUNNING_ID = 1
    private const val MSG_ID = 2
    private const val CALL_ID = 3
    private const val GAME_ID = 4
    // LOW, as GT-BMS's service: a MIN service notification is folded away and some makers' battery managers then
    // treat the app as a hidden background one (a channel's importance cannot be raised later: a new channel)
    private const val CH_RUN = "running-v2"
    // silent channels: the app plays the user's chosen tone itself (and follows silent / vibrate mode)
    const val CH_MSG = "messages-v2"
    const val CH_CALL = "calls-v2"
    const val EXTRA_CALL = "sharik.call"          // accept | acceptVideo | decline
    const val EXTRA_ACT = "sharik.act"            // game:accept | game:decline | open:<chat>
    // the app's own buttons carry this (made anew each run): another app starting Sharik cannot press them
    const val EXTRA_TOKEN = "sharik.token"
    // 2.5.2: kept in the app's private settings (made once): a notification posted before the app was closed by the
    // system still opens its chat when tapped later (a token made anew each run refused it). Other apps cannot read it.
    @Volatile private var token: String? = null
    fun token(ctx: Context): String = token ?: synchronized(this) {
        token ?: run {
            val p = ctx.getSharedPreferences("sharik.notify", Context.MODE_PRIVATE)
            p.getString("token", null) ?: java.util.UUID.randomUUID().toString().also { p.edit().putString("token", it).apply() }
        }.also { token = it }
    }
    const val EXTRA_REPLY = "sharik.reply"        // the text written in a message notification (2.5.2)
    const val EXTRA_CHAT = "sharik.chat"

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        listOf("messages", "calls", "running").forEach { runCatching { nm.deleteNotificationChannel(it) } }   // 1.0's channels made their own sound; "running" was MIN
        nm.createNotificationChannel(NotificationChannel(CH_RUN, ctx.getString(R.string.ch_running), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false); setSound(null, null); enableVibration(false) })
        nm.createNotificationChannel(NotificationChannel(CH_MSG, ctx.getString(R.string.ch_messages), NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null); enableVibration(false) })
        nm.createNotificationChannel(NotificationChannel(CH_CALL, ctx.getString(R.string.ch_calls), NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(null, null); enableVibration(false); lockscreenVisibility = Notification.VISIBILITY_PUBLIC })
    }

    fun appIntent(ctx: Context, action: String? = null, act: String? = null): Intent =
        Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(EXTRA_TOKEN, token(ctx))
            .apply { if (action != null) putExtra(EXTRA_CALL, action); if (act != null) putExtra(EXTRA_ACT, act) }

    private fun openApp(ctx: Context, req: Int, action: String? = null, act: String? = null) =
        PendingIntent.getActivity(ctx, req, appIntent(ctx, action, act), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** The person's picture (or nothing) for the notification's large icon. */
    private fun face(s: String?): android.graphics.Bitmap? {
        if (s.isNullOrBlank() || !s.startsWith("data:image/") || s.length > 400_000) return null
        return runCatching { val b = android.util.Base64.decode(s.substringAfter(','), android.util.Base64.DEFAULT); android.graphics.BitmapFactory.decodeByteArray(b, 0, b.size) }.getOrNull()
    }

    fun running(ctx: Context): Notification {
        val stop = PendingIntent.getService(ctx, 9, Intent(ctx, KeepAliveService::class.java).setAction(KeepAliveService.STOP), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(ctx, CH_RUN)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(ctx.getString(R.string.running_title))
            .setContentText(ctx.getString(R.string.running_text))
            .setContentIntent(openApp(ctx, 1))
            .addAction(0, ctx.getString(R.string.quit), stop)
            .setOngoing(true).setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()
    }

    /**
     * A message (or anything else) while the app is not on screen. `peek`: Android shows it on top of the app in use;
     * not when the app's own card already does (a "silent" notification only waits in the shade: no sound either
     * way, the app plays its own tones).
     */
    fun show(app: Application, title: String, body: String, peek: Boolean = true) {
        val b = NotificationCompat.Builder(app, CH_MSG)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(title.take(80))
            .setContentText(body.take(200))
            .setContentIntent(openApp(app, 2))
            .setAutoCancel(true).setSilent(!peek)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        runCatching { app.getSystemService(NotificationManager::class.java).notify(MSG_ID, b.build()) }
    }

    /** From the page: a message (opens its chat), a game invitation (play / later) or a group call. */
    fun popup(app: Application, o: org.json.JSONObject, peek: Boolean) {
        val kind = o.optString("kind"); val ref = o.optString("ref").take(64)
        val game = kind == "game"
        val b = NotificationCompat.Builder(app, CH_MSG)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(o.optString("title").take(80))
            .setContentText(o.optString("body").take(200))
            .setSubText(o.optString("tag").take(40).ifBlank { null })
            .setLargeIcon(face(o.optString("avatar")))
            // each chat its own request code: a tap opens that chat, not the last one written to (2.5.2)
            .setContentIntent(if (game) openApp(app, 10) else openApp(app, 0x10000 + (ref.hashCode() and 0xffff), act = if (ref.isNotEmpty()) "open:$ref" else null))
            .setAutoCancel(true).setSilent(!peek)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(if (game) NotificationCompat.CATEGORY_EVENT else if (kind == "gcall") NotificationCompat.CATEGORY_CALL else NotificationCompat.CATEGORY_MESSAGE)
            // an invitation shows whole on the lock screen (who and which game), as a call does; a message stays private
            .setVisibility(if (game) NotificationCompat.VISIBILITY_PUBLIC else NotificationCompat.VISIBILITY_PRIVATE)
        if (game) {
            val acts = o.optJSONArray("actions")
            fun label(id: String): String { for (i in 0 until (acts?.length() ?: 0)) { val a = acts!!.optJSONObject(i) ?: continue; if (a.optString("id") == id) return a.optString("label").take(30) }; return id }
            val later = PendingIntent.getBroadcast(app, 12, Intent(app, CallActionReceiver::class.java).setAction(EXTRA_ACT).putExtra(EXTRA_ACT, "game:decline"),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            b.addAction(0, label("decline"), later).addAction(0, label("accept"), openApp(app, 13, act = "game:accept"))
                .setTimeoutAfter(o.optLong("ttl", 60_000).coerceIn(5_000, 120_000))
        }
        // 2.5.2: a reply written in the notification itself (only when the page offers it: no app lock)
        if (kind == "msg" && ref.isNotEmpty() && o.optBoolean("reply")) {
            val ri = RemoteInput.Builder(EXTRA_REPLY).setLabel(o.optString("replyLabel").take(40).ifBlank { "…" }).build()
            val pi = PendingIntent.getBroadcast(app, 0x20000 + (ref.hashCode() and 0xffff),
                Intent(app, ReplyReceiver::class.java).putExtra(EXTRA_CHAT, ref),
                PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0))
            b.addAction(NotificationCompat.Action.Builder(0, o.optString("replyLabel").take(30).ifBlank { "↩" }, pi)
                .addRemoteInput(ri).setAllowGeneratedReplies(false).setShowsUserInterface(false)
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).build())
        }
        // one notification for each chat (the tag), so that several chats wait side by side and each reply reaches its own
        runCatching { val nm = app.getSystemService(NotificationManager::class.java); if (game) nm.notify(GAME_ID, b.build()) else nm.notify(if (ref.isNotEmpty()) "c:$ref" else null, MSG_ID, b.build()) }
    }

    /** After a reply from the notification: a short word in its place, then gone. */
    fun replied(ctx: Context, chat: String, text: String) {
        val b = NotificationCompat.Builder(ctx, CH_MSG).setSmallIcon(R.drawable.ic_notify).setContentText(text.take(120))
            .setSilent(true).setTimeoutAfter(4_000).setAutoCancel(true)
            .setContentIntent(openApp(ctx, 0x10000 + (chat.hashCode() and 0xffff), act = "open:$chat"))
        runCatching { ctx.getSystemService(NotificationManager::class.java).notify("c:$chat", MSG_ID, b.build()) }
    }

    fun cancelGame(ctx: Context) { ctx.getSystemService(NotificationManager::class.java).cancel(GAME_ID) }

    /**
     * An incoming call: Android's call notification with big answer / decline buttons (shown on top while another
     * app is in use) and, with the phone locked or the screen off, the full call screen over the lock screen.
     */
    fun incomingCall(app: Application, name: String, video: Boolean, l: Labels, peek: Boolean = true, avatar: String? = null) {
        val person = Person.Builder().setName(name.take(60).ifBlank { "?" }).setImportant(true).build()
        val decline = PendingIntent.getBroadcast(app, 5, Intent(app, CallActionReceiver::class.java).setAction(EXTRA_CALL).putExtra(EXTRA_CALL, "decline"),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val answer = openApp(app, 6, "accept")
        val b = NotificationCompat.Builder(app, CH_CALL)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(name.take(60))
            .setContentText(l.title)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(person, decline, answer).setIsVideo(video)
                .setAnswerButtonColorHint(0xFF22C55E.toInt()).setDeclineButtonColorHint(0xFFEF4444.toInt()))
            .setContentIntent(openApp(app, 4))
            .setLargeIcon(face(avatar))
            .setOngoing(true).setSilent(!peek)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setTimeoutAfter(50_000)
        // a video call: a third button, answer with the camera on
        if (video) b.addAction(NotificationCompat.Action.Builder(0, l.video, openApp(app, 7, "acceptVideo")).build())
        // the full call screen when the phone is locked; on top of the app in use, the call alert (or the app's card)
        if (peek) b.setFullScreenIntent(openApp(app, 4), true)
        runCatching { app.getSystemService(NotificationManager::class.java).notify(CALL_ID, b.build()) }
    }
    class Labels(val title: String, val video: String)

    /** A call going on: in the notifications while it lasts, with how long, and end / mute (the app may be off the screen). */
    private const val ONGOING_ID = 5
    class CallLabels(val live: String, val calling: String, val hangup: String, val mute: String, val unmute: String)
    fun ongoingCall(app: Application, name: String, live: Boolean, since: Long, muted: Boolean, l: CallLabels, avatar: String? = null) {
        fun act(req: Int, what: String) = PendingIntent.getBroadcast(app, req, Intent(app, CallActionReceiver::class.java).setAction(EXTRA_CALL).putExtra(EXTRA_CALL, what),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = NotificationCompat.Builder(app, CH_RUN)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(name.take(60).ifBlank { "?" })
            .setContentText(if (live) l.live else l.calling)
            .setLargeIcon(face(avatar))
            .setContentIntent(openApp(app, 8))
            .setOngoing(true).setSilent(true).setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .addAction(NotificationCompat.Action.Builder(0, if (muted) l.unmute else l.mute, act(9, "mute")).build())
            .addAction(NotificationCompat.Action.Builder(0, l.hangup, act(10, "hangup")).build())
        if (live && since > 0) b.setWhen(since).setUsesChronometer(true).setShowWhen(true)
        runCatching { app.getSystemService(NotificationManager::class.java).notify(ONGOING_ID, b.build()) }
    }
    fun cancelOngoing(ctx: Context) { ctx.getSystemService(NotificationManager::class.java).cancel(ONGOING_ID) }

    fun cancelCall(ctx: Context) { ctx.getSystemService(NotificationManager::class.java).cancel(CALL_ID) }

    /** The message notifications: all of them, or one chat's (opened in the app). */
    fun clear(ctx: Context, chat: String? = null) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        runCatching { for (n in nm.activeNotifications) if (n.id == MSG_ID && (chat == null || n.tag == "c:$chat")) nm.cancel(n.tag, n.id) }
            .onFailure { nm.cancel(MSG_ID) }
    }

    fun canFullScreen(ctx: Context) = Build.VERSION.SDK_INT < 34 || ctx.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
    fun enabled(ctx: Context) = ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled()

    /**
     * 2.5.4: the messages and calls channels as the person left them. Android lets a long press on a notification mute a
     * channel (or turn it off) while the app's notifications stay "on": then nothing pops up and nothing is heard.
     * → the first channel that is muted or off ("messages-v2" / "calls-v2"), or null when both may alert.
     */
    fun quietChannel(ctx: Context): String? {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        for (id in listOf(CH_MSG, CH_CALL)) {
            val c = nm.getNotificationChannel(id) ?: continue
            if (c.importance < NotificationManager.IMPORTANCE_DEFAULT) return id
        }
        return null
    }
}

/** A reply written in a message notification (2.5.2): handed to the page, which sends it as from the chat. */
class ReplyReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val chat = intent.getStringExtra(Notifier.EXTRA_CHAT) ?: return
        val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(Notifier.EXTRA_REPLY)?.toString()?.trim() ?: return
        if (text.isEmpty() || !Regex("(g:)?[0-9a-f]{24,32}").matches(chat)) return
        Engine.reply(ctx, chat, text.take(4000))
    }
}

/** "Decline" from the call notification, without opening the app. */
class CallActionReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == Notifier.EXTRA_ACT) { if (intent.getStringExtra(Notifier.EXTRA_ACT) == "game:decline") Engine.act("game:decline"); Notifier.cancelGame(ctx); return }
        when (val what = intent.getStringExtra(Notifier.EXTRA_CALL)) {
            "decline" -> { Engine.callAction("decline"); Notifier.cancelCall(ctx) }
            "hangup", "mute" -> Engine.callAction(what)      // the call going on: its notification stays until it ends
            else -> Notifier.cancelCall(ctx)
        }
    }
}
