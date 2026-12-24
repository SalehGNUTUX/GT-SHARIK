package io.github.salehgnutux.sharik

import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.RequiresApi

/**
 * Where a call's voice comes out. 2.4.9: a headset comes first, wired or Bluetooth, in voice and video calls alike;
 * without one, the earpiece (voice) or the speaker (video); the person may pick another of those there are
 * ("speaker", "earpiece", "wired", "bt"). A headset plugged in or connected during the call takes the voice; taken
 * away, the voice goes back where it belongs. The WebView chooses an output of its own each time it opens the
 * microphone, after the app has chosen; so the choice is watched during the call and put back.
 * [onChange] hears the output in use and the outputs there are, whenever they change (on the main thread).
 */
class CallRoute(private val ctx: Context, private val onChange: ((String, List<String>) -> Unit)? = null) {
    private companion object {
        val AGAIN = longArrayOf(250, 800, 2000, 4000)      // after each change, for phones that do not tell (before Android 12)
        const val WINDOW_MS = 5_000L; const val MAX_FIXES = 8
        val HEADSETS = setOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET)
        val BLUETOOTH = setOf(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, 26 /* TYPE_BLE_HEADSET */, 23 /* TYPE_HEARING_AID */)
        val KINDS = setOf("speaker", "earpiece", "wired", "bt")
        fun kind(d: AudioDeviceInfo): String? = when (d.type) {
            AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "earpiece"
            in HEADSETS -> "wired"
            in BLUETOOTH -> "bt"
            else -> null
        }
    }
    private val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val main = Handler(Looper.getMainLooper())
    private var active = false
    private var loud = false
    private var pick = ""
    private var since = 0L; private var fixes = 0
    private var watch: Any? = null
    private var said = ""
    private val check = Runnable { fix(); tell() }
    private val devices = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) {
            // a headset came: it takes the voice, whatever was picked before
            if (added.any { kind(it) == "wired" || kind(it) == "bt" }) pick = ""
            again()
        }
        override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) { again() }
    }

    /** On the main thread. [choice]: "" for the usual way, or one of [KINDS]. */
    fun set(on: Boolean, speaker: Boolean, choice: String = "") {
        main.removeCallbacks(check)
        val was = active
        active = on; loud = speaker; pick = if (choice in KINDS) choice else ""; fixes = 0
        if (on) {
            if (!was) { runCatching { am.registerAudioDeviceCallback(devices, main) } }
            apply()
            if (Build.VERSION.SDK_INT >= 31) listen(true)
            for (ms in AGAIN) main.postDelayed(check, ms)
            tell()
        } else if (was) {
            runCatching { am.unregisterAudioDeviceCallback(devices) }
            if (Build.VERSION.SDK_INT >= 31) { listen(false); runCatching { am.clearCommunicationDevice() } }
            else @Suppress("DEPRECATION") run { am.isSpeakerphoneOn = false; if (am.isBluetoothScoOn) { am.isBluetoothScoOn = false; runCatching { am.stopBluetoothSco() } } }
            am.mode = AudioManager.MODE_NORMAL
            said = ""
        }
    }

    private fun again() { if (!active) return; fixes = 0; main.removeCallbacks(check); main.postDelayed(check, 120); main.postDelayed(check, 1200) }

    /** The outputs a call can use now. */
    private fun have(): List<String> {
        val all = if (Build.VERSION.SDK_INT >= 31) am.availableCommunicationDevices else am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()
        return all.mapNotNull { kind(it) }.distinct()
    }

    /** The output that should be in use. */
    private fun target(h: List<String> = have()): String {
        if (pick in h) return pick
        if ("wired" in h) return "wired"
        if ("bt" in h) return "bt"
        return if (loud || "earpiece" !in h) "speaker" else "earpiece"      // a tablet has no earpiece
    }

    /** The output in use. */
    private fun now(): String {
        if (Build.VERSION.SDK_INT >= 31) return am.communicationDevice?.let { kind(it) } ?: target()
        @Suppress("DEPRECATION") return when {
            am.isSpeakerphoneOn -> "speaker"
            am.isBluetoothScoOn -> "bt"
            "wired" in have() -> "wired"
            else -> "earpiece"
        }
    }

    private fun apply() {
        if (am.mode != AudioManager.MODE_IN_COMMUNICATION) am.mode = AudioManager.MODE_IN_COMMUNICATION
        val w = target()
        if (Build.VERSION.SDK_INT >= 31) {
            am.availableCommunicationDevices.firstOrNull { kind(it) == w }?.let { d -> if (am.communicationDevice?.id != d.id) runCatching { am.setCommunicationDevice(d) } }
        } else @Suppress("DEPRECATION") run {
            val bt = w == "bt"
            if (!bt && am.isBluetoothScoOn) { am.isBluetoothScoOn = false; runCatching { am.stopBluetoothSco() } }
            if (am.isSpeakerphoneOn != (w == "speaker")) am.isSpeakerphoneOn = w == "speaker"
            if (bt && !am.isBluetoothScoOn) { runCatching { am.startBluetoothSco() }; am.isBluetoothScoOn = true }
        }
    }

    private fun right(): Boolean {
        if (am.mode != AudioManager.MODE_IN_COMMUNICATION) return false
        val w = target()
        if (Build.VERSION.SDK_INT >= 31) { val d = am.availableCommunicationDevices.firstOrNull { kind(it) == w } ?: return true; return am.communicationDevice?.id == d.id }
        @Suppress("DEPRECATION") return am.isSpeakerphoneOn == (w == "speaker") && am.isBluetoothScoOn == (w == "bt")
    }

    /** Puts the choice back if something changed it; a few times at most in a row, never a tug of war. */
    private fun fix() {
        if (!active || right()) return
        val now = SystemClock.elapsedRealtime()
        if (now - since > WINDOW_MS) { since = now; fixes = 0 }
        if (fixes++ < MAX_FIXES) apply()
    }

    /** Tells what is in use and what there is, when that changed. */
    private fun tell() {
        if (!active) return
        val h = have(); val n = now(); val key = n + "|" + h.sorted().joinToString(",")
        if (key == said) return
        said = key
        runCatching { onChange?.invoke(n, h) }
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
