/**
 * 成績集計・合格可能性判定・学習アドバイス生成モジュール
 * ITパスポート合格基準：総合評価 60%以上 かつ 3分野すべて 30%以上
 */

export const CATEGORY_ORDER = ["strategy", "management", "technology"];
export const EXAM_RATIO = {
  strategy: 0.35,
  management: 0.20,
  technology: 0.45
};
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

/**
 * 問題一覧と学習履歴から、全体および分野別の成績を集計する
 */
export function computeStats(questions, categoryMetaMap, history) {
  const records = history?.records || {};
  const categories = {};

  for (const catId of CATEGORY_ORDER) {
    const meta = (categoryMetaMap && categoryMetaMap[catId]) || DEFAULT_CATEGORY_META[catId];
    categories[catId] = {
      id: catId,
      label: meta.label,
      shortLabel: meta.shortLabel || meta.label,
      description: meta.description || "",
      total: 0,
      answered: 0,
      correct: 0,
      wrong: 0,
      accuracy: null
    };
  }

  const wrongQuestions = [];
  let totalAnswered = 0;
  let totalCorrect = 0;

  for (const q of questions) {
    const cat = categories[q.category];
    if (cat) {
      cat.total += 1;
    }
    const rec = records[q.id];
    if (rec && rec.lastResult) {
      totalAnswered += 1;
      if (cat) cat.answered += 1;

      if (rec.lastResult === "correct") {
        totalCorrect += 1;
        if (cat) cat.correct += 1;
      } else {
        wrongQuestions.push(q);
        if (cat) cat.wrong += 1;
      }
    }
  }

  for (const catId of CATEGORY_ORDER) {
    const cat = categories[catId];
    cat.accuracy = cat.answered > 0 ? Math.round((cat.correct / cat.answered) * 100) : null;
  }

  const overallAccuracy = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : null;
  const totalAttempts = history?.totalAttempts || 0;
  const totalCumulativeCorrect = history?.totalCorrect || 0;
  const cumulativeAccuracy =
    totalAttempts > 0 ? Math.round((totalCumulativeCorrect / totalAttempts) * 100) : null;

  return {
    totalQuestions: questions.length,
    totalAnswered,
    totalCorrect,
    wrongCount: wrongQuestions.length,
    wrongQuestions,
    overallAccuracy,
    totalAttempts,
    cumulativeAccuracy,
    categories,
    categoryList: CATEGORY_ORDER.map((id) => categories[id])
  };
}

/**
 * ITパスポート試験の合格基準をもとに現在の合格可能性を判定する
 */
export function evaluatePassLikelihood(stats) {
  const { totalAnswered, totalQuestions, overallAccuracy, categoryList } = stats;

  if (totalAnswered === 0) {
    return {
      level: "unstarted",
      pillText: "未学習",
      pillVariant: "neutral",
      headline: "まずは問題を解いて実力を測りましょう",
      detail: "総合60%以上、かつ3分野すべて30%以上がITパスポートの合格基準です。",
      overallMet: null,
      overallStatusText: "未判定",
      categoriesMet: null,
      categoriesStatusText: "未判定"
    };
  }

  const belowCutoff = categoryList.filter(
    (c) => c.accuracy !== null && c.accuracy < CUTOFF_CATEGORY_THRESHOLD
  );
  const unattempted = categoryList.filter((c) => c.answered === 0);
  const nearCutoff = categoryList.filter(
    (c) =>
      c.accuracy !== null &&
      c.accuracy >= CUTOFF_CATEGORY_THRESHOLD &&
      c.accuracy < 45
  );

  const overallMet = overallAccuracy >= PASS_OVERALL_THRESHOLD;
  const overallStatusText = overallMet
    ? `達成（現在 ${overallAccuracy}%）`
    : `あと ${PASS_OVERALL_THRESHOLD - overallAccuracy}%`;

  let categoriesMet = null;
  let categoriesStatusText = "";
  if (belowCutoff.length > 0) {
    categoriesMet = false;
    categoriesStatusText = `${belowCutoff.map((c) => c.shortLabel).join("・")}が30%未満`;
  } else if (unattempted.length > 0) {
    categoriesMet = null;
    categoriesStatusText = `${unattempted.map((c) => c.shortLabel).join("・")}が未演習`;
  } else {
    categoriesMet = true;
    categoriesStatusText = "3分野すべて達成";
  }

  // 1. 足切りライン（30%未満）の分野がある場合
  if (belowCutoff.length > 0) {
    const names = belowCutoff.map((c) => c.label).join("・");
    const detail = overallMet
      ? `総合正答率は${overallAccuracy}%で基準以上ですが、ITパスポートでは1分野でも30%未満だと不合格になります。`
      : `総合正答率（${overallAccuracy}%）も60%未満です。まずは足切り回避のため、30%未満の分野を重点的に対策しましょう。`;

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

  // 2. 未演習の分野が残っている場合
  if (unattempted.length > 0) {
    const names = unattempted.map((c) => c.label).join("・");
    return {
      level: "partial",
      pillText: "判定中",
      pillVariant: "close",
      headline: `判定中（${names}が未演習）`,
      detail: `現在の総合正答率は${overallAccuracy}%です。3分野すべての足切り判定を行うため、未演習の分野にも挑戦してみましょう。`,
      overallMet,
      overallStatusText,
      categoriesMet,
      categoriesStatusText
    };
  }

  // 3. 3分野とも30%以上だが、総合60%未満
  if (!overallMet) {
    const gap = PASS_OVERALL_THRESHOLD - overallAccuracy;
    if (overallAccuracy >= 50) {
      return {
        level: "close",
        pillText: "あと少し",
        pillVariant: "close",
        headline: `あと少し！（合格ラインまであと${gap}%）`,
        detail: "3分野すべて足切りライン（30%）を超えています。苦手分野の強化や間違い復習で合格圏内へ届きます。",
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
      detail: "3分野とも足切りは回避できていますが、総合点の底上げが必要です。正答率の低い分野から着実に伸ばしましょう。",
      overallMet,
      overallStatusText,
      categoriesMet,
      categoriesStatusText
    };
  }

  // 4. 合格基準達成（総合60%以上 かつ 3分野すべて30%以上）
  if (nearCutoff.length > 0) {
    const names = nearCutoff.map((c) => c.label).join("・");
    return {
      level: "pass",
      pillText: "合格圏内",
      pillVariant: "pass",
      headline: `合格圏内（${names}の強化でさらに安心）`,
      detail: `総合${overallAccuracy}%・全分野30%以上を達成しています。ただし${names}が足切りラインに近めなので、念のため補強しておくと盤石です。`,
      overallMet,
      overallStatusText,
      categoriesMet,
      categoriesStatusText
    };
  }

  const remaining = totalQuestions - totalAnswered;
  const isStrong = overallAccuracy >= 80;

  return {
    level: "pass",
    pillText: isStrong ? "合格圏内・好調" : "合格圏内",
    pillVariant: "pass",
    headline: isStrong ? "合格圏内！安定した実力がついています" : "合格圏内！合格基準をクリアしています",
    detail:
      remaining > 0
        ? `現在の成績は合格基準を満たしています。残りの未演習問題（あと${remaining}問）にも取り組んで網羅率を高めましょう。`
        : "総合60%以上・3分野すべて30%以上の合格ラインを達成しています。復習とランダム演習で知識を定着させましょう。",
    overallMet,
    overallStatusText,
    categoriesMet,
    categoriesStatusText
  };
}

/**
 * 現在の成績から「今いちばん優先して取り組むべき学習」を自動提案する
 */
export function getStudyRecommendation(stats) {
  const { totalAnswered, totalQuestions, overallAccuracy, wrongCount, categoryList } = stats;

  // 1. まだ1問も解いていない場合
  if (totalAnswered === 0) {
    return {
      actionType: "random",
      categoryId: null,
      chipLabel: "全分野ランダム",
      chipCat: "all",
      title: "まずは全分野ランダムで実力チェック",
      advice: `全${totalQuestions}問をひと通り解くと、3分野の得意・苦手と合格可能性が自動で判定されます。`,
      ctaLabel: "全分野ランダムを解く"
    };
  }

  // 2. 足切りライン（30%未満）の分野を最優先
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
      advice: `${target.label}の正答率が${target.accuracy}%で、足切り基準（30%）を下回っています。まずこの分野の解説を読みながら解き直すのが合格への最短ルートです。`,
      ctaLabel: `${target.label}を今すぐ解く`
    };
  }

  // 3. 未演習の分野がある場合
  const unattempted = categoryList.filter((c) => c.answered === 0);
  if (unattempted.length > 0) {
    const target = unattempted[0];
    return {
      actionType: "category",
      categoryId: target.id,
      chipLabel: target.label,
      chipCat: target.id,
      title: `未演習の${target.label}にチャレンジ`,
      advice: `ITパスポートは3分野すべてで30%以上が必要です。まだ取り組んでいない${target.label}を解いて、正確な合格判定を出しましょう。`,
      ctaLabel: `${target.label}を今すぐ解く`
    };
  }

  // 4. 足切りに近い分野（30%〜49%）がある場合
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
      advice: `${target.label}の正答率は${target.accuracy}%で、足切りライン（30%）にやや近めです。本番での失点を防ぐため、いまのうちに50%以上を目指しましょう。`,
      ctaLabel: `${target.label}を今すぐ解く`
    };
  }

  // 5. 総合60%未満の場合：最も正答率が低い分野を提案
  if (overallAccuracy < PASS_OVERALL_THRESHOLD) {
    const lowest = [...categoryList].sort((a, b) => a.accuracy - b.accuracy)[0];
    return {
      actionType: "category",
      categoryId: lowest.id,
      chipLabel: lowest.label,
      chipCat: lowest.id,
      title: `伸びしろが大きい${lowest.label}を集中対策`,
      advice: `現在の総合正答率は${overallAccuracy}%です。3分野の中で最も正答率が低い${lowest.label}（${lowest.accuracy}%）を伸ばすと、効率よく合格ライン60%に届きます。`,
      ctaLabel: `${lowest.label}を今すぐ解く`
    };
  }

  // 6. 合格圏内だが間違えた問題が残っている場合
  if (wrongCount > 0) {
    return {
      actionType: "review",
      categoryId: null,
      chipLabel: `要復習 ${wrongCount}問`,
      chipCat: "review",
      title: "間違えた問題だけ復習して弱点をゼロに",
      advice: `合格圏内（総合${overallAccuracy}%）に入っています！直近で間違えた${wrongCount}問だけをピンポイントで解き直すと、知識がぐっと定着します。`,
      ctaLabel: `間違えた${wrongCount}問を復習する`
    };
  }

  // 7. 間違えた問題はないが、まだ未演習の問題が残っている場合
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
      advice: `演習済みの問題はすべて正解できています！まだ解いていない${mostUnanswered.label}の問題にも取り組んで、出題範囲を広げましょう。`,
      ctaLabel: `${mostUnanswered.label}を今すぐ解く`
    };
  }

  // 8. 全問正解で完全マスター状態
  return {
    actionType: "random",
    categoryId: null,
    chipLabel: "全問クリア",
    chipCat: "all",
    title: "全問正解達成！ランダム演習で記憶をキープ",
    advice: `収録されている全${totalQuestions}問をマスターしています。忘却を防ぐために、スキマ時間にランダム出題で総仕上げを続けましょう。`,
    ctaLabel: "全分野ランダムで総仕上げ"
  };
}

/**
 * 問題データの収録数に関わらず、本番試験の割合（ストラテジ35%・マネジメント20%・テクノロジ45%）
 * に従って各分野の出題数を算出する（最大剰余法）。
 *
 * いずれかの分野の収録数が少ない場合は、本番比率を崩さない最大出題数に自動調整します。
 *
 * @param {Array} questions 全問題配列
 * @param {number|null} requestedCount 希望出題数（null の場合は比率維持できる最大数）
 * @returns {{ total: number, counts: { strategy: number, management: number, technology: number } }}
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

  // 有効な分野の比率を正規化（通常は3分野すべて存在するため 0.35 / 0.20 / 0.45 そのまま）
  const weightSum = activeCategories.reduce((sum, id) => sum + EXAM_RATIO[id], 0);
  const weights = {};
  for (const id of activeCategories) {
    weights[id] = EXAM_RATIO[id] / weightSum;
  }

  // 比率を厳密に保ったまま重複なしで抽出できる最大出題数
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

  // 最大剰余法（Hamilton方式）で整数配分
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

  // 端数が大きい分野から1問ずつ追加（同値の場合は本番比率が高い分野を優先）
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

