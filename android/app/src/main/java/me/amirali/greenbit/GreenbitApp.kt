package me.amirali.greenbit

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import me.amirali.greenbit.reminders.Reminders
import me.amirali.greenbit.sync.SyncScheduler

class GreenbitApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Reminders.createChannel(this)
        SyncScheduler.ensurePeriodic(this)
    }

    companion object {
        /** Work that outlives a single screen or broadcast: widget refreshes, reminder scheduling. */
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    }
}

/** Whether the app's own UI is showing; background sync stays out of the way while it is. */
object AppState {
    @Volatile var foreground = false
}
