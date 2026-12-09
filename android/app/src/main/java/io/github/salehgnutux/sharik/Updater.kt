package io.github.salehgnutux.sharik

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Updates from GitHub releases: the only thing in Sharik that talks to the internet (it can be switched off).
 * An APK is installed only if (1) its SHA-256 matches the release's SHA256SUMS.txt, (2) it is the same package,
 * (3) it is signed with the same key as the installed app, and (4) its versionCode is higher. Android then asks
 * the user to confirm the installation. The local edition may also move up to the global one, on the person's
 * request: the same checks, its own files, and the same version will do.
 */
object Updater {
    private const val API = "https://api.github.com/repos/SalehGNUTUX/GT-SHARIK/releases?per_page=20"
    private val HOSTS = Regex("^(api\\.github\\.com|github\\.com|objects\\.githubusercontent\\.com|release-assets\\.githubusercontent\\.com)$")
    // each edition updates only to its own file; the global one is named so that the local edition's pattern
    // (and that of the versions before 1.4) can never match it
    private val GLOBAL = Regex("^Sharik-Global-\\d[\\d.]*\\.apk$")
    private val ASSET = if (BuildConfig.EDITION == "global") GLOBAL else Regex("^GT-SHARIK-\\d[\\d.]*\\.apk$")
    /** The local edition moving up to the global one (only that way round): its files, and the same version counts. */
    private fun up(to: String?) = to == "global" && BuildConfig.EDITION == "local"
    const val ACTION = "io.github.salehgnutux.sharik.INSTALL_RESULT"

    private class Found(val version: String, val apkUrl: String, val apkName: String, val size: Long, val sumsUrl: String, val up: Boolean)
    @Volatile private var found: Found? = null

    private fun ver(s: String): List<Int>? = Regex("^v?(\\d+)\\.(\\d+)\\.(\\d+)$").find(s)?.groupValues?.drop(1)?.map { it.toInt() }
    private fun newer(a: List<Int>, b: List<Int>): Boolean { for (i in 0..2) if (a[i] != b[i]) return a[i] > b[i]; return false }

    private fun open(url: String, depth: Int = 0): HttpURLConnection {
        val u = URL(url)
        if (u.protocol != "https" || !HOSTS.matches(u.host)) throw IOException("host not allowed: ${u.host}")
        val c = (u.openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = false
            connectTimeout = 20000; readTimeout = 30000
            setRequestProperty("User-Agent", "GT-SHARIK-updater")
            setRequestProperty("Accept", if (u.host == "api.github.com") "application/vnd.github+json" else "application/octet-stream")
        }
        val code = c.responseCode
        if (code in 300..399) {
            val loc = c.getHeaderField("Location") ?: throw IOException("redirect")
            c.disconnect()
            if (depth > 5) throw IOException("too many redirects")
            return open(URL(u, loc).toString(), depth + 1)
        }
        if (code != 200) { c.disconnect(); throw IOException("HTTP $code") }
        return c
    }

    private fun text(url: String): String = open(url).let { c -> try { c.inputStream.use { it.readBytes().toString(Charsets.UTF_8) } } finally { c.disconnect() } }

    fun check(ctx: Context, to: String? = null): JSONObject {
        val up = up(to)
        val pattern = if (up) GLOBAL else ASSET
        val list = JSONArray(text(API))
        val cur = ver(BuildConfig.VERSION_NAME) ?: listOf(0, 0, 0)
        var best: Pair<List<Int>, JSONObject>? = null
        var bestFound: Found? = null
        for (i in 0 until list.length()) {
            val r = list.getJSONObject(i)
            val v = ver(r.optString("tag_name")) ?: continue
            if (r.optBoolean("draft") || (up && r.optBoolean("prerelease"))) continue
            val assets = r.optJSONArray("assets") ?: continue
            var apk: JSONObject? = null; var sums: JSONObject? = null
            for (j in 0 until assets.length()) {
                val a = assets.getJSONObject(j)
                if (pattern.matches(a.optString("name"))) apk = a
                if (a.optString("name") == "SHA256SUMS.txt") sums = a
            }
            if (apk == null || sums == null) continue
            if (best == null || newer(v, best.first)) {
                best = v to r
                bestFound = Found(v.joinToString("."), apk.getString("browser_download_url"), apk.getString("name"), apk.optLong("size"), sums.getString("browser_download_url"), up)
            }
        }
        val res = JSONObject().put("current", BuildConfig.VERSION_NAME).put("kind", "apk").put("available", false)
            .put("edition", if (up) "global" else BuildConfig.EDITION)
        if (best != null) {
            val available = newer(best.first, cur) || (up && !newer(cur, best.first))
            res.put("latest", bestFound!!.version).put("notes", best.second.optString("body").take(3000))
                .put("size", bestFound.size).put("prerelease", best.second.optBoolean("prerelease")).put("available", available)
            found = if (available) bestFound else null
        } else found = null
        return res
    }

    /** Returns "ok" (Android shows its install screen), "needs-permission", or "none". */
    fun install(ctx: Context, to: String?, progress: (Double) -> Unit): String {
        val up = up(to)
        if (found?.up != up) check(ctx, to)
        val f = found ?: return "none"
        if (f.up != up) return "none"
        val pm = ctx.packageManager
        if (!pm.canRequestPackageInstalls()) {
            ctx.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return "needs-permission"
        }
        val sums = text(f.sumsUrl).lines().map { it.trim().split(Regex("\\s+")) }
        val want = sums.firstOrNull { it.size >= 2 && it[1].trimStart('*') == f.apkName }?.get(0)
        if (want == null || !Regex("^[0-9a-f]{64}$").matches(want)) throw IOException("no checksum")

        val dir = File(ctx.cacheDir, "updates").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() }
        val file = File(dir, "update.apk")
        val md = MessageDigest.getInstance("SHA-256")
        val c = open(f.apkUrl)
        try {
            val total = c.contentLengthLong.takeIf { it > 0 } ?: f.size
            c.inputStream.use { inp -> file.outputStream().use { out ->
                val buf = ByteArray(256 * 1024); var got = 0L; var last = 0L
                while (true) {
                    val n = inp.read(buf); if (n < 0) break
                    out.write(buf, 0, n); md.update(buf, 0, n); got += n
                    if (System.currentTimeMillis() - last > 250 && total > 0) { last = System.currentTimeMillis(); progress(got.toDouble() / total) }
                }
            } }
        } finally { c.disconnect() }
        val sha = md.digest().joinToString("") { "%02x".format(it) }
        if (sha != want) { file.delete(); throw IOException("checksum mismatch") }

        // same package, same signing key, newer version
        val archive = pm.getPackageArchiveInfo(file.path, 0) ?: throw IOException("not an app")
        val mine = pm.getPackageInfo(ctx.packageName, 0)
        if (archive.packageName != ctx.packageName) throw IOException("other app")
        if (signerCerts(ctx, file.path) != signerCerts(ctx, null) || signerCerts(ctx, null).isEmpty()) throw IOException("signature mismatch")
        // a newer version; moving up to the global edition: the same one will do (Android takes it as an update)
        if (versionOf(archive) < versionOf(mine) || (!up && versionOf(archive) == versionOf(mine))) throw IOException("not newer")
        progress(1.0)

        val installer = pm.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(ctx.packageName) }
        val sid = installer.createSession(params)
        installer.openSession(sid).use { s ->
            file.inputStream().use { inp -> s.openWrite("base.apk", 0, file.length()).use { out -> inp.copyTo(out); s.fsync(out) } }
            val pi = PendingIntent.getBroadcast(ctx, 7, Intent(ACTION).setPackage(ctx.packageName),
                PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            s.commit(pi.intentSender)
        }
        file.delete()
        return "ok"
    }

    /** SHA-256 of the signing certificates of [apk], or of this installed app when null (Android 8 has no SigningInfo). */
    private fun signerCerts(ctx: Context, apk: String?): Set<String> {
        val pm = ctx.packageManager
        val hex = { b: ByteArray -> MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) } }
        return if (Build.VERSION.SDK_INT >= 28) {
            val info = if (apk != null) pm.getPackageArchiveInfo(apk, PackageManager.GET_SIGNING_CERTIFICATES)
                       else pm.getPackageInfo(ctx.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            info?.signingInfo?.apkContentsSigners?.map { hex(it.toByteArray()) }?.toSet() ?: emptySet()
        } else @Suppress("DEPRECATION") {
            val info = if (apk != null) pm.getPackageArchiveInfo(apk, PackageManager.GET_SIGNATURES)
                       else pm.getPackageInfo(ctx.packageName, PackageManager.GET_SIGNATURES)
            info?.signatures?.map { hex(it.toByteArray()) }?.toSet() ?: emptySet()
        }
    }

    @Suppress("DEPRECATION")
    private fun versionOf(p: android.content.pm.PackageInfo): Long = if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else p.versionCode.toLong()
}

/** Android's answer to the install session: it usually needs the user to confirm. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -1) == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION") val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
            ctx.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

}
