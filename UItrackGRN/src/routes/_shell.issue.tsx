import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Forklift, Loader2, ScanLine, Volume2 } from "lucide-react";
import { ScanAlert } from "@/components/common/ScanAlert";
import { useIssueScanner } from "@/hooks/use-issue-scanner";
import { prepareScanSound } from "@/lib/scan-sound";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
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
import { getStations, getTransactions } from "@/services/api";

export const Route = createFileRoute("/_shell/issue")({
  head: () => ({
    meta: [
      { title: "Material Issue — TrackGRN" },
      {
        name: "description",
        content: "Scan QR labels at the issue station to move material from store to production.",
      },
      { property: "og:title", content: "Material Issue — TrackGRN" },
      { property: "og:description", content: "Store-to-production issue scanning station." },
    ],
  }),
  component: IssuePage,
});

function padDatePart(value: number) {
  return String(value).padStart(2, "0");
}

function formatGrnDate(value?: string | null) {
  if (!value) return "—";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (dateOnly) return `${dateOnly[3]}-${dateOnly[2]}-${dateOnly[1]}`;

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return `${padDatePart(parsed.getDate())}-${padDatePart(parsed.getMonth() + 1)}-${parsed.getFullYear()}`;
}

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const hours = parsed.getHours();
  const displayHours = hours % 12 || 12;
  const period = hours >= 12 ? "PM" : "AM";
  return `${padDatePart(parsed.getDate())}-${padDatePart(parsed.getMonth() + 1)}-${parsed.getFullYear()}, ${padDatePart(displayHours)}:${padDatePart(parsed.getMinutes())}:${padDatePart(parsed.getSeconds())} ${period}`;
}

function IssuePage() {
  const [station, setStation] = useState("STORE-EXIT-01");
  const scanner = useIssueScanner(station);
  const { scanCode, pending, lastIssued, problem, submitScan } = scanner;
  const { data: stationRows = [] } = useQuery({ queryKey: ["stations"], queryFn: getStations });
  const { data: transactions = [] } = useQuery({
    queryKey: ["transactions"],
    queryFn: getTransactions,
  });
  const issueStations = stationRows.filter(
    (row) =>
      row.status === "Active" && (row.type === "Issue Station" || row.type === "General Station"),
  );
  const issuedRows = transactions.filter((row) => row.type === "Issue").slice(0, 50);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Material Issue"
        description="Scan a pack to issue it automatically. Wait for the confirmation beep before moving on."
        icon={<Forklift className="h-5 w-5" />}
        actions={<StatusBadge status="Active" size="lg" />}
      />

      <div className="panel p-4">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitScan();
          }}
          className="grid items-start gap-3 lg:grid-cols-[minmax(14rem,18rem)_minmax(18rem,1fr)_auto]"
        >
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Issue station
            </label>
            <Select value={station} onValueChange={setStation} disabled={pending > 0 || !!scanCode}>
              <SelectTrigger className="h-11" aria-label="Issue station">
                <SelectValue placeholder="Select an issue station" />
              </SelectTrigger>
              <SelectContent
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  scanner.scannerRef.current?.focus();
                }}
              >
                {issueStations.map((row) => (
                  <SelectItem key={row.code} value={row.code}>
                    {row.code} · {row.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label
              htmlFor="issue-label-scan"
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
            >
              Pack QR / Label UID
            </label>
            <div className="relative">
              <ScanLine className="absolute top-3.5 left-3 h-4 w-4 text-muted-foreground" />
              <Textarea
                ref={scanner.scannerRef}
                id="issue-label-scan"
                value={scanCode}
                autoFocus
                inputMode="text"
                autoComplete="off"
                spellCheck={false}
                disabled={!!problem}
                onPointerDown={prepareScanSound}
                onChange={(event) =>
                  scanner.onInput(event.target.value, (event.nativeEvent as InputEvent).isComposing)
                }
                onKeyDown={scanner.onKeyDown}
                onCompositionEnd={(event) => scanner.onInput(event.currentTarget.value, false)}
                placeholder="Scan full QR payload or enter Label UID"
                rows={1}
                className="num min-h-11 resize-none py-3 pl-9 tracking-wide"
              />
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Auto-issue is on. Use the button for manual entry.
            </p>
          </div>

          <Button
            type="submit"
            className="h-11 px-6 lg:mt-[22px]"
            disabled={!!problem || !station || !scanCode.trim()}
          >
            <ScanLine className="h-4 w-4" />
            Scan & Issue
          </Button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {pending > 0 ? (
            <span className="flex items-center gap-2 font-medium text-primary" role="status">
              <Loader2 className="size-4 animate-spin" /> Processing {pending}{" "}
              {pending === 1 ? "pack" : "packs"}
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <CheckCircle2 className="size-4 text-success" /> One high beep confirms issue. Two low
              beeps mean scanning has paused.
            </span>
          )}
          {scanner.soundBlocked && (
            <Button size="sm" variant="outline" onClick={scanner.enableSound}>
              <Volume2 /> Enable sound
            </Button>
          )}
        </div>
      </div>

      <ScanAlert problem={problem} onContinue={scanner.acknowledge} onClosed={scanner.resume} />

      {lastIssued ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/40 bg-success/10 px-4 py-3"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
            <div>
              <p className="text-sm font-semibold text-success">
                {lastIssued.label.labelUid} issued to {lastIssued.station}
              </p>
              <p className="num text-xs text-success/80">
                {lastIssued.quantity} {lastIssued.uom} · {lastIssued.label.materialNumber}
              </p>
            </div>
          </div>
          <p className="num text-xs font-medium text-success">
            Remaining stock: {lastIssued.remaining.toLocaleString()}
          </p>
        </div>
      ) : null}

      <section className="panel overflow-hidden" aria-labelledby="issued-materials-heading">
        <div className="border-b border-border px-4 py-3">
          <h2 id="issued-materials-heading" className="text-sm font-semibold">
            Issued Materials
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Successfully issued packs appear here in green.
          </p>
        </div>

        <Table className="min-w-[82rem]">
          <TableHeader>
            <TableRow>
              <TableHead className="whitespace-nowrap">Material Code</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="whitespace-nowrap">GRN</TableHead>
              <TableHead className="whitespace-nowrap">GRN Date</TableHead>
              <TableHead className="whitespace-nowrap">Label Print Date</TableHead>
              <TableHead className="whitespace-nowrap">Issue Date</TableHead>
              <TableHead className="whitespace-nowrap">Issued By</TableHead>
              <TableHead className="whitespace-nowrap text-right">Issue Qty</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {issuedRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-20 text-center text-muted-foreground">
                  No material has been issued yet.
                </TableCell>
              </TableRow>
            ) : (
              issuedRows.map((row) => (
                <TableRow
                  key={row.id}
                  className="border-success/30 bg-success/10 hover:bg-success/15"
                >
                  <TableCell className="num whitespace-nowrap font-medium">
                    {row.materialNumber}
                  </TableCell>
                  <TableCell className="min-w-56 max-w-sm" title={row.description}>
                    {row.description || "—"}
                  </TableCell>
                  <TableCell className="num">{row.grnNumber}</TableCell>
                  <TableCell className="num whitespace-nowrap text-xs">
                    {formatGrnDate(row.grnDate)}
                  </TableCell>
                  <TableCell className="num whitespace-nowrap text-xs">
                    {formatDateTime(row.labelPrintedAt)}
                  </TableCell>
                  <TableCell className="num whitespace-nowrap text-xs">
                    {formatDateTime(row.timestamp)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{row.operator}</TableCell>
                  <TableCell className="num whitespace-nowrap text-right font-medium">
                    {row.quantity.toLocaleString("en-IN")} {row.uom || ""}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </section>
    </div>
  );
}
