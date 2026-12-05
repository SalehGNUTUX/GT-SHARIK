package io.github.salehgnutux.sharik

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.FileInputStream
import java.io.InputStream
import java.security.SecureRandom

/**
 * What another app shares with Sharik ("Share" → Sharik): files and/or text. The page asks for it, shows the chats
 * to choose, and reads each file in pieces through https://appassets.androidplatform.net/share/<token>?o=&n=, so a
 * large video is never loaded whole. Each file gets a random token; only this app's own page can ask for it (the
 * WebView answers only its own origin), and the tokens are forgotten when a new share comes or the page says done.
 */
object ShareIn {
    private class Item(val uri: Uri, val name: String, val size: Long, val type: String)
    private val items = HashMap<String, Item>()
    private var pending: JSONObject? = null
    private val rnd = SecureRandom()
    private const val MAX_PIECE = 4 * 1024 * 1024

    /** Reads a SEND / SEND_MULTIPLE intent; true when there was something to share. */
    @Synchronized fun take(ctx: Context, i: Intent?): Boolean {
        if (i == null || (i.action != Intent.ACTION_SEND && i.action != Intent.ACTION_SEND_MULTIPLE)) return false
        val uris = ArrayList<Uri>()
        if (i.action == Intent.ACTION_SEND) streamOf(i)?.let { uris.add(it) } else streamsOf(i)?.let { uris.addAll(it) }
        i.clipData?.let { c -> for (k in 0 until c.itemCount) c.getItemAt(k).uri?.let { if (it !in uris) uris.add(it) } }
        val text = i.getStringExtra(Intent.EXTRA_TEXT)?.take(20000)?.takeIf { it.isNotBlank() }
        val subject = i.getStringExtra(Intent.EXTRA_SUBJECT)?.take(500)
        items.clear()
        val arr = JSONArray()
        for (u in uris.take(50)) {
            if (u.scheme != "content") continue                     // never a file:// path of this app's own storage
            var name = "file"; var size = -1L
            runCatching {
                ctx.contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        c.getString(0)?.let { name = it }
                        if (!c.isNull(1)) size = c.getLong(1)
                    }
                }
            }
            if (size < 0) size = runCatching { ctx.contentResolver.openFileDescriptor(u, "r")?.use { it.statSize } }.getOrNull() ?: -1L
            if (size < 0) continue
            val type = ctx.contentResolver.getType(u) ?: i.type ?: "application/octet-stream"
            val tok = token()
            items[tok] = Item(u, name.replace(Regex("[/\\\\\\u0000-\\u001f]"), "_").take(200), size, type)
            arr.put(JSONObject().put("t", tok).put("name", items[tok]!!.name).put("size", size).put("type", type))
        }
        if (arr.length() == 0 && text == null) return false
        pending = JSONObject().put("files", arr).put("text", if (text != null && subject != null && !text.contains(subject)) "$subject\n$text" else (text ?: JSONObject.NULL))
        return true
    }

    @Synchronized fun pending(): JSONObject? = pending.also { pending = null }
    @Synchronized fun done() { items.clear(); pending = null }

    /** A piece of a shared file: /share/<token>?o=<offset>&n=<length>. */
    fun serve(ctx: Context, u: Uri): WebResourceResponse {
        val it = synchronized(this) { items[u.lastPathSegment ?: ""] } ?: return err(404)
        val o = u.getQueryParameter("o")?.toLongOrNull() ?: 0L
        val n = (u.getQueryParameter("n")?.toLongOrNull() ?: it.size).coerceAtMost(MAX_PIECE.toLong())
        if (o < 0 || n < 0 || o > it.size) return err(416)
        val len = minOf(n, it.size - o).toInt()
        return try {
            val bytes = ByteArray(len)
            val fd = ctx.contentResolver.openFileDescriptor(it.uri, "r") ?: return err(404)
            fd.use { pfd ->
                val ins: InputStream = FileInputStream(pfd.fileDescriptor)
                val ch = (ins as FileInputStream).channel
                runCatching { ch.position(o) }.onFailure { ins.skip(o) }
                var got = 0
                while (got < len) { val r = ins.read(bytes, got, len - got); if (r < 0) break; got += r }
                WebResourceResponse("application/octet-stream", null, 200, "OK", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(bytes, 0, got))
            }
        } catch (e: Exception) { err(500) }
    }

    private fun err(code: Int) = WebResourceResponse("text/plain", "utf-8", code, "No", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    private fun token(): String { val b = ByteArray(16); rnd.nextBytes(b); return b.joinToString("") { "%02x".format(it) } }

    @Suppress("DEPRECATION")
    private fun streamOf(i: Intent): Uri? = if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra(Intent.EXTRA_STREAM)
    @Suppress("DEPRECATION")
    private fun streamsOf(i: Intent): ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= 33) i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
}
