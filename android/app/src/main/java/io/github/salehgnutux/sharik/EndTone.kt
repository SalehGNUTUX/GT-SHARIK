package io.github.salehgnutux.sharik

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import org.json.JSONArray
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sin

/**
 * Short sounds made from notes (2.5.1; the end of a call since 2.4.5): the page sends the notes of the sound chosen
 * (app/js/sounds.js END_TONES, SEND_TONES) as [[Hz, start s, length s, shape, to Hz], …]; only a few short notes in
 * the range of hearing are taken, anything else is refused and the default is played.
 */
object Tones {
    private const val RATE = 16000
    val DEFAULT_END = listOf(Note(660.0, 0.0, 0.15), Note(440.0, 0.2, 0.22))
    data class Note(val f: Double, val at: Double, val len: Double, val bell: Boolean = false, val to: Double = 0.0)

    /** The notes sent by the page, checked: at most 8, 80–5000 Hz, all within 2.5 s; null when anything is off. */
    fun parse(a: JSONArray?): List<Note>? {
        if (a == null || a.length() == 0 || a.length() > 8) return null
        val out = ArrayList<Note>()
        for (i in 0 until a.length()) {
            val n = a.optJSONArray(i) ?: return null
            val f = n.optDouble(0, -1.0); val at = n.optDouble(1, -1.0); val len = n.optDouble(2, -1.0)
            val shape = n.optString(3, "flat"); val to = n.optDouble(4, 0.0)
            if (f !in 80.0..5000.0 || at !in 0.0..2.0 || len !in 0.01..1.5 || at + len > 2.5) return null
            if (shape != "flat" && shape != "bell" && shape != "") return null
            if (to != 0.0 && to !in 80.0..5000.0) return null
            out.add(Note(f, at, len, shape == "bell", to))
        }
        return out
    }

    fun ms(notes: List<Note>): Long = (notes.maxOf { it.at + it.len } * 1000).toLong() + 20

    private fun pcm(notes: List<Note>, vol: Double): ShortArray {
        val n = (RATE * ms(notes) / 1000).toInt(); val acc = DoubleArray(n)
        for (no in notes) {
            val s0 = (no.at * RATE).toInt(); val cnt = (no.len * RATE).toInt(); val fade = (0.008 * RATE).toInt()
            var phase = 0.0
            for (i in 0 until cnt) {
                if (s0 + i >= n) break
                val f = if (no.to > 0) no.f + (no.to - no.f) * i / cnt else no.f
                phase += 2 * PI * f / RATE
                val edge = min(1.0, min(i.toDouble() / fade, (cnt - i).toDouble() / fade))
                val env = if (no.bell) min(1.0, i.toDouble() / fade) * exp(-6.0 * i / cnt) else edge
                acc[s0 + i] += sin(phase) * env
            }
        }
        return ShortArray(n) { (acc[it].coerceIn(-1.0, 1.0) * vol * Short.MAX_VALUE).toInt().toShort() }
    }

    /** [inCall]: as a call's voice (where the call was heard, even in silent mode); else an app sound, quiet in silent mode unless a preview. */
    fun play(ctx: Context, notes: List<Note>, vol: Double, inCall: Boolean, preview: Boolean = false) {
        runCatching {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (!inCall && !preview && am.ringerMode != AudioManager.RINGER_MODE_NORMAL) return
            val data = pcm(notes, vol.coerceIn(0.02, 0.5))
            val attrs = AudioAttributes.Builder()
                .setUsage(if (inCall) AudioAttributes.USAGE_VOICE_COMMUNICATION else AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .setContentType(if (inCall) AudioAttributes.CONTENT_TYPE_SPEECH else AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
            val fmt = AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
            val t = AudioTrack(attrs, fmt, data.size * 2, AudioTrack.MODE_STATIC, AudioManager.AUDIO_SESSION_ID_GENERATE)
            t.write(data, 0, data.size)
            t.play()
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ runCatching { t.stop() }; t.release() }, ms(notes) + 100)
        }
    }
}

/** The end of a call: the sound chosen in the settings (two notes going down by default), on the call's own way out. */
object EndTone {
    @Volatile var notes: List<Tones.Note> = Tones.DEFAULT_END
    val MS: Long get() = Tones.ms(notes)
    fun play(ctx: Context, inCall: Boolean, n: List<Tones.Note> = notes) = Tones.play(ctx, n, 0.35, inCall, preview = !inCall)
}
