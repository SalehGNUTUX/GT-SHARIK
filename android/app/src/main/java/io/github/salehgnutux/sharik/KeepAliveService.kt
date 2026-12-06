package io.github.salehgnutux.sharik

import android.app.Application
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.Process

/** Keeps the process (and the WebView with its LAN connections) alive while the app is in the background. */
class KeepAliveService : Service() {

    companion object {
        const val STOP = "io.github.salehgnutux.sharik.STOP"
        fun start(ctx: Context) {
            runCatching { ctx.startForegroundService(Intent(ctx, KeepAliveService::class.java)) }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            Engine.shutdown()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            Process.killProcess(Process.myPid())
            return START_NOT_STICKY
        }
        val n = Notifier.running(this)
        if (Build.VERSION.SDK_INT >= 34) runCatching { startForeground(Notifier.RUNNING_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE) }
            .onFailure { startForeground(Notifier.RUNNING_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) }
        else startForeground(Notifier.RUNNING_ID, n)
        Engine.ensure(application as Application)
        Wake.setRunning(this, true); Wake.schedule(this)
        // started without the app on screen (reboot, alarm, restart by the system): the 1-pixel window now
        Wake.ensureVisible(this)
        return START_STICKY
    }

    /** Swiped away from the recent apps: some phones kill the whole app a moment later. Back in a few seconds then. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        if (!Wake.running(this)) return
        Wake.schedule(this, Wake.SOON_MS)
        Wake.ensureVisible(this)
    }

    /** Stopped by the system while it should run (not by "Quit"): started again by the alarm in a few seconds. */
    override fun onDestroy() {
        if (Wake.running(this)) Wake.schedule(this, Wake.SOON_MS)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
