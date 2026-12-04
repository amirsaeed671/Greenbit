package me.amirali.greenbit.synccore

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.security.SecureRandom
import java.util.Base64
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** base64url without padding, as in src/sync/crypto.ts. */
object B64u {
    private val enc = Base64.getUrlEncoder().withoutPadding()
    private val dec = Base64.getUrlDecoder()
    fun encode(bytes: ByteArray): String = enc.encodeToString(bytes)
    fun decode(s: String): ByteArray = dec.decode(s.trimEnd('='))
}

internal fun ByteArray.hex(): String = joinToString("") { "%02x".format(it) }

/** What a sync chain's 32-byte seed derives (same as deriveKeys in src/sync/crypto.ts). */
class ChainKeys(val relayKey: String, val encKey: ByteArray, val fingerprint: String)

/**
 * Sync chain crypto, byte-for-byte compatible with the web app:
 * HKDF-SHA256 (salt "greenbit-sync-v1"), JSON → gzip → AES-256-GCM, base64url(iv ‖ ciphertext ‖ tag).
 */
object SyncCrypto {
    private val SALT = "greenbit-sync-v1".toByteArray()
    private val random = SecureRandom()

    /** RFC 5869 HKDF with SHA-256. */
    fun hkdf(ikm: ByteArray, info: String, length: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(SALT, "HmacSHA256"))
        val prk = mac.doFinal(ikm)
        mac.init(SecretKeySpec(prk, "HmacSHA256"))
        val out = ByteArrayOutputStream()
        var t = ByteArray(0)
        var i = 1
        while (out.size() < length) {
            mac.update(t)
            mac.update(info.toByteArray())
            mac.update(i.toByte())
            t = mac.doFinal()
            out.write(t)
            i++
        }
        return out.toByteArray().copyOf(length)
    }

    fun deriveKeys(seed: ByteArray): ChainKeys {
        require(seed.size == 32) { "A sync seed is 32 bytes" }
        val fp = hkdf(seed, "fingerprint", 4).hex().uppercase()
        return ChainKeys(
            relayKey = hkdf(seed, "relay-key", 32).hex(),
            encKey = hkdf(seed, "encryption-key", 32),
            fingerprint = "${fp.substring(0, 4)}-${fp.substring(4)}",
        )
    }

    /** `iv` is only passed by tests; real seals always use a fresh random IV. */
    fun seal(key: ByteArray, json: String, iv: ByteArray = ByteArray(12).also { random.nextBytes(it) }): String {
        require(iv.size == 12)
        val zipped = ByteArrayOutputStream().also { b -> GZIPOutputStream(b).use { it.write(json.toByteArray(Charsets.UTF_8)) } }.toByteArray()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
        return B64u.encode(iv + cipher.doFinal(zipped))
    }

    /** Throws if the key is wrong or the data was tampered with. */
    fun open(key: ByteArray, sealed: String): String {
        val bytes = B64u.decode(sealed)
        require(bytes.size > 12 + 16) { "Sealed data is too short" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, bytes, 0, 12))
        val zipped = cipher.doFinal(bytes, 12, bytes.size - 12)
        return GZIPInputStream(ByteArrayInputStream(zipped)).use { it.readBytes() }.toString(Charsets.UTF_8)
    }
}
