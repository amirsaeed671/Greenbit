package me.amirali.greenbit.sync

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import me.amirali.greenbit.GreenbitApp
import me.amirali.greenbit.bridge.GreenbitPlugin
import me.amirali.greenbit.mirror.MirrorDb
import me.amirali.greenbit.reminders.Reminders
import me.amirali.greenbit.widgets.Widgets

/**
 * What happens after the mirror changes (plan §3.3): widgets are rebuilt, reminders rescheduled,
 * the open app is told, and native edits are synced soon.
 */
object Changes {
    private const val TAG = "GreenbitChanges"
    private var pending: Job? = null
    private val refreshing = Mutex()

    /** A widget, popup or notification action wrote to the mirror. */
    fun afterNativeEdit(context: Context) {
        GreenbitPlugin.notifyMirrorChanged()
        refreshSoon(context, 0)
        SyncScheduler.afterEdit(context)
    }

    /** The app pushed its own changes; several pushes in a row are refreshed once. */
    fun afterAppPush(context: Context) = refreshSoon(context, 400)

    /**
     * Native sync finished (records may have arrived from other devices). Runs to the end in the
     * caller (the sync worker), so the widgets are updated before the work, and maybe the process, ends.
     */
    suspend fun afterSync(context: Context, applied: Int) {
        if (applied > 0) GreenbitPlugin.notifyMirrorChanged()
        synchronized(this) { pending?.cancel() }
        refreshNow(context)
    }

    @Synchronized
    fun refreshSoon(context: Context, delayMs: Long) {
        val app = context.applicationContext
        pending?.cancel()
        pending = GreenbitApp.scope.launch {
            if (delayMs > 0) delay(delayMs)
            refreshNow(app)
        }
    }

    /** Rebuild every widget's model and reschedule reminders from one snapshot of the mirror. */
    suspend fun refreshNow(context: Context) = refreshing.withLock {
        val state = MirrorDb.get(context).snapshot()
        runCatching { Widgets.rebuild(context, state) }.onFailure {
            Log.w(TAG, "widget refresh failed", it)
            // Models couldn't be rebuilt, but the sync line (spinner, "Synced …") must still update.
            runCatching { Widgets.redraw(context) }
        }
        runCatching { Reminders.reschedule(context, state) }.onFailure { Log.w(TAG, "reminder scheduling failed", it) }
    }
}
