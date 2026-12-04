package me.amirali.greenbit.synccore

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** One HTTP exchange. Swappable so tests can run against an in-memory relay. */
fun interface Http {
    fun exchange(method: String, url: String, headers: Map<String, String>, body: String?): HttpResponse
}

class HttpResponse(val status: Int, val headers: Map<String, String>, val body: String)

/** HttpURLConnection works the same on Android and the JVM (no extra libraries). */
object UrlConnectionHttp : Http {
    override fun exchange(method: String, url: String, headers: Map<String, String>, body: String?): HttpResponse {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = 15_000
            c.readTimeout = 30_000
            c.useCaches = false
            headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
            if (body != null) {
                c.doOutput = true
                c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = c.responseCode
            val text = (if (status >= 400) c.errorStream else c.inputStream)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
            val h = c.headerFields.filterKeys { it != null }.mapKeys { it.key.lowercase() }.mapValues { it.value.firstOrNull() ?: "" }
            return HttpResponse(status, h, text)
        } finally {
            c.disconnect()
        }
    }
}

/** The relay's answer to a pull. */
sealed interface Pull {
    data class Data(val etag: String, val data: String) : Pull
    data object NotModified : Pull
    data object Empty : Pull
}

/** The relay's answer to a push. */
sealed interface Push {
    data class Saved(val etag: String) : Push
    data object Conflict : Push
    data object TooLarge : Push
}

class RelayException(message: String, val status: Int = 0) : IOException(message)

/** Client for api/sync (server/relay.ts). Same requests as the web engine. */
class RelayClient(private val url: String, private val relayKey: String, private val http: Http = UrlConnectionHttp) {
    private val auth = mapOf("authorization" to "Bearer $relayKey")

    fun pull(ifNoneMatch: String?): Pull {
        val res = call("GET", auth + (ifNoneMatch?.let { mapOf("if-none-match" to it) } ?: emptyMap()), null)
        return when (res.status) {
            200 -> {
                val o = Json.parseToJsonElement(res.body).jsonObject
                Pull.Data(o.getValue("etag").jsonPrimitive.content, o.getValue("data").jsonPrimitive.content)
            }
            304 -> Pull.NotModified
            204 -> Pull.Empty
            else -> throw RelayException("The sync relay had a problem (${res.status}).", res.status)
        }
    }

    /** ifMatch null = create only if absent; force = overwrite unconditionally (after merging the latest copy). */
    fun push(data: String, ifMatch: String?, force: Boolean): Push {
        val body = buildJsonObject {
            put("data", JsonPrimitive(data))
            if (force) put("force", JsonPrimitive(true)) else put("ifMatch", ifMatch?.let { JsonPrimitive(it) } ?: JsonNull)
        }.toString()
        val res = call("PUT", auth + ("content-type" to "application/json"), body)
        return when (res.status) {
            200 -> Push.Saved(Json.parseToJsonElement(res.body).jsonObject.getValue("etag").jsonPrimitive.content)
            409, 412 -> Push.Conflict
            413 -> Push.TooLarge
            else -> throw RelayException("The sync relay had a problem (${res.status}).", res.status)
        }
    }

    private fun call(method: String, headers: Map<String, String>, body: String?): HttpResponse =
        try {
            http.exchange(method, url, headers + ("cache-control" to "no-store"), body)
        } catch (e: IOException) {
            if (e is RelayException) throw e
            throw RelayException("Couldn’t reach the sync relay.")
        }
}
