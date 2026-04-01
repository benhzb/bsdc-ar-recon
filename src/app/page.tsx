"use client";

import Link from "next/link";
import { useDataStore } from "@/stores/data-store";
import StatCard from "@/components/StatCard";
import Badge from "@/components/Badge";
import { FILE_TYPE_LABELS, type FileType } from "@/lib/constants";

const MODULES = [
  {
    href: "/ar-recon",
    label: "AR Recon",
    description: "GHQ (JEP / SAP FI) vs BRIM (ONP / SAP BRIM)",
    accent: "cyan" as const,
    requires: ["jep_open", "onp_open"] as FileType[],
  },
  {
    href: "/bank-clearing",
    label: "Bank Clearing",
    description: "GL clearing reconciliation ONP vs JEP",
    accent: "blue" as const,
    requires: ["gl_onp", "gl_jep"] as FileType[],
  },
  {
    href: "/tw-tax",
    label: "TW Tax Recon",
    description: "Taiwan tax reconciliation — user vs SAP",
    accent: "amber" as const,
    requires: ["tw_user", "tw_sap"] as FileType[],
  },
  {
    href: "/vn-tax",
    label: "VN Tax Recon",
    description: "Vietnam e-invoice — SAP vs BKAV eBiz",
    accent: "magenta" as const,
    requires: ["dfkk_inv", "bkav"] as FileType[],
  },
];

export default function Dashboard() {
  const files = useDataStore((s) => s.files);
  const readyFiles = files.filter((f) => f.status === "ready");

  const fileTypeCounts = readyFiles.reduce(
    (acc, f) => {
      acc[f.meta.type] = (acc[f.meta.type] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-8">
      {/* Header */}
      <div>
        <div className="text-xs text-cyan font-mono uppercase tracking-widest mb-1">
          Dashboard
        </div>
        <h1 className="text-2xl font-bold text-text">ONE BRIM Recon</h1>
        <p className="text-sm text-text-muted mt-1">
          Unified reconciliation engine — AR, Bank Clearing, TW Tax, VN Tax
        </p>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatCard
          label="Files Loaded"
          value={readyFiles.length}
          accent="cyan"
        />
        <StatCard
          label="File Types"
          value={Object.keys(fileTypeCounts).length}
          accent="purple"
        />
        <StatCard
          label="Total Rows"
          value={readyFiles
            .reduce((s, f) => s + f.meta.rowCount, 0)
            .toLocaleString()}
          accent="green"
        />
        <StatCard
          label="Modules Ready"
          value={
            MODULES.filter((m) =>
              m.requires.some((r) => fileTypeCounts[r])
            ).length
          }
          accent="amber"
          subtitle={`of ${MODULES.length}`}
        />
      </div>

      {/* Module cards */}
      <div>
        <h2 className="text-sm font-semibold text-text-dim mb-3">
          Reconciliation Modules
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {MODULES.map((mod) => {
            const hasData = mod.requires.some((r) => fileTypeCounts[r]);
            return (
              <Link
                key={mod.href}
                href={mod.href}
                className="block bg-surface border border-border rounded-xl p-5 hover:border-border-2 hover:bg-surface-2/50 transition-all group"
              >
                <div className="flex items-start justify-between mb-2">
                  <h3 className="font-semibold text-text group-hover:text-cyan transition-colors">
                    {mod.label}
                  </h3>
                  <Badge variant={hasData ? "match" : "muted"} dot>
                    {hasData ? "Data loaded" : "No data"}
                  </Badge>
                </div>
                <p className="text-xs text-text-muted mb-3">
                  {mod.description}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {mod.requires.map((r) => (
                    <span
                      key={r}
                      className={`text-[10px] px-2 py-0.5 rounded-full ${
                        fileTypeCounts[r]
                          ? "bg-green-dim text-green"
                          : "bg-surface-2 text-text-muted"
                      }`}
                    >
                      {FILE_TYPE_LABELS[r]}
                    </span>
                  ))}
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Loaded files */}
      {readyFiles.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold text-text-dim mb-3">
            Loaded Files
          </h2>
          <div className="bg-surface border border-border rounded-xl divide-y divide-border/50">
            {readyFiles.map((f) => (
              <div
                key={f.meta.id}
                className="flex items-center justify-between px-4 py-2.5 text-sm"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-text-dim truncate">
                    {f.meta.name}
                  </span>
                  <Badge variant="cyan">
                    {FILE_TYPE_LABELS[f.meta.type as FileType]}
                  </Badge>
                </div>
                <span className="text-xs text-text-muted font-mono shrink-0 ml-3">
                  {f.meta.rowCount.toLocaleString()} rows
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty state */}
      {readyFiles.length === 0 && (
        <div className="text-center py-12 text-text-muted">
          <p className="text-sm mb-2">No files loaded yet</p>
          <Link
            href="/upload"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan text-bg text-sm font-medium hover:bg-cyan/90 transition-colors"
          >
            Upload Data
          </Link>
        </div>
      )}
    </div>
  );
}
