import { useEffect, useMemo, useState } from "react";
import { useListAlerts } from "@workspace/api-client-react";
import { formatDollars, formatPercent } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Link, useSearch, useLocation } from "wouter";
import { cn } from "@/lib/utils";

export default function Alerts() {
  const [severity, setSeverity] = useState<string>("all");
  // Default to "open" (new + under_review) so the Alerts feed shows actions to take *now*,
  // not historical noise. Resolved/dismissed are still reachable via the dropdown.
  const [status, setStatus] = useState<string>("open");
  const [search, setSearch] = useState<string>("");
  const [, setLocation] = useLocation();
  const searchString = useSearch();

  const { productFilter, categoryFilter, afterFilter, beforeFilter, quarterLabelFilter, statusFromUrl } = useMemo(() => {
    const sp = new URLSearchParams(searchString);
    return {
      productFilter: sp.get("product") || "",
      categoryFilter: sp.get("category") || "",
      afterFilter: sp.get("after") || "",
      beforeFilter: sp.get("before") || "",
      quarterLabelFilter: sp.get("quarterLabel") || "",
      statusFromUrl: sp.get("status") || "",
    };
  }, [searchString]);

  // Sync URL ?status= → state on first load / when URL changes (lets the heatmap
  // drill-down land with status=all so historical cells aren't filtered to "open").
  useEffect(() => {
    if (statusFromUrl && statusFromUrl !== status) {
      setStatus(statusFromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFromUrl]);

  const { data: alerts, isLoading } = useListAlerts({
    severity: severity !== "all" ? severity : undefined,
    status: status !== "all" ? status : undefined,
  });

  const clearDrillFilter = () => setLocation("/alerts");

  const getSeverityBadge = (sev: string) => {
    switch (sev.toLowerCase()) {
      case "critical": return <Badge variant="destructive" className="uppercase text-[10px]">Critical</Badge>;
      case "high": return <Badge variant="outline" className="bg-warning/20 text-warning border-warning/50 uppercase text-[10px]">High</Badge>;
      case "medium": return <Badge variant="secondary" className="uppercase text-[10px]">Medium</Badge>;
      default: return <Badge variant="outline" className="uppercase text-[10px]">{sev}</Badge>;
    }
  };

  const getStatusBadge = (st: string) => {
    switch (st.toLowerCase()) {
      case "new": return <Badge variant="default" className="uppercase text-[10px] bg-primary/20 text-primary hover:bg-primary/30">New</Badge>;
      case "reviewed":
      case "under_review": return <Badge variant="secondary" className="uppercase text-[10px]">Under Review</Badge>;
      case "resolved": return <Badge variant="outline" className="uppercase text-[10px] bg-success/15 text-success border-success/40">Resolved</Badge>;
      case "dismissed": return <Badge variant="outline" className="uppercase text-[10px] text-muted-foreground line-through">Dismissed</Badge>;
      default: return <Badge variant="outline" className="uppercase text-[10px]">{st}</Badge>;
    }
  };

  const filteredAlerts = alerts?.filter(a => {
    if (productFilter && a.productCode !== productFilter) return false;
    if (categoryFilter && a.reserveCategory !== categoryFilter) return false;
    if (afterFilter && a.detectedAt && a.detectedAt < afterFilter) return false;
    if (beforeFilter && a.detectedAt && a.detectedAt > beforeFilter + "T23:59:59.999Z") return false;
    if (!search) return true;
    return (
      a.productCode.toLowerCase().includes(search.toLowerCase()) ||
      a.productName.toLowerCase().includes(search.toLowerCase()) ||
      a.reserveCategory.toLowerCase().includes(search.toLowerCase().replace(' ', '_'))
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Alerts Feed</h2>
          <p className="text-sm text-muted-foreground">Monitor and resolve material GTN variances</p>
          {(productFilter || categoryFilter || quarterLabelFilter) && (
            <div className="mt-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-primary/10 border border-primary/30 text-primary text-xs font-medium">
              <span>Filtered to</span>
              {productFilter && <Badge variant="outline" className="bg-card border-primary/40 text-primary">{productFilter}</Badge>}
              {categoryFilter && <Badge variant="outline" className="bg-card border-primary/40 text-primary">{categoryFilter.replace('_', ' ')}</Badge>}
              {quarterLabelFilter && <Badge variant="outline" className="bg-card border-primary/40 text-primary">{quarterLabelFilter}</Badge>}
              <button
                onClick={clearDrillFilter}
                className="ml-1 p-0.5 rounded hover:bg-primary/20"
                title="Clear filter"
                data-testid="button-clear-filter"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input 
              placeholder="Search product or category..." 
              className="pl-9 bg-card"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select value={severity} onValueChange={setSeverity}>
            <SelectTrigger className="w-[140px] bg-card">
              <SelectValue placeholder="Severity" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Severities</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-[160px] bg-card" data-testid="select-status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="open">Open (active)</SelectItem>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="new">New</SelectItem>
              <SelectItem value="reviewed">Under Review</SelectItem>
              <SelectItem value="resolved">Resolved</SelectItem>
              <SelectItem value="dismissed">Dismissed</SelectItem>
            </SelectContent>
          </Select>
          <div className="p-2 border border-border rounded-md bg-card cursor-pointer hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
            <SlidersHorizontal className="h-4 w-4" />
          </div>
        </div>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-[100px]">Severity</TableHead>
                <TableHead className="w-[100px]">Status</TableHead>
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Variance $</TableHead>
                <TableHead className="text-right">Variance %</TableHead>
                <TableHead className="text-right">Age</TableHead>
                <TableHead className="text-right"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                [...Array(5)].map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                    <TableCell className="text-right"><Skeleton className="h-5 w-20 ml-auto" /></TableCell>
                    <TableCell className="text-right"><Skeleton className="h-5 w-12 ml-auto" /></TableCell>
                    <TableCell className="text-right"><Skeleton className="h-5 w-10 ml-auto" /></TableCell>
                    <TableCell></TableCell>
                  </TableRow>
                ))
              ) : filteredAlerts?.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-32 text-center text-muted-foreground">
                    No alerts found matching the current filters.
                  </TableCell>
                </TableRow>
              ) : (
                filteredAlerts?.map((alert) => (
                  <TableRow key={alert.id} className="group hover:bg-muted/50 cursor-pointer" onClick={() => window.location.href = `/alerts/${alert.id}`}>
                    <TableCell>{getSeverityBadge(alert.severity)}</TableCell>
                    <TableCell>{getStatusBadge(alert.status)}</TableCell>
                    <TableCell className="font-medium">
                      {alert.productName}
                      <span className="block text-xs text-muted-foreground font-mono font-normal">{alert.productCode}</span>
                    </TableCell>
                    <TableCell>{alert.reserveCategory.replace('_', ' ')}</TableCell>
                    <TableCell>{alert.monthLabel}</TableCell>
                    <TableCell className={cn(
                      "text-right font-mono",
                      alert.varianceDollars > 0 ? "text-destructive" : "text-success"
                    )}>
                      {formatDollars(alert.varianceDollars)}
                    </TableCell>
                    <TableCell className={cn(
                      "text-right font-mono",
                      alert.variancePct > 0 ? "text-destructive" : "text-success"
                    )}>
                      {formatPercent(alert.variancePct)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground text-sm">
                      {alert.ageDays}d
                    </TableCell>
                    <TableCell className="text-right">
                      <Link href={`/alerts/${alert.id}`} className="text-primary text-sm font-medium hover:underline opacity-0 group-hover:opacity-100 transition-opacity">
                        Analyze
                      </Link>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
