package me.amirali.greenbit.sync

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import me.amirali.greenbit.AppState
import me.amirali.greenbit.R
import me.amirali.greenbit.mirror.MirrorDb
import me.amirali.greenbit.synccore.SyncFailure
import me.amirali.greenbit.synccore.SyncOutcome
import me.amirali.greenbit.widgets.Widgets
import java.util.concurrent.TimeUnit

/** Native sync with the relay while the app may be closed (plan §3.4). */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result {
        val ctx = applicationContext
        val periodic = inputData.getBoolean(PERIODIC, false)
        // The app syncs on its own while it's open.
        if (periodic && AppState.foreground) return Result.success()
        val db = MirrorDb.get(ctx)
        val config = SeedStore.load(ctx)
        if (config == null) {
            // Sync is off (or the stored code can't be read): ⟳ just refreshes the widgets from the mirror.
            Changes.refreshNow(ctx)
            return Result.success()
        }
        db.setMeta(NativeSync.RUNNING, System.currentTimeMillis().toString())
        runCatching { Widgets.redraw(ctx) }
        var applied = 0
        try {
            // Bounded, and interruptible: a stalled network call or JS engine can't leave the worker
            // (and the widgets' "Syncing…") hanging until Android kills the process.
            val outcome = withTimeout(TIMEOUT_MS) { runInterruptible(Dispatchers.IO) { NativeSync.run(ctx, config) } }
            if (outcome is SyncOutcome.Synced) applied = outcome.applied
            db.setMeta(NativeSync.LAST, System.currentTimeMillis().toString())
            db.setMeta(NativeSync.ERROR, null)
            Log.i(TAG, "synced: $outcome")
            return Result.success()
        } catch (e: TimeoutCancellationException) {
            Log.w(TAG, "sync timed out")
            db.setMeta(NativeSync.ERROR, applicationContext.getString(R.string.sync_timed_out))
            return if (runAttemptCount < 3 && !periodic) Result.retry() else Result.success()
        } catch (e: CancellationException) {
            // Replaced or stopped by WorkManager: not an error, another run follows.
            throw e
        } catch (e: SyncFailure) {
            Log.w(TAG, "sync failed: ${e.message}")
            db.setMeta(NativeSync.ERROR, e.message)
            return if (e.retry && runAttemptCount < 3 && !periodic) Result.retry() else Result.success()
        } catch (e: Exception) {
            Log.w(TAG, "sync failed", e)
            db.setMeta(NativeSync.ERROR, e.message ?: e.javaClass.simpleName)
            return Result.success()
        } finally {
            db.setMeta(NativeSync.RUNNING, null)
            // Finish updating the widgets before the work ends: once it does, Android may freeze or
            // kill the process, and a refresh left running in the background would never land.
            withContext(NonCancellable) { Changes.afterSync(ctx, applied) }
        }
    }

    /** Expedited work runs as a short foreground service before Android 12. */
    override suspend fun getForegroundInfo(): ForegroundInfo {
        val nm = applicationContext.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel(CHANNEL, applicationContext.getString(R.string.channel_sync), NotificationManager.IMPORTANCE_MIN))
        val n = NotificationCompat.Builder(applicationContext, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_greenbit)
            .setContentTitle(applicationContext.getString(R.string.syncing))
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setSilent(true)
            .build()
        return if (android.os.Build.VERSION.SDK_INT >= 29) ForegroundInfo(7311, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC) else ForegroundInfo(7311, n)
    }

    companion object {
        const val PERIODIC = "periodic"
        const val CHANNEL = "sync"
        private const val TAG = "GreenbitSync"
        private const val TIMEOUT_MS = 90_000L
    }
}

object SyncScheduler {
    private val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Widget ⟳: run now. */
    fun now(context: Context) {
        val req = OneTimeWorkRequestBuilder<SyncWorker>()
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork("sync-now", ExistingWorkPolicy.KEEP, req)
    }

    /** After a widget or popup edit: once things settle (~10 s), when online. */
    fun afterEdit(context: Context) {
        if (!SeedStore.has(context)) return
        val req = OneTimeWorkRequestBuilder<SyncWorker>()
            .setInitialDelay(10, TimeUnit.SECONDS)
            .setConstraints(network)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        // APPEND_OR_REPLACE: a sync already running finishes (REPLACE would cancel it mid-upload) and
        // this one follows; a queued one that hasn't started is replaced, so edits in a row sync once.
        WorkManager.getInstance(context).enqueueUniqueWork("sync-after-edit", ExistingWorkPolicy.APPEND_OR_REPLACE, req)
    }

    /** Every ~30 minutes while sync is on (Android may delay it under Doze). */
    fun ensurePeriodic(context: Context) {
        val wm = WorkManager.getInstance(context)
        if (!SeedStore.has(context)) {
            wm.cancelUniqueWork("sync-periodic")
            return
        }
        val req = PeriodicWorkRequestBuilder<SyncWorker>(30, TimeUnit.MINUTES)
            .setConstraints(network)
            .setInputData(workDataOf(SyncWorker.PERIODIC to true))
            .build()
        wm.enqueueUniquePeriodicWork("sync-periodic", ExistingPeriodicWorkPolicy.KEEP, req)
    }
}
