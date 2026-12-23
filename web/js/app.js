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
  sendCoachChat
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
  board: 'デスティニーボード',
  stats: 'ステータス',
  quests: 'クエスト',
  shop: 'ショップ'
};

let currentTab = 'today';
let activityMap = {};
let trendMetric = 'steps'; // 'steps' | 'activeCaloriesKcal' | 'exerciseMinutes'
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
    el.classList.add('active');
    if (!alreadyOpen) pushBackLayer(`sheet:${id}`);
  }
}

function closeAllSheets(fromPopState = false) {
  const wasOpen = Boolean(getActiveSheet());
  document.querySelectorAll('.sheet-backdrop').forEach((s) => s.classList.remove('active'));
  if (wasOpen && !fromPopState) {
    popBackLayerSilently();
  }
}

function switchTab(next, fromPopState = false) {
  if (!next || next === currentTab) return;
  const prev = currentTab;
  currentTab = next;
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === next));
  document.querySelectorAll('.tab-view').forEach((v) => v.classList.toggle('active', v.id === `view-${next}`));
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

function computeActivityRank(moveRatio, exRatio, stepsRatio) {
  const avg = (Math.min(1.2, moveRatio) + Math.min(1.2, exRatio) + Math.min(1.2, stepsRatio)) / 3;
  if (moveRatio >= 1 && exRatio >= 1 && stepsRatio >= 1) {
    return { rank: 'RANK S', condition: '⚡ 3リング完全達成', color: '#FFD60A' };
  }
  if (avg >= 0.85) return { rank: 'RANK A', condition: '🔥 絶好調', color: '#92E82A' };
  if (avg >= 0.55) return { rank: 'RANK B', condition: '✨ 良好ペース', color: '#00D7FF' };
  if (avg >= 0.25) return { rank: 'RANK C', condition: '🚶 ウォームアップ中', color: '#FF9F0A' };
  return { rank: 'REST', condition: '🛌 リカバリー中', color: '#98989D' };
}

// ==========================================================================
// RENDERERS
// ==========================================================================
function renderHeader(state, syncStatus) {
  const now = new Date();
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日（${WEEKDAY_SHORT[now.getDay()]}）`;
  document.getElementById('header-date').textContent = dateLabel;
  document.getElementById('header-title').textContent = TAB_TITLES[currentTab] || 'サマリー';
  document.getElementById('header-lv').textContent = `Lv.${state.player.level}`;

  const chip = document.getElementById('btn-sync-chip');
  const label = document.getElementById('sync-label');
  chip.dataset.state = syncStatus;
  if (syncStatus === 'online') label.textContent = 'クラウド同期';
  else if (syncStatus === 'syncing') label.textContent = '同期中...';
  else if (syncStatus === 'error') label.textContent = '同期エラー';
  else label.textContent = 'ローカル';
}

function renderPlayerCard(state) {
  store.checkStreakExpiry();
  const titleInfo = store.getPlayerTitle();

  document.getElementById('player-name').textContent = state.player.name || 'Adventurer';
  document.getElementById('player-title-sub').textContent = titleInfo.title;
  document.getElementById('player-streak').textContent = state.player.streak?.current || 0;
  document.getElementById('player-gold').textContent = (state.player.gold || 0).toLocaleString('ja-JP');
  document.getElementById('player-level-label').textContent = `Level ${state.player.level}`;
  document.getElementById('player-xp-label').textContent = `${state.player.xp} / ${state.player.nextXp} XP`;
  const xpPct = Math.min(100, Math.round((state.player.xp / Math.max(1, state.player.nextXp)) * 100));
  document.getElementById('player-xp-fill').style.width = `${xpPct}%`;
}

function renderActivitySection(state) {
  const todayStr = formatLocalDate();
  const today = activityMap[todayStr] || {
    date: todayStr,
    steps: 0,
    distanceMeters: 0,
    activeCaloriesKcal: 0,
    totalCaloriesKcal: 0,
    exerciseMinutes: 0,
    sessions: [],
    updatedAt: 0
  };

  const goals = state.goals;
  const activeKcal = Math.round(Number(today.activeCaloriesKcal || 0));
  const exMin = Math.round(Number(today.exerciseMinutes || 0));
  const steps = Math.round(Number(today.steps || 0));
  const distKm = (Number(today.distanceMeters || 0) / 1000).toFixed(2);
  const totalKcal = Math.round(Number(today.totalCaloriesKcal || 0));

  // Rings (r=74 -> 464.96, r=55 -> 345.58, r=36 -> 226.19)
  const moveRatio = activeKcal / Math.max(1, goals.activeCalories);
  const exRatio = exMin / Math.max(1, goals.exerciseMinutes);
  const stepsRatio = steps / Math.max(1, goals.steps);

  setRingProgress('ring-move', 464.96, moveRatio);
  setRingProgress('ring-ex', 345.58, exRatio);
  setRingProgress('ring-steps', 226.19, stepsRatio);

  document.getElementById('val-active-kcal').textContent = activeKcal.toLocaleString('ja-JP');
  document.getElementById('goal-active-kcal').textContent = goals.activeCalories.toLocaleString('ja-JP');
  document.getElementById('val-ex-min').textContent = exMin.toLocaleString('ja-JP');
  document.getElementById('goal-ex-min').textContent = goals.exerciseMinutes;
  document.getElementById('val-steps').textContent = steps.toLocaleString('ja-JP');
  document.getElementById('goal-steps').textContent = goals.steps.toLocaleString('ja-JP');

  document.getElementById('val-distance').textContent = distKm;
  document.getElementById('val-total-kcal').textContent = totalKcal.toLocaleString('ja-JP');

  const claimedToday = state.claimedActivity?.[todayStr]?.xp || 0;
  document.getElementById('val-activity-xp').textContent = claimedToday.toLocaleString('ja-JP');

  const rankInfo = computeActivityRank(moveRatio, exRatio, stepsRatio);
  const rankBadge = document.getElementById('today-rank-badge');
  rankBadge.textContent = rankInfo.rank;
  rankBadge.style.color = rankInfo.color;
  document.getElementById('condition-pill').textContent = rankInfo.condition;

  const syncEl = document.getElementById('activity-last-sync');
  if (today.updatedAt) {
    const d = new Date(today.updatedAt);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    syncEl.textContent = `Health Connect 同期: ${hh}:${mm}`;
  } else {
    syncEl.textContent = 'Health Connect 今日のデータ待機中';
  }

  // Sessions
  const sessions = today.sessions || [];
  document.getElementById('session-count-label').textContent = `${sessions.length}件`;
  const sessionList = document.getElementById('session-list');
  if (!sessions.length) {
    sessionList.innerHTML = '<p class="empty-note">ワークアウト記録はありません（日常の歩数・移動は上で計測中）</p>';
  } else {
    sessionList.innerHTML = sessions
      .map((s) => {
        const t = s.startTime
          ? new Date(s.startTime).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
          : '';
        return `
          <div class="row-tile">
            <div class="row-tile-left">
              <span class="row-tile-icon">🏃</span>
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

  const vals = dates.map((d) => Math.round(Number(activityMap[d]?.[trendMetric] || 0)));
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
        <span class="row-tile-icon">${r.icon}</span>
        <div>
          <div class="row-tile-title">${escapeHtml(r.title)}</div>
          <div class="row-tile-sub">+${r.xp} XP ・ +${r.gold} G</div>
        </div>
      </div>
      ${
        done
          ? '<span class="done-pill">完了済み</span>'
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
  const { averages, overallAvg } = store.getCategoryScores();
  const titleInfo = store.getPlayerTitle();

  document.getElementById('stats-overall-score').textContent = `${overallAvg.toFixed(1)}%`;
  document.getElementById('stats-title-name').textContent = titleInfo.title;
  document.getElementById('stats-title-desc').textContent = titleInfo.desc;

  renderRadarSvg(document.getElementById('radar-container'), averages);

  document.getElementById('category-bars-list').innerHTML = Object.entries(CATEGORIES)
    .map(([key, info]) => {
      const score = averages[key] || 0;
      return `
        <div class="cat-bar-item">
          <div class="cat-bar-top">
            <span>${info.icon} ${info.name}</span>
            <span class="tabular" style="color: ${info.color}">${score.toFixed(1)}%</span>
          </div>
          <div class="xp-track">
            <div class="xp-fill" style="width: ${score}%; background: ${info.color};"></div>
          </div>
        </div>
      `;
    })
    .join('');

  // Weekly activity summary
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

  document.getElementById('weekly-summary-grid').innerHTML = `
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

  const list = document.getElementById('quest-list');
  if (!state.quests.length) {
    list.innerHTML = '<p class="empty-note">カスタムクエストはありません。「＋ 追加」から作成できます。</p>';
  } else {
    list.innerHTML = state.quests
      .map(
        (q) => `
          <div class="row-tile">
            <div class="row-tile-left">
              <span class="row-tile-icon">🎯</span>
              <div>
                <div class="row-tile-title">${escapeHtml(q.title)}</div>
                <div class="row-tile-sub">${q.difficulty} ・ +${q.xp} XP ・ +${q.gold} G</div>
              </div>
            </div>
            <button class="btn-complete-pill" data-complete-quest="${q.id}">完了</button>
          </div>
        `
      )
      .join('');
  }
}

function renderShopTab(state) {
  document.getElementById('shop-gold-amount').textContent = (state.player.gold || 0).toLocaleString('ja-JP');
  document.getElementById('rewards-grid').innerHTML = state.rewards
    .map((r) => {
      const canBuy = (state.player.gold || 0) >= r.cost;
      return `
        <div class="reward-card">
          <div class="reward-icon">${escapeHtml(r.icon)}</div>
          <div class="reward-name">${escapeHtml(r.name)}</div>
          <div class="reward-cost tabular">🪙 ${r.cost.toLocaleString('ja-JP')} G</div>
          <button class="btn-buy" data-buy-reward="${r.id}" ${canBuy ? '' : 'disabled'}>
            ${canBuy ? '交換する' : 'ゴールド不足'}
          </button>
        </div>
      `;
    })
    .join('');
}

function renderNutritionSection(state) {
  const todayStr = formatLocalDate();
  const totals = store.getMealTotals(todayStr);
  const meals = store.getMealsForDate(todayStr);
  const burn = Math.round(Number(activityMap[todayStr]?.totalCaloriesKcal || 0));

  document.getElementById('val-intake-kcal').textContent = totals.calories.toLocaleString('ja-JP');
  document.getElementById('val-burn-kcal').textContent = burn.toLocaleString('ja-JP');

  const balEl = document.getElementById('val-balance-kcal');
  if (burn > 0 || totals.calories > 0) {
    const diff = totals.calories - burn;
    balEl.textContent = `${diff >= 0 ? '+' : ''}${diff.toLocaleString('ja-JP')} kcal`;
    balEl.style.color = diff <= 0 ? '#92E82A' : '#FF9F0A';
  } else {
    balEl.textContent = '--';
    balEl.style.color = '';
  }

  document.getElementById('val-p').textContent = totals.protein;
  document.getElementById('val-f').textContent = totals.fat;
  document.getElementById('val-c').textContent = totals.carbs;

  const countPill = document.getElementById('meal-count-pill');
  if (countPill) countPill.textContent = `${meals.length}件 ›`;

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
      (m.recordedMeals || []).forEach((rm) => {
        chips.push(`
          <div class="gem-action-chip">
            <div class="gem-action-left">
              <span class="gem-action-dot gem-dot-meal"></span>
              <span>食事を記録しました: ${escapeHtml(rm.name)} (${rm.calories} kcal / P${rm.protein} F${rm.fat} C${rm.carbs})</span>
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
              <span>クエスト提案: ${escapeHtml(m.suggestedQuest.title)} (${m.suggestedQuest.difficulty})</span>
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

  // 1. 食事記録シート内の簡易一覧
  const listEl = document.getElementById('fav-meals-list');
  const secEl = document.getElementById('fav-meals-section');
  if (listEl && secEl) {
    if (!favs.length) {
      secEl.style.display = 'none';
    } else {
      secEl.style.display = 'block';
      listEl.innerHTML = favs
        .map(
          (f) => `
            <div class="row-tile">
              <div class="row-tile-left">
                <div>
                  <div class="row-tile-title">${escapeHtml(f.name)}</div>
                  <div class="row-tile-sub tabular">${f.calories}kcal (P${f.protein} F${f.fat} C${f.carbs})</div>
                </div>
              </div>
              <button type="button" class="btn-complete-pill" data-quick-fav-meal="${f.id}">記録</button>
            </div>
          `
        )
        .join('');
    }
  }

  // 2. My定番管理・編集シート内の一覧
  const mgrList = document.getElementById('fav-manager-list');
  if (mgrList) {
    if (!favs.length) {
      mgrList.innerHTML = '<p class="empty-note">まだMy定番メニューはありません。下のフォームから追加するか、AIチャットで「今のを定番に登録して」と伝えてください。</p>';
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
          <span>🧠 ${escapeHtml(mem)}</span>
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
      lastLabel.textContent = `直近: ${h}時間${String(m).padStart(2, '0')}分`;
    } else {
      lastLabel.textContent = '直近: 未記録';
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
      badgeEl.textContent = sleepAlarm.isRinging ? '🔔 目覚ましが鳴っています！' : 'おやすみ計測中';
    }
  } else {
    idleView.style.display = 'block';
    activeView.style.display = 'none';
  }
}

function renderAll(state = store.state, syncStatus = store.syncStatus) {
  renderHeader(state, syncStatus);
  renderPlayerCard(state);
  renderActivitySection(state);
  renderNutritionSection(state);
  renderSleepSection(state);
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

  document.getElementById('sheet-node-cat').textContent = `${cat.icon} ${cat.name} ・ ${node.stage || ''}`;
  document.getElementById('sheet-node-title').textContent = node.title;
  document.getElementById('sheet-node-desc').textContent = node.desc || '説明なし';
  document.getElementById('sheet-node-lvl').textContent = `${cur} / ${max}`;
  document.getElementById('sheet-node-bar').style.width = `${Math.round((cur / max) * 100)}%`;

  const upBtn = document.getElementById('btn-upgrade-node');
  if (cur >= max) {
    upBtn.disabled = true;
    upBtn.textContent = '✨ MASTERED（最高レベル達成）';
  } else if (!unlocked) {
    upBtn.disabled = true;
    upBtn.textContent = '🔒 前提ノードを先に1段階クリアしてください';
  } else {
    upBtn.disabled = false;
    upBtn.textContent = `✨ ステップアップ (${cur + 1}/${max}) +40 XP`;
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
        showToast(`✅ ${done.title} 完了！ +${done.xp} XP / +${done.gold} G`);
      }
      return;
    }

    const questBtn = e.target.closest('[data-complete-quest]');
    if (questBtn) {
      const done = store.completeQuest(questBtn.dataset.completeQuest);
      if (done) {
        haptic(25);
        showToast(`🎉 クエスト達成！ +${done.xp} XP / +${done.gold} G`);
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
      store.deleteMeal(formatLocalDate(), delMealBtn.dataset.deleteMeal);
      showToast('食事記録を削除しました');
      return;
    }

    const editMealTile = e.target.closest('[data-edit-meal]');
    if (editMealTile) {
      const target = store.getMealsForDate(formatLocalDate()).find((m) => m.id === editMealTile.dataset.editMeal);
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
        showToast(`🎯 クエスト「${item.title}」を追加しました！`);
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
        store.addMeal(fav);
        closeAllSheets();
        haptic(20);
        showToast(`${fav.name} (${fav.calories}kcal) を記録しました (+15 XP)`);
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
    closeAllSheets();
    showToast('クエストを追加しました');
  });

  document.getElementById('btn-open-add-reward').addEventListener('click', () => openSheet('sheet-reward'));
  document.getElementById('form-reward').addEventListener('submit', (e) => {
    e.preventDefault();
    store.addReward(
      document.getElementById('input-reward-name').value,
      document.getElementById('input-reward-icon').value,
      document.getElementById('input-reward-cost').value
    );
    e.target.reset();
    closeAllSheets();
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
    const gained = store.reconcileDailyActivity(activityMap[formatLocalDate()]);
    renderAll();
    if (gained) {
      showToast(`🔥 活動XP反映！ +${gained.deltaXp} XP / +${gained.deltaGold} G`);
    } else {
      showToast('最新の活動データを取得しました');
    }
  });

  const doCloudSync = async () => {
    haptic(12);
    const ok = await store.pushCloudNow();
    showToast(ok ? '☁️ Firestore と同期しました' : '同期に失敗しました');
  };
  document.getElementById('btn-sync-chip').addEventListener('click', doCloudSync);
  document.getElementById('btn-force-sync').addEventListener('click', doCloudSync);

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
    if (confirm('RPGデータ（レベル・ツリー進捗・クエスト）を初期化しますか？\n※Health Connectの歩数ログは消えません。')) {
      store.resetAll();
      showToast('RPGデータを初期化しました');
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
    document.getElementById('meal-sheet-kicker').textContent = isEdit ? 'EDIT MEAL' : 'AI NUTRITION SCAN';
    document.getElementById('meal-sheet-title').textContent = isEdit ? '食事記録を編集' : '食事を記録';
    document.getElementById('btn-meal-submit').textContent = isEdit ? '変更を保存する' : '食事を記録する (+15 XP / +10 G)';
    document.getElementById('meal-photo-actions').style.display = isEdit ? 'none' : 'grid';

    if (isEdit) {
      document.getElementById('fav-meals-section').style.display = 'none';
      document.getElementById('input-meal-name').value = editingMeal.name || '';
      document.getElementById('input-meal-kcal').value = editingMeal.calories ?? 0;
      document.getElementById('input-meal-p').value = editingMeal.protein ?? 0;
      document.getElementById('input-meal-f').value = editingMeal.fat ?? 0;
      document.getElementById('input-meal-c').value = editingMeal.carbs ?? 0;
    } else {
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

  document.getElementById('btn-open-meal-sheet').addEventListener('click', () => openMealSheet(null));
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
      const updated = store.updateMeal(formatLocalDate(), editingId, mealData);
      closeAllSheets(false);
      haptic(20);
      if (updated) showToast(`${updated.name} (${updated.calories}kcal) を更新しました`);
    } else {
      const added = store.addMeal(mealData);
      closeAllSheets(false);
      haptic(25);
      showToast(`${added.name} (${added.calories}kcal) を記録しました (+15 XP)`);
    }
  });

  const resetFavForm = () => {
    document.getElementById('form-fav-meal').reset();
    document.getElementById('input-fav-id').value = '';
    document.getElementById('fav-form-heading').textContent = '新しい定番を追加';
    document.getElementById('btn-fav-form-submit').textContent = '保存する';
  };

  document.getElementById('btn-open-fav-manager').addEventListener('click', () => {
    resetFavForm();
    renderFavoriteMeals(store.state);
    openSheet('sheet-fav-meals');
  });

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
  // AI COACH MODAL & SETTINGS
  // ========================================================================
  const aiModal = document.getElementById('ai-coach-modal');
  const openAiCoach = () => {
    haptic(12);
    if (!aiModal.classList.contains('active')) {
      pushBackLayer('ai-coach');
    }
    aiModal.classList.add('active');
    aiModal.setAttribute('aria-hidden', 'false');
    renderAiChat(store.state);
  };
  const closeAiCoach = (fromPopState = false) => {
    const wasOpen = aiModal.classList.contains('active');
    aiModal.classList.remove('active');
    aiModal.setAttribute('aria-hidden', 'true');
    if (wasOpen && !fromPopState) {
      popBackLayerSilently();
    }
  };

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

  document.getElementById('btn-open-ai-header').addEventListener('click', openAiCoach);
  document.getElementById('btn-open-ai-summary').addEventListener('click', openAiCoach);
  document.getElementById('btn-ai-close').addEventListener('click', () => closeAiCoach(false));
  document.getElementById('btn-ai-key-gear').addEventListener('click', openAiSettingsSheet);
  document.getElementById('btn-ai-banner-setup').addEventListener('click', openAiSettingsSheet);
  document.getElementById('btn-open-ai-settings').addEventListener('click', openAiSettingsSheet);

  document.getElementById('btn-add-memory').addEventListener('click', () => {
    const input = document.getElementById('input-new-memory');
    if (store.addAiMemory(input.value)) {
      input.value = '';
      renderAiMemoryList(store.state);
      showToast('🧠 メモリを追加しました');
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

      // AIが抽出した食事・長期メモリ・各種アクションをそのまま自動でアプリへ実行！
      const todayKey = formatLocalDate();
      const recordedMeals = [];
      for (const meal of res.autoMeals || []) {
        const saved = store.addMeal(meal, todayKey);
        recordedMeals.push({ ...saved, date: todayKey });
      }
      const recordedMemories = [];
      for (const mem of res.autoMemories || []) {
        if (store.addAiMemory(mem)) {
          recordedMemories.push(mem);
        }
      }

      const executedLogs = [];
      for (const act of res.autoActions || []) {
        const logMsg = await executeAiAction(act);
        if (logMsg) executedLogs.push(logMsg);
      }

      store.appendChatMessage('model', res.text, {
        suggestedQuest: res.suggestedQuest,
        recordedMeals,
        recordedMemories,
        executedLogs
      });

      if (executedLogs.length > 0) {
        haptic(25);
        showToast(`⚡ ${executedLogs[0]}`);
      } else if (recordedMeals.length > 0) {
        haptic(25);
        const totalKcal = recordedMeals.reduce((s, m) => s + m.calories, 0);
        showToast(`🍽️ AIが食事を自動記録！ (${totalKcal}kcal / +${recordedMeals.length * 15} XP)`);
      } else if (recordedMemories.length > 0) {
        haptic(15);
        showToast('🧠 AIが長期メモリに自動記憶しました');
      } else {
        haptic(15);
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
      showToast(`☀️ おはよう！睡眠 ${h}時間${String(m).padStart(2, '0')}分 を記録 (+${res.xp} XP / +${res.gold} G)`);
    }
  };

  document.getElementById('btn-sleep-start').addEventListener('click', () => {
    const alarmTime = document.getElementById('input-alarm-time').value || '07:00';
    sleepAlarm.ensureAudioCtx();
    store.startSleep(alarmTime);
    haptic(20);
    showToast(`おやすみなさい！目覚ましを ${alarmTime} にセットしました`);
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

async function executeAiAction(act) {
  if (!act || !act.type) return null;
  switch (act.type) {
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
      return `クエスト追加: ${act.title} (${diff})`;
    }
    case 'complete_quest': {
      const done = store.completeQuestByTitle(act.title);
      return done ? `クエスト完了: ${done.title} (+${done.xp} XP)` : null;
    }
    case 'delete_quest': {
      const removed = store.deleteQuestByTitle(act.title);
      return removed ? `クエスト削除: ${removed.title}` : null;
    }
    case 'complete_routine': {
      const dayIdx = typeof act.day === 'number' ? act.day : new Date().getDay();
      const done = store.completeRoutine(dayIdx);
      return done ? `ルーティーン完了: ${done.title} (+${done.xp} XP)` : null;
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

  store.onLevelUpCallback = (newLv) => {
    haptic(50);
    showToast(`🎉 LEVEL UP! Level ${newLv} に到達！`);
  };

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
      const gained = store.reconcileDailyActivity(todayRec);
      renderAll();
      if (gained) {
        showToast(
          gained.allRingsClosed
            ? `🏆 3リング完全達成ボーナス！ +${gained.deltaXp} XP / +${gained.deltaGold} G`
            : `⚡ 今日の動きが反映されました！ +${gained.deltaXp} XP / +${gained.deltaGold} G`
        );
      }
    },
    (err) => {
      console.error('Activity subscription error:', err);
    }
  );
}

boot();
