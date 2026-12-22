package io.github.salehgnutux.sharik

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import java.io.File

/**
 * A voice message or a sound file at the ear (2.4.1). While the page plays one on the speaker it asks for the proximity
 * sensor; the phone raised to the ear: the page hands the sound over, it goes on here from the earpiece (voice-call
 * output, which the WebView's own player cannot use) and the screen goes off. Taken away from the ear: paused, and the
 * screen comes back. Put back to the ear (soon): it goes on. Nothing of this with a headset on, without an earpiece
 * (a tablet), without a proximity sensor, or during a call.
 */
class EarPlayer(private val ctx: Context, private val route: () -> CallRoute, private val say: (org.json.JSONObject) -> Unit) : SensorEventListener {
    private val main = Handler(Looper.getMainLooper())
    private val sm = ctx.getSystemService(SensorManager::class.java)
    private val am = ctx.getSystemService(AudioManager::class.java)
    private val sensor: Sensor? = sm?.getDefaultSensor(Sensor.TYPE_PROXIMITY)
    private var watching = false
    private var near = false
    private var player: MediaPlayer? = null
    private var file: File? = null
    private var lock: PowerManager.WakeLock? = null
    private var routed = false
    private var speed = 1f                                     // the voice message's speed (2.4.4): ×1, ×1.5 or ×2
    private val tick = object : Runnable { override fun run() { val p = player ?: return; if (p.isPlaying) say(ev("earpos").put("t", p.currentPosition / 1000.0)); main.postDelayed(this, 500) } }
    private val giveUp = Runnable { say(ev("earstop")); stop() }

    private fun ev(e: String) = org.json.JSONObject().put("ev", e)

    /** Whether the ear can be used at all now: a sensor, an earpiece, no headset in use. */
    fun usable(): Boolean {
        if (sensor == null || am == null) return false
        val outs = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
        if (outs.none { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }) return false
        val heads = setOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET)
        return outs.none { it.type in heads }
    }

    /** The page plays (or stopped playing) a sound on the speaker. On the main thread. */
    fun watch(on: Boolean): Boolean {
        if (on && !usable()) return false
        if (on == watching) return on
        watching = on
        if (on) {
            sm?.registerListener(this, sensor, SensorManager.SENSOR_DELAY_NORMAL)
            // the screen goes off by itself while something is at the ear, as in a call
            val pm = ctx.getSystemService(PowerManager::class.java)
            if (pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
                if (lock == null) lock = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "sharik:earplay").apply { setReferenceCounted(false) }
                lock?.let { if (!it.isHeld) it.acquire(30 * 60_000L) }
            }
        } else if (player == null) quiet()
        return true
    }

    private fun quiet() {
        sm?.unregisterListener(this)
        lock?.let { if (it.isHeld) it.release() }
        near = false; watching = false
    }

    override fun onSensorChanged(e: SensorEvent) {
        val s = sensor ?: return
        val n = e.values[0] < minOf(5f, s.maximumRange)
        if (n == near) return
        near = n
        say(ev("ear").put("near", n))
        val p = player ?: return
        if (n) { main.removeCallbacks(giveUp); toEar(); go(p); main.removeCallbacks(tick); main.post(tick) }
        else if (p.isPlaying) {
            // away from the ear: paused where it was; back within two minutes and it goes on
            runCatching { p.pause() }
            fromEar()
            say(ev("earpaused").put("t", p.currentPosition / 1000.0))
            main.removeCallbacks(giveUp); main.postDelayed(giveUp, 120_000)
        }
    }
    override fun onAccuracyChanged(s: Sensor?, a: Int) {}

    private fun toEar() { if (!routed) { routed = true; route().set(true, false) } }
    private fun fromEar() { if (routed) { routed = false; route().set(false, false) } }

    /**
     * Go on at the ear from `at` seconds: a sound file this app received (a content address), or the bytes of a voice
     * message (written to the app's own cache for the time it plays). Returns false when it cannot.
     */
    /** Starts it at its speed (setting a speed other than 0 also starts a prepared player). */
    private fun go(p: MediaPlayer) {
        runCatching { p.start() }
        if (speed != 1f) runCatching { p.playbackParams = p.playbackParams.setSpeed(speed) }
    }

    fun play(uri: Uri?, bytes: ByteArray?, at: Double, rate: Double = 1.0): Boolean {
        stopPlayer()
        speed = rate.toFloat().coerceIn(0.5f, 2f)
        val mp = MediaPlayer()
        return try {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            if (uri != null) mp.setDataSource(ctx, uri)
            else {
                val f = File(File(ctx.cacheDir, "ear").apply { mkdirs() }, "v" + System.nanoTime()); f.writeBytes(bytes ?: return false); file = f
                mp.setDataSource(f.path)
            }
            mp.setOnCompletionListener { say(ev("earend")); stop() }
            mp.setOnErrorListener { _, _, _ -> say(ev("earerr")); stop(); true }
            mp.prepare()
            if (at > 0) mp.seekTo((at * 1000).toInt())
            player = mp
            if (!watching) watch(true)                     // after the sound before it, the sensor is asked again
            toEar()
            if (near) { go(mp); main.post(tick) } else say(ev("earpaused").put("t", at))
            true
        } catch (e: Exception) { runCatching { mp.release() }; file?.delete(); file = null; false }
    }

    /** Where it is (seconds), and stopped: the page takes it back (a tap on the screen, another sound, the chat left). */
    fun stop(): Double {
        val t = player?.let { runCatching { it.currentPosition / 1000.0 }.getOrDefault(0.0) } ?: -1.0
        stopPlayer(); fromEar(); main.removeCallbacks(giveUp); quiet()
        return t
    }

    private fun stopPlayer() {
        main.removeCallbacks(tick)
        player?.let { runCatching { it.stop() }; runCatching { it.release() } }; player = null
        file?.delete(); file = null
    }
}
