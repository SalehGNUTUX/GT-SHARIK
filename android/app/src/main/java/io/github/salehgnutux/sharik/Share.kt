package io.github.salehgnutux.sharik

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import java.io.File

/**
 * Sharing the app itself (as in GT-BMS):
 *  - the installed APK, through any app or Bluetooth, for people without internet;
 *  - the website link with a short description and hashtags, in the language the user picked.
 */
object Share {
    /** Copies the installed APK under a versioned name (FileProvider cannot serve the system path). Slow: call off the main thread. */
    fun prepareApk(ctx: Context): android.net.Uri {
        val source = File(ctx.applicationInfo.sourceDir)
        val dir = File(ctx.cacheDir, "shared_apk").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        // named after its edition, as on the releases page: a global copy must never look like the local one
        val dest = File(dir, (if (BuildConfig.EDITION == "global") "Sharik-Global-" else "GT-SHARIK-") + "${BuildConfig.VERSION_NAME}.apk")
        source.copyTo(dest, overwrite = true)
        return FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", dest)
    }

    fun apkIntent(uri: android.net.Uri, text: String): Intent = Intent(Intent.ACTION_SEND).apply {
        type = "application/vnd.android.package-archive"
        putExtra(Intent.EXTRA_STREAM, uri)
        clipData = android.content.ClipData.newRawUri("", uri)
        putExtra(Intent.EXTRA_SUBJECT, "GT-SHARIK")
        putExtra(Intent.EXTRA_TEXT, text.take(4000))
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    // ------------------------------------------------------------------ a message's photo or file, to another app
    // Written in pieces (from the page) into the cache, then offered with Android's share sheet. Only the last
    // batch is kept: a new one empties the folder first. Names are cleaned as for received files.
    private val outFiles = HashMap<Int, java.io.FileOutputStream>()
    private val outNames = HashMap<Int, File>()
    private var outSeq = 1

    @Synchronized fun outBegin(ctx: Context) {
        outFiles.values.forEach { runCatching { it.close() } }; outFiles.clear(); outNames.clear()
        File(ctx.cacheDir, "shared_out").apply { mkdirs() }.listFiles()?.forEach { it.deleteRecursively() }
    }
    @Synchronized fun outOpen(ctx: Context, name: String): Int {
        if (outFiles.size >= 50) throw IllegalStateException("too many")
        val h = outSeq++
        val dir = File(File(ctx.cacheDir, "shared_out"), h.toString()).apply { mkdirs() }   // one folder each: the same name twice is fine
        val f = File(dir, Downloads.safeName(name))
        outFiles[h] = java.io.FileOutputStream(f); outNames[h] = f
        return h
    }
    @Synchronized fun outWrite(h: Int, bytes: ByteArray) { (outFiles[h] ?: throw IllegalStateException("closed")).write(bytes) }
    /** The share sheet for the written files (closed here) and received files (already checked uris), with an optional text. */
    @Synchronized fun outIntent(ctx: Context, handles: List<Int>, received: List<Uri>, mime: String, text: String): Intent {
        val uris = ArrayList<Uri>()
        for (h in handles) { outFiles.remove(h)?.close(); outNames[h]?.let { uris.add(FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", it)) } }
        uris.addAll(received)
        val type = if (Regex("^[a-z]+/[a-z0-9.+*-]+$").matches(mime)) mime else "*/*"
        val i = when {
            uris.isEmpty() -> textIntent(text)
            uris.size == 1 -> Intent(Intent.ACTION_SEND).apply { this.type = type; putExtra(Intent.EXTRA_STREAM, uris[0]) }
            else -> Intent(Intent.ACTION_SEND_MULTIPLE).apply { this.type = type; putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris) }
        }
        if (uris.isNotEmpty()) {
            val clip = android.content.ClipData.newRawUri("", uris[0]); uris.drop(1).forEach { clip.addItem(android.content.ClipData.Item(it)) }
            i.clipData = clip
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            if (text.isNotEmpty()) i.putExtra(Intent.EXTRA_TEXT, text.take(4000))
        }
        return i
    }

    fun textIntent(text: String): Intent = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, "GT-SHARIK")
        putExtra(Intent.EXTRA_TEXT, text.take(4000))
    }
}
