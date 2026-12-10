package io.github.salehgnutux.sharik

import android.app.Activity
import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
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

    /** fresh: being turned on, with a new key. done once, with "ok", "cancel", "changed" or "no". On the main thread. */
    fun ask(act: Activity, fresh: Boolean, title: String, text: String, cancel: String, done: (String) -> Unit) {
        if (Build.VERSION.SDK_INT < 28) return done("no")
        when (state(act)) { "ok" -> {}; "none" -> { forget(); return done(if (fresh) "no" else "changed") }; else -> return done("no") }
        var said = false
        val say = { r: String -> if (!said) { said = true; open = null; done(r) } }
        val cipher = try {
            if (fresh) { forget(); make() }
            val k = store().getKey(KEY, null) as? SecretKey ?: return say("changed")
            Cipher.getInstance(MODE).apply { init(Cipher.ENCRYPT_MODE, k) }
        } catch (e: KeyPermanentlyInvalidatedException) { forget(); return say("changed") } catch (e: Exception) { return say("no") }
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
