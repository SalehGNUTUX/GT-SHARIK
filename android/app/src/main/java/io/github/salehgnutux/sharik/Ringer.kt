package io.github.salehgnutux.sharik

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/**
 * Ringtones and message sounds, played by the phone itself so they work with the screen off and follow the
 * phone's own mode: silent = nothing, vibrate = vibration only, normal = sound (+ vibration for calls if wanted).
 * Tones: "system" (the phone's ringtone / notification sound), "custom" (a tone or file the user picked, kept as a
 * URI), or one of the app's own (assets/app/sounds/ring-<name>.ogg, msg-<name>.ogg).
 */
class Ringer(private val ctx: Context) {
    private val prefs = ctx.getSharedPreferences("sounds", Context.MODE_PRIVATE)
    private val players = HashMap<String, MediaPlayer>()
    private val tones = HashMap<String, Ringtone>()
    private val audio = ctx.getSystemService(AudioManager::class.java)
    private val vibrator: Vibrator = if (Build.VERSION.SDK_INT >= 31) ctx.getSystemService(VibratorManager::class.java).defaultVibrator
        else @Suppress("DEPRECATION") ctx.getSystemService(Vibrator::class.java)

    private fun ok(name: String) = Regex("^[a-z]{2,12}$").matches(name)

    fun set(key: String, value: String) { prefs.edit().putString(key, value).apply() }
    fun setCustom(kind: String, uri: String, name: String) { prefs.edit().putString("uri.$kind", uri).putString("name.$kind", name).apply() }
    private val vibrateOn get() = prefs.getString("vibrate", "1") != "0"

    /** [preview]: from the settings page, heard even in vibrate mode. */
    fun play(kind: String, tone: String, loop: Boolean, preview: Boolean = false) {
        stop(kind)
        if (tone == "none") return
        val call = kind == "call"
        val mode = audio.ringerMode
        if (!preview && mode == AudioManager.RINGER_MODE_SILENT) return
        if (!preview && (mode == AudioManager.RINGER_MODE_VIBRATE || (call && vibrateOn))) vibrate(call, loop)
        if (!preview && mode != AudioManager.RINGER_MODE_NORMAL) return
        val attrs = AudioAttributes.Builder()
            .setUsage(if (call) AudioAttributes.USAGE_NOTIFICATION_RINGTONE else AudioAttributes.USAGE_NOTIFICATION_EVENT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        // the phone's own tones are played by Android's ringtone player (it may read them; this app may not)
        val custom = if (kind == "game") null else prefs.getString("uri.$kind", null)
        val phoneTone = if (kind == "game") null else when { tone == "system" -> systemUri(call); tone == "custom" && custom != null && !custom.startsWith("file:") -> Uri.parse(custom); else -> null }
        if (phoneTone != null) {
            val r = RingtoneManager.getRingtone(ctx, phoneTone)
            // Android 8 cannot loop a Ringtone: a ringing call then plays the same tone through MediaPlayer below
            val canLoop = Build.VERSION.SDK_INT >= 28
            if (r != null && (canLoop || !loop)) { r.audioAttributes = attrs; if (canLoop) r.isLooping = loop; r.play(); tones[kind] = r; return }
            if (tone == "system" && r == null) return
        }
        val mp = MediaPlayer()
        try {
            mp.setAudioAttributes(attrs)
            when {
                // a game invitation: always its own tone, so it is never taken for a call or a message
                kind == "game" -> ctx.assets.openFd("app/sounds/game-invite.ogg").use { mp.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
                phoneTone != null -> mp.setDataSource(ctx, phoneTone)
                tone == "system" -> return mp.release()
                tone == "custom" -> {
                    val f = custom?.removePrefix("file:")?.let { java.io.File(it) }
                    if (f != null && f.isFile) mp.setDataSource(f.path) else appTone(mp, call, if (call) "oud" else "ding")
                }
                ok(tone) -> appTone(mp, call, tone)
                else -> return mp.release()
            }
            mp.isLooping = loop
            mp.setOnCompletionListener { if (!loop) { it.release(); players.remove(kind) } }
            mp.setOnErrorListener { p, _, _ -> p.release(); players.remove(kind); true }
            mp.prepare()
            mp.start()
            players[kind] = mp
        } catch (e: Exception) {
            mp.release()
            // a picked tone that went away (file deleted, permission lost): fall back to the app's own
            if (tone != "oud" && tone != "ding") play(kind, if (call) "oud" else "ding", loop, preview)
        }
    }

    private fun appTone(mp: MediaPlayer, call: Boolean, name: String) {
        ctx.assets.openFd("app/sounds/${if (call) "ring" else "msg"}-$name.ogg").use { mp.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
    }

    private fun systemUri(call: Boolean): Uri? =
        RingtoneManager.getActualDefaultRingtoneUri(ctx, if (call) RingtoneManager.TYPE_RINGTONE else RingtoneManager.TYPE_NOTIFICATION)
            ?: RingtoneManager.getDefaultUri(if (call) RingtoneManager.TYPE_RINGTONE else RingtoneManager.TYPE_NOTIFICATION)

    private fun vibrate(call: Boolean, loop: Boolean) {
        if (!vibrator.hasVibrator()) return
        val pattern = if (call) longArrayOf(0, 900, 700) else longArrayOf(0, 180, 120, 180)
        vibrator.vibrate(VibrationEffect.createWaveform(pattern, if (call && loop) 0 else -1),
            AudioAttributes.Builder().setUsage(if (call) AudioAttributes.USAGE_NOTIFICATION_RINGTONE else AudioAttributes.USAGE_NOTIFICATION_EVENT).build())
    }

    fun stop(kind: String) {
        players.remove(kind)?.let { runCatching { it.stop() }; it.release() }
        tones.remove(kind)?.let { runCatching { it.stop() } }
        if (kind == "call") vibrator.cancel()
    }

    fun stopAll() { (players.keys + tones.keys).toList().forEach { stop(it) }; vibrator.cancel() }
}
