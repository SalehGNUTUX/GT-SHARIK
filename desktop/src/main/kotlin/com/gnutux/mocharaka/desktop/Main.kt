package com.gnutux.mocharaka.desktop

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Window
import androidx.compose.ui.window.application
import androidx.compose.ui.window.rememberWindowState
import com.gnutux.mocharaka.core.CodeAnswer
import com.gnutux.mocharaka.core.AcceptAnswer
import com.gnutux.mocharaka.core.Device
import com.gnutux.mocharaka.core.DeviceType
import com.gnutux.mocharaka.core.Discovery
import com.gnutux.mocharaka.core.DiskFileSource
import com.gnutux.mocharaka.core.Node
import com.gnutux.mocharaka.core.Transfer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.awt.FileDialog
import java.awt.Frame
import java.awt.Toolkit
import java.awt.datatransfer.StringSelection
import java.io.File
import javax.swing.JFileChooser

private val Teal = Color(0xFF14B8A6)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF2DD4BF), onPrimary = Color(0xFF042F2E), secondary = Color(0xFF5EEAD4),
    background = Color(0xFF0F172A), surface = Color(0xFF1E293B), surfaceVariant = Color(0xFF273449),
    onBackground = Color(0xFFF1F5F9), onSurface = Color(0xFFF1F5F9), onSurfaceVariant = Color(0xFF94A3B8),
    outline = Color(0xFF334155), error = Color(0xFFF43F5E),
)
private val LightColors = lightColorScheme(
    primary = Color(0xFF0F766E), onPrimary = Color.White, secondary = Teal,
    background = Color(0xFFF1F5F9), surface = Color.White, surfaceVariant = Color(0xFFE2E8F0),
    onBackground = Color(0xFF0F172A), onSurface = Color(0xFF0F172A), onSurfaceVariant = Color(0xFF475569),
    outline = Color(0xFFCBD5E1), error = Color(0xFFE11D48),
)

fun appVersion(): String = Thread.currentThread().contextClassLoader?.getResource("gtm-version.txt")?.readText()?.trim() ?: "dev"

fun main(args: Array<String>) {
    if ("--version" in args) { println("GT-MOCHARAKA ${appVersion()}"); return }
    val snap = args.indexOf("--snapshot").takeIf { it >= 0 }?.let { args.getOrNull(it + 1) }
    if (snap != null) { Snapshot.render(File(snap), args); return }

    val state = AppState(AppState.defaultHome())
    state.start()
    application {
        val windowState = rememberWindowState(width = 1000.dp, height = 700.dp)
        Window(
            onCloseRequest = { state.node.stop(); exitApplication() },
            state = windowState,
            title = "GT-MOCHARAKA",
            icon = painterResource("icon.png"),
        ) {
            LaunchedEffect(state.focusRequest) { if (state.focusRequest > 0) { window.isMinimized = false; window.toFront() } }
            App(state)
        }
    }
}

@Composable
fun App(state: AppState) {
    val systemDark = isSystemInDarkTheme()
    val dark = state.dark ?: systemDark
    val s = state.s
    MaterialTheme(colorScheme = if (dark) DarkColors else LightColors) {
        CompositionLocalProvider(LocalLayoutDirection provides if (s.lang.rtl) LayoutDirection.Rtl else LayoutDirection.Ltr) {
            Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                var showSettings by remember { mutableStateOf(false) }
                Column(Modifier.fillMaxSize()) {
                    TopBar(state, dark, onSettings = { showSettings = true })
                    Row(Modifier.fillMaxSize().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        DevicesPanel(state, Modifier.weight(1f).fillMaxSize())
                        TransfersPanel(state, Modifier.weight(1f).fillMaxSize())
                    }
                }
                if (showSettings) SettingsDialog(state) { showSettings = false }
                state.prompts.firstOrNull()?.let { PromptDialog(state, it) }
            }
        }
    }
}

@Composable
private fun TopBar(state: AppState, dark: Boolean, onSettings: () -> Unit) {
    val s = state.s
    val systemDark = isSystemInDarkTheme()
    Surface(color = MaterialTheme.colorScheme.surface, shadowElevation = 2.dp) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            androidx.compose.foundation.Image(painterResource("icon.png"), null, Modifier.size(40.dp))
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text("GT-MOCHARAKA", fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = MaterialTheme.colorScheme.primary)
                Text(s.appSub, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            // always visible: language and theme
            OutlinedButton(onClick = { state.toggleLang() }) { Text(s.switchLang) }
            Spacer(Modifier.width(8.dp))
            OutlinedButton(onClick = { state.toggleTheme(systemDark) }) { Text(if (dark) s.themeLight else s.themeDark) }
            Spacer(Modifier.width(8.dp))
            OutlinedButton(onClick = onSettings) { Text(s.settings) }
        }
    }
}

@Composable
private fun Panel(title: String, modifier: Modifier, action: @Composable () -> Unit = {}, content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    Card(modifier, shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, fontWeight = FontWeight.Bold, fontSize = 17.sp, color = MaterialTheme.colorScheme.primary, modifier = Modifier.weight(1f))
                action()
            }
            Spacer(Modifier.height(10.dp))
            content()
        }
    }
}

@Composable
private fun DevicesPanel(state: AppState, modifier: Modifier) {
    val s = state.s
    val scope = rememberCoroutineScope()
    Panel(s.devices, modifier) {
        // this device
        val addrs = remember(state.tick) { Node.localAddresses() }
        Box(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(10.dp)).padding(10.dp)) {
            Column {
                Text("${s.thisDevice}: ${state.node.config.alias}   ·   ${s.idLabel} ${s.shortId(state.node.identity.id)}", fontWeight = FontWeight.SemiBold)
                SelectionContainer {
                    Text(addrs.joinToString("  ·  ") { "$it:${state.node.port}" }.ifEmpty { "—" }, fontFamily = FontFamily.Monospace,
                        fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (state.node.port != Discovery.PORT && state.node.port != 0) Text(s.portBusy, fontSize = 11.sp, color = MaterialTheme.colorScheme.error)
            }
        }
        Spacer(Modifier.height(10.dp))
        Box(Modifier.weight(1f, fill = true)) {
            if (state.devices.isEmpty()) {
                Text(s.searching, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp, modifier = Modifier.padding(8.dp))
            } else {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(state.devices, key = { it.info.id }) { DeviceRow(state, it) }
                }
            }
        }
        HorizontalDivider(Modifier.padding(vertical = 8.dp))
        var addr by remember { mutableStateOf("") }
        var addError by remember { mutableStateOf(false) }
        Text(s.addByAddress, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
        Row(verticalAlignment = Alignment.CenterVertically) {
            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                OutlinedTextField(addr, { addr = it; addError = false }, Modifier.weight(1f), singleLine = true,
                    placeholder = { Text(s.addressHint) }, isError = addError)
            }
            Spacer(Modifier.width(8.dp))
            Button(onClick = {
                val text = addr.trim()
                val host = text.substringBefore(':')
                val port = text.substringAfter(':', "").toIntOrNull() ?: Discovery.PORT
                scope.launch {
                    val ok = withContext(Dispatchers.IO) { try { state.node.addByAddress(host, port); true } catch (e: Exception) { false } }
                    addError = !ok
                    if (ok) addr = ""
                }
            }, enabled = addr.isNotBlank()) { Text(s.add) }
        }
        Text(if (addError) s.addFailed else s.addTip, fontSize = 11.sp,
            color = if (addError) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

private fun typeIcon(t: DeviceType) = when (t) { DeviceType.PHONE -> "📱"; DeviceType.TABLET -> "📲"; DeviceType.WEB -> "🌐"; else -> "💻" }

@Composable
private fun DeviceRow(state: AppState, d: Device) {
    val s = state.s
    var askText by remember { mutableStateOf(false) }
    val known = state.trusted.any { it.id == d.info.id }
    Row(Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(12.dp)).padding(10.dp),
        verticalAlignment = Alignment.CenterVertically) {
        Text(typeIcon(d.info.type), fontSize = 26.sp)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(d.info.alias, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(d.host + "  ·  ${s.idLabel} ${s.shortId(d.info.id)}" + if (known) "  ·  ✓ ${s.remembered}" else "", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Button(onClick = { pickFiles()?.let { files -> state.node.sendFiles(d, files.map(::DiskFileSource)) } }) { Text(s.sendFiles) }
        Spacer(Modifier.width(6.dp))
        OutlinedButton(onClick = { askText = true }) { Text(s.sendText) }
    }
    if (askText) {
        var text by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { askText = false },
            title = { Text("${s.sendText} ${s.to} «${d.info.alias}»") },
            text = { OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth().height(140.dp), label = { Text(s.textToSend) }) },
            confirmButton = { Button(onClick = { state.node.sendText(d, text); askText = false }, enabled = text.isNotBlank()) { Text(s.send) } },
            dismissButton = { TextButton(onClick = { askText = false }) { Text(s.cancel) } },
        )
    }
}

private fun pickFiles(): List<File>? {
    val dlg = FileDialog(null as Frame?, "GT-MOCHARAKA", FileDialog.LOAD).apply { isMultipleMode = true; isVisible = true }
    return dlg.files?.toList()?.filter { it.isFile }?.takeIf { it.isNotEmpty() }
}

@Composable
private fun TransfersPanel(state: AppState, modifier: Modifier) {
    val s = state.s
    Panel(s.transfers, modifier, action = {
        if (state.transfers.any { it.state.finished }) TextButton(onClick = { state.clearFinished() }) { Text(s.clearFinished) }
    }) {
        Box(Modifier.weight(1f, fill = true)) {
            if (state.transfers.isEmpty()) Text(s.noTransfers, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(8.dp))
            else LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(state.transfers, key = { it.id.toString() + it.outgoing }) { TransferRow(state, it) }
            }
        }
        HorizontalDivider(Modifier.padding(vertical = 8.dp))
        OutlinedButton(onClick = { openFolder(state.settings.folder) }, Modifier.fillMaxWidth()) { Text("📂 " + s.openFolder) }
        Text("\u2066" + state.settings.folder.path + "\u2069", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun TransferRow(state: AppState, t: Transfer) {
    val s = state.s
    @Suppress("UNUSED_VARIABLE") val tick = state.tick   // redraw on progress
    val name = t.peer?.alias ?: t.peerHost
    val what = t.text?.let { s.textMessage } ?: when (t.files.size) {
        0 -> ""
        1 -> t.files[0].name
        else -> "${t.files.size} × (${s.size(t.totalBytes)})"
    }
    val status = when (t.state) {
        Transfer.State.CONNECTING -> s.connecting
        Transfer.State.WAITING_CODE -> if (t.outgoing) s.waitingCodeOut else s.waitingCodeIn
        Transfer.State.WAITING_ACCEPT -> if (t.outgoing) s.waitingAcceptOut else s.waitingAcceptIn
        Transfer.State.RUNNING -> s.running
        Transfer.State.DONE -> s.done
        Transfer.State.DECLINED -> s.declined
        Transfer.State.FAILED -> s.failed + when (t.error) { "timeout" -> " — " + s.errTimeout; "connection lost" -> " — " + s.errLost; "busy" -> " — " + s.errBusy; "no space" -> " — " + s.errNoSpace; null -> ""; else -> " — " + t.error }
        Transfer.State.CANCELLED -> s.cancelled
        Transfer.State.WRONG_CODE -> s.wrongCode
    }
    val bad = t.state in setOf(Transfer.State.FAILED, Transfer.State.WRONG_CODE, Transfer.State.DECLINED)
    Column(Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(12.dp)).padding(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (t.outgoing) "⬆" else "⬇", fontSize = 20.sp, color = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.width(8.dp))
            Column(Modifier.weight(1f)) {
                Text("${if (t.outgoing) s.to else s.from} «$name»", fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (what.isNotEmpty()) Text(what, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (!t.state.finished) TextButton(onClick = { t.cancel() }) { Text(s.cancel) }
            else if (!t.outgoing && t.saved.isNotEmpty()) TextButton(onClick = { openFolder(File(t.saved.last()).parentFile) }) { Text(s.show) }
        }
        if (t.state == Transfer.State.RUNNING && t.totalBytes > 0) {
            Spacer(Modifier.height(6.dp))
            LinearProgressIndicator(progress = { (t.bytesDone.toFloat() / t.totalBytes).coerceIn(0f, 1f) }, Modifier.fillMaxWidth())
            val secs = (System.currentTimeMillis() - t.startedAt) / 1000.0
            val speed = if (secs > 0.5) s.size((t.bytesDone / secs).toLong()) + "/s" else ""
            Text("${s.size(t.bytesDone)} / ${s.size(t.totalBytes)}   $speed", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            Text(status, fontSize = 12.sp, color = if (bad) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary)
        }
    }
}

fun openFolder(dir: File) {
    dir.mkdirs()
    try {
        ProcessBuilder("xdg-open", dir.absolutePath).start()
    } catch (_: Exception) {
        try { java.awt.Desktop.getDesktop().open(dir) } catch (_: Exception) {}
    }
}

@Composable
private fun PromptDialog(state: AppState, p: Prompt) {
    val s = state.s
    val name = p.transfer.peer?.alias ?: p.transfer.peerHost
    when (p) {
        is Prompt.EnterCode -> {
            var code by remember(p) { mutableStateOf("") }
            var remember by remember(p) { mutableStateOf(false) }
            AlertDialog(
                onDismissRequest = {},
                title = { Text(s.enterCodeTitle) },
                text = {
                    Column {
                        Text(s.enterCodeBody(name))
                        if (p.attempt > 1) Text(s.wrongCodeTry(p.attempt), color = MaterialTheme.colorScheme.error)
                        Spacer(Modifier.height(10.dp))
                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                            OutlinedTextField(code, { v -> code = v.filter { it.isDigit() || it == ' ' }.take(7) }, singleLine = true,
                                textStyle = MaterialTheme.typography.headlineMedium.copy(fontFamily = FontFamily.Monospace), placeholder = { Text("000 000") })
                        }
                        Spacer(Modifier.height(8.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(remember, { remember = it })
                            Text(s.rememberDevice, fontSize = 13.sp)
                        }
                        if (!remember) Text(s.onceOnly, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                },
                confirmButton = { Button(onClick = { p.answer.complete(CodeAnswer(code, remember)) },
                    enabled = code.count { it.isDigit() } == 6) { Text(s.ok) } },
                dismissButton = { TextButton(onClick = { p.answer.complete(null) }) { Text(s.cancel) } },
            )
        }
        is Prompt.ShowCode -> AlertDialog(
            onDismissRequest = {},
            title = { Text(s.showCodeTitle) },
            text = {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                    Text(s.showCodeBody(name, p.transfer.peerHost))
                    Spacer(Modifier.height(12.dp))
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        Text(p.code.substring(0, 3) + " " + p.code.substring(3), fontSize = 44.sp, fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace, color = MaterialTheme.colorScheme.primary)
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(s.showCodeNote, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            },
            confirmButton = { TextButton(onClick = { p.transfer.cancel(); state.prompts.remove(p) }) { Text(s.cancel) } },
        )
        is Prompt.Accept -> {
            var remember by remember(p) { mutableStateOf(p.rememberSuggested) }
            AlertDialog(
                onDismissRequest = {},
                title = { Text(if (p.files.isEmpty()) s.textTitle else s.offerTitle) },
                text = {
                    Column {
                        if (p.files.isEmpty()) Text(s.textFrom(name))
                        else {
                            Text(s.offerBody(name, p.files.size, s.size(p.files.sumOf { it.size })))
                            Spacer(Modifier.height(6.dp))
                            p.files.take(6).forEach { Text("• ${it.name}  (${s.size(it.size)})", fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                            if (p.files.size > 6) Text(s.andMore(p.files.size - 6), fontSize = 13.sp)
                        }
                        if (p.paired) {
                            Spacer(Modifier.height(8.dp))
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(remember, { remember = it })
                                Text(s.rememberDevice, fontSize = 13.sp)
                            }
                        }
                    }
                },
                confirmButton = { Button(onClick = { p.answer.complete(AcceptAnswer(true, remember)) }) { Text(s.accept) } },
                dismissButton = { TextButton(onClick = { p.answer.complete(AcceptAnswer(false, false)) }) { Text(s.decline) } },
            )
        }
        is Prompt.Text -> {
            var copied by remember(p) { mutableStateOf(false) }
            AlertDialog(
                onDismissRequest = { state.prompts.remove(p) },
                title = { Text(s.textTitle) },
                text = {
                    Column {
                        Text(s.textFrom(name), fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.height(6.dp))
                        SelectionContainer { Text(p.text) }
                    }
                },
                confirmButton = { Button(onClick = {
                    Toolkit.getDefaultToolkit().systemClipboard.setContents(StringSelection(p.text), null); copied = true
                }) { Text(if (copied) s.copied else s.copy) } },
                dismissButton = { TextButton(onClick = { state.prompts.remove(p) }) { Text(s.close) } },
            )
        }
    }
}

@Composable
private fun SettingsDialog(state: AppState, onClose: () -> Unit) {
    val s = state.s
    var alias by remember { mutableStateOf(state.settings.alias) }
    var folder by remember { mutableStateOf(state.settings.folder) }
    var auto by remember { mutableStateOf(state.settings.autoAccept) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(s.settings) },
        text = {
            Column(Modifier.width(480.dp)) {
                OutlinedTextField(alias, { alias = it.take(64) }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(s.deviceName) })
                Spacer(Modifier.height(10.dp))
                Text(s.receiveFolder, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("\u2066" + folder.path + "\u2069", Modifier.weight(1f), fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    TextButton(onClick = {
                        val ch = JFileChooser(folder).apply { fileSelectionMode = JFileChooser.DIRECTORIES_ONLY }
                        if (ch.showOpenDialog(null) == JFileChooser.APPROVE_OPTION) folder = ch.selectedFile
                    }) { Text(s.choose) }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(auto, { auto = it })
                    Text(s.autoAccept, fontSize = 13.sp)
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                Text(s.rememberedDevices, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                if (state.trusted.isEmpty()) Text(s.noRemembered, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                state.trusted.forEach { d ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("${typeIcon(d.type)} ${d.alias}", Modifier.weight(1f))
                        TextButton(onClick = { state.forget(d.id) }) { Text(s.forget, color = MaterialTheme.colorScheme.error) }
                    }
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
                Text("${s.about} · v${appVersion()}", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = { Button(onClick = {
            state.rename(alias); state.settings.folder = folder; state.setAutoAccept(auto); onClose()
        }) { Text(s.save) } },
        dismissButton = { TextButton(onClick = onClose) { Text(s.cancel) } },
    )
}
