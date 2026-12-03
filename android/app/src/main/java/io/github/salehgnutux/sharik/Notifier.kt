package io.github.salehgnutux.sharik

import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat

object Notifier {
    const val RUNNING_ID = 1
    private const val MSG_ID = 2
    private const val CALL_ID = 3
    private const val CH_RUN = "running"
    private const val CH_MSG = "messages"
    private const val CH_CALL = "calls"

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_RUN, ctx.getString(R.string.ch_running), NotificationManager.IMPORTANCE_MIN).apply { setShowBadge(false) })
        nm.createNotificationChannel(NotificationChannel(CH_MSG, ctx.getString(R.string.ch_messages), NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(CH_CALL, ctx.getString(R.string.ch_calls), NotificationManager.IMPORTANCE_HIGH))
    }

    private fun openApp(ctx: Context, req: Int) = PendingIntent.getActivity(ctx, req,
        Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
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
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .build()
    }

    /** A message or an incoming call while the app is not on screen. Calls also light the screen up. */
    fun show(app: Application, title: String, body: String, call: Boolean) {
        val b = NotificationCompat.Builder(app, if (call) CH_CALL else CH_MSG)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(title.take(80))
            .setContentText(body.take(200))
            .setContentIntent(openApp(app, if (call) 3 else 2))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(if (call) NotificationCompat.CATEGORY_CALL else NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        if (call) b.setFullScreenIntent(openApp(app, 4), true).setTimeoutAfter(50_000)
        runCatching { app.getSystemService(NotificationManager::class.java).notify(if (call) CALL_ID else MSG_ID, b.build()) }
    }

    fun clear(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.cancel(MSG_ID); nm.cancel(CALL_ID)
    }
}
