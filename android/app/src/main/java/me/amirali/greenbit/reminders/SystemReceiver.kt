package me.amirali.greenbit.reminders

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.launch
import me.amirali.greenbit.GreenbitApp
import me.amirali.greenbit.Time
import me.amirali.greenbit.sync.Changes
import me.amirali.greenbit.sync.SyncScheduler

/**
 * After a restart or app update, at midnight, and when the clock or time zone changes:
 * re-set alarms, rebuild widgets (Today moves on), and keep background sync scheduled.
 */
class SystemReceiver : BroadcastReceiver() {
    companion object {
        const val MIDNIGHT = "me.amirali.greenbit.MIDNIGHT"
        private val HANDLED = setOf(
            MIDNIGHT, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED,
        )

        fun scheduleMidnight(context: Context) {
            val pi = PendingIntent.getBroadcast(context, 1, Intent(context, SystemReceiver::class.java).setAction(MIDNIGHT), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            // A minute past midnight; inexact is fine for a day change.
            context.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC, Time.nextMidnightMs() + 60_000, pi)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action !in HANDLED) return
        val app = context.applicationContext
        val pending = goAsync()
        SyncScheduler.ensurePeriodic(app)
        scheduleMidnight(app)
        GreenbitApp.scope.launch {
            try {
                Changes.refreshNow(app)
            } finally {
                pending.finish()
            }
        }
    }
}
