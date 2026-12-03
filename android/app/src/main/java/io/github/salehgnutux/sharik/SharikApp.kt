package io.github.salehgnutux.sharik

import android.app.Application

class SharikApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notifier.channels(this)
    }
}
