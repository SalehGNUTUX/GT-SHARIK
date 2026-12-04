package io.github.salehgnutux.sharik

import android.content.Context
import android.content.Intent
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
        val dest = File(dir, "GT-SHARIK-${BuildConfig.VERSION_NAME}.apk")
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

    fun textIntent(text: String): Intent = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, "GT-SHARIK")
        putExtra(Intent.EXTRA_TEXT, text.take(4000))
    }
}
