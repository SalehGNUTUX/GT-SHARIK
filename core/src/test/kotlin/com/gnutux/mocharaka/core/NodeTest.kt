package com.gnutux.mocharaka.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File
import java.net.InetAddress
import java.nio.file.Files
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class NodeTest {
    private lateinit var tmp: File

    /** A scripted user: what it types and decides. */
    private inner class Peer(name: String, val dir: File = File(tmp, name)) : NodeListener {
        @Volatile var shownCode: String? = null
        val codeShown = CountDownLatch(1)
        @Volatile var typeCode: (Int) -> CodeAnswer? = { CodeAnswer(waitCode(), remember = false) }
        @Volatile var accept = AcceptAnswer(true, false)
        @Volatile var other: Peer? = null
        val finished = mutableListOf<Transfer>()
        val done = java.util.concurrent.LinkedBlockingQueue<Transfer>()
        var texts = mutableListOf<String>()
        val trust = MemoryTrustStore()
        val node = Node(NodeConfig(name, DeviceType.DESKTOP, preferredPort = 0, discovery = false),
            Identity.loadOrCreate(File(dir, "id")), trust, { FolderTarget(File(dir, "in")) }, this)

        fun waitCode(): String { other!!.codeShown.await(5, TimeUnit.SECONDS); return other!!.shownCode!! }
        override fun showCode(transfer: Transfer, code: String) { shownCode = code; codeShown.countDown() }
        override fun askAccept(transfer: Transfer, files: List<OfferedFile>, paired: Boolean, rememberSuggested: Boolean) = accept
        override fun askCode(transfer: Transfer, attempt: Int) = typeCode(attempt)
        override fun textReceived(transfer: Transfer, text: String) { texts.add(text) }
        override fun transferChanged(transfer: Transfer) { if (transfer.state.finished && transfer.finishedAt > 0) done.add(transfer) }
        fun device() = Device(node.myInfo(), InetAddress.getLoopbackAddress(), System.currentTimeMillis())
        fun next(): Transfer = done.poll(20, TimeUnit.SECONDS) ?: error("no transfer finished")
    }

    private lateinit var a: Peer
    private lateinit var b: Peer

    @Before fun setUp() {
        tmp = Files.createTempDirectory("gtm-test").toFile()
        a = Peer("A"); b = Peer("B")
        a.other = b; b.other = a
        a.node.start(); b.node.start()
    }

    @After fun tearDown() { a.node.stop(); b.node.stop(); tmp.deleteRecursively() }

    private fun file(name: String, size: Int): File = File(tmp, name).apply {
        val r = java.util.Random(size.toLong())
        writeBytes(ByteArray(size).also { r.nextBytes(it) })
    }

    @Test fun pairsWithCodeAndSendsFiles() {
        val f1 = file("one.bin", 3 * Node.CHUNK + 17)
        val f2 = file("empty.txt", 0)
        a.node.sendFiles(b.device(), listOf(DiskFileSource(f1), DiskFileSource(f2)))
        val sent = a.next(); val got = b.next()
        assertEquals(Transfer.State.DONE, sent.state)
        assertEquals(Transfer.State.DONE, got.state)
        assertTrue(File(b.dir, "in/one.bin").readBytes().contentEquals(f1.readBytes()))
        assertEquals(0L, File(b.dir, "in/empty.txt").length())
        assertTrue(File(b.dir, "in").listFiles()!!.none { it.name.endsWith(".part") })
        // not remembered: the next transfer asks again
        assertFalse(a.trust.isTrusted(b.node.identity.id, b.node.identity.publicEncoded))
    }

    @Test fun wrongCodeThreeTimesStops() {
        a.typeCode = { CodeAnswer("000000".let { c -> if (c == b.shownCode) "111111" else c }, false) }
        a.node.sendFiles(b.device(), listOf(DiskFileSource(file("x", 10))))
        assertEquals(Transfer.State.WRONG_CODE, a.next().state)
        assertEquals(Transfer.State.WRONG_CODE, b.next().state)
        assertTrue(File(b.dir, "in").listFiles().isNullOrEmpty())
    }

    @Test fun rememberedDevicesSkipTheCode() {
        a.typeCode = { CodeAnswer(waitCodeSpaced(), remember = true) }
        b.accept = AcceptAnswer(true, remember = true)
        a.node.sendFiles(b.device(), listOf(DiskFileSource(file("first", 100))))
        assertEquals(Transfer.State.DONE, a.next().state); b.next()
        assertTrue(a.trust.isTrusted(b.node.identity.id, b.node.identity.publicEncoded))
        assertTrue(b.trust.isTrusted(a.node.identity.id, a.node.identity.publicEncoded))

        a.typeCode = { error("must not ask for a code") }
        a.node.sendText(b.device(), "مرحبا")
        assertEquals(Transfer.State.DONE, a.next().state); b.next()
        assertEquals(listOf("مرحبا"), b.texts)
    }

    private fun waitCodeSpaced(): String = a.waitCode().let { it.substring(0, 3) + " " + it.substring(3) }

    @Test fun declineIsReported() {
        b.accept = AcceptAnswer(false, false)
        a.node.sendFiles(b.device(), listOf(DiskFileSource(file("y", 10))))
        assertEquals(Transfer.State.DECLINED, a.next().state)
        assertEquals(Transfer.State.DECLINED, b.next().state)
    }

    @Test fun cancelAtCodeStops() {
        a.typeCode = { null }
        a.node.sendFiles(b.device(), listOf(DiskFileSource(file("z", 10))))
        assertEquals(Transfer.State.CANCELLED, a.next().state)
        assertEquals(Transfer.State.CANCELLED, b.next().state)
    }

    @Test fun repeatedFailedPairingsArePaused() {
        a.typeCode = { null }   // the sender gives up three times
        repeat(3) {
            a.node.sendFiles(b.device(), listOf(DiskFileSource(file("r$it", 10))))
            assertEquals(Transfer.State.CANCELLED, a.next().state); b.next()
        }
        a.typeCode = { error("must not reach the code") }
        a.node.sendFiles(b.device(), listOf(DiskFileSource(file("r4", 10))))
        val t = a.next()
        assertEquals(Transfer.State.FAILED, t.state)
        assertEquals("busy", t.error)
    }

    @Test fun offerLargerThanFreeSpaceIsRefused() {
        val small = object : ReceiveTarget by FolderTarget(File(tmp, "x")) { override fun freeSpace() = 5L }
        val c = Peer("C")
        val node = Node(NodeConfig("C", DeviceType.DESKTOP, preferredPort = 0, discovery = false),
            Identity.loadOrCreate(File(tmp, "C/id2")), c.trust, { small }, c)
        node.start()
        try {
            a.typeCode = { c.codeShown.await(5, TimeUnit.SECONDS); CodeAnswer(c.shownCode!!, false) }
            a.node.sendFiles(Device(node.myInfo(), InetAddress.getLoopbackAddress(), 0), listOf(DiskFileSource(file("big", 100))))
            assertEquals(Transfer.State.DECLINED, a.next().state)
            assertEquals("no space", c.next().error)
        } finally { node.stop() }
    }

    @Test fun infoByAddress() {
        val dev = a.node.addByAddress("127.0.0.1", b.node.port)
        assertEquals(b.node.identity.id, dev.info.id)
        assertEquals("B", dev.info.alias)
    }

    @Test fun codesMatchOnBothSidesAndArabicDigitsWork() {
        assertEquals("123456", normaliseCode("١٢٣ ٤٥٦"))
        assertEquals("123456", normaliseCode("123-456"))
    }

}
