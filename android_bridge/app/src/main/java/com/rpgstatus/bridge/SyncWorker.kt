package com.rpgstatus.bridge

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters

class SyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val projectId = prefs.getString(KEY_PROJECT_ID, null)?.trim()?.ifEmpty { null }
            ?: DEFAULT_PROJECT_ID
        val apiKey = prefs.getString(KEY_API_KEY, null)?.trim()?.ifEmpty { null }
            ?: DEFAULT_API_KEY
        if (projectId.isEmpty() || apiKey.isEmpty()) {
            return Result.failure()
        }

        val hc = HealthConnectManager(applicationContext)
        if (!hc.hasRequiredPermissions()) {
            return Result.retry()
        }

        return try {
            val activities = hc.readRecentDays(days = 7)
            FirestoreUploader.uploadDailyActivities(projectId, apiKey, activities)
            Result.success()
        } catch (e: Exception) {
            Result.retry()
        }
    }

    companion object {
        const val PREFS_NAME = "rpg_bridge_prefs"
        const val KEY_PROJECT_ID = "firebase_project_id"
        const val KEY_API_KEY = "firebase_api_key"
        const val DEFAULT_PROJECT_ID = "rpg-new-766c6"
        const val DEFAULT_API_KEY = "AIzaSyCIoaValVnG1ecZceMEySOSyhGZJ8lR9Eg"
        const val WORK_NAME = "rpg_health_periodic_sync"
    }
}
