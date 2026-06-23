import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import {
  useListQuarters,
  useGetQuarterlyReview,
  useApproveQuarterlyDecision,
  getListQuartersQueryKey,
  getGetQuarterlyReviewQueryKey,
} from "@workspace/api-client-react";
import type {
  QuarterProductBreakdown,
  QuarterCategoryBreakdown,
  QuarterAlertSummary,
  QuarterDriver,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatDollars, formatPercent } from "@/lib/format";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  FileText,
  Mail,
  Minus,
  Bot,
  History,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────

function formatCategory(name: string): string {
  return name.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function ActionPill({ action }: { action: string }) {
  if (action === "INCREASE") {
    return (
      <span
        className="inline-flex items-center gap-1 text-destructive font-semibold text-xs"
        data-testid="action-increase"
      >
        <ArrowUp className="h-3 w-3" /> INCREASE
      </span>
    );
  }
  if (action === "RELEASE") {
    return (
      <span
        className="inline-flex items-center gap-1 text-success font-semibold text-xs"
        data-testid="action-release"
      >
        <ArrowDown className="h-3 w-3" /> RELEASE
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 text-muted-foreground font-semibold text-xs"
      data-testid="action-no-change"
    >
      <Minus className="h-3 w-3" /> NO CHANGE
    </span>
  );
}

// Categorizes the type of rate drift on a contribution. Same enum as the
// `rateDriftType` field on the alert / driver-contribution API responses.
const RATE_DRIFT_META: Record<string, { label: string; cls: string }> = {
  STATUTORY:    { label: "Statutory",      cls: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30" },
  CONTRACT:     { label: "Contract",       cls: "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30" },
  PROGRAM:      { label: "Program design", cls: "bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/30" },
  METHODOLOGY:  { label: "Methodology",    cls: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30" },
  MIX:          { label: "Mix shift",      cls: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/30" },
  UTILIZATION:  { label: "Utilization",    cls: "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/30" },
};

function RateDriftBadge({ type }: { type: string }) {
  const meta = RATE_DRIFT_META[type] ?? { label: type, cls: "bg-muted text-muted-foreground border-border" };
  return (
    <span
      className={cn(
        "inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-mono uppercase tracking-wider leading-none",
        meta.cls,
      )}
      data-testid={`rate-drift-badge-${type}`}
    >
      {meta.label}
    </span>
  );
}

function VarianceCell({ dollars }: { dollars: number }) {
  return (
    <span
      className={cn(
        "font-mono",
        dollars > 0 ? "text-destructive" : dollars < 0 ? "text-success" : ""
      )}
    >
      {dollars > 0 ? "+" : ""}
      {formatDollars(dollars)}
    </span>
  );
}

function PctCell({ pct }: { pct: number }) {
  return (
    <span className="font-mono text-xs text-muted-foreground">
      {pct > 0 ? "+" : ""}
      {formatPercent(pct)}
    </span>
  );
}

// ────────────────────────────────────────────────────────────────────────
// Page
// ────────────────────────────────────────────────────────────────────────

type DrillSheet =
  | { kind: "product"; row: QuarterProductBreakdown }
  | { kind: "category"; row: QuarterCategoryBreakdown }
  | { kind: "driver"; row: QuarterDriver }
  | null;

export default function QuarterlyReview() {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const { data: quarters, isLoading: quartersLoading, isError: quartersError } = useListQuarters();
  const [selectedQuarter, setSelectedQuarter] = useState<string | null>(null);
  const [drill, setDrill] = useState<DrillSheet>(null);
  const [emailSheetOpen, setEmailSheetOpen] = useState(false);

  useEffect(() => {
    if (!selectedQuarter && quarters && quarters.length > 0) {
      const current = quarters.find((q) => q.isCurrent);
      setSelectedQuarter(current?.quarter ?? quarters[0].quarter);
    }
  }, [quarters, selectedQuarter]);

  const {
    data: review,
    isLoading: reviewLoading,
    isError: reviewError,
    refetch,
  } = useGetQuarterlyReview(selectedQuarter ?? "", {
    query: {
      enabled: !!selectedQuarter,
      queryKey: getGetQuarterlyReviewQueryKey(selectedQuarter ?? ""),
    },
  });

  const approveMutation = useApproveQuarterlyDecision({
    mutation: {
      onSuccess: () => {
        refetch();
        queryClient.invalidateQueries({ queryKey: getListQuartersQueryKey() });
      },
    },
  });

  if (quartersLoading) {
    return <div className="text-sm text-muted-foreground">Loading quarters…</div>;
  }
  if (quartersError) {
    return (
      <div className="text-sm text-destructive" data-testid="error-quarters">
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

  const isIncrease = review?.action === "INCREASE";
  const isRelease = review?.action === "RELEASE";
  const isNoAction = review?.action === "NO_CHANGE";
  const isApproved = review?.status === "APPROVED";

  // Build a mailto: link that drafts an approval-request email to the
  // controller / VP Finance with the recommended quarterly decision baked in.
  // Used for the "Email for Approval" button when the quarter is open.
  const buildApprovalMailto = () => {
    if (!review) return "";
    const action = review.action === "INCREASE" ? "INCREASE" : review.action === "RELEASE" ? "RELEASE" : "NO CHANGE";
    const subject = `Approval needed: GTN Reserve Adjustment — ${review.quarterLabel} — ${action} ${formatDollars(review.totalAdjustmentDollars)}`;
    const topDriverLines = review.topDrivers.slice(0, 3)
      .map((d, i) => `  ${i + 1}. ${d.label}: ${d.dollars >= 0 ? "+" : "−"}${formatDollars(Math.abs(d.dollars))}`)
      .join("\n");
    const body = [
      `Hi,`,
      ``,
      `Requesting your approval to book the recommended GTN reserve adjustment for ${review.quarterLabel}.`,
      ``,
      `RECOMMENDED ACTION`,
      `  ${action} ${formatDollars(review.totalAdjustmentDollars)}`,
      `  Net Sales impact: ${review.netSalesImpactDollars >= 0 ? "+" : "−"}${formatDollars(Math.abs(review.netSalesImpactDollars))}`,
      ``,
      `QUARTER SUMMARY`,
      `  Gross Sales: ${formatDollars(review.grossSalesDollars)}`,
      `  Reserves (Forecast): ${formatDollars(review.totalReservesForecastDollars)} (${formatPercent(review.gtnPctForecast)} GTN)`,
      `  Reserves (Actual):   ${formatDollars(review.totalReservesActualDollars)} (${formatPercent(review.gtnPctActual)} GTN)`,
      ``,
      topDriverLines ? `TOP DRIVERS\n${topDriverLines}` : "",
      ``,
      `RATIONALE`,
      `  ${review.rationale}`,
      ``,
      `Once approved, I'll book the adjustment in the system. Reply APPROVED or open the dashboard to approve directly:`,
      `${typeof window !== "undefined" ? window.location.href : ""}`,
      ``,
      `— Sent from GTN Reserves Co-Pilot`,
    ].filter(Boolean).join("\n");
    return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  // Quarter-over-quarter comparison: find the immediate predecessor in the
  // (newest-first) quarters list so the user can see direction-of-change vs
  // last quarter's booked decision.
  const priorQuarter = (() => {
    if (!quarters || !selectedQuarter) return null;
    const idx = quarters.findIndex((q) => q.quarter === selectedQuarter);
    if (idx < 0 || idx + 1 >= quarters.length) return null;
    return quarters[idx + 1];
  })();

  return (
    <div className="space-y-6">
      {/* Header + quarter selector */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-3 mb-1 flex-wrap">
            <div className="bg-primary/15 p-2 rounded-md">
              <ClipboardList className="h-5 w-5 text-primary" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">
              Quarterly Reserve Review
            </h1>
            {review &&
              (review.isCurrent ? (
                <Badge
                  variant="outline"
                  className="text-[10px] border-primary/40 text-primary"
                >
                  CURRENT QUARTER
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px]">
                  HISTORICAL
                </Badge>
              ))}
          </div>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Portfolio-level reserve adjustment review for{" "}
            <span className="font-medium text-foreground">
              {review?.quarterLabel ?? "—"}
            </span>
            . One number, the drivers behind it, and the action.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <CalendarRange className="h-4 w-4 text-muted-foreground" />
          <Select
            value={selectedQuarter ?? ""}
            onValueChange={(v) => setSelectedQuarter(v)}
          >
            <SelectTrigger className="w-56" data-testid="select-quarter">
              <SelectValue placeholder="Select quarter" />
            </SelectTrigger>
            <SelectContent>
              {quarters.map((q) => (
                <SelectItem key={q.quarter} value={q.quarter}>
                  <div className="flex items-center gap-2">
                    <span>{q.quarterLabel}</span>
                    {q.isCurrent && (
                      <Badge
                        variant="outline"
                        className="text-[9px] px-1 py-0 h-4"
                      >
                        Current
                      </Badge>
                    )}
                    {q.status === "APPROVED" && (
                      <CheckCircle2 className="h-3 w-3 text-success" />
                    )}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {reviewError ? (
        <div className="text-sm text-destructive" data-testid="error-review">
          Unable to load this quarter's review. Please try another quarter or refresh.
        </div>
      ) : reviewLoading || !review ? (
        <div className="text-sm text-muted-foreground">Loading review…</div>
      ) : (
        <>
          {/* Hero net action card (also includes top driver pills) */}
          <Card
            className={cn(
              "border-2",
              isIncrease && "border-destructive/40 bg-destructive/5",
              isRelease && "border-success/40 bg-success/5",
              isNoAction && "border-border"
            )}
            data-testid="card-hero-decision"
          >
            <CardHeader>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <CardDescription className="text-xs uppercase tracking-wider">
                  Net Quarterly Action — {review.quarterLabel}
                </CardDescription>
                {isApproved && (
                  <Badge
                    variant="outline"
                    className="bg-success/15 text-success border-success/40 border px-2.5 py-1 text-[11px] font-mono uppercase tracking-wider gap-1.5"
                    data-testid="badge-approved"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approved · Booked
                    {review.approvedAt && (
                      <span className="opacity-80 normal-case tracking-normal ml-1">
                        {new Date(review.approvedAt).toLocaleDateString()}
                        {review.approvedBy ? ` · ${review.approvedBy}` : ""}
                      </span>
                    )}
                  </Badge>
                )}
              </div>
              <div className="flex items-baseline gap-3 flex-wrap">
                <CardTitle
                  className={cn(
                    "text-4xl font-bold",
                    isIncrease && "text-destructive",
                    isRelease && "text-success",
                    isNoAction && "text-foreground"
                  )}
                >
                  {isNoAction
                    ? "No Adjustment"
                    : `${isIncrease ? "INCREASE" : "RELEASE"} ${formatDollars(review.totalAdjustmentDollars)}`}
                </CardTitle>
                {!isNoAction && (
                  <span className="text-sm text-muted-foreground">
                    Net Sales Impact:{" "}
                    <span
                      className={cn(
                        "font-mono font-semibold",
                        review.netSalesImpactDollars > 0
                          ? "text-success"
                          : "text-destructive"
                      )}
                    >
                      {review.netSalesImpactDollars > 0 ? "+" : ""}
                      {formatDollars(review.netSalesImpactDollars)}
                    </span>
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm leading-relaxed text-foreground/90">
                {review.rationale}
              </p>

              {/* QoQ comparison line — direction & magnitude vs the prior quarter's booked decision */}
              {priorQuarter && (
                <div
                  className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground border-t border-border/50 pt-3"
                  data-testid="qoq-comparison"
                >
                  <span className="font-mono uppercase tracking-wider text-[10px]">vs Prior Quarter:</span>
                  <span className="font-medium text-foreground">{priorQuarter.quarterLabel}</span>
                  <ActionPill action={priorQuarter.action} />
                  <span className="font-mono">
                    {priorQuarter.action === "NO_CHANGE"
                      ? "no adjustment"
                      : formatDollars(priorQuarter.totalAdjustmentDollars)}
                  </span>
                  {priorQuarter.status === "APPROVED" && (
                    <Badge
                      variant="outline"
                      className="text-[9px] px-1.5 py-0 h-4 bg-success/10 text-success border-success/40"
                    >
                      <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                      APPROVED
                    </Badge>
                  )}
                  {(() => {
                    // Treat NO_CHANGE as $0 net effect on either side so we can always
                    // surface a directional comparison.
                    const signFor = (action: string) =>
                      action === "INCREASE" ? 1 : action === "RELEASE" ? -1 : 0;
                    const cur = review.totalAdjustmentDollars * signFor(review.action);
                    const prev = priorQuarter.totalAdjustmentDollars * signFor(priorQuarter.action);
                    const delta = cur - prev;
                    if (delta === 0) return null;
                    const better = delta < 0; // smaller increase or larger release = better for net sales
                    return (
                      <span
                        className={cn(
                          "ml-auto font-mono",
                          better ? "text-success" : "text-destructive"
                        )}
                        data-testid="qoq-delta"
                      >
                        {delta > 0 ? "↑" : "↓"} {formatDollars(Math.abs(delta))} QoQ
                      </span>
                    );
                  })()}
                </div>
              )}

              {review.topDrivers.length > 0 && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2 font-mono">
                    Top Portfolio Drivers
                    <span className="ml-2 normal-case tracking-normal text-muted-foreground/70">
                      Click to see contributing alerts
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    {review.topDrivers.slice(0, 3).map((d) => {
                      const positive = d.dollars > 0;
                      const contribCount = d.contributions?.length ?? 0;
                      return (
                        <button
                          key={d.label}
                          type="button"
                          onClick={() => setDrill({ kind: "driver", row: d })}
                          className="rounded-md border border-border bg-card p-3 flex flex-col gap-1 text-left hover:border-primary/40 hover:bg-muted/30 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          data-testid={`driver-${d.label}`}
                          aria-label={`View ${contribCount} contributing alerts for ${d.label}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div
                              className="text-xs font-medium leading-snug break-words min-w-0"
                              title={d.label}
                            >
                              {d.label}
                            </div>
                            <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0 mt-0.5" />
                          </div>
                          <div className="flex items-baseline justify-between gap-2">
                            <div className="text-[10px] text-muted-foreground font-mono">
                              {contribCount} contribution
                              {contribCount === 1 ? "" : "s"}
                            </div>
                            <div
                              className={cn(
                                "font-mono text-sm font-semibold shrink-0",
                                positive ? "text-destructive" : "text-success"
                              )}
                            >
                              {positive ? "+" : ""}
                              {formatDollars(d.dollars)}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 4-up KPI strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Kpi
              label="Gross Sales"
              value={formatDollars(review.grossSalesDollars)}
            />
            <Kpi
              label="Reserves (Forecast)"
              value={formatDollars(review.totalReservesForecastDollars)}
              sub={`${formatPercent(review.gtnPctForecast)} GTN`}
            />
            <Kpi
              label="Reserves (Actual)"
              value={formatDollars(review.totalReservesActualDollars)}
              sub={`${formatPercent(review.gtnPctActual)} GTN`}
            />
            <Kpi
              label="Net Sales (Actual)"
              value={formatDollars(review.netSalesActualDollars)}
              sub={`vs forecast ${review.netSalesImpactDollars > 0 ? "+" : ""}${formatDollars(review.netSalesImpactDollars)}`}
              subTone={review.netSalesImpactDollars >= 0 ? "success" : "destructive"}
            />
          </div>

          {/* By Product + By Reserve Category */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card data-testid="card-by-product">
              <CardHeader>
                <CardTitle className="text-base">By Product</CardTitle>
                <CardDescription>
                  Where the variance is concentrated. Click a row for the breakdown.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {review.productBreakdown.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">
                    No product-level variance for this quarter.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead className="text-right">Variance</TableHead>
                        <TableHead className="text-right">vs Forecast</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {review.productBreakdown.map((p) => (
                        <TableRow
                          key={p.productCode}
                          role="button"
                          tabIndex={0}
                          aria-label={`View ${p.productName} breakdown`}
                          className="cursor-pointer hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          onClick={() => setDrill({ kind: "product", row: p })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setDrill({ kind: "product", row: p });
                            }
                          }}
                          data-testid={`row-product-${p.productCode}`}
                        >
                          <TableCell>
                            <div className="font-semibold">
                              {p.productName}
                            </div>
                            <div className="text-[10px] text-muted-foreground font-mono">
                              {p.productCode}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <VarianceCell dollars={p.netVarianceDollars} />
                          </TableCell>
                          <TableCell className="text-right">
                            <PctCell pct={p.variancePct} />
                          </TableCell>
                          <TableCell className="text-right">
                            <ActionPill action={p.action} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card data-testid="card-by-category">
              <CardHeader>
                <CardTitle className="text-base">By Reserve Category</CardTitle>
                <CardDescription>
                  Which categories drove the swing. Click a row for the breakdown.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {review.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">
                    No category-level variance for this quarter.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Category</TableHead>
                        <TableHead className="text-right">Variance</TableHead>
                        <TableHead className="text-right">vs Forecast</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {review.categoryBreakdown.map((c) => (
                        <TableRow
                          key={c.reserveCategory}
                          role="button"
                          tabIndex={0}
                          aria-label={`View ${formatCategory(c.reserveCategory)} breakdown`}
                          className="cursor-pointer hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                          onClick={() => setDrill({ kind: "category", row: c })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setDrill({ kind: "category", row: c });
                            }
                          }}
                          data-testid={`row-category-${c.reserveCategory}`}
                        >
                          <TableCell className="text-sm">
                            {formatCategory(c.reserveCategory)}
                          </TableCell>
                          <TableCell className="text-right">
                            <VarianceCell dollars={c.netVarianceDollars} />
                          </TableCell>
                          <TableCell className="text-right">
                            <PctCell pct={c.variancePct} />
                          </TableCell>
                          <TableCell className="text-right">
                            <ActionPill action={c.action} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Material alerts */}
          {review.alerts.length > 0 && (
            <Card data-testid="card-alerts">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-warning" />
                  Material Alerts in {review.quarterLabel}
                </CardTitle>
                <CardDescription>
                  Each one rolls up into the net action above. Click to inspect.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Period</TableHead>
                      <TableHead className="text-right">Variance</TableHead>
                      <TableHead className="text-right">Severity</TableHead>
                      <TableHead className="w-12"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {review.alerts.map((a) => (
                      <TableRow
                        key={a.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Open alert ${a.productCode} ${formatCategory(a.reserveCategory)} ${a.monthLabel}`}
                        className="cursor-pointer hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        onClick={() => setLocation(`/alerts/${a.id}`)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setLocation(`/alerts/${a.id}`);
                          }
                        }}
                        data-testid={`row-alert-${a.id}`}
                      >
                        <TableCell className="font-semibold">
                          {a.productName}
                          <span className="block text-[10px] text-muted-foreground font-mono font-normal">{a.productCode}</span>
                        </TableCell>
                        <TableCell className="text-sm">
                          {formatCategory(a.reserveCategory)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground font-mono">
                          {a.monthLabel}
                        </TableCell>
                        <TableCell className="text-right">
                          <VarianceCell dollars={a.varianceDollars} />
                        </TableCell>
                        <TableCell className="text-right">
                          <SeverityBadge severity={a.severity} />
                        </TableCell>
                        <TableCell>
                          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {/* Agent findings */}
          {review.agentFindings.length > 0 && (
            <Card data-testid="card-agent-findings">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <Bot className="h-4 w-4 text-primary" />
                  Agent Findings in {review.quarterLabel}
                </CardTitle>
                <CardDescription>
                  What the Reserve Intelligence agents surfaced for this quarter.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[90px]">Severity</TableHead>
                      <TableHead>Finding</TableHead>
                      <TableHead>Scope</TableHead>
                      <TableHead className="text-right">Metric</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {review.agentFindings.map((f) => (
                      <TableRow key={f.id} data-testid={`row-finding-${f.id}`}>
                        <TableCell>
                          <SeverityBadge severity={f.severity} />
                        </TableCell>
                        <TableCell className="text-sm">
                          {f.title}
                          <span className="block text-[10px] text-muted-foreground font-mono font-normal">
                            {f.typeLabel}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {f.productCode ? `${f.productCode}` : "Portfolio"}
                          {f.reserveCategoryLabel ? ` · ${f.reserveCategoryLabel}` : ""}
                        </TableCell>
                        <TableCell className="text-right font-mono text-sm">
                          {f.metricValue}
                          <span className="block text-[10px] text-muted-foreground font-normal">
                            {f.metricLabel}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="mt-3 flex justify-end">
                  <Button
                    size="sm"
                    variant="outline"
                    asChild
                    className="gap-1.5"
                    data-testid="button-open-agent-center"
                  >
                    <Link href="/agents">
                      <Bot className="h-3.5 w-3.5" />
                      Open Agent Center
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Decision history */}
          {review.decisionHistory.length > 0 && (
            <Card data-testid="card-decision-history">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <History className="h-4 w-4 text-muted-foreground" />
                  Decision History
                </CardTitle>
                <CardDescription>
                  Every recorded quarter-close reserve decision, newest first.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Quarter</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead className="text-right">Adjustment</TableHead>
                      <TableHead className="text-right">Net Sales Impact</TableHead>
                      <TableHead>Approved By</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {review.decisionHistory.map((d) => (
                      <TableRow
                        key={d.quarter}
                        className={cn(d.quarter === review.quarter && "bg-muted/30")}
                        data-testid={`row-history-${d.quarter}`}
                      >
                        <TableCell className="font-mono text-xs">
                          {d.quarterLabel}
                          {d.quarter === review.quarter && (
                            <span className="ml-1 text-[10px] text-primary">(current)</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px] font-mono uppercase">
                            {d.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <VarianceCell dollars={d.totalAdjustmentDollars} />
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right font-mono text-sm",
                            d.netSalesImpactDollars >= 0 ? "text-success" : "text-destructive",
                          )}
                        >
                          {d.netSalesImpactDollars > 0 ? "+" : ""}
                          {formatDollars(d.netSalesImpactDollars)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {d.approvedBy ?? "—"}
                          {d.approvedAt && (
                            <span className="block text-[10px] font-mono">
                              {new Date(d.approvedAt).toLocaleDateString()}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {/* Recommended decision */}
          <Card data-testid="card-decision">
            <CardHeader>
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-primary" />
                    {review.status === "APPROVED"
                      ? `Decision Booked — ${review.quarterLabel}`
                      : `Recommended Decision — ${review.quarterLabel}`}
                  </CardTitle>
                  <CardDescription>
                    {review.status === "APPROVED"
                      ? `Approved ${review.approvedAt ? new Date(review.approvedAt).toLocaleDateString() : ""} by ${review.approvedBy ?? ""}.`
                      : review.isCurrent
                        ? "No quarter-close decision recorded yet. Approve the action above when you're ready."
                        : "No decision logged for this quarter."}
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {!isApproved && !isNoAction && (
                    <Button
                      size="sm"
                      variant="outline"
                      asChild
                      className="gap-1.5"
                      data-testid="button-email-approval"
                    >
                      <a href={buildApprovalMailto()}>
                        <Mail className="h-3.5 w-3.5" />
                        Email for Approval
                      </a>
                    </Button>
                  )}
                  {isApproved && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setEmailSheetOpen(true)}
                      className="gap-1.5"
                      data-testid="button-view-approval-email"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      View Approval Email
                    </Button>
                  )}
                  {isApproved && selectedQuarter && (
                    <Button
                      size="sm"
                      variant="default"
                      asChild
                      className="gap-1.5"
                      data-testid="button-open-audit-pack"
                    >
                      <Link href={`/audit-pack/${selectedQuarter}`}>
                        <FileText className="h-3.5 w-3.5" />
                        Open Audit Pack
                      </Link>
                    </Button>
                  )}
                  {review.isCurrent &&
                    review.status !== "APPROVED" &&
                    !isNoAction && (
                      <Button
                        size="sm"
                        onClick={() =>
                          selectedQuarter &&
                          approveMutation.mutate({ quarter: selectedQuarter })
                        }
                        disabled={approveMutation.isPending}
                        data-testid="button-approve-quarter"
                      >
                        {approveMutation.isPending
                          ? "Approving…"
                          : "Approve & Book Adjustment"}
                      </Button>
                    )}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {review.status !== "APPROVED" && (
                <div className="text-sm italic text-muted-foreground py-4 px-4 border border-dashed border-border rounded-md text-center">
                  {review.isCurrent
                    ? "Quarter still open. Recommendation above is the engine's proposed action."
                    : "No decision was logged for this historical quarter."}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Audit log of prior approved decisions */}
          {quarters.filter((q) => q.status === "APPROVED").length > 0 && (
            <Card data-testid="card-audit-log">
              <CardHeader>
                <CardTitle className="text-base">Prior Decisions (Audit Log)</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Quarter</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead className="text-right">Adjustment</TableHead>
                      <TableHead className="text-right">Net Sales Impact</TableHead>
                      <TableHead>Approved</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {quarters
                      .filter((q) => q.status === "APPROVED")
                      .map((q) => (
                        <TableRow
                          key={q.quarter}
                          className={cn(
                            "cursor-pointer hover:bg-muted/40",
                            q.quarter === selectedQuarter && "bg-primary/5"
                          )}
                          onClick={() => setSelectedQuarter(q.quarter)}
                          data-testid={`row-decision-${q.quarter}`}
                        >
                          <TableCell className="font-medium">{q.quarterLabel}</TableCell>
                          <TableCell>
                            <ActionPill action={q.action} />
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatDollars(q.totalAdjustmentDollars)}
                          </TableCell>
                          <TableCell className="text-right">
                            <VarianceCell dollars={q.netSalesImpactDollars} />
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {q.approvedAt
                              ? `${new Date(q.approvedAt).toLocaleDateString()} · ${q.approvedBy}`
                              : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* Drill-in sheet */}
      <DrillInSheet
        drill={drill}
        onClose={() => setDrill(null)}
        alerts={review?.alerts ?? []}
        onOpenAlert={(id) => {
          setDrill(null);
          setLocation(`/alerts/${id}`);
        }}
      />

      {/* Approval email thread sheet */}
      {review && isApproved && (
        <ApprovalEmailSheet
          open={emailSheetOpen}
          onClose={() => setEmailSheetOpen(false)}
          review={review}
        />
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────
// Sub-components
// ────────────────────────────────────────────────────────────────────────

function Kpi({
  label,
  value,
  sub,
  subTone,
}: {
  label: string;
  value: string;
  sub?: string;
  subTone?: "success" | "destructive";
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
        {label}
      </div>
      <div className="text-xl font-mono font-semibold mt-1">{value}</div>
      {sub && (
        <div
          className={cn(
            "text-[10px] mt-0.5 font-mono",
            subTone === "success" && "text-success",
            subTone === "destructive" && "text-destructive",
            !subTone && "text-muted-foreground"
          )}
        >
          {sub}
        </div>
      )}
    </div>
  );
}

function SeverityBadge({ severity }: { severity: string }) {
  const s = severity.toLowerCase();
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-[10px] uppercase",
        s === "critical" && "border-destructive/50 text-destructive",
        s === "high" && "border-orange-500/50 text-orange-500",
        s === "medium" && "border-warning/50 text-warning"
      )}
    >
      {severity}
    </Badge>
  );
}

function DrillInSheet({
  drill,
  onClose,
  alerts,
  onOpenAlert,
}: {
  drill: DrillSheet;
  onClose: () => void;
  alerts: QuarterAlertSummary[];
  onOpenAlert: (id: number) => void;
}) {
  const open = drill !== null;

  let title = "";
  let description = "";
  let metricRows: Array<{ label: string; value: string; tone?: "success" | "destructive" }> = [];
  let extraTags: string[] = [];
  let relatedAlertIds: number[] = [];

  if (drill?.kind === "product") {
    const r = drill.row;
    title = `${r.productName}`;
    description = `Top driver: ${r.topReason || "—"}`;
    metricRows = [
      { label: "Gross Sales", value: formatDollars(r.grossSalesDollars) },
      { label: "Reserves (Forecast)", value: formatDollars(r.reservesForecastDollars) },
      { label: "Reserves (Actual)", value: formatDollars(r.reservesActualDollars) },
      {
        label: "Variance",
        value: `${r.netVarianceDollars > 0 ? "+" : ""}${formatDollars(r.netVarianceDollars)} (${r.variancePct > 0 ? "+" : ""}${formatPercent(r.variancePct)})`,
        tone: r.netVarianceDollars > 0 ? "destructive" : "success",
      },
    ];
    relatedAlertIds = r.alertIds;
  } else if (drill?.kind === "category") {
    const r = drill.row;
    title = formatCategory(r.reserveCategory);
    description = `Spans ${r.productCodes.length} product${r.productCodes.length === 1 ? "" : "s"}.`;
    extraTags = r.productCodes;
    metricRows = [
      { label: "Reserves (Forecast)", value: formatDollars(r.reservesForecastDollars) },
      { label: "Reserves (Actual)", value: formatDollars(r.reservesActualDollars) },
      {
        label: "Variance",
        value: `${r.netVarianceDollars > 0 ? "+" : ""}${formatDollars(r.netVarianceDollars)} (${r.variancePct > 0 ? "+" : ""}${formatPercent(r.variancePct)})`,
        tone: r.netVarianceDollars > 0 ? "destructive" : "success",
      },
    ];
    relatedAlertIds = r.alertIds;
  } else if (drill?.kind === "driver") {
    const r = drill.row;
    const contribCount = r.contributions?.length ?? 0;
    title = r.label;
    description = `${contribCount} contributing alert${contribCount === 1 ? "" : "s"} sum to this driver.`;
    extraTags = r.productCodes;
    metricRows = [
      {
        label: "Net Driver Effect",
        value: `${r.dollars > 0 ? "+" : ""}${formatDollars(r.dollars)}`,
        tone: r.dollars > 0 ? "destructive" : "success",
      },
    ];
  }

  const relatedAlerts = alerts.filter((a) => relatedAlertIds.includes(a.id));

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto" data-testid="sheet-drill-in">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>

        <div className="px-4 pb-4 space-y-5 mt-4">
          {extraTags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {extraTags.map((t) => (
                <Badge key={t} variant="outline" className="font-mono text-[10px]">
                  {t}
                </Badge>
              ))}
            </div>
          )}

          <div className="space-y-2">
            {metricRows.map((m) => (
              <div
                key={m.label}
                className="flex items-baseline justify-between border-b border-border/40 pb-2"
              >
                <span className="text-xs uppercase tracking-wider text-muted-foreground font-mono">
                  {m.label}
                </span>
                <span
                  className={cn(
                    "text-sm font-mono font-semibold",
                    m.tone === "success" && "text-success",
                    m.tone === "destructive" && "text-destructive"
                  )}
                >
                  {m.value}
                </span>
              </div>
            ))}
          </div>

          {/* Product drill: month-by-month underlying numbers from reserve_data */}
          {drill?.kind === "product" && (drill.row.monthRows?.length ?? 0) > 0 && (
            <div data-testid="drill-product-month-rows">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-2">
                Month-by-Month
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Month</TableHead>
                    <TableHead className="text-xs text-right">Forecast</TableHead>
                    <TableHead className="text-xs text-right">Actual</TableHead>
                    <TableHead className="text-xs text-right">Variance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {drill.row.monthRows.map((m) => (
                    <TableRow key={m.month}>
                      <TableCell className="text-xs font-mono">{m.monthLabel}</TableCell>
                      <TableCell className="text-xs font-mono text-right">
                        {formatDollars(m.reservesForecastDollars)}
                      </TableCell>
                      <TableCell className="text-xs font-mono text-right">
                        {formatDollars(m.reservesActualDollars)}
                      </TableCell>
                      <TableCell className="text-right">
                        <VarianceCell dollars={m.varianceDollars} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-[10px] text-muted-foreground mt-1.5 italic">
                Sums to the variance above. Source: <span className="font-mono">reserve_data</span>.
              </p>
            </div>
          )}

          {/* Category drill: per-product underlying numbers from reserve_data */}
          {drill?.kind === "category" && (drill.row.productRows?.length ?? 0) > 0 && (
            <div data-testid="drill-category-product-rows">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-2">
                By Product
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">Product</TableHead>
                    <TableHead className="text-xs text-right">Forecast</TableHead>
                    <TableHead className="text-xs text-right">Actual</TableHead>
                    <TableHead className="text-xs text-right">Variance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {drill.row.productRows.map((p) => (
                    <TableRow key={p.productCode}>
                      <TableCell className="text-xs">
                        <div className="font-semibold">{p.productName}</div>
                        <div className="text-[10px] text-muted-foreground font-mono">{p.productCode}</div>
                      </TableCell>
                      <TableCell className="text-xs font-mono text-right">
                        {formatDollars(p.reservesForecastDollars)}
                      </TableCell>
                      <TableCell className="text-xs font-mono text-right">
                        {formatDollars(p.reservesActualDollars)}
                      </TableCell>
                      <TableCell className="text-right">
                        <VarianceCell dollars={p.varianceDollars} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-[10px] text-muted-foreground mt-1.5 italic">
                Sums to the category variance above. Source: <span className="font-mono">reserve_data</span>.
              </p>
            </div>
          )}

          {/* Driver drill: per-alert decomposed contributions */}
          {drill?.kind === "driver" && (
            <div data-testid="drill-driver-contributions">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-2">
                Contributing Alerts ({drill.row.contributions?.length ?? 0})
              </div>
              {(drill.row.contributions?.length ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground italic">
                  No alerts contributed to this driver.
                </p>
              ) : (
                <div className="space-y-2">
                  {(drill.row.contributions ?? []).map((c) => {
                    // Gate on the stable machine key — the human-readable label can
                    // change without breaking display logic.
                    const isRateDriver = drill.row.key === "rateEffect";
                    const showReason = isRateDriver && !!c.rateChangeReason;
                    return (
                      <button
                        key={`${c.alertId}-${c.dollars}`}
                        onClick={() => onOpenAlert(c.alertId)}
                        className="w-full text-left rounded-md border border-border hover:border-primary/40 hover:bg-muted/30 p-3 transition-colors"
                        data-testid={`drill-driver-alert-${c.alertId}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-medium">
                              {c.productName ?? c.productCode} · {formatCategory(c.reserveCategory)}
                            </div>
                            <div className="text-[10px] text-muted-foreground font-mono">
                              {c.monthLabel}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <VarianceCell dollars={c.dollars} />
                            <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                          </div>
                        </div>
                        {showReason && (
                          <div
                            className="mt-2 border-l-2 border-primary/40 pl-2"
                            data-testid={`drill-driver-reason-${c.alertId}`}
                          >
                            <div className="flex items-center gap-1.5 mb-1">
                              <span className="text-[9px] uppercase tracking-wider text-muted-foreground font-mono">
                                Why {c.productName ?? c.productCode}'s rate moved:
                              </span>
                              {c.rateDriftType && (
                                <RateDriftBadge type={c.rateDriftType} />
                              )}
                            </div>
                            <div className="text-[11px] leading-snug text-foreground/80">
                              {c.rateChangeReason}
                            </div>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="text-[10px] text-muted-foreground mt-2 italic">
                {drill.row.key === "rateEffect"
                  ? "Each row shows the signed rate-change impact and the product-specific policy or contract change that drove it. Click to open the variance decomposition."
                  : "Each row is one alert's signed effect on this driver — they sum to the net effect above. Click to open the variance decomposition."}
              </p>
            </div>
          )}

          {/* Material Alerts (product / category drills) */}
          {(drill?.kind === "product" || drill?.kind === "category") && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono mb-2">
                Material Alerts ({relatedAlerts.length})
              </div>
              {relatedAlerts.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">
                  No material alerts triggered for this slice.
                </p>
              ) : (
                <div className="space-y-2">
                  {relatedAlerts.map((a) => (
                    <button
                      key={a.id}
                      onClick={() => onOpenAlert(a.id)}
                      className="w-full text-left rounded-md border border-border hover:border-primary/40 hover:bg-muted/30 p-3 transition-colors"
                      data-testid={`drill-alert-${a.id}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium">
                            {a.productName} · {formatCategory(a.reserveCategory)}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            {a.monthLabel}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <VarianceCell dollars={a.varianceDollars} />
                          <SeverityBadge severity={a.severity} />
                          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ────────────────────────────────────────────────────────────────────────
// ApprovalEmailSheet — seeded email thread for already-approved quarters.
// Shows the original "request for approval" sent by the FP&A Co-Pilot ~2
// business days before approvedAt, followed by the approver's reply at
// approvedAt. Both messages are reconstructed from the review payload so
// they always reflect the actual booked decision.
// ────────────────────────────────────────────────────────────────────────

function ApprovalEmailSheet({
  open,
  onClose,
  review,
}: {
  open: boolean;
  onClose: () => void;
  review: any;
}) {
  const action =
    review.action === "INCREASE"
      ? "INCREASE"
      : review.action === "RELEASE"
        ? "RELEASE"
        : "NO CHANGE";

  const approvedDate = review.approvedAt ? new Date(review.approvedAt) : null;
  // Request was sent ~2 calendar days before the approval was booked.
  const requestedDate = approvedDate
    ? new Date(approvedDate.getTime() - 2 * 24 * 60 * 60 * 1000)
    : null;

  const approverName: string = review.approvedBy ?? "Approver";
  const approverEmail = `${approverName.toLowerCase().replace(/[^a-z]+/g, ".")}@gtnpharma.com`;
  const senderEmail = "fpa-copilot@gtnpharma.com";

  const subject = `Approval needed: GTN Reserve Adjustment — ${review.quarterLabel} — ${action} ${formatDollars(review.totalAdjustmentDollars)}`;

  const topDriverLines: string[] = (review.topDrivers ?? [])
    .slice(0, 3)
    .map(
      (d: { label: string; dollars: number }, i: number) =>
        `  ${i + 1}. ${d.label}: ${d.dollars >= 0 ? "+" : "−"}${formatDollars(Math.abs(d.dollars))}`
    );

  const requestBody = [
    `Hi ${approverName.split(" ")[0] ?? approverName},`,
    ``,
    `Requesting your approval to book the recommended GTN reserve adjustment for ${review.quarterLabel}.`,
    ``,
    `RECOMMENDED ACTION`,
    `  ${action} ${formatDollars(review.totalAdjustmentDollars)}`,
    `  Net Sales impact: ${review.netSalesImpactDollars >= 0 ? "+" : "−"}${formatDollars(Math.abs(review.netSalesImpactDollars))}`,
    ``,
    `QUARTER SUMMARY`,
    `  Gross Sales: ${formatDollars(review.grossSalesDollars)}`,
    `  Reserves (Forecast): ${formatDollars(review.totalReservesForecastDollars)} (${formatPercent(review.gtnPctForecast)} GTN)`,
    `  Reserves (Actual):   ${formatDollars(review.totalReservesActualDollars)} (${formatPercent(review.gtnPctActual)} GTN)`,
    ``,
    topDriverLines.length ? `TOP DRIVERS\n${topDriverLines.join("\n")}` : "",
    ``,
    `RATIONALE`,
    `  ${review.rationale}`,
    ``,
    `Reply APPROVED to book, or open the dashboard to approve directly.`,
    ``,
    `— GTN Reserves Co-Pilot`,
  ]
    .filter(Boolean)
    .join("\n");

  const replyBody = [
    `Approved.`,
    ``,
    `Numbers tie to the close pack. Please book.`,
    ``,
    `${approverName}`,
  ].join("\n");

  const fmtDateTime = (d: Date | null) =>
    d
      ? d.toLocaleString(undefined, {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })
      : "—";

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-2xl overflow-y-auto"
        data-testid="sheet-approval-email"
      >
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Mail className="h-4 w-4" />
            Approval Email Thread
          </SheetTitle>
          <SheetDescription>
            Reconstructed from the booked decision for {review.quarterLabel}.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-4">
          {/* Original request */}
          <div
            className="rounded-md border border-border bg-card"
            data-testid="email-request"
          >
            <div className="border-b border-border p-3 space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-mono text-muted-foreground">
                  {fmtDateTime(requestedDate)}
                </div>
                <Badge variant="outline" className="text-[10px]">
                  Sent
                </Badge>
              </div>
              <div className="text-sm">
                <span className="text-muted-foreground">From: </span>
                <span className="font-medium">FP&amp;A Co-Pilot</span>{" "}
                <span className="text-muted-foreground">&lt;{senderEmail}&gt;</span>
              </div>
              <div className="text-sm">
                <span className="text-muted-foreground">To: </span>
                <span className="font-medium">{approverName}</span>{" "}
                <span className="text-muted-foreground">&lt;{approverEmail}&gt;</span>
              </div>
              <div className="text-sm">
                <span className="text-muted-foreground">Subject: </span>
                <span className="font-medium">{subject}</span>
              </div>
            </div>
            <pre className="p-3 text-xs whitespace-pre-wrap font-mono leading-relaxed text-foreground/90">
              {requestBody}
            </pre>
          </div>

          {/* Approval reply */}
          <div
            className="rounded-md border border-success/40 bg-success/5"
            data-testid="email-reply"
          >
            <div className="border-b border-success/30 p-3 space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-mono text-muted-foreground">
                  {fmtDateTime(approvedDate)}
                </div>
                <Badge
                  variant="outline"
                  className="text-[10px] border-success/40 text-success"
                >
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  Approved
                </Badge>
              </div>
              <div className="text-sm">
                <span className="text-muted-foreground">From: </span>
                <span className="font-medium">{approverName}</span>{" "}
                <span className="text-muted-foreground">&lt;{approverEmail}&gt;</span>
              </div>
              <div className="text-sm">
                <span className="text-muted-foreground">To: </span>
                <span className="font-medium">FP&amp;A Co-Pilot</span>{" "}
                <span className="text-muted-foreground">&lt;{senderEmail}&gt;</span>
              </div>
              <div className="text-sm">
                <span className="text-muted-foreground">Subject: </span>
                <span className="font-medium">Re: {subject}</span>
              </div>
            </div>
            <pre className="p-3 text-xs whitespace-pre-wrap font-mono leading-relaxed text-foreground/90">
              {replyBody}
            </pre>
          </div>

          <p className="text-[10px] text-muted-foreground italic">
            This thread is reconstructed from the booked decision for audit
            display only. The original message was sent via your mail client.
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
