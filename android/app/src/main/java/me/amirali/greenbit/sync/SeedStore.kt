package me.amirali.greenbit.sync

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** What the app hands over when sync is on (see handOffToNative in src/sync/engine.ts). */
data class NativeSyncConfig(val seed: String, val deviceId: String, val deviceName: String, val relayUrl: String) {
    fun toJson(): String = JsonObject(mapOf("seed" to JsonPrimitive(seed), "deviceId" to JsonPrimitive(deviceId), "deviceName" to JsonPrimitive(deviceName), "relayUrl" to JsonPrimitive(relayUrl))).toString()

    companion object {
        fun fromJson(s: String): NativeSyncConfig {
            val o = Json.parseToJsonElement(s).jsonObject
            fun f(k: String) = o.getValue(k).jsonPrimitive.content
            return NativeSyncConfig(f("seed"), f("deviceId"), f("deviceName"), f("relayUrl"))
        }
    }
}

/**
 * The sync code, encrypted with a key that lives in the Android Keystore and never leaves it.
 * Wiped when this device leaves sync.
 */
object SeedStore {
    private const val ALIAS = "greenbit-sync-seed"
    private const val PREFS = "greenbit-sync"
    private const val KEY = "config"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    fun save(context: Context, config: NativeSyncConfig?) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (config == null) {
            prefs.edit().remove(KEY).apply()
            return
        }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val ct = cipher.doFinal(config.toJson().toByteArray())
        prefs.edit().putString(KEY, Base64.encodeToString(cipher.iv + ct, Base64.NO_WRAP)).apply()
    }

    fun has(context: Context): Boolean = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).contains(KEY)

    fun load(context: Context): NativeSyncConfig? {
        val stored = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return null
        return runCatching {
            val bytes = Base64.decode(stored, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
            NativeSyncConfig.fromJson(cipher.doFinal(bytes, 12, bytes.size - 12).toString(Charsets.UTF_8))
        }.getOrNull()
    }
}
