package io.github.salehgnutux.sharik

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.sin

/**
 * The end of a call (2.4.5): two short notes going down, the same as on a computer (app/js/sounds.js END_NOTES).
 * [inCall]: played as a call's voice, so it comes out where the call was heard (earpiece, speaker, headset), even in
 * silent mode, like the phone's own call tones; otherwise (a preview) as any other app sound.
 */
object EndTone {
    private val NOTES = arrayOf(doubleArrayOf(660.0, 0.0, 0.15), doubleArrayOf(440.0, 0.2, 0.22))
    private const val RATE = 16000
    const val MS = 470L

    private val pcm: ShortArray by lazy {
        val n = (RATE * MS / 1000).toInt(); val out = ShortArray(n)
        for ((f, at, len) in NOTES.map { Triple(it[0], it[1], it[2]) }) {
            val s0 = (at * RATE).toInt(); val cnt = (len * RATE).toInt(); val fade = (0.012 * RATE).toInt()
            for (i in 0 until cnt) {
                if (s0 + i >= n) break
                val env = min(1.0, min(i.toDouble() / fade, (cnt - i).toDouble() / fade))
                out[s0 + i] = (sin(2 * PI * f * i / RATE) * env * 0.35 * Short.MAX_VALUE).toInt().toShort()
            }
        }
        out
    }

    fun play(ctx: Context, inCall: Boolean) {
        runCatching {
            val attrs = AudioAttributes.Builder()
                .setUsage(if (inCall) AudioAttributes.USAGE_VOICE_COMMUNICATION else AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .setContentType(if (inCall) AudioAttributes.CONTENT_TYPE_SPEECH else AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
            val fmt = AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
            val t = AudioTrack(attrs, fmt, pcm.size * 2, AudioTrack.MODE_STATIC, android.media.AudioManager.AUDIO_SESSION_ID_GENERATE)
            t.write(pcm, 0, pcm.size)
            t.play()
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ runCatching { t.stop() }; t.release() }, MS + 100)
        }
    }
}
