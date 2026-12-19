package io.github.salehgnutux.sharik

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.os.Handler
import android.os.Looper
import java.net.Inet4Address

/**
 * The phone moved to another network (home Wi-Fi to mobile data, another Wi-Fi, back from no network). iroh's own
 * watcher does not see this on Android, so it would keep listening on a network that is gone and no contact could
 * reach the phone, nor the phone them. Says so once things have settled; nothing about the network leaves the phone.
 */
class NetWatch(private val ctx: Context, private val changed: () -> Unit, private val minute: () -> Unit) {
    private companion object { const val SETTLE_MS = 1_500L; const val MINUTE_MS = 60_000L }
    private val main = Handler(Looper.getMainLooper())
    private val cm = ctx.getSystemService(ConnectivityManager::class.java)
    private var now = ""                      // the default network and this phone's addresses on it ("" = none)
    private var told: String? = null          // the one last told (null = not known yet)
    private var on = false
    private val settle = Runnable {
        if (on && now.isNotEmpty() && now != told) { val first = told == null; told = now; if (!first) changed() }
    }
    private val every = object : Runnable { override fun run() { if (on) { minute(); main.postDelayed(this, MINUTE_MS) } } }

    private val cb = object : ConnectivityManager.NetworkCallback() {
        override fun onLinkPropertiesChanged(network: Network, p: LinkProperties) {
            // IPv6 privacy addresses change by themselves: only their network part counts
            val ips = p.linkAddresses.map { it.address }.filter { !it.isLinkLocalAddress }
                .map { a -> if (a is Inet4Address) a.hostAddress ?: "" else a.address.take(8).joinToString("") { b -> "%02x".format(b) } }.toSortedSet()
            set("$network|${p.interfaceName}|$ips")
        }
        override fun onLost(network: Network) { if (told == null) told = ""; set(""); told = "" }
    }
    private fun set(s: String) { now = s; main.removeCallbacks(settle); main.postDelayed(settle, SETTLE_MS) }

    fun start() {
        if (on) return
        on = true
        if (cm?.activeNetwork == null) told = ""          // started with no network: the first one is a change
        if (runCatching { cm!!.registerDefaultNetworkCallback(cb, main) }.isFailure) on = false
        else main.postDelayed(every, MINUTE_MS)
    }
    fun stop() {
        if (!on) return
        on = false
        main.removeCallbacks(settle); main.removeCallbacks(every)
        runCatching { cm!!.unregisterNetworkCallback(cb) }
    }
    /** Android says the internet works on the network in use. */
    fun validated(): Boolean = runCatching {
        cm!!.getNetworkCapabilities(cm.activeNetwork)!!.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }.getOrDefault(false)
}
