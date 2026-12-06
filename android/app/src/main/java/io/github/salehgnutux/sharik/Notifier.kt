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
import androidx.core.app.Person

object Notifier {
    const val RUNNING_ID = 1
    private const val MSG_ID = 2
    private const val CALL_ID = 3
    // LOW, as GT-BMS's service: a MIN service notification is folded away and some makers' battery managers then
    // treat the app as a hidden background one (a channel's importance cannot be raised later: a new channel)
    private const val CH_RUN = "running-v2"
    // silent channels: the app plays the user's chosen tone itself (and follows silent / vibrate mode)
    private const val CH_MSG = "messages-v2"
    private const val CH_CALL = "calls-v2"
    const val EXTRA_CALL = "sharik.call"          // accept | acceptVideo | decline

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        listOf("messages", "calls", "running").forEach { runCatching { nm.deleteNotificationChannel(it) } }   // 1.0's channels made their own sound; "running" was MIN
        nm.createNotificationChannel(NotificationChannel(CH_RUN, ctx.getString(R.string.ch_running), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false); setSound(null, null); enableVibration(false) })
        nm.createNotificationChannel(NotificationChannel(CH_MSG, ctx.getString(R.string.ch_messages), NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null); enableVibration(false) })
        nm.createNotificationChannel(NotificationChannel(CH_CALL, ctx.getString(R.string.ch_calls), NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(null, null); enableVibration(false); lockscreenVisibility = Notification.VISIBILITY_PUBLIC })
    }

    private fun openApp(ctx: Context, req: Int, action: String? = null) = PendingIntent.getActivity(ctx, req,
        Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .apply { if (action != null) putExtra(EXTRA_CALL, action) },
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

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

    /** A message while the app is not on screen. */
    fun show(app: Application, title: String, body: String) {
        val b = NotificationCompat.Builder(app, CH_MSG)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(title.take(80))
            .setContentText(body.take(200))
            .setContentIntent(openApp(app, 2))
            .setAutoCancel(true).setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        runCatching { app.getSystemService(NotificationManager::class.java).notify(MSG_ID, b.build()) }
    }

    /**
     * An incoming call: Android's call notification with big answer / decline buttons (shown on top while another
     * app is in use) and, with the phone locked or the screen off, the full call screen over the lock screen.
     */
    fun incomingCall(app: Application, name: String, video: Boolean, l: Labels) {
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
            .setFullScreenIntent(openApp(app, 4), true)
            .setOngoing(true).setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setTimeoutAfter(50_000)
        // a video call: a third button, answer with the camera on
        if (video) b.addAction(NotificationCompat.Action.Builder(0, l.video, openApp(app, 7, "acceptVideo")).build())
        runCatching { app.getSystemService(NotificationManager::class.java).notify(CALL_ID, b.build()) }
    }
    class Labels(val title: String, val video: String)

    fun cancelCall(ctx: Context) { ctx.getSystemService(NotificationManager::class.java).cancel(CALL_ID) }

    fun clear(ctx: Context) { ctx.getSystemService(NotificationManager::class.java).cancel(MSG_ID) }

    fun canFullScreen(ctx: Context) = Build.VERSION.SDK_INT < 34 || ctx.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
    fun enabled(ctx: Context) = ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
}

/** "Decline" from the call notification, without opening the app. */
class CallActionReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.getStringExtra(Notifier.EXTRA_CALL) == "decline") Engine.callAction("decline")
        Notifier.cancelCall(ctx)
    }
}
