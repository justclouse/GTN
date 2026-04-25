import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  monthlyDataTable,
  reserveDataTable,
  productsTable,
} from "@workspace/db";
import { eq, and, gte } from "drizzle-orm";
import { CalculateScenarioBody } from "@workspace/api-zod";

const router: IRouter = Router();

// POST /scenarios/calculate
router.post("/scenarios/calculate", async (req, res): Promise<void> => {
  const parsed = CalculateScenarioBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const levers = parsed.data;
  const {
    productCode,
    covered340bGrowthPct,
    medicaidUtilizationShiftPct,
    grossPriceChangePct,
    commercialRebateRateChange,
    copayRedemptionChangePct,
    channelMixShift,
  } = levers;

  const [product] = await db.select().from(productsTable).where(eq(productsTable.code, productCode));
  if (!product) {
    res.status(404).json({ error: "Product not found" });
    return;
  }

  // Use TTM (months 13-24) as base case
  const monthlyData = await db
    .select()
    .from(monthlyDataTable)
    .where(and(eq(monthlyDataTable.productCode, productCode), gte(monthlyDataTable.month, 13)));

  const reserveData = await db
    .select()
    .from(reserveDataTable)
    .where(and(eq(reserveDataTable.productCode, productCode), gte(reserveDataTable.month, 13)));

  const baseCaseGrossSales = monthlyData.reduce((s, r) => s + r.grossSalesDollars, 0);

  // Base case reserve totals by category
  const baseByCat: Record<string, number> = {};
  for (const rd of reserveData) {
    baseByCat[rd.reserveCategory] = (baseByCat[rd.reserveCategory] ?? 0) + rd.accruedReserveDollars;
  }
  const baseCaseTotalReserves = Object.values(baseByCat).reduce((s, v) => s + v, 0);

  // Scenario: apply lever adjustments to each category
  const wacMultiplier = 1 + grossPriceChangePct / 100;
  const scenarioGrossSales = baseCaseGrossSales * wacMultiplier;

  const scenarioByCat: Record<string, number> = {};
  const CATEGORIES = ["Medicaid_Rebates", "340B_Chargebacks", "Commercial_Rebates", "Medicare_Part_D", "Copay_Cards", "Returns", "Wholesaler_Fees", "Prompt_Pay"];

  for (const cat of CATEGORIES) {
    let base = baseByCat[cat] ?? 0;
    let adjusted = base;

    // Apply WAC change to all categories (WAC directly affects reserve $)
    adjusted = adjusted * wacMultiplier;

    // Category-specific lever impacts
    if (cat === "340B_Chargebacks") {
      adjusted = adjusted * (1 + covered340bGrowthPct / 100);
    }
    if (cat === "Medicaid_Rebates") {
      adjusted = adjusted * (1 + medicaidUtilizationShiftPct / 100);
      // Channel mix shift Commercial → Medicaid increases Medicaid reserves
      adjusted = adjusted * (1 + channelMixShift / 200);
    }
    if (cat === "Commercial_Rebates") {
      const rateChangeMultiplier = 1 + commercialRebateRateChange / 28; // base 28% rate assumption
      adjusted = adjusted * rateChangeMultiplier;
      // Channel mix shift away from Commercial reduces commercial reserves
      adjusted = adjusted * (1 - channelMixShift / 200);
    }
    if (cat === "Copay_Cards") {
      adjusted = adjusted * (1 + copayRedemptionChangePct / 100);
    }

    scenarioByCat[cat] = adjusted;
  }

  const scenarioTotalReserves = Object.values(scenarioByCat).reduce((s, v) => s + v, 0);
  const scenarioNetSales = scenarioGrossSales - scenarioTotalReserves;
  const baseCaseNetSales = baseCaseGrossSales - baseCaseTotalReserves;

  const categoryBreakdown = CATEGORIES.map(cat => ({
    reserveCategory: cat,
    baseCaseDollars: baseByCat[cat] ?? 0,
    scenarioDollars: scenarioByCat[cat] ?? 0,
    impactDollars: (scenarioByCat[cat] ?? 0) - (baseByCat[cat] ?? 0),
    impactPct: (baseByCat[cat] ?? 0) > 0
      ? (((scenarioByCat[cat] ?? 0) - (baseByCat[cat] ?? 0)) / (baseByCat[cat] ?? 0)) * 100
      : 0,
  })).sort((a, b) => Math.abs(b.impactDollars) - Math.abs(a.impactDollars));

  res.json({
    productCode,
    productName: product.name,
    baseCaseGrossSales,
    baseCaseTotalReserves,
    baseCaseNetSales,
    baseCaseGtnPct: baseCaseGrossSales > 0 ? (baseCaseTotalReserves / baseCaseGrossSales) * 100 : 0,
    scenarioGrossSales,
    scenarioTotalReserves,
    scenarioNetSales,
    scenarioGtnPct: scenarioGrossSales > 0 ? (scenarioTotalReserves / scenarioGrossSales) * 100 : 0,
    netSalesImpact: scenarioNetSales - baseCaseNetSales,
    reservesImpact: scenarioTotalReserves - baseCaseTotalReserves,
    categoryBreakdown,
    leverChanges: levers,
  });
});

export default router;
