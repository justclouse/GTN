import { useGetDashboard, getGetDashboardQueryKey } from "@workspace/api-client-react";
import { formatDollars, formatPercent } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, TrendingDown, TrendingUp } from "lucide-react";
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

function KpiCard({ title, value, momDelta, yoyDelta, isPositiveGood = true }: { title: string, value: string, momDelta: number, yoyDelta: number, isPositiveGood?: boolean }) {
  const isMomGood = isPositiveGood ? momDelta >= 0 : momDelta <= 0;
  const isYoyGood = isPositiveGood ? yoyDelta >= 0 : yoyDelta <= 0;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
        <div className="flex items-center justify-between mt-4">
          <div className="flex flex-col">
            <span className="text-xs text-muted-foreground mb-1">MoM</span>
            <div className={cn("flex items-center text-xs", isMomGood ? "text-success" : "text-destructive")}>
              {momDelta > 0 ? <TrendingUp className="h-3 w-3 mr-1" /> : <TrendingDown className="h-3 w-3 mr-1" />}
              {Math.abs(momDelta).toFixed(1)}%
            </div>
          </div>
          <div className="flex flex-col">
            <span className="text-xs text-muted-foreground mb-1">YoY</span>
            <div className={cn("flex items-center text-xs", isYoyGood ? "text-success" : "text-destructive")}>
              {yoyDelta > 0 ? <TrendingUp className="h-3 w-3 mr-1" /> : <TrendingDown className="h-3 w-3 mr-1" />}
              {Math.abs(yoyDelta).toFixed(1)}%
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { data: dashboard, isLoading } = useGetDashboard();

  if (isLoading || !dashboard) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-32 w-full" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="col-span-2 space-y-6">
            <Skeleton className="h-96 w-full" />
            <Skeleton className="h-96 w-full" />
          </div>
          <div className="col-span-1">
            <Skeleton className="h-96 w-full" />
          </div>
        </div>
      </div>
    );
  }

  const { kpis, heatmap, trendData, topAlerts } = dashboard;

  const productEntries = Array.from(
    new Map(heatmap.map(h => [h.productCode, { code: h.productCode, name: h.productName }])).values()
  );
  const categories = Array.from(new Set(heatmap.map(h => h.reserveCategory)));

  const getHeatmapColor = (variancePct: number) => {
    if (variancePct < 0) return "bg-success/20 text-success border-success/30"; // Favorable (negative variance)
    if (variancePct > 5) return "bg-destructive/20 text-destructive border-destructive/30"; // Highly unfavorable
    if (variancePct > 2) return "bg-warning/20 text-warning border-warning/30"; // Unfavorable
    return "bg-muted text-muted-foreground border-border"; // Neutral
  };

  const getSeverityBadge = (severity: string) => {
    switch (severity.toLowerCase()) {
      case "critical": return <Badge variant="destructive" className="uppercase text-[10px]">Critical</Badge>;
      case "high": return <Badge variant="outline" className="bg-warning/20 text-warning border-warning/50 uppercase text-[10px]">High</Badge>;
      case "medium": return <Badge variant="secondary" className="uppercase text-[10px]">Medium</Badge>;
      default: return <Badge variant="outline" className="uppercase text-[10px]">{severity}</Badge>;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold tracking-tight">Portfolio Overview</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="TTM Gross Sales"
          value={formatDollars(kpis.totalGrossSalesTTM)}
          momDelta={kpis.grossSalesMoMDelta}
          yoyDelta={kpis.grossSalesYoYDelta}
        />
        <KpiCard
          title="Total Reserves"
          value={formatDollars(kpis.totalReservesTTM)}
          momDelta={kpis.reservesMoMDelta}
          yoyDelta={kpis.reservesYoYDelta}
          isPositiveGood={false}
        />
        <KpiCard
          title="GTN %"
          value={formatPercent(kpis.gtnPctTTM)}
          momDelta={kpis.gtnPctMoMDelta}
          yoyDelta={kpis.gtnPctYoYDelta}
          isPositiveGood={false}
        />
        <KpiCard
          title="Net Sales"
          value={formatDollars(kpis.netSalesTTM)}
          momDelta={kpis.netSalesMoMDelta}
          yoyDelta={kpis.netSalesYoYDelta}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="col-span-1 lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>GTN Reserve Trend (24 Months)</CardTitle>
              <CardDescription>Stacked percentage of gross sales by reserve category</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[350px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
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

          <Card>
            <CardHeader>
              <CardTitle>Variance Heatmap</CardTitle>
              <CardDescription>
                Product × Reserve Category variance to forecast.{" "}
                <span className="text-primary font-medium">Click any cell to view its alerts.</span>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-muted-foreground uppercase bg-muted/50">
                    <tr>
                      <th className="px-4 py-3 font-medium">Product</th>
                      {categories.map(c => (
                        <th key={c} className="px-4 py-3 font-medium whitespace-nowrap">{c.replace('_', ' ')}</th>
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
                        {categories.map(c => {
                          const cell = heatmap.find(h => h.productCode === p.code && h.reserveCategory === c);
                          if (!cell) return <td key={c} className="px-4 py-3 text-muted-foreground">-</td>;

                          const href = `/alerts?product=${encodeURIComponent(p.code)}&category=${encodeURIComponent(c)}`;
                          return (
                            <td key={c} className="px-2 py-2">
                              <Link href={href}>
                                <div
                                  title={`View ${p} ${c.replace('_', ' ')} alerts`}
                                  className={cn(
                                    "px-2 py-1.5 rounded text-center border font-mono text-xs flex flex-col gap-0.5 cursor-pointer transition-all",
                                    "hover:scale-[1.04] hover:shadow-md hover:ring-2 hover:ring-primary/40",
                                    getHeatmapColor(cell.variancePct)
                                  )}
                                >
                                  <span>{formatDollars(cell.varianceDollars)}</span>
                                  <span className="opacity-70">{formatPercent(cell.variancePct)}</span>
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
            </CardContent>
          </Card>
        </div>

        <div className="col-span-1 space-y-6">
          <Card className="h-full">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-warning" />
                  Active Alerts
                </CardTitle>
                <Link href="/alerts" className="text-sm text-primary hover:underline">View All</Link>
              </div>
              <CardDescription>Top material variances requiring review</CardDescription>
            </CardHeader>
            <CardContent className="px-0">
              <div className="divide-y divide-border">
                {topAlerts.map(alert => (
                  <Link key={alert.id} href={`/alerts/${alert.id}`}>
                    <div className="p-4 hover:bg-muted/50 transition-colors cursor-pointer group">
                      <div className="flex justify-between items-start mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">{alert.productName}</span>
                          <span className="text-xs text-muted-foreground">{alert.monthLabel}</span>
                        </div>
                        {getSeverityBadge(alert.severity)}
                      </div>
                      <div className="text-sm font-medium mb-1">{alert.reserveCategory.replace('_', ' ')}</div>
                      <div className="flex justify-between items-end mt-3">
                        <div>
                          <div className="text-xs text-muted-foreground mb-0.5">Variance</div>
                          <div className={cn(
                            "font-mono font-medium",
                            alert.varianceDollars > 0 ? "text-destructive" : "text-success"
                          )}>
                            {formatDollars(alert.varianceDollars)} ({formatPercent(alert.variancePct)})
                          </div>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {alert.ageDays}d old
                        </div>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
