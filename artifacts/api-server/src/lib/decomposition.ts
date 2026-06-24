import { db } from "@workspace/db";
import { reserveDataTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";

export interface VarianceDecomposition {
  volumeEffect: number;
  priceEffect: number;
  channelMixEffect: number;
  rateEffect: number;
  timingEffect: number;
  totalVariance: number;
}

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
    return { volumeEffect: 0, priceEffect: 0, channelMixEffect: 0, rateEffect: 0, timingEffect: 0, totalVariance: 0 };
  }

  const totalVariance = currentRd.varianceDollars;

  // Both the forecast rate and the actual rate are derived off the SAME gross
  // (forecastRate = forecast/gross, actualRate = accrued/gross), so
  // (actualRate − forecastRate) × gross is identically accrued − forecast =
  // totalVariance. We assign rateEffect = totalVariance directly rather than
  // recomputing from the float32-stored columns, so the decomposition
  // reconciles EXACTLY to the variance with no sub-dollar drift. The actual and
  // forecast rates themselves are surfaced by the recommendation payload; here
  // the point is simply that 100% of the variance is reserve-rate drift.
  const rateEffect = totalVariance;

  return {
    volumeEffect: 0,
    priceEffect: 0,
    channelMixEffect: 0,
    rateEffect,
    timingEffect: 0,
    totalVariance,
  };
}
