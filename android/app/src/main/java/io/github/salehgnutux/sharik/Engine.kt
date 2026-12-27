package io.github.salehgnutux.sharik

import android.annotation.SuppressLint
import android.app.Application
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.MutableContextWrapper
import android.media.AudioManager
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Base64
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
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
import kotlin.concurrent.thread

/**
 * A WebView that is never told it is out of sight. Chromium slows the timers of a hidden page down, and after about five
 * minutes freezes it whole: the service still ran, but no message, call or notification was handled until the app was
 * opened again. Nothing is drawn meanwhile (a window that is not shown is not drawn); the page learns whether it is
 * really on screen from Engine.seen.
 */
private class LiveWebView(c: Context) : WebView(c) {
    override fun onWindowVisibilityChanged(visibility: Int) { super.onWindowVisibilityChanged(android.view.View.VISIBLE) }
}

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
    private val OPEN_HOSTS = setOf("salehgnutux.github.io", "github.com", "codeberg.org", "gnutux.codeberg.page",
        "wpapool.com", "www.wepf.org")      // the official billiards rules, linked under a foul
    @Volatile var foreground = false

    private val main = Handler(Looper.getMainLooper())
    private var proxy: JavaScriptReplyProxy? = null
    private val io = Executors.newCachedThreadPool()
    private val fileIo = Executors.newSingleThreadExecutor()
    private lateinit var net: LanNet
    private var bt: BtNet? = null
    private lateinit var downloads: Downloads
    private var multicast: WifiManager.MulticastLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var cpuLock: PowerManager.WakeLock? = null
    private var proximity: PowerManager.WakeLock? = null
    /** with the screen off: the CPU stays available so the page keeps its connections (a setting, on by default) */
    private var awakeLock: PowerManager.WakeLock? = null
    private const val TICK_MS = 5000L
    private const val EVENT_HOLD_MS = 5000L
    /** ticks in a row the page left without an answer before it is made again (two minutes of running time) */
    private const val DEAD_TICKS = 24
    private var unanswered = 0
    /** The phone wakes the page every few seconds: with the screen off the page's own timers are slowed to once a minute or less. */
    private val tick = object : Runnable {
        override fun run() {
            val w = web
            if (w != null) {
                unanswered++
                w.evaluateJavascript("(window.__sharikTick ? window.__sharikTick() : 0)") { r -> unanswered = 0; if (r == "1" && screenOffAt > 0) jsBeats++ }
                // the page's own process stuck or frozen (it is a separate one) while this one runs: a new page
                if (unanswered >= DEAD_TICKS && !foreground && !inCall) { Log.w(TAG, "page not answering: restarted"); unanswered = 0; noteFreeze(DEAD_TICKS * TICK_MS); restartPage(); return }       // a new page has its own tick
            }
            main.postDelayed(this, TICK_MS)
        }
    }

    // ---- with the screen off: how much did Sharik really run? (shown in "Run in the background")
    // Some phones (Realme, Oppo, Xiaomi…) freeze apps after the screen goes off whatever the app asks; this measures it.
    @Volatile private var screenOffAt = 0L
    @Volatile private var nativeBeats = 0
    @Volatile private var jsBeats = 0
    private val screen = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            when (i.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    screenOffAt = System.currentTimeMillis(); nativeBeats = 0; jsBeats = 0
                    holdWifi(); holdMulticast(); if (awakeWanted()) setAwake(true)       // taken again: some phones drop them
                }
                Intent.ACTION_SCREEN_ON -> {
                    val off = screenOffAt; screenOffAt = 0
                    if (off == 0L) return
                    val secs = (System.currentTimeMillis() - off) / 1000
                    if (secs < 60) return
                    val expect = (secs / (TICK_MS / 1000)).coerceAtLeast(1)
                    val d = JSONObject().put("at", System.currentTimeMillis()).put("mins", secs / 60)
                        .put("native", (100 * nativeBeats / expect).coerceAtMost(100)).put("page", (100 * jsBeats / expect).coerceAtMost(100))
                    prefs().edit().putString("diag", d.toString()).apply()
                }
            }
        }
    }
    private val beat = Thread({
        var last = android.os.SystemClock.elapsedRealtime()
        while (true) {
            try { Thread.sleep(TICK_MS) } catch (e: InterruptedException) { break }
            if (screenOffAt > 0) nativeBeats++
            // a beat that comes far too late: the system froze Sharik (or put the processor to sleep) meanwhile
            val now = android.os.SystemClock.elapsedRealtime(); val gap = now - last; last = now
            if (gap > TICK_MS * 4) { noteFreeze(gap); pulse() }       // thawed: catch up at once
        }
    }, "sharik-beat").apply { isDaemon = true }
    private fun noteFreeze(gap: Long) {
        val p = prefs(); val o = runCatching { JSONObject(p.getString("freeze", "{}")!!) }.getOrDefault(JSONObject())
        val day = System.currentTimeMillis() - 24 * 3600_000L
        if (o.optLong("since") < day) { o.put("since", System.currentTimeMillis()); o.put("n", 0); o.put("max", 0) }
        o.put("n", o.optInt("n") + 1).put("max", maxOf(o.optLong("max"), gap / 1000)).put("last", System.currentTimeMillis()).put("lastSecs", gap / 1000)
            .put("screenOff", screenOffAt > 0)
        p.edit().putString("freeze", o.toString()).apply()
    }
    /** Frozen by the phone in the last day, whatever keeps it awake now: Stay.kt then adds the silent sound too. */
    fun frozenLately(c: Context): Boolean = runCatching {
        val o = JSONObject(c.getSharedPreferences("sharik", Context.MODE_PRIVATE).getString("freeze", "{}")!!)
        o.optInt("n") > 0 && System.currentTimeMillis() - o.optLong("last") < 24 * 3600_000L
    }.getOrDefault(false)
    fun freezes(): JSONObject? = prefs().getString("freeze", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    private fun has(p: String) = app.checkSelfPermission(p) == android.content.pm.PackageManager.PERMISSION_GRANTED
    fun diag(): JSONObject? = prefs().getString("diag", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    lateinit var ringer: Ringer; private set
    /** a call is ringing or in progress: only then may the app show over the lock screen */
    @Volatile var inCall = false; private set

    fun alive() = web != null

    /** Woken by the minute alarm (or after a freeze): locks back, "here I am" on the network, reconnect now. */
    fun pulse() {
        main.post {
            if (web == null) return@post
            holdWifi(); holdMulticast(); if (awakeWanted()) setAwake(true)
            runCatching { net.nudge() }
            web?.evaluateJavascript("(window.__sharikTick ? window.__sharikTick() : 0)", null)
        }
    }

    fun supported() = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)

    @SuppressLint("SetJavaScriptEnabled")
    fun ensure(a: Application): WebView {
        web?.let { return it }
        app = a
        net = LanNet { ev ->
            // something arrived (or a device called): the processor stays up until the page has handled it,
            // even with "stay connected with the screen off" switched off (GT-BMS's short holds)
            if (ev.optString("ev") != "peer") Wake.hold(a, EVENT_HOLD_MS)
            main.post { proxy?.postMessage(ev.toString()) }
        }
        bt = BtNet(a, net)
        net.iroh = IrohProvider.create(a, net)
        net.irohOld = IrohProvider.create(a, net)
        netWatch = NetWatch(a, { netChanged() }, { netMinute() }).also { it.start() }
        downloads = Downloads(a)
        ringer = Ringer(a)
        holdWifi()
        wrapper = MutableContextWrapper(a)
        val w = LiveWebView(wrapper)
        w.setBackgroundColor(android.graphics.Color.parseColor("#061330"))   // the app's colour before the page is drawn, never a black or white flash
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
            override fun onPageStarted(view: WebView, url: String?, icon: android.graphics.Bitmap?) { endCallAudio() }
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? {
                if (req.url.scheme == "https" && req.url.host == DOMAIN && req.url.path?.startsWith("/share/") == true) return ShareIn.serve(app, req.url)
                if (req.url.scheme == "https" && req.url.host == DOMAIN && Regex("^/gallery/[0-9a-f]{32}(/thumb)?$").matches(req.url.path ?: "")) return Gallery.serve(app, req.url)
                if (req.url.scheme == "https" && req.url.host == DOMAIN && Regex("^/__media/[0-9a-f]{24}$").matches(req.url.path ?: "")) return downloads.serveMedia(req.url, req.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.value)
                if (req.url.scheme == "https" && req.url.host == DOMAIN) return loader.shouldInterceptRequest(req.url)
                return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
            /**
             * The page's process ended (killed by the system to free memory, or crashed). Without this, Android ends
             * the whole app with it, and on many phones nothing starts it again until the next alarm, if any.
             * The page is made again at once instead (at most once a minute; otherwise by the next alarm).
             */
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (view === web) main.post { restartPage() }
                return true
            }
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                if (req.url.host == DOMAIN) return false
                // only the project's own pages (the About page's buttons) and the billiards rules open, in the phone's browser; nothing else leaves
                val u = req.url
                if (u.scheme == "https" && u.host in OPEN_HOSTS && req.hasGesture())
                    runCatching { app.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                return true
            }
        }
        w.webChromeClient = object : WebChromeClient() {
            // 2.4.7: no grey frame with a play sign while a video (the camera, a clip) has no picture yet: clear instead
            override fun getDefaultVideoPoster(): android.graphics.Bitmap? = android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888)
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
            override fun onShowCustomView(v: android.view.View, cb: CustomViewCallback) { activity?.showFull(v, cb) ?: cb.onCustomViewHidden() }
            override fun onHideCustomView() { activity?.hideFull() }
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                if (BuildConfig.DEBUG) Log.d(TAG, "${m.messageLevel()}: ${m.message()} (${m.sourceId()}:${m.lineNumber()})")
                return true
            }
        }
        WebViewCompat.addWebMessageListener(w, "SharikAndroid", setOf(ORIGIN)) { _, message, origin, isMainFrame, reply ->
            if (isMainFrame && origin.toString().trimEnd('/') == ORIGIN) onMessage(message, reply)
        }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        // the page's process stays important even when nothing is on screen (else Android may slow or drop it)
        w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        w.loadUrl(START)
        web = w
        setAwake(awakeWanted())
        main.removeCallbacks(tick); main.postDelayed(tick, TICK_MS)
        holdMulticast()
        if (!screenWatched) screenWatched = runCatching { a.registerReceiver(screen, IntentFilter().apply { addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_SCREEN_ON) }) }.isSuccess
        if (!beat.isAlive) runCatching { beat.start() }
        return w
    }

    private var screenWatched = false
    private var lastRestart = 0L

    /** A new page after its process ended: the network and the sounds of the old one are closed first. */
    private fun restartPage() {
        val old = web ?: return
        val act = activity
        (old.parent as? ViewGroup)?.removeView(old)
        web = null; proxy = null
        main.removeCallbacks(tick)
        runCatching { old.destroy() }
        runCatching { ringer.stopAll() }
        runCatching { bt?.stop() }; bt = null
        netWatch?.stop(); netWatch = null; netWaits = false; netTurn++; lostFor = 0
        runCatching { net.stop() }
        endCallAudio()
        if (inCall) { inCall = false; Notifier.cancelCall(app); releaseLocks(); act?.setCallMode(false) }
        val now = android.os.SystemClock.elapsedRealtime()
        if (lastRestart != 0L && now - lastRestart < 60_000L) return       // again at once: left to the next alarm
        lastRestart = now
        ensure(app)
        if (act != null && !act.isFinishing && !act.isDestroyed) act.setContentView(attach(act))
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

    /** The Back key, one step back in the page. null = done there; else nothing is left to go back from, and this is what to say before leaving. */
    fun back(done: (String?) -> Unit) {
        val w = web ?: return done("")
        w.evaluateJavascript("(window.__sharikBack ? (window.__sharikBack() ? true : String(window.__sharikExitText())) : '')") { r ->
            done(if (r == "true") null else runCatching { org.json.JSONArray("[$r]").getString(0) }.getOrDefault("")) }
    }

    private val KINDS = setOf("call", "msg")

    /** Answer / decline pressed in the call notification. */
    @Suppress("DEPRECATION")
    private fun wakeScreen() {
        val pm = app.getSystemService(android.os.PowerManager::class.java)
        if (pm.isInteractive) return
        runCatching { pm.newWakeLock(android.os.PowerManager.SCREEN_BRIGHT_WAKE_LOCK or android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP, "sharik:invite").acquire(8_000) }
    }

    fun seen(on: Boolean) = main.post { web?.evaluateJavascript("(window.__sharikSeen ? window.__sharikSeen($on) : false)", null) }

    /** A pop-up's or notification's button for the page: game:accept | game:decline | open:<chat>. */
    fun act(a: String) {
        if (!(a == "game:accept" || a == "game:decline" || Regex("open:[0-9a-zA-Z:_-]{1,64}").matches(a) || Regex("file:[0-9a-f]{24}").matches(a))) return
        main.post {
            Notifier.cancelGame(app); Popup.hide(if (a.startsWith("game")) "game" else null)
            // 2.5.2: the page not up yet (the app opened by this very tap): kept, and taken by the page once it is ready
            val w = web
            if (w == null) pendingAct = a
            else w.evaluateJavascript("(window.__sharikAct ? window.__sharikAct(${JSONObject.quote(a)}) : false)") { r -> if (r != "true") pendingAct = a }
        }
    }
    @Volatile private var pendingAct: String? = null

    /** A reply written in a message notification (2.5.2): sent by the page; the notification then says so, or why not. */
    fun reply(ctx: Context, chat: String, text: String) {
        main.post {
            val w = web
            if (w == null) { Notifier.replied(ctx, chat, "⚠ " + ctx.getString(R.string.reply_failed)); return@post }
            w.evaluateJavascript("(window.__sharikReply ? window.__sharikReply(${JSONObject.quote(chat)}, ${JSONObject.quote(text)}) : '')") { r ->
                val said = runCatching { org.json.JSONTokener(r ?: "").nextValue() as? String }.getOrNull().orEmpty()
                Notifier.replied(ctx, chat, if (said.isNotEmpty()) said else "⚠ " + ctx.getString(R.string.reply_failed))
            }
        }
    }

    /** A pop-up's button pressed: what it does (the app is brought up for anything but "later" / "decline" / "close"). */
    private fun popupAct(kind: String, ref: String, b: String) {
        when {
            b == "close" -> {}
            kind == "call" && (b == "accept" || b == "acceptVideo") -> runCatching { app.startActivity(Notifier.appIntent(app, action = b)) }
            kind == "call" && b == "decline" -> callAction("decline")
            kind == "call" -> runCatching { app.startActivity(Notifier.appIntent(app)) }
            kind == "game" && b == "decline" -> act("game:decline")
            kind == "game" -> runCatching { app.startActivity(Notifier.appIntent(app, act = if (b == "accept") "game:accept" else null)) }
            else -> runCatching { app.startActivity(Notifier.appIntent(app, act = if (ref.isNotEmpty()) "open:$ref" else null)) }
        }
    }

    private fun buttons(o: JSONObject): List<Popup.Btn> {
        val a = o.optJSONArray("actions") ?: return emptyList()
        return (0 until minOf(a.length(), 3)).mapNotNull { i -> a.optJSONObject(i)?.let { Popup.Btn(it.optString("id").take(20), it.optString("label").take(30), it.optString("style")) } }
    }

    fun callAction(action: String) {
        if (action !in setOf("accept", "acceptVideo", "decline", "hangup", "mute")) return
        main.post {
            if (action != "mute" && action != "hangup") Notifier.cancelCall(app)
            web?.evaluateJavascript("(window.__sharikCall ? window.__sharikCall('$action') : false)", null)
        }
    }

    private fun prefs() = app.getSharedPreferences("sharik", Context.MODE_PRIVATE)
    fun awakeWanted() = prefs().getBoolean("awake", true)
    fun setAwake(on: Boolean) {
        prefs().edit().putBoolean("awake", on).apply()
        if (on) {
            if (awakeLock == null) awakeLock = app.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sharik:lan").apply { setReferenceCounted(false) }
            awakeLock?.let { if (!it.isHeld) it.acquire() }
        } else awakeLock?.let { if (it.isHeld) it.release() }
    }

    fun shutdown() {
        Wake.setRunning(app, false); Wake.cancel(app); Wake.keepVisible(app, false)
        main.removeCallbacks(tick)
        awakeLock?.let { if (it.isHeld) it.release() }
        runCatching { ringer.stopAll() }
        releaseLocks()
        netWatch?.stop(); netWatch = null
        main.post { route?.set(false, false) }
        wifiLock?.let { if (it.isHeld) it.release() }
        runCatching { bt?.stop() }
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
                // on a thread of its own: measuring the internet may take seconds, and must not hold the links
                "netState" -> { val probe = a.optBoolean(0); thread(isDaemon = true) { call(id) { NetState.read(app, net.lanIfaces(), probe) } } }
                "overlay" -> answer(id, net.overlayInfo())
                "setOverlay" -> answer(id, net.setOverlay(a.optBoolean(0)))
                "iroh" -> answer(id, net.irohInfo())
                "setIroh" -> { val on = a.optBoolean(0); io.execute { call(id) { net.setIroh(on) } } }
                "irohAllow" -> {
                    val keys = a.optJSONArray(0) ?: JSONArray()
                    val old = a.optJSONArray(2) ?: JSONArray()
                    net.irohAllow((0 until minOf(keys.length(), 2000)).map { keys.optString(it) }, a.optLong(1, 0L), (0 until minOf(old.length(), 2000)).map { old.optString(it) }); answer(id, null)
                }
                "irohRenew" -> io.execute { call(id) { net.irohRenew() } }
                "irohForget" -> io.execute { call(id) { net.irohForget() } }
                "irohDropOld" -> io.execute { call(id) { net.irohDropOld() } }
                "setAccount" -> { val s = a.optString(0); io.execute { call(id) { net.setAccount(if (Regex("^[a-z0-9]{1,12}$").matches(s)) s else "") } } }
                "btStatus" -> answer(id, BtNet.status(app))
                "btBonded" -> io.execute { call(id) { bt?.bonded() ?: JSONArray() } }
                "btFind" -> { val act = activity ?: return fail(id, "no window"); act.btFind { mac, why -> if (mac != null) answer(id, JSONObject().put("mac", mac).put("name", why ?: mac)) else answer(id, JSONObject().put("error", why ?: "failed")) } }
                "btVisible" -> { val act = activity ?: return fail(id, "no window"); act.btVisible { ok -> answer(id, ok) } }
                "btConnect" -> bt?.connect(a.getString(0)) { r, e -> if (r != null) answer(id, r) else fail(id, e ?: "failed") } ?: fail(id, "no bluetooth")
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
                "fshow" -> { activity?.showFolder(); answer(id, null) }
                "fopenfile" -> answer(id, openReceived(a.optString(0), a.optBoolean(1)))
                "fmedia" -> fileIo.execute { call(id) { downloads.media(a.optString(0)) } }
                "fread" -> fileIo.execute { call(id) { downloads.readSealed(a.optString(0), a.optLong(1), a.optInt(2))?.let { (b, size) ->
                    JSONObject().put("b", android.util.Base64.encodeToString(b, android.util.Base64.NO_WRAP)).put("size", size) } } }
                "fthumb" -> fileIo.execute { call(id) { downloads.thumb(a.optString(0)) } }
                // 2.4.6: the app's own player (the phone's decoders) for a file of the player's that the page cannot play
                "fplay" -> {
                    val url = a.optString(0); val act = activity
                    val ok = act != null && Regex("^/__media/[0-9a-f]{24}$").matches(url) && downloads.uriOf(url) != null
                    if (ok) runCatching { act!!.startActivity(android.content.Intent(act, PlayerActivity::class.java).putExtra(PlayerActivity.TOKEN, url.substringAfterLast('/')).putExtra(PlayerActivity.NAME, a.optString(1).take(200))) }
                    answer(id, ok)
                }
                // a sound at the ear (2.4.1): the sensor while one plays; the sound handed over; taken back
                "earWatch" -> main.post { answer(id, !Stay.inCall && ear().watch(a.optBoolean(0))) }
                "earPlay" -> fileIo.execute {
                    val src = a.optString(0); val at = a.optDouble(1, 0.0).coerceAtLeast(0.0); val rate = a.optDouble(2, 1.0).let { if (it.isFinite()) it.coerceIn(0.5, 2.0) else 1.0 }
                    val uri = if (src.startsWith("/__media/")) downloads.uriOf(src) else null
                    val bytes = if (uri == null && src.startsWith("b64:") && src.length < 48_000_000) runCatching { android.util.Base64.decode(src.substring(4), android.util.Base64.DEFAULT) }.getOrNull() else null
                    main.post { answer(id, !Stay.inCall && (uri != null || bytes != null) && ear().play(uri, bytes, at, rate)) }
                }
                "earStop" -> main.post { answer(id, earPlayer?.stop() ?: -1.0) }
                "attention" -> if (!foreground) Notifier.show(app, a.optString(0), a.optString(1))
                "popup" -> {
                    val o = a.optJSONObject(0) ?: JSONObject()
                    if (!foreground) {
                        val kind = o.optString("kind"); val ref = o.optString("ref").take(64)
                        val card = Popup.show(app, o, buttons(o)) { b -> popupAct(kind, ref, b) }
                        Notifier.popup(app, o, peek = !card)
                        // an invitation (it waits only a minute) lights a dark screen, as a call does: its alert is on the lock screen
                        if (kind == "game") wakeScreen()
                    }
                }
                "takeAct" -> { val p = pendingAct; pendingAct = null; answer(id, p ?: "") }
                "notifClear" -> { val c = a.optString(0); if (Regex("(g:)?[0-9a-f]{24,32}").matches(c)) Notifier.clear(app, c) }
                "popupClose" -> { val k = a.optString(0); Popup.hide(k); if (k == "game") Notifier.cancelGame(app) }
                "ongoingCall" -> {
                    val o = a.optJSONObject(0)
                    if (o == null) Notifier.cancelOngoing(app)
                    else { val l = o.optJSONObject("labels") ?: JSONObject()
                        Notifier.ongoingCall(app, o.optString("name"), o.optBoolean("live"), o.optLong("since"), o.optBoolean("muted"),
                            Notifier.CallLabels(l.optString("live"), l.optString("calling"), l.optString("hangup"), l.optString("mute"), l.optString("unmute")), o.optString("avatar")) }
                }
                "incomingCall" -> {
                    val o = a.optJSONObject(0) ?: JSONObject(); val l = o.optJSONObject("labels") ?: JSONObject()
                    inCall = true; activity?.setCallMode(true)
                    // in the app, its own call screen is enough; elsewhere Android's call alert
                    if (!foreground) {
                        // the phone in use: the app's call card over the app in use (answer / decline); locked or
                        // the screen off: Android's full call screen; without the permission: Android's call alert
                        val video = o.optBoolean("video")
                        val btns = mutableListOf(Popup.Btn("decline", "✕ " + l.optString("decline"), "no"), Popup.Btn("accept", "📞 " + l.optString("answer"), "ok"))
                        if (video) btns.add(Popup.Btn("acceptVideo", "🎥 " + l.optString("video"), "main"))
                        val card = Popup.show(app, JSONObject(o.toString()).put("kind", "call").put("title", o.optString("name")).put("body", l.optString("title"))
                            .put("tag", (if (video) "🎥 " else "📞 ") + l.optString("title")), btns) { b -> popupAct("call", "", b) }
                        Notifier.incomingCall(app, o.optString("name"), video, Notifier.Labels(l.optString("title"), l.optString("video")), peek = !card, avatar = o.optString("avatar"))
                        if (!card && Settings.canDrawOverlays(app)) runCatching {
                            app.startActivity(Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
                        }
                    }
                }
                "callUi" -> {
                    val o = a.optJSONObject(0)
                    if (o == null || o.optString("step") != "ringing") { Notifier.cancelCall(app); Popup.hide("call") }
                    if (o == null) Notifier.cancelOngoing(app)
                    inCall = o != null
                    activity?.setCallMode(inCall)
                    if (o == null) releaseLocks()
                }
                "sndPlay" -> { val k = a.optString(0); if (k in KINDS || k == "game") ringer.play(k, a.optString(1), a.optBoolean(2), a.optBoolean(3)) }
                "sndStop" -> ringer.stop(a.optString(0))
                "sndEndTone" -> EndTone.play(app, false, Tones.parse(a.optJSONArray(0)) ?: EndTone.notes)          // a preview from the settings: the speaker, as other sounds
                // 2.5.1: the end-of-call sound chosen (kept for the call's end), and the small sound of a message sent
                "sndEndStyle" -> Tones.parse(a.optJSONArray(0))?.let { EndTone.notes = it }
                "sndTone" -> Tones.parse(a.optJSONArray(0))?.let { n -> main.post { Tones.play(app, n, a.optDouble(1, 0.22), false, a.optBoolean(2)) } }
                "sndSet" -> { val k = a.optString(0); if (k in KINDS || k == "vibrate") ringer.set(k, a.optString(1).take(16)) }
                "sndPick" -> {
                    val kind = a.optString(0)
                    if (kind !in KINDS) return fail(id, "kind")
                    val act = activity ?: return fail(id, "no window")
                    act.pickTone(kind, a.optString(1)) { uri, name ->
                        if (uri != null) { ringer.setCustom(kind, uri, name); answer(id, JSONObject().put("name", name)) } else answer(id, null)
                    }
                }
                "bgSet" -> { if (a.optString(0) == "awake") setAwake(a.optBoolean(1)); answer(id, null) }
                "bgStatus" -> answer(id, JSONObject().put("awake", awakeWanted()).put("battery", Background.battery(app)).put("fullScreen", Notifier.canFullScreen(app)).put("notifications", Notifier.enabled(app)).put("chans", !Notifier.enabled(app) || Notifier.quietChannel(app) == null)
                    .put("overlay", Settings.canDrawOverlays(app)).put("diag", diag() ?: JSONObject.NULL).put("freeze", freezes() ?: JSONObject.NULL).put("maker", Build.MANUFACTURER.lowercase()).put("stay", Stay.status(app))
                    .put("mic", has(android.Manifest.permission.RECORD_AUDIO)).put("cam", has(android.Manifest.permission.CAMERA)).put("photos", Gallery.access(app) != "none")
                    .put("nearby", Build.VERSION.SDK_INT < 31 || has(android.Manifest.permission.BLUETOOTH_CONNECT)))
                "bgAsk" -> { val act = activity ?: return answer(id, null); act.askBackground(a.optString(0)) { answer(id, null) } }
                // a link of a message (2.4.4): the page asked the person first; only http(s), no name and password in it,
                // and only to an app that says it opens web addresses (a browser, or the app of that site)
                "openLink" -> {
                    val u = runCatching { Uri.parse(a.optString(0)) }.getOrNull()
                    val ok = u != null && (u.scheme == "https" || u.scheme == "http") && !u.host.isNullOrEmpty() && u.userInfo == null &&
                        runCatching { app.startActivity(Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); true }.getOrDefault(false)
                    answer(id, ok)
                }
                "shareInstaller" -> {
                    val text = a.optString(0)
                    io.execute { call(id) { val u = Share.prepareApk(app); main.post { activity?.share(Share.apkIntent(u, text)) }; "shared" } }
                }
                "shareText" -> { activity?.share(Share.textIntent(a.optString(0))); answer(id, "shared") }
                // a message's photos or files to another app: written to the cache in pieces, then the share sheet
                "shBegin" -> fileIo.execute { call(id) { Share.outBegin(app); null } }
                "shOpen" -> fileIo.execute { call(id) { Share.outOpen(app, a.getString(0)) } }
                "shWrite" -> fileIo.execute { call(id) { Share.outWrite(a.getInt(0), Base64.decode(a.getString(1), Base64.NO_WRAP)); true } }
                "shSend" -> fileIo.execute { call(id) {
                    val hs = a.getJSONArray(0).let { j -> List(j.length()) { j.getInt(it) } }
                    // received files: only ours, in the received folder, checked as for opening them
                    val rs = a.getJSONArray(1).let { j -> List(j.length()) { j.getString(it) } }.filter { downloads.nameOf(it) != null }.map { Uri.parse(it) }
                    val i = Share.outIntent(app, hs, rs, a.optString(2), a.optString(3))
                    main.post { activity?.share(i) }; "shared"
                } }
                "focus" -> {}
                "sharePending" -> answer(id, ShareIn.pending())
                // 2.4.6: the latest photos and videos for the camera panel (only with Android's permission, asked there)
                "galRecent" -> fileIo.execute { call(id) { Gallery.recent(app, a.optInt(0, 120)) } }
                "galForget" -> { Gallery.forget(); answer(id, null) }
                "shareDone" -> { ShareIn.done(); answer(id, null) }
                // the front camera's light: the screen at full brightness while it is on (back to normal after)
                "noshots" -> { prefs().edit().putBoolean("noshots", a.optBoolean(0)).apply(); activity?.runOnUiThread { activity?.applySecret() } }
                "secret" -> { prefs().edit().putBoolean("secret", a.optBoolean(0)).apply(); activity?.runOnUiThread { activity?.applySecret() } }
                "bioState" -> answer(id, Bio.state(app))
                "bioAsk" -> activity?.let { act -> val fresh = a.optBoolean(0); act.runOnUiThread { Bio.ask(act, fresh, a.optString(1).take(80), a.optString(2).take(160), a.optString(3).take(40)) { r -> answer(id, r) } } } ?: answer(id, "cancel")
                "bioListen" -> activity?.let { act -> act.runOnUiThread { Bio.listen(act, { web?.evaluateJavascript("(window.__sharikBioMiss ? window.__sharikBioMiss() : 0)", null) }) { r -> answer(id, r) } } } ?: answer(id, "cancel")
                "bioStop" -> main.post { Bio.stop() }
                "bioForget" -> Bio.forget()
                "vaultWrap" -> answer(id, Bio.vaultWrap(a.optString(0)))
                "vaultOpen" -> answer(id, Bio.vaultOpen(a.optString(0)))
                "vaultForget" -> Bio.vaultForget()
                "screenLight" -> { val on = a.optBoolean(0); activity?.runOnUiThread { activity?.window?.let { w -> val lp = w.attributes; lp.screenBrightness = if (on) 1f else -1f; w.attributes = lp } } }
                "orient" -> { val land = a.optString(0) == "landscape"; activity?.runOnUiThread { activity?.requestedOrientation = if (land) android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED } }
                "fullScreen" -> { val on = a.optBoolean(0); activity?.runOnUiThread { activity?.fullScreen(on) } }
                "lang" -> {}
                "callAudio" -> callAudio(a.optBoolean(0), a.optBoolean(1), a.optBoolean(2), a.optString(3).take(10))
                // "paste" in the add-by-key field: only a device key (64 hex digits) found on the clipboard comes back,
                // never the rest of what is there; read only when the person presses the button (the app in front)
                "clipKey" -> main.post { answer(id, runCatching {
                    val cm = app.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                    val t = cm.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(app)?.toString()?.take(4000) ?: ""
                    Regex("[0-9a-f]{64}").find(t.lowercase().replace(Regex("\\s+"), ""))?.value ?: ""
                }.getOrDefault("")) }
                "updCheck" -> io.execute { call(id) { Updater.check(app, a.optString(0).takeIf { it == "global" }) } }
                "updInstall" -> io.execute { call(id) { Updater.install(app, a.optString(0).takeIf { it == "global" }) { p -> main.post { proxy?.postMessage(JSONObject().put("ev", "updProgress").put("p", p).toString()) } } } }
                else -> if (id > 0) fail(id, "unknown")
            }
        } catch (e: Exception) { if (id > 0) fail(id, e.message ?: "error") }
    }

    /** Something was shared with Sharik while the page is open: it asks for it at once. */
    fun shareArrived() { main.post { proxy?.postMessage(JSONObject().put("ev", "share").toString()) } }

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
            .put("downloads", "Download/${Downloads.FOLDER}").put("debug", BuildConfig.DEBUG).put("edition", BuildConfig.EDITION)
    }

    private fun holdMulticast() {
        multicast?.let { if (!it.isHeld) runCatching { it.acquire() }; return }
        val wm = app.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        multicast = wm.createMulticastLock("sharik-discovery").apply { setReferenceCounted(false); acquire() }
    }

    /**
     * A received file in the app Android has for it (its own choice of apps when several can, 2.4.0). An app to install
     * (.apk) only after the person said yes, and Android's installer asks again; what could run something else is shown
     * in the Downloads list only.
     */
    /** The file behind a player token this app handed out (for PlayerActivity); null for anything else. */
    fun mediaUri(token: String): Uri? = if (::downloads.isInitialized && Regex("^[0-9a-f]{24}$").matches(token)) downloads.uriOf("/__media/$token") else null

    private fun openReceived(uri: String, sure: Boolean): String {
        val name = downloads.nameOf(uri) ?: return "denied"
        val act = activity ?: return "denied"
        val apk = name.endsWith(".apk", ignoreCase = true)
        if (apk && !sure) return "install"
        if (apk) return if (act.openUri(Uri.parse(uri), "application/vnd.android.package-archive")) "" else "failed"
        if (Downloads.RISKY.containsMatchIn(name)) { act.showDownloads(); return "shown" }
        return if (act.openUri(Uri.parse(uri))) "" else "failed"
    }

    /** In a call: voice to the earpiece or the speaker; the CPU stays awake; at the ear the screen goes off. */
    private fun callAudio(active: Boolean, speaker: Boolean, endTone: Boolean = false, out: String = "") {
        // the call is over and its end is to be heard (2.4.5): played on the call's own way out (earpiece, speaker,
        // headset) while the call mode is still on, and the call let go once it has been heard
        if (!active && endTone) {
            main.post { EndTone.play(app, true) }
            main.postDelayed({ if (!Stay.inCall) theRoute().set(false, false) }, EndTone.MS + 150)
            if (Stay.inCall) { Stay.inCall = false; KeepAliveService.start(app) }
            releaseLocks()
            return
        }
        // the service's types follow: with a call on, it also uses the microphone (set while the app is in front)
        if (Stay.inCall != active) { Stay.inCall = active; KeepAliveService.start(app) }
        if (active) main.post { earPlayer?.let { if (it.stop() >= 0) proxy?.postMessage(JSONObject().put("ev", "earstop").toString()) } }
        main.post { theRoute().set(active, speaker, out) }
        val pm = app.getSystemService(PowerManager::class.java)
        if (active) {
            if (cpuLock == null) cpuLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sharik:call").apply { setReferenceCounted(false); acquire(4 * 3600_000L) }
            // the screen goes off at the ear only when the voice is in the earpiece (2.4.9: told by the route, below)
        } else releaseLocks()
    }

    /** The output of a call changed (2.4.9): the page shows it and may offer the others; the proximity lock follows. */
    private fun routed(now: String, have: List<String>) {
        if (!Stay.inCall) return
        val pm = app.getSystemService(PowerManager::class.java)
        if (now == "earpiece" && pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) {
            if (proximity == null) proximity = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "sharik:ear").apply { setReferenceCounted(false) }
            proximity?.let { if (!it.isHeld) it.acquire(4 * 3600_000L) }
        } else proximity?.let { if (it.isHeld) it.release() }
        proxy?.postMessage(JSONObject().put("ev", "route").put("now", now).put("have", org.json.JSONArray(have)).toString())
    }
    private fun theRoute() = route ?: CallRoute(app) { n, h -> routed(n, h) }.also { route = it }

    /** The page that held a call is gone (restarted, or opened again): the microphone's service type, the call mode and the locks go too. */
    private fun endCallAudio() { if (Stay.inCall) callAudio(false, false) }
    private var route: CallRoute? = null
    private var earPlayer: EarPlayer? = null
    private fun ear() = earPlayer ?: EarPlayer(app, { theRoute() }) { o -> proxy?.postMessage(o.toString()) }.also { earPlayer = it }
    private var netWatch: NetWatch? = null
    private var netWaits = false
    private var netTurn = 0
    private var lostFor = 0
    /** Another network: the page calls its contacts again at once. iroh often finds its way alone, so a link that still
     *  works is never cut: iroh is started afresh at once only when nobody is linked, otherwise as soon as the links fall
     *  silent (the network of before may live on for a while, so it is watched for a minute and a half). */
    private fun netChanged() {
        val turn = ++netTurn                 // another change while this one is watched: watched anew
        netWaits = true; lostFor = 0
        Wake.hold(app)
        val until = android.os.SystemClock.elapsedRealtime() + 90_000
        fun look() {
            if (turn != netTurn) return
            if (!net.irohHeard(25_000)) { netWaits = false; Wake.hold(app); thread(isDaemon = true) { net.irohRefresh(); net.sayNetChanged() } }
            else if (android.os.SystemClock.elapsedRealtime() < until) main.postDelayed({ look() }, 5_000)
            else netWaits = false
        }
        if (net.irohIdle()) look() else { net.sayNetChanged(); main.postDelayed({ look() }, 25_000) }
    }
    /** Once a minute: on the internet, yet no helper knows this phone, twice in a row: start iroh's side afresh. */
    private fun netMinute() {
        if (netWaits || netWatch?.validated() != true || !net.irohLost()) { lostFor = 0; return }
        if (++lostFor >= 2) netChanged()
    }

    private fun releaseLocks() {
        cpuLock?.let { if (it.isHeld) it.release() }; cpuLock = null
        proximity?.let { if (it.isHeld) it.release() }; proximity = null
    }

    /** Wi-Fi stays fully on with the screen off, so messages and calls still arrive. */
    @Suppress("DEPRECATION")
    private fun holdWifi() {
        wifiLock?.let { if (!it.isHeld) runCatching { it.acquire() }; return }
        val wm = app.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "sharik:lan").apply { setReferenceCounted(false); acquire() }
    }
}
