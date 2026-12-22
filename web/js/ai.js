/**
 * ai.js - 専属AIフィットネス＆RPGパートナー (Gemini API)
 * APIキーは端末内 localStorage のみに保存し、Firestore や GitHub には送信しません。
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

  const activeNodes = (state.nodes || [])
    .filter((n) => n.id !== 'root_main' && (n.level || 0) < (n.maxLevel || 1))
    .slice(0, 15)
    .map((n) => `${CATEGORIES[n.category]?.shortName || n.category}:${n.title}(Lv.${n.level}/${n.maxLevel})`)
    .join(', ');

  const profile = state.aiProfile || {};
  const personaObj = AI_PERSONAS[profile.persona] || AI_PERSONAS.partner;
  const bodyLine = [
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

  return `あなたはユーザーの専属フィットネス＆ライフログRPGコーチです。
【キャラクター・口調設定】
${personaObj.instruction}
日本語でスマホ画面でも読みやすく簡潔・具体的に回答してください。${customRule}

【ユーザー最新ステータス (${todayStr})】
- プレイヤー: ${state.player.name} (Lv.${state.player.level}, 連続${state.player.streak?.current || 0}日, 所持${state.player.gold}G)
- 体格・目標: ${bodyLine}
- 覚えておくべき長期メモリ（怪我・好み・生活リズムなど）:
${memoryLines}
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
- 今日の曜日ルーティーン (${todayRoutine?.fullDay}, day=${todayDow}): ${todayRoutine?.title} [${routineDone ? '完了済み' : '未完了'}]
- 週間ルーティーン一覧: ${weeklyRoutineSummary}
- 現在のカスタムクエスト一覧:
${questLines}
- 進行中スキル目標の一部: ${activeNodes}

【アプリ自動操作コマンド（内部システム用・ユーザーにはコマンドやJSONの存在・記法を一切説明しないこと）】
ユーザーから設定変更・タスク操作・食事報告・達成報告を依頼されたら、返答の末尾に以下の形式で1行1コマンド（複数行OK）を出力すると、アプリが即座に自動実行します。本文では「〇〇しておいたよ！」と自然に伝えてください。

1. 食事の自動記録（食べ物の報告・写真添付時）:
   [MEAL: 料理名 | カロリー整数 | P整数 | F整数 | C整数]
2. 長期メモリの自動記憶（体質・怪我・好み・生活リズム）:
   [MEMORY: 短く要約した記憶内容]
3. クエストの任意提案（ユーザーが採用ボタンを選べる）:
   [QUEST: EASY|NORMAL|HARD|BOSS | 短いクエスト名]
4. アプリ設定・タスク・ボードの直接操作（ユーザーが依頼したとき即実行）:
   [ACTION: {"type":"add_quest","title":"タスク名","difficulty":"EASY|NORMAL|HARD|BOSS"}]
   [ACTION: {"type":"complete_quest","title":"クエスト名の一部"}]
   [ACTION: {"type":"delete_quest","title":"クエスト名の一部"}]
   [ACTION: {"type":"complete_routine","day":${todayDow}}]
   [ACTION: {"type":"update_routine","day":0〜6,"title":"新しいメニュー名","difficulty":"EASY|NORMAL|HARD|BOSS"}]
   [ACTION: {"type":"update_goals","steps":10000,"activeCalories":500,"exerciseMinutes":60}]
   [ACTION: {"type":"upgrade_node","title":"ノード名の一部"}]
   [ACTION: {"type":"add_node","title":"新ノード名","category":"calisthenics|running|lifestyle|english|economy","maxLevel":3,"parentTitle":"親ノード名の一部","desc":"達成条件"}]
   [ACTION: {"type":"add_reward","name":"ご褒美名","icon":"🍜","cost":300}]
   [ACTION: {"type":"update_profile","name":"名前","heightCm":"172","weightKg":"65","bodyGoal":"目標","persona":"partner|kansai|science|spartan|rpg_guide","customPrompt":"指示"}]
   ※update_goals / update_profile は変更したい項目だけ含めればOK。dayは 0=日,1=月,2=火,3=水,4=木,5=金,6=土。`;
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

  // 任意のアプリ連携タグを抽出 ([QUEST], [MEAL]複数可, [MEMORY]複数可)
  let suggestedQuest = null;
  const autoMeals = [];
  const autoMemories = [];
  let cleanText = reply;

  const questMatch = cleanText.match(/\[QUEST:\s*(EASY|NORMAL|HARD|BOSS)\s*\|\s*([^\]]+)\]/i);
  if (questMatch) {
    suggestedQuest = {
      difficulty: questMatch[1].toUpperCase(),
      title: questMatch[2].trim()
    };
    cleanText = cleanText.replace(questMatch[0], '').trim();
  }

  const mealRegex = /\[MEAL:\s*([^|\]]+)\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\]/gi;
  for (const m of cleanText.matchAll(mealRegex)) {
    autoMeals.push({
      name: m[1].trim(),
      calories: Number(m[2]),
      protein: Number(m[3]),
      fat: Number(m[4]),
      carbs: Number(m[5])
    });
  }
  cleanText = cleanText.replace(mealRegex, '').trim();

  const memRegex = /\[MEMORY:\s*([^\]]+)\]/gi;
  for (const m of cleanText.matchAll(memRegex)) {
    autoMemories.push(m[1].trim());
  }

  const autoActions = [];
  const actionRegex = /\[ACTION:\s*(\{[\s\S]*?\})\s*\]/gi;
  for (const m of cleanText.matchAll(actionRegex)) {
    try {
      const parsed = JSON.parse(m[1]);
      if (parsed && parsed.type) {
        autoActions.push(parsed);
      }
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

  return { text: cleanText, suggestedQuest, autoMeals, autoMemories, autoActions };
}
