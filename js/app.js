import {
  getLocalDateKey,
  loadHistory,
  recordAnswer,
  resetHistory,
  loadThemePreference,
  saveThemePreference,
  loadSessionCountPreference,
  saveSessionCountPreference
} from "./storage.js";
import {
  CUTOFF_CATEGORY_THRESHOLD,
  MIN_EVALUATION_COUNT,
  RECENT_WINDOW_SIZE,
  computeStats,
  evaluatePassLikelihood,
  getStudyRecommendation,
  calculateExamRatioCounts,
  buildExamRatioQueue
} from "./analytics.js";

const CHOICE_LABELS = ["ア", "イ", "ウ", "エ"];
const RING_CIRCUMFERENCE = 2 * Math.PI * 41; // r=41 in SVG viewBox 100x100

/**
 * アプリケーション状態
 */
const state = {
  questions: [],
  categoryMeta: {},
  history: loadHistory(),
  sessionCount: loadSessionCountPreference(),
  activeTab: "home", // "home" | "stats"
  view: "loading", // "loading" | "error" | "home" | "quiz" | "result" | "stats"
  recommendation: null,
  session: null // { modeTitle, isReviewMode, queue, index, answered, selectedChoice, results: [] }
};

/**
 * DOM参照キャッシュ
 */
const els = {
  shell: document.getElementById("app-shell"),
  metaThemeColor: document.getElementById("meta-theme-color"),
  mainHeader: document.getElementById("main-header"),
  quizHeader: document.getElementById("quiz-header"),
  bottomNav: document.getElementById("bottom-nav"),
  quizBottomBar: document.getElementById("quiz-bottom-bar"),
  themeToggleBtn: document.getElementById("theme-toggle-btn"),

  // Views
  viewLoading: document.getElementById("view-loading"),
  viewError: document.getElementById("view-error"),
  viewHome: document.getElementById("view-home"),
  viewQuiz: document.getElementById("view-quiz"),
  viewResult: document.getElementById("view-result"),
  viewStats: document.getElementById("view-stats"),

  // Error
  errorMessage: document.getElementById("error-message"),
  retryLoadBtn: document.getElementById("retry-load-btn"),

  // Home
  homeStatusBanner: document.getElementById("home-status-banner"),
  homeStatusPill: document.getElementById("home-status-pill"),
  homeStatusTitle: document.getElementById("home-status-title"),
  homeStatusSub: document.getElementById("home-status-sub"),
  homeStatusScore: document.getElementById("home-status-score"),
  homeAdviceChip: document.getElementById("home-advice-chip"),
  homeAdviceText: document.getElementById("home-advice-text"),
  homeAdviceCta: document.getElementById("home-advice-cta"),
  sessionCountSelector: document.getElementById("session-count-selector"),
  btnModeRandom: document.getElementById("btn-mode-random"),
  badgeAllCount: document.getElementById("badge-all-count"),
  descModeRandom: document.getElementById("desc-mode-random"),
  btnModeReview: document.getElementById("btn-mode-review"),
  reviewDueBox: document.getElementById("review-due-box"),
  badgeWrongCount: document.getElementById("badge-wrong-count"),
  badgeTotalReview: document.getElementById("badge-total-review"),
  descModeReview: document.getElementById("desc-mode-review"),
  homeCategoryList: document.getElementById("home-category-list"),

  // Quiz
  quizExitBtn: document.getElementById("quiz-exit-btn"),
  quizModeLabel: document.getElementById("quiz-mode-label"),
  quizCounter: document.getElementById("quiz-counter"),
  quizProgressBar: document.getElementById("quiz-progress-bar"),
  quizProgressFill: document.getElementById("quiz-progress-fill"),
  quizReviewStepBanner: document.getElementById("quiz-review-step-banner"),
  quizReviewStepText: document.getElementById("quiz-review-step-text"),
  quizReviewStepDots: document.getElementById("quiz-review-step-dots"),
  quizCategoryChip: document.getElementById("quiz-category-chip"),
  quizSubcategoryLabel: document.getElementById("quiz-subcategory-label"),
  quizQuestionText: document.getElementById("quiz-question-text"),
  quizChoicesList: document.getElementById("quiz-choices-list"),
  quizFeedbackPanel: document.getElementById("quiz-feedback-panel"),
  quizFeedbackVerdict: document.getElementById("quiz-feedback-verdict"),
  quizVerdictIcon: document.getElementById("quiz-verdict-icon"),
  quizVerdictTitle: document.getElementById("quiz-verdict-title"),
  quizVerdictSub: document.getElementById("quiz-verdict-sub"),
  quizReviewOutcome: document.getElementById("quiz-review-outcome"),
  expanderAnswerBtn: document.getElementById("expander-answer-btn"),
  expanderAnswerBody: document.getElementById("expander-answer-body"),
  quizExplanationBody: document.getElementById("quiz-explanation-body"),
  quizChoiceExplanationsBlock: document.getElementById("quiz-choice-explanations-block"),
  expanderChoicesBtn: document.getElementById("expander-choices-btn"),
  expanderChoicesBody: document.getElementById("expander-choices-body"),
  quizChoiceExplanationsList: document.getElementById("quiz-choice-explanations-list"),
  quizNextBtn: document.getElementById("quiz-next-btn"),

  // Result
  resultModeTag: document.getElementById("result-mode-tag"),
  resultScoreRate: document.getElementById("result-score-rate"),
  resultScoreFraction: document.getElementById("result-score-fraction"),
  resultMessage: document.getElementById("result-message"),
  btnResultRetryWrong: document.getElementById("btn-result-retry-wrong"),
  btnResultToStats: document.getElementById("btn-result-to-stats"),
  btnResultToHome: document.getElementById("btn-result-to-home"),
  resultReviewList: document.getElementById("result-review-list"),

  // Stats
  statsVerdictPill: document.getElementById("stats-verdict-pill"),
  statsVerdictHeadline: document.getElementById("stats-verdict-headline"),
  statsVerdictDetail: document.getElementById("stats-verdict-detail"),
  statsRingProgress: document.getElementById("stats-ring-progress"),
  statsOverallRate: document.getElementById("stats-overall-rate"),
  criteriaOverall: document.getElementById("criteria-overall"),
  criteriaOverallStatus: document.getElementById("criteria-overall-status"),
  criteriaCategories: document.getElementById("criteria-categories"),
  criteriaCategoriesStatus: document.getElementById("criteria-categories-status"),
  statsCriteriaFootnote: document.getElementById("stats-criteria-footnote"),
  statsAdviceChip: document.getElementById("stats-advice-chip"),
  statsAdviceTitle: document.getElementById("stats-advice-title"),
  statsAdviceText: document.getElementById("stats-advice-text"),
  statsAdviceCta: document.getElementById("stats-advice-cta"),
  statsBarChart: document.getElementById("stats-bar-chart"),
  metricAnswered: document.getElementById("metric-answered"),
  metricWrong: document.getElementById("metric-wrong"),
  metricGraduated: document.getElementById("metric-graduated"),
  metricAttempts: document.getElementById("metric-attempts"),
  btnOpenResetModal: document.getElementById("btn-open-reset-modal"),

  // Nav & Modal & Toast
  navTabHome: document.getElementById("nav-tab-home"),
  navTabStats: document.getElementById("nav-tab-stats"),
  resetModal: document.getElementById("reset-modal"),
  btnConfirmReset: document.getElementById("btn-confirm-reset"),
  btnCancelReset: document.getElementById("btn-cancel-reset"),
  toast: document.getElementById("toast")
};

let toastTimer = null;

/**
 * 配列をFisher-Yatesアルゴリズムでシャッフル（非破壊）
 */
function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * "YYYY-MM-DD" を読みやすい "M/D" 形式へ整形
 */
function formatShortDate(dateKey) {
  if (!dateKey || typeof dateKey !== "string") return "";
  const parts = dateKey.split("-");
  if (parts.length !== 3) return dateKey;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

/**
 * トーストメッセージを表示
 */
function showToast(message) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  toastTimer = setTimeout(() => {
    els.toast.classList.add("hidden");
  }, 2400);
}

/**
 * テーマ（ライト / ダーク）の初期化と切替
 */
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const bgColor = theme === "dark" ? "#141816" : "#F5F4EE";
  if (els.metaThemeColor) {
    els.metaThemeColor.setAttribute("content", bgColor);
  }
  els.themeToggleBtn.setAttribute(
    "aria-label",
    theme === "dark" ? "ライトモードに切り替え" : "ダークモードに切り替え"
  );
}

function initTheme() {
  const saved = loadThemePreference();
  if (saved) {
    applyTheme(saved);
    return;
  }
  const prefersDark =
    window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(prefersDark ? "dark" : "light");
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  const next = current === "dark" ? "light" : "dark";
  applyTheme(next);
  saveThemePreference(next);
}

/**
 * ビューの切り替え
 */
function setView(viewName) {
  state.view = viewName;

  const views = {
    loading: els.viewLoading,
    error: els.viewError,
    home: els.viewHome,
    quiz: els.viewQuiz,
    result: els.viewResult,
    stats: els.viewStats
  };

  Object.entries(views).forEach(([key, node]) => {
    node.classList.toggle("hidden", key !== viewName);
  });

  const isQuiz = viewName === "quiz";
  els.shell.classList.toggle("is-quiz-active", isQuiz);
  els.mainHeader.classList.toggle("hidden", isQuiz);
  els.quizHeader.classList.toggle("hidden", !isQuiz);
  els.bottomNav.classList.toggle("hidden", isQuiz);

  if (!isQuiz) {
    els.quizBottomBar.classList.add("hidden");
  }

  if (viewName === "home" || viewName === "stats") {
    state.activeTab = viewName;
    updateBottomNav();
  }

  window.scrollTo({ top: 0, behavior: "instant" });
}

function updateBottomNav() {
  const isHome = state.activeTab === "home";
  els.navTabHome.classList.toggle("is-active", isHome);
  els.navTabStats.classList.toggle("is-active", !isHome);

  if (isHome) {
    els.navTabHome.setAttribute("aria-current", "page");
    els.navTabStats.removeAttribute("aria-current");
  } else {
    els.navTabStats.setAttribute("aria-current", "page");
    els.navTabHome.removeAttribute("aria-current");
  }
}

/**
 * ステータスバッジのクラスを適用
 */
function applyPillVariant(el, variant) {
  el.classList.remove("status-pill--pass", "status-pill--close", "status-pill--warn", "status-pill--info");
  if (variant === "pass") el.classList.add("status-pill--pass");
  else if (variant === "close") el.classList.add("status-pill--close");
  else if (variant === "warn") el.classList.add("status-pill--warn");
  else if (variant === "info") el.classList.add("status-pill--info");
}

/**
 * 1回の出題数セレクタの表示状態を更新
 */
function updateSessionCountButtons() {
  if (!els.sessionCountSelector) return;
  const buttons = els.sessionCountSelector.querySelectorAll(".seg-btn");
  buttons.forEach((btn) => {
    const val = Number(btn.dataset.count);
    const selected = val === state.sessionCount;
    btn.classList.toggle("is-selected", selected);
    btn.setAttribute("aria-pressed", String(selected));
  });
}

/**
 * 直近正答数と全問進捗をわかりやすく併記する
 */
function formatRecentAndProgress(recentCorrect, recentAnswered, answeredUnique, total) {
  if (recentAnswered === 0 && answeredUnique === 0) {
    return `未演習（全${total}問）`;
  }
  if (recentAnswered === 0) {
    return `直近未出題（回答済 ${answeredUnique}/${total}問）`;
  }
  return `正解 ${recentCorrect}/${recentAnswered}問（回答済 ${answeredUnique}/${total}問）`;
}

/**
 * ホーム画面の描画
 */
function renderHome() {
  const todayKey = getLocalDateKey();
  const stats = computeStats(state.questions, state.categoryMeta, state.history, todayKey);
  const verdict = evaluatePassLikelihood(stats);
  const rec = getStudyRecommendation(stats);
  state.recommendation = rec;

  updateSessionCountButtons();

  // 上部ステータスバナー
  els.homeStatusPill.textContent = verdict.pillText;
  applyPillVariant(els.homeStatusPill, verdict.pillVariant);
  els.homeStatusTitle.textContent = verdict.headline;
  els.homeStatusSub.textContent = formatRecentAndProgress(
    stats.recentCorrect,
    stats.recentCount,
    stats.totalAnswered,
    stats.totalQuestions
  );
  els.homeStatusScore.textContent = stats.overallAccuracy !== null ? `${stats.overallAccuracy}%` : "--%";

  // おすすめ学習カード
  els.homeAdviceChip.textContent = rec.chipLabel;
  els.homeAdviceChip.setAttribute("data-cat", rec.chipCat);
  els.homeAdviceText.textContent = rec.advice;
  els.homeAdviceCta.textContent = rec.ctaLabel;

  // 全分野ランダム出題（本番比率 35:20:45）
  const ratioPlan = calculateExamRatioCounts(state.questions, state.sessionCount);
  els.badgeAllCount.textContent = `${ratioPlan.total}問`;
  if (els.descModeRandom) {
    els.descModeRandom.textContent = `本番比率 35:20:45（ス${ratioPlan.counts.strategy}・マ${ratioPlan.counts.management}・テ${ratioPlan.counts.technology}）`;
  }

  // 間違えた問題だけ復習（今日復習できる数を大きく＋全要復習数を小さく表示）
  els.badgeWrongCount.textContent = `${stats.dueReviewCount}問`;
  els.badgeTotalReview.textContent = `全要復習 ${stats.totalReviewCount}問`;
  if (els.reviewDueBox) {
    els.reviewDueBox.classList.toggle("has-due", stats.dueReviewCount > 0);
  }
  els.btnModeReview.disabled = stats.dueReviewCount === 0;

  if (stats.dueReviewCount > 0) {
    els.descModeReview.textContent =
      stats.upcomingReviewCount > 0
        ? `後日予定 ${stats.upcomingReviewCount}問あり・3回連続正解で卒業`
        : "間隔を空けて3回連続正解で克服リストへ";
  } else if (stats.totalReviewCount > 0) {
    const nextLabel = stats.nextScheduledDate ? formatShortDate(stats.nextScheduledDate) : "後日";
    els.descModeReview.textContent = `今日の復習は完了！（次回は ${nextLabel} に予定）`;
  } else {
    els.descModeReview.textContent = "現在、要復習の問題はありません";
  }

  // 分野別ボタン一覧
  els.homeCategoryList.innerHTML = "";
  for (const cat of stats.categoryList) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "category-row";
    btn.id = `btn-category-${cat.id}`;
    btn.disabled = cat.total === 0;

    const rateText = cat.accuracy !== null ? `${cat.accuracy}%` : "未演習";
    const isCutoff =
      stats.recentCount >= MIN_EVALUATION_COUNT &&
      cat.accuracy !== null &&
      cat.accuracy < CUTOFF_CATEGORY_THRESHOLD;
    const countDetail = formatRecentAndProgress(
      cat.recentCorrect,
      cat.recentAnswered,
      cat.answered,
      cat.total
    );

    btn.innerHTML = `
      <div class="category-row-main">
        <div class="category-row-head">
          <span class="category-dot" data-cat="${cat.id}" aria-hidden="true"></span>
          <span class="category-row-name">${cat.label}</span>
        </div>
        <span class="category-row-desc">${countDetail}</span>
      </div>
      <div class="category-row-right">
        <div class="category-row-stats">
          <span class="category-row-rate ${isCutoff ? "is-cutoff" : ""}">${rateText}</span>
        </div>
        <svg class="chevron" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m9 18 6-6-6-6"/>
        </svg>
      </div>
    `;

    btn.addEventListener("click", () => startCategoryQuiz(cat.id));
    els.homeCategoryList.appendChild(btn);
  }
}

/**
 * 成績・合格判定画面の描画
 */
function renderStats() {
  const todayKey = getLocalDateKey();
  const stats = computeStats(state.questions, state.categoryMeta, state.history, todayKey);
  const verdict = evaluatePassLikelihood(stats);
  const rec = getStudyRecommendation(stats);
  state.recommendation = rec;

  // 合格可能性判定カード
  els.statsVerdictPill.textContent = verdict.pillText;
  applyPillVariant(els.statsVerdictPill, verdict.pillVariant);
  els.statsVerdictHeadline.textContent = verdict.headline;
  els.statsVerdictDetail.textContent = verdict.detail;

  // 円グラフゲージ更新
  const rate = stats.overallAccuracy;
  els.statsOverallRate.textContent = rate !== null ? `${rate}%` : "--%";
  const offset =
    rate !== null ? RING_CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, rate)) / 100) : RING_CIRCUMFERENCE;
  els.statsRingProgress.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
  els.statsRingProgress.style.strokeDashoffset = `${offset}`;
  els.statsRingProgress.classList.remove("is-pass", "is-close", "is-warn");
  if (verdict.pillVariant === "pass") els.statsRingProgress.classList.add("is-pass");
  else if (verdict.pillVariant === "close") els.statsRingProgress.classList.add("is-close");
  else if (verdict.pillVariant === "warn") els.statsRingProgress.classList.add("is-warn");

  // 2つの合格基準チェック
  updateCriteriaItem(els.criteriaOverall, els.criteriaOverallStatus, verdict.overallMet, verdict.overallStatusText);
  updateCriteriaItem(
    els.criteriaCategories,
    els.criteriaCategoriesStatus,
    verdict.categoriesMet,
    verdict.categoriesStatusText
  );

  if (els.statsCriteriaFootnote) {
    els.statsCriteriaFootnote.textContent = `※通常演習の直近${RECENT_WINDOW_SIZE}問（現在 ${stats.recentCount}問・${MIN_EVALUATION_COUNT}問以上で判定確定）から算出しています。復習モードの回答は判定スコアに含みません。`;
  }

  // おすすめ学習カード
  els.statsAdviceChip.textContent = rec.chipLabel;
  els.statsAdviceChip.setAttribute("data-cat", rec.chipCat);
  els.statsAdviceTitle.textContent = rec.title;
  els.statsAdviceText.textContent = rec.advice;
  els.statsAdviceCta.textContent = rec.ctaLabel;

  // 分野別棒グラフ（全体 + 3分野）
  els.statsBarChart.innerHTML = "";
  const isConfirmedSample = stats.recentCount >= MIN_EVALUATION_COUNT;
  const rows = [
    {
      id: "overall",
      label: "総合（全分野）",
      accuracy: stats.overallAccuracy,
      recentCorrect: stats.recentCorrect,
      recentAnswered: stats.recentCount,
      answered: stats.totalAnswered,
      total: stats.totalQuestions,
      isOverall: true
    },
    ...stats.categoryList.map((c) => ({
      id: c.id,
      label: c.label,
      accuracy: c.accuracy,
      recentCorrect: c.recentCorrect,
      recentAnswered: c.recentAnswered,
      answered: c.answered,
      total: c.total,
      isOverall: false
    }))
  ];

  rows.forEach((row, idx) => {
    const rowEl = document.createElement("div");
    rowEl.className = `bar-row ${idx === 1 ? "bar-row-divider" : ""}`;

    let flagHtml = "";
    if (isConfirmedSample && row.accuracy !== null) {
      if (!row.isOverall && row.accuracy < CUTOFF_CATEGORY_THRESHOLD) {
        flagHtml = `<span class="bar-row-flag bar-row-flag--danger">足切り未満</span>`;
      } else if (!row.isOverall && row.accuracy < 45) {
        flagHtml = `<span class="bar-row-flag bar-row-flag--warn">要注意</span>`;
      } else if (row.isOverall && row.accuracy >= 60) {
        flagHtml = `<span class="bar-row-flag bar-row-flag--ok">基準クリア</span>`;
      }
    }

    const widthPct = row.accuracy !== null ? row.accuracy : 0;
    const isBelowCutoff =
      isConfirmedSample &&
      !row.isOverall &&
      row.accuracy !== null &&
      row.accuracy < CUTOFF_CATEGORY_THRESHOLD;
    const countLabel = formatRecentAndProgress(
      row.recentCorrect,
      row.recentAnswered,
      row.answered,
      row.total
    );

    rowEl.innerHTML = `
      <div class="bar-row-head">
        <span class="bar-row-title">
          ${!row.isOverall ? `<span class="category-dot" data-cat="${row.id}" aria-hidden="true"></span>` : ""}
          <span>${row.label}</span>
          ${flagHtml}
        </span>
        <span class="bar-row-percent">${row.accuracy !== null ? `${row.accuracy}%` : "--%"}</span>
      </div>
      <div class="bar-row-sub">${countLabel}</div>
      <div class="bar-track" role="img" aria-label="${row.label} ${countLabel} 正答率 ${row.accuracy !== null ? `${row.accuracy}%` : "未演習"}">
        <div class="bar-fill ${isBelowCutoff ? "is-below-cutoff" : ""}" data-cat="${row.id}" style="width: ${widthPct}%"></div>
        <span class="bar-marker bar-marker--30" title="30% 足切りライン"></span>
        <span class="bar-marker bar-marker--60" title="60% 合格基準"></span>
      </div>
    `;
    els.statsBarChart.appendChild(rowEl);
  });

  // 学習の記録サマリー
  els.metricAnswered.textContent = `${stats.totalAnswered} / ${stats.totalQuestions}問`;
  els.metricWrong.textContent = `${stats.dueReviewCount} / ${stats.totalReviewCount}問`;
  if (els.metricGraduated) {
    els.metricGraduated.textContent = `${stats.graduatedCount}問`;
  }
  els.metricAttempts.textContent = `${stats.totalAttempts}回`;

  els.btnOpenResetModal.disabled =
    stats.totalAttempts === 0 && stats.totalAnswered === 0 && stats.totalReviewCount === 0;
}

function updateCriteriaItem(container, statusEl, isMet, text) {
  container.classList.remove("is-met", "is-unmet");
  const iconEl = container.querySelector(".criteria-icon");
  if (isMet === true) {
    container.classList.add("is-met");
    iconEl.textContent = "✓";
  } else if (isMet === false) {
    container.classList.add("is-unmet");
    iconEl.textContent = "!";
  } else {
    iconEl.textContent = "–";
  }
  statusEl.textContent = text;
}

/**
 * クイズ開始系アクション
 */
function startQuizSession(modeTitle, questionsQueue, { isReviewMode = false } = {}) {
  if (!questionsQueue || questionsQueue.length === 0) {
    showToast("出題できる問題がありません");
    return;
  }

  state.session = {
    modeTitle,
    isReviewMode,
    queue: questionsQueue,
    index: 0,
    answered: false,
    selectedChoice: null,
    results: []
  };

  setView("quiz");
  renderCurrentQuestion();
}

function startRandomQuiz() {
  const queue = buildExamRatioQueue(state.questions, state.sessionCount, shuffle);
  startQuizSession("全分野ランダム（本番比率）", queue, { isReviewMode: false });
}

function startCategoryQuiz(categoryId) {
  const filtered = state.questions.filter((q) => q.category === categoryId);
  const label = state.categoryMeta[categoryId]?.label || categoryId;
  const queue = shuffle(filtered).slice(0, state.sessionCount);
  startQuizSession(`${label} 演習`, queue, { isReviewMode: false });
}

function startReviewQuiz() {
  const todayKey = getLocalDateKey();
  const stats = computeStats(state.questions, state.categoryMeta, state.history, todayKey);
  if (stats.dueReviewQuestions.length === 0) {
    showToast("今日復習できる問題はありません");
    return;
  }
  startQuizSession("間違えた問題の復習", shuffle(stats.dueReviewQuestions), { isReviewMode: true });
}

function runRecommendedAction() {
  const rec = state.recommendation;
  if (!rec) return;
  if (rec.actionType === "category" && rec.categoryId) {
    startCategoryQuiz(rec.categoryId);
  } else if (rec.actionType === "review") {
    startReviewQuiz();
  } else {
    startRandomQuiz();
  }
}

/**
 * エキスパンダー（アコーディオン）の開閉制御
 */
function setExpanderOpen(btn, body, isOpen) {
  if (!btn || !body) return;
  btn.setAttribute("aria-expanded", String(isOpen));
  body.classList.toggle("hidden", !isOpen);
}

function toggleExpander(btn, body) {
  if (!btn || !body) return;
  const currentlyOpen = btn.getAttribute("aria-expanded") === "true";
  setExpanderOpen(btn, body, !currentlyOpen);
}

function resetExpanders() {
  setExpanderOpen(els.expanderAnswerBtn, els.expanderAnswerBody, false);
  setExpanderOpen(els.expanderChoicesBtn, els.expanderChoicesBody, false);
}

/**
 * 復習モード時のステップ表示を更新（1/3回目・2/3回目・3/3回目）
 */
function renderReviewStepBanner(questionId, isReviewMode) {
  if (!els.quizReviewStepBanner) return;
  if (!isReviewMode) {
    els.quizReviewStepBanner.classList.add("hidden");
    return;
  }

  const item = state.history.reviewQueue?.[questionId];
  const currentStreak = item ? item.streak || 0 : 0;
  const stepNum = Math.min(3, currentStreak + 1);

  els.quizReviewStepText.textContent = `復習ステップ：${stepNum}/3回目`;
  const dots = els.quizReviewStepDots.querySelectorAll(".step-dot");
  dots.forEach((dot, idx) => {
    dot.classList.toggle("is-done", idx < currentStreak);
    dot.classList.toggle("is-current", idx === currentStreak);
  });
  els.quizReviewStepBanner.classList.remove("hidden");
}

/**
 * 現在の問題を描画
 */
function renderCurrentQuestion() {
  const session = state.session;
  if (!session) return;

  const q = session.queue[session.index];
  const total = session.queue.length;
  const currentNum = session.index + 1;

  // ヘッダーと進捗バー
  els.quizModeLabel.textContent = session.modeTitle;
  els.quizCounter.textContent = `${currentNum} / ${total}`;
  const pct = Math.round(((currentNum - 1) / total) * 100);
  els.quizProgressFill.style.width = `${pct}%`;
  els.quizProgressBar.setAttribute("aria-valuenow", String(pct));

  // 復習ステップバー
  renderReviewStepBanner(q.id, session.isReviewMode);

  // カテゴリと問題文
  const catLabel = state.categoryMeta[q.category]?.label || q.category;
  els.quizCategoryChip.textContent = catLabel;
  els.quizCategoryChip.setAttribute("data-cat", q.category);
  els.quizSubcategoryLabel.textContent = q.subcategory || "";
  els.quizQuestionText.textContent = q.question;

  // 4択ボタンの描画
  els.quizChoicesList.innerHTML = "";
  q.choices.forEach((choiceText, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "choice-btn";
    btn.id = `choice-btn-${idx}`;
    btn.dataset.index = String(idx);

    const labelSpan = document.createElement("span");
    labelSpan.className = "choice-label";
    labelSpan.textContent = CHOICE_LABELS[idx] || String(idx + 1);

    const textSpan = document.createElement("span");
    textSpan.className = "choice-text";
    textSpan.textContent = choiceText;

    const markSpan = document.createElement("span");
    markSpan.className = "choice-state-mark";
    markSpan.setAttribute("aria-hidden", "true");

    btn.append(labelSpan, textSpan, markSpan);
    btn.addEventListener("click", () => handleAnswerSelect(idx));
    els.quizChoicesList.appendChild(btn);
  });

  // 解説パネル・復習結果バー・エキスパンダー・次へボタンをリセット（デフォルト閉）
  resetExpanders();
  els.quizReviewOutcome.classList.add("hidden");
  els.quizFeedbackPanel.classList.add("hidden");
  els.quizBottomBar.classList.add("hidden");

  window.scrollTo({ top: 0, behavior: "instant" });
}

/**
 * 復習ステップ遷移メッセージの描画
 */
function renderReviewOutcome(reviewOutcome, isReviewMode) {
  const bar = els.quizReviewOutcome;
  if (!bar) return;

  bar.classList.remove("is-graduated", "is-advanced", "is-reset");

  if (!reviewOutcome) {
    bar.classList.add("hidden");
    return;
  }

  if (isReviewMode && reviewOutcome.type === "graduated") {
    bar.textContent = "3回連続正解！克服済みとして要復習リストから卒業しました";
    bar.classList.add("is-graduated");
    bar.classList.remove("hidden");
    // 上部のドットも3つすべて完了表示へ更新
    const dots = els.quizReviewStepDots.querySelectorAll(".step-dot");
    dots.forEach((dot) => {
      dot.classList.remove("is-current");
      dot.classList.add("is-done");
    });
  } else if (isReviewMode && reviewOutcome.type === "advanced") {
    const nextStr = formatShortDate(reviewOutcome.nextReviewDate);
    const left = 3 - reviewOutcome.streak;
    bar.textContent = `復習${reviewOutcome.streak}/3回目クリア！次回は${reviewOutcome.waitDays}日後（${nextStr}）に出題されます（卒業まであと${left}回）`;
    bar.classList.add("is-advanced");
    bar.classList.remove("hidden");
  } else if (isReviewMode && reviewOutcome.type === "reset") {
    bar.textContent = "連続正解数がリセットされました。次回また復習ステップ1/3回目から挑戦します。";
    bar.classList.add("is-reset");
    bar.classList.remove("hidden");
  } else if (!isReviewMode && reviewOutcome.type === "queued") {
    bar.textContent = "要復習リストに登録しました（間隔を空けて3回連続正解で卒業）";
    bar.classList.remove("hidden");
  } else {
    bar.classList.add("hidden");
  }
}

/**
 * 選択肢タップ時の正誤判定と解説表示
 */
function handleAnswerSelect(selectedIndex) {
  const session = state.session;
  if (!session || session.answered) return;

  const q = session.queue[session.index];
  const isCorrect = selectedIndex === q.answer;

  session.answered = true;
  session.selectedChoice = selectedIndex;

  // localStorage へ即時保存（復習モード時は判定スコアへ含めず、間隔反復キューを更新）
  const { history: nextHistory, reviewOutcome } = recordAnswer(state.history, q, isCorrect, {
    isReviewMode: session.isReviewMode
  });
  state.history = nextHistory;

  session.results.push({
    question: q,
    selectedIndex,
    isCorrect,
    reviewOutcome
  });

  // 進捗バーを回答済みまで進める
  const pct = Math.round(((session.index + 1) / session.queue.length) * 100);
  els.quizProgressFill.style.width = `${pct}%`;
  els.quizProgressBar.setAttribute("aria-valuenow", String(pct));

  // 選択肢ボタンのスタイル更新
  const buttons = els.quizChoicesList.querySelectorAll(".choice-btn");
  buttons.forEach((btn, idx) => {
    btn.disabled = true;
    const mark = btn.querySelector(".choice-state-mark");
    if (idx === q.answer) {
      btn.classList.add("is-correct");
      mark.textContent = "○";
    } else if (idx === selectedIndex) {
      btn.classList.add("is-wrong");
      mark.textContent = "×";
    } else {
      btn.classList.add("is-dimmed");
    }
  });

  // 正誤ヘッダー
  els.quizFeedbackVerdict.classList.toggle("is-correct", isCorrect);
  els.quizFeedbackVerdict.classList.toggle("is-wrong", !isCorrect);
  els.quizVerdictIcon.innerHTML = isCorrect
    ? `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`
    : `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>`;

  const correctLabel = CHOICE_LABELS[q.answer] || String(q.answer + 1);
  els.quizVerdictTitle.textContent = isCorrect ? "正解！" : "不正解";
  els.quizVerdictSub.textContent = isCorrect
    ? `正解は「${correctLabel}」です`
    : `正解は「${correctLabel}：${q.choices[q.answer]}」です`;

  // 復習ステップ遷移メッセージ
  renderReviewOutcome(reviewOutcome, session.isReviewMode);

  // メイン解説
  els.quizExplanationBody.textContent = q.explanation || "";

  // 各選択肢ごとの解説
  if (Array.isArray(q.choiceExplanations) && q.choiceExplanations.length === q.choices.length) {
    els.quizChoiceExplanationsBlock.classList.remove("hidden");
    els.quizChoiceExplanationsList.innerHTML = "";

    q.choices.forEach((choiceText, idx) => {
      const li = document.createElement("li");
      const isAns = idx === q.answer;
      const isSelectedWrong = idx === selectedIndex && !isAns;

      li.className = "choice-exp-item";
      if (isAns) li.classList.add("is-answer");
      if (isSelectedWrong) li.classList.add("is-selected-wrong");

      const badge = document.createElement("span");
      badge.className = "choice-exp-badge";
      badge.textContent = CHOICE_LABELS[idx] || String(idx + 1);

      const content = document.createElement("div");
      content.className = "choice-exp-content";

      const titleLine = document.createElement("span");
      titleLine.className = "choice-exp-choice-name";
      titleLine.textContent = choiceText;

      if (isAns) {
        const tag = document.createElement("span");
        tag.className = "choice-exp-tag choice-exp-tag--correct";
        tag.textContent = "正解";
        titleLine.appendChild(tag);
      } else if (isSelectedWrong) {
        const tag = document.createElement("span");
        tag.className = "choice-exp-tag choice-exp-tag--yours";
        tag.textContent = "あなたの回答";
        titleLine.appendChild(tag);
      }

      const reason = document.createElement("span");
      reason.textContent = q.choiceExplanations[idx];

      content.append(titleLine, reason);
      li.append(badge, content);
      els.quizChoiceExplanationsList.appendChild(li);
    });
  } else {
    els.quizChoiceExplanationsBlock.classList.add("hidden");
  }

  // 次へボタンのラベル更新＆表示
  const isLast = session.index === session.queue.length - 1;
  els.quizNextBtn.querySelector("span").textContent = isLast ? "演習結果を見る" : "次の問題へ";

  els.quizFeedbackPanel.classList.remove("hidden");
  els.quizBottomBar.classList.remove("hidden");

  requestAnimationFrame(() => {
    const rect = els.quizFeedbackPanel.getBoundingClientRect();
    if (rect.top > window.innerHeight * 0.65) {
      els.quizFeedbackPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });
}

/**
 * 次の問題へ進む、または結果画面へ遷移
 */
function handleNextQuestion() {
  const session = state.session;
  if (!session) return;

  if (session.index < session.queue.length - 1) {
    session.index += 1;
    session.answered = false;
    session.selectedChoice = null;
    renderCurrentQuestion();
  } else {
    renderSessionResult();
    setView("result");
  }
}

/**
 * セッション結果画面の描画
 */
function renderSessionResult() {
  const session = state.session;
  if (!session) return;

  const total = session.results.length;
  const correctCount = session.results.filter((r) => r.isCorrect).length;
  const rate = total > 0 ? Math.round((correctCount / total) * 100) : 0;
  const missedQuestions = session.results.filter((r) => !r.isCorrect).map((r) => r.question);
  const graduatedInSession = session.results.filter(
    (r) => r.reviewOutcome && r.reviewOutcome.type === "graduated"
  ).length;

  els.resultModeTag.textContent = session.modeTitle;
  els.resultScoreRate.textContent = `${rate}%`;
  els.resultScoreFraction.textContent = `${correctCount} / ${total}問 正解`;

  if (session.isReviewMode) {
    if (graduatedInSession > 0) {
      els.resultMessage.textContent = `${graduatedInSession}問が3回連続正解で克服済み（卒業）になりました！※復習モードは合格判定スコアには含まれません。`;
    } else if (correctCount > 0) {
      els.resultMessage.textContent =
        "復習おつかれさまでした！正解した問題は次回の復習予定日に再出題されます（※復習モードは合格判定スコアに含まれません）。";
    } else {
      els.resultMessage.textContent =
        "間違えた問題は復習ステップ1/3回目から再挑戦できます。解説を確認してもう一度解いてみましょう。";
    }
  } else if (rate === 100) {
    els.resultMessage.textContent = "パーフェクト！この調子で通常演習を続けていきましょう。";
  } else if (rate >= 60) {
    els.resultMessage.textContent = "合格基準の60%をクリアしました。間違えた問題は要復習リストに登録されています。";
  } else {
    els.resultMessage.textContent = "間違えた問題は要復習リストに登録されました。解説を見直して復習してみましょう。";
  }

  // 今回間違えた問題がある場合は復習モードで即再挑戦できるボタンを表示
  if (missedQuestions.length > 0) {
    els.btnResultRetryWrong.textContent = `今回間違えた${missedQuestions.length}問を復習する`;
    els.btnResultRetryWrong.classList.remove("hidden");
    els.btnResultRetryWrong.onclick = () =>
      startQuizSession("今回間違えた問題の復習", shuffle(missedQuestions), { isReviewMode: true });
  } else {
    els.btnResultRetryWrong.classList.add("hidden");
  }

  // 今回の回答一覧
  els.resultReviewList.innerHTML = "";
  session.results.forEach((item) => {
    const li = document.createElement("li");
    li.className = "session-review-item";
    const catLabel = state.categoryMeta[item.question.category]?.shortLabel || item.question.category;

    let statusSuffix = "";
    if (session.isReviewMode && item.reviewOutcome) {
      if (item.reviewOutcome.type === "graduated") statusSuffix = "・克服卒業！";
      else if (item.reviewOutcome.type === "advanced")
        statusSuffix = `・次回 ${item.reviewOutcome.waitDays}日後`;
      else if (item.reviewOutcome.type === "reset") statusSuffix = "・ステップ1へリセット";
    }

    li.innerHTML = `
      <span class="review-mark ${item.isCorrect ? "review-mark--ok" : "review-mark--ng"}" aria-label="${item.isCorrect ? "正解" : "不正解"}">
        ${item.isCorrect ? "○" : "×"}
      </span>
      <div class="session-review-body">
        <div class="session-review-meta">${catLabel}・${item.question.subcategory || ""}${statusSuffix}</div>
        <div class="session-review-q"></div>
      </div>
    `;
    li.querySelector(".session-review-q").textContent = item.question.question.replace(/\n+/g, " ");
    els.resultReviewList.appendChild(li);
  });
}

/**
 * 学習履歴リセットモーダル制御
 */
function openResetModal() {
  els.resetModal.classList.remove("hidden");
  els.btnCancelReset.focus();
}

function closeResetModal() {
  els.resetModal.classList.add("hidden");
}

function confirmResetHistory() {
  state.history = resetHistory();
  closeResetModal();
  renderStats();
  renderHome();
  showToast("学習履歴をリセットしました");
}

/**
 * 問題JSONの読み込み
 */
async function loadQuestionsData() {
  setView("loading");
  try {
    const response = await fetch("./questions.json", { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    if (!data || !Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error("問題データの形式が正しくありません");
    }

    state.questions = data.questions;
    state.categoryMeta = data.categories || {};

    renderHome();
    renderStats();
    setView("home");
  } catch (err) {
    els.errorMessage.textContent = `questions.json の読み込みに失敗しました（${err.message}）。ページを再読み込みしてください。`;
    setView("error");
  }
}

/**
 * イベントリスナー登録
 */
function bindEvents() {
  els.themeToggleBtn.addEventListener("click", toggleTheme);
  els.retryLoadBtn.addEventListener("click", loadQuestionsData);

  // タブ切替
  els.navTabHome.addEventListener("click", () => {
    renderHome();
    setView("home");
  });
  els.navTabStats.addEventListener("click", () => {
    renderStats();
    setView("stats");
  });

  // 1回の出題数切替
  if (els.sessionCountSelector) {
    els.sessionCountSelector.addEventListener("click", (e) => {
      const btn = e.target.closest(".seg-btn");
      if (!btn) return;
      const count = Number(btn.dataset.count);
      if (![10, 20, 40, 100].includes(count)) return;
      state.sessionCount = count;
      saveSessionCountPreference(count);
      renderHome();
    });
  }

  // ホーム操作
  els.homeStatusBanner.addEventListener("click", () => {
    renderStats();
    setView("stats");
  });
  els.homeAdviceCta.addEventListener("click", runRecommendedAction);
  els.btnModeRandom.addEventListener("click", startRandomQuiz);
  els.btnModeReview.addEventListener("click", startReviewQuiz);

  // クイズ操作・独立エキスパンダー開閉
  els.quizExitBtn.addEventListener("click", () => {
    state.session = null;
    renderHome();
    setView("home");
  });
  els.expanderAnswerBtn.addEventListener("click", () => {
    toggleExpander(els.expanderAnswerBtn, els.expanderAnswerBody);
  });
  els.expanderChoicesBtn.addEventListener("click", () => {
    toggleExpander(els.expanderChoicesBtn, els.expanderChoicesBody);
  });
  els.quizNextBtn.addEventListener("click", handleNextQuestion);

  // 結果画面操作
  els.btnResultToStats.addEventListener("click", () => {
    state.session = null;
    renderStats();
    setView("stats");
  });
  els.btnResultToHome.addEventListener("click", () => {
    state.session = null;
    renderHome();
    setView("home");
  });

  // 成績画面操作
  els.statsAdviceCta.addEventListener("click", runRecommendedAction);
  els.btnOpenResetModal.addEventListener("click", openResetModal);
  els.btnCancelReset.addEventListener("click", closeResetModal);
  els.btnConfirmReset.addEventListener("click", confirmResetHistory);

  // モーダル背景クリック・Escキーで閉じる
  els.resetModal.addEventListener("click", (e) => {
    if (e.target === els.resetModal) closeResetModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.resetModal.classList.contains("hidden")) {
      closeResetModal();
    }
  });
}

// 初期化
initTheme();
bindEvents();
loadQuestionsData();
