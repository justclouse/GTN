import { db } from "@workspace/db";
import { reserveDataTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { decomposeFromVariance, type VarianceDecomposition } from "./decompositionCore";

export type { VarianceDecomposition } from "./decompositionCore";

/**
 * Decompose a reserve variance against a SINGLE baseline: the forecast.
 *
 * The forecast is an explicit dollar input (reserve_forecast.csv) for the same
 * product × category × month, so the forecast rate and the actual rate are both
 * derived from the *same* gross sales figure:
 *   forecastRate = forecast / gross,  actualRate = accrued / gross
 * Hence the entire variance (accrued − forecast) is, by construction, a reserve
 * RATE / assumption gap — there is no separable volume, price, or channel-mix
 * component, because the forecast dollars already scale with actual gross.
 *
 * This is the whole point of the tool: it surfaces *assumption drift*. Comparing
 * the rate month-over-month (the previous approach) made a SUSTAINED drift look
 * like a near-zero rate effect — e.g. CARD Commercial M23 showed ≈ −$228K of
 * "rate" even though it was ~$16M over forecast. Anchoring on the forecast fixes
 * that: the rate effect equals the full variance and the decomposition
 * reconciles exactly.
 */
export async function computeDecomposition(
  productCode: string,
  reserveCategory: string,
  month: number,
): Promise<VarianceDecomposition> {
  const [currentRd] = await db
    .select()
    .from(reserveDataTable)
    .where(
      and(
        eq(reserveDataTable.productCode, productCode),
        eq(reserveDataTable.reserveCategory, reserveCategory),
        eq(reserveDataTable.month, month),
      ),
    );

  if (!currentRd) {
    return decomposeFromVariance(0);
  }

  // Delegate to the pure, DB-free decomposition rule (decompositionCore.ts) so
  // the engine and the handoff acceptance test assert the identical property:
  // 100% of the variance is reserve-rate / assumption drift and the five
  // effects reconcile exactly to totalVariance.
  return decomposeFromVariance(currentRd.varianceDollars);
}
