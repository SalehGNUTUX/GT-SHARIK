package io.github.salehgnutux.sharik

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.app.KeyguardManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.TextUtils
import android.util.Base64
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.graphics.drawable.RoundedBitmapDrawableFactory
import org.json.JSONObject
import kotlin.math.abs

/**
 * A card that slides down over whatever app is in use when a call, a game invitation or a message comes in, in the
 * app's own colours: the person's picture, what it is, and its buttons (answer / decline, play / later, reply).
 * Needs "display over other apps"; without it (or with the phone locked) Android's own alert is used instead.
 * Swipe it up to put it away; tap it to open the app.
 */
object Popup {
    private val main = Handler(Looper.getMainLooper())
    private var view: View? = null
    private var kind = ""
    private var pulse: ValueAnimator? = null
    private val timeout: Runnable = Runnable { hide(null) }

    /** Can a card be shown now: allowed, the screen on and the phone unlocked (else Android's full alert does it). */
    fun can(ctx: Context): Boolean = Settings.canDrawOverlays(ctx) &&
        ctx.getSystemService(PowerManager::class.java).isInteractive &&
        !ctx.getSystemService(KeyguardManager::class.java).isKeyguardLocked

    class Btn(val id: String, val label: String, val style: String)

    /** Shows the card (replacing any other); `act` gets the pressed button's id, or "open" for a tap on the card. */
    fun show(ctx: Context, o: JSONObject, buttons: List<Btn>, act: (String) -> Unit): Boolean {
        if (!can(ctx)) return false
        return runCatching { main.post { build(ctx.applicationContext, o, buttons, act) }; true }.getOrDefault(false)
    }

    fun hide(which: String?) { main.post { hideNow(which) } }

    private fun hideNow(which: String?) {
        if (which != null && which.isNotEmpty() && which != kind) return
        val v = view ?: return
        view = null; kind = ""; pulse?.cancel(); pulse = null; main.removeCallbacks(timeout)
        val card = (v as ViewGroup).getChildAt(0)
        card.animate().translationY(-card.height.toFloat() - 80f).alpha(0f).setDuration(200).withEndAction { remove(v) }.start()
    }

    private fun remove(v: View) { runCatching { v.context.getSystemService(WindowManager::class.java).removeView(v) } }

    private fun color(s: String?, def: Int): Int = runCatching { if (s.isNullOrBlank()) def else Color.parseColor(s.trim()) }.getOrDefault(def)
    private fun dp(c: Context, v: Float) = v * c.resources.displayMetrics.density

    private fun build(ctx: Context, o: JSONObject, buttons: List<Btn>, act: (String) -> Unit) {
        view?.let { remove(it) }; view = null; pulse?.cancel(); main.removeCallbacks(timeout)
        val wm = ctx.getSystemService(WindowManager::class.java)
        val c = o.optJSONObject("colors") ?: JSONObject()
        val bg = color(c.optString("bg"), 0xFF0B1F47.toInt()); val fg = color(c.optString("fg"), 0xFFEEF5FF.toInt())
        val muted = color(c.optString("muted"), 0xFF93ABD3.toInt()); val accent = color(c.optString("accent"), 0xFF38BDF8.toInt())
        val line = color(c.optString("line"), 0xFF1D3B73.toInt())
        val k = o.optString("kind")
        // each kind its own colour: green for calls, gold for games, the app's own for messages
        val tint = when (k) { "call", "gcall" -> 0xFF22C55E.toInt(); "game" -> 0xFFF59E0B.toInt(); else -> accent }
        val d = { v: Float -> dp(ctx, v) }

        val root = FrameLayout(ctx)
        if (o.optBoolean("rtl")) root.layoutDirection = View.LAYOUT_DIRECTION_RTL
        val card = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(d(14f).toInt(), d(12f).toInt(), d(14f).toInt(), d(12f).toInt())
            background = GradientDrawable().apply { setColor(bg); cornerRadius = d(24f); setStroke(d(1.5f).toInt(), (tint and 0x00FFFFFF) or 0x88000000.toInt()) }
            elevation = d(14f)
        }
        root.addView(card, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            setMargins(d(10f).toInt(), d(8f).toInt(), d(10f).toInt(), d(10f).toInt()) })

        // the person: picture (or initial) in a ring of the kind's colour; the ring breathes while a call rings
        val row = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val size = d(52f).toInt()
        val ring = FrameLayout(ctx).apply {
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.TRANSPARENT); setStroke(d(2.5f).toInt(), tint) }
            setPadding(d(3f).toInt(), d(3f).toInt(), d(3f).toInt(), d(3f).toInt())
        }
        val pic = picture(ctx, o.optString("avatar"))
        val face: View = if (pic != null) ImageView(ctx).apply {
            setImageDrawable(RoundedBitmapDrawableFactory.create(ctx.resources, pic).apply { isCircular = true })
        } else TextView(ctx).apply {
            text = o.optString("name", o.optString("title")).trim().take(1).ifBlank { "?" }
            setTextColor(Color.WHITE); textSize = 20f; typeface = Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(tint) }
        }
        ring.addView(face, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        row.addView(ring, LinearLayout.LayoutParams(size, size))

        val texts = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; setPaddingRelative(d(12f).toInt(), 0, d(4f).toInt(), 0) }
        val tag = o.optString("tag")
        if (tag.isNotBlank()) texts.addView(TextView(ctx).apply { text = tag; setTextColor(tint); textSize = 12f; typeface = Typeface.DEFAULT_BOLD; maxLines = 1 })
        texts.addView(TextView(ctx).apply {
            text = o.optString("title").take(80); setTextColor(fg); textSize = 16f; typeface = Typeface.DEFAULT_BOLD
            maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
        val body = o.optString("body")
        if (body.isNotBlank()) texts.addView(TextView(ctx).apply {
            text = body.take(200); setTextColor(muted); textSize = 14f; maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
        row.addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        card.addView(row)

        // the buttons: pills in the kind's colours
        if (buttons.isNotEmpty()) {
            val bar = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, d(12f).toInt(), 0, 0) }
            buttons.forEachIndexed { i, b ->
                val (fill, text) = when (b.style) {
                    "ok" -> 0xFF22C55E.toInt() to Color.WHITE
                    "no" -> 0xFFEF4444.toInt() to Color.WHITE
                    "main" -> accent to (if (Color.luminance(accent) > 0.45f) 0xFF03203D.toInt() else Color.WHITE)
                    else -> Color.TRANSPARENT to fg
                }
                bar.addView(TextView(ctx).apply {
                    this.text = b.label; setTextColor(text); textSize = 15f; typeface = Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER; maxLines = 1
                    background = GradientDrawable().apply { setColor(fill); cornerRadius = d(22f); if (fill == Color.TRANSPARENT) setStroke(d(1f).toInt(), line) }
                    isClickable = true
                    setOnClickListener { hide(null); act(b.id) }
                }, LinearLayout.LayoutParams(0, d(44f).toInt(), 1f).apply { if (i > 0) marginStart = d(10f).toInt() })
            }
            card.addView(bar)
        }

        // tap: open; swipe up: away
        var y0 = 0f; var moved = false
        card.setOnTouchListener { v, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { y0 = e.rawY; moved = false; true }
                MotionEvent.ACTION_MOVE -> { val dy = e.rawY - y0; if (abs(dy) > d(8f)) moved = true; v.translationY = minOf(0f, dy); true }
                MotionEvent.ACTION_UP -> {
                    val dy = e.rawY - y0
                    if (dy < -d(50f)) { hide(null); if (k == "msg" || k == "gcall") act("close") }
                    else { v.animate().translationY(0f).setDuration(150).start(); if (!moved) { hide(null); act("open") } }
                    true
                }
                MotionEvent.ACTION_CANCEL -> { v.animate().translationY(0f).setDuration(150).start(); true }
                else -> false
            }
        }

        val lp = WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT).apply {
            gravity = Gravity.TOP
            val id = ctx.resources.getIdentifier("status_bar_height", "dimen", "android")
            y = if (id > 0) ctx.resources.getDimensionPixelSize(id) else d(24f).toInt()
        }
        if (runCatching { wm.addView(root, lp) }.isFailure) return
        view = root; kind = k
        card.translationY = -d(160f); card.alpha = 0f
        card.animate().translationY(0f).alpha(1f).setDuration(280).setInterpolator(DecelerateInterpolator()).start()
        if (k == "call") pulse = ObjectAnimator.ofFloat(ring, View.SCALE_X, 1f, 1.1f).apply {
            duration = 650; repeatMode = ValueAnimator.REVERSE; repeatCount = ValueAnimator.INFINITE
            addUpdateListener { ring.scaleY = ring.scaleX }; start()
        }
        val ttl = o.optLong("ttl", 0)
        if (ttl > 0) main.postDelayed(timeout, ttl.coerceIn(3000, 120_000))
    }

    /** "data:image/png;base64,…" (made by the page, at most 128×128) → a bitmap. */
    private fun picture(ctx: Context, s: String?): Bitmap? {
        if (s.isNullOrBlank() || !s.startsWith("data:image/") || s.length > 400_000) return null
        return runCatching {
            val b = Base64.decode(s.substringAfter(','), Base64.DEFAULT)
            val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(b, 0, b.size, o)
            if (o.outWidth <= 0 || o.outWidth > 512 || o.outHeight > 512) null else BitmapFactory.decodeByteArray(b, 0, b.size)
        }.getOrNull()
    }
}
