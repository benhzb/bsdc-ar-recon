"use client";

import { useCallback } from "react";
import DropZone from "@/components/DropZone";
import Badge from "@/components/Badge";
import { useDataStore, type UploadedFile } from "@/stores/data-store";
import { detectFileType, extractHeaderLine } from "@/parsers/detector";
import { bulkPut, clearStore, putFileMeta, type FileMeta } from "@/db/schema";
import {
  FILE_TYPE_LABELS,
  FILE_TYPE_MODULES,
  type FileType,
} from "@/lib/constants";
import { fmtFileSize } from "@/lib/format";
import * as XLSX from "xlsx";

async function readFileText(file: File): Promise<string> {
  // For xlsx/xls, convert to TSV first
  if (/\.xlsx?$/i.test(file.name)) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_csv(ws, { FS: "\t" });
  }
  return file.text();
}

function parseTabDelimited(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());

  // Find header line - skip date-only lines
  let headerIdx = 0;
  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    const trimmed = lines[i].trim();
    if (/^\d{2,4}[./\-]\d{2}[./\-]\d{2,4}/.test(trimmed)) continue;
    if (!trimmed.includes("\t") && trimmed.split(",").length < 3) continue;
    headerIdx = i;
    break;
  }

  const sep = lines[headerIdx].includes("\t") ? "\t" : ",";
  const headers = lines[headerIdx].split(sep).map((h) => h.trim());

  // Check for ONP misalignment: data row has one more field than header
  let adjustedHeaders = headers;
  if (headerIdx + 1 < lines.length) {
    const sampleFields = lines[headerIdx + 1].split(sep);
    if (sampleFields.length === headers.length + 1) {
      adjustedHeaders = ["", ...headers];
    }
  }

  const rows: Record<string, string>[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const fields = lines[i].split(sep);
    if (fields.length < 2) continue;

    const row: Record<string, string> = {};
    for (let j = 0; j < adjustedHeaders.length; j++) {
      const key = adjustedHeaders[j];
      if (key) row[key] = (fields[j] || "").trim();
    }
    rows.push(row);
  }

  return { headers: adjustedHeaders.filter(Boolean), rows };
}

export default function UploadPage() {
  const { files, addFile, updateFile, removeFile, setLoading } = useDataStore();

  const handleFiles = useCallback(
    async (incoming: File[]) => {
      setLoading(true);

      for (const file of incoming) {
        const id = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

        const placeholder: UploadedFile = {
          meta: {
            id,
            name: file.name,
            type: "unknown",
            size: file.size,
            rowCount: 0,
            uploadedAt: Date.now(),
          },
          status: "parsing",
        };
        addFile(placeholder);

        try {
          const text = await readFileText(file);
          const headerLine = extractHeaderLine(text);
          const fileType = detectFileType(file.name, headerLine);

          if (fileType === "unknown") {
            updateFile(id, {
              status: "error",
              error: "Could not detect file type",
              meta: { ...placeholder.meta, type: fileType },
            });
            continue;
          }

          const { rows } = parseTabDelimited(text);

          // Clear existing data for this type and write new
          await clearStore(fileType);
          const written = await bulkPut(fileType, rows);

          const meta: FileMeta = {
            id,
            name: file.name,
            type: fileType,
            size: file.size,
            rowCount: written,
            uploadedAt: Date.now(),
          };
          await putFileMeta(meta);

          updateFile(id, { meta, status: "ready" });
        } catch (err) {
          updateFile(id, {
            status: "error",
            error: err instanceof Error ? err.message : "Parse error",
          });
        }
      }

      setLoading(false);
    },
    [addFile, updateFile, setLoading]
  );

  const handleRemove = useCallback(
    async (id: string, type: string) => {
      removeFile(id);
      try {
        await clearStore(type);
      } catch {
        // Store may not exist
      }
    },
    [removeFile]
  );

  const readyFiles = files.filter((f) => f.status === "ready");
  const errorFiles = files.filter((f) => f.status === "error");
  const parsingFiles = files.filter((f) => f.status === "parsing");

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div>
        <div className="text-xs text-cyan font-mono uppercase tracking-widest mb-1">
          Data Management
        </div>
        <h1 className="text-2xl font-bold text-text">Upload Source Files</h1>
        <p className="text-sm text-text-muted mt-1">
          Drop all your SAP, BKAV, GL, and bank statement files. They will be
          auto-detected and routed to the correct module.
        </p>
      </div>

      {/* Drop zone */}
      <DropZone
        onFiles={handleFiles}
        label="Drop all files here — auto-detection handles the rest"
        sublabel="Supports: BSID, BSAD, DFKKOP, DFKKINVDOC_I, Billable Items, BKAV, GL exports, Bank statements, ZFICA"
      />

      {/* Parsing indicator */}
      {parsingFiles.length > 0 && (
        <div className="flex items-center gap-2 text-sm text-cyan">
          <span className="w-4 h-4 border-2 border-cyan border-t-transparent rounded-full animate-spin" />
          Parsing {parsingFiles.length} file(s)...
        </div>
      )}

      {/* Errors */}
      {errorFiles.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-red">Upload Errors</h2>
          {errorFiles.map((f) => (
            <div
              key={f.meta.id}
              className="flex items-center justify-between bg-red-dim border border-red/20 rounded-lg px-4 py-2 text-sm"
            >
              <div>
                <span className="font-mono text-text">{f.meta.name}</span>
                <span className="text-red ml-2">{f.error}</span>
              </div>
              <button
                onClick={() => handleRemove(f.meta.id, f.meta.type)}
                className="text-text-muted hover:text-red text-xs"
              >
                Dismiss
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Loaded files */}
      {readyFiles.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold text-text-dim mb-3">
            Loaded Files ({readyFiles.length})
          </h2>
          <div className="bg-surface border border-border rounded-xl divide-y divide-border/50">
            {readyFiles.map((f) => {
              const modules =
                FILE_TYPE_MODULES[f.meta.type as FileType] || [];
              return (
                <div
                  key={f.meta.id}
                  className="flex items-center justify-between px-4 py-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-sm text-text truncate">
                        {f.meta.name}
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <Badge variant="cyan">
                          {FILE_TYPE_LABELS[f.meta.type as FileType] ||
                            f.meta.type}
                        </Badge>
                        {modules.map((m) => (
                          <Badge key={m} variant="purple">
                            {m}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 ml-4">
                    <span className="text-xs text-text-muted font-mono">
                      {f.meta.rowCount.toLocaleString()} rows
                    </span>
                    <span className="text-xs text-text-muted">
                      {fmtFileSize(f.meta.size)}
                    </span>
                    <button
                      onClick={() => handleRemove(f.meta.id, f.meta.type)}
                      className="text-text-muted hover:text-red text-xs px-2 py-1 rounded hover:bg-red-dim transition-colors"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
