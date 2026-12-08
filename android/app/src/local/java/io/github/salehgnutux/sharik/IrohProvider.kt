package io.github.salehgnutux.sharik

import android.content.Context

/** The local edition: no contact over the internet, and no iroh library in the app at all. */
object IrohProvider {
    @Suppress("UNUSED_PARAMETER")
    fun create(ctx: Context, net: LanNet): IrohPort? = null
}
