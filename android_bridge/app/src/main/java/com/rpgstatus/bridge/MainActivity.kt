package com.rpgstatus.bridge

import android.content.Context
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import kotlinx.coroutines.launch
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity() {

    private lateinit var healthManager: HealthConnectManager
    private lateinit var editProjectId: EditText
    private lateinit var editApiKey: EditText
    private lateinit var txtPermissionStatus: TextView
    private lateinit var txtLog: TextView

    private val requestPermissionLauncher =
        registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { granted ->
            lifecycleScope.launch {
                updatePermissionStatus()
                if (granted.containsAll(HealthConnectManager.REQUIRED_PERMISSIONS)) {
                    log("ヘルスコネクトの権限が許可されました！「今すぐ同期する」を押してください。")
                } else {
                    log("一部の権限が未許可です。歩数・距離・カロリー・運動を許可してください。")
                }
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        healthManager = HealthConnectManager(this)

        editProjectId = findViewById(R.id.editProjectId)
        editApiKey = findViewById(R.id.editApiKey)
        txtPermissionStatus = findViewById(R.id.txtPermissionStatus)
        txtLog = findViewById(R.id.txtLog)

        loadSavedConfig()

        findViewById<Button>(R.id.btnSaveConfig).setOnClickListener {
            saveConfig()
        }

        findViewById<Button>(R.id.btnRequestPermissions).setOnClickListener {
            if (!healthManager.isAvailable()) {
                log("この端末ではヘルスコネクトが利用できません。Playストアで「ヘルスコネクト」を確認してください。")
                return@setOnClickListener
            }
            requestPermissionLauncher.launch(HealthConnectManager.ALL_PERMISSIONS)
        }

        findViewById<Button>(R.id.btnSyncNow).setOnClickListener {
            syncNow()
        }

        findViewById<Button>(R.id.btnEnableAutoSync).setOnClickListener {
            schedulePeriodicSync()
        }
    }

    override fun onResume() {
        super.onResume()
        lifecycleScope.launch {
            updatePermissionStatus()
        }
    }

    private fun loadSavedConfig() {
        val prefs = getSharedPreferences(SyncWorker.PREFS_NAME, Context.MODE_PRIVATE)
        val projectId = prefs.getString(SyncWorker.KEY_PROJECT_ID, null)?.ifBlank { null }
            ?: SyncWorker.DEFAULT_PROJECT_ID
        val apiKey = prefs.getString(SyncWorker.KEY_API_KEY, null)?.ifBlank { null }
            ?: SyncWorker.DEFAULT_API_KEY
        editProjectId.setText(projectId)
        editApiKey.setText(apiKey)
    }

    private fun saveConfig() {
        val projectId = editProjectId.text.toString().trim()
        val apiKey = editApiKey.text.toString().trim()
        getSharedPreferences(SyncWorker.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(SyncWorker.KEY_PROJECT_ID, projectId)
            .putString(SyncWorker.KEY_API_KEY, apiKey)
            .apply()
        log("Firebase 設定を保存しました (Project: $projectId)")
    }

    private suspend fun updatePermissionStatus() {
        if (!healthManager.isAvailable()) {
            txtPermissionStatus.text = "権限状態: ヘルスコネクト未対応または未インストール"
            return
        }
        val ok = healthManager.hasRequiredPermissions()
        txtPermissionStatus.text = if (ok) {
            "権限状態: ✅ 許可済み（読み取り可能）"
        } else {
            "権限状態: ⚠️ 未許可（下のボタンから許可してください）"
        }
    }

    private fun syncNow() {
        saveConfig()
        val projectId = editProjectId.text.toString().trim()
        val apiKey = editApiKey.text.toString().trim()
        if (projectId.isEmpty() || apiKey.isEmpty()) {
            log("エラー: Firebase Project ID と Web API Key を先に入力してください。")
            return
        }

        lifecycleScope.launch {
            try {
                if (!healthManager.hasRequiredPermissions()) {
                    log("エラー: ヘルスコネクトの権限が未許可です。")
                    return@launch
                }
                log("ヘルスコネクトから直近7日分のデータを取得中...")
                val data = healthManager.readRecentDays(days = 7)
                val today = data.lastOrNull()
                log(
                    "取得完了: 今日(${today?.date}) = ${today?.steps ?: 0} 歩 / " +
                        "${"%.2f".format((today?.distanceMeters ?: 0.0) / 1000.0)} km / " +
                        "運動 ${today?.sessions?.size ?: 0} 件\nFirestore へ送信中..."
                )
                val count = FirestoreUploader.uploadDailyActivities(projectId, apiKey, data)
                log("✅ 同期成功！ $count 日分のデータを Firestore へ反映しました。")
            } catch (e: Exception) {
                log("❌ 同期エラー: ${e.message}")
            }
        }
    }

    private fun schedulePeriodicSync() {
        saveConfig()
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val request = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()

        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
            SyncWorker.WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            request
        )
        log("⏰ 15分おき（OS最短間隔）のバックグラウンド自動同期を登録しました。")
    }

    private fun log(message: String) {
        txtLog.text = message
    }
}
