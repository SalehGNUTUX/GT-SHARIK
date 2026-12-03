package io.github.salehgnutux.sharik

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.os.StatFs
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import java.io.IOException
import java.io.OutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * Received files go to Download/GT-SHARIK through MediaStore (no storage permission needed). A file stays
 * "pending" (hidden from other apps) until it is complete, and is deleted if the transfer fails or is cancelled.
 */
class Downloads(private val ctx: Context) {

    companion object {
        const val FOLDER = "GT-SHARIK"
        /** Files that could run something: never opened from the app, only shown in the Downloads list. */
        val RISKY = Regex("\\.(apk|apks|xapk|desktop|sh|bash|run|bin|appimage|exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|py|pl|rb|php|deb|rpm|html?|xhtml|svg)$", RegexOption.IGNORE_CASE)

        fun safeName(n: String): String {
            var s = n.substringAfterLast('/').substringAfterLast('\\')
                .replace(Regex("[\\u0000-\\u001f\\u007f<>:\"|?*\\u202a-\\u202e\\u2066-\\u2069]"), "")
                .trimStart('.').trim()
            if (s.isEmpty()) s = "file"
            while (s.toByteArray().size > 200) s = s.dropLast(1)
            return s
        }
    }

    private class F(val uri: Uri, val out: OutputStream)
    private val open = ConcurrentHashMap<Int, F>()
    private val seq = AtomicInteger(1)

    fun open(name: String, size: Long): Int {
        val free = StatFs(Environment.getExternalStorageDirectory().path).availableBytes
        if (free < size + 20L * 1024 * 1024) throw IOException("no space")
        val safe = safeName(name)
        val ext = safe.substringAfterLast('.', "").lowercase()
        val mime = if (RISKY.containsMatchIn(safe)) "application/octet-stream"
                   else MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        val v = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, safe)
            put(MediaStore.Downloads.MIME_TYPE, mime)
            put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER)
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: throw IOException("disk")
        val out = ctx.contentResolver.openOutputStream(uri) ?: run { ctx.contentResolver.delete(uri, null, null); throw IOException("disk") }
        val h = seq.getAndIncrement()
        open[h] = F(uri, out.buffered(256 * 1024))
        return h
    }

    fun write(h: Int, bytes: ByteArray) { (open[h] ?: throw IOException("closed")).out.write(bytes) }

    fun commit(h: Int): String {
        val f = open.remove(h) ?: throw IOException("closed")
        f.out.close()
        ctx.contentResolver.update(f.uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
        return f.uri.toString()
    }

    fun abort(h: Int) {
        val f = open.remove(h) ?: return
        runCatching { f.out.close() }
        runCatching { ctx.contentResolver.delete(f.uri, null, null) }
    }

    /** The display name of a file we saved, or null if the uri is not one of ours. */
    fun nameOf(uriString: String): String? {
        val uri = runCatching { Uri.parse(uriString) }.getOrNull() ?: return null
        if (uri.scheme != "content" || uri.authority != MediaStore.AUTHORITY) return null
        return runCatching {
            ctx.contentResolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME, MediaStore.Downloads.RELATIVE_PATH), null, null, null)?.use { c ->
                if (c.moveToFirst() && (c.getString(1) ?: "").trimEnd('/').endsWith(FOLDER)) c.getString(0) else null
            }
        }.getOrNull()
    }
}
