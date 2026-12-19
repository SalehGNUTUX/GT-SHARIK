package io.github.salehgnutux.sharik

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.RequiresApi

/**
 * Where a call's voice comes out: the earpiece, or the speaker when the person switches it on. The WebView chooses an
 * output of its own each time it opens the microphone (the loudspeaker when no headset is plugged in), after the app
 * has chosen; so the person's choice is watched during the call and put back.
 */
class CallRoute(private val ctx: Context) {
    private companion object {
        val AGAIN = longArrayOf(250, 800, 2000, 4000)      // after each change, for phones that do not tell (before Android 12)
        const val WINDOW_MS = 5_000L; const val MAX_FIXES = 8
        val HEADSETS = setOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET)
        val BLUETOOTH = setOf(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET)
    }
    private val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val main = Handler(Looper.getMainLooper())
    private var active = false
    private var speaker = false
    private var since = 0L; private var fixes = 0
    private var watch: Any? = null
    private val check = Runnable { fix() }

    /** On the main thread. */
    fun set(on: Boolean, loud: Boolean) {
        main.removeCallbacks(check)
        val was = active
        active = on; speaker = loud; fixes = 0
        if (on) {
            apply()
            if (Build.VERSION.SDK_INT >= 31) listen(true)
            for (ms in AGAIN) main.postDelayed(check, ms)
        } else if (was) {
            if (Build.VERSION.SDK_INT >= 31) { listen(false); runCatching { am.clearCommunicationDevice() } }
            else @Suppress("DEPRECATION") run { am.isSpeakerphoneOn = false }
            am.mode = AudioManager.MODE_NORMAL
        }
    }

    private fun apply() {
        if (am.mode != AudioManager.MODE_IN_COMMUNICATION) am.mode = AudioManager.MODE_IN_COMMUNICATION
        if (Build.VERSION.SDK_INT >= 31) want()?.let { w -> if (am.communicationDevice?.id != w.id) runCatching { am.setCommunicationDevice(w) } }
        else @Suppress("DEPRECATION") run { if (am.isSpeakerphoneOn != speaker) am.isSpeakerphoneOn = speaker }
    }

    /** The output that should be in use; a Bluetooth headset already in use is left, unless the speaker is asked for. */
    @RequiresApi(31)
    private fun want(): AudioDeviceInfo? {
        val all = am.availableCommunicationDevices
        if (speaker) return all.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
        all.firstOrNull { it.type in HEADSETS }?.let { return it }
        am.communicationDevice?.let { if (it.type in BLUETOOTH) return it }
        return all.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE }      // a tablet has none: left as it is
    }

    private fun right(): Boolean {
        if (am.mode != AudioManager.MODE_IN_COMMUNICATION) return false
        if (Build.VERSION.SDK_INT >= 31) { val w = want() ?: return true; return am.communicationDevice?.id == w.id }
        @Suppress("DEPRECATION") return am.isSpeakerphoneOn == speaker
    }

    /** Puts the choice back if something changed it; a few times at most in a row, never a tug of war. */
    private fun fix() {
        if (!active || right()) return
        val now = SystemClock.elapsedRealtime()
        if (now - since > WINDOW_MS) { since = now; fixes = 0 }
        if (fixes++ < MAX_FIXES) apply()
    }

    @RequiresApi(31)
    private fun listen(on: Boolean) {
        @Suppress("UNCHECKED_CAST") val old = watch as? Pair<AudioManager.OnCommunicationDeviceChangedListener, AudioManager.OnModeChangedListener>
        if (on == (old != null)) return
        if (on) {
            val later = { main.removeCallbacks(check); main.postDelayed(check, 60); Unit }
            val p = Pair(AudioManager.OnCommunicationDeviceChangedListener { later() }, AudioManager.OnModeChangedListener { later() })
            runCatching { am.addOnCommunicationDeviceChangedListener(ctx.mainExecutor, p.first); am.addOnModeChangedListener(ctx.mainExecutor, p.second) }
            watch = p
        } else {
            runCatching { am.removeOnCommunicationDeviceChangedListener(old!!.first) }; runCatching { am.removeOnModeChangedListener(old!!.second) }
            watch = null
        }
    }
}
