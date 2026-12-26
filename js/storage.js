/**
 * localStorage 永続化モジュール
 * - 通常演習の時系列ログ（直近100問による合格判定用）
 * - 問題ごとの演習記録（全500問の進捗把握用）
 * - 間隔反復（忘却曲線）の要復習キュー（1日後→3日後→3回連続正解で卒業）
 * - テーマ設定・出題数設定
 */

const HISTORY_KEY = "it_passport_study_history_v1";
const THEME_KEY = "it_passport_theme_v1";
const SESSION_COUNT_KEY = "it_passport_session_count_v1";
const MAX_NORMAL_LOG_LENGTH = 500;

/**
 * ローカルタイムゾーンの日付キー "YYYY-MM-DD" を返す
 * @param {Date} [date]
 */
export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * "YYYY-MM-DD" に指定日数を加算した日付キーを返す
 * @param {string} dateKey
 * @param {number} days
 */
export function addDaysToDateKey(dateKey, days) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return getLocalDateKey(dt);
}

/**
 * 初期の学習履歴オブジェクトを生成（version 2）
 */
export function createEmptyHistory() {
  return {
    version: 2,
    records: {},
    normalLog: [], // [{ qid, cat, ok, ts }] 通常演習のみ時系列保存
    reviewQueue: {}, // { [qid]: { streak: 0|1|2, nextReviewDate: "YYYY-MM-DD", lastReviewedAt: ISO } }
    graduatedCount: 0,
    totalAttempts: 0,
    totalCorrect: 0,
    updatedAt: null
  };
}

/**
 * 旧バージョン（v1）データを v2 形式へ安全に移行する
 */
function migrateHistory(parsed, todayKey = getLocalDateKey()) {
  const records = parsed.records && typeof parsed.records === "object" ? parsed.records : {};
  let normalLog = Array.isArray(parsed.normalLog) ? parsed.normalLog : null;
  let reviewQueue =
    parsed.reviewQueue && typeof parsed.reviewQueue === "object" ? parsed.reviewQueue : null;

  // v1 からの移行：normalLog がない場合は records から時系列を復元（カテゴリは呼び出し時に補完可能）
  if (!normalLog) {
    normalLog = Object.entries(records)
      .filter(([, rec]) => rec && rec.lastResult)
      .sort((a, b) => String(a[1].lastAnsweredAt || "").localeCompare(String(b[1].lastAnsweredAt || "")))
      .map(([qid, rec]) => ({
        qid,
        cat: rec.category || null,
        ok: rec.lastResult === "correct",
        ts: rec.lastAnsweredAt || new Date().toISOString()
      }))
      .slice(-MAX_NORMAL_LOG_LENGTH);
  }

  // v1 からの移行：reviewQueue がない場合は直近不正解だった問題を streak: 0 で登録
  if (!reviewQueue) {
    reviewQueue = {};
    for (const [qid, rec] of Object.entries(records)) {
      if (rec && rec.lastResult === "wrong") {
        reviewQueue[qid] = {
          streak: 0,
          nextReviewDate: todayKey,
          lastReviewedAt: rec.lastAnsweredAt || new Date().toISOString()
        };
      }
    }
  }

  return {
    version: 2,
    records,
    normalLog,
    reviewQueue,
    graduatedCount: Number.isFinite(parsed.graduatedCount) ? parsed.graduatedCount : 0,
    totalAttempts: Number.isFinite(parsed.totalAttempts) ? parsed.totalAttempts : 0,
    totalCorrect: Number.isFinite(parsed.totalCorrect) ? parsed.totalCorrect : 0,
    updatedAt: parsed.updatedAt || null
  };
}

/**
 * 学習履歴を読み込む
 */
export function loadHistory(todayKey = getLocalDateKey()) {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return createEmptyHistory();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return createEmptyHistory();
    }
    return migrateHistory(parsed, todayKey);
  } catch {
    return createEmptyHistory();
  }
}

/**
 * 学習履歴を保存する
 */
export function saveHistory(history) {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    return true;
  } catch {
    return false;
  }
}

/**
 * 1問分の回答結果を記録し、更新後の履歴と復習ステータス遷移情報を返す。
 *
 * @param {object} history 現在の履歴
 * @param {object} question 問題オブジェクト ({ id, category })
 * @param {boolean} isCorrect 正解かどうか
 * @param {object} [options]
 * @param {boolean} [options.isReviewMode=false] 復習モードかどうか
 * @param {string} [options.todayKey] ローカル日付キー（テスト用に注入可能）
 * @param {string} [options.nowIso] ISOタイムスタンプ（テスト用に注入可能）
 * @returns {{ history: object, reviewOutcome: object|null }}
 */
export function recordAnswer(history, question, isCorrect, options = {}) {
  const {
    isReviewMode = false,
    todayKey = getLocalDateKey(),
    nowIso = new Date().toISOString()
  } = options;

  const qid = typeof question === "string" ? question : question.id;
  const category = typeof question === "string" ? null : question.category;

  const prevRecord = history.records[qid] || {
    attempts: 0,
    correct: 0,
    lastResult: null,
    lastAnsweredAt: null
  };

  const nextRecords = {
    ...history.records,
    [qid]: {
      attempts: prevRecord.attempts + 1,
      correct: prevRecord.correct + (isCorrect ? 1 : 0),
      lastResult: isCorrect ? "correct" : "wrong",
      lastAnsweredAt: nowIso,
      category: category || prevRecord.category || null
    }
  };

  // 通常演習のみ、合格判定用の時系列ログ（normalLog）へ追記する
  let nextNormalLog = history.normalLog || [];
  if (!isReviewMode) {
    nextNormalLog = [
      ...nextNormalLog,
      {
        qid,
        cat: category,
        ok: Boolean(isCorrect),
        ts: nowIso
      }
    ].slice(-MAX_NORMAL_LOG_LENGTH);
  }

  // 間隔反復（忘却曲線）復習キューの更新
  const nextReviewQueue = { ...(history.reviewQueue || {}) };
  let nextGraduatedCount = history.graduatedCount || 0;
  let reviewOutcome = null;

  if (!isCorrect) {
    // 通常演習・復習モード問わず、間違えた場合は streak=0 で即時要復習（最初からやり直し）
    const wasInReview = Boolean(nextReviewQueue[qid]);
    nextReviewQueue[qid] = {
      streak: 0,
      nextReviewDate: todayKey,
      lastReviewedAt: nowIso
    };
    reviewOutcome = {
      type: wasInReview && isReviewMode ? "reset" : "queued",
      streak: 0,
      nextReviewDate: todayKey,
      waitDays: 0
    };
  } else if (isReviewMode) {
    // 復習モードで正解した場合：連続正解数に応じて間隔を空け、3回連続正解で卒業
    const currentItem = nextReviewQueue[qid] || { streak: 0, nextReviewDate: todayKey };
    const newStreak = (currentItem.streak || 0) + 1;

    if (newStreak === 1) {
      const nextDate = addDaysToDateKey(todayKey, 1);
      nextReviewQueue[qid] = {
        streak: 1,
        nextReviewDate: nextDate,
        lastReviewedAt: nowIso
      };
      reviewOutcome = {
        type: "advanced",
        streak: 1,
        nextReviewDate: nextDate,
        waitDays: 1
      };
    } else if (newStreak === 2) {
      const nextDate = addDaysToDateKey(todayKey, 3);
      nextReviewQueue[qid] = {
        streak: 2,
        nextReviewDate: nextDate,
        lastReviewedAt: nowIso
      };
      reviewOutcome = {
        type: "advanced",
        streak: 2,
        nextReviewDate: nextDate,
        waitDays: 3
      };
    } else {
      // 3回目正解：克服済み（卒業）として要復習リストから除外
      delete nextReviewQueue[qid];
      nextGraduatedCount += 1;
      reviewOutcome = {
        type: "graduated",
        streak: 3,
        nextReviewDate: null,
        waitDays: null
      };
    }
  }

  const nextHistory = {
    version: 2,
    records: nextRecords,
    normalLog: nextNormalLog,
    reviewQueue: nextReviewQueue,
    graduatedCount: nextGraduatedCount,
    totalAttempts: (history.totalAttempts || 0) + 1,
    totalCorrect: (history.totalCorrect || 0) + (isCorrect ? 1 : 0),
    updatedAt: nowIso
  };

  saveHistory(nextHistory);
  return { history: nextHistory, reviewOutcome };
}

/**
 * 学習履歴をすべてリセットする
 */
export function resetHistory() {
  const empty = createEmptyHistory();
  try {
    window.localStorage.removeItem(HISTORY_KEY);
  } catch {
    // ストレージアクセス不可時もメモリ上は初期化
  }
  return empty;
}

/**
 * テーマ設定（"light" | "dark" | null）を読み込む
 */
export function loadThemePreference() {
  try {
    const val = window.localStorage.getItem(THEME_KEY);
    return val === "dark" || val === "light" ? val : null;
  } catch {
    return null;
  }
}

/**
 * テーマ設定を保存する
 */
export function saveThemePreference(theme) {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // 無視
  }
}

/**
 * 1回の出題数設定を読み込む（デフォルト20問）
 */
export function loadSessionCountPreference() {
  try {
    const raw = window.localStorage.getItem(SESSION_COUNT_KEY);
    const num = Number(raw);
    return [10, 20, 40, 100].includes(num) ? num : 20;
  } catch {
    return 20;
  }
}

/**
 * 1回の出題数設定を保存する
 */
export function saveSessionCountPreference(count) {
  try {
    window.localStorage.setItem(SESSION_COUNT_KEY, String(count));
  } catch {
    // 無視
  }
}
