package com.gnutux.mocharaka.desktop

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.gnutux.mocharaka.core.AcceptAnswer
import com.gnutux.mocharaka.core.CodeAnswer
import com.gnutux.mocharaka.core.Device
import com.gnutux.mocharaka.core.DeviceType
import com.gnutux.mocharaka.core.FileTrustStore
import com.gnutux.mocharaka.core.FolderTarget
import com.gnutux.mocharaka.core.Identity
import com.gnutux.mocharaka.core.Node
import com.gnutux.mocharaka.core.NodeConfig
import com.gnutux.mocharaka.core.NodeListener
import com.gnutux.mocharaka.core.OfferedFile
import com.gnutux.mocharaka.core.TrustedDevice
import com.gnutux.mocharaka.core.Transfer
import java.io.File
import java.util.Properties
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import javax.swing.SwingUtilities

/** A question or notice waiting for the user. The core thread waits on [answer] when it needs one. */
sealed class Prompt {
    abstract val transfer: Transfer
    class EnterCode(override val transfer: Transfer, val attempt: Int, val answer: CompletableFuture<CodeAnswer?>) : Prompt()
    class ShowCode(override val transfer: Transfer, val code: String) : Prompt()
    class Accept(override val transfer: Transfer, val files: List<OfferedFile>, val paired: Boolean, val rememberSuggested: Boolean,
                 val answer: CompletableFuture<AcceptAnswer>) : Prompt()
    class Text(override val transfer: Transfer, val text: String) : Prompt()
}

/** Settings kept in ~/.config/gt-mocharaka/settings.properties (or $GTM_HOME, to run two copies for testing). */
class Settings(private val file: File) {
    private val p = Properties().apply { if (file.isFile) try { file.inputStream().use { load(it) } } catch (_: Exception) {} }
    var lang: Lang get() = if (p.getProperty("lang") == "en") Lang.EN else if (p.getProperty("lang") == "ar") Lang.AR else defaultLang()
        set(v) = put("lang", v.name.lowercase())
    var dark: Boolean? get() = p.getProperty("theme")?.let { it == "dark" }
        set(v) = put("theme", if (v == true) "dark" else "light")
    var alias: String get() = p.getProperty("alias")?.takeIf { it.isNotBlank() } ?: defaultAlias()
        set(v) = put("alias", v.trim().take(64))
    var folder: File get() = p.getProperty("folder")?.let(::File) ?: defaultFolder()
        set(v) = put("folder", v.absolutePath)
    var autoAccept: Boolean get() = p.getProperty("autoAccept") == "true"
        set(v) = put("autoAccept", v.toString())

    private fun put(k: String, v: String) {
        p.setProperty(k, v)
        try { file.parentFile.mkdirs(); file.outputStream().use { p.store(it, "GT-MOCHARAKA") } } catch (_: Exception) {}
    }

    companion object {
        fun defaultLang() = if (java.util.Locale.getDefault().language == "ar") Lang.AR else Lang.EN
        fun defaultAlias(): String = try {
            java.net.InetAddress.getLocalHost().hostName.substringBefore('.').ifBlank { null }
        } catch (_: Exception) { null } ?: (System.getProperty("user.name") ?: "Desktop")
        fun defaultFolder(): File {
            val home = File(System.getProperty("user.home"))
            val dl = try {
                val dirs = File(home, ".config/user-dirs.dirs").readLines()
                dirs.firstOrNull { it.startsWith("XDG_DOWNLOAD_DIR=") }?.substringAfter('=')?.trim('"')?.replace("\$HOME", home.path)?.let(::File)
            } catch (_: Exception) { null } ?: File(home, "Downloads")
            return File(dl, "GT-MOCHARAKA")
        }
    }
}

class AppState(val home: File) : NodeListener {
    val settings = Settings(File(home, "settings.properties"))
    var lang by mutableStateOf(settings.lang)
    var dark by mutableStateOf<Boolean?>(settings.dark)
    val s get() = Strings(lang)

    val devices = mutableStateListOf<Device>()
    val transfers = mutableStateListOf<Transfer>()
    val prompts = mutableStateListOf<Prompt>()
    var trusted by mutableStateOf<List<TrustedDevice>>(emptyList())
    /** Bumped on every transfer change so progress redraws (Transfer itself is not Compose state). */
    var tick by mutableStateOf(0)
    var focusRequest by mutableStateOf(0)

    val trust = FileTrustStore(File(home, "trusted.properties"))
    val node = Node(
        NodeConfig(settings.alias, DeviceType.DESKTOP, autoAcceptTrusted = settings.autoAccept),
        Identity.loadOrCreate(home), trust, { FolderTarget(settings.folder) }, this,
    )

    fun start() {
        node.start()
        trusted = trust.all()
    }

    fun toggleLang() { lang = if (lang == Lang.AR) Lang.EN else Lang.AR; settings.lang = lang }
    fun toggleTheme(systemDark: Boolean) { val d = !(dark ?: systemDark); dark = d; settings.dark = d }

    fun rename(name: String) {
        if (name.isBlank()) return
        settings.alias = name
        node.config.alias = settings.alias
        node.discovery?.announceNow(false)
    }

    fun setAutoAccept(v: Boolean) { settings.autoAccept = v; node.config.autoAcceptTrusted = v }

    fun forget(id: String) { trust.remove(id); trusted = trust.all() }

    fun clearFinished() { transfers.removeAll { it.state.finished } }

    private fun ui(block: () -> Unit) = SwingUtilities.invokeLater(block)

    // ------------------------------------------------ NodeListener (called from core threads)

    override fun devicesChanged(devices: List<Device>) = ui {
        this.devices.clear(); this.devices.addAll(devices)
    }

    override fun transferChanged(transfer: Transfer) = ui {
        if (transfers.none { it === transfer }) transfers.add(0, transfer)
        if (transfer.state != Transfer.State.WAITING_CODE) prompts.removeAll { it is Prompt.ShowCode && it.transfer === transfer }
        if (transfer.state.finished) prompts.removeAll { it.transfer === transfer && it !is Prompt.Text }
        tick++
    }

    override fun showCode(transfer: Transfer, code: String) = ui {
        prompts.add(Prompt.ShowCode(transfer, code)); focusRequest++
    }

    override fun askAccept(transfer: Transfer, files: List<OfferedFile>, paired: Boolean, rememberSuggested: Boolean): AcceptAnswer {
        val f = CompletableFuture<AcceptAnswer>()
        ui { prompts.add(Prompt.Accept(transfer, files, paired, rememberSuggested, f)); focusRequest++ }
        return try {
            f.get(280, TimeUnit.SECONDS)
        } catch (e: Exception) {
            AcceptAnswer(false, false)
        } finally {
            ui { prompts.removeAll { it is Prompt.Accept && it.answer === f } }
        }
    }

    override fun askCode(transfer: Transfer, attempt: Int): CodeAnswer? {
        val f = CompletableFuture<CodeAnswer?>()
        ui { prompts.add(Prompt.EnterCode(transfer, attempt, f)) }
        return try {
            f.get(170, TimeUnit.SECONDS)
        } catch (e: Exception) {
            null
        } finally {
            ui { prompts.removeAll { it is Prompt.EnterCode && it.answer === f } }
        }
    }

    override fun textReceived(transfer: Transfer, text: String) = ui {
        prompts.add(Prompt.Text(transfer, text)); focusRequest++
    }

    override fun trustChanged() = ui { trusted = trust.all() }

    companion object {
        fun defaultHome(): File = System.getenv("GTM_HOME")?.let(::File)
            ?: File(System.getenv("XDG_CONFIG_HOME")?.let(::File) ?: File(System.getProperty("user.home"), ".config"), "gt-mocharaka")
    }
}
