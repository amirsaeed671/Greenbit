package me.amirali.greenbit.core

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.concurrent.futures.await
import androidx.javascriptengine.JavaScriptIsolate
import androidx.javascriptengine.JavaScriptSandbox
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class CoreException(message: String) : Exception(message)

/** Somewhere to run JavaScript. */
private interface JsEngine {
    suspend fun eval(code: String): String
    fun close()
}

/** androidx.javascriptengine: an isolated V8 process, no UI. */
private class SandboxEngine(private val sandbox: JavaScriptSandbox, private val isolate: JavaScriptIsolate) : JsEngine {
    override suspend fun eval(code: String): String = isolate.evaluateJavaScriptAsync(code).await()
    override fun close() {
        runCatching { isolate.close() }
        runCatching { sandbox.close() }
    }

    companion object {
        suspend fun create(context: Context): SandboxEngine? {
            if (!JavaScriptSandbox.isSupported()) return null
            val sandbox = JavaScriptSandbox.createConnectedInstanceAsync(context.applicationContext).await()
            // State can be megabytes; without this feature results are capped by Binder's 1 MB limit.
            if (!sandbox.isFeatureSupported(JavaScriptSandbox.JS_FEATURE_EVALUATE_WITHOUT_TRANSACTION_LIMIT)) {
                sandbox.close()
                return null
            }
            return SandboxEngine(sandbox, sandbox.createIsolate())
        }
    }
}

/** Fallback where JavaScriptSandbox isn't available: an off-screen system WebView (which Capacitor needs anyway). */
private class WebViewEngine private constructor(private val web: WebView) : JsEngine {
    override suspend fun eval(code: String): String = withContext(Dispatchers.Main) {
        suspendCancellableCoroutine { cont ->
            web.evaluateJavascript(code) { raw ->
                // evaluateJavascript returns the result JSON-encoded: a string comes back quoted.
                val s = runCatching { Json.parseToJsonElement(raw ?: "null").jsonPrimitive.content }.getOrNull()
                if (s == null) cont.resumeWithException(CoreException("core.js returned no result")) else cont.resume(s)
            }
        }
    }

    override fun close() {
        Handler(Looper.getMainLooper()).post { web.destroy() }
    }

    companion object {
        @SuppressLint("SetJavaScriptEnabled")
        suspend fun create(context: Context): WebViewEngine = withContext(Dispatchers.Main) {
            val web = WebView(context.applicationContext)
            web.settings.javaScriptEnabled = true
            web.settings.allowFileAccess = false
            web.settings.allowContentAccess = false
            web.settings.blockNetworkLoads = true
            suspendCancellableCoroutine { cont ->
                web.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView, url: String) {
                        if (cont.isActive) cont.resume(Unit)
                    }
                }
                web.loadDataWithBaseURL(null, "<!doctype html><title>core</title>", "text/html", "utf-8", null)
            }
            WebViewEngine(web)
        }
    }
}

/**
 * Runs core.js (built from core-bundle/, the web app's own logic) so widgets and popups parse,
 * sort, complete and merge exactly like the app. JSON in, JSON out. Started lazily, kept warm
 * for a minute after the last call, then closed.
 */
object CoreEngine {
    private val mutex = Mutex()
    private var engine: JsEngine? = null
    private val handler = Handler(Looper.getMainLooper())
    // Closes only if no call holds the engine; a call in progress re-arms the closer when it ends.
    private val closer = Runnable { if (mutex.tryLock()) try { closeNow() } finally { mutex.unlock() } }
    private const val KEEP_WARM_MS = 60_000L
    private const val START_TIMEOUT_MS = 20_000L
    private const val CALL_TIMEOUT_MS = 30_000L

    /** Which engine is in use, for diagnostics: "sandbox", "webview" or "none". */
    @Volatile var kind = "none"
        private set

    suspend fun call(context: Context, name: String, vararg args: Any?): JsonElement {
        val argsJson = Json.encodeToString(JsonElement.serializer(), kotlinx.serialization.json.JsonArray(args.map(::toJson)))
        val raw = mutex.withLock {
            handler.removeCallbacks(closer)
            try {
                val e = engine ?: (withTimeoutOrNull(START_TIMEOUT_MS) { start(context) } ?: throw CoreException("core.js didn't start")).also { engine = it }
                // The arguments travel as one JSON string literal, parsed inside the engine.
                // Bounded: a stalled engine must not hold the lock (and every widget refresh) forever.
                withTimeoutOrNull(CALL_TIMEOUT_MS) { e.eval("GreenbitCore.call(${JsonPrimitive(name)}, ${JsonPrimitive(argsJson)})") }
                    ?: throw CoreException("core.js didn't answer ($name)")
            } catch (t: Throwable) {
                closeNow()
                throw t
            } finally {
                handler.postDelayed(closer, KEEP_WARM_MS)
            }
        }
        val o = Json.parseToJsonElement(raw).jsonObject
        o["error"]?.let { throw CoreException(it.jsonPrimitive.content) }
        return o["ok"] ?: kotlinx.serialization.json.JsonNull
    }

    suspend fun callObject(context: Context, name: String, vararg args: Any?): JsonObject = call(context, name, *args).jsonObject

    private suspend fun start(context: Context): JsEngine {
        val code = context.assets.open("core.js").use { it.readBytes().toString(Charsets.UTF_8) }
        val sandbox = runCatching { SandboxEngine.create(context) }.getOrNull()
        val e: JsEngine = sandbox ?: WebViewEngine.create(context)
        kind = if (sandbox != null) "sandbox" else "webview"
        e.eval("$code\n;'ready'")
        return e
    }

    private fun closeNow() {
        engine?.close()
        engine = null
        kind = "none"
    }

    private fun toJson(v: Any?): JsonElement = when (v) {
        null -> kotlinx.serialization.json.JsonNull
        is JsonElement -> v
        is String -> JsonPrimitive(v)
        is Number -> JsonPrimitive(v)
        is Boolean -> JsonPrimitive(v)
        else -> error("Unsupported argument type ${v::class}")
    }
}
