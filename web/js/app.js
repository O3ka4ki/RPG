import { activityService, formatLocalDate, getLastNDates } from './activity.js';

const DAILY_STEP_GOAL = 8000;
const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'];

const els = {
  statusPill: document.getElementById('sync-status-pill'),
  statusText: document.getElementById('sync-status-text'),
  configWarning: document.getElementById('config-warning'),
  todayDateLabel: document.getElementById('today-date-label'),
  todaySteps: document.getElementById('today-steps'),
  stepsGoalFill: document.getElementById('steps-goal-fill'),
  stepsGoalPct: document.getElementById('steps-goal-pct'),
  lastSyncText: document.getElementById('last-sync-text'),
  sourceBadge: document.getElementById('source-badge'),
  todayDistance: document.getElementById('today-distance'),
  todayActiveKcal: document.getElementById('today-active-kcal'),
  todayTotalKcal: document.getElementById('today-total-kcal'),
  todayExerciseMin: document.getElementById('today-exercise-min'),
  sessionCount: document.getElementById('session-count'),
  sessionList: document.getElementById('session-list'),
  weekAvgText: document.getElementById('week-avg-text'),
  weekChart: document.getElementById('week-chart'),
  btnRefresh: document.getElementById('btn-refresh'),
  btnWriteTest: document.getElementById('btn-write-test'),
  debugLog: document.getElementById('debug-log')
};

function setStatus(state, label) {
  els.statusPill.dataset.state = state;
  els.statusText.textContent = label;
}

function formatDateTime(epochMs) {
  if (!epochMs) return '未同期';
  const d = new Date(epochMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}:${ss}`;
}

function formatSourceLabel(source) {
  if (source === 'android_health_connect') return 'Health Connect';
  if (source === 'web_test') return 'Webテスト';
  if (source === 'demo_data') return 'デモ表示';
  return source || '--';
}

function renderDashboard(activityMap, mode) {
  const todayStr = formatLocalDate();
  els.todayDateLabel.textContent = todayStr;

  els.configWarning.style.display = mode === 'demo' ? 'block' : 'none';
  if (mode === 'online') {
    setStatus('online', 'Firestore 接続中');
  } else if (mode === 'demo') {
    setStatus('demo', 'デモモード');
  }

  const today = activityMap[todayStr] || {
    date: todayStr,
    steps: 0,
    distanceMeters: 0,
    activeCaloriesKcal: 0,
    totalCaloriesKcal: 0,
    exerciseMinutes: 0,
    sessions: [],
    source: '--',
    updatedAt: 0
  };

  const steps = Math.round(Number(today.steps || 0));
  const pct = Math.min(100, Math.round((steps / DAILY_STEP_GOAL) * 100));

  els.todaySteps.textContent = steps.toLocaleString('ja-JP');
  els.stepsGoalFill.style.width = `${pct}%`;
  els.stepsGoalPct.textContent = `${pct}%`;
  els.lastSyncText.textContent = today.updatedAt
    ? `最終同期: ${formatDateTime(today.updatedAt)}`
    : '最終同期: 今日のデータはまだ未受信です';
  els.sourceBadge.textContent = formatSourceLabel(today.source);

  const km = (Number(today.distanceMeters || 0) / 1000).toFixed(2);
  els.todayDistance.textContent = km;
  els.todayActiveKcal.textContent = Math.round(Number(today.activeCaloriesKcal || 0)).toLocaleString('ja-JP');
  els.todayTotalKcal.textContent = Math.round(Number(today.totalCaloriesKcal || 0)).toLocaleString('ja-JP');
  els.todayExerciseMin.textContent = Math.round(Number(today.exerciseMinutes || 0));

  renderSessions(today.sessions || []);
  renderWeekChart(activityMap);
}

function renderSessions(sessions) {
  els.sessionCount.textContent = `${sessions.length}件`;
  if (!sessions.length) {
    els.sessionList.innerHTML =
      '<p class="empty-text">記録されたワークアウトはまだありません（歩数や移動距離は上で計測中）</p>';
    return;
  }

  els.sessionList.innerHTML = sessions
    .map((s) => {
      const startLabel = s.startTime
        ? new Date(s.startTime).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
        : '';
      return `
        <div class="session-item">
          <div>
            <div class="session-title">${escapeHtml(s.title || s.type || '運動')}</div>
            <div class="session-time">${escapeHtml(startLabel)}</div>
          </div>
          <div class="session-duration">${Math.round(Number(s.durationMinutes || 0))} 分</div>
        </div>
      `;
    })
    .join('');
}

function renderWeekChart(activityMap) {
  const dates = getLastNDates(7);
  const todayStr = formatLocalDate();
  const values = dates.map((d) => Math.round(Number(activityMap[d]?.steps || 0)));
  const maxVal = Math.max(DAILY_STEP_GOAL, ...values, 1);
  const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);

  els.weekAvgText.textContent = `平均 ${avg.toLocaleString('ja-JP')} 歩`;

  els.weekChart.innerHTML = dates
    .map((dateStr, idx) => {
      const val = values[idx];
      const heightPct = Math.max(4, Math.round((val / maxVal) * 100));
      const d = new Date(`${dateStr}T00:00:00`);
      const dayLabel = WEEKDAY_LABELS[d.getDay()];
      const shortVal = val >= 1000 ? `${(val / 1000).toFixed(1)}k` : `${val}`;
      const isToday = dateStr === todayStr;

      return `
        <div class="week-bar-col ${isToday ? 'is-today' : ''}">
          <span class="week-bar-val">${shortVal}</span>
          <div class="week-bar-track">
            <div class="week-bar-fill" style="height: ${heightPct}%;"></div>
          </div>
          <span class="week-bar-day">${dayLabel}</span>
        </div>
      `;
    })
    .join('');
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function start() {
  activityService.subscribeRecentDays(
    7,
    (data, mode) => renderDashboard(data, mode),
    (err) => {
      setStatus('error', '同期エラー');
      els.debugLog.style.color = '#fb7185';
      els.debugLog.textContent = `Firestore エラー: ${err.message}`;
    }
  );

  els.btnRefresh.addEventListener('click', async () => {
    try {
      const res = await activityService.fetchOnce(7);
      renderDashboard(res.data, res.mode);
      els.debugLog.style.color = '#34d399';
      els.debugLog.textContent = `再取得完了 (${new Date().toLocaleTimeString('ja-JP')})`;
    } catch (err) {
      els.debugLog.style.color = '#fb7185';
      els.debugLog.textContent = `再取得失敗: ${err.message}`;
    }
  });

  els.btnWriteTest.addEventListener('click', async () => {
    els.btnWriteTest.disabled = true;
    try {
      const written = await activityService.writeTestToday();
      els.debugLog.style.color = '#34d399';
      els.debugLog.textContent = `Firestore へ送信成功: ${written.date} / ${written.steps} 歩`;
    } catch (err) {
      els.debugLog.style.color = '#fb7185';
      els.debugLog.textContent = err.message;
    } finally {
      els.btnWriteTest.disabled = false;
    }
  });
}

start();
