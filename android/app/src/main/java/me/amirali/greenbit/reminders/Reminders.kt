package me.amirali.greenbit.reminders

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import me.amirali.greenbit.GreenbitApp
import me.amirali.greenbit.MainActivity
import me.amirali.greenbit.R
import me.amirali.greenbit.Time
import me.amirali.greenbit.core.CoreEngine
import me.amirali.greenbit.mirror.MirrorDb
import me.amirali.greenbit.mirror.Ops
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Task reminders scheduled natively from the mirror (plan §3.6), so they fire on time whether a
 * task was changed in the app, a widget or by background sync, with the app closed.
 */
object Reminders {
    const val CHANNEL = "reminders"
    private const val CODES = "reminders:codes"
    private const val FIRED = "reminders:fired"
    private const val KEEP_MS = 14 * 86_400_000L

    fun createChannel(context: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, context.getString(R.string.channel_reminders), NotificationManager.IMPORTANCE_HIGH),
        )
    }

    private fun alarmIntent(context: Context, code: Int, extras: Intent.() -> Unit = {}): PendingIntent {
        val i = Intent(context, ReminderReceiver::class.java).setAction(ReminderReceiver.FIRE).setData(Uri.parse("greenbit-reminder://$code")).apply(extras)
        return PendingIntent.getBroadcast(context, code, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /** Cancel the alarms set last time and set one per upcoming reminder (core.js reminderTimes). */
    suspend fun reschedule(context: Context, state: JsonObject) {
        val db = MirrorDb.get(context)
        val am = context.getSystemService(AlarmManager::class.java)
        val upcoming = CoreEngine.call(context, "reminderTimes", state, Time.nowLocal(), 50).jsonArray.map { it.jsonObject }
        val old = db.meta(CODES)?.let { Json.parseToJsonElement(it).jsonArray.map { c -> c.jsonPrimitive.int } }.orEmpty()
        for (code in old) am.cancel(alarmIntent(context, code))
        val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
        val codes = upcoming.map { r ->
            val key = r.getValue("key").jsonPrimitive.content
            val code = key.hashCode()
            val pi = alarmIntent(context, code) {
                putExtra("key", key)
                putExtra("taskId", r.getValue("taskId").jsonPrimitive.content)
                putExtra("title", r.getValue("title").jsonPrimitive.content)
                putExtra("atLocal", r.getValue("atLocal").jsonPrimitive.content)
            }
            val at = Time.localToMs(r.getValue("atLocal").jsonPrimitive.content)
            if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi) else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            code
        }
        db.setMeta(CODES, JsonArray(codes.map { JsonPrimitive(it) }).toString())
    }

    fun canNotify(context: Context): Boolean =
        NotificationManagerCompat.from(context).areNotificationsEnabled() &&
            (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)

    private fun openApp(context: Context): PendingIntent =
        PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)

    /** Shows a reminder once (a key never fires twice on this device). */
    fun show(context: Context, key: String, taskId: String, title: String, atLocal: String) {
        val db = MirrorDb.get(context)
        val now = System.currentTimeMillis()
        val fired = db.meta(FIRED)?.let { Json.parseToJsonElement(it).jsonObject }?.filterValues { now - it.jsonPrimitive.long < KEEP_MS }.orEmpty()
        if (key in fired) return
        db.setMeta(FIRED, JsonObject(fired + (key to JsonPrimitive(now))).toString())
        // Still relevant? (Completed or deleted since the alarm was set.)
        val task = db.get("tasks", taskId) ?: return
        if (task["deletedAt"] != null || task["completedAt"] != null) return
        if (!canNotify(context)) return
        val id = key.hashCode()
        fun action(kind: String) = PendingIntent.getBroadcast(
            context, id * 31 + kind.hashCode(),
            Intent(context, ReminderReceiver::class.java).setAction(kind).setData(Uri.parse("greenbit-action://$id/$kind")).putExtra("taskId", taskId).putExtra("notificationId", id),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val time = runCatching { LocalTime.parse(atLocal.substring(11)).format(DateTimeFormatter.ofPattern("h:mm a", Locale.US)) }.getOrDefault("")
        val n = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_greenbit)
            .setContentTitle(title)
            .setContentText(context.getString(R.string.reminder_at, time))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openApp(context))
            .addAction(0, context.getString(R.string.complete), action(ReminderReceiver.COMPLETE))
            .addAction(0, context.getString(R.string.snooze), action(ReminderReceiver.SNOOZE))
            .build()
        @Suppress("MissingPermission")
        NotificationManagerCompat.from(context).notify(id, n)
    }

    fun showTest(context: Context): Boolean {
        if (!canNotify(context)) return false
        val n = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_greenbit)
            .setContentTitle(context.getString(R.string.test_title))
            .setContentText(context.getString(R.string.test_body))
            .setContentIntent(openApp(context))
            .setAutoCancel(true)
            .build()
        @Suppress("MissingPermission")
        NotificationManagerCompat.from(context).notify(1, n)
        return true
    }
}

class ReminderReceiver : BroadcastReceiver() {
    companion object {
        const val FIRE = "me.amirali.greenbit.REMINDER"
        const val COMPLETE = "me.amirali.greenbit.COMPLETE"
        const val SNOOZE = "me.amirali.greenbit.SNOOZE"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        val app = context.applicationContext
        GreenbitApp.scope.launch {
            try {
                when (intent.action) {
                    FIRE -> Reminders.show(app, intent.getStringExtra("key") ?: return@launch, intent.getStringExtra("taskId") ?: return@launch, intent.getStringExtra("title") ?: "", intent.getStringExtra("atLocal") ?: "")
                    COMPLETE, SNOOZE -> {
                        val taskId = intent.getStringExtra("taskId") ?: return@launch
                        NotificationManagerCompat.from(app).cancel(intent.getIntExtra("notificationId", 0))
                        if (intent.action == COMPLETE) Ops.completeTask(app, taskId) else Ops.snoozeTask(app, taskId)
                    }
                }
            } finally {
                pending.finish()
            }
        }
    }
}
