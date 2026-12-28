/**
 * ai.js - 専属AIフィットネス＆RPGパートナー (Gemini API)
 * - 複数画像同時送信対応
 * - 会話履歴の正確な文脈維持（user/model交互正規化）
 * - 食事自動記録・クエスト・ルーティーン・目標・ボード・プロフィール操作対応
 */
import { AI_PERSONAS, CATEGORIES, WEEKLY_ROUTINES } from './default-data.js';
import { formatLocalDate } from './store.js';
import { getLastNDates } from './activity.js';

const KEY_STORAGE = 'rpg_gemini_api_key_v1';
const MODEL_STORAGE = 'rpg_gemini_model_v1';
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const LEGACY_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.5-pro']);

export function getGeminiApiKey() {
  return (localStorage.getItem(KEY_STORAGE) || '').trim();
}

export function setGeminiApiKey(key) {
  const cleaned = (key || '').trim();
  if (cleaned) localStorage.setItem(KEY_STORAGE, cleaned);
  else localStorage.removeItem(KEY_STORAGE);
}

export function getGeminiModel() {
  const saved = (localStorage.getItem(MODEL_STORAGE) || '').trim();
  if (!saved || LEGACY_MODELS.has(saved)) {
    localStorage.setItem(MODEL_STORAGE, DEFAULT_MODEL);
    return DEFAULT_MODEL;
  }
  return saved;
}

export function setGeminiModel(model) {
  localStorage.setItem(MODEL_STORAGE, (model || DEFAULT_MODEL).trim());
}

/**
 * スマホのカメラ画像を長辺1024pxの軽量JPEG Base64へ変換
 */
export function resizeImageToBase64(file, maxDim = 1024) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('画像のデコードに失敗しました'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        const base64 = dataUrl.split(',')[1];
        resolve({ base64, mimeType: 'image/jpeg', previewUrl: dataUrl });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * 現在のRPGステータス・過去7日間の動き・今日の食事をシステムコンテキスト化
 */
export function buildUserContext(state, activityMap, calendarEvents = []) {
  const now = new Date();
  const todayStr = formatLocalDate(now);
  const yestDate = new Date(now);
  yestDate.setDate(now.getDate() - 1);
  const yesterdayStr = formatLocalDate(yestDate);
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const weekdayNames = ['日', '月', '火', '水', '木', '金', '土'];
  const nowLocalStr = `${todayStr} (${weekdayNames[now.getDay()]}) ${nowHHMM} (JST +09:00)`;
  const nowMs = now.getTime();
  const todayAct = activityMap[todayStr] || {};
  const dates = getLastNDates(7);
  const weekLines = dates.map((d) => {
    const a = activityMap[d] || {};
    return `  - ${d}: ${Math.round(a.steps || 0)}歩 / ${(Number(a.distanceMeters || 0) / 1000).toFixed(1)}km / アクティブ${Math.round(a.activeCaloriesKcal || 0)}kcal / 総消費${Math.round(a.totalCaloriesKcal || 0)}kcal / 運動${Math.round(a.exerciseMinutes || 0)}分`;
  });

  const meals = state.meals?.[todayStr] || [];
  const yestMeals = state.meals?.[yesterdayStr] || [];
  const mealTotal = meals.reduce(
    (acc, m) => ({
      cal: acc.cal + (m.calories || 0),
      p: acc.p + (m.protein || 0),
      f: acc.f + (m.fat || 0),
      c: acc.c + (m.carbs || 0)
    }),
    { cal: 0, p: 0, f: 0, c: 0 }
  );
  const manualList = state.manualWorkouts?.[todayStr] || [];
  const yestManualList = state.manualWorkouts?.[yesterdayStr] || [];
  const manualActiveKcal = manualList.reduce((s, w) => s + Number(w.activeCalories || 0), 0);
  const manualExMin = manualList.reduce((s, w) => s + (w.countAsExercise ? Number(w.minutes || 0) : 0), 0);
  const effectiveActiveKcal = Math.round(Number(todayAct.activeCaloriesKcal || 0)) + manualActiveKcal;
  const effectiveTotalKcal = Math.round(Number(todayAct.totalCaloriesKcal || 0)) + manualActiveKcal;
  const effectiveExMin = Math.round(Number(todayAct.exerciseMinutes || 0)) + manualExMin;
  const manualWorkoutLines = manualList.length
    ? manualList.map((w) => `  - [id:${w.id}] ${w.title} (${w.minutes}分 / ${w.mets} METs / +${w.activeCalories}kcal)`).join('\n')
    : '  - なし';
  const yestManualWorkoutLines = yestManualList.length
    ? yestManualList.map((w) => `  - [id:${w.id}] ${w.title} (${w.minutes}分 / ${w.mets} METs / +${w.activeCalories}kcal)`).join('\n')
    : '  - なし';

  const mealLines = meals.length
    ? meals.map((m) => `  - [id:${m.id}] ${m.time} ${m.name}: ${m.calories}kcal (P${m.protein}g F${m.fat}g C${m.carbs}g)`).join('\n')
    : '  - まだ記録なし';
  const yestMealLines = yestMeals.length
    ? yestMeals.map((m) => `  - [id:${m.id}] ${m.time} ${m.name}: ${m.calories}kcal (P${m.protein}g F${m.fat}g C${m.carbs}g)`).join('\n')
    : '  - 記録なし';

  const favMeals = state.favoriteMeals || [];
  const favMealLines = favMeals.length
    ? favMeals.map((f) => `  - ${f.name}: ${f.calories}kcal (P${f.protein}g F${f.fat}g C${f.carbs}g)`).join('\n')
    : '  - まだ登録なし';

  const calLines =
    Array.isArray(calendarEvents) && calendarEvents.length
      ? calendarEvents
          .slice(0, 30)
          .map((ev) => {
            const tag = ev.calendarName ? `[${ev.calendarName}] ` : '';
            if (ev.allDay) {
              const rel = ev.start < todayStr ? '[終了済み]' : ev.start === todayStr ? '[今日・終日]' : '[これから]';
              return `  - ${rel} ${ev.start} ${tag}${ev.summary}`;
            }
            const startMs = ev.start ? new Date(ev.start).getTime() : NaN;
            const endMs = ev.end ? new Date(ev.end).getTime() : startMs;
            let rel = '[これから]';
            if (!Number.isNaN(endMs) && endMs <= nowMs) rel = '[終了済み]';
            else if (!Number.isNaN(startMs) && startMs <= nowMs && nowMs < endMs) rel = '[進行中]';
            const s = ev.start ? ev.start.slice(0, 16).replace('T', ' ') : '';
            const e = ev.end ? ev.end.slice(11, 16) : '';
            return `  - ${rel} ${s}〜${e} ${tag}${ev.summary}`;
          })
          .join('\n')
      : '  - 未連携または予定なし';

  const todayDow = new Date().getDay();
  const routines = state.weeklyRoutines || WEEKLY_ROUTINES;
  const todayRoutine = routines[todayDow] || WEEKLY_ROUTINES[todayDow];
  const routineDone = Boolean(state.routineCompletions?.[`${todayStr}_day_${todayDow}`]);
  const weeklyRoutineSummary = [1, 2, 3, 4, 5, 6, 0]
    .map((d) => {
      const r = routines[d] || WEEKLY_ROUTINES[d];
      return `${r.dayName}(day=${d}):${r.title}[${r.difficulty}]`;
    })
    .join(' / ');

  const questLines = (state.quests || []).length
    ? state.quests.map((q) => `  - [${q.difficulty}] ${q.title}`).join('\n')
    : '  - なし';

  const sleepLogs = state.sleep?.logs || {};
  const todaySleep = sleepLogs[todayStr];
  const sleepSummary = todaySleep
    ? `${Math.floor(todaySleep.durationMinutes / 60)}時間${todaySleep.durationMinutes % 60}分`
    : '未記録';

  const weightEntries = Object.values(state.weights || {})
    .filter((w) => w && w.date && Number(w.kg) > 0)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const thisYm = todayStr.slice(0, 7);
  const thisMonthWeights = weightEntries.filter((w) => String(w.date).startsWith(thisYm)).map((w) => Number(w.kg));
  const monthAvgKg = thisMonthWeights.length
    ? (thisMonthWeights.reduce((a, b) => a + b, 0) / thisMonthWeights.length).toFixed(1)
    : null;
  const weightSummary = weightEntries.length
    ? `最新 ${weightEntries[0].kg}kg (${weightEntries[0].date})${monthAvgKg ? ` / 今月平均 ${monthAvgKg}kg (${thisMonthWeights.length}回)` : ''}`
    : '未記録';

  const activeNodes = (state.nodes || [])
    .filter((n) => n.id !== 'root_main' && (n.level || 0) < (n.maxLevel || 1))
    .slice(0, 15)
    .map((n) => `${CATEGORIES[n.category]?.shortName || n.category}:${n.title}(Lv.${n.level}/${n.maxLevel})`)
    .join(', ');

  const profile = state.aiProfile || {};
  const pfcRatio = state.pfcRatio || { p: 20, f: 25, c: 55, calorieOffset: 0 };
  const ratioP = Number(pfcRatio.p) || 20;
  const ratioF = Number(pfcRatio.f) || 25;
  const ratioC = Number(pfcRatio.c) || (100 - ratioP - ratioF);
  const calOffset = Number(pfcRatio.calorieOffset || 0);
  const weightKg = Number(profile.weightKg || 0);
  const baseBurnKcal = effectiveTotalKcal > 0 ? effectiveTotalKcal : (weightKg > 0 ? Math.round(weightKg * 30) : 2000);
  const targetIntakeKcal = Math.max(1000, baseBurnKcal + calOffset);
  const targetP = Math.max(1, Math.round((targetIntakeKcal * (ratioP / 100)) / 4));
  const targetF = Math.max(1, Math.round((targetIntakeKcal * (ratioF / 100)) / 9));
  const targetC = Math.max(1, Math.round((targetIntakeKcal * (ratioC / 100)) / 4));
  const remKcal = targetIntakeKcal - mealTotal.cal;
  const remP = targetP - mealTotal.p;
  const remF = targetF - mealTotal.f;
  const remC = targetC - mealTotal.c;
  const offsetLabel = calOffset === 0 ? '維持(±0)' : (calOffset < 0 ? `減量(${calOffset}kcal)` : `増量(+${calOffset}kcal)`);

  const personaObj = AI_PERSONAS[profile.persona] || AI_PERSONAS.partner;
  const bodyLine =
    [
      profile.heightCm ? `身長${profile.heightCm}cm` : null,
      profile.weightKg ? `体重${profile.weightKg}kg` : null,
      profile.bodyGoal ? `目標:${profile.bodyGoal}` : null
    ]
      .filter(Boolean)
      .join(' / ') || '未設定';
  const memoryLines =
    Array.isArray(profile.memories) && profile.memories.length
      ? profile.memories.map((m) => `  - ${m}`).join('\n')
      : '  - まだ登録なし';
  const customRule = profile.customPrompt ? `\n【ユーザーからのカスタム指示（最優先で従う）】\n${profile.customPrompt}` : '';

  return `あなたはユーザーの専属フィットネス＆ライフスタイルコーチです。
【キャラクター・口調設定】
${personaObj.instruction}
これまでの会話の流れを自然に汲み取り、スマホ画面でも読みやすく日本語で簡潔・具体的に回答してください。絵文字は使わず、クリーンで見やすい文章にしてください。${customRule}

【時間・スケジュール認識ルール】
- 現在の正確なローカル時刻は「${nowLocalStr}」です。
- 会話の中で現在時刻をいちいち読み上げたり報告する必要はありません（聞かれたときだけ答える）。
- 必ず現在時刻を基準に、[終了済み]・[進行中]・[これから] の予定を正確に区別してから提案してください。[終了済み]の予定をこれからの予定のように扱ってはいけません。

【ユーザー最新データ (${nowLocalStr})】
- ユーザー名: ${state.player.name} (連続活動 ${state.player.streak?.current || 0}日)
- 体格・目標: ${bodyLine}
- 覚えておくべき長期メモリ（怪我・好み・生活リズムなど）:
${memoryLines}
- 今日の動き (Health Connect ＋ 手動補正合算済み):
  歩数: ${Math.round(todayAct.steps || 0)}歩 (目標 ${state.goals.steps}歩)
  移動距離: ${(Number(todayAct.distanceMeters || 0) / 1000).toFixed(2)}km
  アクティブ消費: ${effectiveActiveKcal}kcal (目標 ${state.goals.activeCalories}kcal / うち手動補正 ${manualActiveKcal}kcal)
  総消費カロリー: ${effectiveTotalKcal}kcal
  運動時間: ${effectiveExMin}分 (目標 ${state.goals.exerciseMinutes}分)
- 今日の手動活動補正（バイト・筋トレ等）:
${manualWorkoutLines}
- 過去7日間の推移:
${weekLines.join('\n')}
- 今日の食事合計: ${mealTotal.cal}kcal (P:${mealTotal.p}g / F:${mealTotal.f}g / C:${mealTotal.c}g)
  カロリー収支(摂取 - 総消費): ${mealTotal.cal - effectiveTotalKcal}kcal
- ユーザー設定のPFC・カロリー目標: 比率 P${ratioP}% / F${ratioF}% / C${ratioC}% ・ 目標モード: ${offsetLabel}
  今日の目標摂取: ${targetIntakeKcal}kcal (P:${targetP}g / F:${targetF}g / C:${targetC}g)
  今日の残り目安: カロリー ${remKcal >= 0 ? `あと${remKcal}kcal` : `${Math.abs(remKcal)}kcal超過`} / P ${remP >= 0 ? `あと${remP}g` : `${Math.abs(remP)}g超過`} / F ${remF >= 0 ? `あと${remF}g` : `${Math.abs(remF)}g超過`} / C ${remC >= 0 ? `あと${remC}g` : `${Math.abs(remC)}g超過`}
  ※食事提案の際は必ずこの目標比率と残りP/F/Cグラム数を踏まえ、不足栄養素を埋めつつC・Fが100%を超えないメニューを提案すること。
- 今日の食事明細 (${todayStr}):
${mealLines}
- 昨日の食事明細 (${yesterdayStr}):
${yestMealLines}
- 昨日の手動活動補正 (${yesterdayStr}):
${yestManualWorkoutLines}
- 昨夜の睡眠時間: ${sleepSummary}
- 体重推移: ${weightSummary}
- 登録済み「My定番メニュー」（一致する食事報告があればこの正確な数値をそのまま使うこと）:
${favMealLines}
- 今日の曜日ルーティーン (${todayRoutine?.fullDay}, day=${todayDow}): ${todayRoutine?.title} [${routineDone ? '完了済み' : '未完了'}]
- 週間ルーティーン一覧: ${weeklyRoutineSummary}
- Googleカレンダー予定（今日〜7日先 / 現在時刻基準で分類済み）:
${calLines}
- 現在のタスク一覧:
${questLines}
- 進行中の目標ロードマップ: ${activeNodes}

【食事の栄養成分・高精度計算ルール】
- 写真に「栄養成分表示ラベル」が写っている場合は、推測せず記載されているエネルギー・たんぱく質・脂質・炭水化物の数値を正確にそのまま読み取ること（100gあたり表記の場合は内容量から換算する）。
- 「My定番メニュー」に登録されている食事の場合は、登録済みの正確な数値をそのまま使うこと。
- 写真や料理名から推定する場合は、食材ごとにグラム数（例: 白米200g、鶏むね皮なし150g、調理油小さじ1など）を見積もり、日本食品標準成分表ベースで計算して合算すること。本文には推定の前提（例: 「白米200g・鶏もも150g想定で計算しました。量や部位が違えば教えてください」）を1行添えること。

【アプリ自動操作コマンド（最重要・絶対厳守）】
※ユーザーにはコマンドやJSONの存在・記法を一切説明しないこと。
※数値は単位なしの整数のみ（例: 500）。
※【最重要ルール1：一発自動登録】ユーザーが「〜食べた」「〜飲んだ」「〜した（バイト・筋トレ・ラン・体重・睡眠など）」と報告したら、確認質問を挟まず即座に推定・計算し、**必ず返答の末尾に [ACTION: {...}] コマンドを出力すること**。[ACTION: {...}] を出さずに本文だけで「記録しました」「追加しとくね」と書くことは絶対禁止（コマンドがないとアプリに一切保存されない！）。
※【最重要ルール2：前日・過去日の指定】ユーザーが「昨日」「昨日の夜」「一昨日」「12/26」など今日以外の日付について報告した場合は、**必ず "date":"YYYY-MM-DD" をコマンドに含めること**（今日=${todayStr}、昨日=${yesterdayStr}）。省略時は今日(${todayStr})に記録される。
※【重複禁止】すでに上の「今日／昨日の食事明細・手動活動補正」に記録済みのものを、単なるお礼や別話題のターンで再出力しないこと。

1. 新規の食事記録（「〜食べた」「〜飲んだ」・写真報告があったら必ず一発出力。複数品目なら複数行出してOK）:
   [ACTION: {"type":"add_meal","date":"${todayStr}","name":"料理名","calories":500,"protein":30,"fat":15,"carbs":60}]
2. 記録済み食事の補足・修正・差し替え（量や具材を補足された場合は既存idを上書き）:
   [ACTION: {"type":"update_meal","date":"${todayStr}","id":"m_123456","name":"修正後の料理名","calories":420,"protein":32,"fat":8,"carbs":52}]
3. 記録済み食事の削除:
   [ACTION: {"type":"delete_meal","date":"${todayStr}","id":"m_123456"}]
4. My定番メニューへの登録:
   [ACTION: {"type":"save_favorite_meal","name":"定番名","calories":500,"protein":30,"fat":15,"carbs":60}]
5. 長期メモリの自動記憶（体質・怪我・好み・生活リズム）:
   [MEMORY: 短く要約した記憶内容]
6. タスクの任意提案（ユーザーが採用ボタンを選べる）:
   [QUEST: EASY|NORMAL|HARD | 短いタスク名]
7. タスク・設定・ロードマップ・活動・体重・睡眠・カレンダーの直接操作（報告や依頼があったら即出力）:
   [ACTION: {"type":"add_quest","title":"タスク名","difficulty":"EASY|NORMAL|HARD"}]
   [ACTION: {"type":"complete_quest","title":"タスク名の一部"}]
   [ACTION: {"type":"delete_quest","title":"タスク名の一部"}]
   [ACTION: {"type":"complete_routine","day":${todayDow}}]
   [ACTION: {"type":"update_routine","day":0,"title":"新しいメニュー名","difficulty":"NORMAL"}]
   [ACTION: {"type":"update_goals","steps":10000,"activeCalories":500,"exerciseMinutes":60}]
   [ACTION: {"type":"update_pfc_goal","p":30,"f":20,"c":50,"calorieOffset":-300}]
   [ACTION: {"type":"upgrade_node","title":"目標ノード名の一部"}]
   [ACTION: {"type":"add_node","title":"新目標名","category":"calisthenics|running|lifestyle|english|economy","maxLevel":3,"parentTitle":"親ノード名の一部","desc":"達成条件"}]
   [ACTION: {"type":"update_profile","name":"名前","heightCm":"172","weightKg":"65","bodyGoal":"目標","persona":"partner|kansai|science|spartan|gentle","customPrompt":"指示"}]
   [ACTION: {"type":"log_weight","date":"${todayStr}","kg":65.2}]
   [ACTION: {"type":"log_sleep","date":"${todayStr}","bedTime":"23:30","wakeTime":"07:00"}]
   [ACTION: {"type":"add_manual_workout","date":"${todayStr}","title":"はま寿司バイト","minutes":300,"mets":2.3,"countAsExercise":false}]
   [ACTION: {"type":"delete_manual_workout","date":"${todayStr}","id":"mw_123456"}]
   ※はま寿司のバイトは必ず mets: 2.3, countAsExercise: false で記録すること（アプリ側が最新体重から (METs-1.0)×体重×時間×1.05 で自動計算して指定日の消費カロリーに加算する）。筋トレやラン等スマホ未携帯の運動は適切なMETsと countAsExercise: true で記録する。
   [ACTION: {"type":"add_calendar_event","summary":"予定タイトル","start":"${todayStr}T08:00:00+09:00","end":"${todayStr}T08:45:00+09:00","description":"メモ"}]
   [ACTION: {"type":"delete_calendar_event","title":"削除する予定タイトルの一部"}]
   ※dayは 0=日,1=月,2=火,3=水,4=木,5=金,6=土。カレンダー日時は必ず +09:00 付きのISO8601形式にすること。`;
}

const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'];

async function callGeminiOnce(model, apiKey, body) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      detail = errJson.error?.message || detail;
    } catch {}
    const err = new Error(`Gemini API エラー: ${detail}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
  if (!text) {
    throw new Error('AIからの応答が空でした。もう一度お試しください。');
  }
  return text;
}

async function callGemini(body) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Gemini API キーが未設定です。設定からキーを保存してください。');
  }
  const primary = getGeminiModel();
  const candidates = [primary, ...FALLBACK_MODELS.filter((m) => m !== primary)];

  let lastErr = null;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    // 各モデル最大2回（503/429の一時的混雑時は1.2秒待ってリトライ）
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await callGeminiOnce(model, apiKey, body);
      } catch (err) {
        lastErr = err;
        const retryable = err.status === 503 || err.status === 429 || String(err.message || '').includes('high demand');
        if (!retryable) throw err;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
    }
  }
  throw lastErr || new Error('Gemini API が混雑しています。数秒後にもう一度お試しください。');
}

/**
 * 食事写真を解析して料理名・推定カロリー・PFC・一言コメントを返す（食事シート専用）
 */
export async function analyzeMealPhoto(file, note, state, activityMap) {
  const { base64, mimeType, previewUrl } = await resizeImageToBase64(file, 1024);
  const context = buildUserContext(state, activityMap);

  const prompt = `この写真を分析し、栄養素を高精度に算出してください。
- 栄養成分表示ラベルが写っている場合は、推測せず記載の数値をそのまま正確に読み取ってください（100gあたり表記は内容量から換算）。
- 料理写真の場合は、食材ごとにグラム数を推定し、日本食品標準成分表ベースで計算して合算してください。
ユーザー補足メモ: ${note || 'なし'}

必ず以下のJSONオブジェクトのみを返してください（マークダウンのコードブロック記号は不要）:
{
  "name": "料理名（日本語・簡潔に）",
  "calories": 数値(kcal・整数),
  "protein": 数値(g・整数),
  "fat": 数値(g・整数),
  "carbs": 数値(g・整数),
  "comment": "推定の前提（例: 白米200g想定）や成分表読取結果＋一言アドバイス（70文字以内）"
}`;

  const rawText = await callGemini({
    systemInstruction: { parts: [{ text: context }] },
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: base64 } }
        ]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.3
    }
  });

  let parsed;
  try {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('栄養素のJSON解析に失敗しました。もう一度お試しください。');
  }

  return {
    name: String(parsed.name || '食事'),
    calories: Math.max(0, Math.round(Number(parsed.calories || 0))),
    protein: Math.max(0, Math.round(Number(parsed.protein || 0))),
    fat: Math.max(0, Math.round(Number(parsed.fat || 0))),
    carbs: Math.max(0, Math.round(Number(parsed.carbs || 0))),
    comment: String(parsed.comment || ''),
    previewUrl
  };
}

function parseNum(str) {
  const m = String(str || '').match(/[\d.]+/);
  return m ? Math.round(Number(m[0])) : 0;
}

/**
 * 履歴を Gemini API 向けに user / model 交互へ正規化（直近20ターン）
 */
function buildNormalizedHistory(historyList) {
  const normalized = [];
  for (const item of (historyList || []).slice(-20)) {
    const role = item.role === 'model' ? 'model' : 'user';
    const text = String(item.text || '').trim();
    if (!text) continue;
    if (normalized.length > 0 && normalized[normalized.length - 1].role === role) {
      normalized[normalized.length - 1].parts[0].text += `\n${text}`;
    } else {
      normalized.push({ role, parts: [{ text }] });
    }
  }
  // 先頭が model なら削る
  while (normalized.length > 0 && normalized[0].role === 'model') {
    normalized.shift();
  }
  // 末尾が user のままだと今回の user と連続するので避ける
  while (normalized.length > 0 && normalized[normalized.length - 1].role === 'user') {
    normalized.pop();
  }
  return normalized;
}

/**
 * 専属AIコーチとの会話（テキスト＋複数枚の添付画像対応）
 * @param {string} userMessage
 * @param {File[]} imageFiles
 * @param {object} state
 * @param {object} activityMap
 * @param {Array} priorHistory - 今回送信する「直前まで」の会話履歴
 */
export async function sendCoachChat(userMessage, imageFiles, state, activityMap, priorHistory = [], calendarEvents = []) {
  const context = buildUserContext(state, activityMap, calendarEvents);
  const historyContents = buildNormalizedHistory(priorHistory);

  const files = Array.isArray(imageFiles) ? imageFiles : imageFiles ? [imageFiles] : [];
  const defaultPhotoText =
    files.length > 1
      ? `これら${files.length}枚の写真を確認して、食事であれば記録＆アドバイスしてください。`
      : 'この写真を確認して、食事であれば記録＆アドバイスしてください。';

  const userParts = [{ text: userMessage || defaultPhotoText }];
  for (const file of files.slice(0, 5)) {
    const { base64, mimeType } = await resizeImageToBase64(file, 1024);
    userParts.push({ inlineData: { mimeType, data: base64 } });
  }

  const reply = await callGemini({
    systemInstruction: { parts: [{ text: context }] },
    contents: [...historyContents, { role: 'user', parts: userParts }],
    generationConfig: { temperature: 0.7 }
  });

  // アプリ連携タグを抽出 ([QUEST], [MEAL]複数可, [MEMORY]複数可, [ACTION]複数可)
  let suggestedQuest = null;
  const autoMeals = [];
  const autoMemories = [];
  const autoActions = [];
  let cleanText = reply;

  const questMatch = cleanText.match(/\[QUEST:\s*(EASY|NORMAL|HARD|BOSS)\s*[|｜]\s*([^\]]+)\]/i);
  if (questMatch) {
    suggestedQuest = {
      difficulty: questMatch[1].toUpperCase(),
      title: questMatch[2].trim()
    };
    cleanText = cleanText.replace(questMatch[0], '');
  }

  // [MEAL: 料理名 | 500 | 30 | 15 | 60] (単位や全角｜混入にも強い)
  const mealRegex = /\[MEAL:\s*([^|｜\]]+)[|｜]([^|｜\]]+)[|｜]([^|｜\]]+)[|｜]([^|｜\]]+)[|｜]([^\]]+)\]/gi;
  for (const m of cleanText.matchAll(mealRegex)) {
    autoMeals.push({
      name: m[1].trim(),
      calories: parseNum(m[2]),
      protein: parseNum(m[3]),
      fat: parseNum(m[4]),
      carbs: parseNum(m[5])
    });
  }

  const memRegex = /\[MEMORY:\s*([^\]]+)\]/gi;
  for (const m of cleanText.matchAll(memRegex)) {
    autoMemories.push(m[1].trim());
  }

  const safeParseActionJson = (rawJson) => {
    const cleaned = String(rawJson || '')
      .replace(/[“”]/g, '"')
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/:\s*(\d+(?:\.\d+)?)\s*(?:kcal|g|分|時間|kg|歩|%|METs)/gi, ': $1')
      .trim();
    return JSON.parse(cleaned);
  };

  const pushParsedAction = (parsed) => {
    if (!parsed || !parsed.type) return;
    if (parsed.type === 'add_meal') {
      autoMeals.push({
        date: parsed.date || null,
        name: String(parsed.name || '食事').trim(),
        calories: parseNum(parsed.calories),
        protein: parseNum(parsed.protein),
        fat: parseNum(parsed.fat),
        carbs: parseNum(parsed.carbs)
      });
    } else {
      autoActions.push(parsed);
    }
  };

  const actionRegex = /\[ACTION\s*[:：]\s*(\{[\s\S]*?\})\s*\]/gi;
  for (const m of cleanText.matchAll(actionRegex)) {
    try {
      pushParsedAction(safeParseActionJson(m[1]));
    } catch (e) {
      console.warn('[AI] Failed to parse ACTION JSON:', m[1], e);
    }
  }

  cleanText = cleanText
    .replace(mealRegex, '')
    .replace(memRegex, '')
    .replace(actionRegex, '')
    .replace(/```\s*```/g, '')
    .replace(/`\s*`/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // 自動救済フォールバック: AIが「記録しました・追加しました・加算しました」等と返したのに
  // [ACTION:] を出力し忘れた場合、JSONモードで確実にアクションを抽出して取りこぼしを防ぐ
  const claimsRecorded = /(記録|追加|登録|加算|更新|保存|修正)(しました|しておき|しとく|したよ|済み|完了)/.test(cleanText);
  const userLooksLikeLog =
    files.length > 0 ||
    /(食べた|食べました|飲んだ|飲みました|食った|バイト|シフト|筋トレ|走った|ラン|トレーニング|懸垂|倒立|体重|kg|寝た|睡眠|記録して|追加して|入れて)/.test(
      userMessage || ''
    );

  if (autoMeals.length === 0 && autoActions.length === 0 && (claimsRecorded || userLooksLikeLog)) {
    try {
      const now = new Date();
      const todayStr = formatLocalDate(now);
      const yDate = new Date(now);
      yDate.setDate(now.getDate() - 1);
      const yesterdayStr = formatLocalDate(yDate);
      const extractPrompt = `以下のユーザー発言とAI返答から、アプリに実際に保存すべき操作だけを JSON で抽出してください。
今日=${todayStr}、昨日=${yesterdayStr}。ユーザーが「昨日」「前日」等と言っていれば必ず date に "${yesterdayStr}" を指定すること（指定なければ "${todayStr}"）。
保存すべき新規の食事・運動・体重・睡眠・設定変更が何もない場合（雑談や相談だけの場合）は {"actions": []} を返してください。

使えるtype:
- {"type":"add_meal","date":"YYYY-MM-DD","name":"料理名","calories":500,"protein":30,"fat":15,"carbs":60}
- {"type":"add_manual_workout","date":"YYYY-MM-DD","title":"はま寿司バイト","minutes":300,"mets":2.3,"countAsExercise":false}
- {"type":"log_weight","date":"YYYY-MM-DD","kg":65.2}
- {"type":"log_sleep","date":"YYYY-MM-DD","bedTime":"23:30","wakeTime":"07:00"}

【ユーザー発言】
${userMessage || '(写真添付)'}

【AI返答】
${cleanText}`;

      const rawExtract = await callGemini({
        contents: [{ role: 'user', parts: [{ text: extractPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      });
      const jm = String(rawExtract || '').match(/\{[\s\S]*\}/);
      if (jm) {
        const obj = JSON.parse(jm[0]);
        if (Array.isArray(obj.actions)) {
          obj.actions.forEach(pushParsedAction);
        }
      }
    } catch (e) {
      console.warn('[AI] Fallback action extraction skipped:', e);
    }
  }

  return { text: cleanText, suggestedQuest, autoMeals, autoMemories, autoActions };
}

/**
 * バックグラウンド記憶の棚（Auto Memory Shelf）:
 * 既存の長期メモリと最近の会話ログから「今後も覚えておくべき重要な事実・好み・方針」だけを
 * 抽出し、重複統合・最新化したスリムな配列（最大35件）を返す。
 */
export async function distillMemoriesFromChat(existingMemories = [], chatMessages = []) {
  if (!getGeminiApiKey()) return null;
  const recent = (chatMessages || []).filter((m) => m && m.text).slice(-30);
  if (!recent.length) return null;

  const existingBlock = existingMemories.length
    ? existingMemories.map((m, i) => `${i + 1}. ${m}`).join('\n')
    : '（まだなし）';

  const chatBlock = recent
    .map((m) => `${m.role === 'user' ? 'ユーザー' : 'AI'}: ${String(m.text).slice(0, 300)}`)
    .join('\n');

  const prompt = `あなたはユーザーの専属AIコーチの「長期記憶マネージャ（記憶の棚）」です。
以下の「既存の記憶の棚」と「最近の会話ログ」を読み、今後もずっと覚えておくべき重要な情報だけを厳選・整理して、最新の「記憶の棚」を JSON 配列で返してください。

【棚に残す・新しく追加すべき情報】
- 体質、怪我、痛み、アレルギー、体調の傾向
- 食の好み、嫌いな食材、よくある食事パターン・自炊習慣
- バイト・仕事・学校などの生活リズムや曜日パターン（例: はま寿司バイトの立ち仕事など）
- 運動の目標、得意・苦手な種目、持っている器具・環境
- 会話の中で決めた大事な方針・マイルール・パーソナルな背景や約束

【棚に入れてはいけない（捨てるべき）情報】
- 挨拶、お礼、相槌などの雑談
- その日限りの単発の食事報告や歩数報告（例: 「今日ラーメン食べた」など一時的な出来事）
- 古くなって上書きされた情報（新しい情報に統合して古い方は消す）

【出力ルール】
- 重複する内容は1つに統合し、各項目は日本語で簡潔（15〜40文字程度）にまとめる。
- 最大35項目以内。
- 既存の記憶のうち、まだ有効なものは勝手に消さずに残すこと。
- 出力は必ず JSON オブジェクト {"memories": ["項目1", "項目2", ...]} のみ。説明文は不要。

【既存の記憶の棚】
${existingBlock}

【最近の会話ログ】
${chatBlock}`;

  const raw = await callGemini({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json'
    }
  });

  const jsonMatch = String(raw || '').match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  const parsed = JSON.parse(jsonMatch[0]);
  if (!parsed || !Array.isArray(parsed.memories)) return null;

  const cleaned = parsed.memories
    .map((x) => String(x || '').trim())
    .filter((x) => x.length >= 2 && x.length <= 120)
    .slice(0, 35);

  if (existingMemories.length > 0 && cleaned.length === 0) return null;
  return cleaned;
}
