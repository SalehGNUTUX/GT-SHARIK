package io.github.salehgnutux.sharik

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager

/**
 * Staying reachable on phones that freeze background apps (Realme/Oppo/OnePlus "Hans", Xiaomi, Huawei…),
 * the way GT-BMS does it: a foreground service is not enough there, the whole app is frozen a few seconds
 * after it leaves the screen, native threads included (measured: it ran 4% of the time with the screen off).
 *
 *  - an alarm every minute (allowed while the phone is idle): Android delivers it even to a frozen app, which
 *    wakes for a moment: it says "here I am" on the network, reconnects, receives what waited, then may
 *    be frozen again. Messages wait at most about a minute. If the system had stopped the service, it starts
 *    it again;
 *  - at power-on and after an update: started again by itself (if the user had not chosen "Quit");
 *  - while the user is in another app, with the "over other apps" permission they gave: a 1-pixel,
 *    transparent, untouchable window. These phones do not freeze an app that has a window on the screen.
 *    It is put back whenever the service (re)starts without the app on screen: after a reboot, or after the
 *    system killed the process, there is no activity whose onStop would have put it;
 *  - each wake-up keeps the alarm's broadcast open for a few seconds (goAsync): while an app is receiving a
 *    broadcast, Android (and the makers' freezers) count it as running in the foreground, so it is not frozen
 *    again before it has announced itself, reconnected and received;
 *  - when the task is swiped away, or the service is destroyed while it should run, an alarm a few seconds
 *    later starts it again (phones that kill the whole app on a swipe; a force stop still ends everything).
 */
object Wake {
    private const val EVERY_MS = 60_000L
    private const val HOLD_MS = 20_000L
    /** how long a wake-up keeps its broadcast open (time to announce, reconnect and receive) */
    const val RECEIVE_MS = 6_000L
    /** "back soon": after a swipe or an unexpected stop of the service */
    const val SOON_MS = 5_000L

    private fun pending(ctx: Context) = PendingIntent.getBroadcast(ctx, 41,
        Intent(ctx, WakeReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun schedule(ctx: Context, inMs: Long = EVERY_MS) {
        val am = ctx.getSystemService(AlarmManager::class.java) ?: return
        val at = SystemClock.elapsedRealtime() + inMs
        val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        runCatching {
            if (exact) am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending(ctx))
            else am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending(ctx))
        }
    }

    fun cancel(ctx: Context) { ctx.getSystemService(AlarmManager::class.java)?.cancel(pending(ctx)) }

    private var lock: PowerManager.WakeLock? = null
    @Volatile private var heldUntil = 0L
    /** Awake for a moment: long enough to announce, reconnect and receive (a hold in progress is only lengthened). */
    @Synchronized
    fun hold(ctx: Context, ms: Long = HOLD_MS) {
        val until = SystemClock.elapsedRealtime() + ms
        if (until <= heldUntil + ms / 2) return      // held long enough already (and not one binder call per packet)
        heldUntil = until
        val l = lock ?: ctx.applicationContext.getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sharik:wake").apply { setReferenceCounted(false) }.also { lock = it }
        runCatching { l.acquire(ms) }
    }

    fun running(ctx: Context) = ctx.getSharedPreferences("sharik", Context.MODE_PRIVATE).getBoolean("running", false)
    fun setRunning(ctx: Context, on: Boolean) = ctx.getSharedPreferences("sharik", Context.MODE_PRIVATE).edit().putBoolean("running", on).apply()

    // ---- the 1-pixel window while Sharik is not on the screen
    private var dot: View? = null
    /** the app's own screen is shown (between the activity's onStart and onStop) */
    @Volatile var uiShown = false

    /** The 1-pixel window when Sharik should run and its screen is not shown; none otherwise. */
    fun ensureVisible(ctx: Context) {
        val on = !uiShown && running(ctx)
        if (Looper.myLooper() == Looper.getMainLooper()) keepVisible(ctx, on)
        else Handler(Looper.getMainLooper()).post { keepVisible(ctx, on) }
    }

    fun keepVisible(ctx: Context, on: Boolean) {
        // the application's window manager: the window does not belong to any activity (it outlives them)
        val wm = ctx.applicationContext.getSystemService(WindowManager::class.java) ?: return
        if (!on) { dot?.let { v -> runCatching { wm.removeView(v) } }; dot = null; return }
        if (dot != null || !Settings.canDrawOverlays(ctx)) return
        val p = WindowManager.LayoutParams(1, 1, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.TRANSLUCENT).apply {
            gravity = Gravity.TOP or Gravity.START; x = 0; y = 0
            title = "Sharik"
        }
        val v = View(ctx.applicationContext).apply { setBackgroundColor(0) }
        if (runCatching { wm.addView(v, p) }.isSuccess) dot = v
    }
}

/** The alarm: wake, make sure everything runs, plan the next one. */
class WakeReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (!Wake.running(ctx)) return
        Wake.hold(ctx)
        Wake.schedule(ctx)
        if (Engine.alive()) Engine.pulse()
        KeepAliveService.start(ctx)          // also checks again what keeps the app awake (Bluetooth, location, silent sound)
        Wake.ensureVisible(ctx)
        // stay "receiving" for a few seconds: not frozen again before the work is done
        val done = goAsync()
        Handler(Looper.getMainLooper()).postDelayed({ runCatching { done.finish() } }, Wake.RECEIVE_MS)
    }
}

/** Power-on and app update: back by itself, as it was. */
class BootReceiver : BroadcastReceiver() {
    companion object {
        // the fast power-on of some makers (MediaTek-based phones among them) sends these instead of BOOT_COMPLETED
        private val ACTIONS = setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED,
            "android.intent.action.QUICKBOOT_POWERON", "com.htc.intent.action.QUICKBOOT_POWERON")
    }
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action !in ACTIONS) return
        if (!Wake.running(ctx)) return
        KeepAliveService.start(ctx)
        Wake.schedule(ctx)
    }
}
