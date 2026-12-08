package app.kosh.agent

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

/**
 * One check-in: fetch the owner's current consent choices, collect only those categories, send them.
 * Runs every 15 minutes (Android's minimum) when the device has a network connection.
 */
class TelemetryWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val store = TokenStore(applicationContext)
        val enrollment = store.load() ?: return@withContext Result.success()
        val api = ApiClient()
        try {
            val cfg = api.config(enrollment.token)
            store.paused = cfg.paused
            store.consents = cfg.consents.filterValues { it }.keys
            if (!cfg.paused) {
                val report = Collector(applicationContext).report(cfg.consents)
                api.sendTelemetry(enrollment.token, report)
                store.lastReportAt = System.currentTimeMillis()
            }
            store.lastError = null
            StatusNotification.show(applicationContext, store)
            Result.success()
        } catch (e: ApiClient.ApiException) {
            if (e.status == 401) {
                // The owner removed this device in the dashboard: forget the token and stop.
                store.clear()
                StatusNotification.cancel(applicationContext)
                cancel(applicationContext)
                Result.success()
            } else {
                store.lastError = e.message
                if (e.status >= 500) Result.retry() else Result.failure()
            }
        } catch (e: Exception) {
            store.lastError = "Could not reach the Kosh server."
            Result.retry()
        }
    }

    companion object {
        private const val PERIODIC = "kosh_checkin"
        private const val NOW = "kosh_checkin_now"
        private val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        fun schedule(context: Context) {
            val req = PeriodicWorkRequestBuilder<TelemetryWorker>(15, TimeUnit.MINUTES).setConstraints(constraints).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, req)
        }

        fun runNow(context: Context) {
            val req = OneTimeWorkRequestBuilder<TelemetryWorker>().setConstraints(constraints).build()
            WorkManager.getInstance(context).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, req)
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(PERIODIC)
            WorkManager.getInstance(context).cancelUniqueWork(NOW)
        }
    }
}
