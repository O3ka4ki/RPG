/**
 * activity.js - Firestore の daily_activity コレクションと連携するモジュール
 *
 * ドキュメント構造:
 * collection: daily_activity
 * docId: "YYYY-MM-DD"
 * fields: {
 *   date: "YYYY-MM-DD",
 *   steps: number,
 *   distanceMeters: number,
 *   activeCaloriesKcal: number,
 *   totalCaloriesKcal: number,
 *   exerciseMinutes: number,
 *   sessions: [{ type, title, durationMinutes, startTime }],
 *   source: "android_health_connect" | "web_test",
 *   updatedAt: number (epoch ms)
 * }
 */

import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';
import { getApps, initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  setDoc,
  onSnapshot,
  query,
  where,
  orderBy
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

const CACHE_KEY = 'rpg_daily_activity_cache_v1';

export function formatLocalDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLastNDates(n = 7) {
  const result = [];
  const today = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    result.push(formatLocalDate(d));
  }
  return result;
}

export function buildDemoActivities() {
  const dates = getLastNDates(7);
  const sampleSteps = [6240, 9120, 4850, 11340, 7680, 14210, 8420];
  const map = {};
  dates.forEach((date, idx) => {
    const steps = sampleSteps[idx] ?? 5000;
    const isToday = idx === dates.length - 1;
    map[date] = {
      date,
      steps,
      distanceMeters: Math.round(steps * 0.72),
      activeCaloriesKcal: Math.round(steps * 0.042),
      totalCaloriesKcal: 1650 + Math.round(steps * 0.042),
      exerciseMinutes: isToday ? 28 : (idx === 5 ? 55 : 0),
      sessions: isToday
        ? [
            {
              type: 'walking',
              title: 'ウォーキング（デモ）',
              durationMinutes: 28,
              startTime: `${date}T08:15:00+09:00`
            }
          ]
        : [],
      source: 'demo_data',
      updatedAt: Date.now()
    };
  });
  return map;
}

class ActivityService {
  constructor() {
    this.db = null;
    this.unsubscribe = null;
    this.mode = 'idle'; // 'online' | 'demo' | 'error'
  }

  init() {
    if (!isFirebaseConfigured()) {
      this.mode = 'demo';
      return false;
    }
    if (!this.db) {
      const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
      this.db = getFirestore(app);
    }
    this.mode = 'online';
    return true;
  }

  loadCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  saveCache(activityMap) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(activityMap));
    } catch {}
  }

  subscribeRecentDays(days, onUpdate, onError) {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }

    if (!this.init()) {
      onUpdate(buildDemoActivities(), 'demo');
      return;
    }

    const dates = getLastNDates(days);
    const startDate = dates[0];
    const colRef = collection(this.db, 'daily_activity');
    const q = query(colRef, where('date', '>=', startDate), orderBy('date', 'asc'));

    this.unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const map = {};
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const key = data.date || docSnap.id;
          map[key] = {
            date: key,
            steps: Number(data.steps || 0),
            distanceMeters: Number(data.distanceMeters || 0),
            activeCaloriesKcal: Number(data.activeCaloriesKcal || 0),
            totalCaloriesKcal: Number(data.totalCaloriesKcal || 0),
            exerciseMinutes: Number(data.exerciseMinutes || 0),
            sessions: Array.isArray(data.sessions) ? data.sessions : [],
            source: data.source || 'firestore',
            updatedAt: Number(data.updatedAt || 0)
          };
        });
        this.saveCache(map);
        onUpdate(map, 'online');
      },
      (err) => {
        console.error('[ActivityService] snapshot error:', err);
        const cached = this.loadCache();
        if (Object.keys(cached).length > 0) {
          onUpdate(cached, 'error', err);
        }
        if (onError) onError(err);
      }
    );
  }

  async fetchOnce(days = 7) {
    if (!this.init()) {
      return { data: buildDemoActivities(), mode: 'demo' };
    }
    const dates = getLastNDates(days);
    const colRef = collection(this.db, 'daily_activity');
    const q = query(colRef, where('date', '>=', dates[0]), orderBy('date', 'asc'));
    const snap = await getDocs(q);
    const map = {};
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const key = data.date || docSnap.id;
      map[key] = data;
    });
    this.saveCache(map);
    return { data: map, mode: 'online' };
  }

  async writeTestToday() {
    if (!this.init()) {
      throw new Error('Firebase が未設定です。web/js/firebase-config.js を設定してください。');
    }
    const today = formatLocalDate();
    const randomSteps = 4200 + Math.floor(Math.random() * 5500);
    const payload = {
      date: today,
      steps: randomSteps,
      distanceMeters: Math.round(randomSteps * 0.73),
      activeCaloriesKcal: Math.round(randomSteps * 0.045),
      totalCaloriesKcal: 1650 + Math.round(randomSteps * 0.045),
      exerciseMinutes: 22,
      sessions: [
        {
          type: 'walking',
          title: 'テストウォーキング',
          durationMinutes: 22,
          startTime: new Date().toISOString()
        }
      ],
      source: 'web_test',
      updatedAt: Date.now()
    };
    await setDoc(doc(this.db, 'daily_activity', today), payload, { merge: true });
    return payload;
  }
}

export const activityService = new ActivityService();
