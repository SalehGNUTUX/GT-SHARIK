package io.github.salehgnutux.sharik

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * Received files go to Download/GT-SHARIK through MediaStore (no storage permission needed). A file stays
 * "pending" (hidden from other apps) until it is complete, and is deleted if the transfer fails or is cancelled.
 *
 * Android 8–9 have no MediaStore Downloads: the file is written straight into Download/GT-SHARIK (with the
 * storage permission, else into the app's own Download folder) under a hidden ".part" name, renamed when
 * complete, and handed to other apps through the FileProvider.
 */
class Downloads(private val ctx: Context) {

    companion object {
        const val FOLDER = "GT-SHARIK"
        /** Files that could run something: never opened from the app, only shown in the Downloads list. */
        val RISKY = Regex("\\.(apk|apks|apkm|xapk|aab|dex|desktop|sh|bash|run|bin|appimage|exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|py|pl|rb|php|deb|rpm|html?|xhtml|mht|mhtml|svg)$", RegexOption.IGNORE_CASE)

        fun safeName(n: String): String {
            var s = n.substringAfterLast('/').substringAfterLast('\\')
                .replace(Regex("[\\u0000-\\u001f\\u007f<>:\"|?*\\u202a-\\u202e\\u2066-\\u2069]"), "")
                .trimStart('.').trim()
            if (s.isEmpty()) s = "file"
            while (s.toByteArray().size > 200) s = s.dropLast(1)
            return s
        }
    }

    private class F(val uri: Uri?, val out: OutputStream, val part: File? = null, val dest: File? = null)
    private val legacy = Build.VERSION.SDK_INT < 29
    private val authority = ctx.packageName + ".fileprovider"

    init {
        // Android 8–9: half-received files of a run that was stopped mid-way (none can be in progress yet)
        if (legacy) for (root in listOf("received", "received_app")) runCatching {
            legacyDirOf(root).listFiles { f -> f.name.startsWith(".") && f.name.endsWith(".part") }?.forEach { it.delete() }
        }
    }
    private val open = ConcurrentHashMap<Int, F>()
    private val seq = AtomicInteger(1)

    fun open(name: String, size: Long): Int {
        val free = StatFs(Environment.getExternalStorageDirectory().path).availableBytes
        if (free < size + 20L * 1024 * 1024) throw IOException("no space")
        val safe = safeName(name)
        if (legacy) return openLegacy(safe)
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

    /** Download/GT-SHARIK if we may write there, else the app's own Download/GT-SHARIK (no permission needed). */
    private fun legacyDir(): File {
        val pub = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER)
        val mayWrite = ctx.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        if (mayWrite && (pub.isDirectory || pub.mkdirs())) return pub
        return File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: throw IOException("disk"), FOLDER).apply { mkdirs() }
    }

    private fun openLegacy(safe: String): Int {
        val dir = legacyDir()
        val dot = safe.lastIndexOf('.').takeIf { it > 0 } ?: safe.length
        var dest = File(dir, safe); var n = 1
        while (dest.exists() || File(dir, "." + dest.name + ".part").exists()) dest = File(dir, safe.substring(0, dot) + " (" + n++ + ")" + safe.substring(dot))
        val part = File(dir, "." + dest.name + ".part")
        val out = runCatching { part.outputStream() }.getOrElse { throw IOException("disk") }
        val h = seq.getAndIncrement()
        open[h] = F(null, out.buffered(256 * 1024), part, dest)
        return h
    }

    fun write(h: Int, bytes: ByteArray) { (open[h] ?: throw IOException("closed")).out.write(bytes) }

    fun commit(h: Int): String {
        val f = open.remove(h) ?: throw IOException("closed")
        f.out.close()
        if (f.part != null && f.dest != null) {
            if (!f.part.renameTo(f.dest)) { f.part.delete(); throw IOException("disk") }
            MediaScannerConnection.scanFile(ctx, arrayOf(f.dest.path), null, null)
            return FileProvider.getUriForFile(ctx, authority, f.dest).toString()
        }
        ctx.contentResolver.update(f.uri!!, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
        return f.uri.toString()
    }

    fun abort(h: Int) {
        val f = open.remove(h) ?: return
        runCatching { f.out.close() }
        f.part?.delete()
        f.uri?.let { u -> runCatching { ctx.contentResolver.delete(u, null, null) } }
    }

    /** The display name of a file we saved, or null if the uri is not one of ours. */
    fun nameOf(uriString: String): String? {
        val uri = runCatching { Uri.parse(uriString) }.getOrNull() ?: return null
        if (uri.scheme != "content") return null
        if (legacy && uri.authority == authority) {
            // only a complete file in one of our two folders, by its exact FileProvider path
            val seg = uri.pathSegments
            if (seg.size != 2 || seg[0] !in setOf("received", "received_app")) return null
            val name = seg[1]
            if (name != safeName(name) || name.endsWith(".part")) return null
            val f = runCatching { FileProvider.getUriForFile(ctx, authority, File(legacyDirOf(seg[0]), name)) }.getOrNull()
            return if (f == uri && File(legacyDirOf(seg[0]), name).isFile) name else null
        }
        if (uri.authority != MediaStore.AUTHORITY) return null
        return runCatching {
            ctx.contentResolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME, MediaStore.Downloads.RELATIVE_PATH), null, null, null)?.use { c ->
                if (c.moveToFirst() && (c.getString(1) ?: "").trimEnd('/').endsWith(FOLDER)) c.getString(0) else null
            }
        }.getOrNull()
    }

    private fun legacyDirOf(root: String) = if (root == "received")
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER)
        else File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), FOLDER)
}
