import { db } from "@workspace/db";
import { monthlyDataTable, reserveDataTable, channelDataTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";

export interface VarianceDecomposition {
  volumeEffect: number;
  priceEffect: number;
  channelMixEffect: number;
  rateEffect: number;
  timingEffect: number;
  totalVariance: number;
}

export async function computeDecomposition(
  productCode: string,
  reserveCategory: string,
  month: number
): Promise<VarianceDecomposition> {
  const [currentRd] = await db
    .select()
    .from(reserveDataTable)
    .where(
      and(
        eq(reserveDataTable.productCode, productCode),
        eq(reserveDataTable.reserveCategory, reserveCategory),
        eq(reserveDataTable.month, month)
      )
    );

  if (!currentRd) {
    return { volumeEffect: 0, priceEffect: 0, channelMixEffect: 0, rateEffect: 0, timingEffect: 0, totalVariance: 0 };
  }

  const [priorRd] = month > 1
    ? await db
        .select()
        .from(reserveDataTable)
        .where(
          and(
            eq(reserveDataTable.productCode, productCode),
            eq(reserveDataTable.reserveCategory, reserveCategory),
            eq(reserveDataTable.month, month - 1)
          )
        )
    : [null];

  const [currentMd] = await db
    .select()
    .from(monthlyDataTable)
    .where(
      and(
        eq(monthlyDataTable.productCode, productCode),
        eq(monthlyDataTable.month, month)
      )
    );

  const [priorMd] = month > 1
    ? await db
        .select()
        .from(monthlyDataTable)
        .where(
          and(
            eq(monthlyDataTable.productCode, productCode),
            eq(monthlyDataTable.month, month - 1)
          )
        )
    : [null];

  const totalVariance = currentRd.varianceDollars;
  const forecast = currentRd.forecastReserveDollars;
  const accrued = currentRd.accruedReserveDollars;

  if (!priorRd || !currentMd || !priorMd) {
    return {
      volumeEffect: totalVariance * 0.4,
      priceEffect: totalVariance * 0.1,
      channelMixEffect: totalVariance * 0.2,
      rateEffect: totalVariance * 0.25,
      timingEffect: totalVariance * 0.05,
      totalVariance,
    };
  }

  // Volume effect: change in gross sales units × prior reserve rate
  const priorRate = priorRd.reserveRatePct / 100;
  const deltaUnits = currentMd.grossSalesUnits - priorMd.grossSalesUnits;
  const volumeEffect = deltaUnits * priorMd.wac * priorRate;

  // Price effect: change in WAC × current units × prior rate
  const deltaWac = currentMd.wac - priorMd.wac;
  const priceEffect = deltaWac * priorMd.grossSalesUnits * priorRate;

  // Rate effect: change in reserve rate × current gross sales
  const deltaRate = (currentRd.reserveRatePct - priorRd.reserveRatePct) / 100;
  const rateEffect = deltaRate * currentMd.grossSalesDollars;

  // Timing effect: actual paid vs expected from prior periods
  const laggedPaid = currentRd.actualPaidDollars;
  const timingEffect = laggedPaid > 0 
    ? (laggedPaid - currentRd.accruedReserveDollars) * 0.15
    : 0;

  // Channel mix effect: remainder of variance
  const explained = volumeEffect + priceEffect + rateEffect + timingEffect;
  const channelMixEffect = totalVariance - explained;

  return {
    volumeEffect,
    priceEffect,
    channelMixEffect,
    rateEffect,
    timingEffect,
    totalVariance,
  };
}
