import { Link, useParams } from "wouter";
import { useGetAssumption, getGetAssumptionQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AssumptionStatusBadge, formatBps } from "@/lib/agent-ui";
import { GitCompareArrows, ArrowLeft, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

export default function AssumptionDetail() {
  const params = useParams();
  const productCode = params.productCode ?? "";
  const reserveCategory = params.reserveCategory ?? "";

  const { data, isLoading, isError } = useGetAssumption(productCode, reserveCategory, {
    query: {
      enabled: !!productCode && !!reserveCategory,
      queryKey: getGetAssumptionQueryKey(productCode, reserveCategory),
    },
  });

  if (isError) {
    return (
      <div className="space-y-4">
        <Link
          href="/agents/assumptions"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          <ArrowLeft className="h-3 w-3" /> Assumption Registry
        </Link>
        <div className="text-sm text-destructive" data-testid="error-assumption-detail">
          Unable to load this assumption. It may not exist.
        </div>
      </div>
    );
  }

  const maxDrift = data
    ? Math.max(...data.trend.map((t) => Math.abs(t.driftBps)), 1)
    : 1;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/agents/assumptions"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 mb-2"
        >
          <ArrowLeft className="h-3 w-3" /> Assumption Registry
        </Link>
        <div className="flex items-center gap-3 mb-1 flex-wrap">
          <div className="bg-primary/15 p-2 rounded-md">
            <GitCompareArrows className="h-5 w-5 text-primary" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            {isLoading || !data
              ? "Loading…"
              : `${data.productName} · ${data.reserveCategoryLabel}`}
          </h1>
          {data && <AssumptionStatusBadge status={data.status} />}
        </div>
        {data && (
          <p className="text-sm text-muted-foreground max-w-2xl">{data.statusReason}</p>
        )}
      </div>

      {/* Current state */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {isLoading || !data ? (
          [...Array(4)].map((_, i) => <Skeleton key={i} className="h-20" />)
        ) : (
          <>
            <Stat label="Forecast Rate" value={`${data.currentForecastRatePct.toFixed(1)}%`} />
            <Stat label="Actual Rate" value={`${data.currentActualRatePct.toFixed(1)}%`} />
            <Stat
              label="Current Drift"
              value={formatBps(data.driftBps)}
              tone={
                Math.abs(data.driftBps) >= 150
                  ? data.driftBps > 0
                    ? "destructive"
                    : "success"
                  : undefined
              }
            />
            <Stat label="Months Drifting" value={String(data.monthsDrifting)} />
          </>
        )}
      </div>

      {/* If actionable, point at the rate recommendation */}
      {data && data.status === "ACTION_NEEDED" && (
        <Link href={`/agents/rate-adjustment/${data.productCode}/${data.reserveCategory}`}>
          <Card className="cursor-pointer border-primary/30 bg-primary/5 hover:border-primary/50 transition-colors">
            <CardContent className="flex items-center justify-between gap-3 py-4">
              <div className="flex items-center gap-3">
                <TrendingUp className="h-5 w-5 text-primary" />
                <div>
                  <div className="text-sm font-semibold">Rate Adjustment recommendation available</div>
                  <p className="text-xs text-muted-foreground">
                    This assumption has drifted enough to warrant a forecast-rate change. View the
                    Rate Adjustment agent's proposal and evidence.
                  </p>
                </div>
              </div>
              <span className="text-xs font-medium text-primary">Open →</span>
            </CardContent>
          </Card>
        </Link>
      )}

      {/* Drift history */}
      {isError ? null : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Drift History</CardTitle>
            <CardDescription>
              Actual vs forecast rate by month, with drift in basis points.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading || !data ? (
              <Skeleton className="h-64 w-full" />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Month</TableHead>
                    <TableHead className="text-right">Forecast</TableHead>
                    <TableHead className="text-right">Actual</TableHead>
                    <TableHead className="text-right">Drift</TableHead>
                    <TableHead className="w-[40%]">Magnitude</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.trend.map((t) => {
                    const pct = (Math.abs(t.driftBps) / maxDrift) * 100;
                    const positive = t.driftBps > 0;
                    return (
                      <TableRow key={t.month}>
                        <TableCell className="font-mono text-xs">{t.monthLabel}</TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {t.forecastRatePct.toFixed(1)}%
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {t.actualRatePct.toFixed(1)}%
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right font-mono text-xs font-semibold",
                            Math.abs(t.driftBps) >= 150
                              ? positive
                                ? "text-destructive"
                                : "text-success"
                              : "text-muted-foreground",
                          )}
                        >
                          {formatBps(t.driftBps)}
                        </TableCell>
                        <TableCell>
                          <div className="h-2 w-full rounded bg-muted overflow-hidden">
                            <div
                              className={cn(
                                "h-full rounded",
                                positive ? "bg-destructive/70" : "bg-success/70",
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "destructive" | "success";
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
        {label}
      </div>
      <div
        className={cn(
          "text-2xl font-mono font-semibold mt-1",
          tone === "destructive" && "text-destructive",
          tone === "success" && "text-success",
        )}
      >
        {value}
      </div>
    </div>
  );
}
