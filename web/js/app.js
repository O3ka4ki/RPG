/**
 * app.js - Apple Fitness Dark Mode 風 Real-Life RPG メインコントローラー
 */
import { CATEGORIES, WEEKLY_ROUTINES } from './default-data.js';
import { store, formatLocalDate } from './store.js';
import { activityService, getLastNDates } from './activity.js';
import { DestinyBoardController } from './board.js';
import { renderRadarSvg } from './radar.js';
import {
  getGeminiApiKey,
  setGeminiApiKey,
  getGeminiModel,
  setGeminiModel,
  analyzeMealPhoto,
  sendCoachChat,
  distillMemoriesFromChat
} from './ai.js';
import {
  isBiometricEnabled,
  registerBiometric,
  verifyBiometric,
  disableBiometric
} from './biometric.js';
import { calendarService } from './calendar.js';
import { sleepAlarm } from './sleep.js';

const WEEKDAY_SHORT = ['日', '月', '火', '水', '木', '金', '土'];
const TAB_TITLES = {
  today: 'サマリー',
  board: 'ロードマップ',
  quests: 'ルーティーン',
  ai: 'Gemini'
};

let currentTab = 'today';
let activityMap = {};
let trendMetric = 'steps'; // 'steps' | 'activeCaloriesKcal' | 'exerciseMinutes'
let selectedSummaryDate = formatLocalDate();
let sleepChartMode = 'week'; // 'week' | 'month'
let calChartMode = 'week'; // 'week' | 'month'
let selectedWeekday = new Date().getDay();
let selectedNode = null;
let boardController = null;
let boardInitialized = false;
let toastTimer = null;
let aiAttachedFiles = [];
let aiBusy = false;
let editingChatIndex = null;
let submitAiPromptRef = null;
let renderAiAttachmentsRef = null;
let openMealSheetRef = null;

function haptic(ms = 14) {
  if (navigator.vibrate) {
    try { navigator.vibrate(ms); } catch {}
  }
}

function showToast(msg) {
  const el = document.getElementById('toast-pill');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

let navDepth = 0;
let suppressPopClose = false;

function pushBackLayer(tag) {
  try {
    history.pushState({ rpgLayer: tag, depth: ++navDepth }, '', '');
  } catch {}
}

function popBackLayerSilently() {
  if (navDepth > 0) {
    navDepth--;
    suppressPopClose = true;
    try { history.back(); } catch {}
    setTimeout(() => { suppressPopClose = false; }, 120);
  }
}

function getActiveSheet() {
  return document.querySelector('.sheet-backdrop.active');
}

function openSheet(id) {
  const alreadyOpen = Boolean(getActiveSheet());
  document.querySelectorAll('.sheet-backdrop').forEach((s) => s.classList.remove('active'));
  const el = document.getElementById(id);
  if (el) {
    const sheet = el.querySelector('.apple-sheet');
    if (sheet) {
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.scrollTop = 0;
    }
    el.style.backgroundColor = '';
    el.classList.add('active');
    if (!alreadyOpen) pushBackLayer(`sheet:${id}`);
  }
}

function closeAllSheets(fromPopState = false) {
  const wasOpen = Boolean(getActiveSheet());
  document.querySelectorAll('.sheet-backdrop').forEach((s) => {
    s.classList.remove('active');
    s.style.backgroundColor = '';
    const sheet = s.querySelector('.apple-sheet');
    if (sheet) {
      sheet.style.transition = '';
      sheet.style.transform = '';
    }
  });
  if (wasOpen && !fromPopState) {
    popBackLayerSilently();
  }
}

function initSheetSwipeToDismiss() {
  document.querySelectorAll('.sheet-backdrop .apple-sheet').forEach((sheet) => {
    const backdrop = sheet.closest('.sheet-backdrop');
    let startY = 0;
    let startX = 0;
    let startTime = 0;
    let currentDy = 0;
    let tracking = false;
    let dragging = false;

    sheet.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) return;
        // スライダーやステッパーボタン長押し操作は邪魔しない
        if (e.target.closest('input[type="range"], select, textarea, .step-btn')) return;
        const onHandleOrHeader = Boolean(e.target.closest('.sheet-handle, .sheet-header'));
        if (!onHandleOrHeader && sheet.scrollTop > 2) return;

        startY = e.touches[0].clientY;
        startX = e.touches[0].clientX;
        startTime = Date.now();
        currentDy = 0;
        tracking = true;
        dragging = false;
      },
      { passive: true }
    );

    sheet.addEventListener(
      'touchmove',
      (e) => {
        if (!tracking || e.touches.length !== 1) return;
        const dy = e.touches[0].clientY - startY;
        const dx = e.touches[0].clientX - startX;

        if (!dragging) {
          // 横方向や上方向（スクロール）ならスワイプ閉じをキャンセル
          if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8) {
            tracking = false;
            return;
          }
          if (dy < 6) return;
          dragging = true;
          sheet.style.transition = 'none';
        }

        if (dy > 0) {
          currentDy = dy;
          if (e.cancelable) e.preventDefault();
          sheet.style.transform = `translateY(${dy}px)`;
          if (backdrop) {
            const alpha = Math.max(0.08, 0.62 * (1 - dy / 360));
            backdrop.style.backgroundColor = `rgba(0, 0, 0, ${alpha.toFixed(2)})`;
          }
        }
      },
      { passive: false }
    );

    const finishDrag = () => {
      if (!tracking) return;
      tracking = false;
      if (!dragging) return;
      dragging = false;

      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = currentDy / elapsed; // px/ms
      const shouldClose = currentDy > 85 || (currentDy > 35 && velocity > 0.45);

      if (shouldClose) {
        haptic(8);
        sheet.style.transition = 'transform 0.2s ease-out';
        sheet.style.transform = 'translateY(100%)';
        setTimeout(() => closeAllSheets(false), 160);
      } else {
        sheet.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
        sheet.style.transform = 'translateY(0)';
        if (backdrop) backdrop.style.backgroundColor = '';
        setTimeout(() => {
          sheet.style.transition = '';
          sheet.style.transform = '';
        }, 250);
      }
      currentDy = 0;
    };

    sheet.addEventListener('touchend', finishDrag, { passive: true });
    sheet.addEventListener('touchcancel', finishDrag, { passive: true });
  });
}

function switchTab(next, fromPopState = false) {
  if (!next || next === currentTab) return;
  const prev = currentTab;
  currentTab = next;
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === next));
  document.querySelectorAll('.tab-view').forEach((v) => v.classList.toggle('active', v.id === `view-${next}`));

  const mainHeader = document.getElementById('main-app-header');
  if (mainHeader) mainHeader.style.display = next === 'ai' ? 'none' : 'flex';

  renderHeader(store.state, store.syncStatus);

  if (!fromPopState && prev === 'today' && next !== 'today') {
    pushBackLayer(`tab:${next}`);
  } else if (!fromPopState && prev !== 'today' && next === 'today') {
    popBackLayerSilently();
  }

  if (next === 'board' && boardController) {
    boardController.render(store.state.nodes);
    if (!boardInitialized) {
      boardInitialized = true;
      requestAnimationFrame(() => boardController.focusOnNode('root_main', 0.68));
    }
  } else if (next === 'ai') {
    renderAiChat(store.state);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

// ==========================================================================
// RING PROGRESS & ACTIVITY RANK
// ==========================================================================
function setRingProgress(circleId, circumference, ratio) {
  const el = document.getElementById(circleId);
  if (!el) return;
  const clamped = Math.max(0, Math.min(1, ratio));
  const offset = circumference * (1 - clamped);
  el.style.strokeDashoffset = offset.toFixed(2);
}

function computeActivityCondition(moveRatio, exRatio, stepsRatio) {
  const avg = (Math.min(1.2, moveRatio) + Math.min(1.2, exRatio) + Math.min(1.2, stepsRatio)) / 3;
  if (moveRatio >= 1 && exRatio >= 1 && stepsRatio >= 1) {
    return { condition: '全リング達成', color: '#92E82A' };
  }
  if (avg >= 0.85) return { condition: '好調ペース', color: '#92E82A' };
  if (avg >= 0.55) return { condition: '順調', color: '#00D7FF' };
  if (avg >= 0.25) return { condition: 'ウォームアップ', color: '#FF9F0A' };
  return { condition: 'リカバリー', color: '#98989D' };
}

// ==========================================================================
// RENDERERS
// ==========================================================================
function renderHeader(state, syncStatus) {
  const now = new Date();
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日（${WEEKDAY_SHORT[now.getDay()]}）`;
  document.getElementById('header-date').textContent = dateLabel;
  document.getElementById('header-title').textContent = TAB_TITLES[currentTab] || 'サマリー';

  const chip = document.getElementById('btn-sync-chip');
  const label = document.getElementById('sync-label');
  if (chip && label) {
    chip.dataset.state = syncStatus;
    if (syncStatus === 'online') label.textContent = '同期済み';
    else if (syncStatus === 'syncing') label.textContent = '同期中';
    else if (syncStatus === 'error') label.textContent = '同期エラー';
    else label.textContent = 'ローカル';
  }

  const profileLabel = document.getElementById('label-profile-name');
  if (profileLabel) {
    profileLabel.textContent = `プロフィール: ${state.player?.name || 'Adventurer'}`;
  }
}

function renderPlayerCard(state) {
  store.checkStreakExpiry();
  const streakEl = document.getElementById('player-streak');
  if (streakEl) streakEl.textContent = state.player.streak?.current || 0;
}

function shiftDateKey(dateKey, deltaDays) {
  const d = new Date(`${dateKey}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return formatLocalDate(d);
}

function renderSummaryDateBar() {
  const todayStr = formatLocalDate();
  if (selectedSummaryDate > todayStr) selectedSummaryDate = todayStr;
  const isToday = selectedSummaryDate === todayStr;
  const d = new Date(`${selectedSummaryDate}T00:00:00`);
  const label = `${d.getMonth() + 1}月${d.getDate()}日(${WEEKDAY_SHORT[d.getDay()]})`;

  const labelEl = document.getElementById('summary-date-label');
  const todayBtn = document.getElementById('btn-summary-today');
  const nextBtn = document.getElementById('btn-summary-next-day');
  if (labelEl) labelEl.textContent = isToday ? `今日 ・ ${label}` : label;
  if (todayBtn) todayBtn.style.display = isToday ? 'none' : 'inline-block';
  if (nextBtn) nextBtn.disabled = isToday;
}

function renderActivitySection(state) {
  renderSummaryDateBar();
  const targetDate = selectedSummaryDate;
  const today = activityMap[targetDate] || {
    date: targetDate,
    steps: 0,
    distanceMeters: 0,
    activeCaloriesKcal: 0,
    totalCaloriesKcal: 0,
    exerciseMinutes: 0,
    sessions: [],
    updatedAt: 0
  };

  const goals = state.goals;
  const manualTotals = store.getManualWorkoutTotals(targetDate);
  const manualList = store.getManualWorkoutsForDate(targetDate);
  const activeKcal = Math.round(Number(today.activeCaloriesKcal || 0)) + manualTotals.activeCalories;
  const exMin = Math.round(Number(today.exerciseMinutes || 0)) + manualTotals.exerciseMinutes;
  const steps = Math.round(Number(today.steps || 0));
  const distKm = (Number(today.distanceMeters || 0) / 1000).toFixed(2);
  const totalKcal = Math.round(Number(today.totalCaloriesKcal || 0)) + manualTotals.activeCalories;

  // Google-Colored 2-Ring Activity (r=72 -> 452.39, r=48 -> 301.59)
  const moveRatio = activeKcal / Math.max(1, goals.activeCalories);
  const stepsRatio = steps / Math.max(1, goals.steps);

  setRingProgress('ring-move', 452.39, moveRatio);
  setRingProgress('ring-steps', 301.59, stepsRatio);

  const valActiveEl = document.getElementById('val-active-kcal');
  const goalActiveEl = document.getElementById('goal-active-kcal');
  const valStepsEl = document.getElementById('val-steps');
  const goalStepsEl = document.getElementById('goal-steps');
  if (valActiveEl) valActiveEl.textContent = activeKcal.toLocaleString('ja-JP');
  if (goalActiveEl) goalActiveEl.textContent = goals.activeCalories.toLocaleString('ja-JP');
  if (valStepsEl) valStepsEl.textContent = steps.toLocaleString('ja-JP');
  if (goalStepsEl) goalStepsEl.textContent = goals.steps.toLocaleString('ja-JP');

  document.getElementById('val-distance').textContent = distKm;
  document.getElementById('val-total-kcal').textContent = totalKcal.toLocaleString('ja-JP');

  // Sessions + Manual Workouts
  const sessions = today.sessions || [];
  const totalCount = sessions.length + manualList.length;
  document.getElementById('session-count-label').textContent = `${totalCount}件`;
  const sessionList = document.getElementById('session-list');
  if (!totalCount) {
    sessionList.innerHTML = '<p class="empty-note">ワークアウト記録はありません</p>';
  } else {
    const manualHtml = manualList
      .map((w) => {
        const hrsStr = w.minutes >= 60 ? `${(w.minutes / 60).toFixed(1).replace(/\.0$/, '')}時間` : `${w.minutes}分`;
        return `
          <div class="row-tile">
            <div class="row-tile-left">
              <div>
                <div class="row-tile-title">${escapeHtml(w.title)}</div>
                <div class="row-tile-sub tabular">${hrsStr} ・ ${w.mets} METs ・ +${w.activeCalories} kcal</div>
              </div>
            </div>
            <button type="button" class="meal-del-btn" data-delete-mw="${escapeHtml(w.id)}">削除</button>
          </div>
        `;
      })
      .join('');
    const hcHtml = sessions
      .map((s) => {
        const t = s.startTime
          ? new Date(s.startTime).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
          : '';
        return `
          <div class="row-tile">
            <div class="row-tile-left">
              <div>
                <div class="row-tile-title">${escapeHtml(s.title || s.type)}</div>
                <div class="row-tile-sub">${escapeHtml(t)}</div>
              </div>
            </div>
            <span class="done-pill tabular">${Math.round(Number(s.durationMinutes || 0))} 分</span>
          </div>
        `;
      })
      .join('');
    sessionList.innerHTML = manualHtml + hcHtml;
  }

  renderWeekBars();
}

function renderWeekBars() {
  const dates = getLastNDates(7);
  const todayStr = formatLocalDate();
  const metricMeta = {
    steps: { unit: '歩', color: '#00D7FF', fmt: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`) },
    activeCaloriesKcal: { unit: 'kcal', color: '#FA114F', fmt: (v) => `${v}` },
    exerciseMinutes: { unit: '分', color: '#92E82A', fmt: (v) => `${v}` }
  }[trendMetric];

  const vals = dates.map((d) => {
    const base = Math.round(Number(activityMap[d]?.[trendMetric] || 0));
    if (trendMetric === 'activeCaloriesKcal') return base + store.getManualWorkoutTotals(d).activeCalories;
    if (trendMetric === 'exerciseMinutes') return base + store.getManualWorkoutTotals(d).exerciseMinutes;
    return base;
  });
  const total = vals.reduce((a, b) => a + b, 0);
  const avg = Math.round(total / vals.length);
  const maxVal = Math.max(...vals, 1);

  document.getElementById('trend-avg-label').textContent = `平均 ${avg.toLocaleString('ja-JP')} ${metricMeta.unit}`;
  document.getElementById('trend-total-label').textContent = `合計 ${total.toLocaleString('ja-JP')} ${metricMeta.unit}`;

  document.getElementById('week-bars').innerHTML = dates
    .map((dateStr, i) => {
      const val = vals[i];
      const pct = Math.max(5, Math.round((val / maxVal) * 100));
      const d = new Date(`${dateStr}T00:00:00`);
      const isToday = dateStr === todayStr;
      return `
        <div class="bar-col ${isToday ? 'is-today' : ''}" style="--bar-color: ${metricMeta.color}">
          <span class="bar-num tabular">${metricMeta.fmt(val)}</span>
          <div class="bar-track"><div class="bar-fill" style="height: ${pct}%;"></div></div>
          <span class="bar-day">${WEEKDAY_SHORT[d.getDay()]}</span>
        </div>
      `;
    })
    .join('');
}

function buildRoutineTileHtml(dayIndex, state) {
  const r = store.getRoutine(dayIndex);
  if (!r) return '';
  const done = Boolean(state.routineCompletions?.[`${formatLocalDate()}_day_${dayIndex}`]);
  return `
    <div class="row-tile">
      <div class="row-tile-left">
        <div>
          <div class="row-tile-title">${escapeHtml(r.title)}</div>
          <div class="row-tile-sub">${escapeHtml(r.fullDay || '')}</div>
        </div>
      </div>
      ${
        done
          ? '<span class="done-pill">完了</span>'
          : `<button class="btn-complete-pill" data-complete-routine="${dayIndex}">完了</button>`
      }
    </div>
  `;
}

function renderTodayRoutine(state) {
  const todayDay = new Date().getDay();
  document.getElementById('today-weekday-label').textContent = store.getRoutine(todayDay)?.fullDay || '';
  document.getElementById('today-routine-slot').innerHTML = buildRoutineTileHtml(todayDay, state);
}

function renderStatsTab(state) {
  // Weekly activity summary (now inside Routine tab)
  const gridEl = document.getElementById('weekly-summary-grid');
  if (!gridEl) return;

  const dates = getLastNDates(7);
  let sumSteps = 0;
  let sumDist = 0;
  let sumActive = 0;
  let goalDays = 0;
  dates.forEach((d) => {
    const rec = activityMap[d];
    if (!rec) return;
    sumSteps += Number(rec.steps || 0);
    sumDist += Number(rec.distanceMeters || 0);
    sumActive += Number(rec.activeCaloriesKcal || 0);
    if (Number(rec.steps || 0) >= state.goals.steps) goalDays++;
  });

  gridEl.innerHTML = `
    <div class="mini-metric">
      <span class="mini-metric-label">週間合計歩数</span>
      <strong class="mini-metric-val color-steps tabular">${Math.round(sumSteps).toLocaleString('ja-JP')} <small>歩</small></strong>
    </div>
    <div class="mini-metric">
      <span class="mini-metric-label">週間移動距離</span>
      <strong class="mini-metric-val tabular">${(sumDist / 1000).toFixed(1)} <small>km</small></strong>
    </div>
    <div class="mini-metric">
      <span class="mini-metric-label">週間アクティブ消費</span>
      <strong class="mini-metric-val color-move tabular">${Math.round(sumActive).toLocaleString('ja-JP')} <small>kcal</small></strong>
    </div>
    <div class="mini-metric">
      <span class="mini-metric-label">歩数目標クリア日数</span>
      <strong class="mini-metric-val color-ex tabular">${goalDays} <small>/ 7 日</small></strong>
    </div>
  `;
}

function renderQuestsTab(state) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  document.getElementById('weekday-pills').innerHTML = order
    .map((dayIdx) => {
      const r = WEEKLY_ROUTINES[dayIdx];
      return `<button class="day-pill ${selectedWeekday === dayIdx ? 'active' : ''}" data-day="${dayIdx}">${r.dayName}</button>`;
    })
    .join('');

  document.getElementById('selected-routine-slot').innerHTML = buildRoutineTileHtml(selectedWeekday, state);

  const priorityLabel = { EASY: '優先度: 低', NORMAL: '優先度: 標準', HARD: '優先度: 高', BOSS: '重要' };
  const list = document.getElementById('quest-list');
  if (!state.quests.length) {
    list.innerHTML = '<p class="empty-note">タスクはありません。「＋ 追加」から登録できます。</p>';
  } else {
    list.innerHTML = state.quests
      .map(
        (q) => `
          <div class="row-tile">
            <div class="row-tile-left">
              <div>
                <div class="row-tile-title">${escapeHtml(q.title)}</div>
                <div class="row-tile-sub">${priorityLabel[q.difficulty] || '優先度: 標準'}</div>
              </div>
            </div>
            <button class="btn-complete-pill" data-complete-quest="${q.id}">完了</button>
          </div>
        `
      )
      .join('');
  }
}

function renderShopTab() {
  // Apple路線ではショップタブ廃止（互換性のため空関数を維持）
}

function getPfcRatio(state) {
  const r = state?.pfcRatio || {};
  const p = Number(r.p) || 20;
  const f = Number(r.f) || 25;
  const c = Number(r.c) || (100 - p - f);
  const calorieOffset = Number(r.calorieOffset || 0);
  return { p, f, c, calorieOffset };
}

function calcPfcTargets(burnKcal, state, overrideRatio = null) {
  const ratio = overrideRatio || getPfcRatio(state);
  const weightKg = Number(state?.aiProfile?.weightKg || 0);
  const isEstimated = !(burnKcal > 0);
  const baseKcal = isEstimated ? (weightKg > 0 ? Math.round(weightKg * 30) : 2000) : burnKcal;
  const offset = Number(ratio.calorieOffset || 0);
  const targetKcal = Math.max(600, baseKcal + offset);
  return {
    baseKcal,
    targetKcal,
    offset,
    isEstimated,
    ratio,
    protein: Math.max(1, Math.round((targetKcal * (ratio.p / 100)) / 4)),
    fat: Math.max(1, Math.round((targetKcal * (ratio.f / 100)) / 9)),
    carbs: Math.max(1, Math.round((targetKcal * (ratio.c / 100)) / 4))
  };
}

function renderPfcDetailSheet(state = store.state, draftRatio = null) {
  const ratio = draftRatio || getPfcRatio(state);
  const todayStr = formatLocalDate();
  const dates = getLastNDates(7);

  // 7日間のPFCカロリー比率を計算（ボーリング柱状図スタイル: 同じ高さの100%積み上げ）
  let sumPKcal = 0;
  let sumFKcal = 0;
  let sumCKcal = 0;
  let recordedDays = 0;

  const colsHtml = [];

  // 左端に「目標」バーを配置して比較しやすくする
  colsHtml.push(`
    <div class="pfc-bore-col is-target">
      <div class="pfc-bore-bar">
        <div class="pfc-bore-seg seg-p" style="height:${ratio.p}%;">${ratio.p >= 14 ? ratio.p : ''}</div>
        <div class="pfc-bore-seg seg-f" style="height:${ratio.f}%;">${ratio.f >= 14 ? ratio.f : ''}</div>
        <div class="pfc-bore-seg seg-c" style="height:${ratio.c}%;">${ratio.c >= 14 ? ratio.c : ''}</div>
      </div>
      <span class="pfc-bore-day">目標</span>
      <span class="pfc-bore-kcal tabular">100%</span>
    </div>
  `);

  dates.forEach((dateStr) => {
    const t = store.getMealTotals(dateStr);
    const pKcal = Number(t.protein || 0) * 4;
    const fKcal = Number(t.fat || 0) * 9;
    const cKcal = Number(t.carbs || 0) * 4;
    const macroTotal = pKcal + fKcal + cKcal;
    const d = new Date(`${dateStr}T00:00:00`);
    const isToday = dateStr === todayStr;

    if (macroTotal > 0) {
      recordedDays++;
      sumPKcal += pKcal;
      sumFKcal += fKcal;
      sumCKcal += cKcal;
      const pPct = Math.round((pKcal / macroTotal) * 100);
      const fPct = Math.round((fKcal / macroTotal) * 100);
      const cPct = Math.max(0, 100 - pPct - fPct);
      const kcalShort = t.calories >= 1000 ? `${(t.calories / 1000).toFixed(1)}k` : `${t.calories}`;
      colsHtml.push(`
        <div class="pfc-bore-col ${isToday ? 'is-today' : ''}">
          <div class="pfc-bore-bar">
            <div class="pfc-bore-seg seg-p" style="height:${pPct}%;">${pPct >= 14 ? pPct : ''}</div>
            <div class="pfc-bore-seg seg-f" style="height:${fPct}%;">${fPct >= 14 ? fPct : ''}</div>
            <div class="pfc-bore-seg seg-c" style="height:${cPct}%;">${cPct >= 14 ? cPct : ''}</div>
          </div>
          <span class="pfc-bore-day">${WEEKDAY_SHORT[d.getDay()]}</span>
          <span class="pfc-bore-kcal tabular">${kcalShort}</span>
        </div>
      `);
    } else {
      colsHtml.push(`
        <div class="pfc-bore-col ${isToday ? 'is-today' : ''}">
          <div class="pfc-bore-bar"><div class="pfc-bore-empty">--</div></div>
          <span class="pfc-bore-day">${WEEKDAY_SHORT[d.getDay()]}</span>
          <span class="pfc-bore-kcal tabular">--</span>
        </div>
      `);
    }
  });

  const boreEl = document.getElementById('pfc-week-bore-chart');
  if (boreEl) boreEl.innerHTML = colsHtml.join('');

  const avgEl = document.getElementById('pfc-week-avg-label');
  if (avgEl) {
    const sumAll = sumPKcal + sumFKcal + sumCKcal;
    if (recordedDays > 0 && sumAll > 0) {
      const avgP = Math.round((sumPKcal / sumAll) * 100);
      const avgF = Math.round((sumFKcal / sumAll) * 100);
      const avgC = Math.max(0, 100 - avgP - avgF);
      avgEl.textContent = `7日平均 P${avgP} / F${avgF} / C${avgC}%`;
    } else {
      avgEl.textContent = '7日平均 --';
    }
  }

  // スライダー・プレビューバー・目標グラムを同期
  const rP = document.getElementById('range-ratio-p');
  const rF = document.getElementById('range-ratio-f');
  const rC = document.getElementById('range-ratio-c');
  if (rP) rP.value = ratio.p;
  if (rF) rF.value = ratio.f;
  if (rC) rC.value = ratio.c;

  const lP = document.getElementById('label-ratio-p');
  const lF = document.getElementById('label-ratio-f');
  const lC = document.getElementById('label-ratio-c');
  if (lP) lP.textContent = `${ratio.p}%`;
  if (lF) lF.textContent = `${ratio.f}%`;
  if (lC) lC.textContent = `${ratio.c}%`;

  const prevP = document.getElementById('pfc-prev-p');
  const prevF = document.getElementById('pfc-prev-f');
  const prevC = document.getElementById('pfc-prev-c');
  if (prevP) prevP.style.width = `${ratio.p}%`;
  if (prevF) prevF.style.width = `${ratio.f}%`;
  if (prevC) prevC.style.width = `${ratio.c}%`;

  // プリセットのアクティブ状態
  document.querySelectorAll('[data-pfc-preset]').forEach((btn) => {
    const [pp, pf, pc] = btn.dataset.pfcPreset.split(',').map(Number);
    btn.classList.toggle('active', pp === ratio.p && pf === ratio.f && pc === ratio.c);
  });

  // 今日の総消費ベースでの目標グラム数プレビュー（カロリー補正込み）
  const offset = Number(ratio.calorieOffset || 0);
  const rangeOff = document.getElementById('range-cal-offset');
  const labelOff = document.getElementById('label-cal-offset');
  if (rangeOff) rangeOff.value = offset;
  if (labelOff) {
    const modeStr = offset === 0 ? '維持' : offset < 0 ? '減量' : '増量';
    labelOff.textContent = `${offset > 0 ? '+' : offset === 0 ? '±' : ''}${offset} kcal（${modeStr}）`;
  }
  document.querySelectorAll('[data-cal-offset]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.calOffset) === offset);
  });

  const targetDate = selectedSummaryDate;
  const burn = Math.round(Number(activityMap[targetDate]?.totalCaloriesKcal || 0)) + store.getManualWorkoutTotals(targetDate).activeCalories;
  const targets = calcPfcTargets(burn, state, ratio);
  const previewText = document.getElementById('pfc-target-preview-text');
  if (previewText) {
    const offTag = offset !== 0 ? ` (${offset > 0 ? '+' : ''}${offset})` : '';
    previewText.textContent = `目標 ${targets.targetKcal.toLocaleString('ja-JP')}kcal${offTag}: P ${targets.protein}g / F ${targets.fat}g / C ${targets.carbs}g`;
  }
}

function renderPfcTriangleSvg(containerEl, totals, targets) {
  if (!containerEl) return;

  const MAX_PCT = 150;
  const cx = 140;
  const cy = 122;

  // 3頂点: 上 = P, 右下 = F, 左下 = C（外枠は常に半径84で凡例の内側に収め、文字と絶対に被らない）
  const axes = [
    {
      key: 'protein',
      short: 'P',
      label: 'タンパク質',
      angle: -Math.PI / 2,
      color: '#FA114F',
      actual: Math.round(Number(totals.protein || 0)),
      target: targets.protein,
      labelX: 140,
      labelY1: 14,
      labelY2: 26,
      anchor: 'middle'
    },
    {
      key: 'fat',
      short: 'F',
      label: '脂質',
      angle: Math.PI / 6, // 30deg
      color: '#FFD60A',
      actual: Math.round(Number(totals.fat || 0)),
      target: targets.fat,
      labelX: 214,
      labelY1: 181,
      labelY2: 193,
      anchor: 'middle'
    },
    {
      key: 'carbs',
      short: 'C',
      label: '炭水化物',
      angle: (5 * Math.PI) / 6, // 150deg
      color: '#00D7FF',
      actual: Math.round(Number(totals.carbs || 0)),
      target: targets.carbs,
      labelX: 66,
      labelY1: 181,
      labelY2: 193,
      anchor: 'middle'
    }
  ];

  // 達成率判定:
  // - 普段(全項目100%以下): 100%枠を最大半径84で凡例ギリギリまで大きく表示
  // - 100%超過時: 自動ズームアウトして100%枠を64、150%枠を最大半径84に収め、文字被りを完全に防ぐ
  const pctList = axes.map((a) => (a.target > 0 ? (a.actual / a.target) * 100 : 0));
  const isAnyOver = pctList.some((p) => p > 100);
  const isCfOver = pctList[1] > 100 || pctList[2] > 100;

  const R100 = isAnyOver ? 64 : 84;
  const R150 = 84;

  const pctToRadius = (pct) => {
    const clamped = Math.max(0, Math.min(MAX_PCT, pct));
    if (clamped <= 100) {
      return R100 * (clamped / 100);
    }
    return R100 + (R150 - R100) * ((clamped - 100) / 50);
  };

  const pointAt = (angle, pct) => {
    const r = pctToRadius(pct);
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  };

  const triPoints = (pct) =>
    axes
      .map((a) => pointAt(a.angle, pct).map((v) => v.toFixed(1)).join(','))
      .join(' ');

  const grid150 = isAnyOver
    ? isCfOver
      ? `<polygon points="${triPoints(150)}" fill="rgba(255,69,58,0.16)" stroke="rgba(255,69,58,0.68)" stroke-width="1.5"/>`
      : `<polygon points="${triPoints(150)}" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.28)" stroke-width="1.3"/>`
    : '';

  const grid100 = `<polygon points="${triPoints(100)}" fill="${isCfOver ? '#1C1C1E' : 'rgba(255,255,255,0.02)'}" stroke="rgba(146,232,42,0.78)" stroke-width="1.6" stroke-dasharray="4 3"/>`;
  const grid50 = `<polygon points="${triPoints(50)}" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="1"/>`;

  // 中心から3頂点への軸線（普段は100%まで、超過時は150%まで）
  const maxSpokePct = isAnyOver ? 150 : 100;
  const spokes = axes
    .map((a) => {
      const [x, y] = pointAt(a.angle, maxSpokePct);
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>`;
    })
    .join('');

  // 実測データポリゴン
  const hasAny = pctList.some((p) => p > 0);
  const dataPoints = axes
    .map((a, idx) => pointAt(a.angle, pctList[idx]).map((v) => v.toFixed(1)).join(','))
    .join(' ');

  const dataPolygon = hasAny
    ? `<polygon points="${dataPoints}" fill="url(#pfcTriGrad)" stroke="#FFFFFF" stroke-opacity="0.88" stroke-width="2" stroke-linejoin="round"/>`
    : '';

  // 各頂点のドット（F または C が 100% 超えのときのみ赤警告）
  const dots = axes
    .map((a, idx) => {
      const pct = pctList[idx];
      const [x, y] = pointAt(a.angle, pct);
      const isWarn = idx > 0 && pct > 100;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${hasAny ? 4.4 : 2.5}" fill="${isWarn ? '#FF453A' : a.color}" stroke="#1C1C1E" stroke-width="1.6"/>`;
    })
    .join('');

  // 目盛りラベル (0%, 100%, 超過時のみ 150%)
  const [, y100] = pointAt(-Math.PI / 2, 100);
  const [, y150] = pointAt(-Math.PI / 2, 150);
  const scaleLabels = `
    <text x="${cx}" y="${(cy + 4).toFixed(1)}" text-anchor="middle" fill="rgba(255,255,255,0.45)" font-size="9" font-weight="700">0%</text>
    <text x="${(cx + 6).toFixed(1)}" y="${(y100 + 3).toFixed(1)}" text-anchor="start" fill="#92E82A" font-size="9.5" font-weight="700" paint-order="stroke" stroke="#1C1C1E" stroke-width="3">100%</text>
    ${isAnyOver ? `<text x="${(cx + 6).toFixed(1)}" y="${(y150 + 3).toFixed(1)}" text-anchor="start" fill="${isCfOver ? '#FF6961' : 'rgba(255,255,255,0.65)'}" font-size="9" font-weight="700" paint-order="stroke" stroke="#1C1C1E" stroke-width="3">150%</text>` : ''}
  `;

  // 各頂点の栄養素ラベル（常に図の外側にクリーン配置）
  const vertexLabels = axes
    .map((a, idx) => {
      const pct = Math.round(pctList[idx]);
      const pctColor = idx > 0 && pct > 100 ? '#FF453A' : a.color;
      return `
        <text x="${a.labelX}" y="${a.labelY1}" text-anchor="${a.anchor}" fill="#F5F5F7" font-size="12" font-weight="700">
          ${a.short} <tspan fill="${pctColor}">${pct}%</tspan>
        </text>
        <text x="${a.labelX}" y="${a.labelY2}" text-anchor="${a.anchor}" fill="#A1A1A6" font-size="10.2" font-weight="600">
          ${a.actual} / ${a.target}g
        </text>
      `;
    })
    .join('');

  containerEl.innerHTML = `
    <svg viewBox="22 0 236 200" class="pfc-triangle-svg" role="img" aria-label="PFCバランス三角形チャート（中心0%、100%基準、超過時150%）">
      <defs>
        <linearGradient id="pfcTriGrad" x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stop-color="#FA114F" stop-opacity="0.45"/>
          <stop offset="55%" stop-color="#FFD60A" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="#00D7FF" stop-opacity="0.42"/>
        </linearGradient>
      </defs>
      ${grid150}
      ${grid100}
      ${grid50}
      ${spokes}
      ${dataPolygon}
      ${dots}
      ${scaleLabels}
      ${vertexLabels}
    </svg>
  `;
}

function renderCalorieHistoryChart(state = store.state) {
  const container = document.getElementById('cal-history-chart');
  const summaryEl = document.getElementById('cal-chart-summary');
  if (!container) return;

  const todayStr = formatLocalDate();
  if (calChartMode === 'week') {
    const dates = getLastNDates(7);
    const rows = dates.map((dateStr) => {
      const intake = store.getMealTotals(dateStr).calories;
      const burn =
        Math.round(Number(activityMap[dateStr]?.totalCaloriesKcal || 0)) +
        store.getManualWorkoutTotals(dateStr).activeCalories;
      return { dateStr, intake, burn, diff: intake - burn };
    });
    const maxKcal = Math.max(1500, ...rows.map((r) => Math.max(r.intake, r.burn)));
    const validDiffs = rows.filter((r) => r.intake > 0 && r.burn > 0).map((r) => r.diff);
    const avgDiff = validDiffs.length ? Math.round(validDiffs.reduce((a, b) => a + b, 0) / validDiffs.length) : null;
    if (summaryEl) {
      summaryEl.textContent =
        avgDiff !== null
          ? `7日平均収支 ${avgDiff >= 0 ? '+' : ''}${avgDiff.toLocaleString('ja-JP')} kcal`
          : '直近7日間 摂取 vs 総消費';
    }

    container.innerHTML = `
      <div class="cal-dual-bars">
        ${rows
          .map((r) => {
            const inH = r.intake > 0 ? Math.max(6, Math.round((r.intake / maxKcal) * 100)) : 4;
            const bnH = r.burn > 0 ? Math.max(6, Math.round((r.burn / maxKcal) * 100)) : 4;
            const d = new Date(`${r.dateStr}T00:00:00`);
            const isToday = r.dateStr === todayStr;
            const hasBoth = r.intake > 0 && r.burn > 0;
            const diffStr = hasBoth ? `${r.diff >= 0 ? '+' : ''}${r.diff}` : '--';
            const diffColor = hasBoth ? (r.diff <= 0 ? '#92E82A' : '#FF9F0A') : 'var(--text-tertiary)';
            return `
              <div class="cal-dual-col ${isToday ? 'is-today' : ''}">
                <span class="cal-dual-diff tabular" style="color:${diffColor};">${diffStr}</span>
                <div class="cal-dual-tracks">
                  <div class="cal-dual-bar intake" style="height:${inH}%;"></div>
                  <div class="cal-dual-bar burn" style="height:${bnH}%;"></div>
                </div>
                <span class="cal-dual-day">${WEEKDAY_SHORT[d.getDay()]}</span>
              </div>
            `;
          })
          .join('')}
      </div>
      <div class="cal-dual-legend">
        <span><span class="pfc-dot dot-f" style="display:inline-block; margin-right:4px;"></span>摂取 kcal</span>
        <span><span class="pfc-dot dot-p" style="display:inline-block; margin-right:4px;"></span>総消費 kcal</span>
      </div>
    `;
    return;
  }

  // Monthly Diverging Bar Chart (直近6ヶ月の1日平均収支: ゼロライン上下)
  const now = new Date();
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const mealDates = Object.keys(state.meals || {}).filter((k) => k.startsWith(ym));
    const diffs = [];
    mealDates.forEach((dk) => {
      const intake = store.getMealTotals(dk).calories;
      const burn =
        Math.round(Number(activityMap[dk]?.totalCaloriesKcal || 0)) +
        store.getManualWorkoutTotals(dk).activeCalories;
      if (intake > 0 && burn > 0) diffs.push(intake - burn);
    });
    const avg = diffs.length ? Math.round(diffs.reduce((a, b) => a + b, 0) / diffs.length) : null;
    months.push({ ym, label: `${d.getMonth() + 1}月`, avg, count: diffs.length });
  }

  if (summaryEl) summaryEl.textContent = '直近6ヶ月 1日平均カロリー収支（0基準）';

  const W = 310;
  const H = 128;
  const padL = 18;
  const padR = 18;
  const midY = 64;
  const maxHalfH = 40;
  const maxAbs = Math.max(400, ...months.filter((m) => m.avg !== null).map((m) => Math.abs(m.avg)));
  const colW = (W - padL - padR) / months.length;

  const barsSvg = months
    .map((m, i) => {
      const cx = padL + colW * i + colW / 2;
      const barW = 20;
      const isCur = i === months.length - 1;
      if (m.avg === null) {
        return `
          <text x="${cx.toFixed(1)}" y="${midY - 6}" text-anchor="middle" fill="#636366" font-size="9">--</text>
          <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${isCur ? '#F5F5F7' : '#8E8E93'}" font-size="10" font-weight="700">${m.label}</text>
        `;
      }
      const h = Math.max(5, (Math.abs(m.avg) / maxAbs) * maxHalfH);
      const isMinus = m.avg <= 0;
      const y = isMinus ? midY : midY - h;
      const color = isMinus ? '#92E82A' : '#FF9F0A';
      const valY = isMinus ? midY + h + 11 : midY - h - 5;
      return `
        <rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" rx="4" fill="${color}" fill-opacity="${isCur ? '0.95' : '0.72'}"/>
        <text x="${cx.toFixed(1)}" y="${valY.toFixed(1)}" text-anchor="middle" fill="${color}" font-size="9" font-weight="700">${m.avg >= 0 ? '+' : ''}${m.avg}</text>
        <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${isCur ? '#F5F5F7' : '#8E8E93'}" font-size="10" font-weight="700">${m.label}</text>
      `;
    })
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block; margin-top:4px;" role="img" aria-label="月間平均カロリー収支グラフ">
      <line x1="${padL}" y1="${midY}" x2="${W - padR}" y2="${midY}" stroke="rgba(255,255,255,0.28)" stroke-width="1" stroke-dasharray="3 3"/>
      <text x="${W - 2}" y="${midY + 3}" text-anchor="end" fill="#8E8E93" font-size="8.5" font-weight="700">0</text>
      ${barsSvg}
    </svg>
  `;
}

function renderNutritionSection(state) {
  const targetDate = selectedSummaryDate;
  const todayStr = formatLocalDate();
  const isToday = targetDate === todayStr;
  const totals = store.getMealTotals(targetDate);
  const meals = store.getMealsForDate(targetDate);
  const burn = Math.round(Number(activityMap[targetDate]?.totalCaloriesKcal || 0)) + store.getManualWorkoutTotals(targetDate).activeCalories;
  const targets = calcPfcTargets(burn, state);

  document.getElementById('val-intake-kcal').textContent = totals.calories.toLocaleString('ja-JP');

  const offset = Number(targets.offset || 0);
  const burnLabelEl = document.getElementById('label-burn-kcal');
  const balLabelEl = document.getElementById('label-balance-kcal');
  const effectiveGoalKcal = burn > 0 ? Math.max(600, burn + offset) : 0;

  if (offset !== 0 && burn > 0) {
    if (burnLabelEl) burnLabelEl.textContent = `目標摂取 (${offset > 0 ? '+' : ''}${offset})`;
    if (balLabelEl) balLabelEl.textContent = '目標との差';
    document.getElementById('val-burn-kcal').textContent = effectiveGoalKcal.toLocaleString('ja-JP');
  } else {
    if (burnLabelEl) burnLabelEl.textContent = '総消費カロリー';
    if (balLabelEl) balLabelEl.textContent = '収支バランス';
    document.getElementById('val-burn-kcal').textContent = burn.toLocaleString('ja-JP');
  }

  const balEl = document.getElementById('val-balance-kcal');
  if (burn > 0 || totals.calories > 0) {
    const compareBase = offset !== 0 && burn > 0 ? effectiveGoalKcal : burn;
    const diff = totals.calories - compareBase;
    balEl.textContent = `${diff >= 0 ? '+' : ''}${diff.toLocaleString('ja-JP')} kcal`;
    balEl.style.color = diff <= 0 ? '#92E82A' : '#FF9F0A';
  } else {
    balEl.textContent = '--';
    balEl.style.color = '';
  }

  renderPfcTriangleSvg(document.getElementById('pfc-triangle-chart'), totals, targets);

  const countPill = document.getElementById('meal-count-pill');
  if (countPill) countPill.textContent = `${meals.length}件 ›`;

  const detailTitle = document.getElementById('meal-detail-title');
  if (detailTitle) {
    if (isToday) {
      detailTitle.textContent = '今日の食事一覧';
    } else {
      const d = new Date(`${targetDate}T00:00:00`);
      detailTitle.textContent = `${d.getMonth() + 1}月${d.getDate()}日(${WEEKDAY_SHORT[d.getDay()]})の食事一覧`;
    }
  }

  renderCalorieHistoryChart(state);

  const listEl = document.getElementById('meal-list');
  if (!meals.length) {
    listEl.innerHTML = '<p class="empty-note">まだ今日の食事記録はありません。「ご飯を撮って記録」で写真から自動計算できます。</p>';
  } else {
    listEl.innerHTML = meals
      .map(
        (m) => `
          <div class="row-tile">
            <div class="row-tile-left" data-edit-meal="${m.id}" style="cursor:pointer; flex:1;" title="タップして編集">
              <span class="row-tile-icon">🍽️</span>
              <div>
                <div class="row-tile-title">${escapeHtml(m.name)}</div>
                <div class="row-tile-sub tabular">${escapeHtml(m.time)} ・ ${m.calories}kcal (P${m.protein} F${m.fat} C${m.carbs})</div>
              </div>
            </div>
            <button class="meal-del-btn" data-delete-meal="${m.id}">削除</button>
          </div>
        `
      )
      .join('');
  }
}

const GEMINI_SPARKLE_SVG = `
  <svg class="gem-model-avatar" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#8AB4F8" d="M12 2C12.4 7.2 16.8 11.6 22 12C16.8 12.4 12.4 16.8 12 22C11.6 16.8 7.2 12.4 2 12C7.2 11.6 11.6 7.2 12 2Z"/>
  </svg>
`;

const EDIT_PENCIL_SVG = `
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
  </svg>
`;

function formatGeminiMarkdown(raw) {
  const escaped = escapeHtml(raw || '');
  const lines = escaped.split('\n');
  let html = '';
  let inList = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const bulletMatch = trimmed.match(/^[-*・]\s+(.*)$/);
    if (bulletMatch) {
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      html += `<li>${applyInlineMd(bulletMatch[1])}</li>`;
    } else {
      if (inList) {
        html += '</ul>';
        inList = false;
      }
      if (trimmed.length > 0) {
        html += `<p>${applyInlineMd(trimmed)}</p>`;
      }
    }
  }
  if (inList) html += '</ul>';
  return html || '<p></p>';
}

function applyInlineMd(text) {
  return text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

function formatModelShortLabel(modelId) {
  if (!modelId) return '3.5 Flash';
  if (modelId.includes('flash-lite')) return '3.5 Flash Lite';
  if (modelId.includes('3.5-flash')) return '3.5 Flash';
  return modelId.replace(/^gemini-/, '');
}

function renderAiChat(state) {
  const hasKey = Boolean(getGeminiApiKey());
  const banner = document.getElementById('ai-key-banner');
  if (banner) banner.style.display = hasKey ? 'none' : 'flex';

  const modelLabel = document.getElementById('gemini-model-label');
  if (modelLabel) modelLabel.textContent = formatModelShortLabel(getGeminiModel());

  const scroll = document.getElementById('ai-chat-scroll');
  if (!scroll) return;
  const history = state.chatHistory || [];

  if (!history.length && !aiBusy) {
    const playerName = escapeHtml(state.player?.name || 'Adventurer');
    scroll.innerHTML = `
      <div class="gemini-welcome">
        <div>
          <div class="gemini-greeting">こんにちは、${playerName}さん</div>
          <div class="gemini-greeting-sub">今日の動きや食事、トレーニングについて何でも相談できます</div>
        </div>
        <div class="gemini-suggestions">
          <button type="button" class="gemini-suggest-card" data-prompt="今日の歩数・消費カロリー・運動を見て、今日の調子と評価を教えて">今日の歩数と活動量を評価する</button>
          <button type="button" class="gemini-suggest-card" data-prompt="直近7日間の疲れや動きを踏まえて、今日のトレーニングメニューを調整して">今日のトレーニングメニューを相談する</button>
          <button type="button" class="gemini-suggest-card" data-prompt="今日の摂取カロリー・PFCと消費カロリーの収支を見て、あと何を食べるとベストか教えて">残りの食事とPFCバランスを相談する</button>
          <button type="button" class="gemini-suggest-card" data-prompt="今週の歩数や運動ペースを見て、週末のランニングや休息の組み方を提案して">今週のランニングと休息を計画する</button>
        </div>
      </div>
    `;
    return;
  }

  scroll.innerHTML = history
    .map((m, idx) => {
      if (m.role === 'user') {
        if (editingChatIndex === idx) {
          const cleanOriginal = String(m.text || '').replace(/^\[写真\d+枚添付\]\n?/, '').replace(/^📷 \[写真\d+枚添付\]\n?/, '');
          return `
            <div class="gem-user-row">
              <div class="gem-edit-card">
                <textarea id="textarea-edit-chat" rows="3">${escapeHtml(cleanOriginal)}</textarea>
                <div class="gem-edit-actions">
                  <button type="button" class="gem-chip-btn" style="color:#c4c7c5;" data-cancel-edit-chat>キャンセル</button>
                  <button type="button" class="gem-chip-btn" style="background:#a8c7fa; color:#062e6f;" data-submit-edit-chat="${idx}">更新して送信</button>
                </div>
              </div>
            </div>
          `;
        }
        return `
          <div class="gem-user-row">
            <div class="gem-user-bubble">${escapeHtml(m.text)}</div>
            <button type="button" class="gem-user-edit-btn" data-edit-chat="${idx}">${EDIT_PENCIL_SVG} 編集</button>
          </div>
        `;
      }

      const chips = [];
      const todayStr = formatLocalDate();
      (m.recordedMeals || []).forEach((rm) => {
        const dTag = rm.date && rm.date !== todayStr ? ` [${rm.date.slice(5)}]` : '';
        chips.push(`
          <div class="gem-action-chip">
            <div class="gem-action-left">
              <span class="gem-action-dot gem-dot-meal"></span>
              <span>食事を記録しました${dTag}: ${escapeHtml(rm.name)} (${rm.calories} kcal / P${rm.protein} F${rm.fat} C${rm.carbs})</span>
            </div>
            <button type="button" class="gem-chip-btn danger" data-undo-ai-meal="${rm.id}" data-meal-date="${rm.date}">取消</button>
          </div>
        `);
      });
      (m.executedLogs || []).forEach((logText) => {
        chips.push(`
          <div class="gem-action-chip">
            <div class="gem-action-left">
              <span class="gem-action-dot gem-dot-exec"></span>
              <span>${escapeHtml(logText)}</span>
            </div>
          </div>
        `);
      });
      (m.recordedMemories || []).forEach((mem) => {
        chips.push(`
          <div class="gem-action-chip">
            <div class="gem-action-left">
              <span class="gem-action-dot gem-dot-mem"></span>
              <span>メモリに保存しました: ${escapeHtml(mem)}</span>
            </div>
          </div>
        `);
      });
      if (m.suggestedQuest) {
        chips.push(`
          <div class="gem-action-chip">
            <div class="gem-action-left">
              <span class="gem-action-dot gem-dot-quest"></span>
              <span>タスク提案: ${escapeHtml(m.suggestedQuest.title)}</span>
            </div>
            <button type="button" class="gem-chip-btn" data-accept-ai-quest="${idx}">追加</button>
          </div>
        `);
      }

      const actionsHtml = chips.length ? `<div class="gem-actions-stack">${chips.join('')}</div>` : '';
      return `
        <div class="gem-model-row">
          ${GEMINI_SPARKLE_SVG}
          <div class="gem-model-body">
            ${formatGeminiMarkdown(m.text)}
            ${actionsHtml}
          </div>
        </div>
      `;
    })
    .join('');

  if (aiBusy) {
    scroll.innerHTML += `
      <div class="gem-model-row">
        <svg class="gem-model-avatar thinking" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#8AB4F8" d="M12 2C12.4 7.2 16.8 11.6 22 12C16.8 12.4 12.4 16.8 12 22C11.6 16.8 7.2 12.4 2 12C7.2 11.6 11.6 7.2 12 2Z"/>
        </svg>
        <div class="gem-model-body" style="color:#9aa0a6;">回答を作成しています...</div>
      </div>
    `;
  }
  if (editingChatIndex === null) {
    scroll.scrollTop = scroll.scrollHeight;
  }
}

function renderFavoriteMeals(state = store.state) {
  const favs = state.favoriteMeals || [];

  // 1. 食事記録シート内の「My定番メニューから選ぶ」ボタンラベル更新
  const openFavBtn = document.getElementById('btn-meal-sheet-open-fav');
  if (openFavBtn) {
    openFavBtn.textContent = favs.length ? `My定番メニューから選ぶ（${favs.length}件） ›` : 'My定番メニューを開く ›';
  }

  // 2. My定番管理・編集シート内の一覧
  const mgrList = document.getElementById('fav-manager-list');
  if (mgrList) {
    if (!favs.length) {
      mgrList.innerHTML = '<p class="empty-note">まだMy定番メニューはありません。下のフォームから追加するか、Geminiチャットで「今のを定番に登録して」と伝えてください。</p>';
    } else {
      mgrList.innerHTML = favs
        .map(
          (f) => `
            <div class="row-tile">
              <div class="row-tile-left">
                <div>
                  <div class="row-tile-title">${escapeHtml(f.name)}</div>
                  <div class="row-tile-sub tabular">${f.calories}kcal (P${f.protein} F${f.fat} C${f.carbs})</div>
                </div>
              </div>
              <div style="display:flex; gap:6px; align-items:center; flex-shrink:0;">
                <button type="button" class="btn-complete-pill" data-quick-fav-meal="${f.id}">記録</button>
                <button type="button" class="apple-pill-btn" data-edit-fav-meal="${f.id}">編集</button>
                <button type="button" class="meal-del-btn" data-del-fav-meal="${f.id}">削除</button>
              </div>
            </div>
          `
        )
        .join('');
    }
  }
}

function renderAiMemoryList(state = store.state) {
  const el = document.getElementById('ai-memory-list');
  if (!el) return;
  const memories = state.aiProfile?.memories || [];
  if (!memories.length) {
    el.innerHTML = '<p class="empty-note">まだ登録なし（会話中に出てきた体質・怪我・好みもワンタップで記憶できます）</p>';
    return;
  }
  el.innerHTML = memories
    .map(
      (mem, idx) => `
        <div class="memory-item">
          <span>${escapeHtml(mem)}</span>
          <button type="button" class="memory-del" data-remove-memory="${idx}">✕</button>
        </div>
      `
    )
    .join('');
}

function renderCalendarSection() {
  const status = calendarService.getStatus();
  const statusLabel = document.getElementById('label-gcal-status');
  const bioLabel = document.getElementById('label-biometric-status');

  if (bioLabel) {
    bioLabel.textContent = `顔認証 / 指紋認証ロック: ${isBiometricEnabled() ? 'ON' : 'OFF'}`;
  }
  if (statusLabel) {
    statusLabel.textContent = status.connected
      ? `Googleカレンダー連携: 接続中 (${status.email || 'Google'} / ${calendarService.events.length}件取得)`
      : 'Googleカレンダー連携: 未連携（タップで接続）';
  }
}

function renderSleepSection(state = store.state) {
  const sleep = state.sleep || { activeSession: null, logs: {} };
  const todayKey = formatLocalDate();
  const lastLog = sleep.logs?.[todayKey] || Object.values(sleep.logs || {}).sort((a, b) => (b.wakeTime || 0) - (a.wakeTime || 0))[0];

  const lastLabel = document.getElementById('sleep-last-duration');
  if (lastLabel) {
    if (lastLog && lastLog.durationMinutes) {
      const h = Math.floor(lastLog.durationMinutes / 60);
      const m = lastLog.durationMinutes % 60;
      lastLabel.textContent = `直近: ${h}時間${String(m).padStart(2, '0')}分 ›`;
    } else {
      lastLabel.textContent = '直近: 未記録 ›';
    }
  }

  const idleView = document.getElementById('sleep-idle-view');
  const activeView = document.getElementById('sleep-active-view');
  const active = sleep.activeSession;
  if (!idleView || !activeView) return;

  if (active) {
    idleView.style.display = 'none';
    activeView.style.display = 'block';
    const bed = new Date(active.bedTime);
    const bedStr = `${String(bed.getHours()).padStart(2, '0')}:${String(bed.getMinutes()).padStart(2, '0')}`;
    const metaEl = document.getElementById('sleep-active-meta');
    if (metaEl) {
      metaEl.textContent = `就寝 ${bedStr} ・ 目覚まし ${active.alarmTime || 'OFF'}`;
    }
    const badgeEl = document.getElementById('sleep-status-badge');
    if (badgeEl) {
      badgeEl.textContent = sleepAlarm.isRinging ? '目覚まし時刻です' : 'おやすみ計測中';
    }
  } else {
    idleView.style.display = 'block';
    activeView.style.display = 'none';
  }
  renderSleepDetail(state);
}

function renderSleepDetail(state = store.state) {
  const logs = state.sleep?.logs || {};
  const dates = getLastNDates(7);
  const todayStr = formatLocalDate();
  const minsList = dates.map((d) => Number(logs[d]?.durationMinutes || 0));
  const recorded = minsList.filter((v) => v > 0);
  const avgMins = recorded.length ? Math.round(recorded.reduce((a, b) => a + b, 0) / recorded.length) : 0;

  const avgEl = document.getElementById('sleep-week-avg');
  const cntEl = document.getElementById('sleep-week-count');
  if (avgEl) {
    avgEl.textContent = avgMins
      ? `7日間平均 ${Math.floor(avgMins / 60)}時間${String(avgMins % 60).padStart(2, '0')}分`
      : '7日間平均 --';
  }
  if (cntEl) cntEl.textContent = `記録 ${recorded.length}日`;

  const barsEl = document.getElementById('sleep-week-bars');
  const monthChartEl = document.getElementById('sleep-month-chart');
  if (barsEl) barsEl.style.display = sleepChartMode === 'week' ? 'grid' : 'none';
  if (monthChartEl) monthChartEl.style.display = sleepChartMode === 'month' ? 'block' : 'none';

  if (barsEl && sleepChartMode === 'week') {
    const maxMins = Math.max(480, ...minsList);
    barsEl.innerHTML = dates
      .map((dateStr, i) => {
        const m = minsList[i];
        const pct = m > 0 ? Math.max(8, Math.round((m / maxMins) * 100)) : 4;
        const hrsLabel = m > 0 ? `${(m / 60).toFixed(1)}h` : '--';
        const d = new Date(`${dateStr}T00:00:00`);
        const isToday = dateStr === todayStr;
        return `
          <div class="bar-col ${isToday ? 'is-today' : ''}" style="--bar-color: #BF5AF2">
            <span class="bar-num tabular">${hrsLabel}</span>
            <div class="bar-track"><div class="bar-fill" style="height: ${pct}%;"></div></div>
            <span class="bar-day">${WEEKDAY_SHORT[d.getDay()]}</span>
          </div>
        `;
      })
      .join('');
  }

  if (monthChartEl && sleepChartMode === 'month') {
    const now = new Date();
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const vals = Object.values(logs)
        .filter((x) => x && String(x.date || '').startsWith(ym) && Number(x.durationMinutes) > 0)
        .map((x) => Number(x.durationMinutes) / 60);
      const avgHrs = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      months.push({ label: `${d.getMonth() + 1}月`, avg: avgHrs, count: vals.length });
    }
    const validHrs = months.filter((m) => m.avg !== null).map((m) => m.avg);
    const minH = Math.max(3, Math.floor(Math.min(5.5, ...(validHrs.length ? validHrs : [6]))));
    const maxH = Math.ceil(Math.max(8.5, ...(validHrs.length ? validHrs : [8])));
    const spanH = Math.max(1, maxH - minH);

    const W = 320;
    const H = 132;
    const padL = 22;
    const padR = 22;
    const padT = 22;
    const padB = 24;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const yFor = (h) => padT + ((maxH - h) / spanH) * plotH;
    const xFor = (i) => padL + (months.length > 1 ? (plotW * i) / (months.length - 1) : plotW / 2);

    const pts = months.map((m, i) => ({
      ...m,
      x: xFor(i),
      y: m.avg !== null ? yFor(m.avg) : null
    }));
    const validPts = pts.filter((p) => p.y !== null);
    const linePoints = validPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPoints =
      validPts.length >= 2
        ? `${validPts[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} ${linePoints} ${validPts[validPts.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)}`
        : '';

    const y7h = yFor(7.0);
    const dotsSvg = pts
      .map((p, i) => {
        const isCur = i === pts.length - 1;
        const labelSvg = `<text x="${p.x.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${isCur ? '#F5F5F7' : '#8E8E93'}" font-size="10" font-weight="700">${p.label}</text>`;
        if (p.y === null) return labelSvg;
        return `
          ${labelSvg}
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isCur ? 4.5 : 3.5}" fill="#BF5AF2" stroke="#1C1C1E" stroke-width="1.5"/>
          <text x="${p.x.toFixed(1)}" y="${(p.y - 8).toFixed(1)}" text-anchor="middle" fill="${isCur ? '#F5F5F7' : '#D1D1D6'}" font-size="9.5" font-weight="700">${p.avg.toFixed(1)}h</text>
        `;
      })
      .join('');

    monthChartEl.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;" role="img" aria-label="月間平均睡眠時間の推移グラフ">
        <defs>
          <linearGradient id="sleepAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#BF5AF2" stop-opacity="0.34"/>
            <stop offset="100%" stop-color="#BF5AF2" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        <line x1="${padL}" y1="${y7h.toFixed(1)}" x2="${W - padR}" y2="${y7h.toFixed(1)}" stroke="rgba(146,232,42,0.5)" stroke-width="1" stroke-dasharray="4 3"/>
        <text x="${W - 2}" y="${(y7h + 3).toFixed(1)}" text-anchor="end" fill="#92E82A" font-size="8.5" font-weight="700">7h</text>
        ${areaPoints ? `<polygon points="${areaPoints}" fill="url(#sleepAreaGrad)"/>` : ''}
        ${validPts.length >= 2 ? `<polyline points="${linePoints}" fill="none" stroke="#BF5AF2" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
        ${dotsSvg}
      </svg>
    `;
  }

  const listEl = document.getElementById('sleep-history-list');
  if (listEl) {
    const entries = Object.values(logs)
      .filter((x) => x && x.date)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .slice(0, 14);
    if (!entries.length) {
      listEl.innerHTML = '<p class="empty-note">睡眠記録はまだありません。下のフォームから手動で記録することもできます。</p>';
    } else {
      listEl.innerHTML = entries
        .map((rec) => {
          const h = Math.floor((rec.durationMinutes || 0) / 60);
          const m = (rec.durationMinutes || 0) % 60;
          const bed = rec.bedTime ? new Date(rec.bedTime) : null;
          const wake = rec.wakeTime ? new Date(rec.wakeTime) : null;
          const rangeStr =
            bed && wake
              ? `${String(bed.getHours()).padStart(2, '0')}:${String(bed.getMinutes()).padStart(2, '0')} 〜 ${String(wake.getHours()).padStart(2, '0')}:${String(wake.getMinutes()).padStart(2, '0')}`
              : '';
          return `
            <div class="row-tile">
              <div class="row-tile-left">
                <div>
                  <div class="row-tile-title tabular">${escapeHtml(rec.date)} ・ ${h}時間${String(m).padStart(2, '0')}分</div>
                  <div class="row-tile-sub tabular">${escapeHtml(rangeStr)}</div>
                </div>
              </div>
              <button type="button" class="meal-del-btn" data-delete-sleep="${escapeHtml(rec.date)}">削除</button>
            </div>
          `;
        })
        .join('');
    }
  }
}

function renderWeightSection() {
  const stats = store.getWeightStats();
  const latestEl = document.getElementById('val-weight-latest');
  const avgEl = document.getElementById('val-weight-month-avg');
  const diffEl = document.getElementById('val-weight-diff');
  const cntEl = document.getElementById('weight-month-count');

  if (latestEl) latestEl.textContent = stats.latest ? stats.latest.kg.toFixed(1) : '--';
  if (avgEl) avgEl.textContent = stats.thisMonth?.avg !== null ? stats.thisMonth.avg.toFixed(1) : '--';
  if (cntEl) cntEl.textContent = stats.thisMonth?.count ? `今月${stats.thisMonth.count}回 ›` : '記録する ›';
  if (diffEl) {
    if (stats.diffFromPrev !== null) {
      diffEl.textContent = `${stats.diffFromPrev >= 0 ? '+' : ''}${stats.diffFromPrev.toFixed(1)} kg`;
      diffEl.style.color = stats.diffFromPrev <= 0 ? '#92E82A' : '#FF9F0A';
    } else {
      diffEl.textContent = '--';
      diffEl.style.color = '';
    }
  }

  // Monthly line chart (6 months SVG)
  const chartEl = document.getElementById('weight-month-chart');
  if (chartEl) {
    const W = 320;
    const H = 148;
    const padL = 26;
    const padR = 26;
    const padT = 26;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const avgs = stats.months.map((m) => m.avg).filter((v) => v !== null);
    const minVal = avgs.length ? Math.floor(Math.min(...avgs) - 1) : 55;
    const maxVal = avgs.length ? Math.ceil(Math.max(...avgs) + 1) : 75;
    const span = Math.max(2, maxVal - minVal);

    const pts = stats.months.map((m, i) => {
      const x = padL + (plotW * i) / Math.max(1, stats.months.length - 1);
      const y = m.avg !== null ? padT + plotH - ((m.avg - minVal) / span) * plotH : null;
      return { x, y, ...m };
    });

    const validPts = pts.filter((p) => p.y !== null);
    const linePath =
      validPts.length >= 2
        ? validPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
        : '';
    const areaPath =
      validPts.length >= 2
        ? `${linePath} L ${validPts[validPts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${validPts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
        : '';

    const gridLines = [0, 0.5, 1]
      .map((r) => {
        const y = (padT + plotH * r).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>`;
      })
      .join('');

    const dotsAndLabels = pts
      .map((p, idx) => {
        const isCurrent = idx === pts.length - 1;
        const monthText = `<text x="${p.x.toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="${isCurrent ? '#F5F5F7' : '#98989D'}" font-size="10.5" font-weight="${isCurrent ? '700' : '600'}">${p.label}</text>`;
        if (p.y === null) {
          return monthText;
        }
        return `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isCurrent ? 4.8 : 3.8}" fill="${isCurrent ? '#00D7FF' : '#1C1C1E'}" stroke="#00D7FF" stroke-width="2.2"/>
          <text x="${p.x.toFixed(1)}" y="${(p.y - 10).toFixed(1)}" text-anchor="middle" fill="${isCurrent ? '#00D7FF' : '#E5E5EA'}" font-size="10.5" font-weight="700">${p.avg.toFixed(1)}</text>
          ${monthText}
        `;
      })
      .join('');

    chartEl.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;" role="img" aria-label="体重の月平均折れ線グラフ">
        <defs>
          <linearGradient id="weightAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#00D7FF" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#00D7FF" stop-opacity="0.0"/>
          </linearGradient>
        </defs>
        ${gridLines}
        ${areaPath ? `<path d="${areaPath}" fill="url(#weightAreaGrad)"/>` : ''}
        ${linePath ? `<path d="${linePath}" fill="none" stroke="#00D7FF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
        ${dotsAndLabels}
      </svg>
    `;
  }

  const listEl = document.getElementById('weight-history-list');
  if (listEl) {
    if (!stats.entries.length) {
      listEl.innerHTML = '<p class="empty-note">体重の記録はまだありません。週2〜3回ほど記録すると正確な月平均が出ます。</p>';
    } else {
      listEl.innerHTML = stats.entries
        .slice(0, 20)
        .map(
          (w) => `
            <div class="row-tile">
              <div class="row-tile-left">
                <div>
                  <div class="row-tile-title tabular">${w.kg.toFixed(1)} kg</div>
                  <div class="row-tile-sub tabular">${escapeHtml(w.date)}</div>
                </div>
              </div>
              <button type="button" class="meal-del-btn" data-delete-weight="${escapeHtml(w.date)}">削除</button>
            </div>
          `
        )
        .join('');
    }
  }
}

function renderAll(state = store.state, syncStatus = store.syncStatus) {
  renderHeader(state, syncStatus);
  renderPlayerCard(state);
  renderActivitySection(state);
  renderNutritionSection(state);
  renderSleepSection(state);
  renderWeightSection();
  renderCalendarSection();
  renderTodayRoutine(state);
  renderStatsTab(state);
  renderQuestsTab(state);
  renderShopTab(state);
  renderAiChat(state);
  if (boardController) {
    boardController.render(state.nodes);
  }
}

// ==========================================================================
// NODE SHEETS
// ==========================================================================
function openNodeDetailSheet(node) {
  selectedNode = node;
  const cat = CATEGORIES[node.category] || CATEGORIES.calisthenics;
  const parent = node.parentId ? store.state.nodes.find((n) => n.id === node.parentId) : null;
  const unlocked = !parent || (parent.level || 0) > 0;
  const cur = node.level || 0;
  const max = node.maxLevel || 1;

  document.getElementById('sheet-node-cat').textContent = `${cat.name}${node.stage ? ` ・ ${node.stage}` : ''}`;
  document.getElementById('sheet-node-title').textContent = node.title;
  document.getElementById('sheet-node-desc').textContent = node.desc || '説明なし';
  document.getElementById('sheet-node-lvl').textContent = `${cur} / ${max}`;
  document.getElementById('sheet-node-bar').style.width = `${Math.round((cur / max) * 100)}%`;

  const upBtn = document.getElementById('btn-upgrade-node');
  if (cur >= max) {
    upBtn.disabled = true;
    upBtn.textContent = '達成済み';
  } else if (!unlocked) {
    upBtn.disabled = true;
    upBtn.textContent = '前提目標を先に達成してください';
  } else {
    upBtn.disabled = false;
    upBtn.textContent = `ステップ達成を進める (${cur + 1}/${max})`;
  }

  document.getElementById('btn-delete-node').style.display = node.id === 'root_main' ? 'none' : 'block';
  openSheet('sheet-node');
}

function openEditNodeSheet(node = null) {
  const select = document.getElementById('input-node-parent');
  select.innerHTML = '<option value="">(なし)</option>';
  store.state.nodes.forEach((n) => {
    if (node && n.id === node.id) return;
    const opt = document.createElement('option');
    opt.value = n.id;
    opt.textContent = `${n.icon || '⭐'} ${n.title}`;
    select.appendChild(opt);
  });

  document.getElementById('edit-node-heading').textContent = node ? 'ノードを編集' : 'ノードを追加';
  document.getElementById('input-node-id').value = node ? node.id : '';
  document.getElementById('input-node-title').value = node ? node.title : '';
  document.getElementById('input-node-cat').value = node ? node.category : 'calisthenics';
  document.getElementById('input-node-max').value = node ? node.maxLevel : 3;
  document.getElementById('input-node-parent').value = node ? node.parentId || '' : 'root_main';
  document.getElementById('input-node-desc').value = node ? node.desc || '' : '';

  openSheet('sheet-edit-node');
}

// ==========================================================================
// EVENT WIRING
// ==========================================================================
function setupEvents() {
  initSheetSwipeToDismiss();

  // Settings sheet trigger
  document.getElementById('btn-open-settings')?.addEventListener('click', () => {
    haptic(10);
    renderCalendarSection();
    openSheet('sheet-settings');
  });

  // Bottom Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.tab;
      if (!next) return;
      haptic(10);
      switchTab(next, false);
    });
  });

  // Android 左端/右端スワイプ（戻るジェスチャー）＆ブラウザ戻るボタン対応
  window.addEventListener('popstate', () => {
    if (suppressPopClose) return;
    navDepth = Math.max(0, navDepth - 1);

    // 1. ボトムシートが開いていればシートだけ閉じる
    if (getActiveSheet()) {
      closeAllSheets(true);
      return;
    }
    // 2. AIチャット画面が開いていれば閉じる
    const aiEl = document.getElementById('ai-coach-modal');
    if (aiEl && aiEl.classList.contains('active')) {
      aiEl.classList.remove('active');
      aiEl.setAttribute('aria-hidden', 'true');
      return;
    }
    // 3. サマリー以外のタブにいればサマリーへ戻る
    if (currentTab !== 'today') {
      switchTab('today', true);
    }
  });

  // Close Sheets
  document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
    btn.addEventListener('click', () => closeAllSheets(false));
  });
  document.querySelectorAll('.sheet-backdrop').forEach((bg) => {
    bg.addEventListener('click', (e) => {
      if (e.target === bg) closeAllSheets(false);
    });
  });

  // Trend metric segmented control
  document.getElementById('trend-metric-switch').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    haptic(8);
    trendMetric = btn.dataset.metric;
    document.querySelectorAll('#trend-metric-switch .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
    renderWeekBars();
  });

  // Delegated clicks for routine/quest/reward buttons
  document.body.addEventListener('click', (e) => {
    const routineBtn = e.target.closest('[data-complete-routine]');
    if (routineBtn) {
      const dayIdx = Number(routineBtn.dataset.completeRoutine);
      const done = store.completeRoutine(dayIdx);
      if (done) {
        haptic(25);
        showToast(`${done.title} を完了しました`);
      }
      return;
    }

    const questBtn = e.target.closest('[data-complete-quest]');
    if (questBtn) {
      const done = store.completeQuest(questBtn.dataset.completeQuest);
      if (done) {
        haptic(25);
        showToast(`タスク「${done.title}」を完了しました`);
      }
      return;
    }

    const dayPill = e.target.closest('[data-day]');
    if (dayPill) {
      haptic(8);
      selectedWeekday = Number(dayPill.dataset.day);
      renderQuestsTab(store.state);
      return;
    }

    const buyBtn = e.target.closest('[data-buy-reward]');
    if (buyBtn) {
      const bought = store.buyReward(buyBtn.dataset.buyReward);
      if (bought) {
        haptic(30);
        showToast(`🎁 「${bought.name}」を交換しました！`);
      }
      return;
    }

    const delMealBtn = e.target.closest('[data-delete-meal]');
    if (delMealBtn) {
      store.deleteMeal(selectedSummaryDate, delMealBtn.dataset.deleteMeal);
      showToast('食事記録を削除しました');
      return;
    }

    const editMealTile = e.target.closest('[data-edit-meal]');
    if (editMealTile) {
      const target = store.getMealsForDate(selectedSummaryDate).find((m) => m.id === editMealTile.dataset.editMeal);
      if (target) {
        haptic(10);
        openMealSheetRef?.(target);
      }
      return;
    }

    const acceptQuestBtn = e.target.closest('[data-accept-ai-quest]');
    if (acceptQuestBtn) {
      const idx = Number(acceptQuestBtn.dataset.acceptAiQuest);
      const item = store.state.chatHistory?.[idx]?.suggestedQuest;
      if (item) {
        store.addQuest(item.title, item.difficulty);
        haptic(20);
        showToast(`タスク「${item.title}」を追加しました`);
      }
      return;
    }

    const undoMealBtn = e.target.closest('[data-undo-ai-meal]');
    if (undoMealBtn) {
      const mealId = undoMealBtn.dataset.undoAiMeal;
      const dateKey = undoMealBtn.dataset.mealDate || formatLocalDate();
      store.deleteMeal(dateKey, mealId);
      undoMealBtn.textContent = '取消済';
      undoMealBtn.disabled = true;
      showToast('食事の自動記録を取り消しました');
      return;
    }

    const removeMemBtn = e.target.closest('[data-remove-memory]');
    if (removeMemBtn) {
      store.removeAiMemory(Number(removeMemBtn.dataset.removeMemory));
      renderAiMemoryList(store.state);
      showToast('メモリを削除しました');
      return;
    }

    const editChatBtn = e.target.closest('[data-edit-chat]');
    if (editChatBtn && !aiBusy) {
      editingChatIndex = Number(editChatBtn.dataset.editChat);
      renderAiChat(store.state);
      return;
    }

    if (e.target.closest('[data-cancel-edit-chat]')) {
      editingChatIndex = null;
      renderAiChat(store.state);
      return;
    }

    const submitEditBtn = e.target.closest('[data-submit-edit-chat]');
    if (submitEditBtn && !aiBusy) {
      const idx = Number(submitEditBtn.dataset.submitEditChat);
      const ta = document.getElementById('textarea-edit-chat');
      const newText = (ta?.value || '').trim();
      if (!newText) return;
      editingChatIndex = null;
      store.truncateChatFrom(idx);
      submitAiPromptRef?.(newText);
      return;
    }

    const delThumbBtn = e.target.closest('[data-remove-attach]');
    if (delThumbBtn) {
      const idx = Number(delThumbBtn.dataset.removeAttach);
      aiAttachedFiles.splice(idx, 1);
      renderAiAttachmentsRef?.();
      return;
    }

    const quickFavBtn = e.target.closest('[data-quick-fav-meal]');
    if (quickFavBtn) {
      const fav = (store.state.favoriteMeals || []).find((f) => f.id === quickFavBtn.dataset.quickFavMeal);
      if (fav) {
        store.addMeal(fav, selectedSummaryDate);
        closeAllSheets(false);
        haptic(20);
        showToast(`${fav.name} (${fav.calories}kcal) を記録しました`);
      }
      return;
    }

    const editFavBtn = e.target.closest('[data-edit-fav-meal]');
    if (editFavBtn) {
      const fav = (store.state.favoriteMeals || []).find((f) => f.id === editFavBtn.dataset.editFavMeal);
      if (fav) {
        document.getElementById('fav-form-heading').textContent = `「${fav.name}」を編集中`;
        document.getElementById('input-fav-id').value = fav.id;
        document.getElementById('input-fav-name').value = fav.name;
        document.getElementById('input-fav-kcal').value = fav.calories;
        document.getElementById('input-fav-p').value = fav.protein;
        document.getElementById('input-fav-f').value = fav.fat;
        document.getElementById('input-fav-c').value = fav.carbs;
        document.getElementById('btn-fav-form-submit').textContent = '更新する';
        document.getElementById('input-fav-name').focus();
      }
      return;
    }

    const delFavBtn = e.target.closest('[data-del-fav-meal]');
    if (delFavBtn) {
      store.deleteFavoriteMeal(delFavBtn.dataset.delFavMeal);
      renderFavoriteMeals(store.state);
      showToast('My定番から削除しました');
      return;
    }

    const delSleepBtn = e.target.closest('[data-delete-sleep]');
    if (delSleepBtn) {
      store.deleteSleepLog(delSleepBtn.dataset.deleteSleep);
      showToast('睡眠記録を削除しました');
      return;
    }

    const delWeightBtn = e.target.closest('[data-delete-weight]');
    if (delWeightBtn) {
      store.deleteWeight(delWeightBtn.dataset.deleteWeight);
      showToast('体重記録を削除しました');
      return;
    }

    const delMwBtn = e.target.closest('[data-delete-mw]');
    if (delMwBtn) {
      store.deleteManualWorkout(selectedSummaryDate, delMwBtn.dataset.deleteMw);
      showToast('活動補正を削除しました');
    }
  });

  // Board controls
  document.getElementById('board-jump-pills').addEventListener('click', (e) => {
    const pill = e.target.closest('.jump-pill');
    if (!pill || !boardController) return;
    haptic(8);
    document.querySelectorAll('.jump-pill').forEach((p) => p.classList.toggle('active', p === pill));
    const target = pill.dataset.target;
    boardController.focusOnNode(target, target === 'root_main' ? 0.68 : 0.92);
  });

  document.getElementById('btn-zoom-in').addEventListener('click', () => boardController?.zoomBy(1.22));
  document.getElementById('btn-zoom-out').addEventListener('click', () => boardController?.zoomBy(0.82));
  document.getElementById('btn-zoom-center').addEventListener('click', () => boardController?.focusOnNode('root_main', 0.68));
  document.getElementById('btn-board-add').addEventListener('click', () => openEditNodeSheet(null));

  // Node detail actions
  document.getElementById('btn-upgrade-node').addEventListener('click', () => {
    if (!selectedNode) return;
    const upgraded = store.upgradeNode(selectedNode.id);
    if (upgraded) {
      haptic(30);
      showToast(`✨ ${upgraded.title} Lv.${upgraded.level} 達成！`);
      openNodeDetailSheet(upgraded);
    }
  });
  document.getElementById('btn-edit-node').addEventListener('click', () => {
    if (selectedNode) openEditNodeSheet(selectedNode);
  });
  document.getElementById('btn-delete-node').addEventListener('click', () => {
    if (!selectedNode) return;
    if (confirm(`「${selectedNode.title}」を削除しますか？`)) {
      store.deleteNode(selectedNode.id);
      closeAllSheets();
      showToast('ノードを削除しました');
    }
  });

  // Forms
  document.getElementById('form-node').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('input-node-id').value;
    const cat = document.getElementById('input-node-cat').value;
    store.saveNode({
      id: id || undefined,
      title: document.getElementById('input-node-title').value.trim(),
      category: cat,
      icon: CATEGORIES[cat]?.icon || '⭐',
      maxLevel: Number(document.getElementById('input-node-max').value) || 3,
      parentId: document.getElementById('input-node-parent').value || null,
      desc: document.getElementById('input-node-desc').value.trim()
    });
    closeAllSheets();
    showToast(id ? 'ノードを更新しました' : 'ノードを追加しました');
  });

  document.getElementById('btn-edit-goals').addEventListener('click', () => {
    document.getElementById('input-goal-kcal').value = store.state.goals.activeCalories;
    document.getElementById('input-goal-ex').value = store.state.goals.exerciseMinutes;
    document.getElementById('input-goal-steps').value = store.state.goals.steps;
    openSheet('sheet-goals');
  });

  document.getElementById('form-goals').addEventListener('submit', (e) => {
    e.preventDefault();
    store.updateGoals(
      document.getElementById('input-goal-steps').value,
      document.getElementById('input-goal-kcal').value,
      document.getElementById('input-goal-ex').value
    );
    closeAllSheets();
    showToast('デイリーリング目標を更新しました');
  });

  document.getElementById('btn-open-add-quest').addEventListener('click', () => openSheet('sheet-quest'));
  document.getElementById('form-quest').addEventListener('submit', (e) => {
    e.preventDefault();
    store.addQuest(
      document.getElementById('input-quest-title').value,
      document.getElementById('input-quest-diff').value
    );
    e.target.reset();
    closeAllSheets(false);
    showToast('タスクを追加しました');
  });

  document.getElementById('btn-open-add-reward')?.addEventListener('click', () => openSheet('sheet-reward'));
  document.getElementById('form-reward')?.addEventListener('submit', (e) => {
    e.preventDefault();
    store.addReward(
      document.getElementById('input-reward-name').value,
      document.getElementById('input-reward-icon').value,
      document.getElementById('input-reward-cost').value
    );
    e.target.reset();
    closeAllSheets(false);
    showToast('ご褒美を追加しました');
  });

  document.getElementById('btn-profile-edit').addEventListener('click', () => {
    document.getElementById('input-player-name').value = store.state.player.name || '';
    openSheet('sheet-profile');
  });

  document.getElementById('form-profile').addEventListener('submit', (e) => {
    e.preventDefault();
    store.updatePlayerName(document.getElementById('input-player-name').value);
    closeAllSheets();
    showToast('プロフィールを更新しました');
  });

  // Refresh & Sync
  document.getElementById('btn-refresh-activity').addEventListener('click', async () => {
    haptic(12);
    const res = await activityService.fetchOnce(7);
    activityMap = res.data || {};
    store.reconcileDailyActivity(activityMap[formatLocalDate()]);
    renderAll();
    showToast('最新の活動データを取得しました');
  });

  const doCloudSync = async () => {
    haptic(12);
    const ok = await store.pushCloudNow();
    showToast(ok ? '☁️ Firestore と同期しました' : '同期に失敗しました');
  };
  document.getElementById('btn-sync-chip')?.addEventListener('click', doCloudSync);
  document.getElementById('btn-force-sync')?.addEventListener('click', doCloudSync);

  // Export / Import / Reset
  document.getElementById('btn-export-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(store.state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rpg_status_backup_${formatLocalDate()}.json`;
    a.click();
    showToast('バックアップを出力しました');
  });

  document.getElementById('input-import-json').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        store.importState(JSON.parse(reader.result));
        showToast('バックアップを復元しました');
      } catch (err) {
        showToast(`復元エラー: ${err.message}`);
      }
    };
    reader.readAsText(file);
  });

  document.getElementById('btn-reset-all').addEventListener('click', () => {
    if (confirm('アプリ内のデータ（ロードマップ・タスク・食事・体重・睡眠）を初期化しますか？\n※Health Connectの歩数ログは消えません。')) {
      store.resetAll();
      showToast('データを初期化しました');
    }
  });

  // ========================================================================
  // MEAL CAMERA & NUTRITION SHEET
  // ========================================================================
  const openMealSheet = (editingMeal = null) => {
    document.getElementById('form-meal').reset();
    document.getElementById('meal-preview-wrap').style.display = 'none';
    document.getElementById('meal-ai-comment-box').style.display = 'none';
    document.getElementById('input-meal-comment').value = '';
    const isEdit = Boolean(editingMeal && editingMeal.id);
    document.getElementById('input-meal-id').value = isEdit ? editingMeal.id : '';
    document.getElementById('meal-sheet-kicker').textContent = isEdit ? 'EDIT MEAL' : 'NUTRITION SCAN';
    document.getElementById('meal-sheet-title').textContent = isEdit ? '食事記録を編集' : '食事を記録';
    document.getElementById('btn-meal-submit').textContent = isEdit ? '変更を保存する' : '食事を記録する';
    document.getElementById('meal-photo-actions').style.display = isEdit ? 'none' : 'grid';

    const openFavBtn = document.getElementById('btn-meal-sheet-open-fav');
    if (openFavBtn) openFavBtn.style.display = isEdit ? 'none' : 'block';

    if (isEdit) {
      document.getElementById('input-meal-name').value = editingMeal.name || '';
      document.getElementById('input-meal-kcal').value = editingMeal.calories ?? 0;
      document.getElementById('input-meal-p').value = editingMeal.protein ?? 0;
      document.getElementById('input-meal-f').value = editingMeal.fat ?? 0;
      document.getElementById('input-meal-c').value = editingMeal.carbs ?? 0;
      mealPfcLinker?.setMode('lock');
    } else {
      mealPfcLinker?.setMode('auto');
      renderFavoriteMeals(store.state);
    }
    openSheet('sheet-meal');
  };
  openMealSheetRef = openMealSheet;
  document.getElementById('nutrition-card-trigger').addEventListener('click', () => {
    haptic(10);
    renderNutritionSection(store.state);
    openSheet('sheet-meal-detail');
  });

  // 三角形チャートをタップ → PFC週間柱状図＆割合調整シートを開く
  let draftPfcRatio = getPfcRatio(store.state);
  const pfcTriangleEl = document.getElementById('pfc-triangle-chart');
  if (pfcTriangleEl) {
    pfcTriangleEl.addEventListener('click', (e) => {
      e.stopPropagation();
      haptic(12);
      draftPfcRatio = { ...getPfcRatio(store.state) };
      renderPfcDetailSheet(store.state, draftPfcRatio);
      openSheet('sheet-pfc-detail');
    });
  }

  // Summary date navigation (Today & Past Days)
  document.getElementById('btn-summary-prev-day')?.addEventListener('click', () => {
    haptic(10);
    selectedSummaryDate = shiftDateKey(selectedSummaryDate, -1);
    renderActivitySection(store.state);
    renderNutritionSection(store.state);
  });
  document.getElementById('btn-summary-next-day')?.addEventListener('click', () => {
    const todayStr = formatLocalDate();
    if (selectedSummaryDate >= todayStr) return;
    haptic(10);
    selectedSummaryDate = shiftDateKey(selectedSummaryDate, 1);
    if (selectedSummaryDate > todayStr) selectedSummaryDate = todayStr;
    renderActivitySection(store.state);
    renderNutritionSection(store.state);
  });
  document.getElementById('btn-summary-today')?.addEventListener('click', () => {
    haptic(10);
    selectedSummaryDate = formatLocalDate();
    renderActivitySection(store.state);
    renderNutritionSection(store.state);
  });

  // Calorie history chart mode switch (7-day / Monthly Balance)
  document.getElementById('cal-chart-mode-switch')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cal-mode]');
    if (!btn) return;
    calChartMode = btn.dataset.calMode;
    document.querySelectorAll('#cal-chart-mode-switch .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    haptic(10);
    renderCalorieHistoryChart(store.state);
  });

  // Sleep chart mode switch (7-day / Monthly Average)
  document.getElementById('sleep-chart-mode-switch')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sleep-mode]');
    if (!btn) return;
    sleepChartMode = btn.dataset.sleepMode;
    document.querySelectorAll('#sleep-chart-mode-switch .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    haptic(10);
    renderSleepDetail(store.state);
  });

  // PFC プリセットボタン
  document.getElementById('pfc-preset-row')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pfc-preset]');
    if (!btn) return;
    haptic(10);
    const [p, f, c] = btn.dataset.pfcPreset.split(',').map(Number);
    draftPfcRatio = { ...draftPfcRatio, p, f, c };
    renderPfcDetailSheet(store.state, draftPfcRatio);
  });

  // 目標カロリー補正プリセット＆スライダー
  document.getElementById('cal-offset-preset-row')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cal-offset]');
    if (!btn) return;
    haptic(10);
    draftPfcRatio = { ...draftPfcRatio, calorieOffset: Number(btn.dataset.calOffset) };
    renderPfcDetailSheet(store.state, draftPfcRatio);
  });
  const onCalOffsetChange = (e) => {
    draftPfcRatio = { ...draftPfcRatio, calorieOffset: Number(e.target.value) };
    renderPfcDetailSheet(store.state, draftPfcRatio);
  };
  document.getElementById('range-cal-offset')?.addEventListener('input', onCalOffsetChange);
  document.getElementById('range-cal-offset')?.addEventListener('change', onCalOffsetChange);

  // PFC スライダー（どれを動かしても残り2つの両方を比率に応じて同時に増減し、合計100%を維持）
  let sliderAnchorKey = null;
  let sliderAnchorRatio = null;

  const syncPfcSlider = (changedKey, rawVal) => {
    const val = Math.round(Number(rawVal));
    if (sliderAnchorKey !== changedKey || !sliderAnchorRatio) {
      sliderAnchorKey = changedKey;
      sliderAnchorRatio = { p: draftPfcRatio.p, f: draftPfcRatio.f, c: draftPfcRatio.c };
    }
    const base = sliderAnchorRatio;
    const limits = { p: [10, 50], f: [10, 50], c: [10, 75] };

    const splitRemaining = (rem, keyA, keyB) => {
      const [minA, maxA] = limits[keyA];
      const [minB, maxB] = limits[keyB];
      const sumBase = base[keyA] + base[keyB];
      const shareA = sumBase > 0 ? base[keyA] / sumBase : 0.5;
      let a = Math.round(rem * shareA);
      a = Math.max(minA, Math.min(maxA, a));
      let b = rem - a;
      if (b < minB) {
        b = minB;
        a = Math.max(minA, Math.min(maxA, rem - b));
      } else if (b > maxB) {
        b = maxB;
        a = Math.max(minA, Math.min(maxA, rem - b));
      }
      return [a, b];
    };

    let { p, f, c } = draftPfcRatio;
    if (changedKey === 'p') {
      p = Math.max(10, Math.min(50, val));
      [f, c] = splitRemaining(100 - p, 'f', 'c');
    } else if (changedKey === 'f') {
      f = Math.max(10, Math.min(50, val));
      [p, c] = splitRemaining(100 - f, 'p', 'c');
    } else if (changedKey === 'c') {
      c = Math.max(10, Math.min(75, val));
      [p, f] = splitRemaining(100 - c, 'p', 'f');
    }
    draftPfcRatio = { ...draftPfcRatio, p, f, c: 100 - p - f };
    renderPfcDetailSheet(store.state, draftPfcRatio);
  };

  document.getElementById('range-ratio-p')?.addEventListener('input', (e) => syncPfcSlider('p', e.target.value));
  document.getElementById('range-ratio-f')?.addEventListener('input', (e) => syncPfcSlider('f', e.target.value));
  document.getElementById('range-ratio-c')?.addEventListener('input', (e) => syncPfcSlider('c', e.target.value));
  ['range-ratio-p', 'range-ratio-f', 'range-ratio-c'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      sliderAnchorKey = null;
      sliderAnchorRatio = null;
    });
  });

  document.getElementById('form-pfc-ratio')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const saved = store.setPfcRatio(draftPfcRatio);
    closeAllSheets(false);
    haptic(20);
    const offStr = saved.calorieOffset ? ` / 補正 ${saved.calorieOffset > 0 ? '+' : ''}${saved.calorieOffset}kcal` : '';
    showToast(`PFC目標を P${saved.p}% / F${saved.f}% / C${saved.c}%${offStr} に更新しました`);
  });

  document.getElementById('btn-open-meal-sheet').addEventListener('click', (e) => {
    e.stopPropagation();
    openMealSheet(null);
  });
  document.getElementById('btn-add-meal-inline').addEventListener('click', () => openMealSheet(null));

  const handleMealPhotoPick = async (file) => {
    if (!file) return;
    const previewWrap = document.getElementById('meal-preview-wrap');
    const previewImg = document.getElementById('meal-preview-img');
    const statusEl = document.getElementById('meal-ai-status');
    const commentBox = document.getElementById('meal-ai-comment-box');

    previewImg.src = URL.createObjectURL(file);
    previewWrap.style.display = 'block';
    statusEl.textContent = '✨ Gemini AI が栄養素を解析中...';
    commentBox.style.display = 'none';

    if (!getGeminiApiKey()) {
      statusEl.textContent = '⚠️ 先にGemini APIキーを設定してください';
      openAiSettingsSheet();
      return;
    }

    try {
      const res = await analyzeMealPhoto(file, '', store.state, activityMap);
      document.getElementById('input-meal-name').value = res.name;
      document.getElementById('input-meal-kcal').value = res.calories;
      document.getElementById('input-meal-p').value = res.protein;
      document.getElementById('input-meal-f').value = res.fat;
      document.getElementById('input-meal-c').value = res.carbs;
      document.getElementById('input-meal-comment').value = res.comment;
      statusEl.textContent = `✅ 解析完了: ${res.calories} kcal`;
      if (res.comment) {
        commentBox.textContent = `✨ AIコーチ: ${res.comment}`;
        commentBox.style.display = 'block';
      }
      haptic(20);
    } catch (err) {
      statusEl.textContent = `❌ ${err.message}`;
      showToast(err.message);
    }
  };

  document.getElementById('input-meal-camera').addEventListener('change', (e) => {
    handleMealPhotoPick(e.target.files?.[0]);
    e.target.value = '';
  });
  document.getElementById('input-meal-gallery').addEventListener('change', (e) => {
    handleMealPhotoPick(e.target.files?.[0]);
    e.target.value = '';
  });

  // PFC ⇔ カロリー双方向連動バインダー（食事フォーム ＆ My定番フォーム共通）
  const bindPfcCalorieLinker = ({ modeSwitchId, kcalId, pId, fId, cId }) => {
    let mode = 'auto'; // 'auto' (PFC変更→kcal計算 / kcal変更→比率でPFC配分) | 'lock' (kcal固定でP増→F,C両方減) | 'off'
    let lockAnchor = null; // 連続ステップ調整時に整数丸めで片方が動かなくなるのを防ぐ基準値
    const switchEl = document.getElementById(modeSwitchId);
    const kcalEl = document.getElementById(kcalId);
    const pEl = document.getElementById(pId);
    const fEl = document.getElementById(fId);
    const cEl = document.getElementById(cId);
    if (!kcalEl || !pEl || !fEl || !cEl) return { setMode: () => {} };

    const resetAnchor = () => { lockAnchor = null; };

    const setMode = (nextMode) => {
      mode = nextMode;
      resetAnchor();
      switchEl?.querySelectorAll('[data-link-mode]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.linkMode === mode);
      });
    };

    switchEl?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-link-mode]');
      if (!btn) return;
      haptic(8);
      setMode(btn.dataset.linkMode);
    });

    const num = (el) => Math.max(0, Number(el.value) || 0);

    const onMacroInput = (changedKey) => {
      if (mode === 'off') return;
      const p = num(pEl);
      const f = num(fEl);
      const c = num(cEl);

      if (mode === 'auto') {
        resetAnchor();
        kcalEl.value = Math.round(p * 4 + f * 9 + c * 4);
        return;
      }

      // mode === 'lock': カロリー固定（アンカー基準で残り2つの両方を正確に比例配分）
      const curKcal = num(kcalEl);
      if (!lockAnchor || lockAnchor.key !== changedKey || lockAnchor.kcal !== curKcal) {
        lockAnchor = { key: changedKey, kcal: curKcal, p, f, c };
      }

      const fixedKcal = lockAnchor.kcal;
      if (fixedKcal <= 0) {
        resetAnchor();
        kcalEl.value = Math.round(p * 4 + f * 9 + c * 4);
        return;
      }

      const distributeTwo = (remKcal, elA, kpgA, baseA, elB, kpgB, baseB) => {
        if (remKcal <= 0) {
          elA.value = 0;
          elB.value = 0;
          return false;
        }
        const aKcal = baseA * kpgA;
        const bKcal = baseB * kpgB;
        const sumAB = aKcal + bKcal;
        const ratioA = sumAB > 0 ? aKcal / sumAB : 0.5;
        const newA = Math.max(0, Math.round((remKcal * ratioA) / kpgA));
        const remAfterA = Math.max(0, remKcal - newA * kpgA);
        const newB = Math.max(0, Math.round(remAfterA / kpgB));
        elA.value = newA;
        elB.value = newB;
        return true;
      };

      if (changedKey === 'p') {
        const ok = distributeTwo(fixedKcal - p * 4, fEl, 9, lockAnchor.f, cEl, 4, lockAnchor.c);
        if (!ok) {
          kcalEl.value = Math.round(p * 4);
          resetAnchor();
        }
      } else if (changedKey === 'f') {
        const ok = distributeTwo(fixedKcal - f * 9, pEl, 4, lockAnchor.p, cEl, 4, lockAnchor.c);
        if (!ok) {
          kcalEl.value = Math.round(f * 9);
          resetAnchor();
        }
      } else if (changedKey === 'c') {
        const ok = distributeTwo(fixedKcal - c * 4, pEl, 4, lockAnchor.p, fEl, 9, lockAnchor.f);
        if (!ok) {
          kcalEl.value = Math.round(c * 4);
          resetAnchor();
        }
      }
    };

    const onKcalInput = () => {
      if (mode === 'off') return;
      const targetKcal = num(kcalEl);
      const p = num(pEl);
      const f = num(fEl);
      const c = num(cEl);

      // カロリーを連続で ±10 変更しても整数丸めで F 等が動かなくならないようアンカーを保持
      if (!lockAnchor || lockAnchor.key !== 'kcal') {
        const curMacroKcal = p * 4 + f * 9 + c * 4;
        lockAnchor = { key: 'kcal', baseKcal: curMacroKcal, p, f, c };
      }

      if (targetKcal <= 0) {
        pEl.value = 0;
        fEl.value = 0;
        cEl.value = 0;
        return;
      }

      if (lockAnchor.baseKcal > 0) {
        const scale = targetKcal / lockAnchor.baseKcal;
        pEl.value = Math.round(lockAnchor.p * scale);
        fEl.value = Math.round(lockAnchor.f * scale);
        cEl.value = Math.round(lockAnchor.c * scale);
      } else {
        // すべて0なら設定中の目標PFC比率で初期配分
        const r = getPfcRatio(store.state);
        pEl.value = Math.round((targetKcal * (r.p / 100)) / 4);
        fEl.value = Math.round((targetKcal * (r.f / 100)) / 9);
        cEl.value = Math.round((targetKcal * (r.c / 100)) / 4);
      }
    };

    pEl.addEventListener('input', () => onMacroInput('p'));
    fEl.addEventListener('input', () => onMacroInput('f'));
    cEl.addEventListener('input', () => onMacroInput('c'));
    kcalEl.addEventListener('input', onKcalInput);

    return { setMode };
  };

  const mealPfcLinker = bindPfcCalorieLinker({
    modeSwitchId: 'meal-pfc-link-mode',
    kcalId: 'input-meal-kcal',
    pId: 'input-meal-p',
    fId: 'input-meal-f',
    cId: 'input-meal-c'
  });

  bindPfcCalorieLinker({
    modeSwitchId: 'fav-pfc-link-mode',
    kcalId: 'input-fav-kcal',
    pId: 'input-fav-p',
    fId: 'input-fav-f',
    cId: 'input-fav-c'
  });

  // ＋/− ステッパーボタン（タップ＆長押し連続増減・自動加速対応）
  (() => {
    let holdTimer = null;
    let repeatTimer = null;
    let repeatCount = 0;

    const stopRepeat = () => {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      if (repeatTimer) { clearTimeout(repeatTimer); repeatTimer = null; }
      repeatCount = 0;
    };

    const applyStep = (btn) => {
      const targetId = btn.dataset.stepTarget;
      const delta = Number(btn.dataset.stepDelta || 0);
      const input = document.getElementById(targetId);
      if (!input || !delta) return;
      const cur = Math.max(0, Number(input.value) || 0);
      const next = Math.max(0, cur + delta);
      if (next === cur && delta < 0) return;
      input.value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    const scheduleNext = (btn) => {
      const delay = repeatCount > 12 ? 42 : repeatCount > 5 ? 68 : 100;
      repeatTimer = setTimeout(() => {
        repeatCount++;
        applyStep(btn);
        scheduleNext(btn);
      }, delay);
    };

    document.querySelectorAll('.step-btn[data-step-target]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        stopRepeat();
        haptic(5);
        applyStep(btn);
        holdTimer = setTimeout(() => {
          repeatCount = 1;
          applyStep(btn);
          scheduleNext(btn);
        }, 320);
      });
      btn.addEventListener('pointerup', stopRepeat);
      btn.addEventListener('pointerleave', stopRepeat);
      btn.addEventListener('pointercancel', stopRepeat);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    window.addEventListener('pointerup', stopRepeat);
    window.addEventListener('blur', stopRepeat);
  })();

  document.getElementById('form-meal').addEventListener('submit', (e) => {
    e.preventDefault();
    const editingId = document.getElementById('input-meal-id').value;
    const mealData = {
      name: document.getElementById('input-meal-name').value,
      calories: document.getElementById('input-meal-kcal').value,
      protein: document.getElementById('input-meal-p').value,
      fat: document.getElementById('input-meal-f').value,
      carbs: document.getElementById('input-meal-c').value,
      comment: document.getElementById('input-meal-comment').value
    };
    if (document.getElementById('input-meal-save-fav')?.checked) {
      store.saveFavoriteMeal(mealData);
    }
    if (editingId) {
      const updated = store.updateMeal(selectedSummaryDate, editingId, mealData);
      closeAllSheets(false);
      haptic(20);
      if (updated) showToast(`${updated.name} (${updated.calories}kcal) を更新しました`);
    } else {
      const added = store.addMeal(mealData, selectedSummaryDate);
      closeAllSheets(false);
      haptic(25);
      showToast(`${added.name} (${added.calories}kcal) を記録しました`);
    }
  });

  const resetFavForm = () => {
    document.getElementById('form-fav-meal').reset();
    document.getElementById('input-fav-id').value = '';
    document.getElementById('fav-form-heading').textContent = '新しい定番を追加';
    document.getElementById('btn-fav-form-submit').textContent = '保存する';
  };

  const openFavManagerSheet = () => {
    resetFavForm();
    renderFavoriteMeals(store.state);
    openSheet('sheet-fav-meals');
  };
  document.getElementById('btn-open-fav-manager')?.addEventListener('click', openFavManagerSheet);
  document.getElementById('btn-meal-sheet-open-fav')?.addEventListener('click', openFavManagerSheet);

  document.getElementById('btn-fav-form-reset').addEventListener('click', resetFavForm);

  document.getElementById('form-fav-meal').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('input-fav-id').value || undefined;
    const saved = store.saveFavoriteMeal({
      id,
      name: document.getElementById('input-fav-name').value,
      calories: document.getElementById('input-fav-kcal').value,
      protein: document.getElementById('input-fav-p').value,
      fat: document.getElementById('input-fav-f').value,
      carbs: document.getElementById('input-fav-c').value
    });
    if (saved) {
      resetFavForm();
      renderFavoriteMeals(store.state);
      haptic(18);
      showToast(id ? `My定番「${saved.name}」を更新しました` : `My定番「${saved.name}」を追加しました`);
    }
  });

  // ========================================================================
  // AI COACH TAB & SETTINGS
  // ========================================================================
  const openAiSettingsSheet = () => {
    const p = store.state.aiProfile || {};
    document.getElementById('input-ai-persona').value = p.persona || 'partner';
    document.getElementById('input-ai-custom-prompt').value = p.customPrompt || '';
    document.getElementById('input-body-height').value = p.heightCm || '';
    document.getElementById('input-body-weight').value = p.weightKg || '';
    document.getElementById('input-body-goal').value = p.bodyGoal || '';
    document.getElementById('input-gemini-key').value = getGeminiApiKey();
    document.getElementById('input-gemini-model').value = getGeminiModel();
    renderAiMemoryList(store.state);
    openSheet('sheet-ai-settings');
  };

  document.getElementById('btn-ai-key-gear')?.addEventListener('click', openAiSettingsSheet);
  document.getElementById('btn-ai-banner-setup')?.addEventListener('click', openAiSettingsSheet);
  document.getElementById('btn-open-ai-settings')?.addEventListener('click', openAiSettingsSheet);

  let memoryDistillBusy = false;
  let turnsSinceDistill = 0;

  const runBackgroundMemoryDistill = async (manual = false) => {
    if (memoryDistillBusy || !getGeminiApiKey()) return;
    const history = store.state.chatHistory || [];
    if (history.length < 2) {
      if (manual) showToast('整理する会話履歴がまだありません');
      return;
    }
    memoryDistillBusy = true;
    const btn = document.getElementById('btn-distill-memory');
    if (manual && btn) {
      btn.disabled = true;
      btn.textContent = '整理中...';
    }
    try {
      const existing = store.state.aiProfile?.memories || [];
      const updated = await distillMemoriesFromChat(existing, history);
      if (updated) {
        store.replaceAiMemories(updated);
        renderAiMemoryList(store.state);
        if (manual) {
          haptic(18);
          showToast(`記憶の棚を整理しました（${updated.length}件）`);
        }
      } else if (manual) {
        showToast('記憶の棚は最新の状態です');
      }
    } catch (err) {
      console.warn('[MemoryShelf] Background distill skipped:', err);
      if (manual) showToast(`整理エラー: ${err.message}`);
    } finally {
      memoryDistillBusy = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = '今の会話から整理';
      }
    }
  };

  document.getElementById('btn-distill-memory')?.addEventListener('click', () => {
    runBackgroundMemoryDistill(true);
  });

  document.getElementById('btn-add-memory').addEventListener('click', () => {
    const input = document.getElementById('input-new-memory');
    if (store.addAiMemory(input.value)) {
      input.value = '';
      renderAiMemoryList(store.state);
      showToast('記憶の棚に追加しました');
    }
  });

  document.getElementById('form-ai-settings').addEventListener('submit', (e) => {
    e.preventDefault();
    store.updateAiProfile({
      persona: document.getElementById('input-ai-persona').value,
      customPrompt: document.getElementById('input-ai-custom-prompt').value.trim(),
      heightCm: document.getElementById('input-body-height').value.trim(),
      weightKg: document.getElementById('input-body-weight').value.trim(),
      bodyGoal: document.getElementById('input-body-goal').value.trim()
    });
    setGeminiApiKey(document.getElementById('input-gemini-key').value);
    setGeminiModel(document.getElementById('input-gemini-model').value);
    closeAllSheets();
    renderAiChat(store.state);
    showToast('✨ AIコーチ設定を保存しました');
  });

  document.getElementById('btn-ai-clear').addEventListener('click', () => {
    if (confirm('AIコーチとの会話履歴をクリアしますか？')) {
      store.clearChatHistory();
      showToast('会話履歴をクリアしました');
    }
  });

  const renderAiAttachments = () => {
    const wrap = document.getElementById('ai-attach-preview');
    const thumbs = document.getElementById('ai-attach-thumbs');
    if (!aiAttachedFiles.length) {
      wrap.style.display = 'none';
      thumbs.innerHTML = '';
      return;
    }
    wrap.style.display = 'flex';
    thumbs.innerHTML = aiAttachedFiles
      .map((file, idx) => {
        const url = URL.createObjectURL(file);
        return `
          <div class="attach-thumb-item">
            <img src="${url}" alt="添付${idx + 1}">
            <button type="button" class="attach-thumb-del" data-remove-attach="${idx}">✕</button>
          </div>
        `;
      })
      .join('');
  };

  renderAiAttachmentsRef = renderAiAttachments;

  const clearAiAttachment = () => {
    aiAttachedFiles = [];
    document.getElementById('input-ai-photo').value = '';
    document.getElementById('input-ai-camera').value = '';
    renderAiAttachments();
  };

  const addAiFiles = (fileList) => {
    if (!fileList || !fileList.length) return;
    for (const f of Array.from(fileList)) {
      if (aiAttachedFiles.length < 5) {
        aiAttachedFiles.push(f);
      }
    }
    renderAiAttachments();
  };

  document.getElementById('input-ai-photo').addEventListener('change', (e) => {
    addAiFiles(e.target.files);
    e.target.value = '';
  });
  document.getElementById('input-ai-camera').addEventListener('change', (e) => {
    addAiFiles(e.target.files);
    e.target.value = '';
  });
  document.getElementById('btn-ai-attach-clear').addEventListener('click', clearAiAttachment);

  const submitAiPrompt = async (text) => {
    if (aiBusy) return;
    const trimmed = (text || '').trim();
    if (!trimmed && !aiAttachedFiles.length) return;

    if (!getGeminiApiKey()) {
      openAiSettingsSheet();
      showToast('先に Gemini API キーを設定してください');
      return;
    }

    const filesToSend = [...aiAttachedFiles];
    const priorHistory = [...(store.state.chatHistory || [])];
    const displayUserMsg = filesToSend.length
      ? `[写真${filesToSend.length}枚添付]\n${trimmed || 'この写真を見て食事なら記録＆アドバイスして'}`
      : trimmed;
    clearAiAttachment();
    document.getElementById('input-ai-text').value = '';
    editingChatIndex = null;

    store.appendChatMessage('user', displayUserMsg);
    aiBusy = true;
    document.getElementById('btn-ai-send').disabled = true;
    renderAiChat(store.state);

    try {
      const res = await sendCoachChat(trimmed, filesToSend, store.state, activityMap, priorHistory, calendarService.events);
      aiBusy = false;

      // AIが抽出したアクションを先に実行（delete_meal / update_meal を先に処理してから add_meal）
      const todayKey = formatLocalDate();
      const executedLogs = [];
      for (const act of res.autoActions || []) {
        const logMsg = await executeAiAction(act);
        if (logMsg) executedLogs.push(logMsg);
      }

      // 食事の新規自動記録（前日・指定日にも対応＋同一メニューの重複登録を自動ブロック）
      const recordedMeals = [];
      for (const meal of res.autoMeals || []) {
        const mealDate = normalizeActionDate(meal.date) || todayKey;
        const existingOnDate = store.getMealsForDate(mealDate);
        const normName = String(meal.name || '').trim().toLowerCase();
        const isDuplicate = existingOnDate.some((ex) => {
          const exName = String(ex.name || '').trim().toLowerCase();
          const sameName = exName === normName;
          const similarKcal = Math.abs(Number(ex.calories || 0) - Number(meal.calories || 0)) <= 20;
          return sameName && similarKcal;
        });
        if (isDuplicate) continue;
        const saved = store.addMeal(meal, mealDate);
        recordedMeals.push({ ...saved, date: mealDate });
      }
      const recordedMemories = [];
      for (const mem of res.autoMemories || []) {
        if (store.addAiMemory(mem)) {
          recordedMemories.push(mem);
        }
      }

      store.appendChatMessage('model', res.text, {
        suggestedQuest: res.suggestedQuest,
        recordedMeals,
        recordedMemories,
        executedLogs
      });

      if (executedLogs.length > 0) {
        haptic(25);
        showToast(executedLogs[0]);
      } else if (recordedMeals.length > 0) {
        haptic(25);
        const totalKcal = recordedMeals.reduce((s, m) => s + m.calories, 0);
        showToast(`食事を自動記録しました (${totalKcal}kcal)`);
      } else if (recordedMemories.length > 0) {
        haptic(15);
        showToast('長期メモリに記憶しました');
      } else {
        haptic(15);
      }

      // バックグラウンドで記憶の棚を自動整理（4往復ごと、または履歴が72件を超えたとき）
      turnsSinceDistill++;
      const curLen = (store.state.chatHistory || []).length;
      if (turnsSinceDistill >= 4 || curLen >= 72) {
        turnsSinceDistill = 0;
        runBackgroundMemoryDistill(false);
      }
    } catch (err) {
      aiBusy = false;
      store.appendChatMessage('model', `⚠️ ${err.message}`);
    } finally {
      aiBusy = false;
      document.getElementById('btn-ai-send').disabled = false;
      renderAiChat(store.state);
    }
  };

  submitAiPromptRef = submitAiPrompt;

  document.getElementById('form-ai-chat').addEventListener('submit', (e) => {
    e.preventDefault();
    submitAiPrompt(document.getElementById('input-ai-text').value);
  });

  document.getElementById('ai-chat-scroll').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-prompt]');
    if (!chip) return;
    haptic(10);
    submitAiPrompt(chip.dataset.prompt);
  });
  // ========================================================================
  // SLEEP TRACKING & ALARM STANDBY CLOCK
  // ========================================================================
  let standbyClockTimer = null;
  const standbyModal = document.getElementById('sleep-standby-modal');

  const updateStandbyDisplay = () => {
    const now = new Date();
    const clockEl = document.getElementById('standby-clock');
    if (clockEl) {
      clockEl.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    }
    const active = store.state.sleep?.activeSession;
    const alarmEl = document.getElementById('standby-alarm-label');
    const elapsedEl = document.getElementById('standby-elapsed');
    if (active) {
      if (alarmEl) {
        alarmEl.textContent = sleepAlarm.isRinging
          ? '🔔 おはようございます！目覚まし時刻です'
          : `目覚まし ${active.alarmTime || 'OFF'}`;
      }
      if (elapsedEl) {
        const mins = Math.max(0, Math.floor((Date.now() - active.bedTime) / 60000));
        elapsedEl.textContent = `睡眠経過 ${Math.floor(mins / 60)}時間${String(mins % 60).padStart(2, '0')}分`;
      }
    }
  };

  const openStandbyClock = () => {
    if (!standbyModal) return;
    standbyModal.style.display = 'flex';
    sleepAlarm.acquireWakeLock();
    updateStandbyDisplay();
    if (standbyClockTimer) clearInterval(standbyClockTimer);
    standbyClockTimer = setInterval(updateStandbyDisplay, 1000);
  };

  const closeStandbyClock = () => {
    if (standbyModal) standbyModal.style.display = 'none';
    if (standbyClockTimer) {
      clearInterval(standbyClockTimer);
      standbyClockTimer = null;
    }
    sleepAlarm.releaseWakeLock();
  };

  const handleWakeUp = () => {
    sleepAlarm.stopRinging();
    closeStandbyClock();
    const res = store.wakeUpAndRecord();
    if (res) {
      haptic(35);
      const h = Math.floor(res.record.durationMinutes / 60);
      const m = res.record.durationMinutes % 60;
      showToast(`睡眠 ${h}時間${String(m).padStart(2, '0')}分 を記録しました`);
    }
  };

  // Manual workout / part-time job calorie adjustment sheet
  document.getElementById('btn-open-manual-workout')?.addEventListener('click', () => {
    haptic(10);
    openSheet('sheet-manual-workout');
  });

  document.getElementById('btn-preset-hama')?.addEventListener('click', () => {
    document.getElementById('input-mw-title').value = 'はま寿司バイト';
    document.getElementById('input-mw-mets').value = '2.3';
    document.getElementById('input-mw-exercise').checked = false;
  });

  document.getElementById('btn-preset-workout')?.addEventListener('click', () => {
    document.getElementById('input-mw-title').value = '自重トレーニング';
    document.getElementById('input-mw-hours').value = '1';
    document.getElementById('input-mw-mets').value = '5.0';
    document.getElementById('input-mw-exercise').checked = true;
  });

  document.getElementById('form-manual-workout')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const hours = Number(document.getElementById('input-mw-hours').value || 1);
    const saved = store.addManualWorkout(
      {
        title: document.getElementById('input-mw-title').value,
        minutes: Math.round(hours * 60),
        mets: Number(document.getElementById('input-mw-mets').value || 2.3),
        countAsExercise: document.getElementById('input-mw-exercise').checked
      },
      selectedSummaryDate
    );
    closeAllSheets(false);
    haptic(20);
    showToast(`${saved.title} (+${saved.activeCalories} kcal) を加算しました`);
  });

  // Weight card & form
  document.getElementById('weight-card-trigger')?.addEventListener('click', () => {
    haptic(10);
    const dateInput = document.getElementById('input-weight-date');
    const kgInput = document.getElementById('input-weight-kg');
    if (dateInput) dateInput.value = formatLocalDate();
    if (kgInput && !kgInput.value) {
      const latest = store.getWeightStats().latest;
      if (latest) kgInput.value = latest.kg;
    }
    renderWeightSection();
    openSheet('sheet-weight-detail');
  });

  document.getElementById('form-weight')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const dateKey = document.getElementById('input-weight-date').value || formatLocalDate();
    const kg = document.getElementById('input-weight-kg').value;
    const saved = store.saveWeight(kg, dateKey);
    if (saved) {
      haptic(20);
      showToast(`体重 ${saved.kg.toFixed(1)} kg を記録しました`);
    }
  });

  // Sleep card tap -> open sleep detail sheet (ignore taps on buttons/inputs inside)
  document.getElementById('sleep-card')?.addEventListener('click', (e) => {
    if (e.target.closest('button, input, label')) return;
    haptic(10);
    const dateInput = document.getElementById('input-sleep-date');
    if (dateInput && !dateInput.value) dateInput.value = formatLocalDate();
    renderSleepDetail(store.state);
    openSheet('sheet-sleep-detail');
  });

  document.getElementById('form-manual-sleep')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const dateKey = document.getElementById('input-sleep-date').value || formatLocalDate();
    const bed = document.getElementById('input-sleep-bed').value;
    const wake = document.getElementById('input-sleep-wake').value;
    const rec = store.saveManualSleep(dateKey, bed, wake);
    const h = Math.floor(rec.durationMinutes / 60);
    const m = rec.durationMinutes % 60;
    haptic(20);
    showToast(`睡眠記録を保存しました (${h}時間${String(m).padStart(2, '0')}分)`);
  });

  const ALARM_ENABLED_KEY = 'rpg_alarm_enabled_v1';
  let alarmEnabled = localStorage.getItem(ALARM_ENABLED_KEY) !== '0';

  const syncAlarmToggleUi = () => {
    const btn = document.getElementById('btn-alarm-toggle');
    const picker = document.getElementById('sleep-alarm-picker');
    const timeInput = document.getElementById('input-alarm-time');
    if (btn) {
      btn.classList.toggle('active', alarmEnabled);
      btn.setAttribute('aria-pressed', alarmEnabled ? 'true' : 'false');
      btn.textContent = alarmEnabled ? '目覚まし ON' : '目覚まし OFF';
    }
    if (picker) picker.classList.toggle('is-off', !alarmEnabled);
    if (timeInput) timeInput.disabled = !alarmEnabled;
  };
  syncAlarmToggleUi();

  document.getElementById('btn-alarm-toggle')?.addEventListener('click', (e) => {
    e.stopPropagation();
    alarmEnabled = !alarmEnabled;
    localStorage.setItem(ALARM_ENABLED_KEY, alarmEnabled ? '1' : '0');
    haptic(10);
    syncAlarmToggleUi();
  });

  document.getElementById('btn-sleep-start').addEventListener('click', () => {
    const alarmTime = alarmEnabled ? (document.getElementById('input-alarm-time').value || '07:00') : '';
    if (alarmTime) sleepAlarm.ensureAudioCtx();
    store.startSleep(alarmTime);
    haptic(20);
    showToast(alarmTime ? `おやすみなさい（目覚まし ${alarmTime}）` : 'おやすみなさい（目覚まし OFF・時間計測のみ）');
    openStandbyClock();
  });

  document.getElementById('btn-sleep-cancel').addEventListener('click', () => {
    if (confirm('おやすみ計測をキャンセルしますか？')) {
      sleepAlarm.stopRinging();
      closeStandbyClock();
      store.cancelSleep();
      showToast('おやすみ計測をキャンセルしました');
    }
  });

  document.getElementById('btn-sleep-wake').addEventListener('click', handleWakeUp);
  document.getElementById('btn-standby-wake').addEventListener('click', handleWakeUp);
  document.getElementById('btn-open-standby').addEventListener('click', openStandbyClock);
  document.getElementById('btn-standby-close').addEventListener('click', closeStandbyClock);
  document.getElementById('btn-alarm-test').addEventListener('click', () => {
    sleepAlarm.playChimeOnce();
    showToast('目覚まし音をテスト再生しました');
  });

  sleepAlarm.onRingCallback = () => {
    renderSleepSection(store.state);
    updateStandbyDisplay();
    if (store.state.sleep?.activeSession) {
      openStandbyClock();
    }
  };
  sleepAlarm.startMonitoring(() => store.state.sleep?.activeSession || null);

  // ========================================================================
  // BIOMETRIC LOCK & GOOGLE CALENDAR CONTROLS
  // ========================================================================
  const connectGoogleCalendar = async () => {
    try {
      showToast('Googleログイン画面を開いています...');
      await calendarService.connect();
      renderCalendarSection();
      haptic(20);
      showToast('Googleカレンダーと連携しました！');
    } catch (err) {
      showToast(`カレンダー連携エラー: ${err.message}`);
    }
  };

  document.getElementById('btn-gcal-settings-row').addEventListener('click', async () => {
    if (calendarService.getStatus().connected) {
      if (confirm('Googleカレンダーの連携を解除しますか？（キャンセルで再接続）')) {
        await calendarService.disconnect();
        renderCalendarSection();
        showToast('Googleカレンダー連携を解除しました');
      } else {
        await connectGoogleCalendar();
      }
    } else {
      await connectGoogleCalendar();
    }
  });

  document.getElementById('btn-toggle-biometric').addEventListener('click', async () => {
    if (isBiometricEnabled()) {
      if (confirm('顔認証 / 指紋認証ロックをOFFにしますか？')) {
        disableBiometric();
        renderCalendarSection();
        showToast('生体認証ロックをOFFにしました');
      }
      return;
    }
    try {
      await registerBiometric(store.state.player?.name || 'Adventurer');
      renderCalendarSection();
      haptic(25);
      showToast('顔認証 / 指紋認証ロックをONにしました！');
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('btn-biometric-unlock').addEventListener('click', async () => {
    const msgEl = document.getElementById('biometric-lock-msg');
    try {
      const ok = await verifyBiometric();
      if (ok) {
        document.getElementById('biometric-lock-screen').style.display = 'none';
        haptic(20);
      }
    } catch (err) {
      if (msgEl) msgEl.textContent = '認証がキャンセルされました。もう一度お試しください。';
    }
  });
}

function normalizeActionDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return null;
}

async function executeAiAction(act) {
  if (!act || !act.type) return null;
  const todayKey = formatLocalDate();
  const targetDate = normalizeActionDate(act.date) || todayKey;
  const dateSuffix = targetDate !== todayKey ? ` [${targetDate.slice(5)}]` : '';

  switch (act.type) {
    case 'update_meal': {
      const patch = {
        name: act.name,
        calories: act.calories,
        protein: act.protein,
        fat: act.fat,
        carbs: act.carbs
      };
      const updated = act.id
        ? (store.updateMeal(targetDate, act.id, patch) || store.updateLastMeal(patch, targetDate))
        : store.updateLastMeal(patch, targetDate);
      return updated
        ? `食事記録を修正${dateSuffix}: ${updated.name} (${updated.calories}kcal / P${updated.protein} F${updated.fat} C${updated.carbs})`
        : null;
    }
    case 'delete_meal': {
      const list = store.getMealsForDate(targetDate);
      let target = act.id ? list.find((m) => m.id === act.id) : null;
      if (!target && act.name) {
        const q = String(act.name).toLowerCase();
        target = list.find((m) => String(m.name || '').toLowerCase().includes(q));
      }
      if (!target && list.length > 0) target = list[0];
      if (!target) return null;
      store.deleteMeal(targetDate, target.id);
      return `食事記録を削除${dateSuffix}: ${target.name}`;
    }
    case 'update_last_meal': {
      const updated = store.updateLastMeal({
        name: act.name,
        calories: act.calories,
        protein: act.protein,
        fat: act.fat,
        carbs: act.carbs
      });
      return updated
        ? `直前の食事を修正: ${updated.name} (${updated.calories}kcal / P${updated.protein} F${updated.fat} C${updated.carbs})`
        : null;
    }
    case 'save_favorite_meal': {
      const saved = store.saveFavoriteMeal({
        name: act.name,
        calories: act.calories,
        protein: act.protein,
        fat: act.fat,
        carbs: act.carbs
      });
      return saved ? `My定番に登録: ${saved.name} (${saved.calories}kcal)` : null;
    }
    case 'add_quest': {
      if (!act.title) return null;
      const diff = ['EASY', 'NORMAL', 'HARD', 'BOSS'].includes(String(act.difficulty).toUpperCase())
        ? String(act.difficulty).toUpperCase()
        : 'NORMAL';
      store.addQuest(act.title, diff);
      return `タスク追加: ${act.title}`;
    }
    case 'complete_quest': {
      const done = store.completeQuestByTitle(act.title);
      return done ? `タスク完了: ${done.title}` : null;
    }
    case 'delete_quest': {
      const removed = store.deleteQuestByTitle(act.title);
      return removed ? `タスク削除: ${removed.title}` : null;
    }
    case 'complete_routine': {
      const dayIdx = typeof act.day === 'number' ? act.day : new Date().getDay();
      const done = store.completeRoutine(dayIdx);
      return done ? `ルーティーン完了: ${done.title}` : null;
    }
    case 'update_routine': {
      const dayIdx = typeof act.day === 'number' ? act.day : new Date().getDay();
      const updated = store.updateRoutine(dayIdx, {
        title: act.title,
        difficulty: act.difficulty
      });
      return updated ? `${updated.fullDay}のルーティーン変更: ${updated.title}` : null;
    }
    case 'update_goals': {
      const cur = store.state.goals;
      const nextSteps = act.steps ?? cur.steps;
      const nextKcal = act.activeCalories ?? cur.activeCalories;
      const nextEx = act.exerciseMinutes ?? cur.exerciseMinutes;
      store.updateGoals(nextSteps, nextKcal, nextEx);
      return `デイリー目標更新: ${Number(nextSteps).toLocaleString()}歩 / ${nextKcal}kcal / ${nextEx}分`;
    }
    case 'update_pfc_goal': {
      const cur = getPfcRatio(store.state);
      const saved = store.setPfcRatio({
        p: act.p ?? cur.p,
        f: act.f ?? cur.f,
        c: act.c ?? cur.c,
        calorieOffset: act.calorieOffset ?? cur.calorieOffset
      });
      const offStr = saved.calorieOffset ? ` / 補正${saved.calorieOffset > 0 ? '+' : ''}${saved.calorieOffset}kcal` : '';
      return `PFC目標更新: P${saved.p}% / F${saved.f}% / C${saved.c}%${offStr}`;
    }
    case 'upgrade_node': {
      const node = store.upgradeNodeByTitle(act.title);
      return node ? `ボード強化: ${node.title} → Lv.${node.level}/${node.maxLevel}` : null;
    }
    case 'add_node': {
      if (!act.title) return null;
      const cat = act.category in CATEGORIES ? act.category : 'calisthenics';
      let parentId = 'root_main';
      if (act.parentTitle) {
        const q = String(act.parentTitle).toLowerCase();
        const found = store.state.nodes.find((n) => n.title.toLowerCase().includes(q));
        if (found) parentId = found.id;
      }
      store.saveNode({
        title: act.title,
        category: cat,
        icon: CATEGORIES[cat]?.icon || '⭐',
        maxLevel: Math.max(1, Math.min(10, Number(act.maxLevel) || 3)),
        parentId,
        desc: act.desc || ''
      });
      return `ボードにノード追加: ${act.title}`;
    }
    case 'add_reward': {
      if (!act.name) return null;
      store.addReward(act.name, act.icon || '🎁', act.cost || 150);
      return `ご褒美追加: ${act.name} (${act.cost || 150} G)`;
    }
    case 'update_profile': {
      const changes = [];
      if (act.name) {
        store.updatePlayerName(act.name);
        changes.push(`名前:${act.name}`);
      }
      const patch = {};
      if (act.heightCm !== undefined) { patch.heightCm = String(act.heightCm); changes.push(`身長${act.heightCm}cm`); }
      if (act.weightKg !== undefined) { patch.weightKg = String(act.weightKg); changes.push(`体重${act.weightKg}kg`); }
      if (act.bodyGoal !== undefined) { patch.bodyGoal = String(act.bodyGoal); changes.push(`目標更新`); }
      if (act.persona !== undefined) { patch.persona = String(act.persona); changes.push(`キャラ変更`); }
      if (act.customPrompt !== undefined) { patch.customPrompt = String(act.customPrompt); changes.push(`カスタム指示更新`); }
      if (Object.keys(patch).length > 0) {
        store.updateAiProfile(patch);
      }
      return changes.length ? `プロフィール更新: ${changes.join(' / ')}` : null;
    }
    case 'log_weight': {
      const saved = store.saveWeight(act.kg, targetDate);
      return saved ? `体重を記録: ${saved.kg.toFixed(1)} kg (${saved.date})` : null;
    }
    case 'log_sleep': {
      const bed = String(act.bedTime || '23:30').trim();
      const wake = String(act.wakeTime || '07:00').trim();
      const rec = store.saveManualSleep(targetDate, bed, wake);
      if (!rec) return null;
      const h = Math.floor(rec.durationMinutes / 60);
      const m = rec.durationMinutes % 60;
      return `睡眠を記録${dateSuffix}: ${h}時間${String(m).padStart(2, '0')}分 (${bed}〜${wake})`;
    }
    case 'add_manual_workout': {
      const mins = Math.max(1, Math.round(Number(act.minutes || (Number(act.hours || 0) * 60) || 60)));
      const title = String(act.title || 'はま寿司バイト').trim();
      const existing = store.getManualWorkoutsForDate(targetDate);
      const isDup = existing.some(
        (w) => w.title.toLowerCase() === title.toLowerCase() && Math.abs(w.minutes - mins) <= 15
      );
      if (isDup) return null;
      const isHama = title.includes('はま寿司') || title.includes('バイト');
      const saved = store.addManualWorkout(
        {
          title,
          minutes: mins,
          mets: act.mets !== undefined ? Number(act.mets) : (isHama ? 2.3 : 3.5),
          activeCalories: act.activeCalories ?? null,
          countAsExercise: act.countAsExercise !== undefined ? Boolean(act.countAsExercise) : !isHama
        },
        targetDate
      );
      return `消費カロリー加算${dateSuffix}: ${saved.title} (${saved.minutes}分 / +${saved.activeCalories}kcal)`;
    }
    case 'delete_manual_workout': {
      const list = store.getManualWorkoutsForDate(targetDate);
      const target = act.id ? list.find((w) => w.id === act.id) : list[0];
      if (!target) return null;
      store.deleteManualWorkout(targetDate, target.id);
      return `活動補正を削除${dateSuffix}: ${target.title}`;
    }
    case 'add_calendar_event': {
      if (!act.summary || !act.start || !act.end) return null;
      try {
        await calendarService.createEvent({
          summary: act.summary,
          start: act.start,
          end: act.end,
          description: act.description || ''
        });
        renderCalendarSection();
        return `Googleカレンダーに登録: ${act.summary} (${String(act.start).slice(5, 16).replace('T', ' ')})`;
      } catch (err) {
        return `カレンダー登録失敗: ${err.message}`;
      }
    }
    case 'delete_calendar_event': {
      try {
        const deleted = await calendarService.deleteEventByTitle(act.title);
        renderCalendarSection();
        return deleted ? `Googleカレンダーから削除: ${deleted.summary}` : null;
      } catch (err) {
        return `カレンダー削除失敗: ${err.message}`;
      }
    }
    default:
      return null;
  }
}

// ==========================================================================
// BOOTSTRAP
// ==========================================================================
function boot() {
  boardController = new DestinyBoardController(
    document.getElementById('board-viewport'),
    document.getElementById('board-canvas'),
    document.getElementById('board-svg'),
    document.getElementById('board-nodes'),
    {
      onNodeClick: (node) => openNodeDetailSheet(node),
      onNodeMoved: () => store.commit()
    }
  );

  store.onLevelUpCallback = null;

  store.subscribe((state, syncStatus) => {
    renderAll(state, syncStatus);
  });

  setupEvents();
  calendarService.init();
  calendarService.subscribe(() => renderCalendarSection());
  if (calendarService.getStatus().connected) {
    calendarService.fetchUpcomingEvents(7).catch(() => {});
  }

  // 生体認証ロックが有効なら起動時にロック画面を表示して認証を促す
  if (isBiometricEnabled()) {
    const lockEl = document.getElementById('biometric-lock-screen');
    if (lockEl) {
      lockEl.style.display = 'flex';
      verifyBiometric()
        .then((ok) => {
          if (ok) lockEl.style.display = 'none';
        })
        .catch(() => {});
    }
  }

  renderAll();
  store.initCloudSync();

  activityService.subscribeRecentDays(
    7,
    (data) => {
      activityMap = data || {};
      const todayRec = activityMap[formatLocalDate()];
      store.reconcileDailyActivity(todayRec);
      renderAll();
    },
    (err) => {
      console.error('Activity subscription error:', err);
    }
  );
}

boot();
