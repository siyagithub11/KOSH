package app.kosh.agent

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Stores the enrollment state. The device token is encrypted with an AES key that lives in the
 * Android Keystore and never leaves it. Uninstalling the app deletes both.
 */
class TokenStore(context: Context) {
    private val prefs = context.getSharedPreferences("kosh", Context.MODE_PRIVATE)

    data class Enrollment(val deviceId: String, val token: String, val reportsTo: String)

    fun load(): Enrollment? {
        val id = prefs.getString(KEY_ID, null) ?: return null
        val enc = prefs.getString(KEY_TOKEN, null) ?: return null
        val to = prefs.getString(KEY_REPORTS_TO, null) ?: return null
        return runCatching { Enrollment(id, decrypt(enc), to) }.getOrNull()
    }

    fun save(e: Enrollment) {
        prefs.edit()
            .putString(KEY_ID, e.deviceId)
            .putString(KEY_TOKEN, encrypt(e.token))
            .putString(KEY_REPORTS_TO, e.reportsTo)
            .apply()
    }

    fun clear() {
        prefs.edit().clear().apply()
        runCatching { keyStore().deleteEntry(ALIAS) }
    }

    var lastReportAt: Long
        get() = prefs.getLong(KEY_LAST_REPORT, 0L)
        set(v) = prefs.edit().putLong(KEY_LAST_REPORT, v).apply()

    var lastError: String?
        get() = prefs.getString(KEY_LAST_ERROR, null)
        set(v) = prefs.edit().putString(KEY_LAST_ERROR, v).apply()

    var paused: Boolean
        get() = prefs.getBoolean(KEY_PAUSED, false)
        set(v) = prefs.edit().putBoolean(KEY_PAUSED, v).apply()

    /** Last consent set the server confirmed, shown on the status screen and notification. */
    var consents: Set<String>
        get() = prefs.getStringSet(KEY_CONSENTS, setOf("health")) ?: setOf("health")
        set(v) = prefs.edit().putStringSet(KEY_CONSENTS, v).apply()

    private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun key(): SecretKey {
        (keyStore().getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    private fun encrypt(plain: String): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        val out = c.iv + c.doFinal(plain.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(out, Base64.NO_WRAP)
    }

    private fun decrypt(payload: String): String {
        val raw = Base64.decode(payload, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12))
        return String(c.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8)
    }

    companion object {
        private const val ALIAS = "kosh_device_token_key"
        private const val KEY_ID = "device_id"
        private const val KEY_TOKEN = "device_token"
        private const val KEY_REPORTS_TO = "reports_to"
        private const val KEY_LAST_REPORT = "last_report_at"
        private const val KEY_LAST_ERROR = "last_error"
        private const val KEY_PAUSED = "paused"
        private const val KEY_CONSENTS = "consents"
    }
}
