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
            Stay.stopAll(this)
            Engine.shutdown()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            Process.killProcess(Process.myPid())
            return START_NOT_STICKY
        }
        val n = Notifier.running(this)
        foreground(n)
        Engine.ensure(application as Application)
        // Bluetooth, location or a silent sound: whichever keeps the phone from freezing the app (Stay.kt)
        Stay.apply(this, Engine.awakeWanted())
        android.os.Handler(mainLooper).postDelayed({ if (Stay.typesFor(this) != shownTypes) foreground(Notifier.running(this)) }, 500)
        Wake.setRunning(this, true); Wake.schedule(this)
        // started without the app on screen (reboot, alarm, restart by the system): the 1-pixel window now
        Wake.ensureVisible(this)
        return START_STICKY
    }

    private var shownTypes = -1

    /** The service's types follow what is in use; a type Android refuses now (e.g. location from the background) is left out. */
    private fun foreground(n: android.app.Notification) {
        if (Build.VERSION.SDK_INT < 29) { startForeground(Notifier.RUNNING_ID, n); return }
        val want = Stay.typesFor(this)
        val mic = if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
        val tries = listOf(want, want and ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION.inv(),
            want and (ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK).inv(),
            want and (ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK or mic).inv(),
            if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0).distinct()
        for (t in tries) if (runCatching { if (t == 0) startForeground(Notifier.RUNNING_ID, n) else startForeground(Notifier.RUNNING_ID, n, t) }.isSuccess) { shownTypes = want; return }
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
