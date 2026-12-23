package io.github.salehgnutux.sharik

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FileInputStream
import java.security.SecureRandom

/**
 * 2.4.6: the phone's latest photos and videos, for the panel that sends them (camera button → recent media).
 * Asked only when the person opens that panel, and only with Android's own permission (on Android 14 the person may
 * give just some photos: then only those are seen). The page never gets a path or a content address: each item has a
 * random token, served by this app's own address (only its page can ask), in pieces (/gallery/<t>?o=&n=) or as a small
 * picture (/gallery/<t>/thumb). Tokens are forgotten each time the list is read again.
 */
object Gallery {
    private class Item(val uri: Uri, val name: String, val size: Long, val type: String, val video: Boolean)
    private val items = HashMap<String, Item>()
    private val rnd = SecureRandom()
    private const val MAX_PIECE = 4 * 1024 * 1024
    private const val MAX_ITEMS = 300

    fun perms(): Array<String> = when {
        Build.VERSION.SDK_INT >= 34 -> arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        Build.VERSION.SDK_INT >= 33 -> arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO)
        else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
    }

    /** "all", "some" (Android 14: only the photos the person chose) or "none". */
    fun access(ctx: Context): String {
        fun has(p: String) = ctx.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
        return when {
            Build.VERSION.SDK_INT >= 33 && (has(Manifest.permission.READ_MEDIA_IMAGES) || has(Manifest.permission.READ_MEDIA_VIDEO)) -> "all"
            Build.VERSION.SDK_INT >= 34 && has(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) -> "some"
            Build.VERSION.SDK_INT < 33 && has(Manifest.permission.READ_EXTERNAL_STORAGE) -> "all"
            else -> "none"
        }
    }

    /** The newest photos and videos first: [{t, type, name, size, video, dur}]; empty without the permission. */
    @Synchronized fun recent(ctx: Context, limit: Int): JSONObject {
        val acc = access(ctx)
        val out = JSONArray()
        items.clear()
        if (acc != "none") {
            val cols = mutableListOf(MediaStore.Files.FileColumns._ID, MediaStore.Files.FileColumns.DISPLAY_NAME, MediaStore.Files.FileColumns.SIZE,
                MediaStore.Files.FileColumns.MIME_TYPE, MediaStore.Files.FileColumns.MEDIA_TYPE)
            if (Build.VERSION.SDK_INT >= 29) cols += MediaStore.MediaColumns.DURATION
            val sel = "${MediaStore.Files.FileColumns.MEDIA_TYPE} IN (${MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE}, ${MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO}) AND ${MediaStore.Files.FileColumns.SIZE} > 0"
            runCatching {
                ctx.contentResolver.query(MediaStore.Files.getContentUri("external"), cols.toTypedArray(), sel, null, "${MediaStore.Files.FileColumns.DATE_ADDED} DESC")?.use { c ->
                    val n = limit.coerceIn(1, MAX_ITEMS)
                    while (c.moveToNext() && out.length() < n) {
                        val id = c.getLong(0); val video = c.getInt(4) == MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
                        val type = c.getString(3) ?: if (video) "video/mp4" else "image/jpeg"
                        if (!type.startsWith("image/") && !type.startsWith("video/")) continue
                        val uri = ContentUris.withAppendedId(if (video) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
                        val name = (c.getString(1) ?: "media").replace(Regex("[/\\\\\\u0000-\\u001f]"), "_").take(200)
                        val size = c.getLong(2)
                        val tok = token()
                        items[tok] = Item(uri, name, size, type, video)
                        val o = JSONObject().put("t", tok).put("type", type).put("name", name).put("size", size).put("video", video)
                        if (video && Build.VERSION.SDK_INT >= 29 && !c.isNull(5)) o.put("dur", c.getLong(5))
                        out.put(o)
                    }
                }
            }
        }
        return JSONObject().put("access", acc).put("items", out)
    }

    /** /gallery/<t>?o=&n= : a piece of the file;  /gallery/<t>/thumb : a small picture of it (JPEG). */
    fun serve(ctx: Context, u: Uri): WebResourceResponse {
        val seg = u.pathSegments
        val it = synchronized(this) { items[seg.getOrNull(1) ?: ""] } ?: return err(404)
        if (seg.size == 3 && seg[2] == "thumb") return thumb(ctx, it)
        if (seg.size != 2) return err(404)
        val o = u.getQueryParameter("o")?.toLongOrNull() ?: 0L
        val n = (u.getQueryParameter("n")?.toLongOrNull() ?: it.size).coerceAtMost(MAX_PIECE.toLong())
        if (o < 0 || n < 0 || o > it.size) return err(416)
        val len = minOf(n, it.size - o).toInt()
        return try {
            val bytes = ByteArray(len)
            val fd = ctx.contentResolver.openFileDescriptor(it.uri, "r") ?: return err(404)
            fd.use { pfd ->
                val ins = FileInputStream(pfd.fileDescriptor)
                runCatching { ins.channel.position(o) }.onFailure { ins.skip(o) }
                var got = 0
                while (got < len) { val r = ins.read(bytes, got, len - got); if (r < 0) break; got += r }
                WebResourceResponse("application/octet-stream", null, 200, "OK", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(bytes, 0, got))
            }
        } catch (e: Exception) { err(500) }
    }

    @Suppress("DEPRECATION")
    private fun thumb(ctx: Context, it: Item): WebResourceResponse {
        val b: Bitmap? = runCatching {
            if (Build.VERSION.SDK_INT >= 29) ctx.contentResolver.loadThumbnail(it.uri, Size(320, 320), null)
            else {
                val id = ContentUris.parseId(it.uri)
                if (it.video) MediaStore.Video.Thumbnails.getThumbnail(ctx.contentResolver, id, MediaStore.Video.Thumbnails.MINI_KIND, null)
                else MediaStore.Images.Thumbnails.getThumbnail(ctx.contentResolver, id, MediaStore.Images.Thumbnails.MINI_KIND, null)
            }
        }.getOrNull()
        b ?: return err(404)
        val out = ByteArrayOutputStream(); b.compress(Bitmap.CompressFormat.JPEG, 78, out)
        return WebResourceResponse("image/jpeg", null, 200, "OK", mapOf("Cache-Control" to "no-store", "X-Content-Type-Options" to "nosniff"), ByteArrayInputStream(out.toByteArray()))
    }

    @Synchronized fun forget() { items.clear() }

    private fun err(code: Int) = WebResourceResponse("text/plain", "utf-8", code, "No", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    private fun token(): String { val b = ByteArray(16); rnd.nextBytes(b); return b.joinToString("") { "%02x".format(it) } }
}
