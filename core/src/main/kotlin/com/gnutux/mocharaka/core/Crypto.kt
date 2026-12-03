package com.gnutux.mocharaka.core

import java.io.File
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.PublicKey
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** Small crypto helpers. Only algorithms that both the JDK and Android ship: EC P-256, ECDH, ECDSA, HMAC-SHA256, AES-GCM. */
object Crypto {
    val random = SecureRandom()

    fun newEcKeyPair(): KeyPair =
        KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1"), random) }.generateKeyPair()

    fun publicKey(encoded: ByteArray): PublicKey = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(encoded))
    fun privateKey(encoded: ByteArray): PrivateKey = KeyFactory.getInstance("EC").generatePrivate(PKCS8EncodedKeySpec(encoded))

    fun ecdh(mine: PrivateKey, theirs: PublicKey): ByteArray =
        KeyAgreement.getInstance("ECDH").run { init(mine); doPhase(theirs, true); generateSecret() }

    fun sign(key: PrivateKey, data: ByteArray): ByteArray =
        Signature.getInstance("SHA256withECDSA").run { initSign(key); update(data); sign() }

    fun verify(key: PublicKey, data: ByteArray, sig: ByteArray): Boolean = try {
        Signature.getInstance("SHA256withECDSA").run { initVerify(key); update(data); verify(sig) }
    } catch (e: Exception) {
        false
    }

    fun sha256(vararg parts: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").run {
        parts.forEach { update(it) }
        digest()
    }

    fun hmac(key: ByteArray, data: ByteArray): ByteArray =
        Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(data) }

    /** HKDF-SHA256 (RFC 5869). */
    fun hkdf(ikm: ByteArray, salt: ByteArray, info: String, length: Int): ByteArray {
        val prk = hmac(salt, ikm)
        val out = ByteArray(length)
        var t = ByteArray(0)
        var pos = 0
        var counter = 1
        while (pos < length) {
            t = hmac(prk, t + info.toByteArray() + byteArrayOf(counter.toByte()))
            val n = minOf(t.size, length - pos)
            System.arraycopy(t, 0, out, pos, n)
            pos += n
            counter++
        }
        return out
    }

    fun randomBytes(n: Int) = ByteArray(n).also { random.nextBytes(it) }

    fun constantTimeEquals(a: ByteArray, b: ByteArray) = MessageDigest.isEqual(a, b)

    fun hex(b: ByteArray) = b.joinToString("") { String.format(java.util.Locale.ROOT, "%02x", it) }
}

/**
 * The device's long-term identity: an EC key pair kept on disk.
 * Its fingerprint (a hash of the public key) is the device id that other devices remember.
 */
class Identity(val keyPair: KeyPair) {
    val publicEncoded: ByteArray = keyPair.public.encoded
    val id: String = fingerprint(publicEncoded)

    companion object {
        fun fingerprint(publicEncoded: ByteArray): String = Crypto.hex(Crypto.sha256(publicEncoded)).substring(0, 32)

        /** Loads the identity from [dir], creating it the first time. */
        fun loadOrCreate(dir: File): Identity {
            dir.mkdirs()
            ownerOnly(dir, isDir = true)
            val priv = File(dir, "identity.key")
            val pub = File(dir, "identity.pub")
            if (priv.isFile && pub.isFile) {
                try {
                    return Identity(KeyPair(Crypto.publicKey(pub.readBytes()), Crypto.privateKey(priv.readBytes())))
                } catch (_: Exception) {
                    // damaged files: make a new identity (other devices will ask for the code again)
                }
            }
            val kp = Crypto.newEcKeyPair()
            writeAtomic(pub, kp.public.encoded)
            writeAtomic(priv, kp.private.encoded)
            ownerOnly(priv, isDir = false)
            return Identity(kp)
        }
    }
}

/** Only this user may read the file (private key, remembered devices). Ignored where not supported. */
internal fun ownerOnly(f: File, isDir: Boolean) {
    try {
        val perms = if (isDir) "rwx------" else "rw-------"
        java.nio.file.Files.setPosixFilePermissions(f.toPath(), java.nio.file.attribute.PosixFilePermissions.fromString(perms))
    } catch (_: Exception) {
        f.setReadable(false, false); f.setReadable(true, true)
        f.setWritable(false, false); f.setWritable(true, true)
    }
}

internal fun writeAtomic(file: File, data: ByteArray) {
    val tmp = File(file.parentFile, file.name + ".tmp")
    tmp.delete()
    tmp.createNewFile()
    ownerOnly(tmp, isDir = false)     // private before any byte is written
    tmp.writeBytes(data)
    if (!tmp.renameTo(file)) {
        file.delete()
        if (!tmp.renameTo(file)) throw java.io.IOException("cannot write $file")
    }
}
