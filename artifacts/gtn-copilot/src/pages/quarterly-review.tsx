import { useState, useEffect } from "react";
import { Link } from "wouter";
import {
  useListQuarters,
  useGetQuarterlyReview,
  useApproveQuarterlyDecision,
  getListQuartersQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDollars, formatPercent } from "@/lib/format";
import {
  ArrowUpCircle,
  ArrowDownCircle,
  CheckCircle2,
  Clock,
  TrendingDown,
  TrendingUp,
  ExternalLink,
  ClipboardCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

function ActionPill({ action, status }: { action: string; status: string }) {
  if (status === "APPROVED") {
    return (
      <Badge className="bg-green-500/15 text-green-600 border-green-500/30 hover:bg-green-500/20">
        <CheckCircle2 className="h-3 w-3 mr-1" /> Approved
      </Badge>
    );
  }
  return (
    <Badge className="bg-amber-500/15 text-amber-600 border-amber-500/30 hover:bg-amber-500/20">
      <Clock className="h-3 w-3 mr-1" /> Pending Decision
    </Badge>
  );
}

function ActionIcon({ action }: { action: string }) {
  if (action === "INCREASE")
    return <ArrowUpCircle className="h-6 w-6 text-rose-500" />;
  if (action === "RELEASE")
    return <ArrowDownCircle className="h-6 w-6 text-green-500" />;
  return <CheckCircle2 className="h-6 w-6 text-muted-foreground" />;
}

function actionLabel(action: string) {
  if (action === "INCREASE") return "Increase Reserves";
  if (action === "RELEASE") return "Release Reserves";
  return "No Action";
}

export default function QuarterlyReview() {
  const queryClient = useQueryClient();
  const { data: quarters, isLoading: quartersLoading, isError: quartersError } = useListQuarters();
  const [selectedQuarter, setSelectedQuarter] = useState<string | null>(null);

  // Default to current quarter once quarters load
  useEffect(() => {
    if (!selectedQuarter && quarters && quarters.length > 0) {
      const current = quarters.find((q) => q.isCurrent);
      setSelectedQuarter(current?.quarter ?? quarters[0].quarter);
    }
  }, [quarters, selectedQuarter]);

  const { data: review, isLoading: reviewLoading, isError: reviewError, refetch } = useGetQuarterlyReview(
    selectedQuarter ?? "",
    { query: { enabled: !!selectedQuarter } }
  );

  const approveMutation = useApproveQuarterlyDecision({
    mutation: {
      onSuccess: () => {
        refetch();
        queryClient.invalidateQueries({ queryKey: getListQuartersQueryKey() });
      },
    },
  });

  const handleApprove = () => {
    if (!selectedQuarter) return;
    approveMutation.mutate({ quarter: selectedQuarter });
  };

  if (quartersLoading) {
    return <div className="text-sm text-muted-foreground">Loading quarters…</div>;
  }
  if (quartersError) {
    return (
      <div className="text-sm text-rose-500" data-testid="error-quarters">
        Unable to load quarterly data. Please refresh the page.
      </div>
    );
  }
  if (!quarters || quarters.length === 0) {
    return (
      <div className="text-sm text-muted-foreground" data-testid="empty-quarters">
        No quarterly data available yet — alerts will appear here once the dataset is seeded.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6 text-primary" />
            Quarterly Reserve Review
          </h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            Portfolio-level summary of gross-to-net reserve variances. Aggregates all material alerts
            within a quarter into a single net action with rationale, ready for VP Finance sign-off.
          </p>
        </div>
        <Select
          value={selectedQuarter ?? ""}
          onValueChange={(v) => setSelectedQuarter(v)}
        >
          <SelectTrigger className="w-56" data-testid="select-quarter">
            <SelectValue placeholder="Select quarter" />
          </SelectTrigger>
          <SelectContent>
            {quarters?.map((q) => (
              <SelectItem key={q.quarter} value={q.quarter}>
                <div className="flex items-center gap-2">
                  <span>{q.quarterLabel}</span>
                  {q.isCurrent && (
                    <Badge variant="outline" className="text-[9px] px-1 py-0 h-4">
                      Current
                    </Badge>
                  )}
                  {q.status === "APPROVED" && (
                    <CheckCircle2 className="h-3 w-3 text-green-500" />
                  )}
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {reviewError ? (
        <div className="text-sm text-rose-500" data-testid="error-review">
          Unable to load this quarter's review. Please try another quarter or refresh.
        </div>
      ) : reviewLoading || !review ? (
        <div className="text-sm text-muted-foreground">Loading review…</div>
      ) : (
        <>
          {/* Hero recommendation */}
          <Card
            className={cn(
              "border-2",
              review.action === "INCREASE" && "border-rose-500/40 bg-rose-500/5",
              review.action === "RELEASE" && "border-green-500/40 bg-green-500/5",
              review.action === "NO_ACTION" && "border-border"
            )}
            data-testid="card-hero-decision"
          >
            <CardContent className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3">
                  <ActionIcon action={review.action} />
                  <div>
                    <div className="text-xs uppercase tracking-wider text-muted-foreground font-mono">
                      {review.quarterLabel} {review.isCurrent ? "— Live Recommendation" : "— Historical Decision"}
                    </div>
                    <div className="text-2xl font-semibold mt-0.5">
                      {actionLabel(review.action)}{" "}
                      {review.action !== "NO_ACTION" && (
                        <span
                          className={cn(
                            "font-mono",
                            review.action === "INCREASE" ? "text-rose-500" : "text-green-500"
                          )}
                        >
                          {formatDollars(review.totalAdjustmentDollars)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <ActionPill action={review.action} status={review.status} />
                  {review.status === "APPROVED" && review.approvedAt && (
                    <div className="text-[10px] text-muted-foreground font-mono">
                      Approved {new Date(review.approvedAt).toLocaleDateString()} by {review.approvedBy}
                    </div>
                  )}
                </div>
              </div>

              <p className="text-sm leading-relaxed text-foreground/90">{review.rationale}</p>

              {/* Net sales impact callout */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-3 border-t border-border/50">
                <Metric
                  label="Gross Sales"
                  value={formatDollars(review.grossSalesDollars)}
                />
                <Metric
                  label="GTN % (Actual)"
                  value={formatPercent(review.gtnPctActual)}
                  sub={`Forecast ${formatPercent(review.gtnPctForecast)}`}
                />
                <Metric
                  label="Net Sales (Reported)"
                  value={formatDollars(review.netSalesActualDollars)}
                  sub={`vs Forecast ${formatDollars(review.netSalesForecastDollars)}`}
                />
                <Metric
                  label="Net Sales Δ vs Forecast"
                  value={formatDollars(review.netSalesImpactDollars)}
                  highlight={
                    review.netSalesImpactDollars < 0 ? "negative" : review.netSalesImpactDollars > 0 ? "positive" : undefined
                  }
                />
              </div>

              {review.isCurrent && review.status !== "APPROVED" && review.action !== "NO_ACTION" && (
                <div className="pt-2">
                  <Button
                    onClick={handleApprove}
                    disabled={approveMutation.isPending}
                    className="bg-primary"
                    data-testid="button-approve-quarter"
                  >
                    {approveMutation.isPending ? "Approving…" : "Approve & Book Adjustment"}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Drivers + per-product */}
          <div className="grid lg:grid-cols-5 gap-6">
            {/* Drivers */}
            <Card className="lg:col-span-2" data-testid="card-drivers">
              <CardHeader>
                <CardTitle className="text-base">Top Drivers (Quarter Roll-Up)</CardTitle>
              </CardHeader>
              <CardContent>
                {review.topDrivers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No material drivers above threshold.</p>
                ) : (
                  <div className="space-y-3">
                    {review.topDrivers.map((d) => (
                      <div key={d.label} className="flex items-start justify-between gap-3 text-sm">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">{d.label}</div>
                          <div className="text-[10px] text-muted-foreground font-mono mt-0.5">
                            {d.productCodes.join(", ") || "—"}
                          </div>
                        </div>
                        <div
                          className={cn(
                            "font-mono text-sm shrink-0 flex items-center gap-1",
                            d.dollars > 0 ? "text-rose-500" : "text-green-500"
                          )}
                        >
                          {d.dollars > 0 ? (
                            <TrendingUp className="h-3 w-3" />
                          ) : (
                            <TrendingDown className="h-3 w-3" />
                          )}
                          {formatDollars(Math.abs(d.dollars))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Per-product breakdown */}
            <Card className="lg:col-span-3" data-testid="card-product-breakdown">
              <CardHeader>
                <CardTitle className="text-base">Per-Product Variance Detail</CardTitle>
              </CardHeader>
              <CardContent>
                {review.productBreakdown.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No alerts triggered this quarter — actuals tracking forecast.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-[10px] uppercase tracking-wider text-muted-foreground border-b border-border">
                          <th className="text-left font-medium py-2">Product</th>
                          <th className="text-left font-medium py-2">Top Reason</th>
                          <th className="text-right font-medium py-2">Net Variance</th>
                          <th className="text-center font-medium py-2">Action</th>
                          <th className="text-right font-medium py-2">Alerts</th>
                        </tr>
                      </thead>
                      <tbody>
                        {review.productBreakdown.map((p) => (
                          <tr
                            key={p.productCode}
                            className="border-b border-border/50 hover:bg-muted/30 transition-colors"
                            data-testid={`row-product-${p.productCode}`}
                          >
                            <td className="py-2.5">
                              <div className="font-medium">{p.productCode}</div>
                              <div className="text-[10px] text-muted-foreground">{p.productName}</div>
                            </td>
                            <td className="text-xs text-muted-foreground py-2.5">{p.topReason}</td>
                            <td
                              className={cn(
                                "text-right font-mono py-2.5",
                                p.netVarianceDollars > 0 ? "text-rose-500" : "text-green-500"
                              )}
                            >
                              {formatDollars(p.netVarianceDollars)}
                            </td>
                            <td className="text-center py-2.5">
                              <span
                                className={cn(
                                  "text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded",
                                  p.action === "INCREASE" && "bg-rose-500/15 text-rose-500",
                                  p.action === "RELEASE" && "bg-green-500/15 text-green-500"
                                )}
                              >
                                {p.action}
                              </span>
                            </td>
                            <td className="text-right py-2.5">
                              <div className="flex justify-end gap-1 flex-wrap">
                                {p.alertIds.map((id) => (
                                  <Link key={id} href={`/alerts/${id}`}>
                                    <span className="text-[10px] font-mono inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-primary/10 text-primary hover:bg-primary/20 cursor-pointer">
                                      #{id} <ExternalLink className="h-2.5 w-2.5" />
                                    </span>
                                  </Link>
                                ))}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Decision audit log */}
          {quarters && quarters.filter((q) => q.status === "APPROVED").length > 0 && (
            <Card data-testid="card-audit-log">
              <CardHeader>
                <CardTitle className="text-base">Prior Decisions (Audit Log)</CardTitle>
              </CardHeader>
              <CardContent>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-muted-foreground border-b border-border">
                      <th className="text-left font-medium py-2">Quarter</th>
                      <th className="text-left font-medium py-2">Action</th>
                      <th className="text-right font-medium py-2">Adjustment</th>
                      <th className="text-right font-medium py-2">Net Sales Impact</th>
                      <th className="text-left font-medium py-2 pl-4">Approved</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quarters
                      .filter((q) => q.status === "APPROVED")
                      .map((q) => (
                        <tr
                          key={q.quarter}
                          className={cn(
                            "border-b border-border/50 hover:bg-muted/30 cursor-pointer transition-colors",
                            q.quarter === selectedQuarter && "bg-primary/5"
                          )}
                          onClick={() => setSelectedQuarter(q.quarter)}
                          data-testid={`row-decision-${q.quarter}`}
                        >
                          <td className="py-2.5 font-medium">{q.quarterLabel}</td>
                          <td className="py-2.5">
                            <span
                              className={cn(
                                "text-[10px] font-mono uppercase px-1.5 py-0.5 rounded",
                                q.action === "INCREASE" && "bg-rose-500/15 text-rose-500",
                                q.action === "RELEASE" && "bg-green-500/15 text-green-500"
                              )}
                            >
                              {q.action}
                            </span>
                          </td>
                          <td className="py-2.5 text-right font-mono">
                            {formatDollars(q.totalAdjustmentDollars)}
                          </td>
                          <td
                            className={cn(
                              "py-2.5 text-right font-mono",
                              q.netSalesImpactDollars < 0 ? "text-rose-500" : "text-green-500"
                            )}
                          >
                            {formatDollars(q.netSalesImpactDollars)}
                          </td>
                          <td className="py-2.5 pl-4 text-xs text-muted-foreground">
                            {q.approvedAt
                              ? `${new Date(q.approvedAt).toLocaleDateString()} · ${q.approvedBy}`
                              : "—"}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  sub,
  highlight,
}: {
  label: string;
  value: string;
  sub?: string;
  highlight?: "positive" | "negative";
}) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
        {label}
      </div>
      <div
        className={cn(
          "text-lg font-mono font-semibold mt-0.5",
          highlight === "negative" && "text-rose-500",
          highlight === "positive" && "text-green-500"
        )}
      >
        {value}
      </div>
      {sub && <div className="text-[10px] text-muted-foreground mt-0.5 font-mono">{sub}</div>}
    </div>
  );
}
