"use client";

import { useState, useCallback, useMemo } from "react";
import Badge from "@/components/Badge";
import StatCard from "@/components/StatCard";
import Tabs from "@/components/Tabs";
import FilterBar from "@/components/FilterBar";
import DataTable, { type Column } from "@/components/DataTable";
import Modal from "@/components/Modal";
import ExportButton from "@/components/ExportButton";
import DropZone from "@/components/DropZone";
import { useVNStore } from "@/stores/vn-store";
import { classifySAP, classifyBKAV } from "@/parsers/vn-parser";
import { runVNRecon, type BLSummary, type ChargeRow, type VNStatus } from "@/engines/vn-tax";
import { fmtNum, fmtPct } from "@/lib/format";
import * as XLSX from "xlsx";

// ─── Helpers ──────────────────────────────────────────────────

function downloadCSV(rows: string[][], filename: string) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); URL.revokeObjectURL(a.href);
}

async function readFileText(file: File): Promise<string> {
  if (/\.xlsx?$/i.test(file.name)) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_csv(ws, { FS: "\t" });
  }
  return file.text();
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    MATCH_EXACT: "match", MATCH_TOL: "teal", MULTI_BL_MATCH: "cyan",
    AMOUNT_DIFF: "break", SAP_ONLY: "warn", BKAV_ONLY: "purple",
    EBIZ_REFERENCED: "info", OPUS_REVERSED: "magenta",
  };
  const labels: Record<string, string> = {
    MATCH_EXACT: "Match", MATCH_TOL: "Tol Match", MULTI_BL_MATCH: "Multi-BL",
    AMOUNT_DIFF: "Amt Diff", SAP_ONLY: "SAP Only", BKAV_ONLY: "BKAV Only",
    EBIZ_REFERENCED: "eBiz Ref", OPUS_REVERSED: "Reversed",
  };
  return <Badge variant={(map[status] || "muted") as "match"}>{labels[status] || status}</Badge>;
}

// ─── BL Summary Columns ──────────────────────────────────────

const blCols: Column<BLSummary>[] = [
  { id: "bl", header: "BL", accessor: (r) => r.bl },
  { id: "status", header: "Status", accessor: (r) => r.status, width: "110px", render: (_, row) => (
    <div className="flex items-center gap-1">
      <StatusBadge status={row.status} />
      {row.missingExch && <span title="Missing VVD Exch" className="text-amber">⚡</span>}
      {row.missingTax && <span title="Missing Tax Item" className="text-red">🧾</span>}
      {row.multibl && <span title="Multi-BL" className="text-cyan">📎</span>}
    </div>
  )},
  { id: "sTotal", header: "SAP Total", accessor: (r) => r.sTotal, align: "right", render: (v) => fmtNum(v as number) },
  { id: "bTotal", header: "BKAV Total", accessor: (r) => r.bTotal, align: "right", render: (v) => fmtNum(v as number) },
  { id: "diff", header: "Diff", accessor: (r) => r.diff, align: "right",
    render: (v) => { const n = v as number; return <span className={Math.abs(n) > 1 ? "text-red" : "text-green"}>{fmtNum(n)}</span>; }},
  { id: "bitSt", header: "BIT St", accessor: (r) => r.bitSt, width: "80px" },
  { id: "saDate", header: "S/A Date", accessor: (r) => r.saDate, width: "90px" },
  { id: "custId", header: "Customer", accessor: (r) => r.custId, width: "100px" },
];

// ─── Charge Row Columns ──────────────────────────────────────

const chargeCols: Column<ChargeRow>[] = [
  { id: "bl", header: "BL", accessor: (r) => r.bl },
  { id: "tier", header: "Tier", accessor: (r) => r.tier, width: "50px" },
  { id: "grp", header: "Group", accessor: (r) => r.grp },
  { id: "unit", header: "Unit", accessor: (r) => r.unit, width: "70px" },
  { id: "sa", header: "SAP Amt", accessor: (r) => r.sa, align: "right", render: (v) => fmtNum(v as number) },
  { id: "ba", header: "BKAV Amt", accessor: (r) => r.ba, align: "right", render: (v) => fmtNum(v as number) },
  { id: "diff", header: "Diff", accessor: (r) => r.diff, align: "right",
    render: (v) => { const n = v as number; return <span className={Math.abs(n) > 1 ? "text-red" : "text-green"}>{fmtNum(n)}</span>; }},
  { id: "status", header: "Line Status", accessor: (r) => r.status, width: "100px", render: (v) => <StatusBadge status={v as string} /> },
];

// ─── Main Component ───────────────────────────────────────────

export default function VNTaxPage() {
  const { result, running, setResult, setRunning } = useVNStore();

  const [activeTab, setActiveTab] = useState("bl");
  const [blFilter, setBLFilter] = useState("all");
  const [chargeFilter, setChargeFilter] = useState("all");
  const [modalBL, setModalBL] = useState<BLSummary | null>(null);

  const [sapFiles, setSapFiles] = useState<File[]>([]);
  const [bkavFiles, setBkavFiles] = useState<File[]>([]);

  // ─── Run ──────────────────────────────────────────────────
  const handleRun = useCallback(async () => {
    if (sapFiles.length === 0 && bkavFiles.length === 0) return;
    setRunning(true);
    try {
      // Parse all SAP files
      let allSap: ReturnType<typeof classifySAP> = [];
      for (const f of sapFiles) {
        const text = await readFileText(f);
        allSap = allSap.concat(classifySAP(text));
      }

      // Parse all BKAV files
      let allBkav: ReturnType<typeof classifyBKAV> = [];
      for (const f of bkavFiles) {
        const text = await readFileText(f);
        allBkav = allBkav.concat(classifyBKAV(text));
      }

      // Dedup BKAV (post-classification)
      const bkavSeen = new Set<string>();
      const dedupBkav = allBkav.filter((r) => {
        const key = `${r.invNo}|${r.invSign}|${r.bl}|${r.desc}|${r.amt}|${r.vatAmt}`;
        if (bkavSeen.has(key)) return false;
        bkavSeen.add(key);
        return true;
      });

      const res = runVNRecon(allSap, dedupBkav);
      setResult(res);
    } catch (err) {
      console.error("VN Tax error:", err);
      setRunning(false);
    }
  }, [sapFiles, bkavFiles, setResult, setRunning]);

  // ─── Filtered data ────────────────────────────────────────
  const filteredBL = useMemo(() => {
    if (!result) return [];
    if (blFilter === "all") return result.blSum;
    if (blFilter === "matched") return result.blSum.filter((r) => ["MATCH_EXACT", "MATCH_TOL", "MULTI_BL_MATCH"].includes(r.status));
    return result.blSum.filter((r) => r.status === blFilter);
  }, [result, blFilter]);

  const filteredCharge = useMemo(() => {
    if (!result) return [];
    if (chargeFilter === "all") return result.chargeRows;
    if (chargeFilter === "T1") return result.chargeRows.filter((r) => r.tier === "T1");
    if (chargeFilter === "T2") return result.chargeRows.filter((r) => r.tier === "T2");
    if (chargeFilter === "T3") return result.chargeRows.filter((r) => r.tier === "T3");
    if (chargeFilter === "diff") return result.chargeRows.filter((r) => r.status === "AMOUNT_DIFF");
    return result.chargeRows;
  }, [result, chargeFilter]);

  // ─── Tabs ─────────────────────────────────────────────────
  const tabs = useMemo(() => {
    if (!result) return [];
    return [
      { id: "bl", label: "BL Summary", count: result.blSum.length },
      { id: "charge", label: "Charge Detail", count: result.chargeRows.length },
    ];
  }, [result]);

  // ─── BL filter options ────────────────────────────────────
  const blFilterOpts = useMemo(() => {
    if (!result) return [];
    const m = result.metrics;
    const opts = [{ id: "all", label: "All", count: m.totalBLs }];
    if (m.matchExact + m.matchTol + m.multiBLMatch > 0)
      opts.push({ id: "matched", label: "Matched", count: m.matchExact + m.matchTol + m.multiBLMatch });
    if (m.amountDiff) opts.push({ id: "AMOUNT_DIFF", label: "Amt Diff", count: m.amountDiff });
    if (m.sapOnly) opts.push({ id: "SAP_ONLY", label: "SAP Only", count: m.sapOnly });
    if (m.bkavOnly) opts.push({ id: "BKAV_ONLY", label: "BKAV Only", count: m.bkavOnly });
    if (m.ebizReferenced) opts.push({ id: "EBIZ_REFERENCED", label: "eBiz Ref", count: m.ebizReferenced });
    if (m.opusReversed) opts.push({ id: "OPUS_REVERSED", label: "Reversed", count: m.opusReversed });
    return opts;
  }, [result]);

  // ─── Export ───────────────────────────────────────────────
  const handleExport = useCallback(() => {
    if (!result) return;
    const ts = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    if (activeTab === "bl") {
      downloadCSV([
        ["BL", "Status", "SAP T1", "SAP T2", "SAP T3", "SAP Total", "BKAV T1", "BKAV T2", "BKAV T3", "BKAV Total", "Diff", "BIT St", "S/A Date"],
        ...result.blSum.map((r) => [
          r.bl, r.status,
          r.s_t1.toFixed(0), r.s_t2.toFixed(0), r.s_t3.toFixed(0), r.sTotal.toFixed(0),
          r.b_t1.toFixed(0), r.b_t2.toFixed(0), r.b_t3.toFixed(0), r.bTotal.toFixed(0),
          r.diff.toFixed(0), r.bitSt, r.saDate,
        ]),
      ], `${ts}_VN_BL_Summary.csv`);
    } else {
      downloadCSV([
        ["BL", "Tier", "Group", "Unit", "SAP Amt", "BKAV Amt", "Diff", "Status"],
        ...result.chargeRows.map((r) => [
          r.bl, r.tier, r.grp, r.unit, r.sa.toFixed(0), r.ba.toFixed(0), r.diff.toFixed(0), r.status,
        ]),
      ], `${ts}_VN_Charge_Detail.csv`);
    }
  }, [result, activeTab]);

  // ─── Modal charge rows for selected BL ────────────────────
  const modalCharges = useMemo(() => {
    if (!modalBL || !result) return [];
    return result.chargeRows.filter((r) => r.bl === modalBL.bl);
  }, [modalBL, result]);

  const hasFiles = sapFiles.length > 0 || bkavFiles.length > 0;

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <div className="text-xs text-magenta font-mono uppercase tracking-widest mb-1">
          VN Tax Recon
        </div>
        <h1 className="text-2xl font-bold text-text">Vietnam E-Invoice Reconciliation</h1>
        <p className="text-sm text-text-muted mt-1">
          SAP/OPUS (DFKKINVDOC_I / Billable Items) vs BKAV eBiz portal
        </p>
      </div>

      {/* File upload */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <div className="text-xs text-text-muted mb-1.5 flex items-center gap-2">
            SAP / OPUS Data
            {sapFiles.length > 0 && <Badge variant="match">{sapFiles.length} file(s)</Badge>}
          </div>
          <DropZone
            onFiles={(files) => setSapFiles((prev) => [...prev, ...files])}
            label="Drop DFKKINVDOC_I or Billable Items"
            sublabel="Multiple files supported (auto-dedup)"
            className="py-4"
          />
        </div>
        <div>
          <div className="text-xs text-text-muted mb-1.5 flex items-center gap-2">
            BKAV eBiz Export
            {bkavFiles.length > 0 && <Badge variant="match">{bkavFiles.length} file(s)</Badge>}
          </div>
          <DropZone
            onFiles={(files) => setBkavFiles((prev) => [...prev, ...files])}
            label="Drop BKAV eBiz CSV/XLSX"
            sublabel="Multiple files supported (post-classification dedup)"
            className="py-4"
          />
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-4 bg-surface border border-border rounded-xl p-4">
        <div className="flex items-center gap-3 text-xs">
          <Badge variant={sapFiles.length > 0 ? "match" : "warn"} dot>
            SAP {sapFiles.length > 0 ? `${sapFiles.length} files` : "—"}
          </Badge>
          <Badge variant={bkavFiles.length > 0 ? "match" : "warn"} dot>
            BKAV {bkavFiles.length > 0 ? `${bkavFiles.length} files` : "—"}
          </Badge>
        </div>

        {hasFiles && (
          <button
            onClick={() => { setSapFiles([]); setBkavFiles([]); }}
            className="text-xs text-text-muted hover:text-red transition-colors"
          >
            Clear files
          </button>
        )}

        <button
          onClick={handleRun}
          disabled={running || !hasFiles}
          className="ml-auto inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-cyan text-bg text-sm font-semibold hover:bg-cyan/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {running ? (
            <><span className="w-4 h-4 border-2 border-bg border-t-transparent rounded-full animate-spin" /> Running...</>
          ) : "Run Recon"}
        </button>
      </div>

      {/* Results */}
      {result && (
        <>
          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <StatCard label="Total BLs" value={result.metrics.totalBLs} accent="cyan" />
            <StatCard label="Match Rate" value={`${result.metrics.matchRate}%`} accent={result.metrics.matchRate >= 90 ? "green" : "amber"} />
            <StatCard label="Match Exact" value={result.metrics.matchExact} accent="green" />
            <StatCard label="Tol / Multi-BL" value={`${result.metrics.matchTol} / ${result.metrics.multiBLMatch}`} accent="teal" />
            <StatCard label="Amt Diff" value={result.metrics.amountDiff} accent="red" />
            <StatCard label="SAP Only" value={result.metrics.sapOnly} accent="amber" />
            <StatCard label="BKAV Only" value={result.metrics.bkavOnly} accent="purple" />
          </div>

          {/* Tabs */}
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-2">
              <Tabs tabs={tabs} active={activeTab} onChange={setActiveTab} />
              <ExportButton onClick={handleExport} className="mr-3" />
            </div>

            {/* BL Summary tab */}
            {activeTab === "bl" && (
              <div>
                <div className="px-4 py-2 border-b border-border">
                  <FilterBar options={blFilterOpts} active={blFilter} onChange={setBLFilter} />
                </div>
                <DataTable columns={blCols} data={filteredBL} onRowClick={setModalBL} pageSize={100}
                  getRowClass={(r) =>
                    r.status === "AMOUNT_DIFF" ? "bg-red-dim/20" :
                    r.status === "BKAV_ONLY" ? "bg-purple-dim/20" : ""
                  }
                />
              </div>
            )}

            {/* Charge Detail tab */}
            {activeTab === "charge" && (
              <div>
                <div className="px-4 py-2 border-b border-border">
                  <FilterBar
                    options={[
                      { id: "all", label: "All", count: result.chargeRows.length },
                      { id: "T1", label: "T1 OFT", count: result.chargeRows.filter((r) => r.tier === "T1").length },
                      { id: "T2", label: "T2 Local", count: result.chargeRows.filter((r) => r.tier === "T2").length },
                      { id: "T3", label: "T3 VAT", count: result.chargeRows.filter((r) => r.tier === "T3").length },
                      { id: "diff", label: "Diff Only", count: result.chargeRows.filter((r) => r.status === "AMOUNT_DIFF").length },
                    ]}
                    active={chargeFilter}
                    onChange={setChargeFilter}
                  />
                </div>
                <DataTable columns={chargeCols} data={filteredCharge} pageSize={100} />
              </div>
            )}
          </div>
        </>
      )}

      {/* Empty state */}
      {!hasFiles && !result && (
        <div className="bg-surface border border-border rounded-xl p-8 text-center">
          <p className="text-text-muted">
            Upload DFKKINVDOC_I (or Billable Items) and BKAV eBiz export above to begin
          </p>
        </div>
      )}

      {/* BL Detail Modal */}
      <Modal
        open={!!modalBL}
        onClose={() => setModalBL(null)}
        title={modalBL ? `BL: ${modalBL.bl}` : ""}
        subtitle={modalBL ? `${modalBL.status} · ${modalBL.bitSt || "—"} · S/A ${modalBL.saDate || "—"}` : ""}
        wide
      >
        {modalBL && (
          <div className="space-y-6">
            {/* Tier breakdown */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard label="SAP T1 (OFT)" value={fmtNum(modalBL.s_t1)} accent="cyan" />
              <StatCard label="SAP T2 (Local)" value={fmtNum(modalBL.s_t2)} accent="blue" />
              <StatCard label="SAP T3 (VAT)" value={fmtNum(modalBL.s_t3)} accent="purple" />
              <StatCard label="SAP Total" value={fmtNum(modalBL.sTotal)} accent="cyan" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard label="BKAV T1" value={fmtNum(modalBL.b_t1)} accent="magenta" />
              <StatCard label="BKAV T2" value={fmtNum(modalBL.b_t2)} accent="magenta" />
              <StatCard label="BKAV T3" value={fmtNum(modalBL.b_t3)} accent="magenta" />
              <StatCard label="BKAV Total" value={fmtNum(modalBL.bTotal)} accent="magenta" />
            </div>

            {/* Flags */}
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={modalBL.status} />
              {modalBL.missingExch && <Badge variant="warn">⚡ Missing VVD Exch</Badge>}
              {modalBL.missingTax && <Badge variant="break">Missing Tax Item</Badge>}
              {modalBL.futureSA && <Badge variant="info">Future S/A</Badge>}
              {modalBL.multibl && <Badge variant="cyan">Multi-BL: {modalBL.siblingBls.join(", ")}</Badge>}
              {modalBL.oldUnmatched && <Badge variant="muted">Old Unmatched</Badge>}
            </div>

            {/* Charge rows for this BL */}
            {modalCharges.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-text-dim mb-2">
                  Charge Breakdown ({modalCharges.length} rows)
                </h3>
                <DataTable columns={chargeCols} data={modalCharges} pageSize={50} />
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
