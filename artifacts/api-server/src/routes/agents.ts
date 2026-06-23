import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { agentRecommendationsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  loadSnapshot,
  runSentinel,
  buildAlertIndex,
  buildAssumptionRegistry,
  getAssumption,
  buildRateRecommendations,
  getRateRecommendation,
  buildVarianceAttributions,
  getAttributionForAlert,
  buildOutcomeLearning,
  buildAgentCenter,
  type RecommendationStatus,
} from "../lib/agents";

const router: IRouter = Router();

const VALID_STATUSES: RecommendationStatus[] = ["OPEN", "ACCEPTED", "DISMISSED", "IN_REVIEW"];

// ──────────────────────────────────────────────────────────────────────────
// GET /agents — Agent Center console summary
// ──────────────────────────────────────────────────────────────────────────
router.get("/agents", async (_req, res) => {
  const snap = await loadSnapshot();
  const alertIndex = await buildAlertIndex(snap);
  const sentinel = runSentinel(snap, alertIndex);
  const assumptions = buildAssumptionRegistry(snap);
  const recommendations = await buildRateRecommendations(snap);
  const attributions = await buildVarianceAttributions(snap);
  const outcomes = await buildOutcomeLearning();

  const center = buildAgentCenter({
    snap,
    sentinel,
    assumptions,
    recommendations,
    attributions,
    outcomes,
  });
  res.json(center);
});

// ──────────────────────────────────────────────────────────────────────────
// GET /agents/sentinel — Reserve Sentinel rules-engine findings
// ──────────────────────────────────────────────────────────────────────────
router.get("/agents/sentinel", async (_req, res) => {
  const snap = await loadSnapshot();
  const alertIndex = await buildAlertIndex(snap);
  res.json(runSentinel(snap, alertIndex));
});

// ──────────────────────────────────────────────────────────────────────────
// GET /agents/assumptions — Assumption Registry
// ──────────────────────────────────────────────────────────────────────────
router.get("/agents/assumptions", async (_req, res) => {
  const snap = await loadSnapshot();
  res.json(buildAssumptionRegistry(snap));
});

// GET /agents/assumptions/:productCode/:reserveCategory — single assumption
router.get(
  "/agents/assumptions/:productCode/:reserveCategory",
  async (req, res): Promise<void> => {
    const snap = await loadSnapshot();
    const key = `${req.params.productCode}|${req.params.reserveCategory}`;
    const row = getAssumption(snap, key);
    if (!row) {
      res.status(404).json({ error: "Assumption not found" });
      return;
    }
    res.json(row);
  },
);

// ──────────────────────────────────────────────────────────────────────────
// GET /agents/rate-recommendations — Rate Adjustment Agent
// ──────────────────────────────────────────────────────────────────────────
router.get("/agents/rate-recommendations", async (_req, res) => {
  const snap = await loadSnapshot();
  res.json(await buildRateRecommendations(snap));
});

// GET /agents/rate-recommendations/:productCode/:reserveCategory — single
router.get(
  "/agents/rate-recommendations/:productCode/:reserveCategory",
  async (req, res): Promise<void> => {
    const snap = await loadSnapshot();
    const recKey = `${req.params.productCode}|${req.params.reserveCategory}`;
    const rec = await getRateRecommendation(snap, recKey);
    if (!rec) {
      res.status(404).json({ error: "Recommendation not found" });
      return;
    }
    res.json(rec);
  },
);

// POST /agents/rate-recommendations/:productCode/:reserveCategory/decision
// Persist the decision overlay (accept / dismiss / mark in-review) and return
// the merged recommendation.
router.post(
  "/agents/rate-recommendations/:productCode/:reserveCategory/decision",
  async (req, res): Promise<void> => {
    const { productCode, reserveCategory } = req.params;
    const recKey = `${productCode}|${reserveCategory}`;

    const body = req.body as {
      status?: unknown;
      decidedBy?: unknown;
      note?: unknown;
    };
    const status = body.status;
    if (typeof status !== "string" || !VALID_STATUSES.includes(status as RecommendationStatus)) {
      res.status(400).json({
        error: `Invalid status — must be one of ${VALID_STATUSES.join(", ")}`,
      });
      return;
    }
    const decidedBy = typeof body.decidedBy === "string" && body.decidedBy.length > 0 ? body.decidedBy : "Jane Doe";
    const note = typeof body.note === "string" ? body.note : "";

    const snap = await loadSnapshot();
    // Confirm the recommendation exists before persisting an overlay for it.
    const existingRec = await getRateRecommendation(snap, recKey);
    if (!existingRec) {
      res.status(404).json({ error: "Recommendation not found" });
      return;
    }

    const [existingOverlay] = await db
      .select()
      .from(agentRecommendationsTable)
      .where(eq(agentRecommendationsTable.recKey, recKey));

    // Resetting to OPEN clears the decision metadata so the audit overlay
    // never carries a stale decider/timestamp/note against an undecided rec.
    const isReset = status === "OPEN";
    const payload = {
      recKey,
      productCode,
      reserveCategory,
      status,
      decidedBy: isReset ? null : decidedBy,
      decidedAt: isReset ? null : new Date(),
      note: isReset ? "" : note,
    };

    if (existingOverlay) {
      await db
        .update(agentRecommendationsTable)
        .set(payload)
        .where(eq(agentRecommendationsTable.id, existingOverlay.id));
    } else {
      await db.insert(agentRecommendationsTable).values(payload);
    }

    const refreshed = await getRateRecommendation(snap, recKey);
    res.json(refreshed);
  },
);

// ──────────────────────────────────────────────────────────────────────────
// GET /agents/variance-attribution(?quarter=) — Variance Attribution Agent
// ──────────────────────────────────────────────────────────────────────────
router.get("/agents/variance-attribution", async (req, res) => {
  const snap = await loadSnapshot();
  const quarter = typeof req.query.quarter === "string" ? req.query.quarter : undefined;
  res.json(await buildVarianceAttributions(snap, quarter));
});

// GET /agents/variance-attribution/:alertId — single alert attribution
router.get("/agents/variance-attribution/:alertId", async (req, res): Promise<void> => {
  const alertId = Number(req.params.alertId);
  if (!Number.isInteger(alertId)) {
    res.status(400).json({ error: "alertId must be an integer" });
    return;
  }
  const attribution = await getAttributionForAlert(alertId);
  if (!attribution) {
    res.status(404).json({ error: "Alert not found" });
    return;
  }
  res.json(attribution);
});

// ──────────────────────────────────────────────────────────────────────────
// GET /agents/outcomes — Outcome Learning Agent
// ──────────────────────────────────────────────────────────────────────────
router.get("/agents/outcomes", async (_req, res) => {
  res.json(await buildOutcomeLearning());
});

export default router;
