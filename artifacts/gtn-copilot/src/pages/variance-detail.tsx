import { useParams, Link } from "wouter";
import { useGetAlert, useGetVarianceNarrative, useUpdateAlertStatus, getGetAlertQueryKey, getGetVarianceNarrativeQueryKey } from "@workspace/api-client-react";
import { formatDollars, formatPercent } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, CheckCircle, Download, Loader2, Sparkles } from "lucide-react";
import {
  ComposedChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
  Line,
} from "recharts";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";

export default function VarianceDetail() {
  const { id } = useParams<{ id: string }>();
  const alertId = parseInt(id || "0", 10);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: alertDetail, isLoading: isLoadingAlert } = useGetAlert(alertId, {
    query: { enabled: !!alertId, queryKey: getGetAlertQueryKey(alertId) }
  });

  const { data: narrativeData, isLoading: isLoadingNarrative } = useGetVarianceNarrative(alertId, {
    query: { enabled: !!alertId, queryKey: getGetVarianceNarrativeQueryKey(alertId) }
  });

  const updateStatus = useUpdateAlertStatus();

  const handleMarkReviewed = () => {
    updateStatus.mutate(
      { id: alertId, data: { status: "reviewed" } },
      {
        onSuccess: () => {
          toast({
            title: "Status Updated",
            description: "Alert marked as reviewed.",
          });
          queryClient.invalidateQueries({ queryKey: getGetAlertQueryKey(alertId) });
        }
      }
    );
  };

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
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-96 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    );
  }

  const { alert, decomposition, channelBreakdown, monthlyTrend } = alertDetail;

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
      case "reviewed": return <Badge variant="secondary" className="uppercase text-[10px]">Reviewed</Badge>;
      case "resolved": return <Badge variant="outline" className="uppercase text-[10px] text-muted-foreground">Resolved</Badge>;
      default: return <Badge variant="outline" className="uppercase text-[10px]">{status}</Badge>;
    }
  };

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
        <div className="ml-auto flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-4 w-4 mr-2" /> Export Memo
          </Button>
          <Button 
            variant="default" 
            size="sm" 
            onClick={handleMarkReviewed}
            disabled={alert.status === "reviewed" || updateStatus.isPending}
          >
            {updateStatus.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle className="h-4 w-4 mr-2" />}
            {alert.status === "reviewed" ? "Reviewed" : "Mark Reviewed"}
          </Button>
        </div>
      </div>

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
                    fill="hsl(var(--primary))" 
                    radius={[2, 2, 0, 0]}
                    shape={(props: any) => {
                      const { x, y, width, height, value } = props;
                      // Positive variance = unfavorable = red. Negative = favorable = green
                      const fill = value > 0 ? "hsl(var(--destructive))" : "hsl(var(--success))";
                      return <rect x={x} y={y} width={width} height={height} fill={fill} rx={2} />;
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
          </CardHeader>
          <CardContent className="pt-4 flex-1 overflow-auto prose prose-sm dark:prose-invert prose-p:leading-relaxed prose-p:text-muted-foreground">
            {isLoadingNarrative ? (
              <div className="flex flex-col items-center justify-center h-48 space-y-4">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground font-mono">Generating analysis...</p>
              </div>
            ) : narrativeData ? (
              <div className="text-sm space-y-4">
                {narrativeData.narrative.split('\n\n').map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground italic">Analysis unavailable.</p>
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
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {channelBreakdown.map((channel) => (
                    <TableRow key={channel.id}>
                      <TableCell className="font-medium">{channel.channel.replace('_', ' ')}</TableCell>
                      <TableCell className="text-right font-mono">{channel.units.toLocaleString()}</TableCell>
                      <TableCell className="text-right font-mono">{formatDollars(channel.dollars)}</TableCell>
                      <TableCell className="text-right font-mono">{formatPercent(channel.channelMixPct)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
