import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetDataIntakeStatus,
  useValidateDataIntakeFile,
  useIngestDataIntake,
  getGetDataIntakeStatusQueryKey,
  getDataIntakeTemplate,
  ApiError,
} from "@workspace/api-client-react";
import type {
  DataFileSpec,
  DataFileKey,
  IngestionRun,
  RowError,
  IngestFileInput,
  IngestResult,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Database,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  RefreshCw,
  Workflow,
  ArrowRight,
  Boxes,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";

type ValState = {
  ok: boolean;
  rowCount: number;
  errors: RowError[];
} | null;

function StatPill({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-mono">{label}</div>
      <div className="text-xl font-bold tabular-nums mt-0.5">{value}</div>
    </div>
  );
}

function RunBadge({ status }: { status: string }) {
  const ok = status === "SUCCESS";
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-[10px] font-mono",
        ok
          ? "border-success/40 text-success bg-success/5"
          : "border-destructive/40 text-destructive bg-destructive/5",
      )}
    >
      {status}
    </Badge>
  );
}

function FileUploadRow({
  spec,
  content,
  validation,
  onFile,
  onValidate,
  onDownload,
  validating,
}: {
  spec: DataFileSpec;
  content: string | undefined;
  validation: ValState;
  onFile: (text: string) => void;
  onValidate: () => void;
  onDownload: () => void;
  validating: boolean;
}) {
  const inputId = `file-${spec.key}`;
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="flex items-start justify-between gap-4 p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-primary shrink-0" />
            <span className="font-medium text-sm">{spec.title}</span>
            <code className="text-[10px] text-muted-foreground font-mono">{spec.filename}</code>
          </div>
          <p className="text-xs text-muted-foreground mt-1">{spec.description}</p>
          <p className="text-[10px] text-muted-foreground/70 font-mono mt-1">Grain: {spec.grain}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={onDownload}>
            <Download className="h-3.5 w-3.5" /> Current
          </Button>
          <label htmlFor={inputId}>
            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 cursor-pointer">
              <span>
                <Upload className="h-3.5 w-3.5" /> Replace
              </span>
            </Button>
          </label>
          <input
            id={inputId}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              f.text().then((text) => onFile(text));
            }}
          />
        </div>
      </div>

      {/* Column contract */}
      <div className="px-4 pb-3 flex flex-wrap gap-1">
        {spec.columns.map((c) => (
          <span
            key={c.name}
            title={c.description}
            className={cn(
              "text-[10px] font-mono px-1.5 py-0.5 rounded border",
              c.required
                ? "border-border bg-muted text-foreground"
                : "border-dashed border-border/60 text-muted-foreground",
            )}
          >
            {c.name}
            <span className="text-muted-foreground/60">:{c.type}</span>
          </span>
        ))}
      </div>

      {content !== undefined && (
        <div className="border-t border-border bg-muted/30 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <Boxes className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="truncate">
              Staged replacement —{" "}
              <span className="font-mono">{content.split("\n").filter(Boolean).length - 1} rows</span>
            </span>
            {validation?.ok && (
              <Badge variant="outline" className="border-success/40 text-success bg-success/5 text-[10px] gap-1">
                <CheckCircle2 className="h-3 w-3" /> Valid
              </Badge>
            )}
            {validation && !validation.ok && (
              <Badge variant="outline" className="border-destructive/40 text-destructive bg-destructive/5 text-[10px] gap-1">
                <AlertTriangle className="h-3 w-3" /> {validation.errors.length} error
                {validation.errors.length === 1 ? "" : "s"}
              </Badge>
            )}
          </div>
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onValidate} disabled={validating}>
            {validating ? "Validating…" : "Validate"}
          </Button>
        </div>
      )}

      {validation && !validation.ok && validation.errors.length > 0 && (
        <div className="border-t border-border bg-destructive/5 px-4 py-2 max-h-40 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-destructive/20">
                <TableHead className="h-7 text-[10px]">Row</TableHead>
                <TableHead className="h-7 text-[10px]">Column</TableHead>
                <TableHead className="h-7 text-[10px]">Message</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {validation.errors.slice(0, 20).map((e, i) => (
                <TableRow key={i} className="border-destructive/10">
                  <TableCell className="py-1 text-xs font-mono">{e.row}</TableCell>
                  <TableCell className="py-1 text-xs font-mono">{e.column}</TableCell>
                  <TableCell className="py-1 text-xs text-destructive">{e.message}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

export default function DataIntake() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: status, isLoading } = useGetDataIntakeStatus();

  const [staged, setStaged] = useState<Partial<Record<DataFileKey, string>>>({});
  const [validations, setValidations] = useState<Partial<Record<DataFileKey, ValState>>>({});

  const validateMut = useValidateDataIntakeFile();
  const ingestMut = useIngestDataIntake();

  const stagedKeys = Object.keys(staged) as DataFileKey[];
  const hasStaged = stagedKeys.length > 0;
  const anyInvalid = stagedKeys.some((k) => validations[k] && validations[k]!.ok === false);

  const handleDownload = async (key: DataFileKey) => {
    try {
      const tpl = await getDataIntakeTemplate(key);
      const blob = new Blob([tpl.content], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = tpl.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast({ title: "Could not download the current data", variant: "destructive" });
    }
  };

  const handleValidate = (key: DataFileKey) => {
    const content = staged[key];
    if (content === undefined) return;
    validateMut.mutate(
      { data: { file: key, content } },
      {
        onSuccess: (res) => {
          setValidations((v) => ({ ...v, [key]: { ok: res.ok, rowCount: res.rowCount, errors: res.errors } }));
        },
        onError: () => toast({ title: "Validation request failed", variant: "destructive" }),
      },
    );
  };

  const handleIngest = () => {
    const files: IngestFileInput = {};
    for (const k of stagedKeys) files[k] = staged[k];
    // Map an IngestResult rejection (whether it arrives as a 2xx body with
    // ok:false or as a thrown 400 ApiError) onto the inline per-file errors.
    const surfaceRejection = (res: IngestResult) => {
      setValidations((v) => {
        const next = { ...v };
        for (const fe of res.errorsByFile) {
          next[fe.file] = { ok: false, rowCount: 0, errors: fe.errors };
        }
        return next;
      });
      toast({ title: "Ingestion rejected", description: res.message, variant: "destructive" });
    };

    ingestMut.mutate(
      { data: { files, ranBy: "Data Intake (UI)" } },
      {
        onSuccess: (res) => {
          if (res.ok) {
            toast({ title: "Ingestion complete", description: res.message });
            setStaged({});
            setValidations({});
            queryClient.invalidateQueries({ queryKey: getGetDataIntakeStatusQueryKey() });
            queryClient.invalidateQueries();
          } else {
            surfaceRejection(res);
          }
        },
        onError: (err) => {
          // The ingest route returns 400 on validation failure, which customFetch
          // throws as an ApiError carrying the IngestResult body. Surface those
          // per-file errors inline rather than a bare toast.
          if (err instanceof ApiError && err.data && typeof err.data === "object" && "errorsByFile" in err.data) {
            surfaceRejection(err.data as IngestResult);
          } else {
            toast({ title: "Ingestion request failed", variant: "destructive" });
          }
        },
      },
    );
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div>
        <div className="flex items-center gap-3 mb-2">
          <div className="bg-primary/20 p-2 rounded-md">
            <Database className="h-6 w-6 text-primary" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">Data Intake</h2>
        </div>
        <p className="text-muted-foreground max-w-3xl">
          The source-of-truth for the entire platform is a set of six CSV input files — the contract a data
          team (e.g. via Palantir AIP) populates from their core ontology. Every reserve rate, variance,
          alert, and agent finding is <span className="font-medium text-foreground">computed</span> from these
          inputs. Replace any file, validate it against the contract, then re-ingest to recompute every
          downstream table.
        </p>
      </div>

      {/* Pipeline diagram */}
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="py-4">
          <div className="flex items-center gap-2 flex-wrap text-sm">
            <span className="font-mono text-xs px-2 py-1 rounded bg-card border border-border flex items-center gap-1.5">
              <FileSpreadsheet className="h-3.5 w-3.5 text-primary" /> 6 CSV inputs
            </span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <span className="font-mono text-xs px-2 py-1 rounded bg-card border border-border flex items-center gap-1.5">
              <Workflow className="h-3.5 w-3.5 text-primary" /> validate + ingest
            </span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <span className="font-mono text-xs px-2 py-1 rounded bg-card border border-border">
              monthly · channel · reserve · alerts · events
            </span>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <span className="font-mono text-xs px-2 py-1 rounded bg-card border border-border">
              agents · decomposition · audit pack
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Current status */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Current dataset</CardTitle>
          <CardDescription>Live row counts across the computed tables</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-16" />
              ))}
            </div>
          ) : status ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                <StatPill label="Products" value={status.counts.products} />
                <StatPill label="Monthly" value={status.counts.monthlyData} />
                <StatPill label="Reserve" value={status.counts.reserveData} />
                <StatPill label="Channel" value={status.counts.channelData} />
                <StatPill label="Alerts" value={status.counts.alerts} />
                <StatPill label="Events" value={status.counts.businessEvents} />
              </div>
              {status.lastRun && (
                <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                  <RunBadge status={status.lastRun.status} />
                  <span>
                    Last ingested {new Date(status.lastRun.ranAt).toLocaleString()} from{" "}
                    <span className="font-mono">{status.lastRun.source}</span>
                    {status.lastRun.ranBy ? ` by ${status.lastRun.ranBy}` : ""}
                  </span>
                </div>
              )}
            </>
          ) : null}
        </CardContent>
      </Card>

      {/* Files / upload */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Input files</CardTitle>
          <CardDescription>
            Download the current data for any file as a template, edit it, and upload the replacement.
            Required columns are solid; optional columns are dashed.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? (
            Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28" />)
          ) : (
            status?.contract.map((spec) => (
              <FileUploadRow
                key={spec.key}
                spec={spec}
                content={staged[spec.key]}
                validation={validations[spec.key] ?? null}
                validating={validateMut.isPending && validateMut.variables?.data.file === spec.key}
                onFile={(text) => {
                  setStaged((s) => ({ ...s, [spec.key]: text }));
                  setValidations((v) => ({ ...v, [spec.key]: null }));
                }}
                onValidate={() => handleValidate(spec.key)}
                onDownload={() => handleDownload(spec.key)}
              />
            ))
          )}
        </CardContent>
      </Card>

      {/* Ingest action bar */}
      {hasStaged && (
        <div className="sticky bottom-4 z-10">
          <Card className="border-primary/40 shadow-lg">
            <CardContent className="py-3 flex items-center justify-between gap-4">
              <div className="text-sm">
                <span className="font-medium">{stagedKeys.length}</span> file
                {stagedKeys.length === 1 ? "" : "s"} staged for ingestion.{" "}
                {anyInvalid ? (
                  <span className="text-destructive">Resolve validation errors before ingesting.</span>
                ) : (
                  <span className="text-muted-foreground">
                    Ingestion validates everything, replaces the dataset, and recomputes all derived tables.
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setStaged({});
                    setValidations({});
                  }}
                >
                  Clear
                </Button>
                <Button size="sm" className="gap-1.5" onClick={handleIngest} disabled={ingestMut.isPending || anyInvalid}>
                  <RefreshCw className={cn("h-3.5 w-3.5", ingestMut.isPending && "animate-spin")} />
                  {ingestMut.isPending ? "Ingesting…" : "Ingest & Recompute"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Recent runs */}
      {status && status.recentRuns.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ingestion history</CardTitle>
            <CardDescription>Every ingestion run, newest first</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Products</TableHead>
                  <TableHead className="text-right">Monthly</TableHead>
                  <TableHead className="text-right">Reserve</TableHead>
                  <TableHead className="text-right">Alerts</TableHead>
                  <TableHead className="text-right">Events</TableHead>
                  <TableHead>By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {status.recentRuns.map((r: IngestionRun) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs font-mono">{new Date(r.ranAt).toLocaleString()}</TableCell>
                    <TableCell className="text-xs font-mono">{r.source}</TableCell>
                    <TableCell>
                      <RunBadge status={r.status} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{r.productCount}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{r.monthlyRowCount}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{r.reserveRowCount}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{r.alertCount}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{r.eventCount}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.ranBy ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
