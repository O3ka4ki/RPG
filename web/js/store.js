/**
 * store.js - RPG状態管理 ＋ LocalStorage即応 ＋ Firebase Firestore双方向同期
 */
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';
import { createInitialState, CATEGORIES, WEEKLY_ROUTINES } from './default-data.js';
import { getApps, initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getFirestore, doc, getDoc, setDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

const LOCAL_KEY = 'rpg_v2_apple_state';

export function formatLocalDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return formatLocalDate(d);
}

class RpgStore {
  constructor() {
    this.state = this.loadLocal();
    this.db = null;
    this.listeners = new Set();
    this.syncTimer = null;
    this.syncStatus = 'idle'; // 'idle' | 'syncing' | 'online' | 'error'
    this.onLevelUpCallback = null;
    this.onToastCallback = null;
  }

  loadLocal() {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.player && Array.isArray(parsed.nodes)) {
          const base = createInitialState();
          return {
            ...base,
            ...parsed,
            player: { ...base.player, ...parsed.player, streak: { ...base.player.streak, ...(parsed.player.streak || {}) } },
            aiProfile: {
              ...base.aiProfile,
              ...(parsed.aiProfile || {}),
              memories: Array.isArray(parsed.aiProfile?.memories) ? parsed.aiProfile.memories : []
            },
            goals: { ...base.goals, ...(parsed.goals || {}) },
            pfcRatio: { ...base.pfcRatio, ...(parsed.pfcRatio || {}) },
            weeklyRoutines: { ...base.weeklyRoutines, ...(parsed.weeklyRoutines || {}) },
            routineCompletions: parsed.routineCompletions || {},
            claimedActivity: parsed.claimedActivity || {},
            meals: parsed.meals || {},
            favoriteMeals: Array.isArray(parsed.favoriteMeals) ? parsed.favoriteMeals : [],
            sleep: {
              activeSession: parsed.sleep?.activeSession || null,
              logs: parsed.sleep?.logs || {}
            },
            weights: parsed.weights || {},
            manualWorkouts: parsed.manualWorkouts || {},
            chatHistory: Array.isArray(parsed.chatHistory) ? parsed.chatHistory : []
          };
        }
      }
    } catch (e) {
      console.warn('Local load error:', e);
    }
    return createInitialState();
  }

  saveLocal() {
    this.state.updatedAt = Date.now();
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(this.state));
    } catch (e) {
      console.warn('Local save error:', e);
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    this.listeners.forEach((fn) => fn(this.state, this.syncStatus));
  }

  toast(message, type = 'info') {
    if (this.onToastCallback) this.onToastCallback(message, type);
  }

  initCloudSync() {
    if (!isFirebaseConfigured()) {
      this.syncStatus = 'idle';
      this.notify();
      return;
    }

    const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    this.db = getFirestore(app);
    const profileRef = doc(this.db, 'rpg_profile', 'main');

    onSnapshot(
      profileRef,
      (snap) => {
        if (snap.exists()) {
          const remote = snap.data();
          const remoteUpdated = Number(remote.updatedAt || 0);
          const localUpdated = Number(this.state.updatedAt || 0);
          if (remoteUpdated > localUpdated && remote.player && Array.isArray(remote.nodes)) {
            const base = createInitialState();
            this.state = {
              ...base,
              ...remote,
              player: { ...base.player, ...remote.player, streak: { ...base.player.streak, ...(remote.player.streak || {}) } },
              aiProfile: {
                ...base.aiProfile,
                ...(remote.aiProfile || {}),
                memories: Array.isArray(remote.aiProfile?.memories) ? remote.aiProfile.memories : []
              },
              goals: { ...base.goals, ...(remote.goals || {}) },
              pfcRatio: { ...base.pfcRatio, ...(remote.pfcRatio || {}) },
              weeklyRoutines: { ...base.weeklyRoutines, ...(remote.weeklyRoutines || {}) },
              routineCompletions: remote.routineCompletions || {},
              claimedActivity: remote.claimedActivity || {},
              meals: remote.meals || {},
              favoriteMeals: Array.isArray(remote.favoriteMeals) ? remote.favoriteMeals : [],
              sleep: {
                activeSession: remote.sleep?.activeSession || null,
                logs: remote.sleep?.logs || {}
              },
              weights: remote.weights || {},
              manualWorkouts: remote.manualWorkouts || {},
              chatHistory: Array.isArray(remote.chatHistory) ? remote.chatHistory : []
            };
            localStorage.setItem(LOCAL_KEY, JSON.stringify(this.state));
          }
        } else {
          // クラウドに初期プロフィールがまだなければ書き出す
          this.pushCloudNow();
        }
        this.syncStatus = 'online';
        this.notify();
      },
      (err) => {
        console.error('[RpgStore] Cloud sync error:', err);
        this.syncStatus = 'error';
        this.notify();
      }
    );
  }

  commit(skipCloud = false) {
    this.saveLocal();
    this.notify();
    if (!skipCloud && this.db) {
      if (this.syncTimer) clearTimeout(this.syncTimer);
      this.syncStatus = 'syncing';
      this.notify();
      this.syncTimer = setTimeout(() => this.pushCloudNow(), 1200);
    }
  }

  async pushCloudNow() {
    if (!this.db) return false;
    try {
      this.syncStatus = 'syncing';
      this.notify();
      const profileRef = doc(this.db, 'rpg_profile', 'main');
      const payload = JSON.parse(JSON.stringify(this.state));
      await setDoc(profileRef, payload, { merge: true });
      this.syncStatus = 'online';
      this.notify();
      return true;
    } catch (err) {
      console.error('[RpgStore] Push failed:', err);
      this.syncStatus = 'error';
      this.notify();
      return false;
    }
  }

  async pullCloudNow() {
    if (!this.db) return false;
    const snap = await getDoc(doc(this.db, 'rpg_profile', 'main'));
    if (snap.exists()) {
      const remote = snap.data();
      if (remote.player && Array.isArray(remote.nodes)) {
        this.state = { ...createInitialState(), ...remote };
        localStorage.setItem(LOCAL_KEY, JSON.stringify(this.state));
        this.syncStatus = 'online';
        this.notify();
        return true;
      }
    }
    return false;
  }

  // --- XP / GOLD / STREAK ---
  gainXPAndGold(xpAmount, goldAmount, silent = false) {
    let leveledUp = false;
    this.state.player.xp = (this.state.player.xp || 0) + Math.max(0, Math.round(xpAmount));
    this.state.player.gold = (this.state.player.gold || 0) + Math.max(0, Math.round(goldAmount));

    while (this.state.player.xp >= this.state.player.nextXp) {
      this.state.player.xp -= this.state.player.nextXp;
      this.state.player.level = (this.state.player.level || 1) + 1;
      this.state.player.nextXp = Math.floor(this.state.player.nextXp * 1.25);
      leveledUp = true;
    }

    if (leveledUp && !silent && this.onLevelUpCallback) {
      this.onLevelUpCallback(this.state.player.level);
    }
    return leveledUp;
  }

  touchStreak() {
    const today = formatLocalDate();
    const streak = this.state.player.streak || { current: 0, max: 0, lastDate: '' };
    if (streak.lastDate === today) return null;

    const yesterday = getYesterdayKey();
    streak.current = streak.lastDate === yesterday ? (streak.current || 0) + 1 : 1;
    streak.max = Math.max(streak.max || 0, streak.current);
    streak.lastDate = today;
    this.state.player.streak = streak;

    const bonusXp = streak.current * 5;
    const bonusGold = Math.floor(streak.current * 2.5);
    this.gainXPAndGold(bonusXp, bonusGold, false);
    return { count: streak.current, bonusXp, bonusGold };
  }

  checkStreakExpiry() {
    const streak = this.state.player.streak;
    if (!streak || !streak.lastDate) return;
    const today = formatLocalDate();
    const yesterday = getYesterdayKey();
    if (streak.lastDate !== today && streak.lastDate !== yesterday) {
      streak.current = 0;
    }
  }

  /**
   * ヘルスコネクトから届いた今日の活動量に応じて、未付与分のXPとゴールドを自動反映する
   */
  reconcileDailyActivity(todayActivity) {
    if (!todayActivity || !todayActivity.date) return null;
    const dateKey = todayActivity.date;
    const steps = Math.round(Number(todayActivity.steps || 0));
    const activeKcal = Math.round(Number(todayActivity.activeCaloriesKcal || 0));
    const exMin = Math.round(Number(todayActivity.exerciseMinutes || 0));

    if (steps === 0 && activeKcal === 0 && exMin === 0) return null;

    // 活動ポイント算出: 100歩=1XP, アクティブ10kcal=1XP, 運動1分=1XP
    let earnedXp = Math.floor(steps / 100) + Math.floor(activeKcal / 10) + exMin;
    let earnedGold = Math.floor(earnedXp * 0.4);

    // 3リング達成ボーナス
    const g = this.state.goals;
    const allRingsClosed = steps >= g.steps && activeKcal >= g.activeCalories && exMin >= g.exerciseMinutes;
    if (allRingsClosed) {
      earnedXp += 100;
      earnedGold += 50;
    }

    const prev = this.state.claimedActivity[dateKey] || { xp: 0, gold: 0, ringsBonus: false };
    const deltaXp = Math.max(0, earnedXp - (prev.xp || 0));
    const deltaGold = Math.max(0, earnedGold - (prev.gold || 0));

    if (deltaXp > 0 || deltaGold > 0) {
      this.state.claimedActivity[dateKey] = {
        xp: Math.max(prev.xp || 0, earnedXp),
        gold: Math.max(prev.gold || 0, earnedGold),
        ringsBonus: prev.ringsBonus || allRingsClosed
      };
      this.gainXPAndGold(deltaXp, deltaGold, false);
      // 目標歩数の半分以上動いていればストリークも自動維持
      if (steps >= Math.floor(g.steps * 0.5)) {
        this.touchStreak();
      }
      this.commit();
      return { deltaXp, deltaGold, allRingsClosed: allRingsClosed && !prev.ringsBonus };
    }
    return null;
  }

  // --- CATEGORY SCORES & TITLE ---
  getCategoryScores() {
    const sums = {};
    const counts = {};
    Object.keys(CATEGORIES).forEach((k) => {
      sums[k] = 0;
      counts[k] = 0;
    });

    (this.state.nodes || []).forEach((n) => {
      if (n.id === 'root_main') return;
      const cat = n.category in sums ? n.category : 'calisthenics';
      const maxLvl = Math.max(1, Number(n.maxLevel || 1));
      const lvl = Math.min(maxLvl, Number(n.level || 0));
      sums[cat] += (lvl / maxLvl) * 100;
      counts[cat] += 1;
    });

    const averages = {};
    let total = 0;
    const keys = Object.keys(CATEGORIES);
    keys.forEach((k) => {
      averages[k] = counts[k] > 0 ? Math.round((sums[k] / counts[k]) * 10) / 10 : 0;
      total += averages[k];
    });
    const overallAvg = Math.round((total / keys.length) * 10) / 10;
    return { averages, overallAvg };
  }

  getPlayerTitle() {
    const { averages, overallAvg } = this.getCategoryScores();
    if (overallAvg >= 85) return { title: 'レジェンド・オールラウンダー', desc: '全5カテゴリを極めた現実世界の覇者。' };
    if ((averages.economy || 0) >= 80) return { title: '資本自律の覇者', desc: 'アルゴリズム運用で経済的自由を切り拓く戦略家。' };
    if ((averages.english || 0) >= 80) return { title: '国際派エリート', desc: '語彙・聴解・速読を極めた英語マスター。' };
    if ((averages.calisthenics || 0) >= 70) return { title: '重力を操る自重マスター', desc: 'プランシェ・倒立・マッスルアップを制する肉体。' };
    if ((averages.running || 0) >= 70) return { title: 'フルマラソンランナー', desc: '30kmの壁を超えた不屈の持久力。' };
    if ((averages.lifestyle || 0) >= 60) return { title: '鉄壁の習慣マスター', desc: '日々の歩みとコンディション管理を極めた継続者。' };
    if (overallAvg >= 30) return { title: '覚醒した挑戦者', desc: '複数分野で着実にレベルを上げている実力派。' };
    return { title: 'ハーフマラソン冒険者', desc: '日々の歩数・運動・スキルツリーで戦闘力を高めていこう。' };
  }

  // --- ACTIONS ---
  upgradeNode(nodeId) {
    const node = this.state.nodes.find((n) => n.id === nodeId);
    if (!node) return null;
    if (node.level >= node.maxLevel) return null;
    node.level = (node.level || 0) + 1;
    this.gainXPAndGold(40, 25);
    this.touchStreak();
    this.commit();
    return node;
  }

  saveNode(nodeData) {
    if (nodeData.id) {
      const idx = this.state.nodes.findIndex((n) => n.id === nodeData.id);
      if (idx >= 0) {
        this.state.nodes[idx] = { ...this.state.nodes[idx], ...nodeData };
      }
    } else {
      let x = 1500;
      let y = 1500;
      if (nodeData.parentId) {
        const p = this.state.nodes.find((n) => n.id === nodeData.parentId);
        if (p) {
          const angle = Math.random() * Math.PI * 2;
          x = Math.round(p.x + Math.cos(angle) * 180);
          y = Math.round(p.y + Math.sin(angle) * 180);
        }
      }
      this.state.nodes.push({
        id: `custom_${Date.now()}`,
        level: 0,
        x,
        y,
        ...nodeData
      });
    }
    this.commit();
  }

  deleteNode(nodeId) {
    const target = this.state.nodes.find((n) => n.id === nodeId);
    if (!target || nodeId === 'root_main') return false;
    this.state.nodes.forEach((n) => {
      if (n.parentId === nodeId) n.parentId = target.parentId || 'root_main';
    });
    this.state.nodes = this.state.nodes.filter((n) => n.id !== nodeId);
    this.commit();
    return true;
  }

  getRoutine(dayIndex) {
    return this.state.weeklyRoutines?.[dayIndex] || WEEKLY_ROUTINES[dayIndex];
  }

  updateRoutine(dayIndex, patch) {
    if (!this.state.weeklyRoutines) {
      this.state.weeklyRoutines = JSON.parse(JSON.stringify(WEEKLY_ROUTINES));
    }
    const base = this.state.weeklyRoutines[dayIndex] || WEEKLY_ROUTINES[dayIndex];
    if (!base) return null;
    const rewardMap = {
      EASY: { xp: 40, gold: 20 },
      NORMAL: { xp: 50, gold: 25 },
      HARD: { xp: 70, gold: 35 },
      BOSS: { xp: 120, gold: 60 }
    };
    const nextDiff = patch.difficulty ? String(patch.difficulty).toUpperCase() : base.difficulty;
    const r = rewardMap[nextDiff] || { xp: base.xp, gold: base.gold };
    this.state.weeklyRoutines[dayIndex] = {
      ...base,
      title: patch.title ? String(patch.title).trim() : base.title,
      difficulty: nextDiff,
      xp: r.xp,
      gold: r.gold
    };
    this.commit();
    return this.state.weeklyRoutines[dayIndex];
  }

  completeRoutine(dayIndex) {
    const routine = this.getRoutine(dayIndex);
    if (!routine) return null;
    const key = `${formatLocalDate()}_day_${dayIndex}`;
    if (this.state.routineCompletions[key]) return null;
    this.state.routineCompletions[key] = true;
    this.gainXPAndGold(routine.xp, routine.gold);
    this.touchStreak();
    this.commit();
    return routine;
  }

  deleteQuestByTitle(queryTitle) {
    const q = String(queryTitle || '').trim().toLowerCase();
    if (!q) return null;
    const idx = this.state.quests.findIndex((item) => item.title.toLowerCase().includes(q));
    if (idx === -1) return null;
    const [removed] = this.state.quests.splice(idx, 1);
    this.commit();
    return removed;
  }

  completeQuestByTitle(queryTitle) {
    const q = String(queryTitle || '').trim().toLowerCase();
    if (!q) return null;
    const target = this.state.quests.find((item) => item.title.toLowerCase().includes(q));
    if (!target) return null;
    return this.completeQuest(target.id);
  }

  upgradeNodeByTitle(queryTitle) {
    const q = String(queryTitle || '').trim().toLowerCase();
    if (!q) return null;
    const target = this.state.nodes.find((n) => n.title.toLowerCase().includes(q));
    if (!target) return null;
    return this.upgradeNode(target.id);
  }

  addQuest(title, difficulty) {
    const rewardMap = {
      EASY: { xp: 20, gold: 10 },
      NORMAL: { xp: 50, gold: 25 },
      HARD: { xp: 120, gold: 60 },
      BOSS: { xp: 300, gold: 150 }
    };
    const r = rewardMap[difficulty] || rewardMap.NORMAL;
    this.state.quests.unshift({
      id: `q_${Date.now()}`,
      title: title.trim(),
      difficulty,
      xp: r.xp,
      gold: r.gold,
      completed: false
    });
    this.commit();
  }

  completeQuest(questId) {
    const idx = this.state.quests.findIndex((q) => q.id === questId);
    if (idx === -1) return null;
    const q = this.state.quests[idx];
    this.state.quests.splice(idx, 1);
    this.gainXPAndGold(q.xp, q.gold);
    this.touchStreak();
    this.commit();
    return q;
  }

  addReward(name, icon, cost) {
    this.state.rewards.push({
      id: `r_${Date.now()}`,
      name: name.trim(),
      icon: icon.trim() || '🎁',
      cost: Math.max(10, Number(cost) || 100),
      usedCount: 0
    });
    this.commit();
  }

  buyReward(rewardId) {
    const r = this.state.rewards.find((item) => item.id === rewardId);
    if (!r || (this.state.player.gold || 0) < r.cost) return null;
    this.state.player.gold -= r.cost;
    r.usedCount = (r.usedCount || 0) + 1;
    this.commit();
    return r;
  }

  updateGoals(steps, activeCalories, exerciseMinutes) {
    this.state.goals = {
      steps: Math.max(1000, Number(steps) || 8000),
      activeCalories: Math.max(100, Number(activeCalories) || 450),
      exerciseMinutes: Math.max(10, Number(exerciseMinutes) || 60)
    };
    this.commit();
  }

  setPfcRatio({ p, f, c, calorieOffset }) {
    const np = Math.max(10, Math.min(50, Math.round(Number(p) || 20)));
    const nf = Math.max(10, Math.min(50, Math.round(Number(f) || 25)));
    const nc = Math.max(10, 100 - np - nf);
    const total = np + nf + nc;
    const rp = Math.round((np / total) * 100);
    const rf = Math.round((nf / total) * 100);
    const rc = 100 - rp - rf;
    const prevOffset = Number(this.state.pfcRatio?.calorieOffset || 0);
    const nextOffset =
      calorieOffset !== undefined
        ? Math.max(-800, Math.min(800, Math.round(Number(calorieOffset) || 0)))
        : prevOffset;
    this.state.pfcRatio = { p: rp, f: rf, c: rc, calorieOffset: nextOffset };
    this.commit();
    return this.state.pfcRatio;
  }

  updatePlayerName(name) {
    this.state.player.name = (name || 'Adventurer').trim();
    this.commit();
  }

  addMeal(meal, dateKey = formatLocalDate()) {
    if (!this.state.meals) this.state.meals = {};
    if (!Array.isArray(this.state.meals[dateKey])) this.state.meals[dateKey] = [];
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const entry = {
      id: `m_${Date.now()}`,
      time: meal.time || timeStr,
      name: (meal.name || '食事').trim(),
      calories: Math.max(0, Math.round(Number(meal.calories || 0))),
      protein: Math.max(0, Math.round(Number(meal.protein || 0))),
      fat: Math.max(0, Math.round(Number(meal.fat || 0))),
      carbs: Math.max(0, Math.round(Number(meal.carbs || 0))),
      comment: meal.comment || ''
    };
    this.state.meals[dateKey].unshift(entry);
    this.gainXPAndGold(15, 10);
    this.commit();
    return entry;
  }

  deleteMeal(dateKey, mealId) {
    if (!this.state.meals?.[dateKey]) return;
    this.state.meals[dateKey] = this.state.meals[dateKey].filter((m) => m.id !== mealId);
    this.commit();
  }

  updateMeal(dateKey, mealId, patch) {
    const list = this.state.meals?.[dateKey];
    if (!Array.isArray(list)) return null;
    const target = list.find((m) => m.id === mealId);
    if (!target) return null;
    if (patch.name !== undefined) target.name = String(patch.name).trim() || target.name;
    if (patch.time !== undefined) target.time = String(patch.time).trim() || target.time;
    if (patch.calories !== undefined) target.calories = Math.max(0, Math.round(Number(patch.calories)));
    if (patch.protein !== undefined) target.protein = Math.max(0, Math.round(Number(patch.protein)));
    if (patch.fat !== undefined) target.fat = Math.max(0, Math.round(Number(patch.fat)));
    if (patch.carbs !== undefined) target.carbs = Math.max(0, Math.round(Number(patch.carbs)));
    this.commit();
    return target;
  }

  updateLastMeal(patch, dateKey = formatLocalDate()) {
    const list = this.state.meals?.[dateKey];
    if (!Array.isArray(list) || list.length === 0) {
      return this.addMeal(patch, dateKey);
    }
    const target = list[0]; // 最新の食事（unshiftで先頭）
    target.name = patch.name ? String(patch.name).trim() : target.name;
    if (patch.calories !== undefined) target.calories = Math.max(0, Math.round(Number(patch.calories)));
    if (patch.protein !== undefined) target.protein = Math.max(0, Math.round(Number(patch.protein)));
    if (patch.fat !== undefined) target.fat = Math.max(0, Math.round(Number(patch.fat)));
    if (patch.carbs !== undefined) target.carbs = Math.max(0, Math.round(Number(patch.carbs)));
    this.commit();
    return target;
  }

  saveFavoriteMeal(meal) {
    if (!Array.isArray(this.state.favoriteMeals)) this.state.favoriteMeals = [];
    const name = String(meal.name || '').trim();
    if (!name) return null;
    const entry = {
      id: meal.id || `fav_${Date.now()}`,
      name,
      calories: Math.max(0, Math.round(Number(meal.calories || 0))),
      protein: Math.max(0, Math.round(Number(meal.protein || 0))),
      fat: Math.max(0, Math.round(Number(meal.fat || 0))),
      carbs: Math.max(0, Math.round(Number(meal.carbs || 0)))
    };
    const byIdIdx = meal.id ? this.state.favoriteMeals.findIndex((f) => f.id === meal.id) : -1;
    const byNameIdx = this.state.favoriteMeals.findIndex((f) => f.name.toLowerCase() === name.toLowerCase());
    const existingIdx = byIdIdx >= 0 ? byIdIdx : byNameIdx;
    if (existingIdx >= 0) {
      this.state.favoriteMeals[existingIdx] = {
        ...this.state.favoriteMeals[existingIdx],
        ...entry,
        id: this.state.favoriteMeals[existingIdx].id
      };
    } else {
      this.state.favoriteMeals.unshift(entry);
    }
    this.commit();
    return entry;
  }

  deleteFavoriteMeal(favId) {
    if (!Array.isArray(this.state.favoriteMeals)) return;
    this.state.favoriteMeals = this.state.favoriteMeals.filter((f) => f.id !== favId);
    this.commit();
  }

  // --- SLEEP TRACKING ---
  startSleep(alarmTime = '07:00') {
    if (!this.state.sleep) this.state.sleep = { activeSession: null, logs: {} };
    this.state.sleep.activeSession = {
      bedTime: Date.now(),
      alarmTime: alarmTime || ''
    };
    this.commit();
    return this.state.sleep.activeSession;
  }

  cancelSleep() {
    if (!this.state.sleep) return;
    this.state.sleep.activeSession = null;
    this.commit();
  }

  wakeUpAndRecord() {
    const active = this.state.sleep?.activeSession;
    if (!active) return null;
    const wakeTime = Date.now();
    const durationMinutes = Math.max(1, Math.round((wakeTime - active.bedTime) / 60000));
    const dateKey = formatLocalDate(new Date(wakeTime));
    if (!this.state.sleep.logs) this.state.sleep.logs = {};
    const record = {
      date: dateKey,
      bedTime: active.bedTime,
      wakeTime,
      durationMinutes,
      alarmTime: active.alarmTime || ''
    };
    this.state.sleep.logs[dateKey] = record;
    this.state.sleep.activeSession = null;

    // 睡眠記録XP（6.5h〜9hなら適正睡眠ボーナス）
    const isGoodDuration = durationMinutes >= 390 && durationMinutes <= 540;
    const xp = isGoodDuration ? 45 : 30;
    const gold = isGoodDuration ? 25 : 15;
    this.gainXPAndGold(xp, gold);
    this.touchStreak();
    this.commit();
    return { record, xp, gold, isGoodDuration };
  }

  saveManualSleep(dateKey, bedHHMM, wakeHHMM) {
    if (!this.state.sleep) this.state.sleep = { activeSession: null, logs: {} };
    if (!this.state.sleep.logs) this.state.sleep.logs = {};
    const [bh, bm] = String(bedHHMM || '23:30').split(':').map(Number);
    const [wh, wm] = String(wakeHHMM || '07:00').split(':').map(Number);
    const wakeDate = new Date(`${dateKey}T00:00:00`);
    wakeDate.setHours(wh || 0, wm || 0, 0, 0);
    const bedDate = new Date(`${dateKey}T00:00:00`);
    bedDate.setHours(bh || 0, bm || 0, 0, 0);
    if (bedDate.getTime() >= wakeDate.getTime()) {
      bedDate.setDate(bedDate.getDate() - 1);
    }
    const durationMinutes = Math.max(1, Math.round((wakeDate.getTime() - bedDate.getTime()) / 60000));
    const record = {
      date: dateKey,
      bedTime: bedDate.getTime(),
      wakeTime: wakeDate.getTime(),
      durationMinutes,
      alarmTime: wakeHHMM
    };
    this.state.sleep.logs[dateKey] = record;
    this.commit();
    return record;
  }

  deleteSleepLog(dateKey) {
    if (!this.state.sleep?.logs?.[dateKey]) return;
    delete this.state.sleep.logs[dateKey];
    this.commit();
  }

  // --- WEIGHT TRACKING ---
  saveWeight(kg, dateKey = formatLocalDate()) {
    const val = Math.round(Number(kg) * 10) / 10;
    if (!Number.isFinite(val) || val <= 0) return null;
    if (!this.state.weights) this.state.weights = {};
    const entry = { date: dateKey, kg: val, updatedAt: Date.now() };
    this.state.weights[dateKey] = entry;
    if (!this.state.aiProfile) this.state.aiProfile = createInitialState().aiProfile;
    this.state.aiProfile.weightKg = String(val);
    this.commit();
    return entry;
  }

  deleteWeight(dateKey) {
    if (!this.state.weights?.[dateKey]) return;
    delete this.state.weights[dateKey];
    this.commit();
  }

  getWeightStats() {
    const map = this.state.weights || {};
    const entries = Object.values(map)
      .filter((e) => e && e.date && Number(e.kg) > 0)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));

    const latest = entries[0] || null;
    const byMonth = {};
    for (const e of entries) {
      const ym = String(e.date).slice(0, 7);
      if (!byMonth[ym]) byMonth[ym] = [];
      byMonth[ym].push(Number(e.kg));
    }

    const now = new Date();
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const vals = byMonth[ym] || [];
      const avg = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
      months.push({ ym, label: `${d.getMonth() + 1}月`, avg, count: vals.length });
    }

    const thisMonth = months[months.length - 1];
    const prevMonth = months[months.length - 2];
    const diffFromPrev =
      thisMonth?.avg !== null && prevMonth?.avg !== null
        ? Math.round((thisMonth.avg - prevMonth.avg) * 10) / 10
        : null;

    return { latest, thisMonth, prevMonth, diffFromPrev, months, entries };
  }

  // --- MANUAL WORKOUT / ACTIVITY CALORIE ADJUSTMENT ---
  getEffectiveWeightKg() {
    const stats = this.getWeightStats();
    if (stats.latest?.kg) return Number(stats.latest.kg);
    const profKg = Number(this.state.aiProfile?.weightKg);
    if (Number.isFinite(profKg) && profKg > 20) return profKg;
    return 65; // デフォルト基準体重
  }

  addManualWorkout({ title, minutes, mets = 2.3, activeCalories = null, countAsExercise = false }, dateKey = formatLocalDate()) {
    if (!this.state.manualWorkouts) this.state.manualWorkouts = {};
    if (!Array.isArray(this.state.manualWorkouts[dateKey])) this.state.manualWorkouts[dateKey] = [];
    const mins = Math.max(1, Math.round(Number(minutes || 0)));
    const metsVal = Math.max(1.1, Number(mets || 2.3));
    const weightKg = this.getEffectiveWeightKg();
    const calcKcal =
      activeCalories !== null && activeCalories !== undefined && Number(activeCalories) > 0
        ? Math.round(Number(activeCalories))
        : Math.max(1, Math.round((metsVal - 1.0) * weightKg * (mins / 60) * 1.05));

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const entry = {
      id: `mw_${Date.now()}`,
      time: timeStr,
      title: String(title || 'アクティビティ').trim(),
      minutes: mins,
      mets: metsVal,
      activeCalories: calcKcal,
      countAsExercise: Boolean(countAsExercise)
    };
    this.state.manualWorkouts[dateKey].unshift(entry);
    this.commit();
    return entry;
  }

  deleteManualWorkout(dateKey, workoutId) {
    if (!this.state.manualWorkouts?.[dateKey]) return;
    this.state.manualWorkouts[dateKey] = this.state.manualWorkouts[dateKey].filter((w) => w.id !== workoutId);
    this.commit();
  }

  getManualWorkoutsForDate(dateKey = formatLocalDate()) {
    return this.state.manualWorkouts?.[dateKey] || [];
  }

  getManualWorkoutTotals(dateKey = formatLocalDate()) {
    const list = this.getManualWorkoutsForDate(dateKey);
    return list.reduce(
      (acc, w) => ({
        activeCalories: acc.activeCalories + Number(w.activeCalories || 0),
        exerciseMinutes: acc.exerciseMinutes + (w.countAsExercise ? Number(w.minutes || 0) : 0)
      }),
      { activeCalories: 0, exerciseMinutes: 0 }
    );
  }

  getMealsForDate(dateKey = formatLocalDate()) {
    return this.state.meals?.[dateKey] || [];
  }

  getMealTotals(dateKey = formatLocalDate()) {
    const list = this.getMealsForDate(dateKey);
    return list.reduce(
      (acc, m) => ({
        calories: acc.calories + Number(m.calories || 0),
        protein: acc.protein + Number(m.protein || 0),
        fat: acc.fat + Number(m.fat || 0),
        carbs: acc.carbs + Number(m.carbs || 0)
      }),
      { calories: 0, protein: 0, fat: 0, carbs: 0 }
    );
  }

  appendChatMessage(role, text, actions = null) {
    if (!Array.isArray(this.state.chatHistory)) this.state.chatHistory = [];
    this.state.chatHistory.push({
      role,
      text,
      suggestedQuest: actions?.suggestedQuest || null,
      recordedMeals: actions?.recordedMeals || [],
      recordedMemories: actions?.recordedMemories || [],
      executedLogs: actions?.executedLogs || [],
      timestamp: Date.now()
    });
    if (this.state.chatHistory.length > 80) {
      this.state.chatHistory = this.state.chatHistory.slice(-80);
    }
    this.commit();
  }

  clearChatHistory() {
    this.state.chatHistory = [];
    this.commit();
  }

  truncateChatFrom(index) {
    if (!Array.isArray(this.state.chatHistory)) return;
    if (index >= 0 && index < this.state.chatHistory.length) {
      this.state.chatHistory = this.state.chatHistory.slice(0, index);
      this.commit();
    }
  }

  updateAiProfile(patch) {
    this.state.aiProfile = {
      ...(this.state.aiProfile || {}),
      ...patch
    };
    this.commit();
  }

  addAiMemory(text) {
    const cleaned = (text || '').trim();
    if (!cleaned) return false;
    if (!this.state.aiProfile) this.state.aiProfile = createInitialState().aiProfile;
    if (!Array.isArray(this.state.aiProfile.memories)) this.state.aiProfile.memories = [];
    if (!this.state.aiProfile.memories.includes(cleaned)) {
      this.state.aiProfile.memories.unshift(cleaned);
      if (this.state.aiProfile.memories.length > 40) {
        this.state.aiProfile.memories = this.state.aiProfile.memories.slice(0, 40);
      }
      this.commit();
      return true;
    }
    return false;
  }

  replaceAiMemories(memoryList) {
    if (!Array.isArray(memoryList)) return false;
    if (!this.state.aiProfile) this.state.aiProfile = createInitialState().aiProfile;
    const cleaned = [];
    const seen = new Set();
    for (const item of memoryList) {
      const s = String(item || '').trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      cleaned.push(s);
      if (cleaned.length >= 40) break;
    }
    this.state.aiProfile.memories = cleaned;
    this.state.aiProfile.lastMemorySyncAt = Date.now();
    this.commit();
    return true;
  }

  removeAiMemory(index) {
    if (!Array.isArray(this.state.aiProfile?.memories)) return;
    this.state.aiProfile.memories.splice(index, 1);
    this.commit();
  }

  resetAll() {
    this.state = createInitialState();
    this.commit();
  }

  importState(imported) {
    if (!imported || !imported.player || !Array.isArray(imported.nodes)) {
      throw new Error('無効なバックアップファイルです');
    }
    this.state = { ...createInitialState(), ...imported };
    this.commit();
  }
}

export const store = new RpgStore();
