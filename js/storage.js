/**
 * localStorage 永続化モジュール
 * 学習履歴・テーマ設定を安全に読み書きします。
 */

const HISTORY_KEY = "it_passport_study_history_v1";
const THEME_KEY = "it_passport_theme_v1";
const SESSION_COUNT_KEY = "it_passport_session_count_v1";

/**
 * 初期の学習履歴オブジェクトを生成
 */
function createEmptyHistory() {
  return {
    version: 1,
    records: {},
    totalAttempts: 0,
    totalCorrect: 0,
    updatedAt: null
  };
}

/**
 * 学習履歴を読み込む
 */
export function loadHistory() {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return createEmptyHistory();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || typeof parsed.records !== "object") {
      return createEmptyHistory();
    }
    return {
      version: 1,
      records: parsed.records || {},
      totalAttempts: Number.isFinite(parsed.totalAttempts) ? parsed.totalAttempts : 0,
      totalCorrect: Number.isFinite(parsed.totalCorrect) ? parsed.totalCorrect : 0,
      updatedAt: parsed.updatedAt || null
    };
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
 * 1問分の回答結果を記録し、更新後の履歴を返す
 * @param {object} history
 * @param {string} questionId
 * @param {boolean} isCorrect
 */
export function recordAnswer(history, questionId, isCorrect) {
  const prev = history.records[questionId] || {
    attempts: 0,
    correct: 0,
    lastResult: null,
    lastAnsweredAt: null
  };

  const now = new Date().toISOString();
  const next = {
    ...history,
    records: {
      ...history.records,
      [questionId]: {
        attempts: prev.attempts + 1,
        correct: prev.correct + (isCorrect ? 1 : 0),
        lastResult: isCorrect ? "correct" : "wrong",
        lastAnsweredAt: now
      }
    },
    totalAttempts: history.totalAttempts + 1,
    totalCorrect: history.totalCorrect + (isCorrect ? 1 : 0),
    updatedAt: now
  };

  saveHistory(next);
  return next;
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

