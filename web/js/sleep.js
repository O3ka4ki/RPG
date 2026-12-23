/**
 * sleep.js - Web Audio API 目覚ましアラーム ＆ Wake Lock（省電力ナイト時計モード）
 */

class SleepAlarmController {
  constructor() {
    this.audioCtx = null;
    this.alarmInterval = null;
    this.checkTimer = null;
    this.wakeLock = null;
    this.isRinging = false;
    this.triggeredMinuteKey = '';
    this.onRingCallback = null;
  }

  ensureAudioCtx() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) this.audioCtx = new Ctx();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  /**
   * Apple風の心地よいチャイム和音を1回鳴らす
   */
  playChimeOnce() {
    const ctx = this.ensureAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.12);
      gain.gain.setValueAtTime(0.001, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.22, now + i * 0.12 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.12);
      osc.stop(now + i * 0.12 + 0.7);
    });
    if (navigator.vibrate) {
      try { navigator.vibrate([250, 120, 250]); } catch {}
    }
  }

  startRinging() {
    if (this.isRinging) return;
    this.isRinging = true;
    this.playChimeOnce();
    this.alarmInterval = setInterval(() => {
      if (this.isRinging) this.playChimeOnce();
    }, 2400);
    if (this.onRingCallback) this.onRingCallback(true);
  }

  stopRinging() {
    this.isRinging = false;
    if (this.alarmInterval) {
      clearInterval(this.alarmInterval);
      this.alarmInterval = null;
    }
    if (this.onRingCallback) this.onRingCallback(false);
  }

  async acquireWakeLock() {
    if ('wakeLock' in navigator && !this.wakeLock) {
      try {
        this.wakeLock = await navigator.wakeLock.request('screen');
        this.wakeLock.addEventListener('release', () => {
          this.wakeLock = null;
        });
      } catch {}
    }
  }

  async releaseWakeLock() {
    if (this.wakeLock) {
      try { await this.wakeLock.release(); } catch {}
      this.wakeLock = null;
    }
  }

  startMonitoring(getActiveSession) {
    if (this.checkTimer) clearInterval(this.checkTimer);
    this.checkTimer = setInterval(() => {
      const session = getActiveSession();
      if (!session || !session.alarmTime) return;
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const currentHHMM = `${hh}:${mm}`;
      const minuteKey = `${now.toDateString()}_${currentHHMM}`;
      if (currentHHMM === session.alarmTime && this.triggeredMinuteKey !== minuteKey) {
        this.triggeredMinuteKey = minuteKey;
        this.startRinging();
      }
    }, 5000);
  }
}

export const sleepAlarm = new SleepAlarmController();
