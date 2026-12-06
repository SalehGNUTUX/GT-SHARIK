package io.github.salehgnutux.sharik

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothServerSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/**
 * Bluetooth links between phones that are paired in Android's Bluetooth settings, for when there is no shared
 * Wi-Fi. Like LanNet this is only a byte stream: the same handshake, encryption and checks run on top of it in
 * app/js, so a Bluetooth link is exactly as private as a Wi-Fi one. Only paired ("bonded") devices, over
 * Android's secure (encrypted, authenticated) RFCOMM; nothing is discoverable and no scan is made.
 */
@SuppressLint("MissingPermission")     // every use is behind permitted()
class BtNet(private val ctx: Context, private val lan: LanNet) {

    companion object {
        val SERVICE: UUID = UUID.fromString("6f1c2a5e-8b7d-4d2e-9c3a-5a4e0b1d7c21")
        const val NAME = "GT-SHARIK"
        private val MAC_RE = Regex("^[0-9A-F]{2}(:[0-9A-F]{2}){5}$")

        fun permitted(ctx: Context) = if (Build.VERSION.SDK_INT >= 31)
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED
        else true

        fun adapter(ctx: Context): BluetoothAdapter? = (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

        /** On and allowed: links can be made. */
        fun status(ctx: Context): JSONObject {
            val a = adapter(ctx)
            return JSONObject().put("supported", a != null).put("permitted", permitted(ctx))
                .put("enabled", runCatching { a?.isEnabled == true }.getOrDefault(false))
        }

        fun usable(ctx: Context) = permitted(ctx) && runCatching { adapter(ctx)?.isEnabled == true }.getOrDefault(false)
    }

    private val connector = Executors.newFixedThreadPool(2)     // a Bluetooth connect can take seconds; not on the Wi-Fi thread
    @Volatile private var server: BluetoothServerSocket? = null
    @Volatile private var stopped = false

    init {
        // the listener follows Bluetooth being switched on and off, and the permission being given
        thread(name = "sharik-bt-watch", isDaemon = true) {
            while (!stopped) {
                runCatching { if (usable(ctx)) listen() else drop() }
                try { Thread.sleep(10_000) } catch (e: InterruptedException) { break }
            }
        }
    }


    /** Paired phones and computers (headsets, cars and watches are left out): {mac, name}. */
    fun bonded(): JSONArray {
        val out = JSONArray()
        if (!usable(ctx)) return out
        val list = runCatching { adapter(ctx)?.bondedDevices }.getOrNull() ?: return out
        for (d in list) {
            val major = runCatching { d.bluetoothClass?.majorDeviceClass }.getOrNull()
            if (major != null && major != BluetoothClass.Device.Major.PHONE && major != BluetoothClass.Device.Major.COMPUTER
                && major != BluetoothClass.Device.Major.UNCATEGORIZED) continue
            out.put(JSONObject().put("mac", d.address).put("name", runCatching { d.name }.getOrNull().orEmpty().take(40)))
        }
        return out
    }

    @Synchronized
    private fun listen() {
        if (server != null) return
        val ss = adapter(ctx)?.listenUsingRfcommWithServiceRecord(NAME, SERVICE) ?: return
        server = ss
        thread(name = "sharik-bt-accept", isDaemon = true) {
            while (true) {
                val s = try { ss.accept() } catch (e: IOException) { break }
                val mac = s.remoteDevice?.address
                // secure RFCOMM only accepts paired devices; checked again here
                if (mac == null || runCatching { adapter(ctx)?.bondedDevices?.none { it.address == mac } ?: true }.getOrDefault(true)) { runCatching { s.close() }; continue }
                runCatching { lan.adoptExternal(s.inputStream, s.outputStream, "bt:$mac", true) { s.close() } }
            }
            synchronized(this) { if (server === ss) server = null }
            runCatching { ss.close() }
        }
    }

    @Synchronized
    private fun drop() { runCatching { server?.close() }; server = null }

    /** Calls a paired device; answers {id, remote} like a TCP connect. */
    fun connect(mac: String, done: (JSONObject?, String?) -> Unit) {
        connector.execute {
            try {
                if (!MAC_RE.matches(mac)) throw IOException("bad address")
                if (!usable(ctx)) throw IOException("bluetooth off")
                val a = adapter(ctx) ?: throw IOException("no bluetooth")
                val dev = a.bondedDevices.firstOrNull { it.address == mac } ?: throw IOException("not paired")
                runCatching { if (a.isDiscovering) a.cancelDiscovery() }
                val s = dev.createRfcommSocketToServiceRecord(SERVICE)
                try { s.connect() } catch (e: IOException) { runCatching { s.close() }; throw e }
                val id = lan.adoptExternal(s.inputStream, s.outputStream, "bt:$mac", false) { s.close() }
                done(JSONObject().put("id", id).put("remote", "bt:$mac"), null)
            } catch (e: Exception) { done(null, e.message ?: "failed") }
        }
    }

    fun stop() { stopped = true; drop(); connector.shutdownNow() }
}
