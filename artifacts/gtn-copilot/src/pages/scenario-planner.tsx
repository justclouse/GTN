import { useState } from "react";
import { useCalculateScenario, useGetScenarioCommentary } from "@workspace/api-client-react";
import { formatDollars, formatPercent } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowRight, Calculator, Loader2, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

export default function ScenarioPlanner() {
  const [productCode, setProductCode] = useState("ONCS");
  
  // Levers
  const [covered340bGrowthPct, setCovered340bGrowthPct] = useState([0]);
  const [medicaidUtilizationShiftPct, setMedicaidUtilizationShiftPct] = useState([0]);
  const [grossPriceChangePct, setGrossPriceChangePct] = useState([0]);
  const [commercialRebateRateChange, setCommercialRebateRateChange] = useState([0]);
  const [copayRedemptionChangePct, setCopayRedemptionChangePct] = useState([0]);
  const [channelMixShift, setChannelMixShift] = useState([0]);

  const calculateScenario = useCalculateScenario();
  const getCommentary = useGetScenarioCommentary();

  const handleCalculate = () => {
    calculateScenario.mutate({
      data: {
        productCode,
        covered340bGrowthPct: covered340bGrowthPct[0],
        medicaidUtilizationShiftPct: medicaidUtilizationShiftPct[0],
        grossPriceChangePct: grossPriceChangePct[0],
        commercialRebateRateChange: commercialRebateRateChange[0],
        copayRedemptionChangePct: copayRedemptionChangePct[0],
        channelMixShift: channelMixShift[0]
      }
    });
    // Reset any prior commentary so the user has to opt-in for fresh AI output
    getCommentary.reset();
  };

  const handleGenerateCommentary = () => {
    if (!result) return;
    getCommentary.mutate({ data: { scenarioResult: result } });
  };

  const result = calculateScenario.data;
  const commentary = getCommentary.data;

  const LeverControl = ({ label, value, setValue, min, max, unit = "%" }: any) => (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-medium">{label}</Label>
        <span className="font-mono text-sm px-2 py-0.5 bg-muted rounded border border-border">
          {value[0] > 0 ? "+" : ""}{value[0]}{unit}
        </span>
      </div>
      <Slider 
        min={min} 
        max={max} 
        step={0.5} 
        value={value} 
        onValueChange={setValue} 
        className="py-2"
      />
      <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
        <span>{min}{unit}</span>
        <span>{max}{unit}</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Scenario Planner</h2>
        <p className="text-sm text-muted-foreground">Model GTN impact of contract and market dynamics</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Levers Panel */}
        <Card className="lg:col-span-4 flex flex-col">
          <CardHeader>
            <CardTitle>Market & Contract Levers</CardTitle>
            <CardDescription>Adjust assumptions to simulate impact</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 flex-1">
            <div className="space-y-3">
              <Label>Product</Label>
              <Select value={productCode} onValueChange={setProductCode}>
                <SelectTrigger className="bg-card">
                  <SelectValue placeholder="Select product" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ONCS">Oncosure (ONCS)</SelectItem>
                  <SelectItem value="CARD">Cardiolex (CARD)</SelectItem>
                  <SelectItem value="NEUR">Neurovance (NEUR)</SelectItem>
                  <SelectItem value="IMMU">Immunoboost (IMMU)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Separator className="my-4" />

            <div className="space-y-6">
              <LeverControl label="340B Covered Entity Growth" value={covered340bGrowthPct} setValue={setCovered340bGrowthPct} min={-10} max={20} />
              <LeverControl label="Medicaid Utilization Shift" value={medicaidUtilizationShiftPct} setValue={setMedicaidUtilizationShiftPct} min={-5} max={15} />
              <LeverControl label="Gross Price Change (WAC)" value={grossPriceChangePct} setValue={setGrossPriceChangePct} min={-5} max={10} />
              <LeverControl label="Commercial Rebate Rate" value={commercialRebateRateChange} setValue={setCommercialRebateRateChange} min={-5} max={15} />
              <LeverControl label="Copay Card Redemption" value={copayRedemptionChangePct} setValue={setCopayRedemptionChangePct} min={-20} max={20} />
            </div>
          </CardContent>
          <CardFooter className="pt-4 border-t border-border">
            <Button className="w-full" onClick={handleCalculate} disabled={calculateScenario.isPending}>
              {calculateScenario.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Calculator className="mr-2 h-4 w-4" />}
              Run Simulation
            </Button>
          </CardFooter>
        </Card>

        {/* Results Panel */}
        <div className="lg:col-span-8 space-y-6">
          {!result && !calculateScenario.isPending ? (
            <Card className="h-full flex items-center justify-center border-dashed">
              <CardContent className="flex flex-col items-center justify-center text-muted-foreground p-12">
                <Calculator className="h-12 w-12 mb-4 opacity-20" />
                <p>Adjust levers and run simulation to view GTN impact.</p>
              </CardContent>
            </Card>
          ) : calculateScenario.isPending ? (
            <Card className="h-full flex items-center justify-center">
              <CardContent className="flex flex-col items-center justify-center space-y-4 p-12">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="text-sm text-muted-foreground font-mono">Running complex financial simulation...</p>
              </CardContent>
            </Card>
          ) : result && (
            <>
              {/* High Level Impact */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Net Sales Impact</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-end gap-4">
                      <div className={cn(
                        "text-3xl font-bold font-mono tracking-tight",
                        result.netSalesImpact < 0 ? "text-destructive" : "text-success"
                      )}>
                        {result.netSalesImpact > 0 ? "+" : ""}{formatDollars(result.netSalesImpact)}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 mt-4 text-sm font-mono bg-muted/50 p-2 rounded-md">
                      <span className="text-muted-foreground">{formatDollars(result.baseCaseNetSales)}</span>
                      <ArrowRight className="h-4 w-4 text-muted-foreground" />
                      <span className="font-medium">{formatDollars(result.scenarioNetSales)}</span>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">GTN % Change</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="flex items-end gap-4">
                      <div className={cn(
                        "text-3xl font-bold font-mono tracking-tight",
                        result.scenarioGtnPct > result.baseCaseGtnPct ? "text-destructive" : "text-success"
                      )}>
                        {(result.scenarioGtnPct - result.baseCaseGtnPct) > 0 ? "+" : ""}
                        {(result.scenarioGtnPct - result.baseCaseGtnPct).toFixed(1)}%
                      </div>
                    </div>
                    <div className="flex items-center gap-3 mt-4 text-sm font-mono bg-muted/50 p-2 rounded-md">
                      <span className="text-muted-foreground">{formatPercent(result.baseCaseGtnPct)}</span>
                      <ArrowRight className="h-4 w-4 text-muted-foreground" />
                      <span className="font-medium">{formatPercent(result.scenarioGtnPct)}</span>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Category Breakdown */}
              <Card>
                <CardHeader>
                  <CardTitle>Reserve Category Impact</CardTitle>
                  <CardDescription>Simulated changes to accrual requirements</CardDescription>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader className="bg-muted/50">
                      <TableRow>
                        <TableHead>Category</TableHead>
                        <TableHead className="text-right">Base Case</TableHead>
                        <TableHead className="text-right">Scenario</TableHead>
                        <TableHead className="text-right">Impact $</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {result.categoryBreakdown.map((cat) => (
                        <TableRow key={cat.reserveCategory}>
                          <TableCell className="font-medium">{cat.reserveCategory.replace('_', ' ')}</TableCell>
                          <TableCell className="text-right font-mono text-muted-foreground">{formatDollars(cat.baseCaseDollars)}</TableCell>
                          <TableCell className="text-right font-mono">{formatDollars(cat.scenarioDollars)}</TableCell>
                          <TableCell className={cn(
                            "text-right font-mono font-medium",
                            cat.impactDollars > 0 ? "text-destructive" : "text-success"
                          )}>
                            {cat.impactDollars > 0 ? "+" : ""}{formatDollars(cat.impactDollars)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              {/* AI Commentary - click to generate */}
              <Card className="border-primary/20 bg-primary/5">
                <CardHeader className="pb-3 border-b border-primary/10">
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2 text-primary">
                      <Sparkles className="h-4 w-4" />
                      Co-Pilot Scenario Analysis
                    </CardTitle>
                    <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-[10px] uppercase font-mono tracking-wider px-2 py-0.5">
                      AI Generated
                    </Badge>
                  </div>
                  <CardDescription>Plain-English narrative grounded in the simulation results above</CardDescription>
                </CardHeader>
                <CardContent className="pt-4 max-w-none">
                  {getCommentary.isPending ? (
                    <div className="flex items-center gap-3 text-muted-foreground py-4">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span className="font-mono text-sm">Synthesizing impact narrative...</span>
                    </div>
                  ) : commentary ? (
                    <div className="space-y-4">
                      <div className="text-sm space-y-3 prose prose-sm dark:prose-invert prose-p:leading-relaxed prose-p:text-muted-foreground max-w-none">
                        {commentary.narrative.split('\n\n').map((para, i) => (
                          <p key={i}>{para}</p>
                        ))}
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-xs"
                        onClick={handleGenerateCommentary}
                      >
                        <Sparkles className="h-3 w-3 mr-1.5" />
                        Regenerate
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center text-center py-6 space-y-4">
                      <div className="p-3 bg-primary/10 rounded-full">
                        <Sparkles className="h-6 w-6 text-primary" />
                      </div>
                      <div className="space-y-1.5">
                        <p className="text-sm font-medium">AI commentary on demand</p>
                        <p className="text-xs text-muted-foreground max-w-md">
                          Generate a written summary of how these levers move net sales and reserves. Uses Claude — runs only when you ask.
                        </p>
                      </div>
                      <Button onClick={handleGenerateCommentary} size="sm">
                        <Sparkles className="h-4 w-4 mr-2" />
                        Generate Commentary
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
