import { db } from "@workspace/db";
import { decisionOutcomesTable } from "@workspace/db";
import type { DecisionOutcome } from "@workspace/db";

// ──────────────────────────────────────────────────────────────────────────
// Outcome Learning Agent — institutional memory. Scores the quality of past
// approved reserve decisions and exposes "what happened last time" lookups so
// the Rate Adjustment Agent and reviewers can calibrate against history.
// ──────────────────────────────────────────────────────────────────────────

export interface OutcomeRecord {
  id: number;
  quarter: string;
  quarterLabel: string;
  productCode: string;
  productName: string;
  reserveCategory: string;
  reserveCategoryLabel: string;
  recommendation: string;
  approvedAction: string;
  approvedAmountDollars: number;
  approver: string;
  approvalDateLabel: string;
  actualOutcome: string;
  varianceAfterDecisionBps: number;
  decisionQuality: string;
  notes: string;
}

export interface OutcomeStats {
  total: number;
  correct: number;
  overReserved: number;
  underReserved: number;
  stillEvaluating: number;
  accuracyPct: number; // correct / scored (excludes still-evaluating)
  avgResidualDriftBps: number; // mean |variance after decision|
}

function toRecord(o: DecisionOutcome): OutcomeRecord {
  return {
    id: o.id,
    quarter: o.quarter,
    quarterLabel: o.quarterLabel,
    productCode: o.productCode,
    productName: o.productName,
    reserveCategory: o.reserveCategory,
    reserveCategoryLabel: o.reserveCategory.replace(/_/g, " "),
    recommendation: o.recommendation,
    approvedAction: o.approvedAction,
    approvedAmountDollars: o.approvedAmountDollars,
    approver: o.approver,
    approvalDateLabel: o.approvalDateLabel,
    actualOutcome: o.actualOutcome,
    varianceAfterDecisionBps: o.varianceAfterDecisionBps,
    decisionQuality: o.decisionQuality,
    notes: o.notes,
  };
}

export function computeStats(records: OutcomeRecord[]): OutcomeStats {
  const total = records.length;
  const correct = records.filter((r) => r.decisionQuality === "CORRECT").length;
  const overReserved = records.filter((r) => r.decisionQuality === "OVER_RESERVED").length;
  const underReserved = records.filter((r) => r.decisionQuality === "UNDER_RESERVED").length;
  const stillEvaluating = records.filter((r) => r.decisionQuality === "STILL_EVALUATING").length;
  const scored = total - stillEvaluating;
  const accuracyPct = scored > 0 ? (correct / scored) * 100 : 0;
  const avgResidualDriftBps =
    total > 0 ? records.reduce((s, r) => s + Math.abs(r.varianceAfterDecisionBps), 0) / total : 0;
  return { total, correct, overReserved, underReserved, stillEvaluating, accuracyPct, avgResidualDriftBps };
}

export interface OutcomeLearningResult {
  outcomes: OutcomeRecord[];
  stats: OutcomeStats;
}

export async function buildOutcomeLearning(): Promise<OutcomeLearningResult> {
  const rows = await db.select().from(decisionOutcomesTable);
  const outcomes = rows
    .map(toRecord)
    .sort((a, b) => (a.quarter < b.quarter ? 1 : a.quarter > b.quarter ? -1 : 0));
  return { outcomes, stats: computeStats(outcomes) };
}
