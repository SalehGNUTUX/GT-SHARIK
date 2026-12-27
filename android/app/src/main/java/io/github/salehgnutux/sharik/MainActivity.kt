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
import android.widget.Toast
import android.os.SystemClock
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
        // only what another app hands over: a hostile picker answering with a file:// path could name this app's own private files
        out.removeAll { it.scheme != "content" }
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
    // Android's own "pick a nearby device" sheet (pairing a phone over Bluetooth without leaving the app)
    private var senderCb: ((Intent?) -> Unit)? = null
    private val senderLauncher = registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { r ->
        val cb = senderCb; senderCb = null
        cb?.invoke(if (r.resultCode == RESULT_OK) r.data else null)
    }

    /**
     * Pair a phone over Bluetooth from inside the app: Android lists the devices around (no location permission
     * needed), the user picks one, both phones confirm the pairing number; done(mac, name) or done(null, why).
     */
    @android.annotation.SuppressLint("MissingPermission")
    fun btFind(done: (String?, String?) -> Unit) {
        if (Build.VERSION.SDK_INT >= 31 && !granted(Manifest.permission.BLUETOOTH_CONNECT))
            return askRuntime(arrayOf(Manifest.permission.BLUETOOTH_CONNECT)) { if (granted(Manifest.permission.BLUETOOTH_CONNECT)) btFind(done) else done(null, "denied") }
        val ad = BtNet.adapter(this) ?: return done(null, "none")
        if (!ad.isEnabled) return launch(Intent(android.bluetooth.BluetoothAdapter.ACTION_REQUEST_ENABLE)) { if (ad.isEnabled) btFind(done) else done(null, "off") }
        val cdm = getSystemService(android.companion.CompanionDeviceManager::class.java) ?: return done(null, "none")
        val req = android.companion.AssociationRequest.Builder()
            .addDeviceFilter(android.companion.BluetoothDeviceFilter.Builder().build()).setSingleDevice(false).build()
        val cb = object : android.companion.CompanionDeviceManager.Callback() {
            @Deprecated("Deprecated in Java")
            override fun onDeviceFound(sender: android.content.IntentSender) {
                senderCb?.invoke(null); senderCb = { data -> picked(data, cdm, done) }
                try { senderLauncher.launch(androidx.activity.result.IntentSenderRequest.Builder(sender).build()) } catch (e: Exception) { senderCb = null; done(null, "failed") }
            }
            override fun onFailure(error: CharSequence?) { done(null, "none") }
        }
        try { @Suppress("DEPRECATION") cdm.associate(req, cb, null) } catch (e: Exception) { done(null, "failed") }
    }

    @android.annotation.SuppressLint("MissingPermission")
    private fun picked(data: Intent?, cdm: android.companion.CompanionDeviceManager, done: (String?, String?) -> Unit) {
        if (data == null) return done(null, "cancelled")
        @Suppress("DEPRECATION")
        var dev = data.getParcelableExtra<android.os.Parcelable>(android.companion.CompanionDeviceManager.EXTRA_DEVICE) as? android.bluetooth.BluetoothDevice
        var assoc = -1
        if (Build.VERSION.SDK_INT >= 33) {
            val a = data.getParcelableExtra(android.companion.CompanionDeviceManager.EXTRA_ASSOCIATION, android.companion.AssociationInfo::class.java)
            if (a != null) { assoc = a.id; if (dev == null) a.deviceMacAddress?.toString()?.uppercase()?.let { m -> dev = BtNet.adapter(this)?.getRemoteDevice(m) } }
        }
        val d = dev ?: return done(null, "failed")
        val forget = { runCatching { if (Build.VERSION.SDK_INT >= 33 && assoc >= 0) cdm.disassociate(assoc) else @Suppress("DEPRECATION") cdm.disassociate(d.address) } }
        val finish = { ok: Boolean -> forget(); if (ok) done(d.address, d.name ?: d.address) else done(null, "failed") }
        if (d.bondState == android.bluetooth.BluetoothDevice.BOND_BONDED) return finish(true)
        // the pairing itself: both phones show the same number to confirm
        var over = false
        val rx = object : android.content.BroadcastReceiver() {
            override fun onReceive(c: android.content.Context, i: Intent) {
                @Suppress("DEPRECATION")
                val x = i.getParcelableExtra<android.os.Parcelable>(android.bluetooth.BluetoothDevice.EXTRA_DEVICE) as? android.bluetooth.BluetoothDevice
                if (x?.address != d.address || over) return
                val st = i.getIntExtra(android.bluetooth.BluetoothDevice.EXTRA_BOND_STATE, -1)
                if (st == android.bluetooth.BluetoothDevice.BOND_BONDED || st == android.bluetooth.BluetoothDevice.BOND_NONE) {
                    over = true; runCatching { unregisterReceiver(this) }; finish(st == android.bluetooth.BluetoothDevice.BOND_BONDED)
                }
            }
        }
        ContextCompat.registerReceiver(this, rx, android.content.IntentFilter(android.bluetooth.BluetoothDevice.ACTION_BOND_STATE_CHANGED), ContextCompat.RECEIVER_EXPORTED)
        if (!d.createBond()) { over = true; runCatching { unregisterReceiver(rx) }; finish(d.bondState == android.bluetooth.BluetoothDevice.BOND_BONDED) }
        else window.decorView.postDelayed({ if (!over) { over = true; runCatching { unregisterReceiver(rx) }; finish(d.bondState == android.bluetooth.BluetoothDevice.BOND_BONDED) } }, 90_000)
    }

    /** Make this phone findable by the other one for two minutes (Android asks the user). */
    fun btVisible(done: (Boolean) -> Unit) {
        if (Build.VERSION.SDK_INT >= 31 && !granted(Manifest.permission.BLUETOOTH_ADVERTISE))
            return askRuntime(arrayOf(Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT)) { if (granted(Manifest.permission.BLUETOOTH_ADVERTISE)) btVisible(done) else done(false) }
        launch(Intent(android.bluetooth.BluetoothAdapter.ACTION_REQUEST_DISCOVERABLE).putExtra(android.bluetooth.BluetoothAdapter.EXTRA_DISCOVERABLE_DURATION, 120)) { done(true) }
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
        applySecret()
        setContentView(Engine.attach(this))
        window.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.parseColor("#061330")))   // the logo only while it opens
        setCallMode(Engine.inCall)
        KeepAliveService.start(this)
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        // Android 8–9: received files go to Download/GT-SHARIK only with this permission (else to the app's own folder)
        if (Build.VERSION.SDK_INT < 29 && !granted(Manifest.permission.WRITE_EXTERNAL_STORAGE)) notifLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            // on the main page: the first press says so, a second one soon after leaves (messages keep arriving)
            private var askedAt = 0L
            private var hint: Toast? = null
            override fun handleOnBackPressed() { if (!hideFull()) Engine.back { say ->
                val now = SystemClock.elapsedRealtime()
                hint?.cancel(); hint = null
                when {
                    say == null -> askedAt = 0L
                    say.isEmpty() || (askedAt != 0L && now - askedAt < 2500) -> { askedAt = 0L; moveTaskToBack(true) }
                    else -> { askedAt = now; hint = Toast.makeText(this@MainActivity, say, Toast.LENGTH_SHORT).also { it.show() } }
                }
            } }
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
        if (i == null) return
        if (i.action == Intent.ACTION_VIEW) { sealedFrom(i); return }
        // only the app's own buttons (they carry this run's token): another app cannot answer a call or a game
        val mine = i.getStringExtra(Notifier.EXTRA_TOKEN) == Notifier.token(this)
        val action = i.getStringExtra(Notifier.EXTRA_CALL); val act = i.getStringExtra(Notifier.EXTRA_ACT)
        i.removeExtra(Notifier.EXTRA_CALL); i.removeExtra(Notifier.EXTRA_ACT); i.removeExtra(Notifier.EXTRA_TOKEN)
        if (!mine) return
        if (action != null) Engine.callAction(action)
        if (act != null) Engine.act(act)
    }

    /**
     * 2.5.4: a sealed file (".sharik") opened from the file manager: only its header is read here (the format's name
     * and the message it belongs to); the page finds the message and shows the file after the lock. Nothing else of
     * the intent is used, and a file that is not one of ours is ignored.
     */
    private fun sealedFrom(i: Intent) {
        val uri = i.data ?: return
        i.data = null
        val head = ByteArray(82)
        val n = runCatching { contentResolver.openInputStream(uri)?.use { s -> var got = 0; while (got < head.size) { val r = s.read(head, got, head.size - got); if (r < 0) break; got += r }; got } ?: 0 }.getOrDefault(0)
        if (n < 18 || String(head, 0, 8, Charsets.ISO_8859_1) != "GTSHRK01" || head[8].toInt() != 1) return
        val len = head[9].toInt() and 0xff
        if (n < 10 + len) return
        val mid = String(head, 10, len, Charsets.ISO_8859_1)
        if (Regex("[0-9a-f]{24}").matches(mid)) Engine.act("file:$mid")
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
                val u = data?.data?.takeIf { it.scheme == "content" } ?: return@launch done(null, "")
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
            // 2.4.4: every permission Android asks in its own window, together in one (microphone, camera, notifications,
            // nearby devices); those it has already, or refused for good, are not asked again here
            "runtime" -> {
                val want = mutableListOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA)
                if (Build.VERSION.SDK_INT >= 33) want += Manifest.permission.POST_NOTIFICATIONS
                if (Build.VERSION.SDK_INT >= 31) { want += Manifest.permission.BLUETOOTH_CONNECT; want += Manifest.permission.BLUETOOTH_ADVERTISE }
                val missing = want.filter { !granted(it) }
                if (Manifest.permission.POST_NOTIFICATIONS in missing) getSharedPreferences("perm", MODE_PRIVATE).edit().putBoolean("notifAsked", true).apply()
                return if (missing.isEmpty()) done() else askRuntime(missing.toTypedArray(), done)
            }
            "bluetooth" -> {
                if (Build.VERSION.SDK_INT >= 31 && !granted(Manifest.permission.BLUETOOTH_CONNECT)) return askRuntime(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), done)
                @Suppress("MissingPermission")
                if (!BtNet.usable(this)) return launch(Intent(android.bluetooth.BluetoothAdapter.ACTION_REQUEST_ENABLE)) { after() }
                return launch(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) { after() }      // to pair a phone
            }
            "notifications" -> if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS) &&
                    !getSharedPreferences("perm", MODE_PRIVATE).getBoolean("notifAsked", false)) {
                getSharedPreferences("perm", MODE_PRIVATE).edit().putBoolean("notifAsked", true).apply()
                return askRuntime(arrayOf(Manifest.permission.POST_NOTIFICATIONS), done)
            }
            // 2.4.6: the phone's photos and videos, for the camera panel; asked when the person opens it
            "photos" -> {
                val missing = Gallery.perms().filter { !granted(it) }
                return if (missing.isEmpty() || Gallery.access(this) == "all") done() else askRuntime(missing.toTypedArray(), done)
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
            // 2.5.4: a muted channel: straight to its own page, where "alert" is chosen again
            "chans" -> Notifier.quietChannel(this)?.let { Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName).putExtra(Settings.EXTRA_CHANNEL_ID, it) }
            "overlay" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkg)
            "appInfo" -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)
            else -> null
        } ?: return done()
        launch(i) { done() }
    }

    // a video enlarged (2.4.1): the WebView hands its full-screen view over; it covers everything, the bars step aside,
    // and the phone may turn on its side; Back, or the video's own button, brings the app back as it was
    private var full: android.view.View? = null
    private var fullDone: WebChromeClient.CustomViewCallback? = null
    private var fullOrient = 0
    fun showFull(v: android.view.View, cb: WebChromeClient.CustomViewCallback) {
        if (full != null) { cb.onCustomViewHidden(); return }
        full = v; fullDone = cb; fullOrient = requestedOrientation
        (window.decorView as android.view.ViewGroup).addView(v, android.view.ViewGroup.LayoutParams(-1, -1))
        v.setBackgroundColor(Color.BLACK)
        fullScreen(true)
        requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER
    }
    fun hideFull(): Boolean {
        val v = full ?: return false
        full = null
        (window.decorView as android.view.ViewGroup).removeView(v)
        fullScreen(false)
        requestedOrientation = fullOrient
        fullDone?.let { fullDone = null; runCatching { it.onCustomViewHidden() } }
        return true
    }

    /** A game with the phone on its side: the status and navigation bars step aside, and the edge by the camera is used too. */
    fun fullScreen(on: Boolean) {
        val c = androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
        val bars = androidx.core.view.WindowInsetsCompat.Type.systemBars()
        if (on) { c.systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; c.hide(bars) } else c.show(bars)
        if (Build.VERSION.SDK_INT >= 28) window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = if (on) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
        }
    }

    fun share(i: Intent) {
        runCatching { startActivity(Intent.createChooser(i, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }
    }

    /** The app's lock is on (Settings, privacy): the phone keeps no picture of the open app in its list of recent apps. */
    private fun secret() = getSharedPreferences("sharik", MODE_PRIVATE).getBoolean("secret", false)
    /** 2.5.6: "no screenshots" (Settings, privacy): no screenshot, no screen recording, no picture among the recent apps, ever. */
    private fun noShots() = getSharedPreferences("sharik", MODE_PRIVATE).getBoolean("noshots", false)
    fun applySecret() {
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!secret() && !noShots())
        val f = android.view.WindowManager.LayoutParams.FLAG_SECURE
        if (noShots()) window.addFlags(f) else if (Build.VERSION.SDK_INT >= 33 || Engine.foreground) window.clearFlags(f)
    }
    /** Before Android 13 there is only "no pictures at all": on while the app is not in front, so the user can still take their own. */
    private fun hidePicture(on: Boolean) {
        val f = android.view.WindowManager.LayoutParams.FLAG_SECURE
        if (noShots()) { window.addFlags(f); return }
        if (Build.VERSION.SDK_INT >= 33) return
        if (on && secret()) window.addFlags(f) else window.clearFlags(f)
    }

    override fun onResume() { super.onResume(); hidePicture(false); Engine.foreground = true; Notifier.clear(this); Popup.hide(null) }
    // the app out of sight / back: a game in play tells the other player
    override fun onPause() { super.onPause(); hidePicture(true); Engine.foreground = false }
    // out of sight: the 1-pixel window keeps the app from being frozen (only with the user's "over other apps" permission)
    override fun onStart() { super.onStart(); Wake.uiShown = true; Wake.keepVisible(this, false); Engine.seen(true) }
    override fun onStop() { super.onStop(); Wake.uiShown = false; Wake.ensureVisible(this); Engine.seen(false) }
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

    /** 2.4.6: the app's folder itself (Download/GT-SHARIK) in the phone's files app; its Downloads list where none can. */
    fun showFolder() {
        val doc = android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + android.os.Environment.DIRECTORY_DOWNLOADS + "/" + Downloads.FOLDER)
        // Android 10+ shows Download/ through its Downloads provider, which names a folder by its path ("raw:")
        val dl = android.provider.DocumentsContract.buildDocumentUri("com.android.providers.downloads.documents",
            "raw:" + java.io.File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), Downloads.FOLDER).path)
        val dir = android.provider.DocumentsContract.Document.MIME_TYPE_DIR
        // no read grant: the folder is not this app's to give (Android refuses the whole request); the files app reads it itself
        val tries = listOf(
            Intent(Intent.ACTION_VIEW).setDataAndType(doc, dir),
            Intent(Intent.ACTION_VIEW).setDataAndType(dl, dir),
            Intent("android.provider.action.BROWSE").setDataAndType(doc, dir),
            Intent(Intent.ACTION_VIEW).setDataAndType(doc, "resource/folder"))
        for (i in tries) {
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val r = runCatching { startActivity(i) }                   // none for it: ActivityNotFoundException, the next way
            android.util.Log.i("Sharik", "folder: ${i.action} ${i.type} -> " + (r.exceptionOrNull()?.javaClass?.simpleName ?: "started"))
            if (r.isSuccess) return
        }
        showDownloads()
    }

    /** Android's own way: the app set for this kind of file, or its list to choose from (once or always) when several can. */
    fun openUri(uri: Uri, as_: String? = null): Boolean {
        val type = as_ ?: contentResolver.getType(uri) ?: "application/octet-stream"
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return try { startActivity(i); true } catch (e: android.content.ActivityNotFoundException) {
            try { startActivity(Intent.createChooser(i, null)); true } catch (e2: Exception) { false }
        } catch (e: Exception) { false }
    }
}
