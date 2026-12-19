package io.github.salehgnutux.sharik

import android.util.Base64
import org.json.JSONObject
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread

/**
 * Raw LAN services for the interface, the same as desktop/net.js: discovery (UDP multicast), a TCP listener and
 * outgoing TCP connections. No protocol and no crypto here: everything that matters is done and checked in app/js.
 * Only private (home network) addresses are ever accepted or called.
 */
class LanNet(private val events: (JSONObject) -> Unit) {

    companion object {
        /** Changes to iroh's keys and sides happen one after the other, across a restart of the page too. */
        private val IROH_LOCK = Any()
        const val GROUP = "239.255.77.77"
        const val PORT = 53530
        const val MAX_SOCKETS = 48
        const val MAX_PACKET = 1500
        const val LOW_WATER = 1L shl 20       // drain() resolves once less than 1 MB waits to be written
        private val ID_RE = Regex("^[0-9a-f]{32}$")
        /** The edition, fixed at build time (gradle -Pedition=global): only "global" may ever use the virtual networks. */
        val GLOBAL = BuildConfig.EDITION == "global"
        // the interfaces of Tailscale, ZeroTier, Yggdrasil, WireGuard... (on Android, a VPN app's tun0); their
        // addresses are accepted only there: 100.64.0.0/10 is also what many mobile networks give their customers
        private val TUNNEL_IF = Regex("^(tailscale|zt|ygg|tun|utun|wg|nebula|netbird|wt)", RegexOption.IGNORE_CASE)
        private val V4 = Regex("^(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)$")
        private val V6 = Regex("^([0-9a-fA-F]{1,4}):[0-9a-fA-F:]*$")

        /** Addresses of the virtual networks: 100.64.0.0/10 (Tailscale), fc00::/7 (Tailscale, ZeroTier IPv6), 200::/7 (Yggdrasil). */
        fun isOverlay(ip0: String?): Boolean {
            val ip = (ip0 ?: return false).removePrefix("::ffff:")
            V4.find(ip)?.let { val a = it.groupValues[1].toIntOrNull(); val b = it.groupValues[2].toIntOrNull() ?: return false; return a == 100 && b in 64..127 }
            if (ip.contains('%')) return false
            val m = V6.find(ip) ?: return false
            val first = m.groupValues[1].toInt(16)
            return first in 0xfc00..0xfdff || first in 0x0200..0x03ff
        }

        /** The local end of a socket is on a virtual network's interface of this device. */
        fun onTunnel(local: InetAddress?): Boolean =
            runCatching { NetworkInterface.getByInetAddress(local ?: return false)?.name?.let { TUNNEL_IF.containsMatchIn(it) } ?: false }.getOrDefault(false)

        fun isPrivate(ip: String?): Boolean {
            val m = Regex("^(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)$").find(ip ?: return false) ?: return false
            val a = m.groupValues[1].toInt(); val b = m.groupValues[2].toInt()
            return a == 10 || a == 127 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 169 && b == 254)
        }
    }

    /** One byte stream: a TCP socket, or a Bluetooth link handed over by BtNet. */
    private class Conn(val id: Int, val remote: String, val inp: InputStream, val out: OutputStream, val closer: () -> Unit) {
        val queue = LinkedBlockingQueue<ByteArray>()
        val queued = AtomicLong(0)
        val drainWaiters = mutableListOf<() -> Unit>()
        @Volatile var closed = false
    }

    private val conns = ConcurrentHashMap<Int, Conn>()
    private val seq = AtomicInteger(1)
    private var server: ServerSocket? = null
    var port = 0; private set
    /** Virtual networks allowed: turned on by the person, and never in the local edition. */
    @Volatile var overlay = false; private set
    /** Contact over the internet by key (IrohLink, global edition only; null in the local edition). Off until turned on. */
    var iroh: IrohPort? = null
    /** The key of before, after "new key": answers only the contacts that may not know the new one yet (see irohRenew). */
    var irohOld: IrohPort? = null
    @Volatile private var oldKeys: Set<String> = emptySet()
    private val turns = java.util.concurrent.ConcurrentHashMap<String, Boolean>()
    @Volatile private var irohOn = false

    private var disc: MulticastSocket? = null
    @Volatile private var info: JSONObject? = null
    private var announcer: Thread? = null
    @Volatile private var stopped = false

    // ------------------------------------------------------------------ TCP

    @Synchronized
    fun listen(preferred: Int): Int {
        server?.let { return port }
        val ss = try { ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(preferred)) } }
                 catch (e: IOException) { ServerSocket(0) }
        server = ss
        port = ss.localPort
        thread(name = "sharik-accept", isDaemon = true) {
            while (!ss.isClosed) {
                val s = try { ss.accept() } catch (e: IOException) { break }
                val remote = s.inetAddress?.hostAddress
                if (conns.size >= MAX_SOCKETS || !(isPrivate(remote) || (overlay && isOverlay(remote) && onTunnel(s.localAddress)))) { runCatching { s.close() }; continue }
                val c = adopt(s, remote ?: "")
                events(JSONObject().put("ev", "conn").put("id", c.id).put("remote", remote))
                startReader(c)
            }
        }
        return port
    }

    fun connect(host: String, port: Int): JSONObject {
        if (host.startsWith("ir:")) {
            val ir = iroh
            if (ir == null || !irohOn) throw IOException("internet off")
            return JSONObject().put("id", irohFor(ir, host.substring(3)).connect(host.substring(3))).put("remote", host)
        }
        val vpn = !isPrivate(host)
        if (vpn && !(overlay && isOverlay(host))) throw IOException("not a local address")
        if (conns.size >= MAX_SOCKETS) throw IOException("too many connections")
        val s = Socket()
        s.connect(InetSocketAddress(InetAddress.getByName(host), port), 8000)   // a literal address: never a name lookup
        if (vpn && !onTunnel(s.localAddress)) { runCatching { s.close() }; throw IOException("not a virtual network") }
        val c = adopt(s, host)
        startReader(c)
        return JSONObject().put("id", c.id).put("remote", host)
    }

    private fun adopt(s: Socket, remote: String): Conn {
        s.tcpNoDelay = true
        s.keepAlive = true
        return adoptStreams(s.getInputStream(), s.getOutputStream(), remote) { s.close() }
    }

    /** A connected Bluetooth link (BtNet): the same ids, writing, draining and closing as the TCP sockets. */
    fun adoptExternal(inp: InputStream, out: OutputStream, remote: String, incoming: Boolean, closer: () -> Unit): Int {
        if (conns.size >= MAX_SOCKETS) { runCatching(closer); throw IOException("too many connections") }
        val c = adoptStreams(inp, out, remote, closer)
        if (incoming) events(JSONObject().put("ev", "conn").put("id", c.id).put("remote", remote))
        startReader(c)
        return c.id
    }

    private fun adoptStreams(inp: InputStream, out: OutputStream, remote: String, closer: () -> Unit): Conn {
        val c = Conn(seq.getAndIncrement(), remote, inp, out, closer)
        conns[c.id] = c
        thread(name = "sharik-w${c.id}", isDaemon = true) {
            try {
                while (!c.closed) {
                    val b = c.queue.take()
                    if (b.isEmpty()) break
                    out.write(b)
                    if (c.queued.addAndGet(-b.size.toLong()) < LOW_WATER) wakeDrain(c)
                }
            } catch (e: Exception) { }
            close(c.id)
        }
        return c
    }

    private fun startReader(c: Conn) {
        thread(name = "sharik-r${c.id}", isDaemon = true) {
            val buf = ByteArray(64 * 1024)
            try {
                val inp = c.inp
                while (true) {
                    val n = inp.read(buf)
                    if (n < 0) break
                    if (n > 0) events(JSONObject().put("ev", "data").put("id", c.id).put("b", Base64.encodeToString(buf, 0, n, Base64.NO_WRAP)))
                }
            } catch (e: Exception) { }
            close(c.id)
        }
    }

    fun write(id: Int, bytes: ByteArray) {
        val c = conns[id] ?: return
        if (c.closed || bytes.isEmpty()) return
        c.queued.addAndGet(bytes.size.toLong())
        c.queue.put(bytes)
    }

    fun drain(id: Int, done: () -> Unit) {
        val c = conns[id]
        if (c == null || c.closed || c.queued.get() < LOW_WATER) { done(); return }
        synchronized(c.drainWaiters) { c.drainWaiters.add(done) }
        if (c.queued.get() < LOW_WATER) wakeDrain(c)
    }

    private fun wakeDrain(c: Conn) {
        val list = synchronized(c.drainWaiters) { c.drainWaiters.toList().also { c.drainWaiters.clear() } }
        list.forEach { it() }
    }

    fun close(id: Int) {
        val c = conns.remove(id) ?: return
        c.closed = true
        runCatching { c.closer() }
        c.queue.offer(ByteArray(0))
        wakeDrain(c)
        events(JSONObject().put("ev", "closed").put("id", id))
    }

    // ------------------------------------------------------------------ discovery

    private fun ifaces(): List<Pair<NetworkInterface, Inet4Address>> {
        val out = mutableListOf<Pair<NetworkInterface, Inet4Address>>()
        runCatching {
            for (ni in NetworkInterface.getNetworkInterfaces()) {
                if (!ni.isUp || ni.isLoopback) continue
                for (a in ni.inetAddresses) if (a is Inet4Address && isPrivate(a.hostAddress)) out.add(ni to a)
            }
        }
        return out
    }

    /** The home-network addresses of this device with the interface each is on. */
    fun lanIfaces(): List<Pair<String, String>> = ifaces().map { it.first.name to (it.second.hostAddress ?: "") }

    fun addresses(): List<String> = ifaces().map { it.second.hostAddress ?: "" }

    /** Turns the virtual networks on or off (the local edition always answers false); closes what they no longer allow. */
    fun setOverlay(on: Boolean): Boolean {
        overlay = GLOBAL && on
        if (!overlay) for (c in conns.values.toList()) if (isOverlay(c.remote)) close(c.id)
        return overlay
    }

    // ------------------------------------------------------------------ the internet, by key (iroh)

    /** On or off (the global edition only); answers { on, id }: id is what to give the other person. */
    fun setIroh(on: Boolean): JSONObject = synchronized(IROH_LOCK) {
        val ir = iroh
        if (ir != null && GLOBAL && !stopped) {
            if (on) { irohOn = runCatching { ir.start(); true }.getOrElse { runCatching { ir.stop() }; false }; if (irohOn) startOld() }
            else { irohOn = false; ir.stop(); irohOld?.stop() }
        }
        irohInfo()
    }

    /** Another account on this phone (app/js/accounts.js): its own key on the internet, none of the old links left. */
    @Volatile private var slot = ""
    fun setAccount(s: String): Boolean = synchronized(IROH_LOCK) {
        if (s == slot) return@synchronized true
        slot = s; oldKeys = emptySet(); turns.clear()
        for (id in conns.keys.toList()) close(id)
        iroh?.let { if (it.useKey(keyName())) irohOn = false }
        irohOld?.useKey(oldName())
        true
    }

    fun irohInfo(): JSONObject {
        val id = if (irohOn) iroh?.id() else null
        return JSONObject().put("on", id != null).put("id", id ?: JSONObject.NULL).put("old", (if (id != null) irohOld?.id() else null) ?: JSONObject.NULL)
            .put("oldKept", id != null && irohOld?.let { it.hasKey() && !it.isKey(keyName()) } == true)
    }

    private fun keyName() = if (slot.isEmpty()) "iroh.key" else "iroh-$slot.key"
    private fun oldName() = keyName().removeSuffix(".key") + ".old.key"
    private fun startOld() { irohOld?.let { it.useKey(oldName()); if (it.hasKey()) runCatching { it.start() } } }

    /** The side to call a key from: one that may know only the key of before is called from both in turn. */
    private fun irohFor(ir: IrohPort, peer: String): IrohPort {
        val old = irohOld
        if (old?.id() == null || peer !in oldKeys) return ir
        val useOld = turns[peer] != true
        turns[peer] = useOld
        return if (useOld) old else ir
    }

    /** old: those that may still know only the key of before (only they are let in by it, never anyone new). */
    fun irohAllow(keys: List<String>, openUntil: Long, old: List<String>) { iroh?.allow(keys, openUntil); oldKeys = old.toSet(); irohOld?.allow(old, 0L) }

    fun irohRenew(): JSONObject = synchronized(IROH_LOCK) {
        val ir = iroh; val old = irohOld
        if (ir == null || old == null || !irohOn || stopped) return@synchronized irohInfo()
        old.useKey(oldName())
        if (old.hasKey()) return@synchronized irohInfo()                       // one at a time
        if (ir.moveKey(oldName()) && runCatching { ir.start() }.isFailure) { ir.forget(); old.moveKey(keyName()) }      // as it was
        runCatching { ir.start() }
        startOld()
        irohInfo()
    }

    /** Everyone knows the new key (or the person says so): the one before stops and is erased. */
    fun irohDropOld(): JSONObject = synchronized(IROH_LOCK) { irohOld?.let { it.useKey(oldName()); it.forget() }; irohInfo() }

    /** This account leaves this phone: its keys are erased, so nothing ties whoever comes next to it. */
    fun irohForget(): Boolean = synchronized(IROH_LOCK) {
        irohOn = false; oldKeys = emptySet()
        irohOld?.let { it.useKey(oldName()); it.forget() }
        iroh?.let { it.useKey(keyName()); it.forget() }
        true
    }

    /** The phone changed networks. A start that failed (no network yet) is tried again here too. */
    fun irohRefresh() = synchronized(IROH_LOCK) {
        if (irohOn && !stopped) {
            iroh?.let { runCatching { it.refresh() } }
            irohOld?.let { if (it.hasKey()) runCatching { it.refresh() } }
        }
    }
    fun irohHeard(ms: Long) = irohOn && (iroh?.heard(ms) == true || irohOld?.heard(ms) == true)
    /** Nobody is linked over the internet now: nothing to cut. */
    fun irohIdle() = iroh?.idle() != false && irohOld?.idle() != false
    fun irohLost() = irohOn && iroh?.lost() == true

    /** Tells the page the phone is on another network: it calls its contacts again at once. */
    fun sayNetChanged() { events(JSONObject().put("ev", "net")) }

    /** This device on the virtual networks: what to give the other person. */
    fun overlayInfo(): JSONObject {
        val addrs = org.json.JSONArray()
        if (GLOBAL) runCatching {
            for (ni in NetworkInterface.getNetworkInterfaces()) {
                if (!ni.isUp || !TUNNEL_IF.containsMatchIn(ni.name)) continue
                for (a in ni.inetAddresses) { val h = a.hostAddress?.substringBefore('%') ?: continue; if (isOverlay(h)) addrs.put(h) }
            }
        }
        return JSONObject().put("global", GLOBAL).put("on", overlay).put("port", port).put("addrs", addrs)
    }

    @Synchronized
    fun startDiscovery(i: JSONObject) {
        info = i
        if (disc != null) { announce(true); return }
        val ms = MulticastSocket(null)
        ms.reuseAddress = true
        ms.bind(InetSocketAddress(PORT))
        ms.timeToLive = 1
        disc = ms
        join(ms)
        thread(name = "sharik-disc", isDaemon = true) {
            val buf = ByteArray(MAX_PACKET + 1)
            while (!stopped && !ms.isClosed) {
                val p = DatagramPacket(buf, buf.size)
                try { ms.receive(p) } catch (e: IOException) { if (ms.isClosed) break else continue }
                runCatching { packet(String(p.data, 0, p.length, Charsets.UTF_8), p.length, p.address) }
            }
        }
        announcer = thread(name = "sharik-announce", isDaemon = true) {
            var tick = 0
            while (!stopped) {
                announce(tick == 0)
                if (++tick % 5 == 0) join(ms)
                try { Thread.sleep(4000) } catch (e: InterruptedException) { break }
            }
        }
    }

    /** Announce now and ask the others to answer (after the app was frozen or asleep). */
    fun nudge() { thread(isDaemon = true) { announce(true) } }

    fun updateInfo(i: JSONObject) { info = i; thread(isDaemon = true) { announce(false) } }

    private val joined = mutableSetOf<String>()
    private fun join(ms: MulticastSocket) {
        val group = InetSocketAddress(InetAddress.getByName(GROUP), PORT)
        for ((ni, a) in ifaces()) {
            val key = ni.name + a.hostAddress
            if (key in joined) continue
            runCatching { ms.joinGroup(group, ni); joined.add(key) }
        }
    }

    private fun payload(kind: Int): ByteArray? {
        val i = info ?: return null
        val o = JSONObject(i.toString()).put("m", "GTSK").put("v", 1).put("k", kind).put("port", port)
        return o.toString().toByteArray(Charsets.UTF_8)
    }

    private fun announce(askReply: Boolean) {
        val ms = disc ?: return
        val data = payload(if (askReply) 2 else 1) ?: return
        val group = InetAddress.getByName(GROUP)
        val list = ifaces()
        for ((ni, _) in list) runCatching { ms.networkInterface = ni; ms.send(DatagramPacket(data, data.size, group, PORT)) }
        if (list.isEmpty()) runCatching { ms.send(DatagramPacket(data, data.size, group, PORT)) }
    }

    private fun packet(text: String, len: Int, from: InetAddress) {
        if (len > MAX_PACKET) return
        val m = JSONObject(text)
        if (m.optString("m") != "GTSK" || m.optInt("v") != 1) return
        val id = m.optString("id")
        if (!ID_RE.matches(id)) return
        if (id == info?.optString("id")) return
        val host = from.hostAddress ?: return
        if (!isPrivate(host)) return
        val port = m.optInt("port")
        if (port !in 1..65535) return
        val peer = JSONObject().put("id", id).put("name", m.optString("name").take(40))
            .put("type", if (m.optString("type") == "phone") "phone" else "desktop").put("port", port).put("host", host)
        events(JSONObject().put("ev", "peer").put("p", peer))
        if (m.optInt("k") == 2) {
            val data = payload(1) ?: return
            runCatching { disc?.send(DatagramPacket(data, data.size, from, PORT)) }
        }
    }

    fun stop() {
        stopped = true
        // not on the caller's (main) thread: it may wait for a change under way. The next LanNet's iroh starts after it
        thread(name = "sharik-iroh-stop", isDaemon = true) { synchronized(IROH_LOCK) { irohOn = false; runCatching { iroh?.stop() }; runCatching { irohOld?.stop() } } }
        announcer?.interrupt()
        runCatching { disc?.close() }
        runCatching { server?.close() }
        for (id in conns.keys.toList()) close(id)
    }
}
