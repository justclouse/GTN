import { useParams, Link } from "wouter";
import { useGetAlert, useGetVarianceNarrative, useUpdateAlertStatus, getGetAlertQueryKey, getGetVarianceNarrativeQueryKey } from "@workspace/api-client-react";
import { formatDollars, formatPercent } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, ArrowRight, ArrowDown, ArrowUp, CheckCircle, ClipboardList, Download, Loader2, Sparkles, AlertCircle, XCircle } from "lucide-react";
import {
  ComposedChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

// Maps a reserve category to the channel(s) where that reserve is paid out,
// so we can compute an "effective rate on applicable channel" that ties the
// top reserve dollars back to the channel mix table below.
const CATEGORY_CHANNEL_MAP: Record<string, string[]> = {
  Commercial_Rebates: ["Commercial"],
  Medicaid_Rebates: ["Medicaid_FFS", "Medicaid_MCO"],
  Medicare_Part_D: ["Medicare_Part_D"],
  "340B_Chargebacks": ["340B"],
  Copay_Cards: ["Commercial"],
  Returns: ["Commercial", "Medicaid_FFS", "Medicaid_MCO", "Medicare_Part_D", "340B", "VA_DoD", "Cash"],
  Wholesaler_Fees: ["Commercial", "Medicare_Part_D", "VA_DoD"],
  Prompt_Pay: ["Commercial", "Medicare_Part_D", "VA_DoD", "Cash"],
};

function channelAppliesToCategory(channel: string, category: string): boolean {
  return CATEGORY_CHANNEL_MAP[category]?.includes(channel) ?? false;
}

// Mirrors the rateDriftType enum on the API.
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
        "inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono uppercase tracking-wider leading-none",
        meta.cls,
      )}
      data-testid={`rate-drift-badge-${type}`}
    >
      {meta.label}
    </span>
  );
}

export default function VarianceDetail() {
  const { id } = useParams<{ id: string }>();
  const alertId = parseInt(id || "0", 10);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: alertDetail, isLoading: isLoadingAlert } = useGetAlert(alertId, {
    query: { enabled: !!alertId, queryKey: getGetAlertQueryKey(alertId) }
  });

  // Click-to-generate: only fetched when the user presses the button
  const {
    data: narrativeData,
    isFetching: isLoadingNarrative,
    refetch: refetchNarrative,
  } = useGetVarianceNarrative(alertId, {
    query: {
      enabled: false,
      queryKey: getGetVarianceNarrativeQueryKey(alertId),
    },
  });

  const updateStatus = useUpdateAlertStatus();

  const setStatus = (status: string, label: string) => {
    updateStatus.mutate(
      { id: alertId, data: { status } },
      {
        onSuccess: () => {
          toast({
            title: "Status Updated",
            description: `Alert marked as ${label}.`,
          });
          queryClient.invalidateQueries({ queryKey: getGetAlertQueryKey(alertId) });
        }
      }
    );
  };

  const handleMarkReviewed = () => setStatus("reviewed", "under review");
  const handleResolve = () => setStatus("resolved", "resolved");
  const handleDismiss = () => setStatus("dismissed", "dismissed");

  const handleExport = () => {
    toast({
      title: "Memo Exported",
      description: "Variance memo has been exported to PDF.",
    });
  };

  if (isLoadingAlert || !alertDetail) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-96 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    );
  }

  const { alert, decomposition, channelBreakdown, recommendation } = alertDetail;

  const waterfallData = [
    { name: "Volume", value: decomposition.volumeEffect },
    { name: "Price", value: decomposition.priceEffect },
    { name: "Channel Mix", value: decomposition.channelMixEffect },
    { name: "Rate", value: decomposition.rateEffect },
    { name: "Timing", value: decomposition.timingEffect },
  ];

  const getSeverityBadge = (severity: string) => {
    switch (severity.toLowerCase()) {
      case "critical": return <Badge variant="destructive" className="uppercase text-[10px]">Critical</Badge>;
      case "high": return <Badge variant="outline" className="bg-warning/20 text-warning border-warning/50 uppercase text-[10px]">High</Badge>;
      case "medium": return <Badge variant="secondary" className="uppercase text-[10px]">Medium</Badge>;
      default: return <Badge variant="outline" className="uppercase text-[10px]">{severity}</Badge>;
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case "new": return <Badge variant="default" className="uppercase text-[10px] bg-primary/20 text-primary hover:bg-primary/30">New</Badge>;
      case "reviewed":
      case "under_review": return <Badge variant="secondary" className="uppercase text-[10px]">Under Review</Badge>;
      case "resolved": return <Badge variant="outline" className="uppercase text-[10px] bg-success/15 text-success border-success/40">Resolved</Badge>;
      case "dismissed": return <Badge variant="outline" className="uppercase text-[10px] text-muted-foreground line-through">Dismissed</Badge>;
      default: return <Badge variant="outline" className="uppercase text-[10px]">{status}</Badge>;
    }
  };

  const isIncrease = recommendation.action === "INCREASE";
  const recColor = isIncrease ? "destructive" : "success";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/alerts" className="text-muted-foreground hover:text-foreground transition-colors p-2 -ml-2 rounded-full hover:bg-muted">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-3">
            Variance Detail
            {getSeverityBadge(alert.severity)}
            {getStatusBadge(alert.status)}
          </h2>
          <div className="flex items-center text-sm text-muted-foreground gap-2 mt-1">
            <span className="font-semibold text-foreground">{alert.productName} ({alert.productCode})</span>
            <span>&bull;</span>
            <span>{alert.reserveCategory.replace('_', ' ')}</span>
            <span>&bull;</span>
            <span>{alert.monthLabel}</span>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2 flex-wrap justify-end">
          <Button variant="outline" size="sm" onClick={handleExport} data-testid="button-export-memo">
            <Download className="h-4 w-4 mr-2" /> Export Memo
          </Button>
          <Link href="/quarterly-review">
            <Button variant="outline" size="sm" data-testid="button-defer-quarterly">
              <ClipboardList className="h-4 w-4 mr-2" /> Defer to Quarterly Review
            </Button>
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={handleDismiss}
            disabled={alert.status === "dismissed" || alert.status === "resolved" || updateStatus.isPending}
            data-testid="button-dismiss"
            title={alert.status === "resolved" ? "Already resolved — terminal state" : undefined}
          >
            <XCircle className="h-4 w-4 mr-2" />
            {alert.status === "dismissed" ? "Dismissed" : "Dismiss"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleMarkReviewed}
            disabled={alert.status === "reviewed" || alert.status === "resolved" || alert.status === "dismissed" || updateStatus.isPending}
            data-testid="button-mark-reviewed"
          >
            {updateStatus.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle className="h-4 w-4 mr-2" />}
            {alert.status === "reviewed" ? "Under Review" : "Mark Under Review"}
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={handleResolve}
            disabled={alert.status === "resolved" || alert.status === "dismissed" || updateStatus.isPending}
            data-testid="button-resolve"
            className="bg-success hover:bg-success/90 text-white"
          >
            <CheckCircle className="h-4 w-4 mr-2" />
            {alert.status === "resolved" ? "Resolved" : "Resolve"}
          </Button>
        </div>
      </div>

      {/* Recommendation Module — actionable, side-by-side actual vs estimate */}
      <Card className={cn(
        "border-2",
        isIncrease ? "border-destructive/40 bg-destructive/5" : "border-success/40 bg-success/5"
      )}>
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <AlertCircle className={cn("h-5 w-5", isIncrease ? "text-destructive" : "text-success")} />
                Recommendation
              </CardTitle>
              <CardDescription className="mt-1">{recommendation.rationale}</CardDescription>
              {alert.rateChangeReason && (
                <div
                  className="mt-3 rounded-md border border-primary/30 bg-primary/5 px-3 py-2"
                  data-testid="alert-rate-change-reason"
                >
                  <div className="flex items-center gap-2 mb-1">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
                      Why {alert.productName}'s reserve rate was wrong
                    </div>
                    {alert.rateDriftType && (
                      <RateDriftBadge type={alert.rateDriftType} />
                    )}
                  </div>
                  <div className="text-sm leading-snug text-foreground/90">
                    {alert.rateChangeReason}
                  </div>
                </div>
              )}
            </div>
            <div className={cn(
              "shrink-0 px-4 py-3 rounded-lg border text-right",
              isIncrease
                ? "bg-destructive/10 border-destructive/40 text-destructive"
                : "bg-success/10 border-success/40 text-success"
            )}>
              <div className="flex items-center gap-2 text-xs uppercase tracking-wider font-semibold mb-1 justify-end">
                {isIncrease ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                {recommendation.action} RESERVES
              </div>
              <div className="text-2xl font-bold font-mono">
                {formatDollars(Math.abs(recommendation.varianceDollars))}
              </div>
              <div className="text-xs mt-1 opacity-80">
                Net Sales Impact: {recommendation.netSalesImpact > 0 ? "+" : ""}{formatDollars(recommendation.netSalesImpact)}
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
            {/* Estimate side */}
            <div className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">Estimate (Forecast)</div>
                <Badge variant="outline" className="text-[10px]">Original Plan</Badge>
              </div>
              <div className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-muted-foreground">{alert.reserveCategory.replace('_', ' ')} Reserve</span>
                  <span className="font-mono font-semibold">{formatDollars(recommendation.forecastReserve)}</span>
                </div>
                <div className="flex items-baseline justify-between" title="Reserve dollars divided by total product gross sales for the period">
                  <span className="text-xs text-muted-foreground">% of Total Gross</span>
                  <div className="text-right">
                    <span className="font-mono">{formatPercent(recommendation.forecastReserveRatePct)}</span>
                    <div className="text-[10px] text-muted-foreground font-mono">{formatDollars(recommendation.forecastReserve)} ÷ {formatDollars(recommendation.grossSales)}</div>
                  </div>
                </div>
                <div className="border-t border-border pt-3 flex items-baseline justify-between">
                  <span className="text-sm">Net Sales</span>
                  <div className="text-right">
                    <div className="font-mono font-bold text-lg">{formatDollars(recommendation.netSalesForecast)}</div>
                    <div className="text-[11px] text-muted-foreground font-mono">{formatPercent(recommendation.netSalesForecastPct)} of gross</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Actual side */}
            <div className={cn(
              "rounded-lg border p-4",
              isIncrease ? "border-destructive/40 bg-destructive/5" : "border-success/40 bg-success/5"
            )}>
              <div className="flex items-center justify-between mb-3">
                <div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">Actual (Booked)</div>
                <Badge variant={recColor as any} className="text-[10px]">Period Close</Badge>
              </div>
              <div className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-muted-foreground">{alert.reserveCategory.replace('_', ' ')} Reserve</span>
                  <span className="font-mono font-semibold">{formatDollars(recommendation.actualReserve)}</span>
                </div>
                <div className="flex items-baseline justify-between" title="Reserve dollars divided by total product gross sales for the period">
                  <span className="text-xs text-muted-foreground">% of Total Gross</span>
                  <div className="text-right">
                    <span className="font-mono">{formatPercent(recommendation.actualReserveRatePct)}</span>
                    <div className="text-[10px] text-muted-foreground font-mono">{formatDollars(recommendation.actualReserve)} ÷ {formatDollars(recommendation.grossSales)}</div>
                  </div>
                </div>
                <div className="border-t border-border pt-3 flex items-baseline justify-between">
                  <span className="text-sm">Net Sales</span>
                  <div className="text-right">
                    <div className="font-mono font-bold text-lg">{formatDollars(recommendation.netSalesActual)}</div>
                    <div className="text-[11px] text-muted-foreground font-mono">{formatPercent(recommendation.netSalesActualPct)} of gross</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Top drivers */}
          {recommendation.topDrivers.length > 0 && (
            <div className="mt-4 pt-4 border-t border-border/50">
              <div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-2">What's driving the change</div>
              <div className="flex flex-wrap gap-2">
                {recommendation.topDrivers.map((d, i) => {
                  const isUnfavorable = d.dollars > 0;
                  return (
                    <div
                      key={i}
                      className={cn(
                        "flex items-center gap-2 px-3 py-1.5 rounded-md border text-sm",
                        isUnfavorable
                          ? "bg-destructive/10 border-destructive/30 text-destructive"
                          : "bg-success/10 border-success/30 text-success"
                      )}
                    >
                      {isUnfavorable ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                      <span className="font-medium">{d.label}</span>
                      <span className="font-mono">{d.dollars > 0 ? "+" : ""}{formatDollars(d.dollars)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-4 pt-4 border-t border-border/50 grid grid-cols-3 gap-4 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">Gross Sales (Period)</div>
              <div className="font-mono font-semibold">{formatDollars(recommendation.grossSales)}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Total Reserves (Estimate)</div>
              <div className="font-mono font-semibold">{formatDollars(recommendation.totalReservesForecast)}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Total Reserves (Actual)</div>
              <div className="font-mono font-semibold">{formatDollars(recommendation.totalReservesActual)}</div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Variance Decomposition</CardTitle>
            <CardDescription>Attribution of variance to underlying drivers</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[350px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={waterfallData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `$${(v/1e6).toFixed(0)}M`} />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--muted)/0.5)' }}
                    contentStyle={{ backgroundColor: 'hsl(var(--popover))', borderColor: 'hsl(var(--border))', color: 'hsl(var(--popover-foreground))' }}
                    formatter={(value: number) => [formatDollars(value), 'Impact']}
                  />
                  <ReferenceLine y={0} stroke="hsl(var(--border))" />
                  <Bar
                    dataKey="value"
                    radius={[2, 2, 0, 0]}
                    shape={(props: any) => {
                      const { x, y, width, height, value } = props;
                      const fill = value > 0 ? "hsl(var(--destructive))" : "hsl(var(--success))";
                      const safeHeight = Math.abs(height);
                      const safeY = height < 0 ? y + height : y;
                      return <rect x={x} y={safeY} width={width} height={safeHeight} fill={fill} rx={2} />;
                    }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="flex items-center justify-center gap-6 mt-4 pt-4 border-t border-border">
              <div className="text-center">
                <div className="text-sm text-muted-foreground">Total Variance</div>
                <div className={cn("text-xl font-mono font-bold", alert.varianceDollars > 0 ? "text-destructive" : "text-success")}>
                  {formatDollars(alert.varianceDollars)}
                </div>
              </div>
              <div className="text-center">
                <div className="text-sm text-muted-foreground">Variance %</div>
                <div className={cn("text-xl font-mono font-bold", alert.variancePct > 0 ? "text-destructive" : "text-success")}>
                  {formatPercent(alert.variancePct)}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Co-Pilot Analysis: click-to-generate */}
        <Card className="flex flex-col border-primary/20 bg-primary/5">
          <CardHeader className="pb-3 border-b border-primary/10">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-primary">
                <Sparkles className="h-4 w-4" />
                Co-Pilot Analysis
              </CardTitle>
              <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[10px] uppercase font-mono tracking-wider px-2 py-0.5">
                AI Generated
              </Badge>
            </div>
            <CardDescription>Plain-English narrative explaining the variance and recommendation</CardDescription>
          </CardHeader>
          <CardContent className="pt-4 flex-1 overflow-auto">
            {isLoadingNarrative ? (
              <div className="flex flex-col items-center justify-center h-48 space-y-4">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground font-mono">Generating analysis...</p>
              </div>
            ) : narrativeData ? (
              <div className="space-y-4">
                <div className="text-sm space-y-3 prose prose-sm dark:prose-invert prose-p:leading-relaxed prose-p:text-muted-foreground max-w-none">
                  {narrativeData.narrative.split('\n\n').map((para, i) => (
                    <p key={i}>{para}</p>
                  ))}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs"
                  onClick={() => refetchNarrative()}
                >
                  <Sparkles className="h-3 w-3 mr-1.5" />
                  Regenerate
                </Button>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center text-center py-8 space-y-4">
                <div className="p-3 bg-primary/10 rounded-full">
                  <Sparkles className="h-6 w-6 text-primary" />
                </div>
                <div className="space-y-1.5">
                  <p className="text-sm font-medium">AI analysis on demand</p>
                  <p className="text-xs text-muted-foreground max-w-xs">
                    Generate a written narrative grounded in the numbers above. Uses Claude — runs only when you ask.
                  </p>
                </div>
                <Button onClick={() => refetchNarrative()} size="sm">
                  <Sparkles className="h-4 w-4 mr-2" />
                  Generate Analysis
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Channel Level Breakdown</CardTitle>
            <CardDescription>Sales distribution across channels for {alert.monthLabel}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead>Channel</TableHead>
                    <TableHead className="text-right">Units</TableHead>
                    <TableHead className="text-right">Gross Sales</TableHead>
                    <TableHead className="text-right">Mix %</TableHead>
                    <TableHead className="text-right">{alert.reserveCategory.replace(/_/g, ' ')}<br/><span className="text-[10px] font-normal text-muted-foreground normal-case">applies to channel?</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {channelBreakdown.map((channel) => {
                    const applies = channelAppliesToCategory(channel.channel, alert.reserveCategory);
                    return (
                      <TableRow key={channel.id}>
                        <TableCell className="font-medium">{channel.channel.replace('_', ' ')}</TableCell>
                        <TableCell className="text-right font-mono">{channel.units.toLocaleString()}</TableCell>
                        <TableCell className="text-right font-mono">{formatDollars(channel.dollars)}</TableCell>
                        <TableCell className="text-right font-mono">{formatPercent(channel.channelMixPct)}</TableCell>
                        <TableCell className="text-right">
                          {applies ? (
                            <Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/30">Yes</Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Reserve → Channel Bridge: ties top reserve dollars to the channel(s) below */}
            {(() => {
              const applicableGross = channelBreakdown
                .filter(c => channelAppliesToCategory(c.channel, alert.reserveCategory))
                .reduce((s, c) => s + c.dollars, 0);
              const applicableChannels = channelBreakdown
                .filter(c => channelAppliesToCategory(c.channel, alert.reserveCategory))
                .map(c => c.channel.replace(/_/g, ' '));
              if (applicableGross <= 0) return null;
              const channelRateForecast = (recommendation.forecastReserve / applicableGross) * 100;
              const channelRateActual = (recommendation.actualReserve / applicableGross) * 100;
              return (
                <div className="mt-4 pt-4 border-t border-border/50">
                  <div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-2">
                    How the {alert.reserveCategory.replace(/_/g, ' ')} reserve ties to the channel mix
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                    <div className="rounded-md border border-border bg-muted/30 p-3">
                      <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Applicable channel(s)</div>
                      <div className="font-medium">{applicableChannels.join(' + ')}</div>
                      <div className="font-mono text-xs text-muted-foreground mt-1">{formatDollars(applicableGross)} gross</div>
                    </div>
                    <div className="rounded-md border border-border bg-muted/30 p-3">
                      <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Forecast effective rate on channel</div>
                      <div className="font-mono font-semibold">{formatPercent(channelRateForecast)}</div>
                      <div className="font-mono text-[10px] text-muted-foreground mt-1">
                        {formatDollars(recommendation.forecastReserve)} ÷ {formatDollars(applicableGross)}
                      </div>
                    </div>
                    <div className="rounded-md border border-border bg-muted/30 p-3">
                      <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Actual effective rate on channel</div>
                      <div className={cn(
                        "font-mono font-semibold",
                        channelRateActual > channelRateForecast ? "text-destructive" : "text-success"
                      )}>{formatPercent(channelRateActual)}</div>
                      <div className="font-mono text-[10px] text-muted-foreground mt-1">
                        {formatDollars(recommendation.actualReserve)} ÷ {formatDollars(applicableGross)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
