/**
 * Pure, database-free core of the variance decomposition rule.
 *
 * This is the SINGLE source of the decomposition math. Both the DB-backed
 * `computeDecomposition()` (decomposition.ts) and the handoff acceptance test
 * (scripts/acceptance.ts) import this exact function, so the property the
 * acceptance test asserts is the property the engine actually computes.
 */

export interface VarianceDecomposition {
  volumeEffect: number;
  priceEffect: number;
  channelMixEffect: number;
  rateEffect: number;
  timingEffect: number;
  totalVariance: number;
}

/**
 * Decompose a reserve variance against the SINGLE forecast baseline.
 *
 * The forecast is an explicit dollar input (reserve_forecast.csv) for the same
 * product × category × month, so the forecast rate and the actual rate are both
 * derived from the *same* gross sales figure:
 *   forecastRate = forecast / gross,  actualRate = accrued / gross
 * Hence (actualRate − forecastRate) × gross ≡ accrued − forecast = totalVariance.
 * The entire variance is, by construction, a reserve RATE / assumption gap:
 *   rateEffect = totalVariance, every other effect = 0.
 * The five effects therefore sum to totalVariance exactly.
 */
export function decomposeFromVariance(totalVariance: number): VarianceDecomposition {
  return {
    volumeEffect: 0,
    priceEffect: 0,
    channelMixEffect: 0,
    rateEffect: totalVariance,
    timingEffect: 0,
    totalVariance,
  };
}
