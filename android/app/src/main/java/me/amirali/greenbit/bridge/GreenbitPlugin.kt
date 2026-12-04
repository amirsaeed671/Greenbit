package me.amirali.greenbit.bridge

import android.Manifest
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import me.amirali.greenbit.mirror.MirrorDb
import me.amirali.greenbit.mirror.Rec
import me.amirali.greenbit.reminders.Reminders
import me.amirali.greenbit.sync.Changes
import me.amirali.greenbit.sync.MirrorLocalStore
import me.amirali.greenbit.sync.NativeSyncConfig
import me.amirali.greenbit.sync.SeedStore
import me.amirali.greenbit.sync.SyncScheduler

/**
 * The bridge the web app calls (src/platform/android.ts): mirror reads and writes, the sync
 * handoff, and notification permission. Capacitor runs these methods off the main thread.
 */
@CapacitorPlugin(name = "Greenbit", permissions = [Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])])
class GreenbitPlugin : Plugin() {

    companion object {
        @Volatile private var instance: GreenbitPlugin? = null

        /** A widget, popup or native sync changed the mirror: the open app pulls the changes. */
        fun notifyMirrorChanged() {
            instance?.notifyListeners("mirrorChanged", JSObject())
        }
    }

    override fun load() {
        instance = this
    }

    private val db get() = MirrorDb.get(context)
    private fun args(call: PluginCall): JsonObject = Json.parseToJsonElement(call.data.toString()).jsonObject
    private fun resolve(call: PluginCall, o: JsonObject) = call.resolve(JSObject(o.toString()))
    private fun Rec.toJs() = JsonObject(mapOf("tbl" to JsonPrimitive(tbl), "id" to JsonPrimitive(id), "hlc" to JsonPrimitive(hlc), "rec" to json))

    @PluginMethod
    fun mirrorPut(call: PluginCall) {
        val recs = (args(call)["records"] as? JsonArray).orEmpty().map { it.jsonObject }.map { r ->
            val tbl = r.getValue("tbl").jsonPrimitive.content
            val hlc = r.getValue("hlc").jsonPrimitive.content
            val rec = r.getValue("rec").jsonObject
            Rec(tbl, r.getValue("id").jsonPrimitive.content, hlc, if (tbl == Rec.SETTINGS) rec else JsonObject(rec + ("hlc" to JsonPrimitive(hlc))))
        }
        if (db.put(recs).isNotEmpty()) Changes.afterAppPush(context)
        call.resolve()
    }

    @PluginMethod
    fun mirrorIndex(call: PluginCall) {
        resolve(call, JsonObject(mapOf("index" to JsonObject(db.index().mapValues { (_, m) -> JsonObject(m.mapValues { JsonPrimitive(it.value) }) }))))
    }

    @PluginMethod
    fun mirrorGet(call: PluginCall) {
        val keys = (args(call)["keys"] as? JsonArray).orEmpty().map { it.jsonObject }.map { it.getValue("tbl").jsonPrimitive.content to it.getValue("id").jsonPrimitive.content }
        resolve(call, JsonObject(mapOf("records" to JsonArray(db.get(keys).map { it.toJs() }))))
    }

    @PluginMethod
    fun mirrorChanges(call: PluginCall) {
        val since = args(call)["since"]?.jsonPrimitive?.long ?: 0
        val (seq, recs) = db.changesSince(since)
        resolve(call, JsonObject(mapOf("seq" to JsonPrimitive(seq), "records" to JsonArray(recs.map { it.toJs() }))))
    }

    @PluginMethod
    fun setDevice(call: PluginCall) {
        args(call)["deviceId"]?.jsonPrimitive?.content?.let(db::setDeviceId)
        call.resolve()
    }

    /** The app joined, left or renamed: keep the seed (Keystore-encrypted) and identity for native sync. */
    @PluginMethod
    fun setSync(call: PluginCall) {
        val c = args(call)["config"]
        val next = if (c == null || c is JsonNull) null else c.jsonObject.let { o ->
            NativeSyncConfig(o.getValue("seed").jsonPrimitive.content, o.getValue("deviceId").jsonPrimitive.content, o.getValue("deviceName").jsonPrimitive.content, o.getValue("relayUrl").jsonPrimitive.content)
        }
        val prev = SeedStore.load(context)
        SeedStore.save(context, next)
        // A different chain or relay: the saved version tag means nothing there.
        if (next == null || prev?.seed != next.seed || prev.relayUrl != next.relayUrl) MirrorLocalStore.resetCursor(db)
        next?.let { db.setDeviceId(it.deviceId) }
        SyncScheduler.ensurePeriodic(context)
        Changes.refreshSoon(context, 0)
        call.resolve()
    }

    private fun permissionState(): String {
        if (Build.VERSION.SDK_INT < 33) return if (NotificationManagerCompat.from(context).areNotificationsEnabled()) "granted" else "denied"
        return when (getPermissionState("notifications")) {
            PermissionState.GRANTED -> "granted"
            PermissionState.DENIED -> "denied"
            else -> "default"
        }
    }

    @PluginMethod
    fun notificationPermission(call: PluginCall) = call.resolve(JSObject().put("state", permissionState()))

    @PluginMethod
    fun requestNotifications(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("state", permissionState()))
            return
        }
        requestPermissionForAlias("notifications", call, "onNotificationPermission")
    }

    @PermissionCallback
    private fun onNotificationPermission(call: PluginCall) {
        call.resolve(JSObject().put("state", permissionState()))
        Changes.refreshSoon(context, 0)
    }

    @PluginMethod
    fun testNotification(call: PluginCall) = call.resolve(JSObject().put("shown", Reminders.showTest(context)))
}
