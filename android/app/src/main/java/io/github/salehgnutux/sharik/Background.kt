package io.github.salehgnutux.sharik

import android.content.Context
import android.os.PowerManager

/** "Run in the background without limits": left out of battery saving, so the phone does not stop Sharik. */
object Background {
    fun battery(ctx: Context) = ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName)
}
