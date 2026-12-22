# ⚡ RPG Status (Health Connect + Firebase 連携版)

Android のヘルスコネクト（Google Fit 等から集約された歩数・距離・消費カロリー・運動履歴）を Firebase Firestore 経由で Web / PWA へ自動反映する仕組みの土台です。

## フォルダ構成
- `web/` — Web / PWA アプリ本体（Firebase Hosting にデプロイ）
- `android_bridge/` — ヘルスコネクト → Firestore 同期用 Android アプリ（Kotlin）
- `.github/workflows/build-android.yml` — GitHub Actions で APK を自動ビルドする設定
- `deploy_to_hosting.py` — Python から Firebase Hosting へ直接デプロイ
- `run_server.py` — ローカル確認サーバー (`http://localhost:8090`)

## セットアップ手順

### 1. Firebase 新規プロジェクトの作成
1. [Firebase コンソール](https://console.firebase.google.com/) で新しいプロジェクトを作成（例: `rpg-status-xxx`）
2. **Firestore Database** を作成（リージョン: `asia-northeast1` 東京推奨、テストモードで開始）
3. プロジェクト設定 → マイアプリ → **ウェブアプリを追加** して `firebaseConfig` をコピー
4. コピーした値を `web/js/firebase-config.js` に貼り付け、`deploy_to_hosting.py` の `PROJECT_ID` / `SITE_ID` にも同じプロジェクトIDを設定

### 2. Web アプリの動作確認
- ローカル確認: `python run_server.py` を実行し、`テストデータをFirestoreへ送信` で疎通確認
- 公開デプロイ: `python deploy_to_hosting.py`（Firebase コンソール側で Hosting を一度「始める」しておく）

### 3. Android 同期アプリ（APK）のビルド＆インストール
1. このフォルダを GitHub リポジトリへ push
2. GitHub の **Actions** タブ → `Build Android Health Sync APK` → Artifacts の `rpg-health-sync-apk` をダウンロードして解凍（`app-debug.apk`）
3. スマホへ転送してインストール
4. スマホの **Google Fit** アプリ → プロフィール → 設定 → **「Fit とヘルスコネクトを同期」を ON**
5. `RPG Health Sync` アプリを開き、Firebase の `Project ID` と `Web API Key` を入力して保存 → 権限許可 → **今すぐ同期する**
