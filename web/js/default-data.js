/**
 * default-data.js - Real-Life RPG の初期データ定義
 * 昔の5大カテゴリ（カリステニクス・ランニング・生活習慣・英語・経済）＋拡充した生活習慣ツリー
 */

export const WEEKLY_ROUTINES = {
  1: { id: 'routine_1', dayName: '月', fullDay: '月曜日', title: 'プランシェ ＋ 胸トレ', difficulty: 'HARD', xp: 70, gold: 35, icon: '🤸', category: 'calisthenics' },
  2: { id: 'routine_2', dayName: '火', fullDay: '火曜日', title: '懸垂セッション', difficulty: 'NORMAL', xp: 50, gold: 25, icon: '🏋️', category: 'calisthenics' },
  3: { id: 'routine_3', dayName: '水', fullDay: '水曜日', title: '足トレ (Leg Day)', difficulty: 'HARD', xp: 70, gold: 35, icon: '🦵', category: 'calisthenics' },
  4: { id: 'routine_4', dayName: '木', fullDay: '木曜日', title: '逆立ち ＋ 腹筋', difficulty: 'NORMAL', xp: 50, gold: 25, icon: '🤸', category: 'calisthenics' },
  5: { id: 'routine_5', dayName: '金', fullDay: '金曜日', title: '懸垂セッション', difficulty: 'NORMAL', xp: 50, gold: 25, icon: '🏋️', category: 'calisthenics' },
  6: { id: 'routine_6', dayName: '土', fullDay: '土曜日', title: 'ランニング (メインラン)', difficulty: 'BOSS', xp: 120, gold: 60, icon: '🏃', category: 'running' },
  0: { id: 'routine_0', dayName: '日', fullDay: '日曜日', title: 'ストレッチ ＆ コンディショニング', difficulty: 'EASY', xp: 40, gold: 20, icon: '🧘', category: 'lifestyle' }
};

export const CATEGORIES = {
  calisthenics: { name: 'カリステニクス', shortName: '自重技', icon: '', color: '#FF9F0A' },
  running:      { name: 'ランニング',     shortName: 'ラン',   icon: '', color: '#FA114F' },
  lifestyle:    { name: '生活習慣',       shortName: '生活',   icon: '', color: '#92E82A' },
  english:      { name: '英語 (TOEIC)',   shortName: '英語',   icon: '', color: '#00D7FF' },
  economy:      { name: '経済・運用',     shortName: '経済',   icon: '', color: '#BF5AF2' }
};

export const DEFAULT_GOALS = {
  steps: 8000,
  activeCalories: 450,
  exerciseMinutes: 60
};

export const DEFAULT_PFC_RATIO = {
  p: 20,
  f: 25,
  c: 55,
  calorieOffset: 0
};

export const DEFAULT_NODES = [
  // --- CENTER ROOT ---
  { id: 'root_main', title: '人生のデスティニーボード', category: 'calisthenics', icon: '👑', stage: 'START', desc: 'カリステニクス・ランニング・生活習慣・英語・経済の5大属性を極めよう！', level: 1, maxLevel: 1, parentId: null, x: 1500, y: 1500 },

  // ==========================================
  // 1. カリステニクス (西方向)
  // ==========================================
  { id: 'cal_root', title: 'カリステニクス拠点', category: 'calisthenics', icon: '🤸', stage: 'Step 0', desc: '倒立腕立て・プランシェ・マッスルアップ・柔軟性・脚・体幹の拠点！', level: 1, maxLevel: 1, parentId: 'root_main', x: 1291, y: 1432 },

  // マッスルアップ
  { id: 'mu_1', title: 'ハイプルアップ', category: 'calisthenics', icon: '🏋️', stage: 'MU-1', desc: 'Lvl.1: 順手懸垂 8回×3\nLvl.2: 胸タッチ懸垂 5回×3\nLvl.3: みぞおちハイプルアップ 5回×3', level: 0, maxLevel: 3, parentId: 'cal_root', x: 1277, y: 1144 },
  { id: 'mu_2', title: 'ストレートバーディップス', category: 'calisthenics', icon: '➖', stage: 'MU-2', desc: 'Lvl.1: 通常ディップス 10回×3\nLvl.2: ストレートバー 8回×3\nLvl.3: 深いストレートバー 12回×3', level: 0, maxLevel: 3, parentId: 'mu_1', x: 1198, y: 1017 },
  { id: 'mu_3', title: 'トランジション', category: 'calisthenics', icon: '🔄', stage: 'MU-3', desc: 'Lvl.1: ネガティブ5秒 5回×3\nLvl.2: 強バンド補助 5回×3\nLvl.3: 弱バンド補助 5回×3\nLvl.4: ジャンピングMU 5回×3', level: 0, maxLevel: 4, parentId: 'mu_2', x: 1118, y: 889 },
  { id: 'mu_4', title: '自力マッスルアップ', category: 'calisthenics', icon: '⚡', stage: 'MU-4', desc: 'Lvl.1: 初成功(スイング可)\nLvl.2: 2回連続×2\nLvl.3: 3回連続×3達成', level: 0, maxLevel: 3, parentId: 'mu_3', x: 1039, y: 762 },
  { id: 'mu_5', title: 'ストリクトMU', category: 'calisthenics', icon: '👑', stage: 'MASTER', desc: 'Lvl.1: 反動なし1回成功\nLvl.2: 2回連続×2\nLvl.3: 3回連続×3完全マスター', level: 0, maxLevel: 3, parentId: 'mu_4', x: 959, y: 635 },

  // プランシェ
  { id: 'pl_1', title: 'プランシェリーン', category: 'calisthenics', icon: '📐', stage: 'PL-1', desc: 'Lvl.1: 前傾保持 15秒×3\nLvl.2: 深めの前傾 20秒×3\nLvl.3: 限界前傾キープ 30秒×3', level: 0, maxLevel: 3, parentId: 'cal_root', x: 1188, y: 1219 },
  { id: 'pl_2', title: 'タックプランシェ', category: 'calisthenics', icon: '🧘', stage: 'PL-2', desc: 'Lvl.1: タック浮かし 5秒×3\nLvl.2: タック保持 10秒×3', level: 0, maxLevel: 2, parentId: 'pl_1', x: 1076, y: 1119 },
  { id: 'pl_3', title: 'Advタックプランシェ', category: 'calisthenics', icon: '🤸', stage: 'PL-3', desc: 'Lvl.1: 股関節90度 5秒×3\nLvl.2: 8秒×3\nLvl.3: 10秒×3\nLvl.4: 15秒×3', level: 0, maxLevel: 4, parentId: 'pl_2', x: 965, y: 1018 },
  { id: 'pl_4', title: 'ストラドルプランシェ', category: 'calisthenics', icon: '⚡', stage: 'PL-4', desc: 'Lvl.1: 強バンド開脚 10秒×3\nLvl.2: 弱バンド 10秒×3\nLvl.3: 自立開脚 3秒×3\nLvl.4: 5秒×3\nLvl.5: 10秒×3', level: 0, maxLevel: 5, parentId: 'pl_3', x: 853, y: 918 },
  { id: 'pl_5', title: 'フルプランシェ', category: 'calisthenics', icon: '👑', stage: 'MASTER', desc: 'Lvl.1: バンド補助 10秒×3\nLvl.2: 自立 3秒\nLvl.3: 5秒×2\nLvl.4: 8秒×2\nLvl.5: 10秒完全静止', level: 0, maxLevel: 5, parentId: 'pl_4', x: 742, y: 817 },

  // 倒立腕立て伏せ
  { id: 'hspu_1', title: 'パイクプッシュアップ', category: 'calisthenics', icon: '📐', stage: 'HS-1', desc: 'Lvl.1: V字パイク 10回×3\nLvl.2: 足上げパイク 10回×3\nLvl.3: 頭タッチ 15回×3', level: 0, maxLevel: 3, parentId: 'cal_root', x: 1123, y: 1316 },
  { id: 'hspu_2', title: '壁倒立 60秒', category: 'calisthenics', icon: '🧱', stage: 'HS-2', desc: 'Lvl.1: 背中壁倒立 30秒×3\nLvl.2: お腹壁倒立 45秒×3\nLvl.3: お腹壁倒立 60秒×3', level: 0, maxLevel: 3, parentId: 'hspu_1', x: 988, y: 1250 },
  { id: 'hspu_3', title: '壁倒立腕立て', category: 'calisthenics', icon: '🤸', stage: 'HS-3', desc: 'Lvl.1: ネガティブ5秒 5回×3\nLvl.2: クッション付き 5回×3\nLvl.3: フルレンジ 8回×3\nLvl.4: 10回×3', level: 0, maxLevel: 4, parentId: 'hspu_2', x: 853, y: 1184 },
  { id: 'hspu_4', title: 'フリー倒立', category: 'calisthenics', icon: '⚖️', stage: 'HS-4', desc: 'Lvl.1: 自立5秒×3\nLvl.2: 10秒×3\nLvl.3: 安全着地習得\nLvl.4: 20秒×3\nLvl.5: 30秒×3', level: 0, maxLevel: 5, parentId: 'hspu_3', x: 718, y: 1119 },
  { id: 'hspu_5', title: 'フリー倒立腕立て', category: 'calisthenics', icon: '👑', stage: 'MASTER', desc: 'Lvl.1: 自立1回成功\nLvl.2: 2回×2\nLvl.3: 3回×3\nLvl.4: 5回×3\nLvl.5: 8回×3完全マスター', level: 0, maxLevel: 5, parentId: 'hspu_4', x: 583, y: 1053 },

  // 柔軟性
  { id: 'flex_step1', title: '基礎柔軟性', category: 'calisthenics', icon: '🧘', stage: 'FL-1', desc: 'Lvl.1: 全身ストレッチ週4日\nLvl.2: 前屈つま先タッチ\nLvl.3: ローランジ各45秒', level: 0, maxLevel: 3, parentId: 'cal_root', x: 1086, y: 1427 },
  { id: 'flex_step2', title: '可動域拡大', category: 'calisthenics', icon: '🧘', stage: 'FL-2', desc: 'Lvl.1: 前屈第2関節タッチ\nLvl.2: 90/90股関節各10回\nLvl.3: パピーポーズ胸床', level: 0, maxLevel: 3, parentId: 'flex_step1', x: 939, y: 1401 },
  { id: 'flex_step3', title: '高度な柔軟性', category: 'calisthenics', icon: '🧘', stage: 'FL-3', desc: 'Lvl.1: 両手のひら床タッチ\nLvl.2: 開脚前傾両肘床\nLvl.3: ブリッジ肘伸ばし15秒', level: 0, maxLevel: 3, parentId: 'flex_step2', x: 791, y: 1375 },
  { id: 'flex_step4', title: '全身可動域マスター', category: 'calisthenics', icon: '👑', stage: 'MASTER', desc: 'Lvl.1: 開脚おでこ床\nLvl.2: ブリッジ胸開き30秒\nLvl.3〜5: 開脚ベタ付け完全マスター', level: 0, maxLevel: 5, parentId: 'flex_step3', x: 643, y: 1349 },

  // 足トレ
  { id: 'leg_step1', title: 'スクワット＆ランジ', category: 'calisthenics', icon: '🦵', stage: 'LG-1', desc: 'Lvl.1: スクワット15回×2\nLvl.2: ランジ各15回×2\nLvl.3: 連続完遂', level: 0, maxLevel: 3, parentId: 'cal_root', x: 1082, y: 1544 },
  { id: 'leg_step2', title: 'ブルガリアン＆カーフ', category: 'calisthenics', icon: '🦵', stage: 'LG-2', desc: 'Lvl.1: 各10回×2\nLvl.2: 各15回×3\nLvl.3: 片脚カーフ各20回×3', level: 0, maxLevel: 3, parentId: 'leg_step1', x: 933, y: 1560 },
  { id: 'leg_step3', title: 'アシストピストル', category: 'calisthenics', icon: '⚡', stage: 'LG-3', desc: 'Lvl.1: アシスト各5回×3\nLvl.2: ジャンプ15回×3\nLvl.3: 椅子片脚立ち各8回×3', level: 0, maxLevel: 3, parentId: 'leg_step2', x: 784, y: 1575 },
  { id: 'leg_step4', title: 'ピストルスクワット', category: 'calisthenics', icon: '👑', stage: 'MASTER', desc: 'Lvl.1: 1回成功\nLvl.2: 各3回×2\nLvl.3: 各5回×3\nLvl.4: 各8回×3\nLvl.5: 各10回×3', level: 0, maxLevel: 5, parentId: 'leg_step3', x: 635, y: 1591 },

  // 体幹
  { id: 'core_step1', title: 'プランク', category: 'calisthenics', icon: '🧘‍♂️', stage: 'CR-1', desc: 'Lvl.1: 30秒×3\nLvl.2: サイド各45秒×2\nLvl.3: 60秒＋サイド60秒完遂', level: 0, maxLevel: 3, parentId: 'cal_root', x: 1111, y: 1657 },
  { id: 'core_step2', title: 'レッグレイズ', category: 'calisthenics', icon: '🧘‍♂️', stage: 'CR-2', desc: 'Lvl.1: 膝曲げ15回×3\nLvl.2: 伸脚15回×3\nLvl.3: タックホロー30秒×3', level: 0, maxLevel: 3, parentId: 'core_step1', x: 972, y: 1714 },
  { id: 'core_step3', title: 'ハンギングレッグ', category: 'calisthenics', icon: '🤸', stage: 'CR-3', desc: 'Lvl.1: 膝上げ15回×3\nLvl.2: 90度10回×3\nLvl.3: Toe to Bar 8回×3', level: 0, maxLevel: 3, parentId: 'core_step2', x: 832, y: 1770 },
  { id: 'core_step4', title: 'L-Sit (Lシット)', category: 'calisthenics', icon: '👑', stage: 'MASTER', desc: 'Lvl.1: タック10秒×3\nLvl.2: 片脚各10秒×3\nLvl.3: 両脚10秒×3\nLvl.4: 20秒×3\nLvl.5: 30秒×3', level: 0, maxLevel: 5, parentId: 'core_step3', x: 693, y: 1826 },

  // ==========================================
  // 2. ランニング (北方向)
  // ==========================================
  { id: 'run_half', title: 'ハーフマラソン完走', category: 'running', icon: '🏅', stage: 'Step 1', desc: '21.0975kmを持続して走り切る基本スタミナ。ここからフルマラソンへ！', level: 1, maxLevel: 1, parentId: 'root_main', x: 1500, y: 1280 },
  { id: 'run_pace10k', title: '10km Mペース走', category: 'running', icon: '⏱️', stage: 'B-1', desc: '目標レースペースで10kmを持続して走る感覚を掴む。', level: 0, maxLevel: 3, parentId: 'run_half', x: 1500, y: 1080 },
  { id: 'run_bu15k', title: '15km ビルドアップ走', category: 'running', icon: '⚡', stage: 'B-2', desc: '5kmごとにペースを上げ、後半スパートの粘りを養う。', level: 0, maxLevel: 3, parentId: 'run_pace10k', x: 1500, y: 930 },
  { id: 'run_pace20k', title: '20km Mペース持続走', category: 'running', icon: '🎯', stage: 'B-3', desc: '目標ペースで20kmを余裕を持って走り切る。', level: 0, maxLevel: 4, parentId: 'run_bu15k', x: 1500, y: 780 },
  { id: 'run_full', title: 'フルマラソン完走', category: 'running', icon: '👑', stage: 'MASTER', desc: '42.195kmのゴールラインを完走！', level: 0, maxLevel: 5, parentId: 'run_pace20k', x: 1500, y: 630 },

  { id: 'run_25k', title: '25km LSD走', category: 'running', icon: '👟', stage: 'A-1', desc: 'ゆっくりペースで25km持続走。基礎体力と脂肪燃焼脚を作る。', level: 0, maxLevel: 3, parentId: 'run_half', x: 1384, y: 1096 },
  { id: 'run_30k', title: '30kmの壁攻略', category: 'running', icon: '⛰️', stage: 'A-2', desc: 'マラソン最大の難関「30kmの壁」を突破する実戦ロング走。', level: 0, maxLevel: 5, parentId: 'run_25k', x: 1343, y: 952 },
  { id: 'run_35k', title: '35km ロング走', category: 'running', icon: '🔥', stage: 'A-3', desc: '30km以降の疲れに打ち勝ち、ラストまで走力を維持する。', level: 0, maxLevel: 5, parentId: 'run_30k', x: 1302, y: 808 },

  { id: 'run_stretch', title: '股関節＆ハムケア', category: 'running', icon: '🧘', stage: 'C-1', desc: 'ストライドの伸びと怪我防止を徹底。', level: 0, maxLevel: 3, parentId: 'run_half', x: 1616, y: 1096 },
  { id: 'run_core', title: '下半身＆体幹補強', category: 'running', icon: '🏋️', stage: 'C-2', desc: '長距離でもブレないフォームの体幹軸を作る。', level: 0, maxLevel: 3, parentId: 'run_stretch', x: 1657, y: 952 },

  // ==========================================
  // 3. 生活習慣 (東方向 - 活動量連動で拡充！)
  // ==========================================
  { id: 'life_root', title: '生活習慣＆コンディション', category: 'lifestyle', icon: '🏠', stage: 'Step 0', desc: '日々の歩数・睡眠・食事・回復でベースの戦闘力を底上げする。', level: 1, maxLevel: 1, parentId: 'root_main', x: 1709, y: 1432 },
  { id: 'life_walk1', title: '毎日8,000歩の習慣', category: 'lifestyle', icon: '🚶', stage: 'Step 1', desc: 'Lvl.1: 週4日達成\nLvl.2: 週6日達成\nLvl.3: 2週間連続で平均8,000歩超え', level: 0, maxLevel: 3, parentId: 'life_root', x: 1900, y: 1330 },
  { id: 'life_walk2', title: '毎日10,000歩の鉄人', category: 'lifestyle', icon: '🔥', stage: 'Step 2', desc: 'Lvl.1: 1週間平均10,000歩\nLvl.2: 月間30万歩達成\nLvl.3: 3ヶ月継続マスター', level: 0, maxLevel: 3, parentId: 'life_walk1', x: 2070, y: 1260 },
  { id: 'life_sleep1', title: '睡眠リズム安定化', category: 'lifestyle', icon: '😴', stage: 'Sleep-1', desc: 'Lvl.1: 7時間睡眠を週5日\nLvl.2: 就寝・起床時刻のブレ±30分以内\nLvl.3: 1ヶ月安定維持', level: 0, maxLevel: 3, parentId: 'life_root', x: 1920, y: 1455 },
  { id: 'life_nutrition', title: '栄養＆水分ベース', category: 'lifestyle', icon: '🥗', stage: 'Nutr-1', desc: 'Lvl.1: タンパク質意識＋水2L/日\nLvl.2: 間食・深夜食のコントロール\nLvl.3: コンディション最適化マスター', level: 0, maxLevel: 3, parentId: 'life_root', x: 1900, y: 1580 },

  // ==========================================
  // 4. 英語 TOEIC特化 (南東方向)
  // ==========================================
  { id: 'eng_root', title: '英語 (TOEICロードマップ)', category: 'english', icon: '🔤', stage: 'START', desc: '語彙・リスニング・リーディングの3系統を極め、TOEIC 900点超えを達成！', level: 1, maxLevel: 1, parentId: 'root_main', x: 1629, y: 1678 },
  { id: 'toeic_s1', title: 'TOEIC 600点突破', category: 'english', icon: '🎯', stage: 'Score-1', desc: '公式公開/IPテストで600点以上を取得。', level: 0, maxLevel: 1, parentId: 'eng_root', x: 1764, y: 1826 },
  { id: 'toeic_s2', title: 'TOEIC 730点突破', category: 'english', icon: '⚡', stage: 'Score-2', desc: '公式テストで730点以上を取得。', level: 0, maxLevel: 1, parentId: 'toeic_s1', x: 1859, y: 1943 },
  { id: 'toeic_s3', title: 'TOEIC 860点突破', category: 'english', icon: '🔥', stage: 'Score-3', desc: '公式テストで860点以上を取得。', level: 0, maxLevel: 1, parentId: 'toeic_s2', x: 1953, y: 2060 },
  { id: 'toeic_s4', title: 'TOEIC 900点超え', category: 'english', icon: '👑', stage: 'MASTER', desc: '公式認定証で900点以上を獲得！', level: 0, maxLevel: 1, parentId: 'toeic_s3', x: 2048, y: 2176 },

  { id: 'toeic_a1', title: '金フレ 600点レベル', category: 'english', icon: '📖', stage: 'A-1', desc: 'VocabMasterで600点レベル400語の即答率95%以上。', level: 0, maxLevel: 1, parentId: 'eng_root', x: 1691, y: 1874 },
  { id: 'toeic_a2', title: '金フレ 730/860レベル', category: 'english', icon: '📚', stage: 'A-2', desc: '計500語で正解率90%以上を達成。', level: 0, maxLevel: 1, parentId: 'toeic_a1', x: 1759, y: 2008 },
  { id: 'toeic_a3', title: '金フレ完全制覇', category: 'english', icon: '✨', stage: 'A-3', desc: '全1,184語ランダムテストで95%以上正解。', level: 0, maxLevel: 1, parentId: 'toeic_a2', x: 1827, y: 2142 },

  { id: 'toeic_b1', title: 'Part 1 & 2 完全攻略', category: 'english', icon: '🎧', stage: 'B-1', desc: '公式問題集2回分のPart 1 & 2でミス3問以内。', level: 0, maxLevel: 1, parentId: 'eng_root', x: 1826, y: 1764 },
  { id: 'toeic_b2', title: 'Part 3 & 4 シャドーイング', category: 'english', icon: '🗣️', stage: 'B-2', desc: '30分通しのシャドーイングを5トラック分完遂。', level: 0, maxLevel: 1, parentId: 'toeic_b1', x: 1943, y: 1859 },
  { id: 'toeic_b3', title: 'リスニング 420点突破', category: 'english', icon: '🏆', stage: 'B-3', desc: '公式模試でリスニング420点以上を2回連続クリア。', level: 0, maxLevel: 1, parentId: 'toeic_b2', x: 2060, y: 1953 },

  { id: 'toeic_c1', title: 'Part 5 文法秒殺', category: 'english', icon: '⚡', stage: 'C-1', desc: '30問を10分以内・正解率85%以上でクリア。', level: 0, maxLevel: 1, parentId: 'eng_root', x: 1609, y: 1906 },
  { id: 'toeic_c2', title: 'Part 7 速読TA', category: 'english', icon: '⏱️', stage: 'C-2', desc: 'Part 7全54問を55分以内・塗り絵なしで解き切る。', level: 0, maxLevel: 1, parentId: 'toeic_c1', x: 1648, y: 2051 },
  { id: 'toeic_c3', title: 'リーディング 400点突破', category: 'english', icon: '🏆', stage: 'C-3', desc: '公式模試でリーディング380点〜400点以上をクリア。', level: 0, maxLevel: 1, parentId: 'toeic_c2', x: 1686, y: 2195 },

  // ==========================================
  // 5. 経済・アルゴリズム運用 (南西方向)
  // ==========================================
  { id: 'eco_root', title: 'アルゴ運用＆資産形成', category: 'economy', icon: '📈', stage: 'START', desc: '裁量ゼロの規律確立から完全自律FIREを目指すロードマップ。', level: 1, maxLevel: 1, parentId: 'root_main', x: 1371, y: 1678 },
  { id: 'algo_step1', title: '元本防衛フェーズ', category: 'economy', icon: '🛡️', stage: 'Step 1', desc: 'Lvl.1: 裁量介入ゼロ1ヶ月\nLvl.2: 月利0.5%×3ヶ月連続\nLvl.3: 資産163万円到達', level: 0, maxLevel: 3, parentId: 'eco_root', x: 1253, y: 1840 },
  { id: 'algo_step2', title: '月利1.5%フェーズ', category: 'economy', icon: '⚙️', stage: 'Step 2', desc: 'Lvl.1: 検証パイプライン型化\nLvl.2: 実質月利1.2%×3ヶ月\nLvl.3: 資産200万円突破', level: 0, maxLevel: 3, parentId: 'algo_step1', x: 1165, y: 1961 },
  { id: 'algo_step3', title: '月利2.5%高効率運用', category: 'economy', icon: '🚀', stage: 'Step 3', desc: 'Lvl.1: 200万超で月利2.5%初達成\nLvl.2: 6ヶ月安定推移(250万)\nLvl.3: 資産300万円突破', level: 0, maxLevel: 3, parentId: 'algo_step2', x: 1077, y: 2082 },
  { id: 'algo_step4', title: '生活費相殺フェーズ', category: 'economy', icon: '⚡', stage: 'Step 4', desc: 'Lvl.1: 月間運用益6万円突破\nLvl.2: 卒業時資産340万円\nLvl.3: 月利3.0%初達成', level: 0, maxLevel: 3, parentId: 'algo_step3', x: 989, y: 2204 },
  { id: 'algo_step5', title: '完全自律FIREシステム', category: 'economy', icon: '👑', stage: 'MASTER', desc: 'Lvl.1: CF黒字化\nLvl.2: 資産400万＆月利10万\nLvl.3: 資産434万円・完全自律完成', level: 0, maxLevel: 3, parentId: 'algo_step4', x: 900, y: 2325 }
];

export const AI_PERSONAS = {
  partner: {
    label: 'パーソナルトレーナー（標準）',
    instruction: '洗練された信頼できる専属フィットネス＆ライフスタイルコーチとして、データに基づき簡潔かつ実践的なアドバイスをしてください。'
  },
  kansai: {
    label: '関西弁の兄貴コーチ',
    instruction: '明るく面倒見のいい関西弁の兄貴分トレーナーとして、ノリよく背中を押しながら的確なアドバイスをしてください。'
  },
  science: {
    label: 'スポーツ科学コーチ（論理派）',
    instruction: 'スポーツ科学・栄養学・運動生理学に精通した論理的なコーチとして、数値根拠と合理的な優先順位を明確に示してください。'
  },
  spartan: {
    label: 'ストイックコーチ',
    instruction: '妥協のないプロフェッショナルコーチとして、甘えを排しつつ怪我を避けるための的確な指示を出してください。'
  },
  gentle: {
    label: 'やさしい伴走コーチ',
    instruction: '無理のない継続を最優先する穏やかな伴走コーチとして、小さな前進を認めながら負担の少ない提案をしてください。'
  }
};

export function createInitialState() {
  return {
    version: 2,
    player: {
      name: 'Adventurer',
      level: 1,
      xp: 0,
      nextXp: 150,
      gold: 50,
      streak: { current: 0, max: 0, lastDate: '' }
    },
    aiProfile: {
      heightCm: '',
      weightKg: '',
      bodyGoal: 'パフォーマンス向上・引き締め',
      persona: 'partner',
      customPrompt: '',
      memories: []
    },
    goals: { ...DEFAULT_GOALS },
    pfcRatio: { ...DEFAULT_PFC_RATIO },
    weeklyRoutines: JSON.parse(JSON.stringify(WEEKLY_ROUTINES)),
    nodes: JSON.parse(JSON.stringify(DEFAULT_NODES)),
    quests: [
      { id: 'q_1', title: '25km LSD走（またはロングラン）を実施する', difficulty: 'HARD', xp: 120, gold: 60, completed: false },
      { id: 'q_2', title: '補給ジェルを摂りながらの長距離走練習', difficulty: 'NORMAL', xp: 50, gold: 25, completed: false },
      { id: 'q_3', title: '30km走を攻略し「30kmの壁」を突破する', difficulty: 'BOSS', xp: 300, gold: 150, completed: false }
    ],
    routineCompletions: {},
    claimedActivity: {}, // { "YYYY-MM-DD": { xp: number, gold: number, ringsBonus: boolean } }
    meals: {},           // { "YYYY-MM-DD": [ { id, time, name, calories, protein, fat, carbs, comment } ] }
    favoriteMeals: [],   // [ { id, name, calories, protein, fat, carbs } ]
    sleep: {
      activeSession: null, // { bedTime: number, alarmTime: "07:00" }
      logs: {}             // { "YYYY-MM-DD": { bedTime, wakeTime, durationMinutes, alarmTime } }
    },
    weights: {},         // { "YYYY-MM-DD": { date, kg, updatedAt } }
    manualWorkouts: {},  // { "YYYY-MM-DD": [ { id, time, title, minutes, mets, activeCalories, countAsExercise } ] }
    chatHistory: [],     // [ { role: "user"|"model", text, timestamp } ]
    rewards: [
      { id: 'r_1', name: 'お気に入りのカフェで贅沢ドリンク', icon: '☕', cost: 100, usedCount: 0 },
      { id: 'r_2', name: '長距離ラン後の銭湯・水風呂・サウナ', icon: '♨️', cost: 200, usedCount: 0 },
      { id: 'r_3', name: 'エナジージェル詰め合わせ ＆ レースギア', icon: '👟', cost: 600, usedCount: 0 }
    ],
    updatedAt: Date.now()
  };
}
