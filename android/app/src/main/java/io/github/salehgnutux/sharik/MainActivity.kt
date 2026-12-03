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
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat

class MainActivity : ComponentActivity() {

    private var pendingPerm: PermissionRequest? = null
    private val permLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val req = pendingPerm ?: return@registerForActivityResult
        pendingPerm = null
        grantFor(req)
    }
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private val fileLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val cb = fileCb; fileCb = null
        cb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
    }
    private val notifLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.parseColor("#04102a")
        window.navigationBarColor = Color.parseColor("#061330")
        if (!Engine.supported()) {
            setContentView(TextView(this).apply { text = getString(R.string.webview_too_old); setPadding(48, 96, 48, 48); textSize = 18f })
            return
        }
        setContentView(Engine.attach(this))
        KeepAliveService.start(this)
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { Engine.back { handled -> if (!handled) moveTaskToBack(true) } }
        })
    }

    override fun onResume() { super.onResume(); Engine.foreground = true; Notifier.clear(this) }
    override fun onPause() { super.onPause(); Engine.foreground = false }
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
