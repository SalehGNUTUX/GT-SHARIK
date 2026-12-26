package io.github.salehgnutux.sharik

import android.app.Activity
import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * The app's lock opened by a fingerprint (Settings, privacy). Android asks and answers; Sharik never sees the fingerprint.
 * The answer counts only if it frees a key kept in the phone's secure hardware, made when the person turned this on:
 * a finger added to the phone later destroys that key, so it does not open Sharik until the password is given again.
 */
object Bio {
    private const val KEY = "sharik-lock"
    private const val MODE = "AES/GCM/NoPadding"
    private var open: CancellationSignal? = null

    /** "ok", "none" (no fingerprint set up on the phone), "weak" (a sensor that cannot guard a key) or "no" (no such sensor, or Android is too old). */
    fun state(c: Context): String {
        if (Build.VERSION.SDK_INT < 28) return "no"
        if (Build.VERSION.SDK_INT < 29) {
            @Suppress("DEPRECATION") val f = c.getSystemService(android.hardware.fingerprint.FingerprintManager::class.java)
            @Suppress("DEPRECATION") return when { f == null || !f.isHardwareDetected -> "no"; !f.hasEnrolledFingerprints() -> "none"; else -> "ok" }
        }
        val m = c.getSystemService(BiometricManager::class.java) ?: return "no"
        @Suppress("DEPRECATION")
        val r = if (Build.VERSION.SDK_INT >= 30) m.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) else m.canAuthenticate()
        return when (r) { BiometricManager.BIOMETRIC_SUCCESS -> "ok"; BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none"
            else -> if (Build.VERSION.SDK_INT >= 30 && m.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK).let { it == BiometricManager.BIOMETRIC_SUCCESS || it == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED }) "weak" else "no" }
    }

    private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    fun forget() { runCatching { store().deleteEntry(KEY) } }

    private fun make() {
        val b = KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256)
            .setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true)
        if (Build.VERSION.SDK_INT >= 30) b.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(b.build()) }.generateKey()
    }

    /** The key that a real fingerprint frees: null with the reason given to done ("changed" or "no"). */
    private fun cipher(fresh: Boolean, done: (String) -> Unit): Cipher? = try {
        if (fresh) { forget(); make() }
        val k = store().getKey(KEY, null) as? SecretKey
        if (k == null) { done("changed"); null } else Cipher.getInstance(MODE).apply { init(Cipher.ENCRYPT_MODE, k) }
    } catch (e: KeyPermanentlyInvalidatedException) { forget(); done("changed"); null } catch (e: Exception) { done("no"); null }

    fun stop() { open?.cancel(); open = null }

    // ------------------------------------------------------------------ 2.5.3: the encrypted data opened by the fingerprint
    // The app's storage key (vault.js) wrapped by a second key in the secure hardware. That key works only for 30 seconds
    // after a strong fingerprint (on Android 9 and 10 also after the phone's own PIN, a choice Android makes there), and
    // a finger added to the phone later destroys it, as the lock's key. Nothing of it can be read out of the hardware.
    private const val VAULT = "sharik-vault"
    private const val VAULT_SECS = 30

    fun vaultForget() { runCatching { store().deleteEntry(VAULT) } }

    @Suppress("DEPRECATION")
    private fun makeVault(): SecretKey {
        val b = KeyGenParameterSpec.Builder(VAULT, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256)
            .setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true)
        if (Build.VERSION.SDK_INT >= 30) b.setUserAuthenticationParameters(VAULT_SECS, KeyProperties.AUTH_BIOMETRIC_STRONG)
        else b.setUserAuthenticationValidityDurationSeconds(VAULT_SECS)
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(b.build()) }.generateKey()
    }

    /** The storage key (base64, 32 bytes) wrapped with a new hardware key: base64 of iv + ciphertext, or "" (not now, or not here). */
    fun vaultWrap(b64: String): String = try {
        if (Build.VERSION.SDK_INT < 28) "" else {
            val raw = android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
            if (raw.size != 32) "" else {
                vaultForget()
                val c = Cipher.getInstance(MODE).apply { init(Cipher.ENCRYPT_MODE, makeVault()) }
                c.updateAAD("gt-sharik vault bio v1".toByteArray())
                val ct = c.doFinal(raw); raw.fill(0)
                android.util.Base64.encodeToString(c.iv + ct, android.util.Base64.NO_WRAP)
            }
        }
    } catch (e: Exception) { vaultForget(); "" }

    /** The storage key back (base64), right after a fingerprint: "" when the time is over, the key is gone, or anything else. */
    fun vaultOpen(b64: String): String = try {
        val k = store().getKey(VAULT, null) as? SecretKey
        val box = android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
        if (k == null || box.size < 12 + 32 + 16) "" else {
            val c = Cipher.getInstance(MODE).apply { init(Cipher.DECRYPT_MODE, k, javax.crypto.spec.GCMParameterSpec(128, box, 0, 12)) }
            c.updateAAD("gt-sharik vault bio v1".toByteArray())
            val raw = c.doFinal(box, 12, box.size - 12)
            val out = android.util.Base64.encodeToString(raw, android.util.Base64.NO_WRAP); raw.fill(0); out
        }
    } catch (e: KeyPermanentlyInvalidatedException) { vaultForget(); "" } catch (e: Exception) { "" }

    /**
     * Waits for a finger on the sensor without covering the screen, so the pattern or the password can be given meanwhile.
     * miss: a finger that is not one of the phone's. done once: "ok", "cancel", "changed", "lockout" (too many tries, for a
     * while), or "prompt" where this phone lets only its own question read the finger (a sensor under the screen).
     */
    @Suppress("DEPRECATION")
    fun listen(act: Activity, miss: () -> Unit, done: (String) -> Unit) {
        if (Build.VERSION.SDK_INT < 28) return done("no")
        when (state(act)) { "ok" -> {}; "none" -> { forget(); return done("changed") }; else -> return done("no") }
        val f = act.getSystemService(android.hardware.fingerprint.FingerprintManager::class.java)
        if (f == null || !f.isHardwareDetected || !f.hasEnrolledFingerprints()) return done("prompt")
        var said = false
        val say = { r: String -> if (!said) { said = true; open = null; done(r) } }
        val c = cipher(false, say) ?: return
        open?.cancel()
        val sig = CancellationSignal(); open = sig
        try {
            f.authenticate(android.hardware.fingerprint.FingerprintManager.CryptoObject(c), sig, 0, object : android.hardware.fingerprint.FingerprintManager.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(r: android.hardware.fingerprint.FingerprintManager.AuthenticationResult?) {
                    say(if (runCatching { r?.cryptoObject?.cipher?.doFinal(ByteArray(16)) != null }.getOrDefault(false)) "ok" else "no")
                }
                override fun onAuthenticationFailed() { miss() }
                override fun onAuthenticationError(code: Int, msg: CharSequence?) {
                    say(when (code) {
                        android.hardware.fingerprint.FingerprintManager.FINGERPRINT_ERROR_LOCKOUT, android.hardware.fingerprint.FingerprintManager.FINGERPRINT_ERROR_LOCKOUT_PERMANENT -> "lockout"
                        android.hardware.fingerprint.FingerprintManager.FINGERPRINT_ERROR_CANCELED, android.hardware.fingerprint.FingerprintManager.FINGERPRINT_ERROR_USER_CANCELED -> "cancel"
                        else -> "prompt"
                    })
                }
            }, Handler(Looper.getMainLooper()))
        } catch (e: Exception) { say("prompt") }
    }

    /** fresh: being turned on, with a new key. done once, with "ok", "cancel", "changed" or "no". On the main thread. */
    fun ask(act: Activity, fresh: Boolean, title: String, text: String, cancel: String, done: (String) -> Unit) {
        if (Build.VERSION.SDK_INT < 28) return done("no")
        when (state(act)) { "ok" -> {}; "none" -> { forget(); return done(if (fresh) "no" else "changed") }; else -> return done("no") }
        var said = false
        val say = { r: String -> if (!said) { said = true; open = null; done(r) } }
        val cipher = cipher(fresh, say) ?: return
        open?.cancel()
        val sig = CancellationSignal(); open = sig
        val b = BiometricPrompt.Builder(act).setTitle(title).setSubtitle(text).setNegativeButton(cancel, act.mainExecutor) { _, _ -> say("cancel") }
        if (Build.VERSION.SDK_INT >= 29) b.setConfirmationRequired(false)
        if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
        try {
            b.build().authenticate(BiometricPrompt.CryptoObject(cipher), sig, act.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult?) {
                    // the key works only now, after a real fingerprint
                    val ok = runCatching { r?.cryptoObject?.cipher?.doFinal(ByteArray(16)) != null }.getOrDefault(false)
                    if (!ok && fresh) forget()
                    say(if (ok) "ok" else "no")
                }
                override fun onAuthenticationError(code: Int, msg: CharSequence?) { if (fresh) forget(); say("cancel") }
            })
        } catch (e: Exception) { say("no") }
    }
}
