"use client";

import { useState, useCallback, useMemo } from "react";
import Link from "next/link";
import Badge from "@/components/Badge";
import StatCard from "@/components/StatCard";
import Tabs from "@/components/Tabs";
import FilterBar from "@/components/FilterBar";
import DataTable, { type Column } from "@/components/DataTable";
import Modal from "@/components/Modal";
import ExportButton from "@/components/ExportButton";
import { useDataStore } from "@/stores/data-store";
import { useARStore } from "@/stores/ar-store";
import { getAll } from "@/db/schema";
import { parseJEP, type JepRow } from "@/parsers/jep-parser";
import { parseONP, type OnpRow } from "@/parsers/onp-parser";
import { parseGHQ } from "@/parsers/ghq-parser";
import { parseZFICA } from "@/parsers/zfica-parser";
import {
  runARRecon,
  type BaseMode,
  type BLRow,
  type BalRow,
  type GhqReconRow,
  type ZficaReconRow,
} from "@/engines/ar-recon";
import { fmtNum, cn } from "@/lib/format";

// ─── CSV export helper ────────────────────────────────────────
function downloadCSV(rows: string[][], filename: string) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ─── Status badge helper ──────────────────────────────────────
function StatusBadge({ status }: { status: string }) {
  const v =
    status === "Match"
      ? "match"
      : status === "Break"
        ? "break"
        : status === "FX Diff"
          ? "warn"
          : status === "JEP Only" || status === "ONP Only"
            ? "purple"
            : status === "Billable"
              ? "teal"
              : "muted";
  return <Badge variant={v}>{status}</Badge>;
}

// ─── Balance columns ──────────────────────────────────────────
const balCols: Column<BalRow>[] = [
  { id: "ba", header: "BA", accessor: (r) => r.ba, width: "70px" },
  { id: "crcy", header: "CCY", accessor: (r) => r.crcy, width: "60px" },
  { id: "jC", header: "JEP Charge", accessor: (r) => r.jC, align: "right", render: (v) => fmtNum(v as number) },
  { id: "jN", header: "JEP #", accessor: (r) => r.jN, align: "right", width: "60px" },
  { id: "oC", header: "ONP Charge", accessor: (r) => r.oC, align: "right", render: (v) => fmtNum(v as number) },
  { id: "oN", header: "ONP #", accessor: (r) => r.oN, align: "right", width: "60px" },
  {
    id: "dC", header: "Diff", accessor: (r) => r.dC, align: "right",
    render: (v) => {
      const n = v as number;
      return <span className={Math.abs(n) > 0.01 ? "text-red" : "text-green"}>{fmtNum(n)}</span>;
    },
  },
  {
    id: "dU", header: "USD Diff", accessor: (r) => r.dU, align: "right",
    render: (v) => {
      const n = v as number;
      return <span className={Math.abs(n) > 0.01 ? "text-amber" : "text-text-muted"}>{fmtNum(n)}</span>;
    },
  },
  {
    id: "status", header: "Status", accessor: (r) => r.status, width: "100px",
    render: (v) => <StatusBadge status={v as string} />,
  },
];

// ─── BL columns ───────────────────────────────────────────────
const blCols: Column<BLRow>[] = [
  { id: "bl", header: "BL Source No.", accessor: (r) => r.bl },
  { id: "ba", header: "BA", accessor: (r) => r.ba, width: "70px" },
  { id: "crcy", header: "CCY", accessor: (r) => r.crcy, width: "60px" },
  { id: "jC", header: "JEP Charge", accessor: (r) => r.jC, align: "right", render: (v) => v != null ? fmtNum(v as number) : "—" },
  { id: "jN", header: "JEP #", accessor: (r) => r.jN, align: "right", width: "60px" },
  { id: "oC", header: "ONP Charge", accessor: (r) => r.oC, align: "right", render: (v) => v != null ? fmtNum(v as number) : "—" },
  { id: "oN", header: "ONP #", accessor: (r) => r.oN, align: "right", width: "60px" },
  {
    id: "dC", header: "Diff", accessor: (r) => r.dC, align: "right",
    render: (v) => {
      if (v == null) return "—";
      const n = v as number;
      return <span className={Math.abs(n) > 0.01 ? "text-red" : "text-green"}>{fmtNum(n)}</span>;
    },
  },
  {
    id: "status", header: "Status", accessor: (r) => r.status, width: "100px",
    render: (v) => <StatusBadge status={v as string} />,
  },
];

// ─── GHQ columns ──────────────────────────────────────────────
const ghqCols: Column<GhqReconRow>[] = [
  { id: "bitBL", header: "BIT BL", accessor: (r) => r.bitBL },
  { id: "bitPO", header: "BIT PO", accessor: (r) => r.bitPO, width: "80px" },
  { id: "bitAmt", header: "BIT Amt", accessor: (r) => r.bitAmt, align: "right", render: (v) => fmtNum(v as number) },
  { id: "ghqBL", header: "GHQ BL", accessor: (r) => r.ghqBL },
  { id: "ghqPO", header: "GHQ PO", accessor: (r) => r.ghqPO, width: "80px" },
  { id: "ghqAmt", header: "GHQ Amt", accessor: (r) => r.ghqAmt, align: "right", render: (v) => fmtNum(v as number) },
  { id: "diffAmt", header: "Diff", accessor: (r) => r.diffAmt, align: "right",
    render: (v) => {
      const n = v as number;
      return <span className={Math.abs(n) > 0.01 ? "text-red" : "text-green"}>{fmtNum(n)}</span>;
    },
  },
  { id: "status", header: "Status", accessor: (r) => r.status, width: "100px", render: (v) => <StatusBadge status={v as string} /> },
];

// ─── ZFICA columns ────────────────────────────────────────────
const zficaCols: Column<ZficaReconRow>[] = [
  { id: "bitIfId", header: "BIT IF_ID", accessor: (r) => r.bitIfId },
  { id: "bitAmt", header: "BIT Amt", accessor: (r) => r.bitAmt, align: "right", render: (v) => fmtNum(v as number) },
  { id: "ghqRef", header: "GHQ Ref", accessor: (r) => r.ghqRef },
  { id: "ghqAmt", header: "GHQ Amt", accessor: (r) => r.ghqAmt, align: "right", render: (v) => fmtNum(v as number) },
  { id: "inONP", header: "In ONP", accessor: (r) => (r.inONP ? "Yes" : "No"), width: "70px" },
  { id: "status", header: "Status", accessor: (r) => r.status, width: "100px", render: (v) => <StatusBadge status={v as string} /> },
];

// ─── Main Component ───────────────────────────────────────────

export default function ARReconPage() {
  const hasJepOpen = useDataStore((s) => s.hasFileType("jep_open"));
  const hasOnpOpen = useDataStore((s) => s.hasFileType("onp_open"));
  const ready = hasJepOpen || hasOnpOpen; // Allow partial

  const {
    result, base, threshold, selectedDocTypes, running,
    setResult, setBase, setThreshold, setRunning,
  } = useARStore();

  const [activeTab, setActiveTab] = useState("bal");
  const [balFilter, setBalFilter] = useState("all");
  const [blFilter, setBLFilter] = useState("all");
  const [modalBL, setModalBL] = useState<BLRow | null>(null);

  // ─── Run recon ────────────────────────────────────────────
  const handleRun = useCallback(async () => {
    setRunning(true);
    try {
      // Load raw data from IndexedDB
      const [jepOpenRaw, jepClosedRaw, onpOpenRaw, onpClosedRaw, ghqRaw, zficaRaw] =
        await Promise.all([
          getAll<Record<string, string>>("jep_open"),
          getAll<Record<string, string>>("jep_cleared"),
          getAll<Record<string, string>>("onp_open"),
          getAll<Record<string, string>>("onp_closed"),
          getAll<Record<string, string>>("ghq_brim"),
          getAll<Record<string, string>>("zfica_billing"),
        ]);

      // Convert raw DB records back to typed rows
      // The records were stored as raw key-value maps from the TSV parser
      // We need to re-parse them using the typed parsers' field extraction logic
      const toTSV = (rows: Record<string, string>[]): string => {
        if (rows.length === 0) return "";
        const headers = Object.keys(rows[0]);
        const lines = [headers.join("\t")];
        for (const row of rows) {
          lines.push(headers.map((h) => row[h] || "").join("\t"));
        }
        return lines.join("\n");
      };

      const jepOpen = parseJEP(toTSV(jepOpenRaw), "open");
      const jepClosed = parseJEP(toTSV(jepClosedRaw), "closed");
      const onpOpen = parseONP(toTSV(onpOpenRaw), "open");
      const onpClosed = parseONP(toTSV(onpClosedRaw), "closed");
      const ghqRows = parseGHQ(toTSV(ghqRaw));
      const zficaRows = parseZFICA(toTSV(zficaRaw));

      const res = runARRecon({
        jepOpen,
        jepClosed,
        onpOpen,
        onpClosed,
        ghqRows,
        zficaRows,
        base,
        threshold,
        selectedDocTypes,
      });

      setResult(res);
    } catch (err) {
      console.error("AR Recon error:", err);
      setRunning(false);
    }
  }, [base, threshold, selectedDocTypes, setResult, setRunning]);

  // ─── Filtered data ────────────────────────────────────────
  const filteredBal = useMemo(() => {
    if (!result) return [];
    if (balFilter === "all") return result.bal;
    if (balFilter === "match") return result.bal.filter((r) => r.status === "Match");
    if (balFilter === "diff") return result.bal.filter((r) => r.status !== "Match");
    return result.bal;
  }, [result, balFilter]);

  const filteredOpenBL = useMemo(() => {
    if (!result) return [];
    if (blFilter === "all") return result.openBL;
    if (blFilter === "both") return result.openBL.filter((r) => r.hasJ && r.hasO);
    if (blFilter === "ghq-only") return result.openBL.filter((r) => r.hasJ && !r.hasO);
    if (blFilter === "bit-only") return result.openBL.filter((r) => r.hasO && !r.hasJ);
    if (blFilter === "diff") return result.openBL.filter((r) => r.status === "Break");
    return result.openBL;
  }, [result, blFilter]);

  const filteredClosedBL = useMemo(() => {
    if (!result) return [];
    return result.closedBL;
  }, [result]);

  // ─── Tab definitions ─────────────────────────────────────
  const tabs = useMemo(() => {
    if (!result) return [];
    return [
      { id: "bal", label: "Balance Summary", count: result.bal.length },
      { id: "open", label: "Open Items — BL", count: result.openBL.length },
      { id: "closed", label: "Closed Items — BL", count: result.closedBL.length },
      ...(result.ghq.length > 0 ? [{ id: "ghq", label: "BIT vs GHQ", count: result.ghq.length }] : []),
      ...(result.zfica.length > 0 ? [{ id: "zfica", label: "Interface ID", count: result.zfica.length }] : []),
    ];
  }, [result]);

  // ─── Export handler ───────────────────────────────────────
  const handleExport = useCallback(() => {
    if (!result) return;
    const ts = new Date().toISOString().slice(0, 10).replace(/-/g, "");

    if (activeTab === "bal") {
      downloadCSV(
        [
          ["BA", "CCY", "JEP Charge", "ONP Charge", "Diff", "USD Diff", "Status"],
          ...result.bal.map((r) => [r.ba, r.crcy, r.jC.toFixed(2), r.oC.toFixed(2), r.dC.toFixed(2), r.dU.toFixed(2), r.status]),
        ],
        `${ts}_Balance_Summary.csv`
      );
    } else if (activeTab === "open" || activeTab === "closed") {
      const data = activeTab === "open" ? result.openBL : result.closedBL;
      downloadCSV(
        [
          ["BL", "BA", "CCY", "JEP Charge", "JEP #", "ONP Charge", "ONP #", "Diff", "Status"],
          ...data.map((r) => [r.bl, r.ba, r.crcy, r.jC?.toFixed(2) ?? "", String(r.jN), r.oC?.toFixed(2) ?? "", String(r.oN), r.dC?.toFixed(2) ?? "", r.status]),
        ],
        `${ts}_${activeTab === "open" ? "Open" : "Closed"}_Items_BL.csv`
      );
    }
  }, [result, activeTab]);

  // ─── Render ───────────────────────────────────────────────
  const isBrim = base.startsWith("brim");

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <div className="text-xs text-cyan font-mono uppercase tracking-widest mb-1">
          AR Reconciliation
        </div>
        <h1 className="text-2xl font-bold text-text">GHQ (JEP) vs BRIM (ONP)</h1>
        <p className="text-sm text-text-muted mt-1">
          Reconcile SAP FI open/cleared items against SAP BRIM DFKKOP
        </p>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-4 bg-surface border border-border rounded-xl p-4">
        {/* Base mode */}
        <div className="flex items-center gap-2">
          <label className="text-xs text-text-muted">Base:</label>
          <select
            value={base}
            onChange={(e) => setBase(e.target.value as BaseMode)}
            className="bg-surface-2 border border-border rounded-lg px-3 py-1.5 text-sm text-text font-mono focus:outline-none focus:border-cyan"
          >
            <option value="brim-open">BRIM Open</option>
            <option value="brim-all">BRIM All</option>
            <option value="ghq-open">GHQ Open</option>
            <option value="ghq-all">GHQ All</option>
          </select>
        </div>

        {/* Threshold */}
        <div className="flex items-center gap-2">
          <label className="text-xs text-text-muted">Threshold:</label>
          <input
            type="number"
            value={threshold}
            onChange={(e) => setThreshold(parseFloat(e.target.value) || 0.01)}
            step="0.01"
            min="0"
            className="bg-surface-2 border border-border rounded-lg px-3 py-1.5 text-sm text-text font-mono w-24 focus:outline-none focus:border-cyan"
          />
        </div>

        {/* Run button */}
        <button
          onClick={handleRun}
          disabled={running || (!hasJepOpen && !hasOnpOpen)}
          className="ml-auto inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-cyan text-bg text-sm font-semibold hover:bg-cyan/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {running ? (
            <>
              <span className="w-4 h-4 border-2 border-bg border-t-transparent rounded-full animate-spin" />
              Running...
            </>
          ) : (
            "Run Recon"
          )}
        </button>
      </div>

      {/* No data state */}
      {!ready && !result && (
        <div className="bg-surface border border-border rounded-xl p-8 text-center">
          <p className="text-text-muted mb-3">
            Upload JEP (BSID) and ONP (DFKKOP_OPEN) files to begin
          </p>
          <Link
            href="/upload"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan text-bg text-sm font-medium hover:bg-cyan/90 transition-colors"
          >
            Upload Data
          </Link>
        </div>
      )}

      {/* Results */}
      {result && (
        <>
          {/* Summary stats */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <StatCard label="BA × CCY Matched" value={result.summary.balMatched} accent="green" />
            <StatCard label="BA × CCY Breaks" value={result.summary.balBreaks} accent="red" />
            <StatCard label="FX Only" value={result.summary.balFxDiff} accent="amber" />
            <StatCard label="Open BLs" value={result.summary.openBLCount} accent="cyan" />
            <StatCard label="Net Charge Diff" value={fmtNum(result.summary.netChargeDiff)} accent={Math.abs(result.summary.netChargeDiff) > 0.01 ? "red" : "green"} />
            <StatCard label="Net USD Diff" value={fmtNum(result.summary.netUsdDiff)} accent={Math.abs(result.summary.netUsdDiff) > 0.01 ? "amber" : "green"} />
          </div>

          {/* Insights */}
          {result.summary.topBreaks.length > 0 && (
            <div className="bg-surface-2 border border-border rounded-xl p-4 text-sm">
              <span className="text-xs text-text-muted uppercase tracking-wider">Top Breaks: </span>
              {result.summary.topBreaks.map((b, i) => (
                <span key={i} className="inline-flex items-center gap-1 mr-4">
                  <Badge variant="break">{b.ba} {b.crcy}</Badge>
                  <span className="text-red font-mono">{fmtNum(b.dC)}</span>
                </span>
              ))}
            </div>
          )}

          {/* Tabs + content */}
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-2">
              <Tabs tabs={tabs} active={activeTab} onChange={setActiveTab} />
              <ExportButton onClick={handleExport} className="mr-3" />
            </div>

            {/* Balance Summary tab */}
            {activeTab === "bal" && (
              <div>
                <div className="px-4 py-2 border-b border-border">
                  <FilterBar
                    options={[
                      { id: "all", label: "All", count: result.bal.length },
                      { id: "match", label: "Match", count: result.bal.filter((r) => r.status === "Match").length },
                      { id: "diff", label: "Breaks / FX", count: result.bal.filter((r) => r.status !== "Match").length },
                    ]}
                    active={balFilter}
                    onChange={setBalFilter}
                  />
                </div>
                <DataTable columns={balCols} data={filteredBal} pageSize={100} />
              </div>
            )}

            {/* Open Items BL tab */}
            {activeTab === "open" && (
              <div>
                <div className="px-4 py-2 border-b border-border">
                  <FilterBar
                    options={[
                      { id: "all", label: "All", count: result.openBL.length },
                      { id: "both", label: "Both Sides", count: result.openBL.filter((r) => r.hasJ && r.hasO).length },
                      { id: "diff", label: "Breaks", count: result.openBL.filter((r) => r.status === "Break").length },
                      { id: isBrim ? "bit-only" : "ghq-only", label: isBrim ? "ONP Only" : "JEP Only", count: result.openBL.filter((r) => (isBrim ? r.hasO && !r.hasJ : r.hasJ && !r.hasO)).length },
                    ]}
                    active={blFilter}
                    onChange={setBLFilter}
                  />
                </div>
                <DataTable columns={blCols} data={filteredOpenBL} onRowClick={setModalBL} pageSize={100} />
              </div>
            )}

            {/* Closed Items BL tab */}
            {activeTab === "closed" && (
              <DataTable columns={blCols} data={filteredClosedBL} onRowClick={setModalBL} pageSize={100} />
            )}

            {/* GHQ tab */}
            {activeTab === "ghq" && (
              <DataTable columns={ghqCols} data={result.ghq} pageSize={100} />
            )}

            {/* ZFICA tab */}
            {activeTab === "zfica" && (
              <DataTable columns={zficaCols} data={result.zfica} pageSize={100} />
            )}
          </div>
        </>
      )}

      {/* BL Detail Modal */}
      <Modal
        open={!!modalBL}
        onClose={() => setModalBL(null)}
        title={modalBL ? `BL: ${modalBL.bl}` : ""}
        subtitle={modalBL ? `${modalBL.ba} · ${modalBL.crcy} · ${modalBL.status}` : ""}
        wide
      >
        {modalBL && (
          <div className="space-y-6">
            {/* Summary row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard label="JEP Charge" value={modalBL.jC != null ? fmtNum(modalBL.jC) : "—"} accent="cyan" subtitle={`${modalBL.jN} lines`} />
              <StatCard label="ONP Charge" value={modalBL.oC != null ? fmtNum(modalBL.oC) : "—"} accent="purple" subtitle={`${modalBL.oN} lines`} />
              <StatCard label="Charge Diff" value={modalBL.dC != null ? fmtNum(modalBL.dC) : "—"} accent={modalBL.dC != null && Math.abs(modalBL.dC) > threshold ? "red" : "green"} />
              <StatCard label="USD Diff" value={modalBL.dU != null ? fmtNum(modalBL.dU) : "—"} accent={modalBL.dU != null && Math.abs(modalBL.dU) > threshold ? "amber" : "green"} />
            </div>

            {/* JEP lines */}
            {modalBL.jItems.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-cyan mb-2">
                  JEP Lines ({modalBL.jItems.length})
                </h3>
                <DataTable
                  columns={[
                    { id: "docNo", header: "Doc No", accessor: (r: JepRow) => r.docNo },
                    { id: "type", header: "Type", accessor: (r: JepRow) => r.type, width: "60px" },
                    { id: "dc", header: "D/C", accessor: (r: JepRow) => r.dc, width: "50px" },
                    { id: "amount", header: "Charge", accessor: (r: JepRow) => r.amount, align: "right", render: (v) => fmtNum(v as number) },
                    { id: "amtLC", header: "USD", accessor: (r: JepRow) => r.amtLC, align: "right", render: (v) => fmtNum(v as number) },
                    { id: "reference", header: "Reference", accessor: (r: JepRow) => r.reference },
                    { id: "docDate", header: "Doc Date", accessor: (r: JepRow) => r.docDate },
                    { id: "src", header: "Source", accessor: (r: JepRow) => r.src, width: "70px",
                      render: (v) => <Badge variant={v === "open" ? "cyan" : "muted"}>{v as string}</Badge> },
                  ]}
                  data={modalBL.jItems}
                  pageSize={50}
                />
              </div>
            )}

            {/* ONP lines */}
            {modalBL.oItems.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-purple mb-2">
                  ONP Lines ({modalBL.oItems.length})
                </h3>
                <DataTable
                  columns={[
                    { id: "opbel", header: "OPBEL", accessor: (r: OnpRow) => r.opbel },
                    { id: "hvorg", header: "HVORG", accessor: (r: OnpRow) => r.hvorg, width: "70px" },
                    { id: "chargeAmt", header: "Charge", accessor: (r: OnpRow) => r.chargeAmt, align: "right", render: (v) => fmtNum(v as number) },
                    { id: "betrh", header: "USD", accessor: (r: OnpRow) => r.betrh, align: "right", render: (v) => fmtNum(v as number) },
                    { id: "chargeCrcy", header: "CCY", accessor: (r: OnpRow) => r.chargeCrcy, width: "60px" },
                    { id: "ifId", header: "IF ID", accessor: (r: OnpRow) => r.ifId },
                    { id: "budat", header: "Date", accessor: (r: OnpRow) => r.budat },
                    { id: "billable", header: "Billable", accessor: (r: OnpRow) => (r.billable ? "Yes" : ""),
                      render: (v) => v ? <Badge variant="teal">Billable</Badge> : null },
                  ]}
                  data={modalBL.oItems}
                  pageSize={50}
                />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
