package com.rpgstatus.bridge

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.Duration
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

data class ExerciseSessionSummary(
    val type: String,
    val title: String,
    val durationMinutes: Int,
    val startTime: String
)

data class DailyActivitySummary(
    val date: String,
    val steps: Long,
    val distanceMeters: Double,
    val activeCaloriesKcal: Double,
    val totalCaloriesKcal: Double,
    val exerciseMinutes: Int,
    val sessions: List<ExerciseSessionSummary>,
    val updatedAt: Long = System.currentTimeMillis()
)

class HealthConnectManager(private val context: Context) {

    companion object {
        val REQUIRED_PERMISSIONS = setOf(
            HealthPermission.getReadPermission(StepsRecord::class),
            HealthPermission.getReadPermission(DistanceRecord::class),
            HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
            HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
            HealthPermission.getReadPermission(ExerciseSessionRecord::class)
        )

        val ALL_PERMISSIONS = REQUIRED_PERMISSIONS + setOf(
            HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
        )
    }

    fun isAvailable(): Boolean {
        val status = HealthConnectClient.getSdkStatus(context)
        return status == HealthConnectClient.SDK_AVAILABLE
    }

    fun getClient(): HealthConnectClient {
        return HealthConnectClient.getOrCreate(context)
    }

    suspend fun hasRequiredPermissions(): Boolean {
        if (!isAvailable()) return false
        val granted = getClient().permissionController.getGrantedPermissions()
        return granted.containsAll(REQUIRED_PERMISSIONS)
    }

    suspend fun readRecentDays(days: Int = 7): List<DailyActivitySummary> {
        val client = getClient()
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        val formatter = DateTimeFormatter.ISO_LOCAL_DATE
        val results = mutableListOf<DailyActivitySummary>()

        for (i in (days - 1) downTo 0) {
            val targetDate = today.minusDays(i.toLong())
            val startInstant = targetDate.atStartOfDay(zone).toInstant()
            val endInstant = targetDate.plusDays(1).atStartOfDay(zone).toInstant()
            val range = TimeRangeFilter.between(startInstant, endInstant)

            val agg = client.aggregate(
                AggregateRequest(
                    metrics = setOf(
                        StepsRecord.COUNT_TOTAL,
                        DistanceRecord.DISTANCE_TOTAL,
                        ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL,
                        TotalCaloriesBurnedRecord.ENERGY_TOTAL
                    ),
                    timeRangeFilter = range
                )
            )

            val steps = agg[StepsRecord.COUNT_TOTAL] ?: 0L
            val distanceMeters = agg[DistanceRecord.DISTANCE_TOTAL]?.inMeters ?: 0.0
            val activeKcal = agg[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories ?: 0.0
            val totalKcal = agg[TotalCaloriesBurnedRecord.ENERGY_TOTAL]?.inKilocalories ?: 0.0

            val sessionResp = client.readRecords(
                ReadRecordsRequest(
                    recordType = ExerciseSessionRecord::class,
                    timeRangeFilter = range
                )
            )

            val sessions = sessionResp.records.map { rec ->
                val minutes = Duration.between(rec.startTime, rec.endTime).toMinutes().toInt().coerceAtLeast(1)
                val typeName = exerciseTypeKey(rec.exerciseType)
                val title = rec.title?.takeIf { it.isNotBlank() } ?: exerciseTypeJapanese(rec.exerciseType)
                ExerciseSessionSummary(
                    type = typeName,
                    title = title,
                    durationMinutes = minutes,
                    startTime = rec.startTime.atZone(zone).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
                )
            }

            val totalExerciseMin = sessions.sumOf { it.durationMinutes }

            results.add(
                DailyActivitySummary(
                    date = targetDate.format(formatter),
                    steps = steps,
                    distanceMeters = distanceMeters,
                    activeCaloriesKcal = activeKcal,
                    totalCaloriesKcal = totalKcal,
                    exerciseMinutes = totalExerciseMin,
                    sessions = sessions
                )
            )
        }
        return results
    }

    private fun exerciseTypeKey(type: Int): String = when (type) {
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walking"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING,
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "running"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING,
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "cycling"
        ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS -> "calisthenics"
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
        ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "strength"
        ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING,
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "stretching"
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "hiking"
        else -> "other"
    }

    private fun exerciseTypeJapanese(type: Int): String = when (type) {
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "ウォーキング"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING,
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "ランニング"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING,
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "サイクリング"
        ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS -> "自重トレーニング"
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
        ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "筋トレ"
        ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING -> "ストレッチ"
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "ヨガ"
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "ハイキング"
        else -> "ワークアウト"
    }
}
