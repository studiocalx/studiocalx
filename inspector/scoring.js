// Deterministic, evidence-only score aggregation for Website Inspector.
// Input observations must be produced by verified retrieval rules. This module
// does not fetch URLs, inspect HTML, or infer missing evidence.

export const SCORE_DOMAINS = [
  { id: "design-usability", label: "デザイン・使いやすさ", weight: 25 },
  { id: "information-content", label: "情報設計・コンテンツ", weight: 25 },
  { id: "acquisition-marketing", label: "集客・マーケティング", weight: 25 },
  { id: "inquiry-conversion", label: "問い合わせ・行動導線", weight: 25 },
];

const VALID_STATUSES = new Set([
  "confirmed",
  "needs-review",
  "not-applicable",
  "unverified",
]);

const MIN_APPLICABLE_CHECKS = 3;

/**
 * Aggregate item-level deterministic observations into a provisional score.
 *
 * Each check must contain:
 * - id: stable rule identifier
 * - domain: one of SCORE_DOMAINS ids
 * - status: confirmed | needs-review | not-applicable | unverified
 * - evidence: { page, selector, value, retrievalStatus }
 * - reason: required for not-applicable or unverified checks
 *
 * "confirmed" earns 5 raw points. "needs-review" earns 0.
 * Not-applicable and unverified checks are excluded from the denominator.
 */
export function calculateInspectorScore(checks) {
  if (!Array.isArray(checks)) {
    throw new TypeError("checks must be an array");
  }

  const ids = new Set();
  const normalized = checks.map((check) => {
    if (!check || typeof check !== "object") {
      throw new TypeError("each check must be an object");
    }
    if (!SCORE_DOMAINS.some((domain) => domain.id === check.domain)) {
      throw new TypeError(`unknown score domain: ${check.domain}`);
    }
    if (typeof check.id !== "string" || !check.id.trim() || ids.has(check.id)) {
      throw new TypeError("check ids must be non-empty and unique");
    }
    ids.add(check.id);
    if (!VALID_STATUSES.has(check.status)) {
      throw new TypeError(`invalid status for check ${check.id}`);
    }
    if (!check.evidence || typeof check.evidence !== "object") {
      throw new TypeError(`check ${check.id} requires evidence metadata`);
    }
    if (
      (check.status === "not-applicable" || check.status === "unverified") &&
      !(typeof check.reason === "string" && check.reason.trim())
    ) {
      throw new TypeError(`check ${check.id} requires an exclusion reason`);
    }

    return {
      id: check.id,
      domain: check.domain,
      status: check.status,
      evidence: check.evidence,
      reason: check.reason ?? null,
      points: check.status === "confirmed" ? 5 : 0,
      counted: check.status === "confirmed" || check.status === "needs-review",
    };
  });

  const domains = SCORE_DOMAINS.map((domain) => {
    const items = normalized.filter((check) => check.domain === domain.id);
    const applicable = items.filter((check) => check.counted);
    const rawPoints = applicable.reduce((sum, check) => sum + check.points, 0);
    const maximum = applicable.length * 5;
    const score = applicable.length >= MIN_APPLICABLE_CHECKS
      ? Math.round((rawPoints / maximum) * domain.weight)
      : null;

    return {
      id: domain.id,
      label: domain.label,
      weight: domain.weight,
      score,
      applicableChecks: applicable.length,
      totalChecks: items.length,
      checks: items,
    };
  });

  const scoreAvailable = domains.every((domain) => domain.score !== null);
  return {
    version: "provisional-2026-12-01",
    label: "公開ページの簡易点検スコア",
    status: "provisional",
    score: scoreAvailable
      ? domains.reduce((sum, domain) => sum + domain.score, 0)
      : null,
    scoreAvailable,
    unavailableReason: scoreAvailable
      ? null
      : "いずれかの領域で、採点に使える確認項目が3件未満です。",
    domains,
    checks: normalized,
  };
}
