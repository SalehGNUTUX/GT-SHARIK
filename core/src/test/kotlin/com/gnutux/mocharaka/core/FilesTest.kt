package com.gnutux.mocharaka.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class FilesTest {
    @Test fun namesCannotLeaveTheFolder() {
        assertEquals("passwd", safeFileName("../../etc/passwd"))
        assertEquals("evil.txt", safeFileName("..\\..\\evil.txt"))
        assertEquals("bashrc", safeFileName(".bashrc"))
        assertEquals("file", safeFileName(".."))
        assertEquals("ab.txt", safeFileName("a\u0000b.txt"))
        assertEquals("صورة.jpg", safeFileName("صورة.jpg"))
        assertTrue(safeFileName("x".repeat(500) + ".pdf").let { it.endsWith(".pdf") && it.toByteArray().size <= 200 })
    }

    @Test fun neverOverwrites() {
        val dir = Files.createTempDirectory("gtm").toFile()
        try {
            val t = FolderTarget(dir)
            repeat(3) { t.create("a.txt", 1).apply { output.write('x'.code); commit() } }
            assertEquals(setOf("a.txt", "a (2).txt", "a (3).txt"), dir.list()!!.toSet())
            t.create("b.txt", 1).abort()
            assertEquals(3, dir.list()!!.size)
        } finally { dir.deleteRecursively() }
    }

    @Test fun trustSurvivesRestart() {
        val dir = Files.createTempDirectory("gtm").toFile()
        try {
            val id = Identity.loadOrCreate(File(dir, "id"))
            assertEquals(id.id, Identity.loadOrCreate(File(dir, "id")).id)
            val s = FileTrustStore(File(dir, "trusted.properties"))
            s.add(TrustedDevice(id.id, "هاتفي", DeviceType.PHONE, id.publicEncoded, 1))
            val again = FileTrustStore(File(dir, "trusted.properties"))
            assertTrue(again.isTrusted(id.id, id.publicEncoded))
            assertEquals("هاتفي", again.all().single().alias)
            again.remove(id.id)
            assertTrue(FileTrustStore(File(dir, "trusted.properties")).all().isEmpty())
        } finally { dir.deleteRecursively() }
    }
}
