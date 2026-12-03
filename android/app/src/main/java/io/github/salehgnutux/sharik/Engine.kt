package io.github.salehgnutux.sharik

import android.annotation.SuppressLint
import android.app.Application
import android.content.Context
import android.content.MutableContextWrapper
import android.media.AudioManager
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors

/**
 * Holds the one WebView that runs the shared interface (app/), for the whole life of the process. The activity only
 * shows it; the foreground service keeps the process alive, so messages and calls still arrive when the screen is
 * off or the app is in the background.
 *
 * Bridge: the page talks to [onMessage] through an origin-restricted WebMessageListener ("SharikAndroid"), which only
 * our own page (https://appassets.androidplatform.net) can reach. The page itself has no other way out: every request
 * to any other address is refused, and navigation away is blocked.
 */
@SuppressLint("StaticFieldLeak")
object Engine {
    const val DOMAIN = "appassets.androidplatform.net"
    const val ORIGIN = "https://$DOMAIN"
    const val START = "$ORIGIN/app/index.html"
    private const val TAG = "Sharik"

    private lateinit var app: Application
    private lateinit var wrapper: MutableContextWrapper
    var web: WebView? = null; private set
    var activity: MainActivity? = null; private set
    @Volatile var foreground = false

    private val main = Handler(Looper.getMainLooper())
    private var proxy: JavaScriptReplyProxy? = null
    private val io = Executors.newCachedThreadPool()
    private val fileIo = Executors.newSingleThreadExecutor()
    private lateinit var net: LanNet
    private lateinit var downloads: Downloads
    private var multicast: WifiManager.MulticastLock? = null

    fun supported() = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)

    @SuppressLint("SetJavaScriptEnabled")
    fun ensure(a: Application): WebView {
        web?.let { return it }
        app = a
        net = LanNet { ev -> main.post { proxy?.postMessage(ev.toString()) } }
        downloads = Downloads(a)
        wrapper = MutableContextWrapper(a)
        val w = WebView(wrapper)
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = true                 // the file picker hands the page content:// files
            mediaPlaybackRequiresUserGesture = false  // ringing and the other side's voice play by themselves
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            setGeolocationEnabled(false)
            textZoom = 100
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SAFE_BROWSING_ENABLE)) WebSettingsCompat.setSafeBrowsingEnabled(w.settings, false)
        val loader = WebViewAssetLoader.Builder().setDomain(DOMAIN).addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(a)).build()
        w.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? {
                if (req.url.scheme == "https" && req.url.host == DOMAIN) return loader.shouldInterceptRequest(req.url)
                return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean = req.url.host != DOMAIN
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(req: PermissionRequest) {
                main.post {
                    val act = activity
                    if (req.origin.host != DOMAIN || act == null) req.deny() else act.askMedia(req)
                }
            }
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                val act = activity ?: run { cb.onReceiveValue(null); return true }
                act.chooseFiles(cb, p)
                return true
            }
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                if (BuildConfig.DEBUG) Log.d(TAG, "${m.messageLevel()}: ${m.message()} (${m.sourceId()}:${m.lineNumber()})")
                return true
            }
        }
        WebViewCompat.addWebMessageListener(w, "SharikAndroid", setOf(ORIGIN)) { _, message, origin, isMainFrame, reply ->
            if (isMainFrame && origin.toString().trimEnd('/') == ORIGIN) onMessage(message, reply)
        }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        w.loadUrl(START)
        web = w
        return w
    }

    fun attach(act: MainActivity): WebView {
        val w = ensure(act.application)
        activity = act
        wrapper.baseContext = act
        (w.parent as? ViewGroup)?.removeView(w)
        return w
    }

    fun detach(act: MainActivity) {
        if (activity !== act) return
        activity = null
        wrapper.baseContext = app
        (web?.parent as? ViewGroup)?.removeView(web)
    }

    /** The phone's Back key: the page closes a dialog or the open chat first; otherwise the app goes to the background. */
    fun back(done: (Boolean) -> Unit) {
        val w = web ?: return done(false)
        w.evaluateJavascript("(window.__sharikBack ? window.__sharikBack() : false)") { r -> done(r == "true") }
    }

    fun shutdown() {
        runCatching { net.stop() }
        multicast?.let { if (it.isHeld) it.release() }
        web?.destroy(); web = null
    }

    // ------------------------------------------------------------------ bridge

    private fun onMessage(message: WebMessageCompat, reply: JavaScriptReplyProxy) {
        proxy = reply
        val m = runCatching { JSONObject(message.data ?: return) }.getOrNull() ?: return
        val c = m.optString("c"); val id = m.optInt("id", 0); val a = m.optJSONArray("a") ?: JSONArray()
        try {
            when (c) {
                "info" -> answer(id, info())
                "listen" -> io.execute { call(id) { net.listen(a.optInt(0, LanNet.PORT)) } }
                "connect" -> io.execute { call(id) { net.connect(a.getString(0), a.getInt(1)) } }
                "write" -> net.write(a.getInt(0), Base64.decode(a.getString(1), Base64.NO_WRAP))
                "drain" -> net.drain(a.getInt(0)) { answer(id, null) }
                "close" -> net.close(a.getInt(0))
                "addresses" -> answer(id, JSONArray(net.addresses()))
                "discStart" -> {
                    holdMulticast()
                    val info = a.getJSONObject(0)
                    io.execute { call(id) { net.startDiscovery(info); null } }
                }
                "discUpdate" -> net.updateInfo(a.getJSONObject(0))
                "fopen" -> fileIo.execute { call(id) { downloads.open(a.getString(0), a.getLong(1)) } }
                "fwrite" -> fileIo.execute { call(id) { downloads.write(a.getInt(0), Base64.decode(a.getString(1), Base64.NO_WRAP)); true } }
                "fcommit" -> fileIo.execute { call(id) { downloads.commit(a.getInt(0)) } }
                "fabort" -> fileIo.execute { call(id) { downloads.abort(a.getInt(0)); null } }
                "fshow" -> { activity?.showDownloads(); answer(id, null) }
                "fopenfile" -> answer(id, openReceived(a.optString(0)))
                "attention" -> if (!foreground) Notifier.show(app, a.optString(0), a.optString(1), a.optString(2) == "call")
                "focus" -> {}
                "callAudio" -> callAudio(a.optBoolean(0), a.optBoolean(1))
                "updCheck" -> io.execute { call(id) { Updater.check(app) } }
                "updInstall" -> io.execute { call(id) { Updater.install(app) { p -> main.post { proxy?.postMessage(JSONObject().put("ev", "updProgress").put("p", p).toString()) } } } }
                else -> if (id > 0) fail(id, "unknown")
            }
        } catch (e: Exception) { if (id > 0) fail(id, e.message ?: "error") }
    }

    private fun call(id: Int, f: () -> Any?) {
        try { answer(id, f()) } catch (e: Exception) { fail(id, e.message ?: "error") }
    }
    private fun answer(id: Int, v: Any?) {
        if (id <= 0) return
        val o = JSONObject().put("r", id).put("v", v ?: JSONObject.NULL)
        main.post { proxy?.postMessage(o.toString()) }
    }
    private fun fail(id: Int, msg: String) {
        val o = JSONObject().put("r", id).put("e", msg)
        main.post { proxy?.postMessage(o.toString()) }
    }

    private fun info(): JSONObject {
        val dev = runCatching { Settings.Global.getString(app.contentResolver, "device_name") }.getOrNull()
        return JSONObject().put("version", BuildConfig.VERSION_NAME).put("platform", "android")
            .put("host", Build.MODEL).put("user", dev ?: Build.MODEL).put("profile", "")
            .put("downloads", "Download/${Downloads.FOLDER}").put("debug", BuildConfig.DEBUG)
    }

    private fun holdMulticast() {
        if (multicast != null) return
        val wm = app.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        multicast = wm.createMulticastLock("sharik-discovery").apply { setReferenceCounted(false); acquire() }
    }

    private fun openReceived(uri: String): String {
        val name = downloads.nameOf(uri) ?: return "denied"
        val act = activity ?: return "denied"
        if (Downloads.RISKY.containsMatchIn(name)) { act.showDownloads(); return "shown" }
        return if (act.openUri(Uri.parse(uri))) "" else "failed"
    }

    private fun callAudio(active: Boolean, video: Boolean) {
        val am = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if (active) { am.mode = AudioManager.MODE_IN_COMMUNICATION; @Suppress("DEPRECATION") run { am.isSpeakerphoneOn = video } }
        else { am.mode = AudioManager.MODE_NORMAL; @Suppress("DEPRECATION") run { am.isSpeakerphoneOn = false } }
    }
}
