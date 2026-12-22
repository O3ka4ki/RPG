/**
 * ai.js - 専属AIフィットネス＆RPGパートナー (Gemini API)
 * APIキーは端末内 localStorage のみに保存し、Firestore や GitHub には送信しません。
 */
import { CATEGORIES, WEEKLY_ROUTINES } from './default-data.js';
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
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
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
export function buildUserContext(state, activityMap) {
  const todayStr = formatLocalDate();
  const todayAct = activityMap[todayStr] || {};
  const dates = getLastNDates(7);
  const weekLines = dates.map((d) => {
    const a = activityMap[d] || {};
    return `  - ${d}: ${Math.round(a.steps || 0)}歩 / ${(Number(a.distanceMeters || 0) / 1000).toFixed(1)}km / アクティブ${Math.round(a.activeCaloriesKcal || 0)}kcal / 総消費${Math.round(a.totalCaloriesKcal || 0)}kcal / 運動${Math.round(a.exerciseMinutes || 0)}分`;
  });

  const meals = state.meals?.[todayStr] || [];
  const mealTotal = meals.reduce(
    (acc, m) => ({
      cal: acc.cal + (m.calories || 0),
      p: acc.p + (m.protein || 0),
      f: acc.f + (m.fat || 0),
      c: acc.c + (m.carbs || 0)
    }),
    { cal: 0, p: 0, f: 0, c: 0 }
  );
  const mealLines = meals.length
    ? meals.map((m) => `  - ${m.time} ${m.name}: ${m.calories}kcal (P${m.protein}g F${m.fat}g C${m.carbs}g)`).join('\n')
    : '  - まだ記録なし';

  const todayDow = new Date().getDay();
  const todayRoutine = WEEKLY_ROUTINES[todayDow];
  const routineDone = Boolean(state.routineCompletions?.[`${todayStr}_day_${todayDow}`]);

  const activeNodes = (state.nodes || [])
    .filter((n) => n.id !== 'root_main' && (n.level || 0) < (n.maxLevel || 1))
    .slice(0, 12)
    .map((n) => `${CATEGORIES[n.category]?.shortName || n.category}:${n.title}(Lv.${n.level}/${n.maxLevel})`)
    .join(', ');

  return `あなたはユーザーの専属フィットネス＆ライフログRPGコーチです。
日本語でフレンドリーかつ簡潔・具体的にアドバイスしてください（長文になりすぎないようスマホで読みやすく箇条書きや太字を活用）。

【ユーザー最新ステータス (${todayStr})】
- プレイヤー: ${state.player.name} (Lv.${state.player.level}, 連続${state.player.streak?.current || 0}日, 所持${state.player.gold}G)
- 今日の動き (Health Connect):
  歩数: ${Math.round(todayAct.steps || 0)}歩 (目標 ${state.goals.steps}歩)
  移動距離: ${(Number(todayAct.distanceMeters || 0) / 1000).toFixed(2)}km
  アクティブ消費: ${Math.round(todayAct.activeCaloriesKcal || 0)}kcal (目標 ${state.goals.activeCalories}kcal)
  総消費カロリー: ${Math.round(todayAct.totalCaloriesKcal || 0)}kcal
  運動時間: ${Math.round(todayAct.exerciseMinutes || 0)}分 (目標 ${state.goals.exerciseMinutes}分)
- 過去7日間の推移:
${weekLines.join('\n')}
- 今日の食事合計: ${mealTotal.cal}kcal (P:${mealTotal.p}g / F:${mealTotal.f}g / C:${mealTotal.c}g)
  カロリー収支(摂取 - 総消費): ${mealTotal.cal - Math.round(todayAct.totalCaloriesKcal || 0)}kcal
- 今日の食事明細:
${mealLines}
- 今日の曜日ルーティーン (${todayRoutine?.fullDay}): ${todayRoutine?.title} [${routineDone ? '完了済み' : '未完了'}]
- 週間トレーニング構成: 月(プランシェ+胸), 火(懸垂), 水(足トレ), 木(逆立ち+腹筋), 金(懸垂), 土(ラン), 日(ストレッチ/予備)
- 進行中スキル目標の一部: ${activeNodes}

【出力ルール】
- ユーザーの実際の歩数・消費カロリー・食事・疲労感を踏まえて、現実的で前向きな提案をする。
- もし今日取り組むと良さそうな具体的なミニ行動があれば、返答の末尾に1行だけ次の形式で提案してよい（任意）:
  [QUEST: EASY|NORMAL|HARD | 短いクエスト名]`;
}

async function callGemini(body) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('Gemini API キーが未設定です。上の設定欄にキーを保存してください。');
  }
  const model = getGeminiModel();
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
    throw new Error(`Gemini API エラー: ${detail}`);
  }

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
  if (!text) {
    throw new Error('AIからの応答が空でした。もう一度お試しください。');
  }
  return text;
}

/**
 * 食事写真を解析して料理名・推定カロリー・PFC・一言コメントを返す
 */
export async function analyzeMealPhoto(file, note, state, activityMap) {
  const { base64, mimeType, previewUrl } = await resizeImageToBase64(file, 1024);
  const context = buildUserContext(state, activityMap);

  const prompt = `この食事の写真を分析し、一般的な1人前サイズを基準に栄養素を推定してください。
ユーザー補足メモ: ${note || 'なし'}

必ず以下のJSONオブジェクトのみを返してください（マークダウンのコードブロック記号は不要）:
{
  "name": "料理名（日本語・簡潔に）",
  "calories": 数値(kcal・整数),
  "protein": 数値(g・整数),
  "fat": 数値(g・整数),
  "carbs": 数値(g・整数),
  "comment": "ユーザーの今日の消費カロリーやトレーニング予定を踏まえた一言アドバイス（60文字以内）"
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

/**
 * 専属AIコーチとの会話（テキスト＋任意の添付画像）
 */
export async function sendCoachChat(userMessage, imageFile, state, activityMap) {
  const context = buildUserContext(state, activityMap);

  // 直近の会話履歴をコンテキストに含める
  const recent = (state.chatHistory || []).slice(-10).map((m) => ({
    role: m.role === 'model' ? 'model' : 'user',
    parts: [{ text: m.text }]
  }));

  const userParts = [{ text: userMessage || 'この写真についてアドバイスください' }];
  if (imageFile) {
    const { base64, mimeType } = await resizeImageToBase64(imageFile, 1024);
    userParts.push({ inlineData: { mimeType, data: base64 } });
  }

  const reply = await callGemini({
    systemInstruction: { parts: [{ text: context }] },
    contents: [...recent, { role: 'user', parts: userParts }],
    generationConfig: { temperature: 0.7 }
  });

  // 任意の [QUEST: DIFF | タイトル] タグを抽出
  let suggestedQuest = null;
  let cleanText = reply;
  const match = reply.match(/\[QUEST:\s*(EASY|NORMAL|HARD|BOSS)\s*\|\s*([^\]]+)\]/i);
  if (match) {
    suggestedQuest = {
      difficulty: match[1].toUpperCase(),
      title: match[2].trim()
    };
    cleanText = reply.replace(match[0], '').trim();
  }

  return { text: cleanText, suggestedQuest };
}
