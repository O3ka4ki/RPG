/**
 * 複数カレンダー → 「家族共有用」自動ミラーリングスクリプト (Google Apps Script)
 * レート制限対策済み（現在以降のみ対象・1回あたり最大25件ずつ安全に同期＋0.35秒ウェイト）
 */

const CONFIG = {
  TARGET_CALENDAR_NAME: '家族共有用',

  SOURCES: [
    { name: '個人用',       maskTitle: null,      copyDetails: true  },
    { name: '大学の時間割', maskTitle: null,      copyDetails: true  },
    { name: '家庭教師',     maskTitle: 'トウコべ', copyDetails: false }
  ],

  // 現在時刻以降 〜 何日先まで同期するか
  DAYS_FUTURE: 30,

  // レート制限回避: 1回の実行で作成・更新・削除する上限件数（残りは次回の15分実行で自動反映）
  MAX_WRITES_PER_RUN: 25,

  // 1件書き込むごとの待機時間(ミリ秒)
  WRITE_SLEEP_MS: 350,

  PRIVATE_KEYWORDS: ['[非公開]', '【非公開】', '[秘密]']
};

function listMyCalendars() {
  const cals = CalendarApp.getAllCalendars();
  Logger.log('=== カレンダー一覧 ===');
  cals.forEach((c) => {
    Logger.log(`- "${c.getName()}" (ID: ${c.getId()})`);
  });
}

function syncToFamilyCalendar() {
  const targetCal = findCalendarByName(CONFIG.TARGET_CALENDAR_NAME);
  if (!targetCal) {
    throw new Error(
      `まとめ先カレンダー「${CONFIG.TARGET_CALENDAR_NAME}」が見つかりません。Googleカレンダーで作成してください。`
    );
  }

  // 現在時刻以降 〜 DAYS_FUTURE 日先までを対象
  const now = new Date();
  const startRange = now;
  const endRange = new Date(now.getFullYear(), now.getMonth(), now.getDate() + CONFIG.DAYS_FUTURE, 23, 59, 59);

  // 1. 元の3カレンダーから対象予定を収集（開始時刻が早い順にソート）
  const desiredList = [];
  const desiredMap = new Map();

  CONFIG.SOURCES.forEach((src) => {
    const srcCal = findCalendarByName(src.name);
    if (!srcCal) {
      Logger.log(`[WARN] カレンダー「${src.name}」が見つかりません（スキップ）`);
      return;
    }

    const events = srcCal.getEvents(startRange, endRange);
    events.forEach((ev) => {
      const rawTitle = ev.getTitle() || '(無題)';
      if (CONFIG.PRIVATE_KEYWORDS.some((kw) => rawTitle.includes(kw))) return;

      const isAllDay = ev.isAllDayEvent();
      const startTime = isAllDay ? ev.getAllDayStartDate() : ev.getStartTime();
      const endTime = isAllDay ? ev.getAllDayEndDate() : ev.getEndTime();
      if (endTime.getTime() < now.getTime()) return;

      const syncKey = `${src.name}::${ev.getId()}::${startTime.getTime()}`;
      const item = {
        syncKey,
        title: src.maskTitle ? src.maskTitle : rawTitle,
        isAllDay,
        startTime,
        endTime,
        location: src.copyDetails ? (ev.getLocation() || '') : '',
        description: src.copyDetails ? (ev.getDescription() || '') : ''
      };
      if (!desiredMap.has(syncKey)) {
        desiredMap.set(syncKey, item);
        desiredList.push(item);
      }
    });
  });

  // 近い予定から優先的に同期されるよう開始時刻順にソート
  desiredList.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());

  // 2. まとめ先カレンダーの既存イベントを取得
  const existingEvents = targetCal.getEvents(startRange, endRange);
  const existingMap = new Map();

  let writeCount = 0;
  let created = 0;
  let updated = 0;
  let deleted = 0;
  let rateLimited = false;

  const canWrite = () => !rateLimited && writeCount < CONFIG.MAX_WRITES_PER_RUN;
  const markWrite = () => {
    writeCount++;
    Utilities.sleep(CONFIG.WRITE_SLEEP_MS);
  };

  existingEvents.forEach((ev) => {
    const key = ev.getTag('syncKey');
    if (key) {
      if (existingMap.has(key)) {
        if (canWrite()) {
          try {
            ev.deleteEvent();
            deleted++;
            markWrite();
          } catch (e) {
            rateLimited = true;
          }
        }
      } else {
        existingMap.set(key, ev);
      }
    }
  });

  // 3. 新規作成 ＆ 変更反映（近い予定から最大 MAX_WRITES_PER_RUN 件ずつ）
  for (let i = 0; i < desiredList.length; i++) {
    if (!canWrite()) break;
    const item = desiredList[i];
    const key = item.syncKey;
    const existing = existingMap.get(key);

    try {
      if (!existing) {
        const newEv = item.isAllDay
          ? targetCal.createAllDayEvent(item.title, item.startTime, item.endTime)
          : targetCal.createEvent(item.title, item.startTime, item.endTime);
        if (item.location) newEv.setLocation(item.location);
        if (item.description) newEv.setDescription(item.description);
        newEv.setTag('syncKey', key);
        created++;
        markWrite();
      } else {
        let changed = false;

        if (existing.isAllDayEvent() !== item.isAllDay) {
          existing.deleteEvent();
          const recreated = item.isAllDay
            ? targetCal.createAllDayEvent(item.title, item.startTime, item.endTime)
            : targetCal.createEvent(item.title, item.startTime, item.endTime);
          if (item.location) recreated.setLocation(item.location);
          if (item.description) recreated.setDescription(item.description);
          recreated.setTag('syncKey', key);
          updated++;
          markWrite();
          continue;
        }

        if (existing.getTitle() !== item.title) {
          existing.setTitle(item.title);
          changed = true;
        }

        if (item.isAllDay) {
          if (
            existing.getAllDayStartDate().getTime() !== item.startTime.getTime() ||
            existing.getAllDayEndDate().getTime() !== item.endTime.getTime()
          ) {
            existing.setAllDayDates(item.startTime, item.endTime);
            changed = true;
          }
        } else {
          if (
            existing.getStartTime().getTime() !== item.startTime.getTime() ||
            existing.getEndTime().getTime() !== item.endTime.getTime()
          ) {
            existing.setTime(item.startTime, item.endTime);
            changed = true;
          }
        }

        if ((existing.getLocation() || '') !== item.location) {
          existing.setLocation(item.location);
          changed = true;
        }
        if ((existing.getDescription() || '') !== item.description) {
          existing.setDescription(item.description);
          changed = true;
        }

        if (changed) {
          updated++;
          markWrite();
        }
      }
    } catch (e) {
      Logger.log(`[PAUSE] レート制限のため一時中断（次回自動で続きから再開します）: ${e.message}`);
      rateLimited = true;
      break;
    }
  }

  // 4. 元カレンダーから消えた予定を共有用からも削除
  if (canWrite()) {
    const entries = Array.from(existingMap.entries());
    for (let i = 0; i < entries.length; i++) {
      if (!canWrite()) break;
      const [key, ev] = entries[i];
      if (!desiredMap.has(key)) {
        try {
          ev.deleteEvent();
          deleted++;
          markWrite();
        } catch (e) {
          rateLimited = true;
          break;
        }
      }
    }
  }

  const remaining = Math.max(0, desiredList.length - existingMap.size - created);
  Logger.log(
    `[SYNC DONE] 追加:${created} / 更新:${updated} / 削除:${deleted}` +
      (remaining > 0 ? ` （残り約${remaining}件は次回の15分自動実行で続きから同期されます）` : ' （全件同期済み）')
  );
}

function findCalendarByName(name) {
  const list = CalendarApp.getCalendarsByName(name);
  return list && list.length > 0 ? list[0] : null;
}
