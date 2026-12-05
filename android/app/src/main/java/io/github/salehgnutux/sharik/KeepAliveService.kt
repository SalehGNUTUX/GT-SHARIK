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
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
