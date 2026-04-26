import { useState } from "react";
import {
  useGetDashboard,
  useGetPeriodKpis,
  useGetQuarterlyHeatmap,
  useListQuarters,
} from "@workspace/api-client-react";
import { formatDollars, formatPercent } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowRight, CalendarDays, CheckCircle2, ClipboardList, Clock, TrendingDown, TrendingUp } from "lucide-react";
import { Link } from "wouter";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { cn } from "@/lib/utils";

// KPI strip period selector (top strip only)
const PERIOD_OPTIONS = [
  { value: "1", label: "1M", title: "1 Month" },
  { value: "3", label: "1Q", title: "1 Quarter" },
  { value: "6", label: "2Q", title: "2 Quarters" },
  { value: "9", label: "3Q", title: "3 Quarters" },
  { value: "12", label: "1Y", title: "1 Year" },
] as const;

// Trend chart period selector — filters the 24-month trend data client-side
const TREND_PERIOD_OPTIONS = [
  { value: "3",  label: "3M", title: "3 Months" },
  { value: "6",  label: "6M", title: "6 Months" },
  { value: "12", label: "1Y", title: "1 Year" },
  { value: "24", label: "2Y", title: "2 Years" },
] as const;

type Tone = "good" | "bad" | "neutral";

function KpiCard({
  title,
  value,
  comparisonLabel,
  comparisonValue,
  comparisonTone,
}: {
  title: string;
  value: string;
  comparisonLabel: string;
  comparisonValue: string;
  comparisonTone: Tone;
}) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-4">
        <div className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider truncate">
          {title}
        </div>
        <div className="text-xl font-bold font-mono mt-1.5 truncate" title={value}>{value}</div>
        <div className="mt-2 text-[10px] flex items-baseline gap-1 whitespace-nowrap overflow-hidden">
          <span className="text-muted-foreground">{comparisonLabel}</span>
          <span
            className={cn(
              "font-mono font-semibold truncate",
              comparisonTone === "good" && "text-success",
              comparisonTone === "bad" && "text-destructive",
              comparisonTone === "neutral" && "text-foreground/80"
            )}
            title={comparisonValue}
          >
            {comparisonValue}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

function formatBps(bps: number): string {
  const sign = bps > 0 ? "+" : bps < 0 ? "−" : "";
  return `${sign}${Math.abs(bps).toFixed(0)} bps`;
}

function formatSignedDollars(n: number): string {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatDollars(Math.abs(n))}`;
}

// Color a quarterly-heatmap cell by signed variance + severity intensity.
// Negative variance is favorable (green); positive is unfavorable (red).
// Low-severity cells still carry a faint sign tint so the sign cue stays consistent
// across the whole grid; intensity scales up with severity.
function getQuarterCellClasses(varianceDollars: number, severity: string): string {
  const sev = severity.toLowerCase();
  if (varianceDollars === 0) {
    return "bg-muted/40 text-muted-foreground border-border";
  }
  const favorable = varianceDollars < 0;
  if (favorable) {
    if (sev === "critical") return "bg-success/30 text-success border-success/50";
    if (sev === "high") return "bg-success/20 text-success border-success/40";
    if (sev === "medium") return "bg-success/15 text-success border-success/30";
    return "bg-success/8 text-success/80 border-success/20";
  }
  if (sev === "critical") return "bg-destructive/30 text-destructive border-destructive/50";
  if (sev === "high") return "bg-orange-500/20 text-orange-500 border-orange-500/40";
  if (sev === "medium") return "bg-warning/20 text-warning border-warning/40";
  return "bg-destructive/8 text-destructive/80 border-destructive/20";
}

// Map a quarter id like "2025-Q4" → first month of that quarter as a YYYY-MM-DD
// after/before pair, used to narrow the alerts feed when a heatmap cell is clicked.
function quarterToBounds(quarter: string): { after: string; before: string } | null {
  const m = /^(\d{4})-Q([1-4])$/.exec(quarter);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const q = parseInt(m[2], 10);
  const startMonth = (q - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const after = `${year}-${String(startMonth).padStart(2, "0")}-01`;
  const lastDay = new Date(year, endMonth, 0).getDate();
  const before = `${year}-${String(endMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { after, before };
}

export default function Dashboard() {
  const [periodMonths, setPeriodMonths] = useState<string>("12");
  const [trendPeriod, setTrendPeriod] = useState<string>("24");
  const { data: dashboard, isLoading } = useGetDashboard();
  const { data: periodKpis, isLoading: periodLoading } = useGetPeriodKpis(
    { months: parseInt(periodMonths, 10) as 1 | 3 | 6 | 9 | 12 },
  );
  const { data: quarterlyHeatmap, isLoading: heatmapLoading } = useGetQuarterlyHeatmap();
  const { data: quarters, isLoading: quartersLoading } = useListQuarters();

  if (isLoading || !dashboard) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-96" />
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {[...Array(6)].map((_, i) => <Skeleton key={i} className="h-24 w-full" />)}
        </div>
        <Skeleton className="h-80 w-full" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Skeleton className="h-96 w-full lg:col-span-2" />
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    );
  }

  const { trendData } = dashboard;

  // Slice trendData to the last N months based on selected trend period
  const trendMonths = parseInt(trendPeriod, 10);
  const visibleTrendData = trendData.slice(-trendMonths);
  const trendPeriodLabel = TREND_PERIOD_OPTIONS.find(o => o.value === trendPeriod)?.title ?? "2 Years";

  // Build product × quarter matrix from the quarterly heatmap data
  const cells = quarterlyHeatmap ?? [];
  const productEntries = Array.from(
    new Map(cells.map(h => [h.productCode, { code: h.productCode, name: h.productName }])).values()
  );
  // Quarters sorted descending (most recent first); show last 8 (which is exactly our 24-month dataset)
  const quarterIds = Array.from(new Set(cells.map(h => h.quarter))).sort().reverse();
  const quarterLabelMap = new Map(cells.map(h => [h.quarter, h.quarterLabel] as const));
  const visibleQuarters = quarterIds.slice(0, 8);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Command Center</h2>
          <p className="text-sm text-muted-foreground mt-1">Portfolio-wide reserve health at a glance. Drill into <Link href="/quarterly-review" className="text-primary underline-offset-4 hover:underline">Quarterly Review</Link> to act on the close, or jump straight to open <Link href="/alerts" className="text-primary underline-offset-4 hover:underline">Alerts</Link>.</p>
        </div>
      </div>

      {/* Period selector + 6 KPIs — actuals vs forecast for the selected window.
          Selector ONLY drives this strip; the heatmap, trend chart, and decisions
          timeline below stay on their own (longer) horizons. */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5" />
            <span className="font-mono uppercase tracking-wider">Period:</span>
            <span className="font-mono text-foreground" data-testid="period-label">
              {periodKpis?.periodLabel ?? "—"}
            </span>
            <span className="text-muted-foreground/60 hidden md:inline">· comparisons vs forecast</span>
          </div>
          <Tabs value={periodMonths} onValueChange={setPeriodMonths}>
            <TabsList className="h-8" data-testid="tabs-period">
              {PERIOD_OPTIONS.map(opt => (
                <TabsTrigger
                  key={opt.value}
                  value={opt.value}
                  className="text-xs px-3 h-7"
                  title={opt.title}
                  data-testid={`tab-period-${opt.value}`}
                >
                  {opt.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        <div className={cn(
          "grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 transition-opacity",
          periodLoading && "opacity-60"
        )}>
          {!periodKpis && [...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
          {periodKpis && (
            <>
              <KpiCard
                title="Gross Sales"
                value={formatDollars(periodKpis.grossSales)}
                comparisonLabel="period total"
                comparisonValue={`${periodKpis.monthsCount} mo`}
                comparisonTone="neutral"
              />
              <KpiCard
                title="Net Sales (Actual)"
                value={formatDollars(periodKpis.netSalesActual)}
                comparisonLabel="vs forecast"
                comparisonValue={formatSignedDollars(periodKpis.netSalesActual - periodKpis.netSalesForecast)}
                comparisonTone={
                  periodKpis.netSalesActual >= periodKpis.netSalesForecast ? "good" : "bad"
                }
              />
              <KpiCard
                title="Reserves (Actual)"
                value={formatDollars(periodKpis.reservesActual)}
                comparisonLabel="forecast"
                comparisonValue={formatDollars(periodKpis.reservesForecast)}
                comparisonTone="neutral"
              />
              <KpiCard
                title="Reserve $ Variance"
                value={formatSignedDollars(periodKpis.reserveVarianceDollars)}
                comparisonLabel="vs forecast"
                comparisonValue={`${periodKpis.reserveVariancePct > 0 ? "+" : ""}${periodKpis.reserveVariancePct.toFixed(1)}%`}
                // Positive variance = over-reserved = unfavorable to net sales.
                comparisonTone={
                  periodKpis.reserveVarianceDollars > 0
                    ? "bad"
                    : periodKpis.reserveVarianceDollars < 0
                      ? "good"
                      : "neutral"
                }
              />
              <KpiCard
                title="GTN % (Actual)"
                value={formatPercent(periodKpis.gtnPctActual)}
                comparisonLabel="forecast"
                comparisonValue={formatPercent(periodKpis.gtnPctForecast)}
                comparisonTone="neutral"
              />
              <KpiCard
                title="Net Price Drift"
                value={formatBps(periodKpis.gtnDriftBps)}
                comparisonLabel="vs forecast"
                comparisonValue={
                  periodKpis.gtnDriftBps > 0
                    ? "erosion"
                    : periodKpis.gtnDriftBps < 0
                      ? "gain"
                      : "on plan"
                }
                comparisonTone={
                  periodKpis.gtnDriftBps > 0
                    ? "bad"
                    : periodKpis.gtnDriftBps < 0
                      ? "good"
                      : "neutral"
                }
              />
            </>
          )}
        </div>
      </div>

      {/* Temporal Variance Heatmap — Products × Quarters (REPLACED snapshot heatmap) */}
      <Card>
        <CardHeader>
          <CardTitle>Variance Pattern by Quarter</CardTitle>
          <CardDescription>
            Each cell is the <span className="font-medium">net</span> reserve variance vs forecast — sum of all 8 reserve categories across the 3 months in the quarter. Red = under-reserved (unfavorable), green = over-reserved (favorable). Individual alerts may be larger than the cell total when offset by favorable variances in other categories.{" "}
            <span className="text-primary font-medium">Click any cell to drill into its alerts.</span>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {heatmapLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : productEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">No quarterly data available yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-muted/50">
                  <tr>
                    <th className="px-4 py-3 font-medium">Product</th>
                    {visibleQuarters.map(q => (
                      <th key={q} className="px-3 py-3 font-medium whitespace-nowrap text-center">
                        {quarterLabelMap.get(q) ?? q}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {productEntries.map(p => (
                    <tr key={p.code} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 font-medium">
                        <div>{p.name}</div>
                        <div className="text-xs text-muted-foreground font-mono">{p.code}</div>
                      </td>
                      {visibleQuarters.map(q => {
                        const cell = cells.find(c => c.productCode === p.code && c.quarter === q);
                        if (!cell) return <td key={q} className="px-2 py-2 text-center text-muted-foreground">-</td>;
                        const bounds = quarterToBounds(q);
                        const href = bounds
                          ? `/alerts?product=${encodeURIComponent(p.code)}&after=${bounds.after}&before=${bounds.before}&quarterLabel=${encodeURIComponent(cell.quarterLabel)}&status=all`
                          : `/alerts?product=${encodeURIComponent(p.code)}`;
                        return (
                          <td key={q} className="px-2 py-2">
                            <Link href={href}>
                              <div
                                title={`${p.name} ${cell.quarterLabel}: ${formatDollars(cell.varianceDollars)} (${cell.alertCount} alert${cell.alertCount === 1 ? "" : "s"})`}
                                className={cn(
                                  "px-2 py-1.5 rounded text-center border font-mono text-xs flex flex-col gap-0.5 cursor-pointer transition-all min-w-[88px]",
                                  "hover:scale-[1.04] hover:shadow-md hover:ring-2 hover:ring-primary/40",
                                  getQuarterCellClasses(cell.varianceDollars, cell.severity)
                                )}
                              >
                                <span>{cell.varianceDollars > 0 ? "+" : ""}{formatDollars(cell.varianceDollars)}</span>
                                <span className="opacity-70 text-[10px]">
                                  {cell.alertCount > 0 ? `${cell.alertCount} alert${cell.alertCount === 1 ? "" : "s"}` : "no alerts"}
                                </span>
                              </div>
                            </Link>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-start justify-between gap-4">
              <div>
                <CardTitle>GTN Reserve Trend ({trendPeriodLabel})</CardTitle>
                <CardDescription>Stacked percentage of gross sales by reserve category</CardDescription>
              </div>
              <Tabs value={trendPeriod} onValueChange={setTrendPeriod}>
                <TabsList className="h-8">
                  {TREND_PERIOD_OPTIONS.map(opt => (
                    <TabsTrigger key={opt.value} value={opt.value} className="text-xs px-2.5 h-7" title={opt.title}>
                      {opt.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          </CardHeader>
          <CardContent>
            <div className="h-[350px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={visibleTrendData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis
                    dataKey="monthLabel"
                    stroke="hsl(var(--muted-foreground))"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={30}
                  />
                  <YAxis
                    stroke="hsl(var(--muted-foreground))"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={{ backgroundColor: 'hsl(var(--popover))', borderColor: 'hsl(var(--border))', color: 'hsl(var(--popover-foreground))' }}
                    itemStyle={{ color: 'hsl(var(--popover-foreground))' }}
                    formatter={(value: number) => [`${value.toFixed(1)}%`, undefined]}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '12px' }} />
                  <Area type="monotone" dataKey="medicaidRebatesPct" name="Medicaid" stackId="1" stroke="hsl(var(--chart-1))" fill="hsl(var(--chart-1))" />
                  <Area type="monotone" dataKey="chargebacks340bPct" name="340B" stackId="1" stroke="hsl(var(--chart-2))" fill="hsl(var(--chart-2))" />
                  <Area type="monotone" dataKey="commercialRebatesPct" name="Commercial" stackId="1" stroke="hsl(var(--chart-3))" fill="hsl(var(--chart-3))" />
                  <Area type="monotone" dataKey="medicarePartDPct" name="Medicare Part D" stackId="1" stroke="hsl(var(--chart-4))" fill="hsl(var(--chart-4))" />
                  <Area type="monotone" dataKey="copayCardsPct" name="Copay" stackId="1" stroke="hsl(var(--chart-5))" fill="hsl(var(--chart-5))" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Quarterly Decisions Timeline (REPLACED Active Alerts panel) */}
        <Card className="h-full">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="h-5 w-5 text-primary" />
                Decisions Timeline
              </CardTitle>
              <Link href="/quarterly-review" className="text-sm text-primary hover:underline">Review</Link>
            </div>
            <CardDescription>Recent quarter-close adjustments</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            {quartersLoading || !quarters ? (
              <div className="px-4 space-y-3">
                {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
              </div>
            ) : (
              <div className="divide-y divide-border">
                {quarters.slice(0, 6).map(q => {
                  const isApproved = q.status === "APPROVED";
                  const isUnfavorable = q.action === "INCREASE";
                  const isFavorable = q.action === "RELEASE";
                  return (
                    <Link key={q.quarter} href="/quarterly-review">
                      <div className="p-4 hover:bg-muted/50 transition-colors cursor-pointer group" data-testid={`timeline-quarter-${q.quarter}`}>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-sm">{q.quarterLabel}</span>
                            {q.isCurrent && (
                              <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 border-primary/40 text-primary">
                                CURRENT
                              </Badge>
                            )}
                          </div>
                          {isApproved ? (
                            <Badge className="text-[9px] px-1.5 py-0 h-4 bg-success/15 text-success border-success/40 border hover:bg-success/20" variant="outline">
                              <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" /> APPROVED
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 border-warning/40 text-warning">
                              <Clock className="h-2.5 w-2.5 mr-0.5" /> PENDING
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs text-muted-foreground">
                            {q.action === "NO_CHANGE" ? "No adjustment" : (
                              <>
                                {isUnfavorable && <span className="text-destructive font-medium">INCREASE</span>}
                                {isFavorable && <span className="text-success font-medium">RELEASE</span>}
                                <span className="font-mono ml-1">{formatDollars(q.totalAdjustmentDollars)}</span>
                              </>
                            )}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            {q.alertCount} alert{q.alertCount === 1 ? "" : "s"}
                          </div>
                        </div>
                        {isApproved && q.approvedAt && (
                          <div className="text-[10px] text-muted-foreground mt-1.5 font-mono">
                            Booked {new Date(q.approvedAt).toLocaleDateString()} · {q.approvedBy}
                          </div>
                        )}
                        <div className="flex items-center text-primary text-xs mt-2 opacity-0 group-hover:opacity-100 transition-opacity">
                          Open review <ArrowRight className="h-3 w-3 ml-1" />
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
