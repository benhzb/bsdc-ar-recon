"use client";

import { useState, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import Badge from "@/components/Badge";
import StatCard from "@/components/StatCard";
import FilterBar from "@/components/FilterBar";
import DataTable, { type Column } from "@/components/DataTable";
import ExportButton from "@/components/ExportButton";
import { useTWStore } from "@/stores/tw-store";
import { parseTWUserFile, parseTWSAPFile } from "@/parsers/tw-parser";
import { runTWRecon, REASON_LABELS, type CompareMode, type CompareRow } from "@/engines/tw-tax";
import { fmtNum, fmtPct, cn } from "@/lib/format";
import DropZone from "@/components/DropZone";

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

function ReasonBadge({ reason }: { reason: string }) {
  const map: Record<string, string> = {
    MATCH_ALL: "match", USER_EQ_ONP: "teal", USER_EQ_JEP: "teal",
    PERIOD_SHIFT: "purple", MISSING_SAP: "break", MISSING_ONP: "warn",
    MISSING_JEP: "warn", MISMATCH_ALL: "break", ONP_JEP_ALIGN: "match",
    ONP_JEP_DIFF: "break", MISSING_USER: "muted", SAP_ONLY: "muted",
  };
  return <Badge variant={(map[reason] || "muted") as "match"}>{REASON_LABELS[reason] || reason}</Badge>;
}

// ─── Columns ──────────────────────────────────────────────────

const compareCols: Column<CompareRow>[] = [
  { id: "bl", header: "BL Number", accessor: (r) => r.bl_number },
  { id: "period", header: "Period", accessor: (r) => r.period, width: "80px" },
  { id: "user", header: "User Amt", accessor: (r) => r.user_amount, align: "right", render: (v) => v != null ? fmtNum(v as number) : "—" },
  { id: "onp", header: "ONP Amt", accessor: (r) => r.onp_amount, align: "right", render: (v) => v != null ? fmtNum(v as number) : "—" },
  { id: "jep", header: "JEP Amt", accessor: (r) => r.jep_amount, align: "right", render: (v) => v != null ? fmtNum(v as number) : "—" },
  {
    id: "duo", header: "U-O Diff", accessor: (r) => r.diff_u_o, align: "right",
    render: (v) => {
      if (v == null) return "—";
      const n = v as number;
      return <span className={Math.abs(n) > 0.02 ? "text-red" : "text-green"}>{fmtNum(n)}</span>;
    },
  },
  {
    id: "duj", header: "U-J Diff", accessor: (r) => r.diff_u_j, align: "right",
    render: (v) => {
      if (v == null) return "—";
      const n = v as number;
      return <span className={Math.abs(n) > 0.02 ? "text-red" : "text-green"}>{fmtNum(n)}</span>;
    },
  },
  { id: "mt", header: "ONP MT", accessor: (r) => r.onp_main_trans, width: "80px" },
  {
    id: "reason", header: "Status", accessor: (r) => r.reason, width: "120px",
    render: (_, row) => <ReasonBadge reason={row.reason} />,
  },
];

// ─── Main Component ───────────────────────────────────────────

export default function TWTaxPage() {
  const {
    result, compareMode, tolerance, periodShift, anyPeriod, tvaOnly, running,
    setResult, setCompareMode, setTolerance, setPeriodShift, setAnyPeriod,
    setTvaOnly, setRunning,
  } = useTWStore();

  const [filter, setFilter] = useState("all");
  const [userFile, setUserFile] = useState<ArrayBuffer | null>(null);
  const [sapFile, setSapFile] = useState<ArrayBuffer | null>(null);
  const [userFileName, setUserFileName] = useState("");
  const [sapFileName, setSapFileName] = useState("");

  // ─── File handlers ────────────────────────────────────────
  const handleUserFile = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const buf = await files[0].arrayBuffer();
    setUserFile(buf);
    setUserFileName(files[0].name);
  }, []);

  const handleSapFile = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const buf = await files[0].arrayBuffer();
    setSapFile(buf);
    setSapFileName(files[0].name);
  }, []);

  // ─── Run recon ────────────────────────────────────────────
  const handleRun = useCallback(() => {
    if (!userFile && !sapFile) return;
    setRunning(true);

    try {
      const userRecords = userFile ? parseTWUserFile(userFile).records : [];
      const sapRecords = sapFile ? parseTWSAPFile(sapFile).records : [];

      const res = runTWRecon({
        userRecords,
        sapRecords,
        compareMode,
        tolerance,
        periodShift,
        anyPeriod,
        tvaOnly,
      });

      setResult(res);
    } catch (err) {
      console.error("TW Tax error:", err);
      setRunning(false);
    }
  }, [userFile, sapFile, compareMode, tolerance, periodShift, anyPeriod, tvaOnly, setResult, setRunning]);

  // ─── Filtered data ────────────────────────────────────────
  const filtered = useMemo(() => {
    if (!result) return [];
    if (filter === "all") return result.compare;
    return result.compare.filter((r) => r.reason === filter);
  }, [result, filter]);

  // ─── Filter options ───────────────────────────────────────
  const filterOptions = useMemo(() => {
    if (!result) return [];
    const m = result.metrics;
    const opts = [{ id: "all", label: "All", count: m.total_bl }];
    if (m.match_all) opts.push({ id: "MATCH_ALL", label: "Match", count: m.match_all });
    if (m.mismatch_all) opts.push({ id: "MISMATCH_ALL", label: "Mismatch", count: m.mismatch_all });
    if (m.missing_sap) opts.push({ id: "MISSING_SAP", label: "Missing SAP", count: m.missing_sap });
    if (m.missing_onp) opts.push({ id: "MISSING_ONP", label: "Missing ONP", count: m.missing_onp });
    if (m.missing_jep) opts.push({ id: "MISSING_JEP", label: "Missing JEP", count: m.missing_jep });
    if (m.period_shift) opts.push({ id: "PERIOD_SHIFT", label: "Period Shift", count: m.period_shift });
    if (m.user_eq_onp) opts.push({ id: "USER_EQ_ONP", label: "U=ONP", count: m.user_eq_onp });
    if (m.user_eq_jep) opts.push({ id: "USER_EQ_JEP", label: "U=JEP", count: m.user_eq_jep });
    return opts;
  }, [result]);

  // ─── Export ───────────────────────────────────────────────
  const handleExport = useCallback(() => {
    if (!result) return;
    const ts = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    downloadCSV(
      [
        ["BL Number", "Period", "User Amt", "ONP Amt", "JEP Amt", "U-O Diff", "U-J Diff", "O+J", "Status", "ONP MT", "ONP ST"],
        ...result.compare.map((r) => [
          r.bl_number, r.period,
          r.user_amount?.toFixed(2) ?? "", r.onp_amount?.toFixed(2) ?? "", r.jep_amount?.toFixed(2) ?? "",
          r.diff_u_o?.toFixed(2) ?? "", r.diff_u_j?.toFixed(2) ?? "", r.diff_o_j?.toFixed(2) ?? "",
          r.reason_label, r.onp_main_trans, r.onp_subtrans,
        ]),
      ],
      `${ts}_TW_Tax_Recon.csv`
    );
  }, [result]);

  const hasFiles = userFile || sapFile;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <div className="text-xs text-amber font-mono uppercase tracking-widest mb-1">
          TW Tax Recon
        </div>
        <h1 className="text-2xl font-bold text-text">Taiwan Tax Reconciliation</h1>
        <p className="text-sm text-text-muted mt-1">
          Tri-party reconciliation: User invoice vs ONP (BRIM) vs JEP (GHQ)
        </p>
      </div>

      {/* File upload */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <div className="text-xs text-text-muted mb-1.5 flex items-center gap-2">
            User File (Invoice)
            {userFileName && <Badge variant="match">{userFileName}</Badge>}
          </div>
          <DropZone
            onFiles={handleUserFile}
            accept=".xlsx,.xls,.csv"
            multiple={false}
            label="Drop user invoice file"
            sublabel="XLSX with BL Number + Tax Amount"
            className="py-4"
          />
        </div>
        <div>
          <div className="text-xs text-text-muted mb-1.5 flex items-center gap-2">
            SAP File (ONP + JEP)
            {sapFileName && <Badge variant="match">{sapFileName}</Badge>}
          </div>
          <DropZone
            onFiles={handleSapFile}
            accept=".xlsx,.xls,.csv"
            multiple={false}
            label="Drop SAP combined file"
            sublabel="XLSX with System ID + BL + Amount"
            className="py-4"
          />
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-4 bg-surface border border-border rounded-xl p-4">
        <div className="flex items-center gap-2">
          <label className="text-xs text-text-muted">Mode:</label>
          <select
            value={compareMode}
            onChange={(e) => setCompareMode(e.target.value as CompareMode)}
            className="bg-surface-2 border border-border rounded-lg px-3 py-1.5 text-sm text-text font-mono focus:outline-none focus:border-cyan"
          >
            <option value="ALL">User vs ONP vs JEP</option>
            <option value="USER_ONP">User vs ONP</option>
            <option value="USER_JEP">User vs JEP</option>
            <option value="ONP_JEP">ONP vs JEP</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs text-text-muted">Tolerance:</label>
          <input
            type="number"
            value={tolerance}
            onChange={(e) => setTolerance(parseFloat(e.target.value) || 0.02)}
            step="0.01" min="0"
            className="bg-surface-2 border border-border rounded-lg px-3 py-1.5 text-sm text-text font-mono w-20 focus:outline-none focus:border-cyan"
          />
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs text-text-muted">Period Shift:</label>
          <input
            type="number"
            value={periodShift}
            onChange={(e) => setPeriodShift(parseInt(e.target.value) || 0)}
            min="0" max="12"
            className="bg-surface-2 border border-border rounded-lg px-3 py-1.5 text-sm text-text font-mono w-16 focus:outline-none focus:border-cyan"
          />
        </div>

        <label className="flex items-center gap-1.5 text-xs text-text-dim cursor-pointer">
          <input
            type="checkbox"
            checked={tvaOnly}
            onChange={(e) => setTvaOnly(e.target.checked)}
            className="rounded border-border"
          />
          TVT/TVA rule
        </label>

        <button
          onClick={handleRun}
          disabled={running || !hasFiles}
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

      {/* Results */}
      {result && (
        <>
          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <StatCard label="Total BLs" value={result.metrics.total_bl} accent="cyan" />
            <StatCard label="Match All" value={result.metrics.match_all} accent="green" subtitle={`${result.metrics.match_all_pct}%`} />
            <StatCard label="Mismatch" value={result.metrics.mismatch_all} accent="red" />
            <StatCard label="Missing SAP" value={result.metrics.missing_sap} accent="amber" />
            <StatCard label="Period Shift" value={result.metrics.period_shift} accent="purple" />
            <StatCard label="Need Check" value={result.metrics.need_check} accent={result.metrics.need_check > 0 ? "red" : "green"} subtitle={`${result.metrics.need_check_pct}%`} />
          </div>

          {/* Table */}
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 border-b border-border">
              <FilterBar options={filterOptions} active={filter} onChange={setFilter} />
              <ExportButton onClick={handleExport} />
            </div>
            <DataTable
              columns={compareCols}
              data={filtered}
              pageSize={100}
              getRowClass={(r) =>
                r.reason === "MATCH_ALL" || r.reason === "ONP_JEP_ALIGN"
                  ? ""
                  : r.reason === "MISMATCH_ALL" || r.reason === "MISSING_SAP"
                    ? "bg-red-dim/30"
                    : ""
              }
            />
          </div>
        </>
      )}

      {/* Empty state */}
      {!hasFiles && !result && (
        <div className="bg-surface border border-border rounded-xl p-8 text-center">
          <p className="text-text-muted">
            Upload user invoice file and SAP combined file above to begin
          </p>
        </div>
      )}
    </div>
  );
}
