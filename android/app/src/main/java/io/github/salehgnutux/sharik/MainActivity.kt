package io.github.salehgnutux.sharik

import android.Manifest
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.provider.OpenableColumns
import android.provider.Settings
import android.media.RingtoneManager
import java.io.File
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat

class MainActivity : ComponentActivity() {
    companion object { const val MAX_TONE = 8L * 1024 * 1024 }

    private var pendingPerm: PermissionRequest? = null
    private val permLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val req = pendingPerm ?: return@registerForActivityResult
        pendingPerm = null
        grantFor(req)
    }
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private val fileLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val cb = fileCb; fileCb = null
        cb?.onReceiveValue(pickedUris(r.resultCode, r.data))
    }

    /** FileChooserParams.parseResult reads only getData(): several picked files come in the ClipData. */
    private fun pickedUris(code: Int, data: Intent?): Array<Uri>? {
        if (code != RESULT_OK || data == null) return null
        val out = ArrayList<Uri>()
        data.clipData?.let { c -> for (i in 0 until c.itemCount) c.getItemAt(i).uri?.let { out.add(it) } }
        if (out.isEmpty()) data.data?.let { out.add(it) }
        return if (out.isEmpty()) null else out.toTypedArray()
    }
    private val notifLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }
    // Bluetooth and location for staying awake (Stay.kt, BtNet.kt): asked only when the user taps "Allow"
    private var runtimeDone: (() -> Unit)? = null
    private val runtimeLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
        val done = runtimeDone; runtimeDone = null
        KeepAliveService.start(this)
        // refused for good earlier: Android no longer asks, so its page for the app opens instead
        val p = r.keys.firstOrNull()
        if (p != null && r.values.none { it } && !shouldShowRequestPermissionRationale(p)) launch(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) { done?.invoke() }
        else done?.invoke()
    }
    private fun askRuntime(perms: Array<String>, done: () -> Unit) {
        runtimeDone?.invoke(); runtimeDone = done
        try { runtimeLauncher.launch(perms) } catch (e: Exception) { runtimeDone = null; done() }
    }
    // ringtone pickers and Android's settings pages: one at a time, the answer goes back to the page
    private var resultCb: ((Intent?) -> Unit)? = null
    private val resultLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val cb = resultCb; resultCb = null
        cb?.invoke(if (r.resultCode == RESULT_OK) r.data else null)
    }
    private fun launch(i: Intent, cb: (Intent?) -> Unit) {
        resultCb?.invoke(null); resultCb = cb
        try { resultLauncher.launch(i) } catch (e: Exception) { resultCb = null; cb(null) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.parseColor("#04102a")
        window.navigationBarColor = Color.parseColor("#061330")
        if (!Engine.supported()) {
            setContentView(TextView(this).apply { text = getString(R.string.webview_too_old); setPadding(48, 96, 48, 48); textSize = 18f })
            return
        }
        setContentView(Engine.attach(this))
        setCallMode(Engine.inCall)
        KeepAliveService.start(this)
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        // Android 8–9: received files go to Download/GT-SHARIK only with this permission (else to the app's own folder)
        if (Build.VERSION.SDK_INT < 29 && !granted(Manifest.permission.WRITE_EXTERNAL_STORAGE)) notifLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { Engine.back { handled -> if (!handled) moveTaskToBack(true) } }
        })
        callFrom(intent)
        if (savedInstanceState == null && ShareIn.take(this, intent)) Engine.shareArrived()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent); setIntent(intent); callFrom(intent)
        if (ShareIn.take(this, intent)) Engine.shareArrived()
    }

    /** "Answer" / "Answer with camera" pressed in the call notification. */
    private fun callFrom(i: Intent?) {
        val action = i?.getStringExtra(Notifier.EXTRA_CALL) ?: return
        i.removeExtra(Notifier.EXTRA_CALL)
        Engine.callAction(action)
    }

    /**
     * Over the lock screen only while a call rings or is in progress: at any other time the phone's lock
     * protects the conversations as usual.
     */
    fun setCallMode(on: Boolean) {
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(on); setTurnScreenOn(on) }
        else @Suppress("DEPRECATION") {
            val f = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            if (on) window.addFlags(f) else window.clearFlags(f)
        }
    }

    /** A ringtone from the phone's own list ("system") or any sound file ("file", copied into the app). */
    fun pickTone(kind: String, from: String, done: (String?, String) -> Unit) {
        val call = kind == "call"
        if (from == "system") {
            val type = if (call) RingtoneManager.TYPE_RINGTONE else RingtoneManager.TYPE_NOTIFICATION
            val i = Intent(RingtoneManager.ACTION_RINGTONE_PICKER)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, type)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
                .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
            launch(i) { data ->
                @Suppress("DEPRECATION") val u = data?.getParcelableExtra<Uri>(RingtoneManager.EXTRA_RINGTONE_PICKED_URI)
                if (u == null) done(null, "") else {
                    val name = runCatching { RingtoneManager.getRingtone(this, u)?.getTitle(this) }.getOrNull() ?: "♪"
                    done(u.toString(), name.take(60))
                }
            }
        } else {
            val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
            launch(i) { data ->
                val u = data?.data ?: return@launch done(null, "")
                // a copy in the app's private folder: still rings if the file is moved, and no lasting access to the user's files
                Thread {
                    val r = runCatching {
                        var name = "♪"; var size = -1L
                        contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                            if (c.moveToFirst()) { name = c.getString(0) ?: name; if (!c.isNull(1)) size = c.getLong(1) }
                        }
                        val type = contentResolver.getType(u) ?: ""
                        require(type.startsWith("audio/") || type == "application/ogg") { "not audio" }
                        require(size in 0..MAX_TONE) { "too big" }
                        val dest = File(filesDir, "tone-$kind")
                        contentResolver.openInputStream(u)!!.use { inp -> dest.outputStream().use { out ->
                            val buf = ByteArray(65536); var total = 0L
                            while (true) { val n = inp.read(buf); if (n < 0) break; total += n; require(total <= MAX_TONE) { "too big" }; out.write(buf, 0, n) }
                        } }
                        "file:" + dest.path to name.take(60)
                    }.getOrNull()
                    runOnUiThread { if (r == null) done(null, "") else done(r.first, r.second) }
                }.start()
            }
        }
    }

    /** Opens Android's own page for one background permission; [done] when the user comes back. */
    fun askBackground(what: String, done: () -> Unit) {
        val pkg = Uri.parse("package:$packageName")
        val after: () -> Unit = { KeepAliveService.start(this); done() }
        when (what) {
            "bluetooth" -> {
                if (Build.VERSION.SDK_INT >= 31 && !granted(Manifest.permission.BLUETOOTH_CONNECT)) return askRuntime(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), done)
                @Suppress("MissingPermission")
                if (!BtNet.usable(this)) return launch(Intent(android.bluetooth.BluetoothAdapter.ACTION_REQUEST_ENABLE)) { after() }
                return launch(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) { after() }      // to pair a phone
            }
            "location" -> {
                if (!granted(Manifest.permission.ACCESS_COARSE_LOCATION)) return askRuntime(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION), done)
                return launch(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)) { after() }
            }
        }
        val i = when (what) {
            "battery" -> @Suppress("BatteryLife") Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkg)
            "fullScreen" -> if (Build.VERSION.SDK_INT >= 34) Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, pkg) else null
            "notifications" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
            "overlay" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkg)
            "appInfo" -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)
            else -> null
        } ?: return done()
        launch(i) { done() }
    }

    fun share(i: Intent) {
        runCatching { startActivity(Intent.createChooser(i, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }
    }

    override fun onResume() { super.onResume(); Engine.foreground = true; Notifier.clear(this) }
    override fun onPause() { super.onPause(); Engine.foreground = false }
    // out of sight: the 1-pixel window keeps the app from being frozen (only with the user's "over other apps" permission)
    override fun onStart() { super.onStart(); Wake.uiShown = true; Wake.keepVisible(this, false) }
    override fun onStop() { super.onStop(); Wake.uiShown = false; Wake.ensureVisible(this) }
    override fun onDestroy() { Engine.detach(this); super.onDestroy() }

    private fun granted(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED

    private fun permsFor(res: String) = when (res) {
        PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA
        PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO
        else -> null
    }

    /** Camera / microphone for our own page only, after Android's own permission question. */
    fun askMedia(req: PermissionRequest) {
        val missing = req.resources.mapNotNull { permsFor(it) }.filter { !granted(it) }
        if (missing.isEmpty()) grantFor(req) else { pendingPerm?.deny(); pendingPerm = req; permLauncher.launch(missing.toTypedArray()) }
    }

    private fun grantFor(req: PermissionRequest) {
        val ok = req.resources.filter { r -> permsFor(r)?.let { granted(it) } ?: false }
        if (ok.isEmpty()) req.deny() else req.grant(ok.toTypedArray())
    }

    fun chooseFiles(cb: ValueCallback<Array<Uri>>, p: WebChromeClient.FileChooserParams) {
        fileCb?.onReceiveValue(null)
        fileCb = cb
        val i = p.createIntent()
        if (p.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        // an empty accept list gives a picker some phones refuse to open with several files: any type
        if (i.type.isNullOrEmpty() || i.type == "*/*") i.type = "*/*"
        try { fileLauncher.launch(i) } catch (e: ActivityNotFoundException) { fileCb = null; cb.onReceiveValue(null) }
    }

    fun showDownloads() {
        runCatching { startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    fun openUri(uri: Uri): Boolean {
        val type = contentResolver.getType(uri) ?: "application/octet-stream"
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return try { startActivity(Intent.createChooser(i, null)); true } catch (e: Exception) { false }
    }
}
