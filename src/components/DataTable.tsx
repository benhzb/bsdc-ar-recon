"use client";

import { useState, useMemo } from "react";
import { cn } from "@/lib/format";

export interface Column<T> {
  id: string;
  header: string;
  accessor: (row: T) => string | number | null | undefined;
  align?: "left" | "right" | "center";
  width?: string;
  sortable?: boolean;
  render?: (value: string | number | null | undefined, row: T) => React.ReactNode;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  onRowClick?: (row: T, index: number) => void;
  pageSize?: number;
  className?: string;
  emptyMessage?: string;
  getRowClass?: (row: T) => string;
}

type SortDir = "asc" | "desc" | null;

export default function DataTable<T>({
  columns,
  data,
  onRowClick,
  pageSize = 50,
  className,
  emptyMessage = "No data",
  getRowClass,
}: DataTableProps<T>) {
  const [page, setPage] = useState(0);
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>(null);

  const sorted = useMemo(() => {
    if (!sortCol || !sortDir) return data;
    const col = columns.find((c) => c.id === sortCol);
    if (!col) return data;
    return [...data].sort((a, b) => {
      const av = col.accessor(a);
      const bv = col.accessor(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === "desc" ? -cmp : cmp;
    });
  }, [data, sortCol, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageData = sorted.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const handleSort = (colId: string) => {
    if (sortCol === colId) {
      setSortDir(sortDir === "asc" ? "desc" : sortDir === "desc" ? null : "asc");
      if (sortDir === "desc") setSortCol(null);
    } else {
      setSortCol(colId);
      setSortDir("asc");
    }
    setPage(0);
  };

  return (
    <div className={cn("flex flex-col", className)}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              {columns.map((col) => (
                <th
                  key={col.id}
                  className={cn(
                    "px-3 py-2.5 font-medium text-text-muted text-xs uppercase tracking-wider whitespace-nowrap sticky top-0 bg-surface",
                    col.align === "right" && "text-right",
                    col.align === "center" && "text-center",
                    col.sortable !== false && "cursor-pointer hover:text-text-dim select-none"
                  )}
                  style={col.width ? { width: col.width } : undefined}
                  onClick={() => col.sortable !== false && handleSort(col.id)}
                >
                  <span className="inline-flex items-center gap-1">
                    {col.header}
                    {sortCol === col.id && (
                      <span className="text-cyan">
                        {sortDir === "asc" ? "↑" : "↓"}
                      </span>
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageData.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-3 py-8 text-center text-text-muted"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              pageData.map((row, i) => (
                <tr
                  key={i}
                  onClick={() => onRowClick?.(row, safePage * pageSize + i)}
                  className={cn(
                    "border-b border-border/50 transition-colors",
                    onRowClick && "cursor-pointer hover:bg-surface-2",
                    getRowClass?.(row)
                  )}
                >
                  {columns.map((col) => {
                    const val = col.accessor(row);
                    return (
                      <td
                        key={col.id}
                        className={cn(
                          "px-3 py-2 whitespace-nowrap font-mono",
                          col.align === "right" && "text-right",
                          col.align === "center" && "text-center"
                        )}
                      >
                        {col.render ? col.render(val, row) : (val ?? "—")}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-3 py-2 border-t border-border text-xs text-text-muted">
          <span>
            {(safePage * pageSize + 1).toLocaleString()}–
            {Math.min((safePage + 1) * pageSize, sorted.length).toLocaleString()}{" "}
            of {sorted.length.toLocaleString()}
          </span>
          <div className="flex gap-1">
            <button
              onClick={() => setPage(Math.max(0, safePage - 1))}
              disabled={safePage === 0}
              className="px-2 py-1 rounded bg-surface-2 hover:bg-border disabled:opacity-30 disabled:cursor-not-allowed"
            >
              Prev
            </button>
            <span className="px-2 py-1">
              {safePage + 1} / {totalPages}
            </span>
            <button
              onClick={() => setPage(Math.min(totalPages - 1, safePage + 1))}
              disabled={safePage >= totalPages - 1}
              className="px-2 py-1 rounded bg-surface-2 hover:bg-border disabled:opacity-30 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
