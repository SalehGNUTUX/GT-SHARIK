package com.gnutux.sharik.core

import java.io.EOFException
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.net.SocketTimeoutException
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/** What the user answered when asked for the code shown on the other device. null = cancelled. */
data class CodeAnswer(val code: String, val remember: Boolean)

/** What the receiving user decided about an offer. */
data class AcceptAnswer(val accept: Boolean, val remember: Boolean)

/** The application side: the core calls these from its worker threads. The asking ones may block until the user answers. */
interface NodeListener {
    fun devicesChanged(devices: List<Device>) {}
    fun transferChanged(transfer: Transfer) {}
    /** Receiver: show [code] until the transfer leaves [Transfer.State.WAITING_CODE]. */
    fun showCode(transfer: Transfer, code: String) {}
    /** Receiver: accept these files? [rememberSuggested] = the sender chose to remember (only when a code was used). */
    fun askAccept(transfer: Transfer, files: List<OfferedFile>, paired: Boolean, rememberSuggested: Boolean): AcceptAnswer
    /** Receiver: a text arrived (already accepted, since text needs no space and is only shown). */
    fun textReceived(transfer: Transfer, text: String) {}
    /** Sender: ask for the code shown on the receiver. [attempt] starts at 1. */
    fun askCode(transfer: Transfer, attempt: Int): CodeAnswer?
    fun trustChanged() {}
}

class Transfer internal constructor(
    val id: Int,
    val outgoing: Boolean,
    peer: DeviceInfo?,
    val peerHost: String,
) {
    enum class State { CONNECTING, WAITING_CODE, WAITING_ACCEPT, RUNNING, DONE, DECLINED, FAILED, CANCELLED, WRONG_CODE;
        val finished get() = this == DONE || this == DECLINED || this == FAILED || this == CANCELLED || this == WRONG_CODE
    }

    @Volatile var peer: DeviceInfo? = peer; internal set
    @Volatile var state: State = State.CONNECTING; internal set
    @Volatile var files: List<OfferedFile> = emptyList(); internal set
    @Volatile var text: String? = null; internal set
    @Volatile var currentFile: Int = 0; internal set
    @Volatile var bytesDone: Long = 0; internal set
    @Volatile var error: String? = null; internal set
    /** Where each received file was saved (path or URI). */
    @Volatile var saved: List<String> = emptyList(); internal set
    val startedAt = System.currentTimeMillis()
    @Volatile var finishedAt = 0L; internal set
    val totalBytes get() = files.sumOf { it.size }

    @Volatile internal var socket: Socket? = null
    @Volatile internal var cancelled = false

    /** Stops the transfer; the partly received file is deleted. */
    fun cancel() {
        cancelled = true
        try { socket?.close() } catch (_: Exception) {}
    }
}

class NodeConfig(
    @Volatile var alias: String,
    val type: DeviceType,
    val preferredPort: Int = Discovery.PORT,
    /** Accept files from remembered devices without asking. */
    @Volatile var autoAcceptTrusted: Boolean = false,
    val discovery: Boolean = true,
)

/**
 * One device on the network: listens for incoming transfers, finds the others and sends to them.
 * All network work runs on its own threads; the [NodeListener] is called from those threads.
 */
class Node(
    val config: NodeConfig,
    val identity: Identity,
    val trust: TrustStore,
    private val target: () -> ReceiveTarget,
    private val listener: NodeListener,
) {
    private val pool = Executors.newCachedThreadPool { r -> Thread(r, "sharik-worker").apply { isDaemon = true } }
    private val ids = AtomicInteger(1)
    private val incomingNow = AtomicInteger(0)
    private var server: ServerSocket? = null
    @Volatile private var running = false
    var discovery: Discovery? = null; private set

    /** The TCP port actually used (the preferred one, or a free one if it was taken). */
    var port: Int = 0; private set

    fun myInfo() = DeviceInfo(identity.id, config.alias, config.type, port)

    fun start() {
        if (running) return
        val ss = try {
            ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(config.preferredPort)) }
        } catch (e: IOException) {
            ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(0)) }
        }
        server = ss
        port = ss.localPort
        running = true
        Thread({ acceptLoop(ss) }, "sharik-server").apply { isDaemon = true; start() }
        if (config.discovery) {
            discovery = Discovery(::myInfo, listener::devicesChanged).also {
                try { it.start() } catch (e: Exception) { /* no multicast here: devices can still be added by address */ }
            }
        }
    }

    fun stop() {
        running = false
        discovery?.stop()
        try { server?.close() } catch (_: Exception) {}
        pool.shutdownNow()
    }

    fun devices(): List<Device> = discovery?.list() ?: emptyList()

    /** Asks the device at [host]:[port] who it is and adds it to the list. Blocking. */
    fun addByAddress(host: String, port: Int = Discovery.PORT): Device {
        Socket().use { s ->
            s.connect(InetSocketAddress(host, port), 5000)
            s.soTimeout = 5000
            val info = Handshake.requestInfo(s.getInputStream(), s.getOutputStream())
            if (info.id == identity.id) throw IOException("this is this device")
            val dev = Device(info.copy(port = port), s.inetAddress, System.currentTimeMillis(), manual = true)
            discovery?.addManual(dev)
            return dev
        }
    }

    // ---------------------------------------------------------------- sending

    /** Sends files to a device. Returns at once; follow the [Transfer] through [NodeListener.transferChanged]. */
    fun sendFiles(device: Device, files: List<FileSource>): Transfer =
        startOutgoing(device) { t, ch -> sendFilesOver(t, ch, files) }.also { t -> t.files = files.map { OfferedFile(it.name, it.size) } }

    fun sendText(device: Device, text: String): Transfer =
        startOutgoing(device) { t, ch ->
            ch.send(Msg.TEXT, text.toByteArray(Charsets.UTF_8))
            t.state = Transfer.State.WAITING_ACCEPT; changed(t)
            expect(ch, Msg.DONE, Msg.DECLINE).let { if (it == Msg.DECLINE) { t.state = Transfer.State.DECLINED; return@startOutgoing } }
            t.state = Transfer.State.DONE
        }.also { it.text = text }

    private fun startOutgoing(device: Device, body: (Transfer, SecureChannel) -> Unit): Transfer {
        val t = Transfer(ids.getAndIncrement(), true, device.info, device.host)
        changed(t)
        pool.execute {
            val s = Socket()
            t.socket = s
            try {
                if (t.cancelled) throw SocketException("cancelled")
                s.connect(InetSocketAddress(device.address, device.info.port), 8000)
                s.tcpNoDelay = true
                s.soTimeout = 15000
                val session = Handshake.client(s.getInputStream(), s.getOutputStream(), identity, myInfo(), trust)
                t.peer = session.peer
                if (session.needsCode) {
                    expect(session.channel, Msg.CODE_SHOWN)     // ask the user only once the code is really on the other screen
                    t.state = Transfer.State.WAITING_CODE; changed(t)
                    var attempt = 1
                    var answer: CodeAnswer?
                    while (true) {
                        answer = listener.askCode(t, attempt)
                        if (answer == null || t.cancelled) {
                            try { session.channel.send(Msg.CANCEL) } catch (_: Exception) {}
                            throw CancelledException()
                        }
                        if (normaliseCode(answer.code) == session.code) break
                        if (++attempt > 3) {
                            try { session.channel.send(Msg.ERROR, "wrong code".toByteArray()) } catch (_: Exception) {}
                            t.state = Transfer.State.WRONG_CODE; changed(t)
                            return@execute
                        }
                    }
                    s.soTimeout = 15000
                    session.channel.send(Msg.CONFIRM, byteArrayOf(if (answer!!.remember) 1 else 0))
                    expect(session.channel, Msg.PAIRED)
                    if (answer.remember) remember(session)
                }
                body(t, session.channel)
                if (t.state != Transfer.State.DONE && !t.state.finished) t.state = Transfer.State.DONE
            } catch (e: CancelledException) {
                t.state = Transfer.State.CANCELLED
            } catch (e: Exception) {
                fail(t, e)
            } finally {
                try { s.close() } catch (_: Exception) {}
                t.finishedAt = System.currentTimeMillis()
                changed(t)
            }
        }
        return t
    }

    private fun sendFilesOver(t: Transfer, ch: SecureChannel, files: List<FileSource>) {
        ch.send(Msg.OFFER, payload {
            writeInt(files.size)
            files.forEach { writeUTF(it.name.take(255)); writeLong(it.size) }
        })
        t.state = Transfer.State.WAITING_ACCEPT; changed(t)
        t.socket?.soTimeout = ACCEPT_WAIT_MS
        if (expect(ch, Msg.ACCEPT, Msg.DECLINE) == Msg.DECLINE) { t.state = Transfer.State.DECLINED; return }
        t.socket?.soTimeout = 60000
        t.state = Transfer.State.RUNNING; changed(t)
        val buf = ByteArray(CHUNK)
        var lastUi = 0L
        for ((i, f) in files.withIndex()) {
            t.currentFile = i
            var left = f.size
            f.open().use { inp ->
                while (left > 0) {
                    if (t.cancelled) throw CancelledException()
                    val n = inp.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
                    if (n < 0) throw IOException("file became shorter: ${f.name}")
                    ch.send(Msg.FILE_DATA, buf, 0, n)
                    left -= n
                    t.bytesDone += n
                    val now = System.currentTimeMillis()
                    if (now - lastUi > 200) { lastUi = now; changed(t) }
                }
            }
            ch.send(Msg.FILE_END)
        }
        ch.send(Msg.DONE)
        expect(ch, Msg.DONE)     // the receiver has saved everything
        t.state = Transfer.State.DONE
    }

    // ---------------------------------------------------------------- receiving

    private fun acceptLoop(ss: ServerSocket) {
        while (running) {
            val s = try { ss.accept() } catch (e: IOException) { if (running) continue else return }
            if (incomingNow.get() >= MAX_INCOMING) { try { s.close() } catch (_: Exception) {}; continue }
            incomingNow.incrementAndGet()
            try {
                pool.execute { try { handleIncoming(s) } finally { incomingNow.decrementAndGet() } }
            } catch (e: Exception) {
                incomingNow.decrementAndGet(); try { s.close() } catch (_: Exception) {}
            }
        }
    }

    private fun handleIncoming(s: Socket) {
        var t: Transfer? = null
        var incoming: ReceiveTarget.Incoming? = null
        var pairingHost: String? = null
        try {
            s.tcpNoDelay = true
            s.soTimeout = 15000
            val host = s.inetAddress.hostAddress
            val session = Handshake.server(s.getInputStream(), s.getOutputStream(), identity, myInfo(), trust) ?: return
            if (session.needsCode && !pairingAllowed(host)) {
                // one code window at a time per address, and a pause after failed attempts: nobody on the
                // network can flood the screen with code windows or keep guessing
                try { session.channel.send(Msg.ERROR, "busy".toByteArray()) } catch (_: Exception) {}
                return
            }
            val tr = Transfer(ids.getAndIncrement(), false, session.peer, s.inetAddress.hostAddress)
            t = tr
            tr.socket = s
            val ch = session.channel
            var senderRemember = false
            if (session.needsCode) {
                tr.state = Transfer.State.WAITING_CODE; changed(tr)
                pairingStarted(host)
                pairingHost = host
                listener.showCode(tr, session.code)
                ch.send(Msg.CODE_SHOWN)
                s.soTimeout = CODE_WAIT_MS
                val r = try { ch.receive() } catch (e: ProtocolException) {
                    if (e.message?.contains("wrong code") == true) { tr.state = Transfer.State.WRONG_CODE; return }
                    throw e
                }
                if (r.type == Msg.CANCEL) throw CancelledException()
                if (r.type != Msg.CONFIRM) throw ProtocolException("expected confirmation")
                senderRemember = r.data.firstOrNull() == 1.toByte()
                ch.send(Msg.PAIRED)
            }
            if (pairingHost != null) { pairingEnded(pairingHost, ok = true); pairingHost = null }
            tr.state = Transfer.State.WAITING_ACCEPT; changed(tr)
            s.soTimeout = 15000
            val first = ch.receive()
            val trusted = !session.needsCode
            when (first.type) {
                Msg.TEXT -> {
                    val text = String(first.data, Charsets.UTF_8)
                    tr.text = text
                    if (session.needsCode && senderRemember) {
                        val ans = listener.askAccept(tr, emptyList(), true, true)
                        if (!ans.accept) { ch.send(Msg.DECLINE); tr.state = Transfer.State.DECLINED; return }
                        if (ans.remember) remember(session)
                    }
                    listener.textReceived(tr, text)
                    ch.send(Msg.DONE)
                    tr.state = Transfer.State.DONE
                    return
                }
                Msg.OFFER -> {}
                else -> throw ProtocolException("unexpected message ${first.type}")
            }
            tr.files = first.data.read {
                val n = readInt()
                if (n < 0 || n > 100_000) throw ProtocolException("bad offer")
                List(n) { OfferedFile(readUTF(), readLong().also { if (it < 0) throw ProtocolException("bad size") }) }
            }
            changed(tr)
            val tgt = target()
            val free = tgt.freeSpace()
            if (free in 0 until tr.totalBytes) {
                ch.send(Msg.DECLINE); tr.error = "no space"; tr.state = Transfer.State.FAILED; return
            }
            val answer = if (trusted && config.autoAcceptTrusted) AcceptAnswer(true, false)
                else listener.askAccept(tr, tr.files, session.needsCode, senderRemember)
            if (tr.cancelled) throw CancelledException()
            if (!answer.accept) { ch.send(Msg.DECLINE); tr.state = Transfer.State.DECLINED; return }
            if (session.needsCode && answer.remember) remember(session)
            ch.send(Msg.ACCEPT)
            tr.state = Transfer.State.RUNNING; changed(tr)
            s.soTimeout = 60000

            val saved = mutableListOf<String>()
            var lastUi = 0L
            for ((i, f) in tr.files.withIndex()) {
                tr.currentFile = i
                val inc = tgt.create(f.name, f.size)
                incoming = inc
                var got = 0L
                while (true) {
                    val r = ch.receive()
                    if (r.type == Msg.FILE_END) break
                    if (r.type == Msg.CANCEL) throw CancelledException()
                    if (r.type != Msg.FILE_DATA) throw ProtocolException("unexpected message ${r.type}")
                    got += r.data.size
                    if (got > f.size) throw ProtocolException("file larger than announced")
                    inc.output.write(r.data)
                    tr.bytesDone += r.data.size
                    val now = System.currentTimeMillis()
                    if (now - lastUi > 200) { lastUi = now; changed(tr) }
                    if (tr.cancelled) throw CancelledException()
                }
                if (got != f.size) throw ProtocolException("file shorter than announced")
                saved += inc.commit()
                incoming = null
                tr.saved = saved.toList()
                changed(tr)
            }
            if (ch.receive().type != Msg.DONE) throw ProtocolException("expected end")
            ch.send(Msg.DONE)
            tr.state = Transfer.State.DONE
        } catch (e: CancelledException) {
            t?.state = Transfer.State.CANCELLED
        } catch (e: Exception) {
            if (t != null) fail(t, e)
        } finally {
            pairingHost?.let { pairingEnded(it, ok = false) }
            incoming?.abort()
            try { s.close() } catch (_: Exception) {}
            t?.let { it.finishedAt = System.currentTimeMillis(); changed(it) }
        }
    }

    // ---------------------------------------------------------------- pairing limits per address

    private class HostState { var active = false; var failures = 0; var blockedUntil = 0L }
    private val hosts = HashMap<String, HostState>()

    private fun pairingAllowed(host: String): Boolean = synchronized(hosts) {
        val h = hosts.getOrPut(host) { HostState() }
        !h.active && System.currentTimeMillis() >= h.blockedUntil
    }
    private fun pairingStarted(host: String) = synchronized(hosts) { hosts.getOrPut(host) { HostState() }.active = true }
    private fun pairingEnded(host: String, ok: Boolean) = synchronized(hosts) {
        val h = hosts.getOrPut(host) { HostState() }
        h.active = false
        if (ok) { h.failures = 0; return@synchronized }
        h.failures++
        // 3 failed or abandoned pairings → wait 1 minute, then 2, 4… up to 30
        if (h.failures >= 3) h.blockedUntil = System.currentTimeMillis() + minOf(30L, 1L shl (h.failures - 3)) * 60_000
    }

    // ---------------------------------------------------------------- helpers

    private fun remember(session: Session) {
        trust.add(TrustedDevice(session.peer.id, session.peer.alias, session.peer.type, session.peerPublic, System.currentTimeMillis()))
        listener.trustChanged()
    }

    private fun expect(ch: SecureChannel, vararg types: Int): Int {
        val r = ch.receive()
        if (r.type == Msg.CANCEL) throw CancelledException()
        if (r.type !in types) throw ProtocolException("unexpected message ${r.type}")
        return r.type
    }

    private fun fail(t: Transfer, e: Exception) {
        if (t.cancelled) { t.state = Transfer.State.CANCELLED; return }
        if (t.state == Transfer.State.WRONG_CODE) return
        t.error = when {
            e is ProtocolException && e.message?.contains("wrong code") == true -> { t.state = Transfer.State.WRONG_CODE; return }
            e is ProtocolException && e.message?.contains("peer error: busy") == true -> "busy"
            e is SocketTimeoutException -> "timeout"
            e is EOFException || e is SocketException -> "connection lost"
            else -> e.message ?: e.javaClass.simpleName
        }
        t.state = Transfer.State.FAILED
    }

    private fun changed(t: Transfer) = try { listener.transferChanged(t) } catch (_: Exception) {}

    private class CancelledException : Exception()

    companion object {
        const val CHUNK = 128 * 1024
        const val MAX_INCOMING = 8
        const val CODE_WAIT_MS = 180_000
        const val ACCEPT_WAIT_MS = 300_000

        /** IPv4 addresses of this device on the local networks, to show the user. */
        fun localAddresses(): List<String> = try {
            java.net.NetworkInterface.getNetworkInterfaces().toList()
                .filter { try { it.isUp && !it.isLoopback } catch (_: Exception) { false } }
                .flatMap { it.inetAddresses.toList() }
                .filterIsInstance<java.net.Inet4Address>()
                .filter { !it.isLinkLocalAddress }
                .map(InetAddress::getHostAddress)
        } catch (_: Exception) { emptyList() }
    }
}
