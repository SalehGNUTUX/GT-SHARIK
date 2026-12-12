package io.github.salehgnutux.sharik

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.Looper
import androidx.core.content.ContextCompat

/**
 * What keeps the phone maker's "freezer" (Realme, Oppo, Xiaomi…) from freezing Sharik in the background, as GT-BMS
 * does: the system spares an app that uses Bluetooth or the location, or that plays sound.
 *  - Bluetooth on (and allowed): the service is a "connected device" one and holds links to paired phones (BtNet).
 *  - Location allowed and on: the service is also a "location" one, and listens for the network location every
 *    few minutes (cheap: no GPS; the place itself is never read, kept or sent).
 *  - Neither, or they were not enough (the phone froze Sharik in the last day): a silent sound plays in a loop (no audio focus, so music and calls are not touched).
 */
@SuppressLint("MissingPermission")     // behind locationAllowed()
object Stay {
    private const val LOC_EVERY_MS = 5 * 60_000L
    private var listening: LocationListener? = null
    private var silent: AudioTrack? = null
    @Volatile var types = 0; private set

    fun locationAllowed(c: Context) = ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    fun locationOn(c: Context) = runCatching {
        val lm = c.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        if (Build.VERSION.SDK_INT >= 28) lm.isLocationEnabled else lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
    }.getOrDefault(false)
    private fun useLocation(c: Context) = locationAllowed(c) && locationOn(c)

    /**
     * Silent sound when neither Bluetooth nor the location keeps the app awake (and "stay connected" is on), and also
     * when they are there but the phone froze Sharik all the same in the last day.
     */
    fun silentWanted(c: Context, awake: Boolean) = awake && ((!BtNet.usable(c) && !useLocation(c)) || Engine.frozenLately(c))

    fun status(c: Context) = org.json.JSONObject()
        .put("location", locationAllowed(c)).put("locationOn", locationOn(c))
        .put("silent", silent != null).put("bt", BtNet.status(c))

    /** The service's types for what is in use now (Android 10+). */
    /** a call is on (Engine.callAudio): the service also says it uses the microphone */
    @Volatile var inCall = false

    fun typesFor(c: Context): Int {
        if (Build.VERSION.SDK_INT < 29) return 0
        var t = ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
        if (Build.VERSION.SDK_INT >= 34) t = t or ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        if (useLocation(c)) t = t or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        if (silent != null) t = t or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        // a call: the microphone keeps working with the app off the screen (Android 11+), and only then
        if (inCall && Build.VERSION.SDK_INT >= 30 && c.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED)
            t = t or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        return t
    }

    /** Called by the service at each start and wake: starts or stops the location listening and the silent sound. */
    fun apply(c: Context, awake: Boolean) {
        val main = android.os.Handler(Looper.getMainLooper())
        main.post {
            if (awake && useLocation(c)) startLocation(c) else stopLocation(c)
            if (silentWanted(c, awake)) startSilent() else stopSilent()
        }
    }

    fun stopAll(c: Context) { stopLocation(c); stopSilent() }

    private fun startLocation(c: Context) {
        if (listening != null) return
        val lm = c.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val l = LocationListener { }                       // the place is not used: only being a location app counts
        val provider = if (runCatching { lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false)) LocationManager.NETWORK_PROVIDER else LocationManager.PASSIVE_PROVIDER
        if (runCatching { lm.requestLocationUpdates(provider, LOC_EVERY_MS, 0f, l, Looper.getMainLooper()) }.isSuccess) listening = l
    }

    private fun stopLocation(c: Context) {
        val l = listening ?: return
        listening = null
        runCatching { (c.getSystemService(Context.LOCATION_SERVICE) as LocationManager).removeUpdates(l) }
    }

    private fun startSilent() {
        // some phones stop it behind the app's back (a call, the sound system starting again): then a new one
        silent?.let { if (runCatching { it.playState == AudioTrack.PLAYSTATE_PLAYING }.getOrDefault(false)) return; stopSilent() }
        runCatching {
            val rate = 8000
            val frames = rate                                  // one second of zeros, looped by the audio system itself
            val t = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_UNKNOWN).build())
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(frames * 2).build()
            t.write(ShortArray(frames), 0, frames)
            t.setLoopPoints(0, frames, -1)
            t.play()
            silent = t
        }
    }

    private fun stopSilent() {
        val t = silent ?: return
        silent = null
        runCatching { t.stop(); t.release() }
    }
}
