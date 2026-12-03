package com.gnutux.sharik.core

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.DatagramPacket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.util.concurrent.ConcurrentHashMap

/** A device seen on the network (or added by address). */
data class Device(val info: DeviceInfo, val address: InetAddress, val lastSeen: Long, val manual: Boolean = false) {
    val host: String get() = address.hostAddress
}

/**
 * Finds other GT-SHARIK devices on the same network with UDP multicast.
 * Every device announces itself every few seconds; a newcomer also asks the others to answer at once.
 * Nothing leaves the local network, and announcements carry no secrets (only the public id, name and port).
 */
class Discovery(
    private val myInfo: () -> DeviceInfo,
    private val onChange: (List<Device>) -> Unit,
    private val group: InetAddress = InetAddress.getByName(GROUP),
    private val port: Int = PORT,
) {
    private val devices = ConcurrentHashMap<String, Device>()
    @Volatile private var socket: MulticastSocket? = null
    @Volatile private var running = false
    private var threads = listOf<Thread>()

    fun start() {
        if (running) return
        running = true
        val s = MulticastSocket(null as java.net.SocketAddress?).apply {
            reuseAddress = true
            bind(InetSocketAddress(this@Discovery.port))
            soTimeout = 1000
            timeToLive = 1          // stay inside the local network
            try { setOption(java.net.StandardSocketOptions.IP_MULTICAST_LOOP, true) } catch (_: Exception) {}
        }
        joinAll(s)
        socket = s
        threads = listOf(
            Thread({ receiveLoop(s) }, "sharik-discovery-rx"),
            Thread({ announceLoop(s) }, "sharik-discovery-tx"),
        ).onEach { it.isDaemon = true; it.start() }
    }

    fun stop() {
        running = false
        socket?.close()
        socket = null
        threads.forEach { it.interrupt() }
    }

    /** Announce now (for example when the name changed or the network came back). */
    fun announceNow(askReply: Boolean = true) { socket?.let { send(it, askReply) } }

    fun list(): List<Device> = devices.values.sortedBy { it.info.alias.lowercase() }

    /** A device found by typing its address (when the network blocks multicast). Kept until it stops answering. */
    fun addManual(device: Device) {
        devices[device.info.id] = device
        onChange(list())
    }

    private fun interfaces(): List<NetworkInterface> = try {
        NetworkInterface.getNetworkInterfaces().toList().filter {
            try {
                it.isUp && it.supportsMulticast() && !it.isLoopback && !it.isPointToPoint &&
                    it.inetAddresses.toList().any { a -> a is Inet4Address }
            } catch (_: Exception) { false }
        }
    } catch (_: Exception) { emptyList() }

    private var joined = setOf<String>()

    private fun joinAll(s: MulticastSocket) {
        val now = mutableSetOf<String>()
        for (nif in interfaces()) {
            if (nif.name !in joined) {
                try { s.joinGroup(InetSocketAddress(group, port), nif) } catch (_: Exception) { continue }
            }
            now += nif.name
        }
        joined = now
    }

    private fun packet(askReply: Boolean): ByteArray {
        val b = ByteArrayOutputStream()
        DataOutputStream(b).apply {
            write(MAGIC)
            writeByte(Handshake.VERSION)
            writeByte(if (askReply) 2 else 1)
            myInfo().write(this)
        }
        return b.toByteArray()
    }

    private fun send(s: MulticastSocket, askReply: Boolean) {
        val data = packet(askReply)
        val nifs = interfaces()
        if (nifs.isEmpty()) {
            try { s.send(DatagramPacket(data, data.size, group, port)) } catch (_: Exception) {}
            return
        }
        for (nif in nifs) {
            try {
                s.networkInterface = nif
                s.send(DatagramPacket(data, data.size, group, port))
            } catch (_: Exception) {
            }
        }
    }

    private fun announceLoop(s: MulticastSocket) {
        var first = true
        var tick = 0
        while (running) {
            try {
                if (tick % 5 == 0) joinAll(s)      // the phone may have changed Wi-Fi
                send(s, askReply = first)
                first = false
                tick++
                expire()
                Thread.sleep(ANNOUNCE_MS)
            } catch (_: InterruptedException) {
                return
            } catch (_: Exception) {
            }
        }
    }

    private fun expire() {
        val now = System.currentTimeMillis()
        val gone = devices.values.filter { !it.manual && now - it.lastSeen > EXPIRE_MS }
        if (gone.isNotEmpty()) {
            gone.forEach { devices.remove(it.info.id) }
            onChange(list())
        }
    }

    private fun receiveLoop(s: MulticastSocket) {
        val buf = ByteArray(2048)
        while (running) {
            val p = DatagramPacket(buf, buf.size)
            try {
                s.receive(p)
            } catch (_: SocketTimeoutException) {
                continue
            } catch (_: Exception) {
                if (!running) return else continue
            }
            try {
                val (kind, info) = DataInputStream(p.data.inputStream(p.offset, p.length)).run {
                    val magic = ByteArray(MAGIC.size).also { readFully(it) }
                    if (!magic.contentEquals(MAGIC)) return@run null
                    if (readUnsignedByte() != Handshake.VERSION) return@run null
                    readUnsignedByte() to DeviceInfo.read(this)
                } ?: continue
                val mine = myInfo()
                if (info.id == mine.id) continue
                val old = devices[info.id]
                val dev = Device(info, p.address, System.currentTimeMillis())
                devices[info.id] = dev
                if (old == null || old.info != info || old.address != p.address || old.manual) onChange(list())
                if (kind == 2) {
                    // answer the newcomer directly
                    val data = packet(false)
                    try { s.send(DatagramPacket(data, data.size, p.address, port)) } catch (_: Exception) {}
                }
            } catch (_: Exception) {
            }
        }
    }

    companion object {
        const val GROUP = "239.255.77.77"
        const val PORT = 53530
        const val ANNOUNCE_MS = 4000L
        const val EXPIRE_MS = 13000L
        private val MAGIC = "GTSK".toByteArray()
    }
}
