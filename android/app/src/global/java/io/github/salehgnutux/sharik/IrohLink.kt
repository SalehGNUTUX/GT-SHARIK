package io.github.salehgnutux.sharik

import android.content.Context
import computer.iroh.Connection
import computer.iroh.Endpoint
import computer.iroh.EndpointAddr
import computer.iroh.EndpointBuilder
import computer.iroh.EndpointId
import computer.iroh.IrohAndroid
import computer.iroh.RecvStream
import computer.iroh.SecretKey
import computer.iroh.SendStream
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/** The global edition: contact over the internet with no server of our own, the same as desktop/iroh.js. */
object IrohProvider {
    fun create(ctx: Context, net: LanNet): IrohPort? = if (LanNet.GLOBAL) IrohLink(ctx.applicationContext, net) else null
}

/**
 * iroh (https://iroh.computer) links two devices by their public key. It finds the other device through public helpers
 * (n0's relays and address lookup) and tries to link the two directly; when it cannot, the relay forwards the bytes,
 * encrypted end to end (QUIC/TLS, and the app's own encryption inside it). Each link is one QUIC stream, handed to
 * LanNet like a Bluetooth link: same ids, writing, draining and closing.
 */
class IrohLink(private val ctx: Context, private val net: LanNet) : IrohPort {
    companion object {
        private val ALPN = "sharik/1".toByteArray()
        private val HEX = Regex("^[0-9a-f]{64}$")
        private const val READ = 256 * 1024
        private const val CONNECT_MS = 25_000L
        private const val ACCEPT_MS = 15_000L
        private const val MAX_STREAMS = 32
        private const val MAX_PER_PEER = 4      // one link is needed, two while one is being replaced: never enough to keep others out
    }

    @Volatile private var keyFile = File(ctx.filesDir, "iroh.key")     // the app's private folder (one per account)
    private var scope: CoroutineScope? = null
    @Volatile private var ep: Endpoint? = null
    @Volatile private var myId: String? = null
    @Volatile private var allowed: Set<String> = emptySet()  // the contacts' keys: the only devices let in
    @Volatile private var openUntil = 0L                     // and anyone, while "let me be added" is open
    private val streams = java.util.concurrent.ConcurrentHashMap<Int, Connection>()

    private fun key(): ByteArray {
        runCatching { keyFile.readBytes() }.getOrNull()?.let { if (it.size == 32) return it }
        val k = SecretKey.generate().toBytes()
        keyFile.writeBytes(k)
        keyFile.setReadable(false, false); keyFile.setReadable(true, true)
        return k
    }

    @Synchronized
    override fun start(): String {
        ep?.let { return myId!! }
        IrohAndroid.installAndroidContext(ctx)                 // iroh reads Android's DNS servers through it
        val b = EndpointBuilder()
        b.applyN0()
        b.secretKey(key())
        b.alpns(listOf(ALPN))
        val e = runBlocking(Dispatchers.IO) { b.bind() }
        val s = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        ep = e; scope = s; myId = e.id().toString()
        s.launch { acceptLoop(e, s) }
        return myId!!
    }

    @Synchronized
    override fun stop() {
        val e = ep ?: return
        ep = null; myId = null
        for (id in streams.keys.toList()) net.close(id)
        scope?.cancel(); scope = null
        runCatching { runBlocking(Dispatchers.IO) { withTimeout(5000) { e.shutdown() } } }
    }

    override fun id(): String? = myId

    @Synchronized
    override fun useKey(name: String): Boolean {
        val f = File(ctx.filesDir, name)
        if (f.path == keyFile.path) return false
        stop(); closeDoor(); keyFile = f            // another account's contacts are nobody's here
        return true
    }

    override fun isKey(name: String) = keyFile.name == name
    override fun hasKey() = keyFile.length() == 32L

    @Synchronized
    override fun moveKey(name: String): Boolean { stop(); closeDoor(); return keyFile.renameTo(File(ctx.filesDir, name)) }

    @Synchronized
    override fun forget() { stop(); closeDoor(); keyFile.delete() }

    /** Nobody is let in until the page says who (allow). */
    private fun closeDoor() { allowed = emptySet(); openUntil = 0L }

    @Synchronized
    override fun refresh() { stop(); start() }

    @Volatile private var lastRx = 0L
    override fun heard(ms: Long) = streams.isNotEmpty() && android.os.SystemClock.elapsedRealtime() - lastRx < ms
    override fun idle() = streams.isEmpty()
    override fun lost(): Boolean {
        val e = ep ?: return true
        return streams.isEmpty() && runCatching { e.addr().relayUrl() == null }.getOrDefault(false)
    }

    override fun allow(keys: List<String>, openUntil: Long) {
        allowed = keys.filter { HEX.matches(it) }.toSet()
        this.openUntil = openUntil
    }

    private fun allowedIn(peer: String) = peer in allowed || openUntil > System.currentTimeMillis()

    private suspend fun acceptLoop(e: Endpoint, s: CoroutineScope) {
        while (ep === e) {
            val inc = try { e.acceptNext() } catch (x: Exception) { break } ?: break
            s.launch {
                try {
                    if (streams.size >= MAX_STREAMS) { inc.refuse(); return@launch }
                    val conn = withTimeout(ACCEPT_MS) { inc.accept().connect() }
                    val peer = conn.remoteId().toString()
                    // not a contact, and nobody asked to be added: cut before anything reaches the app
                    if (!allowedIn(peer) || peer == myId || streams.values.count { c -> runCatching { c.remoteId().toString() == peer }.getOrDefault(false) } >= MAX_PER_PEER) { conn.close(1, ByteArray(0)); return@launch }
                    val bi = try { withTimeout(ACCEPT_MS) { conn.acceptBi() } } catch (x: Exception) { conn.close(1, ByteArray(0)); return@launch }
                    adopt(conn, bi.recv(), bi.send(), peer, true)
                } catch (x: Exception) { }
            }
        }
    }

    override fun connect(peer: String): Int {
        val e = ep ?: throw IOException("internet off")
        if (!HEX.matches(peer) || peer == myId) throw IOException("bad key")
        if (streams.size >= MAX_STREAMS) throw IOException("too many connections")
        return runBlocking(Dispatchers.IO) {
            val conn = try { withTimeout(CONNECT_MS) { e.connect(EndpointAddr(EndpointId.fromString(peer), null, emptyList()), ALPN) } }
                       catch (x: Exception) { throw IOException(x.message ?: "failed") }
            if (conn.remoteId().toString() != peer) { conn.close(1, ByteArray(0)); throw IOException("wrong device") }
            val bi = try { conn.openBi() } catch (x: Exception) { conn.close(1, ByteArray(0)); throw IOException(x.message ?: "failed") }
            adopt(conn, bi.recv(), bi.send(), peer, false)
        }
    }

    private fun adopt(conn: Connection, recv: RecvStream, send: SendStream, peer: String, incoming: Boolean): Int {
        var id = 0
        id = net.adoptExternal(RecvIn(recv), SendOut(send), "ir:$peer", incoming) {
            streams.remove(id)
            runCatching { conn.close(0, ByteArray(0)) }
        }
        streams[id] = conn
        scope?.launch { runCatching { conn.closed() }; net.close(id) }   // the other side or the network went away
        return id
    }

    /** LanNet's reader thread reads the stream as a plain InputStream. */
    private inner class RecvIn(private val recv: RecvStream) : InputStream() {
        private var buf = ByteArray(0); private var pos = 0; private var end = false
        private fun fill(): Boolean {
            if (end) return false
            while (pos >= buf.size) {
                val d = try { runBlocking { recv.read(READ.toUInt()) } } catch (x: Exception) { throw IOException(x.message ?: "closed") }
                if (d.isEmpty()) { end = true; return false }
                buf = d; pos = 0; lastRx = android.os.SystemClock.elapsedRealtime()
            }
            return true
        }
        override fun read(): Int = if (!fill()) -1 else buf[pos++].toInt() and 0xff
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (len == 0) return 0
            if (!fill()) return -1
            val n = minOf(len, buf.size - pos)
            System.arraycopy(buf, pos, b, off, n); pos += n
            return n
        }
    }

    /** LanNet's writer thread writes the stream as a plain OutputStream. */
    private class SendOut(private val send: SendStream) : OutputStream() {
        override fun write(b: Int) = write(byteArrayOf(b.toByte()), 0, 1)
        override fun write(b: ByteArray, off: Int, len: Int) {
            val part = if (off == 0 && len == b.size) b else b.copyOfRange(off, off + len)
            try { runBlocking { send.writeAll(part) } } catch (x: Exception) { throw IOException(x.message ?: "closed") }
        }
    }
}
