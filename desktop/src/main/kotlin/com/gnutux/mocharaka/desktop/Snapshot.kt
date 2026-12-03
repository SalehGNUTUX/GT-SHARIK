package com.gnutux.mocharaka.desktop

import androidx.compose.ui.ImageComposeScene
import androidx.compose.ui.unit.Density
import com.gnutux.mocharaka.core.Device
import com.gnutux.mocharaka.core.DeviceInfo
import com.gnutux.mocharaka.core.DeviceType
import org.jetbrains.skia.EncodedImageFormat
import java.io.File
import java.net.InetAddress
import java.nio.file.Files

/** `--snapshot out.png [--en] [--dark|--light]`: draws the main window with sample devices, without a screen. */
object Snapshot {
    fun render(out: File, args: Array<String>) {
        val home = Files.createTempDirectory("gtm-snap").toFile()
        val state = AppState(home)
        state.lang = if ("--en" in args) Lang.EN else Lang.AR
        state.dark = when { "--dark" in args -> true; "--light" in args -> false; else -> null }
        state.devices += Device(DeviceInfo("1".repeat(32), "هاتف صالح", DeviceType.PHONE, 53530), InetAddress.getByName("192.168.1.7"), 0)
        state.devices += Device(DeviceInfo("2".repeat(32), "laptop-office", DeviceType.DESKTOP, 53530), InetAddress.getByName("192.168.1.12"), 0)
        val scene = ImageComposeScene(1000, 700, Density(1f)) { App(state) }
        scene.render(0)
        val img = scene.render(1_000_000_000)
        out.writeBytes(img.encodeToData(EncodedImageFormat.PNG)!!.bytes)
        scene.close()
        home.deleteRecursively()
        println("wrote $out")
    }
}
