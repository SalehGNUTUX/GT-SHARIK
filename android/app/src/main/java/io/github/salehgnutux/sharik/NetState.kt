package io.github.salehgnutux.sharik

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Build
import android.telephony.TelephonyManager
import org.json.JSONObject
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * What this phone is connected to, the same answer as desktop/net.js state():
 * { lan: wifi | cable | hotspot | null, rssi (dBm), ip, cell, cellLevel (0..4), net, rtt (ms) }.
 * "net" is Android's own verdict; with probe, an empty TLS greeting to github.com (the host the update check asks)
 * gives the time it answers in. Nothing about the user is sent, and no location or phone permission is needed.
 */
object NetState {
    private val TUNNEL = Regex("^(tailscale|zt|ygg|tun|utun|wg|nebula|netbird|wt|ppp)", RegexOption.IGNORE_CASE)

    @Suppress("DEPRECATION")
    fun read(c: Context, ifaces: List<Pair<String, String>>, probe: Boolean): JSONObject {
        val cm = c.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        var lan: String? = null; var rssi: Int? = null; var ip: String? = null
        var cell = false; var valid = false
        val notLan = mutableSetOf<String>()                  // the mobile data's and the VPNs' interfaces
        for (n in cm.allNetworks) {
            val k = cm.getNetworkCapabilities(n) ?: continue
            val name = cm.getLinkProperties(n)?.interfaceName
            if (k.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && k.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) valid = true
            if (k.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) { name?.let { notLan.add(it) }; continue }
            if (k.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
                name?.let { notLan.add(it) }
                if (k.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) cell = true
                continue
            }
            val own = ifaces.firstOrNull { it.first == name }?.second ?: continue
            if (k.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                lan = "wifi"; ip = own; rssi = wifiRssi(c, k)
            } else if (k.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) && lan == null) { lan = "cable"; ip = own }
        }
        // this phone's own hotspot: an address on a home network, on an interface Android lists under no network
        if (lan == null) ifaces.firstOrNull { it.first !in notLan && !TUNNEL.containsMatchIn(it.first) && !it.first.startsWith("rmnet") && !it.first.startsWith("ccmni") }
            ?.let { lan = "hotspot"; ip = it.second }
        val rtt = if (probe) greet()?.let { a -> minOf(a, greet() ?: a) } else null
        val o = JSONObject().put("cell", cell).put("net", valid || rtt != null)
        o.put("lan", lan ?: JSONObject.NULL).put("rssi", rssi ?: JSONObject.NULL).put("ip", ip ?: JSONObject.NULL)
        o.put("cellLevel", (if (cell) cellLevel(c) else null) ?: JSONObject.NULL).put("rtt", rtt ?: JSONObject.NULL)
        return o
    }

    @Suppress("DEPRECATION")
    private fun wifiRssi(c: Context, k: NetworkCapabilities): Int? {
        val v = if (Build.VERSION.SDK_INT >= 29) k.signalStrength
                else runCatching { (c.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).connectionInfo.rssi }.getOrDefault(0)
        return if (v in -120..-1) v else null
    }

    private fun cellLevel(c: Context): Int? =
        if (Build.VERSION.SDK_INT < 28) null
        else runCatching { (c.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager).signalStrength?.level }.getOrNull()

    /** The time github.com takes to take a connection (ms), or null; its certificate is checked (a login page is not the internet). */
    private fun greet(): Int? = runCatching {
        val at = InetSocketAddress(InetAddress.getByName("github.com"), 443)
        Socket().use { s ->
            val t0 = System.nanoTime()
            s.connect(at, 5000)
            val ms = ((System.nanoTime() - t0) / 1_000_000).toInt()
            s.soTimeout = 5000
            val t = (SSLSocketFactory.getDefault() as SSLSocketFactory).createSocket(s, "github.com", 443, true) as SSLSocket
            t.use { it.sslParameters = it.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }; it.startHandshake() }
            ms
        }
    }.getOrNull()
}
