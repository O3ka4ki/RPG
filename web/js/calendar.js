/**
 * calendar.js - Google カレンダー双方向連携（読み取り・書き込み・削除）
 * Firebase Authentication (GoogleAuthProvider) + Google Calendar API v3
 */
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';
import { getApps, initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';

const TOKEN_KEY = 'rpg_gcal_access_token_v1';
const TOKEN_EXP_KEY = 'rpg_gcal_token_exp_v1';
const EVENTS_CACHE_KEY = 'rpg_gcal_events_cache_v1';

class CalendarService {
  constructor() {
    this.auth = null;
    this.user = null;
    this.events = this.loadCachedEvents();
    this.listeners = new Set();
  }

  init() {
    if (!isFirebaseConfigured()) return false;
    if (!this.auth) {
      const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
      this.auth = getAuth(app);
      onAuthStateChanged(this.auth, (u) => {
        this.user = u;
        this.notify();
      });
    }
    return true;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    this.listeners.forEach((fn) => fn(this.events, this.getStatus()));
  }

  getToken() {
    const token = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';
    const exp = Number(sessionStorage.getItem(TOKEN_EXP_KEY) || localStorage.getItem(TOKEN_EXP_KEY) || 0);
    if (!token || (exp && Date.now() > exp)) return '';
    return token;
  }

  saveToken(token) {
    const exp = Date.now() + 50 * 60 * 1000; // 約50分有効
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
      sessionStorage.setItem(TOKEN_EXP_KEY, String(exp));
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(TOKEN_EXP_KEY, String(exp));
    } catch {}
  }

  clearToken() {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_EXP_KEY);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_EXP_KEY);
  }

  loadCachedEvents() {
    try {
      const raw = localStorage.getItem(EVENTS_CACHE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  saveCachedEvents(list) {
    this.events = list;
    try {
      localStorage.setItem(EVENTS_CACHE_KEY, JSON.stringify(list));
    } catch {}
    this.notify();
  }

  getStatus() {
    const hasToken = Boolean(this.getToken());
    return {
      connected: hasToken,
      email: this.user?.email || '',
      hasCache: this.events.length > 0
    };
  }

  /**
   * Google アカウントでサインインしてカレンダー読み書き権限を取得
   * （Googleアカウントでパスキー有効なら顔認証/指紋認証でそのまま認証可能）
   */
  async connect() {
    if (!this.init()) {
      throw new Error('Firebase が未設定です。');
    }
    const provider = new GoogleAuthProvider();
    provider.addScope('https://www.googleapis.com/auth/calendar');
    provider.setCustomParameters({ prompt: 'consent' });

    const result = await signInWithPopup(this.auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken;
    if (!token) {
      throw new Error('Googleカレンダーのアクセストークン取得に失敗しました。');
    }
    this.user = result.user;
    this.saveToken(token);
    await this.fetchUpcomingEvents(7);
    return this.events;
  }

  async disconnect() {
    this.clearToken();
    this.saveCachedEvents([]);
    if (this.auth) {
      try { await signOut(this.auth); } catch {}
    }
    this.user = null;
    this.notify();
  }

  async ensureToken() {
    const token = this.getToken();
    if (!token) {
      throw new Error('Googleカレンダーの接続が必要です。「連携」ボタンからGoogleログインしてください。');
    }
    return token;
  }

  /**
   * 今日〜指定日数先までの「すべてのカレンダー」の予定をまとめて取得
   */
  async fetchUpcomingEvents(days = 7) {
    const token = await this.ensureToken();
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + days);

    // 1. カレンダー一覧を取得（サブカレンダーも含める）
    const listRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (listRes.status === 401) {
      this.clearToken();
      this.notify();
      throw new Error('Googleカレンダーの認証期限が切れました。設定から再接続してください。');
    }
    if (!listRes.ok) {
      const txt = await listRes.text();
      throw new Error(`Calendar一覧取得エラー (HTTP ${listRes.status}): ${txt.slice(0, 120)}`);
    }
    const listData = await listRes.json();
    const EXCLUDED_CALENDAR_NAMES = ['家族共有用'];
    const calendars = (listData.items || []).filter((c) => {
      if (c.deleted) return false;
      if (String(c.id || '').includes('#holiday@group.v.calendar.google.com')) return false;
      const name = String(c.summaryOverride || c.summary || '').trim();
      if (EXCLUDED_CALENDAR_NAMES.some((ex) => name === ex || name.includes(ex))) return false;
      return true;
    });

    const params = new URLSearchParams({
      timeMin: start.toISOString(),
      timeMax: end.toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '40'
    });

    // 2. 各カレンダーの予定を並列取得して統合
    const allLists = await Promise.all(
      calendars.map(async (cal) => {
        try {
          const res = await fetch(
            `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${params}`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (!res.ok) return [];
          const data = await res.json();
          const calName = cal.primary ? 'メイン' : cal.summary || '';
          return (data.items || []).map((ev) => ({
            id: ev.id,
            calendarId: cal.id,
            calendarName: calName,
            summary: ev.summary || '(タイトルなし)',
            start: ev.start?.dateTime || ev.start?.date || '',
            end: ev.end?.dateTime || ev.end?.date || '',
            allDay: Boolean(ev.start?.date && !ev.start?.dateTime),
            description: ev.description || '',
            htmlLink: ev.htmlLink || ''
          }));
        } catch {
          return [];
        }
      })
    );

    const merged = allLists
      .flat()
      .sort((a, b) => String(a.start).localeCompare(String(b.start)));

    this.saveCachedEvents(merged);
    return merged;
  }

  /**
   * Googleカレンダーへ新規予定を直接書き込み
   */
  async createEvent({ summary, start, end, description = '' }) {
    const token = await this.ensureToken();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Tokyo';
    const body = {
      summary: String(summary || 'トレーニング').trim(),
      description: String(description || ''),
      start: { dateTime: start, timeZone: tz },
      end: { dateTime: end, timeZone: tz }
    };

    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (res.status === 401) {
      this.clearToken();
      this.notify();
      throw new Error('Googleカレンダーの認証期限が切れました。再接続してください。');
    }
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`予定作成エラー (HTTP ${res.status}): ${txt.slice(0, 120)}`);
    }

    const created = await res.json();
    await this.fetchUpcomingEvents(7).catch(() => {});
    return created;
  }

  /**
   * Googleカレンダーの予定をタイトル部分一致で削除
   */
  async deleteEventByTitle(queryTitle) {
    const token = await this.ensureToken();
    const q = String(queryTitle || '').trim().toLowerCase();
    if (!q) return null;
    const target = this.events.find((e) => e.summary.toLowerCase().includes(q));
    if (!target) return null;

    const res = await fetch(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(target.id)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      }
    );
    if (!res.ok && res.status !== 204) {
      throw new Error(`予定削除エラー (HTTP ${res.status})`);
    }
    await this.fetchUpcomingEvents(7).catch(() => {});
    return target;
  }

  getTodayEvents() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const todayPrefix = `${y}-${m}-${d}`;
    return this.events.filter((ev) => String(ev.start || '').startsWith(todayPrefix));
  }
}

export const calendarService = new CalendarService();
