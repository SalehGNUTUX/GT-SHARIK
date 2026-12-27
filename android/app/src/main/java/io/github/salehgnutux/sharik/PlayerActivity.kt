package io.github.salehgnutux.sharik

import android.app.Activity
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.MediaController
import android.widget.TextView
import android.widget.VideoView

/**
 * 2.4.6: the app's own player for a sound or a video the page's engine cannot read (a codec or a container the WebView
 * lacks). It plays with the phone's own decoders, so whatever the phone can play plays here, inside the app, with no
 * other app asked. It is given only a file the app itself handed to the player (a token of Downloads.media), never a
 * path or an address from the page; nothing is kept, nothing leaves the phone.
 */
class PlayerActivity : Activity() {
    private var video: VideoView? = null
    private var at = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.BLACK; window.navigationBarColor = Color.BLACK
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        // the person's "hide the app's picture" choice holds here too (no picture in the recent apps)
        // 2.5.6: "no screenshots" holds in the player as well
        if (getSharedPreferences("sharik", MODE_PRIVATE).getBoolean("noshots", false)) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else if (getSharedPreferences("sharik", MODE_PRIVATE).getBoolean("secret", false)) {
            if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false) else window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
        val uri = intent.getStringExtra(TOKEN)?.let { Engine.mediaUri(it) }
        if (uri == null) { finish(); return }
        at = savedInstanceState?.getInt("at") ?: 0
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        val v = VideoView(this)
        root.addView(v, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER))
        val title = TextView(this).apply {
            text = intent.getStringExtra(NAME) ?: ""; setTextColor(Color.WHITE); textSize = 15f; setPadding(36, 48, 36, 24)
            setBackgroundColor(Color.argb(110, 0, 0, 0)); maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.MIDDLE
        }
        root.addView(title, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))
        setContentView(root)
        val mc = MediaController(this); mc.setAnchorView(v); v.setMediaController(mc)
        v.setOnPreparedListener { mp -> if (at > 0) v.seekTo(at); v.start(); mc.show(4000); if (mp.videoWidth == 0) title.visibility = View.VISIBLE }
        v.setOnErrorListener { _, _, _ ->
            title.text = getString(R.string.player_cannot); true
        }
        v.setOnCompletionListener { mc.show(0) }
        root.setOnClickListener { if (mc.isShowing) mc.hide() else mc.show(4000) }
        v.setVideoURI(uri)
        video = v
    }

    override fun onPause() { super.onPause(); video?.let { at = it.currentPosition; it.pause() } }
    override fun onSaveInstanceState(out: Bundle) { super.onSaveInstanceState(out); out.putInt("at", video?.currentPosition ?: at) }
    override fun onStop() { super.onStop(); if (!isChangingConfigurations) finish() }   // never left behind the app's lock
    override fun onDestroy() { video?.stopPlayback(); video = null; super.onDestroy() }

    companion object {
        const val TOKEN = "token"
        const val NAME = "name"
    }
}
