import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  alertsTable,
  reserveDataTable,
  channelDataTable,
  monthlyDataTable,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { anthropic } from "@workspace/integrations-anthropic-ai";
import { GetVarianceNarrativeParams, GetScenarioCommentaryBody } from "@workspace/api-zod";
import { computeDecomposition } from "../lib/decomposition";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// GET /ai/narrative/:alertId
router.get("/ai/narrative/:alertId", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.alertId) ? req.params.alertId[0] : req.params.alertId;
  const alertId = parseInt(raw, 10);

  const [alert] = await db.select().from(alertsTable).where(eq(alertsTable.id, alertId));
  if (!alert) {
    res.status(404).json({ error: "Alert not found" });
    return;
  }

  const decomposition = await computeDecomposition(
    alert.productCode,
    alert.reserveCategory,
    alert.month
  );

  const channelBreakdown = await db
    .select()
    .from(channelDataTable)
    .where(
      and(
        eq(channelDataTable.productCode, alert.productCode),
        eq(channelDataTable.month, alert.month)
      )
    );

  const formatM = (v: number) => `$${(v / 1_000_000).toFixed(1)}M`;

  const eventMetadata = alert.eventType
    ? { type: alert.eventType, description: alert.eventDescription }
    : { type: "No specific event tagged", description: "Variance detected by rules engine based on forecast deviation" };

  const userPrompt = `Variance summary:
- Product: ${alert.productName} (${alert.productCode})
- Reserve category: ${alert.reserveCategory}
- Period: ${alert.monthLabel}
- Variance vs forecast: ${formatM(alert.varianceDollars)} (${alert.variancePct.toFixed(1)}%) — ${alert.varianceDollars > 0 ? "UNFAVORABLE" : "FAVORABLE"}

Decomposition:
- Volume effect: ${formatM(decomposition.volumeEffect)}
- Price effect: ${formatM(decomposition.priceEffect)}
- Channel mix effect: ${formatM(decomposition.channelMixEffect)}
- Rate effect: ${formatM(decomposition.rateEffect)}
- Timing/true-up: ${formatM(decomposition.timingEffect)}

Known events in this period:
${JSON.stringify(eventMetadata, null, 2)}

Channel-level detail:
${JSON.stringify(channelBreakdown.map(c => ({
  channel: c.channel,
  units: Math.round(c.units),
  dollars: formatM(c.dollars),
  mixPct: c.channelMixPct.toFixed(1) + "%"
})), null, 2)}

Write a 2-3 paragraph narrative explaining (1) what happened, (2) what drove it, with materiality, and (3) the implication for net sales. Use specific dollar amounts from the data above.`;

  req.log.info({ alertId }, "Generating AI narrative for alert");

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 8192,
    temperature: 0.3,
    system: `You are a senior pharmaceutical finance analyst writing a variance explanation for a Gross-to-Net reserves review meeting. Your audience is the Finance Leadership Team and external auditors. Be precise, factual, and concise. NEVER invent numbers — only use figures provided in the context. If you don't know something, say so.`,
    messages: [{ role: "user", content: userPrompt }],
  });

  const content = message.content[0];
  const narrative = content.type === "text" ? content.text : "";

  res.json({
    narrative,
    generatedAt: new Date().toISOString(),
    model: "claude-sonnet-4-6",
  });
});

// POST /ai/scenario-commentary
router.post("/ai/scenario-commentary", async (req, res): Promise<void> => {
  const parsed = GetScenarioCommentaryBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { scenarioResult } = parsed.data;
  const formatM = (v: number) => `$${(Math.abs(v) / 1_000_000).toFixed(1)}M`;

  const topDrivers = scenarioResult.categoryBreakdown.slice(0, 3);

  const userPrompt = `Base case reserves total: ${formatM(scenarioResult.baseCaseTotalReserves)}
Scenario reserves total: ${formatM(scenarioResult.scenarioTotalReserves)}
Scenario delta: ${scenarioResult.reservesImpact > 0 ? "+" : ""}${formatM(scenarioResult.reservesImpact)} (${scenarioResult.reservesImpact > 0 ? "UNFAVORABLE" : "FAVORABLE"})

Base case net sales: ${formatM(scenarioResult.baseCaseNetSales)}
Scenario net sales: ${formatM(scenarioResult.scenarioNetSales)}
Net sales impact: ${formatM(scenarioResult.netSalesImpact)} (${scenarioResult.netSalesImpact < 0 ? "UNFAVORABLE" : "FAVORABLE"})

Base case GTN%: ${scenarioResult.baseCaseGtnPct.toFixed(1)}%
Scenario GTN%: ${scenarioResult.scenarioGtnPct.toFixed(1)}%

Scenario assumptions:
${JSON.stringify({
  "340B Covered Entity Growth": `${scenarioResult.leverChanges.covered340bGrowthPct > 0 ? "+" : ""}${scenarioResult.leverChanges.covered340bGrowthPct}%`,
  "Medicaid Utilization Shift": `${scenarioResult.leverChanges.medicaidUtilizationShiftPct > 0 ? "+" : ""}${scenarioResult.leverChanges.medicaidUtilizationShiftPct}%`,
  "Gross Price Change (WAC)": `${scenarioResult.leverChanges.grossPriceChangePct > 0 ? "+" : ""}${scenarioResult.leverChanges.grossPriceChangePct}%`,
  "Commercial Rebate Rate Change": `${scenarioResult.leverChanges.commercialRebateRateChange > 0 ? "+" : ""}${scenarioResult.leverChanges.commercialRebateRateChange} pts`,
  "Copay Redemption Rate Change": `${scenarioResult.leverChanges.copayRedemptionChangePct > 0 ? "+" : ""}${scenarioResult.leverChanges.copayRedemptionChangePct}%`,
  "Channel Mix Shift (Commercial → Medicaid)": `${scenarioResult.leverChanges.channelMixShift > 0 ? "+" : ""}${scenarioResult.leverChanges.channelMixShift} pts`,
}, null, 2)}

Top 3 reserve categories driving the change:
${JSON.stringify(topDrivers.map(d => ({
  category: d.reserveCategory,
  baseDollars: formatM(d.baseCaseDollars),
  scenarioDollars: formatM(d.scenarioDollars),
  impact: `${d.impactDollars > 0 ? "+" : ""}${formatM(d.impactDollars)}`,
  impactPct: `${d.impactPct > 0 ? "+" : ""}${d.impactPct.toFixed(1)}%`,
})), null, 2)}

In 1-2 paragraphs, explain the scenario impact on net sales and which drivers matter most. Flag any assumptions that seem aggressive.`;

  req.log.info("Generating AI scenario commentary");

  const message = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 8192,
    temperature: 0.3,
    system: `You are a pharmaceutical finance analyst commenting on a what-if scenario for GTN reserves. Be concise and focused on materiality. Only reference figures provided in the context.`,
    messages: [{ role: "user", content: userPrompt }],
  });

  const content = message.content[0];
  const narrative = content.type === "text" ? content.text : "";

  res.json({
    narrative,
    generatedAt: new Date().toISOString(),
    model: "claude-sonnet-4-6",
  });
});

export default router;
