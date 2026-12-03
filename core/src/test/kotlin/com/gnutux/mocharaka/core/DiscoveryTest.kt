package com.gnutux.mocharaka.core

import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.net.InetAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Two devices on this machine find each other through multicast (skipped where there is no network interface). */
class DiscoveryTest {
    @Test fun twoDevicesFindEachOther() {
        assumeTrue(Node.localAddresses().isNotEmpty())
        val port = 53000 + Math.floorMod(System.nanoTime(), 400L).toInt()
        val group = InetAddress.getByName("239.255.77.78")
        val aSeesB = CountDownLatch(1)
        val bSeesA = CountDownLatch(1)
        val a = Discovery({ DeviceInfo("a".repeat(32), "A", DeviceType.DESKTOP, 1111) },
            { l -> if (l.any { it.info.alias == "B" }) aSeesB.countDown() }, group, port)
        val b = Discovery({ DeviceInfo("b".repeat(32), "B", DeviceType.PHONE, 2222) },
            { l -> if (l.any { it.info.alias == "A" && it.info.port == 1111 }) bSeesA.countDown() }, group, port)
        try {
            a.start(); b.start()
            assertTrue("A did not see B", aSeesB.await(10, TimeUnit.SECONDS))
            assertTrue("B did not see A", bSeesA.await(10, TimeUnit.SECONDS))
        } finally { a.stop(); b.stop() }
    }
}
