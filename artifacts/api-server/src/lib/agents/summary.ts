import { type DataSnapshot, monthToQuarter, formatDollars, RULES } from "./shared";
import { type SentinelResult } from "./sentinel";
import { type AssumptionRow } from "./assumptionRegistry";
import { type RateRecommendation } from "./rateAdjustment";
import { type VarianceAttribution } from "./varianceAttribution";
import { type OutcomeLearningResult } from "./outcomes";

// ──────────────────────────────────────────────────────────────────────────
// Agent Center summary — the console header KPIs plus a status card per agent.
// All counts are derived from the live agent outputs so the console always
// agrees with the individual agent pages.
// ──────────────────────────────────────────────────────────────────────────

export type AgentId = "sentinel" | "rate-adjustment" | "variance-attribution" | "outcome-learning";

export interface AgentCard {
  id: AgentId;
  name: string;
  tagline: string;
  status: "ATTENTION" | "ACTIVE" | "NOMINAL";
  headline: string; // primary metric, e.g. "3 open findings"
  subline: string; // supporting context
  lastRun: string; // ISO
}

export interface AgentCenterHeader {
  openFindings: number;
  criticalFindings: number;
  approvalsNeeded: number; // open rate recommendations
  assumptionsAtRisk: number; // ACTION_NEEDED assumptions
  materialExposureDollars: number; // sum |variance| of current-quarter material alerts
  decisionAccuracyPct: number;
}

export interface AgentCenterResult {
  quarter: string;
  quarterLabel: string;
  lastRun: string;
  header: AgentCenterHeader;
  agents: AgentCard[];
}

export function buildAgentCenter(args: {
  snap: DataSnapshot;
  sentinel: SentinelResult;
  assumptions: AssumptionRow[];
  recommendations: RateRecommendation[];
  attributions: VarianceAttribution[];
  outcomes: OutcomeLearningResult;
}): AgentCenterResult {
  const { snap, sentinel, assumptions, recommendations, attributions, outcomes } = args;
  const { quarter, quarterLabel } = monthToQuarter(snap.latestMonth);
  const lastRun = new Date().toISOString();

  const openRecs = recommendations.filter((r) => r.status === "OPEN");
  const inReviewRecs = recommendations.filter((r) => r.status === "IN_REVIEW");
  const atRisk = assumptions.filter((a) => a.status === "ACTION_NEEDED");

  const materialExposureDollars = snap.cells
    .filter(
      (c) =>
        c.quarter === quarter &&
        Math.abs(c.varianceDollars) > RULES.MATERIAL_SHOCK_DOLLARS &&
        Math.abs(c.variancePct) > RULES.MATERIAL_SHOCK_PCT,
    )
    .reduce((s, c) => s + Math.abs(c.varianceDollars), 0);

  const header: AgentCenterHeader = {
    openFindings: sentinel.findings.length,
    criticalFindings: sentinel.bySeverity.critical,
    approvalsNeeded: openRecs.length,
    assumptionsAtRisk: atRisk.length,
    materialExposureDollars,
    decisionAccuracyPct: outcomes.stats.accuracyPct,
  };

  const topRec = openRecs[0] ?? recommendations[0];

  const agents: AgentCard[] = [
    {
      id: "sentinel",
      name: "Reserve Sentinel",
      tagline: "Always-on rules engine scanning every assumption for risk signals.",
      status: sentinel.bySeverity.critical > 0 ? "ATTENTION" : sentinel.findings.length > 0 ? "ACTIVE" : "NOMINAL",
      headline: `${sentinel.findings.length} open finding${sentinel.findings.length === 1 ? "" : "s"}`,
      subline:
        sentinel.bySeverity.critical > 0
          ? `${sentinel.bySeverity.critical} critical, ${sentinel.bySeverity.high} high across 5 checks`
          : `${sentinel.bySeverity.high} high, ${sentinel.bySeverity.medium} medium across 5 checks`,
      lastRun: sentinel.lastRun,
    },
    {
      id: "rate-adjustment",
      name: "Rate Adjustment",
      tagline: "Recommends rebaselined reserve rates when drift turns structural.",
      status: openRecs.length > 0 ? "ATTENTION" : "NOMINAL",
      headline:
        recommendations.length > 0
          ? `${openRecs.length} awaiting approval`
          : "No rate changes recommended",
      subline: topRec
        ? `Top: ${topRec.productName} ${topRec.reserveCategoryLabel} ${topRec.changeBps >= 0 ? "+" : ""}${topRec.changeBps.toFixed(0)}bps (${formatDollars(topRec.catchUpDollars)})`
        : "All assumptions within tolerance",
      lastRun,
    },
    {
      id: "variance-attribution",
      name: "Variance Attribution",
      tagline: "Decomposes every material variance into its underlying drivers.",
      status: attributions.length > 0 ? "ACTIVE" : "NOMINAL",
      headline: `${attributions.length} variance${attributions.length === 1 ? "" : "s"} analyzed`,
      subline: `${quarterLabel} material alerts attributed to volume / price / rate / mix / timing`,
      lastRun,
    },
    {
      id: "outcome-learning",
      name: "Outcome Learning",
      tagline: "Tracks how past reserve decisions actually played out.",
      status: "ACTIVE",
      headline: `${outcomes.stats.accuracyPct.toFixed(0)}% decision accuracy`,
      subline: `${outcomes.stats.total} decisions tracked — ${outcomes.stats.correct} correct, ${outcomes.stats.overReserved} over, ${outcomes.stats.underReserved} under`,
      lastRun,
    },
  ];

  // Mark in-review as ATTENTION-adjacent context on the rate card subline.
  if (inReviewRecs.length > 0) {
    const rateCard = agents.find((a) => a.id === "rate-adjustment");
    if (rateCard && openRecs.length === 0) {
      rateCard.status = "ACTIVE";
      rateCard.headline = `${inReviewRecs.length} in review`;
    }
  }

  return { quarter, quarterLabel, lastRun, header, agents };
}
