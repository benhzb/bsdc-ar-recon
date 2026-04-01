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
import { useBankStore } from "@/stores/bank-store";
import { getAll } from "@/db/schema";
import { parseONPGL, parseJEPGL } from "@/parsers/gl-parser";
import { parseONPStmt, parseJEPStmt } from "@/parsers/bank-stmt-parser";
import {
  runBankClearing,
  type GLReconRow,
  type StmtDetailRow,
} from "@/engines/bank-clearing";
import { fmtNum, cn } from "@/lib/format";

// ─── Helpers ──────────────────────────────────────────────────

function downloadCSV(rows: string[][], filename: string) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    agreed: "match", "timing-onp": "purple", r1: "teal", diff: "break",
    matched: "match", "batch-ok": "cyan", "sweep-ok": "cyan",
    "onp-only": "warn", "jep-only": "warn", nonref: "warn",
  };
  return <Badge variant={(map[status] || "muted") as "match"}>{status.replace("-", " ")}</Badge>;
}

// ─── Table helpers ────────────────────────────────────────────

function toTSV(rows: Record<string, string>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const lines = [headers.join("\t")];
  for (const row of rows) lines.push(headers.map((h) => row[h] || "").join("\t"));
  return lines.join("\n");
}

// ─── GL Columns ───────────────────────────────────────────────

const glCols: Column<GLReconRow>[] = [
  { id: "ref", header: "Reference", accessor: (r) => r.ref },
  { id: "docdate", header: "Doc Date", accessor: (r) => r.docdate, width: "100px" },
  { id: "onpAmt", header: "ONP Amt", accessor: (r) => r.onpAmt, align: "right", render: (v) => fmtNum(v as number) },
  { id: "jepNet", header: "JEP Net", accessor: (r) => r.jepNet, align: "right", render: (v) => fmtNum(v as number) },
  {
    id: "diff", header: "Diff", accessor: (r) => r.diff, align: "right",
    render: (v) => {
      const n = v as number;
      return <span className={Math.abs(n) > 0.01 ? "text-red" : "text-green"}>{fmtNum(n)}</span>;
    },
  },
  { id: "u2", header: "U2 Cnt", accessor: (r) => r.jOpenU2.length, align: "right", width: "70px" },
  { id: "1a", header: "1A Cnt", accessor: (r) => r.jOpen1A.length, align: "right", width: "70px" },
  {
    id: "status", header: "Status", accessor: (r) => r.status, width: "120px",
    render: (v) => <StatusBadge status={v as string} />,
  },
];

// ─── Statement Columns ───────────────────────────────────────

const stmtCols: Column<StmtDetailRow>[] = [
  { id: "ref", header: "Bank Ref", accessor: (r) => r.ref },
  { id: "date", header: "Date", accessor: (r) => r.date, width: "100px" },
  { id: "extTrans", header: "Ext Trans", accessor: (r) => r.extTrans },
  { id: "pm", header: "D/C", accessor: (r) => r.pm, width: "50px" },
  { id: "oAmt", header: "ONP Amt", accessor: (r) => r.oAmt, align: "right", render: (v) => fmtNum(v as number) },
  { id: "jAmt", header: "JEP Amt", accessor: (r) => r.jAmt, align: "right", render: (v) => fmtNum(v as number) },
  {
    id: "diff", header: "Diff", accessor: (r) => r.diff, align: "right",
    render: (v) => {
      const n = v as number;
      return <span className={Math.abs(n) > 0.01 ? "text-red" : "text-green"}>{fmtNum(n)}</span>;
    },
  },
  {
    id: "matchStatus", header: "Status", accessor: (r) => r.matchStatus, width: "120px",
    render: (v) => <StatusBadge status={v as string} />,
  },
];

// ─── Main Component ───────────────────────────────────────────

export default function BankClearingPage() {
  const hasGlOnp = useDataStore((s) => s.hasFileType("gl_onp"));
  const hasGlJep = useDataStore((s) => s.hasFileType("gl_jep"));
  const hasBankStmt = useDataStore((s) => s.hasFileType("bank_stmt"));
  const ready = hasGlOnp || hasGlJep;

  const { result, keyDate, running, setResult, setKeyDate, setRunning } = useBankStore();

  const [activeTab, setActiveTab] = useState("gl");
  const [glFilter, setGLFilter] = useState("all");
  const [stmtFilter, setStmtFilter] = useState("all");
  const [modalRow, setModalRow] = useState<GLReconRow | null>(null);

  // ─── Run recon ────────────────────────────────────────────
  const handleRun = useCallback(async () => {
    setRunning(true);
    try {
      const [onpGLRaw, jepGLRaw, bankStmtRaw] = await Promise.all([
        getAll<Record<string, string>>("gl_onp"),
        getAll<Record<string, string>>("gl_jep"),
        getAll<Record<string, string>>("bank_stmts"),
      ]);

      const onpGL = parseONPGL(toTSV(onpGLRaw), keyDate);
      const jepGL = parseJEPGL(toTSV(jepGLRaw), keyDate);

      // Bank statements: try to split ONP vs JEP by filename or parse both ways
      const stmtText = toTSV(bankStmtRaw);
      const onpStmt = parseONPStmt(stmtText);
      const jepStmt = parseJEPStmt(stmtText);

      const res = runBankClearing({
        onpGL,
        jepGL,
        keyDate,
        onpStmt: onpStmt.length > 0 ? onpStmt : undefined,
        jepStmt: jepStmt.length > 0 ? jepStmt : undefined,
      });

      setResult(res);
    } catch (err) {
      console.error("Bank Clearing error:", err);
      setRunning(false);
    }
  }, [keyDate, setResult, setRunning]);

  // ─── Filtered data ────────────────────────────────────────
  const filteredGL = useMemo(() => {
    if (!result) return [];
    if (glFilter === "all") return result.rows;
    return result.rows.filter((r) => r.status === glFilter);
  }, [result, glFilter]);

  const filteredStmt = useMemo(() => {
    if (!result?.stmt) return [];
    if (stmtFilter === "all") return result.stmt.detailRows;
    return result.stmt.detailRows.filter((r) => r.matchStatus === stmtFilter);
  }, [result, stmtFilter]);

  // ─── Tabs ─────────────────────────────────────────────────
  const tabs = useMemo(() => {
    if (!result) return [];
    const t: { id: string; label: string; count?: number }[] = [
      { id: "gl", label: "GL Clearing", count: result.rows.length },
    ];
    if (result.stmt) {
      t.push({ id: "stmt", label: "Bank Statement", count: result.stmt.detailRows.length });
    }
    t.push({ id: "activity", label: "Period Activity" });
    return t;
  }, [result]);

  // ─── Export ───────────────────────────────────────────────
  const handleExport = useCallback(() => {
    if (!result) return;
    const ts = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    if (activeTab === "gl") {
      downloadCSV(
        [
          ["Reference", "Doc Date", "ONP Amt", "JEP Net", "Diff", "Status"],
          ...result.rows.map((r) => [r.ref, r.docdate, r.onpAmt.toFixed(2), r.jepNet.toFixed(2), r.diff.toFixed(2), r.status]),
        ],
        `${ts}_GL_Clearing.csv`
      );
    }
  }, [result, activeTab]);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <div className="text-xs text-blue font-mono uppercase tracking-widest mb-1">
          Bank Clearing
        </div>
        <h1 className="text-2xl font-bold text-text">GL Clearing Reconciliation</h1>
        <p className="text-sm text-text-muted mt-1">
          ONP vs JEP bank clearing GL — Assignment ↔ Reference Key 3
        </p>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-4 bg-surface border border-border rounded-xl p-4">
        <div className="flex items-center gap-2">
          <label className="text-xs text-text-muted">Key Date:</label>
          <input
            type="text"
            value={keyDate}
            onChange={(e) => setKeyDate(e.target.value)}
            placeholder="DD.MM.YYYY"
            className="bg-surface-2 border border-border rounded-lg px-3 py-1.5 text-sm text-text font-mono w-36 focus:outline-none focus:border-cyan"
          />
        </div>

        <div className="flex items-center gap-3 text-xs">
          <Badge variant={hasGlOnp ? "match" : "warn"} dot>
            GL ONP {hasGlOnp ? "✓" : "—"}
          </Badge>
          <Badge variant={hasGlJep ? "match" : "warn"} dot>
            GL JEP {hasGlJep ? "✓" : "—"}
          </Badge>
          {hasBankStmt && (
            <Badge variant="match" dot>Bank Stmt ✓</Badge>
          )}
        </div>

        <button
          onClick={handleRun}
          disabled={running || !ready}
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

      {/* No data */}
      {!ready && !result && (
        <div className="bg-surface border border-border rounded-xl p-8 text-center">
          <p className="text-text-muted mb-3">Upload ONP and JEP GL export files (FAGLL03H) to begin</p>
          <Link href="/upload" className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan text-bg text-sm font-medium hover:bg-cyan/90 transition-colors">
            Upload Data
          </Link>
        </div>
      )}

      {/* Results */}
      {result && (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <StatCard label="ONP Open Dr" value={fmtNum(result.onpOpenDr)} accent="blue" />
            <StatCard label="JEP Open Net" value={fmtNum(Math.abs(result.jepOpenNet))} accent="purple" subtitle={result.jepOpenNet < 0 ? "net Cr" : "net Dr"} />
            <StatCard label="Agreed" value={result.agreedCount} accent="green" />
            <StatCard label="R1 (JEP nets 0)" value={result.r1Count} accent="teal" />
            <StatCard
              label="Differences"
              value={result.diffCount}
              accent={result.diffCount > 0 ? "red" : "green"}
            />
          </div>

          {/* Status chips */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="match" dot>{result.agreedCount} agreed</Badge>
            <Badge variant="purple" dot>{result.timingCount} timing (ONP ahead)</Badge>
            <Badge variant="teal" dot>{result.r1Count} R1</Badge>
            {result.diffCount > 0 && <Badge variant="break" dot>{result.diffCount} diff</Badge>}
            {result.jepTimingAhead.length > 0 && (
              <Badge variant="info" dot>{result.jepTimingAhead.length} JEP timing ahead</Badge>
            )}
            {result.internalPairs.length > 0 && (
              <Badge variant="muted" dot>{result.internalPairs.length} internal pairs</Badge>
            )}
          </div>

          {/* Tabs */}
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-2">
              <Tabs tabs={tabs} active={activeTab} onChange={setActiveTab} />
              <ExportButton onClick={handleExport} className="mr-3" />
            </div>

            {/* GL Clearing tab */}
            {activeTab === "gl" && (
              <div>
                <div className="px-4 py-2 border-b border-border">
                  <FilterBar
                    options={[
                      { id: "all", label: "All", count: result.rows.length },
                      { id: "agreed", label: "Agreed", count: result.agreedCount },
                      { id: "timing-onp", label: "Timing", count: result.timingCount },
                      { id: "r1", label: "R1", count: result.r1Count },
                      { id: "diff", label: "Diff", count: result.diffCount },
                    ]}
                    active={glFilter}
                    onChange={setGLFilter}
                  />
                </div>
                <DataTable columns={glCols} data={filteredGL} onRowClick={setModalRow} pageSize={100} />
              </div>
            )}

            {/* Bank Statement tab */}
            {activeTab === "stmt" && result.stmt && (
              <div>
                <div className="px-4 py-2 border-b border-border space-y-2">
                  {/* Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="text-xs">
                      <span className="text-text-muted">ONP Cr: </span>
                      <span className="font-mono text-green">{fmtNum(result.stmt.onpCr)}</span>
                    </div>
                    <div className="text-xs">
                      <span className="text-text-muted">JEP Cr: </span>
                      <span className="font-mono text-green">{fmtNum(result.stmt.jepCr)}</span>
                    </div>
                    <div className="text-xs">
                      <span className="text-text-muted">ONP Dr: </span>
                      <span className="font-mono text-red">{fmtNum(result.stmt.onpDr)}</span>
                    </div>
                    <div className="text-xs">
                      <span className="text-text-muted">JEP Dr: </span>
                      <span className="font-mono text-red">{fmtNum(result.stmt.jepDr)}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant={result.stmt.batchReconciled ? "match" : "warn"}>
                      Batch: {result.stmt.batchReconciled ? "✓ Reconciled" : "Unreconciled"}
                    </Badge>
                    <Badge variant={result.stmt.sweepReconciled ? "match" : "warn"}>
                      Sweep: {result.stmt.sweepReconciled ? "✓ Reconciled" : "Unreconciled"}
                    </Badge>
                  </div>
                  <FilterBar
                    options={[
                      { id: "all", label: "All", count: result.stmt.detailRows.length },
                      { id: "matched", label: "Matched", count: result.stmt.matchedRefs },
                      { id: "diff", label: "Diff", count: result.stmt.detailRows.filter((r) => r.matchStatus === "diff").length },
                    ]}
                    active={stmtFilter}
                    onChange={setStmtFilter}
                  />
                </div>
                <DataTable columns={stmtCols} data={filteredStmt} pageSize={100} />
              </div>
            )}

            {/* Period Activity tab */}
            {activeTab === "activity" && (
              <div className="p-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  {/* ONP */}
                  <div className="bg-surface-2 rounded-xl p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-blue">ONP Period Activity</h3>
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <span className="text-text-muted">Total U2 Dr posted</span>
                        <span className="font-mono">{fmtNum(result.onpAllDr)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-text-muted">Cleared during period</span>
                        <span className="font-mono">{fmtNum(result.onpClrDr)}</span>
                      </div>
                      <div className="flex justify-between border-t border-border pt-2 font-semibold">
                        <span>Open Dr balance</span>
                        <span className="font-mono text-blue">{fmtNum(result.onpOpenDr)}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-text-muted">Total U2 items</span>
                        <span className="font-mono">{result.onpU2Count}</span>
                      </div>
                    </div>
                  </div>

                  {/* JEP */}
                  <div className="bg-surface-2 rounded-xl p-4 space-y-3">
                    <h3 className="text-sm font-semibold text-purple">JEP Period Activity</h3>
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between">
                        <span className="text-text-muted">Total U2 Dr posted</span>
                        <span className="font-mono">{fmtNum(result.jepAllU2Dr)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-text-muted">Cleared during period</span>
                        <span className="font-mono">{fmtNum(result.jepClrU2Dr)}</span>
                      </div>
                      <div className="flex justify-between border-t border-border pt-2 font-semibold">
                        <span>Open net (U2+1A)</span>
                        <span className="font-mono text-purple">{fmtNum(result.jepOpenNet)}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-text-muted">Total U2 items</span>
                        <span className="font-mono">{result.jepU2Count}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* GL Detail Modal */}
      <Modal
        open={!!modalRow}
        onClose={() => setModalRow(null)}
        title={modalRow ? `Ref: ${modalRow.ref}` : ""}
        subtitle={modalRow ? `${modalRow.status} · ONP ${fmtNum(modalRow.onpAmt)} → JEP net ${fmtNum(modalRow.jepNet)}` : ""}
        wide
      >
        {modalRow && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard label="ONP Amount" value={fmtNum(modalRow.onpAmt)} accent="blue" />
              <StatCard label="JEP U2 Total" value={fmtNum(modalRow.u2Total)} accent="purple" subtitle={`${modalRow.jOpenU2.length} items`} />
              <StatCard label="JEP 1A Total" value={fmtNum(modalRow.a1Total)} accent="teal" subtitle={`${modalRow.jOpen1A.length} items`} />
              <StatCard label="Difference" value={fmtNum(modalRow.diff)} accent={Math.abs(modalRow.diff) > 0.01 ? "red" : "green"} />
            </div>

            {/* ONP Item */}
            <div>
              <h3 className="text-sm font-semibold text-blue mb-2">ONP Entry</h3>
              <div className="bg-surface-2 rounded-lg p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div><span className="text-text-muted">Doc No: </span>{modalRow.onpItem.docno}</div>
                <div><span className="text-text-muted">Type: </span>{modalRow.onpItem.type}</div>
                <div><span className="text-text-muted">GL: </span>{modalRow.onpItem.gl}</div>
                <div><span className="text-text-muted">Offset: </span>{modalRow.onpItem.offset}</div>
                <div><span className="text-text-muted">Date: </span>{modalRow.onpItem.docdate}</div>
                <div><span className="text-text-muted">Bank: </span>{modalRow.onpItem.bank}</div>
                <div><span className="text-text-muted">Amount: </span><span className="font-mono">{fmtNum(modalRow.onpItem.amt)}</span></div>
                <div><span className="text-text-muted">Open: </span>{modalRow.onpItem.isOpen ? "Yes" : "No"}</div>
              </div>
            </div>

            {/* JEP U2 items */}
            {modalRow.jAllU2.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-purple mb-2">
                  JEP U2/H2 Items ({modalRow.jAllU2.length})
                </h3>
                <DataTable
                  columns={[
                    { id: "docno", header: "Doc No", accessor: (r: typeof modalRow.jAllU2[0]) => r.docno },
                    { id: "type", header: "Type", accessor: (r) => r.type, width: "60px" },
                    { id: "amt", header: "Amount", accessor: (r) => r.amt, align: "right", render: (v) => fmtNum(v as number) },
                    { id: "offset", header: "Offset", accessor: (r) => r.offset },
                    { id: "isOpen", header: "Open", accessor: (r) => r.isOpen ? "Open" : "Cleared", width: "80px",
                      render: (v) => <Badge variant={v === "Open" ? "cyan" : "muted"}>{v as string}</Badge> },
                  ]}
                  data={modalRow.jAllU2}
                  pageSize={20}
                />
              </div>
            )}

            {/* JEP 1A items */}
            {modalRow.jOpen1A.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-teal mb-2">
                  JEP 1A/2A Items ({modalRow.jOpen1A.length})
                </h3>
                <DataTable
                  columns={[
                    { id: "docno", header: "Doc No", accessor: (r: typeof modalRow.jOpen1A[0]) => r.docno },
                    { id: "type", header: "Type", accessor: (r) => r.type, width: "60px" },
                    { id: "amt", header: "Amount", accessor: (r) => r.amt, align: "right", render: (v) => fmtNum(v as number) },
                    { id: "offset", header: "Offset", accessor: (r) => r.offset },
                  ]}
                  data={modalRow.jOpen1A}
                  pageSize={20}
                />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
