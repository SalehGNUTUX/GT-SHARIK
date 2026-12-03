package com.gnutux.mocharaka.core

import java.io.File
import java.util.Base64
import java.util.Properties

/** A device the user chose to remember: no code is asked between the two again. */
data class TrustedDevice(val id: String, val alias: String, val type: DeviceType, val publicKey: ByteArray, val since: Long) {
    override fun equals(other: Any?) = other is TrustedDevice && other.id == id
    override fun hashCode() = id.hashCode()
}

interface TrustStore {
    fun isTrusted(id: String, publicKey: ByteArray): Boolean
    fun add(device: TrustedDevice)
    fun remove(id: String)
    fun all(): List<TrustedDevice>
}

/** Keeps remembered devices in a small properties file. */
class FileTrustStore(private val file: File) : TrustStore {
    private val lock = Any()
    private var cache: MutableMap<String, TrustedDevice> = load()

    private fun load(): MutableMap<String, TrustedDevice> {
        val out = linkedMapOf<String, TrustedDevice>()
        if (!file.isFile) return out
        val p = Properties()
        try { file.inputStream().use { p.load(it) } } catch (_: Exception) { return out }
        for (key in p.stringPropertyNames()) {
            val parts = p.getProperty(key).split('|')
            if (parts.size < 4) continue
            try {
                val pub = Base64.getDecoder().decode(parts[0])
                if (Identity.fingerprint(pub) != key) continue
                out[key] = TrustedDevice(key, String(Base64.getDecoder().decode(parts[1])), DeviceType.of(parts[2]), pub, parts[3].toLong())
            } catch (_: Exception) {
            }
        }
        return out
    }

    private fun save() {
        val p = Properties()
        val enc = Base64.getEncoder()
        cache.values.forEach {
            p.setProperty(it.id, listOf(enc.encodeToString(it.publicKey), enc.encodeToString(it.alias.toByteArray()), it.type.name, it.since).joinToString("|"))
        }
        file.parentFile?.mkdirs()
        val bytes = java.io.ByteArrayOutputStream().also { p.store(it, "GT-MOCHARAKA remembered devices") }.toByteArray()
        writeAtomic(file, bytes)
    }

    override fun isTrusted(id: String, publicKey: ByteArray) = synchronized(lock) {
        cache[id]?.publicKey?.contentEquals(publicKey) == true
    }

    override fun add(device: TrustedDevice) = synchronized(lock) { cache[device.id] = device; save() }
    override fun remove(id: String) = synchronized(lock) { if (cache.remove(id) != null) save() }
    override fun all() = synchronized(lock) { cache.values.toList() }
}

/** For tests and for "never remember" setups. */
class MemoryTrustStore : TrustStore {
    private val map = java.util.concurrent.ConcurrentHashMap<String, TrustedDevice>()
    override fun isTrusted(id: String, publicKey: ByteArray) = map[id]?.publicKey?.contentEquals(publicKey) == true
    override fun add(device: TrustedDevice) { map[device.id] = device }
    override fun remove(id: String) { map.remove(id) }
    override fun all() = map.values.toList()
}
