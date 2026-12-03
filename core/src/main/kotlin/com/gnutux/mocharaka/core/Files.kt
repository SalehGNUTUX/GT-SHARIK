package com.gnutux.mocharaka.core

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/** A file to send. The phone reads from content URIs, the desktop from disk. */
interface FileSource {
    val name: String
    val size: Long
    fun open(): InputStream
}

class DiskFileSource(val file: File) : FileSource {
    override val name: String = file.name
    override val size: Long = file.length()
    override fun open(): InputStream = file.inputStream()
}

/** One file announced in an offer. */
data class OfferedFile(val name: String, val size: Long)

/** Where received files go. [create] gives a place to write; it is finished with [Incoming.commit] or thrown away with [Incoming.abort]. */
interface ReceiveTarget {
    fun create(name: String, size: Long): Incoming
    /** Free bytes where files go, or -1 when unknown. Offers larger than this are refused before asking. */
    fun freeSpace(): Long = -1

    interface Incoming {
        val output: OutputStream
        /** Makes the file visible under its final name; returns where it is (path or URI) for the user. */
        fun commit(): String
        fun abort()
    }
}

/** Writes into a folder: first "name.part", renamed when the file is complete; never overwrites. */
class FolderTarget(private val folder: File) : ReceiveTarget {
    override fun freeSpace(): Long {
        var f: File? = folder
        while (f != null && !f.exists()) f = f.parentFile
        return f?.usableSpace?.takeIf { it > 0 } ?: -1
    }
    override fun create(name: String, size: Long): ReceiveTarget.Incoming {
        folder.mkdirs()
        if (folder.usableSpace in 1 until size) throw IOException("not enough space")
        val safe = safeFileName(name)
        val part = File.createTempFile(".gtm-", ".part", folder)
        val out = part.outputStream().buffered(256 * 1024)
        return object : ReceiveTarget.Incoming {
            override val output: OutputStream = out
            override fun commit(): String {
                out.close()
                synchronized(FolderTarget::class.java) {
                    val dest = uniqueFile(folder, safe)
                    if (!part.renameTo(dest)) throw IOException("cannot rename to $dest")
                    return dest.absolutePath
                }
            }
            override fun abort() {
                try { out.close() } catch (_: Exception) {}
                part.delete()
            }
        }
    }
}

/** A name from another device is only a name: no folders, no "..", no control characters, not too long. */
fun safeFileName(name: String): String {
    var n = name.substringAfterLast('/').substringAfterLast('\\')
    n = n.filter { it >= ' ' && it != '\u007f' && it !in "<>:\"|?*" }.trim().trimStart('.')
    if (n.isEmpty()) n = "file"
    if (n.toByteArray().size > 200) {
        val ext = n.substringAfterLast('.', "").take(16)
        var base = n.substringBeforeLast('.')
        while ((base + "." + ext).toByteArray().size > 200) base = base.dropLast(1)
        n = if (ext.isEmpty()) base else "$base.$ext"
    }
    return n
}

/** "photo.jpg" → "photo (2).jpg" when the first is taken. */
fun uniqueFile(folder: File, name: String): File {
    var f = File(folder, name)
    if (!f.exists()) return f
    val dot = name.lastIndexOf('.').takeIf { it > 0 } ?: name.length
    val base = name.substring(0, dot)
    val ext = name.substring(dot)
    var i = 2
    while (f.exists()) f = File(folder, "$base ($i)$ext").also { i++ }
    return f
}
