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
        const val SEALED_MIME = "application/x-gt-sharik"      // 2.5.4: a file sealed with the app's data (vault-file.js)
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
        val mime = if (safe.endsWith(".sharik")) SEALED_MIME          // 2.5.4: opened with Sharik
                   else if (RISKY.containsMatchIn(safe)) "application/octet-stream"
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

    /**
     * 2.5.4: a piece of one of our sealed files (".sharik"), for the page to open after the lock: only a file of ours,
     * only one sealed (its first bytes say so), at most 1 MiB at a time. → (bytes read, the file's size)
     */
    fun readSealed(uriString: String, off: Long, len: Int): Pair<ByteArray, Long>? {
        val name = nameOf(uriString) ?: return null
        if (!name.endsWith(".sharik") || off < 0 || len !in 1..(1 shl 20)) return null
        val uri = Uri.parse(uriString)
        return runCatching {
            ctx.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                java.io.FileInputStream(pfd.fileDescriptor).channel.use { ch ->
                    val size = ch.size()
                    val head = java.nio.ByteBuffer.allocate(8); ch.read(head, 0)
                    if (String(head.array(), Charsets.ISO_8859_1) != "GTSHRK01") return@use null
                    val n = minOf(len.toLong(), maxOf(0L, size - off)).toInt()
                    val buf = java.nio.ByteBuffer.allocate(n)
                    var at = off
                    while (buf.hasRemaining()) { val r = ch.read(buf, at); if (r < 0) break; at += r }
                    Pair(buf.array().copyOf(buf.position()), size)
                }
            }
        }.getOrNull()
    }

    // ------------------------------------------------------------------ the app's own player (2.4.0)
    private class M(val uri: Uri, val type: String)
    private val media = java.util.Collections.synchronizedMap(object : LinkedHashMap<String, M>() {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, M>?) = size > 500
    })
    private val rnd = java.security.SecureRandom()

    /** A received sound or video for the page's player: only one of our files, and only when its first bytes say it is one. */
    fun media(uriString: String): org.json.JSONObject? {
        nameOf(uriString) ?: return null
        val uri = Uri.parse(uriString)
        val head = ByteArray(16)
        val n = runCatching { ctx.contentResolver.openInputStream(uri)?.use { s -> var got = 0; while (got < 16) { val r = s.read(head, got, 16 - got); if (r < 0) break; got += r }; got } ?: 0 }.getOrDefault(0)
        val type = mediaType(head, n) ?: return null
        synchronized(media) { for ((k, v) in media) if (v.uri == uri) return org.json.JSONObject().put("url", "/__media/$k").put("type", v.type) }
        val b = ByteArray(12); rnd.nextBytes(b)
        val token = b.joinToString("") { "%02x".format(it) }
        media[token] = M(uri, type)
        return org.json.JSONObject().put("url", "/__media/$token").put("type", type)
    }

    /** The file behind a player's address (only one this app handed out). */
    fun uriOf(url: String): Uri? = Regex("^/__media/([0-9a-f]{24})$").find(url)?.let { media[it.groupValues[1]]?.uri }

    /** A video's picture (2.4.1): one frame from near its start, small, as a JPEG data: address; null when it has none. */
    fun thumb(url: String): String? {
        val e = Regex("^/__media/([0-9a-f]{24})$").find(url)?.let { media[it.groupValues[1]] } ?: return null
        if (!e.type.startsWith("video/")) return null
        val r = android.media.MediaMetadataRetriever()
        return try {
            r.setDataSource(ctx, e.uri)
            val f = r.getFrameAtTime(500_000, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC) ?: r.frameAtTime ?: return null
            val k = minOf(1.0, 480.0 / maxOf(f.width, f.height))
            val b = if (k < 1) android.graphics.Bitmap.createScaledBitmap(f, (f.width * k).toInt().coerceAtLeast(1), (f.height * k).toInt().coerceAtLeast(1), true) else f
            val out = java.io.ByteArrayOutputStream(); b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 72, out)
            "data:image/jpeg;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
        } catch (x: Exception) { null } finally { runCatching { r.release() } }
    }

    /** What a file really is, from its first bytes (never its name), as in desktop/main.js. */
    private fun mediaType(b: ByteArray, n: Int): String? {
        fun at(o: Int, s: String) = n >= o + s.length && String(b, o, s.length, Charsets.ISO_8859_1) == s
        fun u(i: Int) = b[i].toInt() and 0xff
        if (at(4, "ftyp")) return if (n >= 12 && String(b, 8, 4, Charsets.ISO_8859_1) in setOf("M4A ", "M4B ", "F4A ")) "audio/mp4" else "video/mp4"
        if (n >= 4 && u(0) == 0x1a && u(1) == 0x45 && u(2) == 0xdf && u(3) == 0xa3) return "video/webm"
        if (at(0, "OggS")) return "audio/ogg"
        if (at(0, "fLaC")) return "audio/flac"
        if (at(0, "RIFF") && at(8, "WAVE")) return "audio/wav"
        if (at(0, "ID3") || (n >= 2 && u(0) == 0xff && (u(1) and 0xe0) == 0xe0 && (u(1) and 0x06) != 0)) return "audio/mpeg"
        if (n >= 2 && u(0) == 0xff && (u(1) and 0xf6) == 0xf0) return "audio/aac"
        return null
    }

    /** /__media/<token>: the file in pieces, as the player asks for them (Range). */
    fun serveMedia(u: Uri, range: String?): android.webkit.WebResourceResponse {
        fun err(c: Int) = android.webkit.WebResourceResponse("text/plain", "utf-8", c, "No", emptyMap(), java.io.ByteArrayInputStream(ByteArray(0)))
        val e = media[u.lastPathSegment ?: ""] ?: return err(404)
        return try {
            val pfd = ctx.contentResolver.openFileDescriptor(e.uri, "r") ?: return err(404)
            val size = pfd.statSize
            val m = range?.let { Regex("^bytes=(\\d*)-(\\d*)$").find(it) }
            var a = 0L; var z = size - 1
            if (m != null) {
                val (x, y) = m.destructured
                if (x.isEmpty()) a = maxOf(0L, size - (y.toLongOrNull() ?: 0L)) else { a = x.toLong(); y.toLongOrNull()?.let { z = minOf(z, it) } }
                if (a > z || a >= size) { pfd.close(); return android.webkit.WebResourceResponse(e.type, null, 416, "Range", mapOf("Content-Range" to "bytes */$size"), java.io.ByteArrayInputStream(ByteArray(0))) }
            }
            val ins = android.os.ParcelFileDescriptor.AutoCloseInputStream(pfd)
            runCatching { ins.channel.position(a) }.onFailure { var left = a; while (left > 0) { val k = ins.skip(left); if (k <= 0) break; left -= k } }
            val len = if (size > 0) z - a + 1 else 0L
            val body = object : java.io.FilterInputStream(ins) {
                var left = len
                override fun read(): Int { if (left <= 0) return -1; val r = super.read(); if (r >= 0) left--; return r }
                override fun read(buf: ByteArray, off: Int, n: Int): Int { if (left <= 0) return -1; val r = super.read(buf, off, minOf(n.toLong(), left).toInt()); if (r > 0) left -= r; return r }
            }
            val h = mutableMapOf("Accept-Ranges" to "bytes", "Content-Length" to len.toString(), "Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff")
            if (m != null) h["Content-Range"] = "bytes $a-$z/$size"
            android.webkit.WebResourceResponse(e.type, null, if (m != null) 206 else 200, if (m != null) "Partial Content" else "OK", h, body)
        } catch (x: Exception) { err(500) }
    }

    private fun legacyDirOf(root: String) = if (root == "received")
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER)
        else File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), FOLDER)
}
