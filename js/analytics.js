/**
 * 成績集計・合格可能性判定・学習アドバイス生成モジュール
 *
 * 【合格可能性判定ルール】
 * - 対象：通常演習（全分野ランダム出題・分野別出題）の直近100問
 *   ※「間違えた問題だけ復習」モードの回答は判定スコアに含めない
 * - 30問未満は「データ収集中」として合格圏内と断定しない
 * - 30問以上：総合60%以上 かつ 3分野すべて30%以上で「合格圏内」
 */

export const CATEGORY_ORDER = ["strategy", "management", "technology"];
export const EXAM_RATIO = {
  strategy: 0.35,
  management: 0.20,
  technology: 0.45
};
export const RECENT_WINDOW_SIZE = 100;
export const MIN_EVALUATION_COUNT = 30;
export const PASS_OVERALL_THRESHOLD = 60;
export const CUTOFF_CATEGORY_THRESHOLD = 30;
export const NEAR_CUTOFF_THRESHOLD = 50;

const DEFAULT_CATEGORY_META = {
  strategy: {
    label: "ストラテジ系",
    shortLabel: "ストラテジ",
    description: "経営全般・企業活動・法務・システム戦略"
  },
  management: {
    label: "マネジメント系",
    shortLabel: "マネジメント",
    description: "開発技術・プロジェクト・サービス管理・監査"
  },
  technology: {
    label: "テクノロジ系",
    shortLabel: "テクノロジ",
    description: "基礎理論・AI・ネットワーク・DB・セキュリティ"
  }
};

function getTodayDateKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * 問題一覧と学習履歴から、直近100問ベースの成績・全問題進捗・要復習状況を集計する
 *
 * @param {Array} questions 全問題配列
 * @param {object} categoryMetaMap カテゴリメタ情報
 * @param {object} history localStorageの学習履歴
 * @param {string} [todayKey] ローカル日付キー "YYYY-MM-DD"
 */
export function computeStats(questions, categoryMetaMap, history, todayKey = getTodayDateKey()) {
  const records = history?.records || {};
  const normalLog = Array.isArray(history?.normalLog) ? history.normalLog : [];
  const reviewQueue = history?.reviewQueue || {};

  const categories = {};
  for (const catId of CATEGORY_ORDER) {
    const meta = (categoryMetaMap && categoryMetaMap[catId]) || DEFAULT_CATEGORY_META[catId];
    categories[catId] = {
      id: catId,
      label: meta.label,
      shortLabel: meta.shortLabel || meta.label,
      description: meta.description || "",
      total: 0,
      answered: 0, // 全収録問題のうち回答済みのユニーク問題数
      recentAnswered: 0, // 通常演習・直近100問内のこの分野の出題数
      recentCorrect: 0, // 通常演習・直近100問内のこの分野の正解数
      accuracy: null // 通常演習・直近100問ベースの正答率
    };
  }

  const questionById = new Map();
  let totalAnswered = 0;

  const dueReviewQuestions = [];
  const allReviewItems = [];
  let nextScheduledDate = null;

  for (const q of questions) {
    questionById.set(q.id, q);
    const cat = categories[q.category];
    if (cat) {
      cat.total += 1;
    }

    const rec = records[q.id];
    if (rec && rec.lastResult) {
      totalAnswered += 1;
      if (cat) cat.answered += 1;
    }

    const rev = reviewQueue[q.id];
    if (rev) {
      const nextDate = rev.nextReviewDate || todayKey;
      const isDue = nextDate <= todayKey;
      const item = {
        question: q,
        streak: rev.streak || 0,
        nextReviewDate: nextDate,
        isDue
      };
      allReviewItems.push(item);
      if (isDue) {
        dueReviewQuestions.push(q);
      } else if (!nextScheduledDate || nextDate < nextScheduledDate) {
        nextScheduledDate = nextDate;
      }
    }
  }

  // 通常演習の直近100問（復習モード除外済み）から正答率を集計
  const recentWindow = normalLog.slice(-RECENT_WINDOW_SIZE);
  let recentCount = 0;
  let recentCorrect = 0;

  for (const entry of recentWindow) {
    const catId = entry.cat || questionById.get(entry.qid)?.category;
    const cat = catId ? categories[catId] : null;
    recentCount += 1;
    if (entry.ok) recentCorrect += 1;

    if (cat) {
      cat.recentAnswered += 1;
      if (entry.ok) cat.recentCorrect += 1;
    }
  }

  for (const catId of CATEGORY_ORDER) {
    const cat = categories[catId];
    cat.accuracy =
      cat.recentAnswered > 0 ? Math.round((cat.recentCorrect / cat.recentAnswered) * 100) : null;
  }

  const overallAccuracy = recentCount > 0 ? Math.round((recentCorrect / recentCount) * 100) : null;
  const totalAttempts = history?.totalAttempts || 0;
  const totalCumulativeCorrect = history?.totalCorrect || 0;
  const cumulativeAccuracy =
    totalAttempts > 0 ? Math.round((totalCumulativeCorrect / totalAttempts) * 100) : null;

  return {
    totalQuestions: questions.length,
    totalAnswered, // 全500問のうち解いたユニーク問題数
    recentCount, // 通常演習・直近100問の回答数（0〜100）
    recentCorrect, // 通常演習・直近100問の正解数
    overallAccuracy, // 通常演習・直近100問の総合正答率
    dueReviewCount: dueReviewQuestions.length,
    dueReviewQuestions,
    totalReviewCount: allReviewItems.length,
    upcomingReviewCount: allReviewItems.length - dueReviewQuestions.length,
    nextScheduledDate,
    allReviewItems,
    graduatedCount: history?.graduatedCount || 0,
    totalAttempts,
    cumulativeAccuracy,
    categories,
    categoryList: CATEGORY_ORDER.map((id) => categories[id])
  };
}

/**
 * 通常演習の直近100問をもとに合格可能性を判定する（30問未満はデータ収集中）
 */
export function evaluatePassLikelihood(stats) {
  const { recentCount, overallAccuracy, categoryList } = stats;

  // 0. 通常演習の回答がまだない場合
  if (recentCount === 0) {
    return {
      level: "unstarted",
      pillText: "未学習",
      pillVariant: "neutral",
      headline: "まずは通常演習で実力を測りましょう",
      detail:
        "通常演習の直近100問から、総合60%以上かつ3分野すべて30%以上で合格可能性を判定します（30問以上で確定）。",
      overallMet: null,
      overallStatusText: "未判定",
      categoriesMet: null,
      categoriesStatusText: "未判定"
    };
  }

  // 1. 通常演習の回答数が30問未満：合格圏内と断定せず「データ収集中」
  if (recentCount < MIN_EVALUATION_COUNT) {
    const remaining = MIN_EVALUATION_COUNT - recentCount;
    return {
      level: "collecting",
      pillText: "データ収集中",
      pillVariant: "info",
      headline: `データ収集中（あと${remaining}問で正確な判定）`,
      detail: `通常演習の直近${recentCount}問の正答率は${overallAccuracy}%（参考値）です。30問以上解くと合格可能性が確定します（復習モードの回答は判定スコアに含まれません）。`,
      overallMet: null,
      overallStatusText: `参考 ${overallAccuracy}%（あと${remaining}問）`,
      categoriesMet: null,
      categoriesStatusText: `30問以上で確定`
    };
  }

  const belowCutoff = categoryList.filter(
    (c) => c.accuracy !== null && c.accuracy < CUTOFF_CATEGORY_THRESHOLD
  );
  const unattempted = categoryList.filter((c) => c.recentAnswered === 0);
  const nearCutoff = categoryList.filter(
    (c) => c.accuracy !== null && c.accuracy >= CUTOFF_CATEGORY_THRESHOLD && c.accuracy < 45
  );

  const overallMet = overallAccuracy >= PASS_OVERALL_THRESHOLD;
  const overallStatusText = overallMet
    ? `達成（直近 ${overallAccuracy}%）`
    : `あと ${PASS_OVERALL_THRESHOLD - overallAccuracy}%`;

  let categoriesMet = null;
  let categoriesStatusText = "";
  if (belowCutoff.length > 0) {
    categoriesMet = false;
    categoriesStatusText = `${belowCutoff.map((c) => c.shortLabel).join("・")}が30%未満`;
  } else if (unattempted.length > 0) {
    categoriesMet = null;
    categoriesStatusText = `${unattempted.map((c) => c.shortLabel).join("・")}が未出題`;
  } else {
    categoriesMet = true;
    categoriesStatusText = "3分野すべて達成";
  }

  // 2. 足切りライン（30%未満）の分野がある場合
  if (belowCutoff.length > 0) {
    const names = belowCutoff.map((c) => c.label).join("・");
    const detail = overallMet
      ? `直近${recentCount}問の総合正答率は${overallAccuracy}%で基準以上ですが、ITパスポートでは1分野でも30%未満だと不合格になります。`
      : `直近${recentCount}問の総合正答率（${overallAccuracy}%）も60%未満です。まずは足切り回避のため、30%未満の分野を重点的に対策しましょう。`;

    return {
      level: "warn",
      pillText: "要対策",
      pillVariant: "warn",
      headline: `要対策（${names}が足切りライン未満）`,
      detail,
      overallMet,
      overallStatusText,
      categoriesMet,
      categoriesStatusText
    };
  }

  // 3. 直近100問に未出題の分野が残っている場合
  if (unattempted.length > 0) {
    const names = unattempted.map((c) => c.label).join("・");
    return {
      level: "partial",
      pillText: "判定中",
      pillVariant: "close",
      headline: `判定中（${names}が直近未演習）`,
      detail: `直近${recentCount}問の総合正答率は${overallAccuracy}%です。3分野すべての足切り判定を行うため、${names}にも取り組みましょう。`,
      overallMet,
      overallStatusText,
      categoriesMet,
      categoriesStatusText
    };
  }

  // 4. 3分野とも30%以上だが、総合60%未満
  if (!overallMet) {
    const gap = PASS_OVERALL_THRESHOLD - overallAccuracy;
    if (overallAccuracy >= 50) {
      return {
        level: "close",
        pillText: "あと少し",
        pillVariant: "close",
        headline: `あと少し！（合格ラインまであと${gap}%）`,
        detail: `直近${recentCount}問で3分野すべて足切り（30%）を突破しています。苦手分野の強化と間隔復習で合格圏内へ届きます。`,
        overallMet,
        overallStatusText,
        categoriesMet,
        categoriesStatusText
      };
    }

    return {
      level: "warn",
      pillText: "要対策",
      pillVariant: "warn",
      headline: `要対策（総合60%まであと${gap}%）`,
      detail: `直近${recentCount}問で3分野の足切りは回避できていますが、総合点の底上げが必要です。正答率の低い分野から着実に伸ばしましょう。`,
      overallMet,
      overallStatusText,
      categoriesMet,
      categoriesStatusText
    };
  }

  // 5. 合格基準達成（総合60%以上 かつ 3分野すべて30%以上）
  if (nearCutoff.length > 0) {
    const names = nearCutoff.map((c) => c.label).join("・");
    return {
      level: "pass",
      pillText: "合格圏内",
      pillVariant: "pass",
      headline: `合格圏内（${names}の強化でさらに安心）`,
      detail: `直近${recentCount}問で総合${overallAccuracy}%・全分野30%以上を達成しています。${names}が足切りラインに近めなので、補強しておくと盤石です。`,
      overallMet,
      overallStatusText,
      categoriesMet,
      categoriesStatusText
    };
  }

  const isStrong = overallAccuracy >= 80;
  return {
    level: "pass",
    pillText: isStrong ? "合格圏内・好調" : "合格圏内",
    pillVariant: "pass",
    headline: isStrong ? "合格圏内！安定した実力がついています" : "合格圏内！合格基準をクリアしています",
    detail: `通常演習の直近${recentCount}問で総合${overallAccuracy}%・3分野すべて30%以上を達成しています。本番比率のランダム演習と間隔復習で実力を維持しましょう。`,
    overallMet,
    overallStatusText,
    categoriesMet,
    categoriesStatusText
  };
}

/**
 * 現在の成績と復習予定から「今いちばん優先して取り組むべき学習」を自動提案する
 */
export function getStudyRecommendation(stats) {
  const {
    recentCount,
    totalAnswered,
    totalQuestions,
    overallAccuracy,
    dueReviewCount,
    categoryList
  } = stats;

  // 1. 通常演習がまだ0問
  if (recentCount === 0) {
    return {
      actionType: "random",
      categoryId: null,
      chipLabel: "全分野ランダム",
      chipCat: "all",
      title: "まずは本番比率ランダムで実力チェック",
      advice: `通常演習を30問以上解くと、直近100問ベースで3分野の弱点と合格可能性が正確に判定されます。`,
      ctaLabel: "全分野ランダムを解く"
    };
  }

  // 2. データ収集中（通常演習が30問未満）
  if (recentCount < MIN_EVALUATION_COUNT) {
    const remaining = MIN_EVALUATION_COUNT - recentCount;
    const unattempted = categoryList.filter((c) => c.recentAnswered === 0);
    if (unattempted.length > 0) {
      const target = unattempted[0];
      return {
        actionType: "category",
        categoryId: target.id,
        chipLabel: target.label,
        chipCat: target.id,
        title: `未演習の${target.label}でデータを集めよう`,
        advice: `正確な合格判定まであと${remaining}問です。まだ通常演習していない${target.label}を解いて、3分野のバランスを確認しましょう。`,
        ctaLabel: `${target.label}を今すぐ解く`
      };
    }

    return {
      actionType: "random",
      categoryId: null,
      chipLabel: `あと${remaining}問`,
      chipCat: "all",
      title: `あと${remaining}問の通常演習で合格判定が確定`,
      advice: `現在の参考正答率は${overallAccuracy}%です。本番比率（35:20:45）の全分野ランダムで通常演習を30問まで進めましょう。`,
      ctaLabel: "全分野ランダムを解く"
    };
  }

  // 3. 足切りライン（30%未満）の分野を最優先
  const belowCutoff = categoryList
    .filter((c) => c.accuracy !== null && c.accuracy < CUTOFF_CATEGORY_THRESHOLD)
    .sort((a, b) => a.accuracy - b.accuracy);

  if (belowCutoff.length > 0) {
    const target = belowCutoff[0];
    return {
      actionType: "category",
      categoryId: target.id,
      chipLabel: target.label,
      chipCat: target.id,
      title: `最優先：${target.label}の足切りラインを突破しよう`,
      advice: `直近の${target.label}正答率が${target.accuracy}%で足切り基準（30%）未満です。この分野を集中演習して基礎を固めるのが合格への最短ルートです。`,
      ctaLabel: `${target.label}を今すぐ解く`
    };
  }

  // 4. 直近100問に未出題の分野がある場合
  const unattempted = categoryList.filter((c) => c.recentAnswered === 0);
  if (unattempted.length > 0) {
    const target = unattempted[0];
    return {
      actionType: "category",
      categoryId: target.id,
      chipLabel: target.label,
      chipCat: target.id,
      title: `直近未演習の${target.label}にチャレンジ`,
      advice: `直近100問に${target.label}の履歴がありません。全3分野で30%以上を確認するため、${target.label}を解きましょう。`,
      ctaLabel: `${target.label}を今すぐ解く`
    };
  }

  // 5. 足切りに近い分野（30%〜49%）がある場合
  const nearCutoff = categoryList
    .filter((c) => c.accuracy !== null && c.accuracy < NEAR_CUTOFF_THRESHOLD)
    .sort((a, b) => a.accuracy - b.accuracy);

  if (nearCutoff.length > 0) {
    const target = nearCutoff[0];
    return {
      actionType: "category",
      categoryId: target.id,
      chipLabel: target.label,
      chipCat: target.id,
      title: `${target.label}を補強して足切りリスクを減らそう`,
      advice: `直近の${target.label}正答率は${target.accuracy}%で、足切りライン（30%）に近めです。安定して50%以上を取れるよう演習を重ねましょう。`,
      ctaLabel: `${target.label}を今すぐ解く`
    };
  }

  // 6. 総合60%未満の場合：最も正答率が低い分野を提案
  if (overallAccuracy < PASS_OVERALL_THRESHOLD) {
    const lowest = [...categoryList].sort((a, b) => a.accuracy - b.accuracy)[0];
    return {
      actionType: "category",
      categoryId: lowest.id,
      chipLabel: lowest.label,
      chipCat: lowest.id,
      title: `伸びしろが大きい${lowest.label}を集中対策`,
      advice: `直近の総合正答率は${overallAccuracy}%です。3分野の中で最も低い${lowest.label}（${lowest.accuracy}%）を伸ばすと効率よく合格ライン60%に届きます。`,
      ctaLabel: `${lowest.label}を今すぐ解く`
    };
  }

  // 7. 合格圏内で、今日復習できる問題がある場合
  if (dueReviewCount > 0) {
    return {
      actionType: "review",
      categoryId: null,
      chipLabel: `今日復習 ${dueReviewCount}問`,
      chipCat: "review",
      title: `今日の要復習（${dueReviewCount}問）で弱点を定着させよう`,
      advice: `合格圏内（直近${overallAccuracy}%）をキープ中！復習予定日を迎えた${dueReviewCount}問を解き直し、3回連続正解で完全克服を目指しましょう。`,
      ctaLabel: `今日の復習（${dueReviewCount}問）を始める`
    };
  }

  // 8. 合格圏内・今日の復習も完了済みで、未演習問題が残っている場合
  if (totalAnswered < totalQuestions) {
    const mostUnanswered = [...categoryList].sort(
      (a, b) => (b.total - b.answered) - (a.total - a.answered)
    )[0];
    const restCount = mostUnanswered.total - mostUnanswered.answered;
    return {
      actionType: "category",
      categoryId: mostUnanswered.id,
      chipLabel: mostUnanswered.label,
      chipCat: mostUnanswered.id,
      title: `${mostUnanswered.label}の未演習問題（あと${restCount}問）に挑戦`,
      advice: `今日の復習は完了し、合格圏内を維持しています！未演習の${mostUnanswered.label}にも取り組んで全${totalQuestions}問の網羅率を高めましょう。`,
      ctaLabel: `${mostUnanswered.label}を今すぐ解く`
    };
  }

  // 9. 全問網羅＆合格圏内＆復習クリア
  return {
    actionType: "random",
    categoryId: null,
    chipLabel: "合格圏内",
    chipCat: "all",
    title: "本番比率ランダムで実力をキープ",
    advice: `全${totalQuestions}問を網羅し、合格圏内を維持しています。スキマ時間に本番比率（35:20:45）のランダム演習で記憶を定着させましょう。`,
    ctaLabel: "全分野ランダムで総仕上げ"
  };
}

/**
 * 問題データの収録数に関わらず、本番試験の割合（ストラテジ35%・マネジメント20%・テクノロジ45%）
 * に従って各分野の出題数を算出する（最大剰余法）。
 */
export function calculateExamRatioCounts(questions, requestedCount = 20) {
  const available = {
    strategy: 0,
    management: 0,
    technology: 0
  };

  for (const q of questions) {
    if (Object.prototype.hasOwnProperty.call(available, q.category)) {
      available[q.category] += 1;
    }
  }

  const activeCategories = CATEGORY_ORDER.filter((id) => available[id] > 0);
  if (activeCategories.length === 0) {
    return { total: 0, counts: { strategy: 0, management: 0, technology: 0 } };
  }

  const weightSum = activeCategories.reduce((sum, id) => sum + EXAM_RATIO[id], 0);
  const weights = {};
  for (const id of activeCategories) {
    weights[id] = EXAM_RATIO[id] / weightSum;
  }

  const totalAvailable = activeCategories.reduce((sum, id) => sum + available[id], 0);
  let ratioMax = Math.min(
    ...activeCategories.map((id) => Math.floor(available[id] / weights[id]))
  );
  if (ratioMax < 1) {
    ratioMax = Math.min(totalAvailable, activeCategories.length);
  }

  const targetTotal =
    requestedCount && requestedCount > 0
      ? Math.min(requestedCount, ratioMax, totalAvailable)
      : Math.min(ratioMax, totalAvailable);

  const counts = { strategy: 0, management: 0, technology: 0 };
  const quotas = activeCategories.map((id) => {
    const exact = targetTotal * weights[id];
    const base = Math.min(Math.floor(exact), available[id]);
    counts[id] = base;
    return {
      id,
      remainder: exact - Math.floor(exact),
      weight: weights[id]
    };
  });

  let assigned = activeCategories.reduce((sum, id) => sum + counts[id], 0);
  let remaining = targetTotal - assigned;

  quotas.sort((a, b) => {
    if (Math.abs(b.remainder - a.remainder) > 1e-9) {
      return b.remainder - a.remainder;
    }
    return b.weight - a.weight;
  });

  while (remaining > 0) {
    let progressed = false;
    for (const item of quotas) {
      if (remaining <= 0) break;
      if (counts[item.id] < available[item.id]) {
        counts[item.id] += 1;
        remaining -= 1;
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  const finalTotal = counts.strategy + counts.management + counts.technology;
  return { total: finalTotal, counts };
}

/**
 * 本番試験の比率（ストラテジ35%・マネジメント20%・テクノロジ45%）に従って
 * 各分野からランダム抽出し、全体をシャッフルした出題キューを作成する。
 */
export function buildExamRatioQueue(questions, requestedCount, shuffleFn) {
  const { counts } = calculateExamRatioCounts(questions, requestedCount);
  const pools = {
    strategy: [],
    management: [],
    technology: []
  };

  for (const q of questions) {
    if (pools[q.category]) {
      pools[q.category].push(q);
    }
  }

  const selected = [];
  for (const id of CATEGORY_ORDER) {
    const shuffledPool = shuffleFn(pools[id]);
    selected.push(...shuffledPool.slice(0, counts[id]));
  }

  return shuffleFn(selected);
}
