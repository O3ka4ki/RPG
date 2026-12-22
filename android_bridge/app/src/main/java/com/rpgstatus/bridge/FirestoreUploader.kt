package com.rpgstatus.bridge

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

object FirestoreUploader {

    suspend fun uploadDailyActivities(
        projectId: String,
        apiKey: String,
        items: List<DailyActivitySummary>
    ): Int = withContext(Dispatchers.IO) {
        var successCount = 0
        for (item in items) {
            uploadOne(projectId.trim(), apiKey.trim(), item)
            successCount++
        }
        successCount
    }

    private fun uploadOne(projectId: String, apiKey: String, item: DailyActivitySummary) {
        val encodedKey = URLEncoder.encode(apiKey, "UTF-8")
        val endpoint =
            "https://firestore.googleapis.com/v1/projects/$projectId/databases/(default)/documents/daily_activity/${item.date}?key=$encodedKey"

        val sessionsArray = JSONArray()
        for (s in item.sessions) {
            val sessionFields = JSONObject().apply {
                put("type", JSONObject().put("stringValue", s.type))
                put("title", JSONObject().put("stringValue", s.title))
                put("durationMinutes", JSONObject().put("integerValue", s.durationMinutes.toString()))
                put("startTime", JSONObject().put("stringValue", s.startTime))
            }
            sessionsArray.put(
                JSONObject().put("mapValue", JSONObject().put("fields", sessionFields))
            )
        }

        val fields = JSONObject().apply {
            put("date", JSONObject().put("stringValue", item.date))
            put("steps", JSONObject().put("integerValue", item.steps.toString()))
            put("distanceMeters", JSONObject().put("doubleValue", item.distanceMeters))
            put("activeCaloriesKcal", JSONObject().put("doubleValue", item.activeCaloriesKcal))
            put("totalCaloriesKcal", JSONObject().put("doubleValue", item.totalCaloriesKcal))
            put("exerciseMinutes", JSONObject().put("integerValue", item.exerciseMinutes.toString()))
            put("sessions", JSONObject().put("arrayValue", JSONObject().put("values", sessionsArray)))
            put("source", JSONObject().put("stringValue", "android_health_connect"))
            put("updatedAt", JSONObject().put("integerValue", item.updatedAt.toString()))
        }

        val payload = JSONObject().put("fields", fields).toString()

        val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
            requestMethod = "PATCH"
            connectTimeout = 15000
            readTimeout = 15000
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=UTF-8")
        }

        try {
            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(payload)
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                val errBody = conn.errorStream?.bufferedReader()?.readText() ?: ""
                throw IllegalStateException("HTTP $code: $errBody")
            }
        } finally {
            conn.disconnect()
        }
    }
}
