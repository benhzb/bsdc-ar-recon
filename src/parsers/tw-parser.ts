/**
 * TW Tax Recon parsers — User file + SAP file
 * Ported from Python taxrecon_v14h/app/parser.py
 *
 * User file: BL Number, Issued Date, Total Tax Amount, Charge Codes
 * SAP file:  SAP System ID (ONP/JEP), BL Number, Pay Office,
 *            Main Trans, Subtrans, Amount, Posting Date, etc.
 */

import * as XLSX from "xlsx";

// ─── Types ────────────────────────────────────────────────────

export interface TWUserRecord {
  bl_number: string;
  issued_date: string;
  period: string;
  total_tax_amount: number;
  charge_codes: string;
  sheet: string;
}

export interface TWSAPRecord {
  sap_system_id: string;   // "ONP" | "JEP"
  pay_office: string;
  bl_number: string;
  booking_number: string;
  main_trans: string;
  subtrans: string;
  amount: number;
  posting_date: string;
  gl_posting_date: string;
  period: string;
  clearing_status: string;
  glmig: string;
  doc_type: string;
  doc_number: string;
  currency: string;
}

// ─── Helpers ──────────────────────────────────────────────────

function norm(s: string): string {
  return s.replace(/[\s\-_/]/g, "").toLowerCase();
}

function findCol(cols: string[], candidates: string[]): string | null {
  const normed = new Map(cols.map((c) => [norm(c), c]));
  for (const cand of candidates) {
    const hit = normed.get(norm(cand));
    if (hit) return hit;
  }
  return null;
}

function findBestBL(cols: string[], rows: Record<string, unknown>[]): string | null {
  const candidates = [
    "product_ref", "BL Number", "BL No", "BL", "bl_customer_code",
    "Reference Key 3", "Reference", "BL_Number", "BLNO",
    "bl_number", "Invoice Number", "Payment Reference",
  ];
  let best: string | null = null;
  let bestNulls = Infinity;
  for (const cand of candidates) {
    const col = findCol(cols, [cand]);
    if (col) {
      const nulls = rows.filter((r) => !r[col] || String(r[col]).trim() === "").length;
      if (nulls < bestNulls) {
        best = col;
        bestNulls = nulls;
      }
    }
  }
  return best;
}

function parseAmount(v: unknown): number {
  if (v == null) return 0;
  let s = String(v).trim().replace(/,/g, "");
  let neg = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    neg = true;
    s = s.slice(1, -1);
  }
  const r = parseFloat(s);
  if (isNaN(r)) return 0;
  return neg ? -r : r;
}

function parseDate(v: unknown): string {
  if (v == null) return "";
  const s = String(v).trim();
  if (!s || s.toLowerCase() === "nan" || s.toLowerCase() === "none") return "";

  // If it's a number (Excel serial date)
  if (typeof v === "number") {
    try {
      const d = XLSX.SSF.parse_date_code(v);
      return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
    } catch {
      return "";
    }
  }

  // Try common date formats
  const dateStr = s.slice(0, 10);

  // YYYY-MM-DD
  const m1 = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m1) return dateStr;

  // DD/MM/YYYY
  const m2 = dateStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m2) return `${m2[3]}-${m2[2]}-${m2[1]}`;

  // MM/DD/YYYY
  const m3 = dateStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m3 && parseInt(m3[1]) <= 12) return `${m3[3]}-${m3[1]}-${m3[2]}`;

  // YYYYMMDD
  const m4 = dateStr.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m4) return `${m4[1]}-${m4[2]}-${m4[3]}`;

  return "";
}

function toPeriod(d: string): string {
  if (!d) return "";
  const m = d.match(/^(\d{4})-(\d{2})/);
  if (!m) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const mon = parseInt(m[2]) - 1;
  const yr = m[1].slice(2);
  return `${months[mon]}'${yr}`;
}

function bestDate(row: Record<string, unknown>, ...cols: (string | null)[]): string {
  for (const col of cols) {
    if (col && row[col] != null) {
      const d = parseDate(row[col]);
      if (d) return d;
    }
  }
  return "";
}

// ─── Sheet → rows helper ─────────────────────────────────────

function sheetToRows(wb: XLSX.WorkBook, sheetName: string): Record<string, unknown>[] {
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];
  return XLSX.utils.sheet_to_json(ws, { defval: "" });
}

// ─── User file parser ────────────────────────────────────────

export function parseTWUserFile(buf: ArrayBuffer): { records: TWUserRecord[]; info: { total_rows: number; sheets_used: string[] } } {
  const wb = XLSX.read(buf, { type: "array" });
  const records: TWUserRecord[] = [];
  const sheetsUsed: string[] = [];
  const skipSheets = new Set(["COVER", "SUMMARY", "INSTRUCTIONS", "README", "INFO", "PIVOT"]);

  for (const sheetName of wb.SheetNames) {
    if (skipSheets.has(sheetName.trim().toUpperCase())) continue;

    const rows = sheetToRows(wb, sheetName);
    if (rows.length === 0) continue;

    const cols = Object.keys(rows[0]);
    if (cols.length < 2) continue;

    const colBL = findBestBL(cols, rows);
    const colDt = findCol(cols, ["Issued Date", "Issue Date", "issued_date", "Invoice Date", "Date", "Posting Date", "Document Date"]);
    const colAmt = findCol(cols, [
      "total_tax_amount", "Total Tax Amount", "Tax Amount",
      "total_local_amount", "Total Local Amount", "Amount",
      "total_amount", "Total Amount", "VAT Amount", "Total",
    ]);
    const colCC = findCol(cols, ["charge_codes", "Charge Codes", "ChargeCodes", "Charges", "charge code"]);

    if (!colBL || !colAmt) continue;

    let sheetCount = 0;
    for (const row of rows) {
      let bl = String(row[colBL] ?? "").trim();
      if (!bl || bl.toLowerCase() === "nan" || bl.toLowerCase() === "none") continue;
      if (["bl number", "bl no", "bl", "reference"].includes(bl.toLowerCase())) continue;

      const d = colDt ? parseDate(row[colDt]) : "";
      const amt = parseAmount(row[colAmt]);

      let cc = "";
      if (colCC) {
        const ccRaw = String(row[colCC] ?? "").trim();
        if (ccRaw && ccRaw.toLowerCase() !== "nan") cc = ccRaw;
      }

      records.push({
        bl_number: bl,
        issued_date: d,
        period: toPeriod(d),
        total_tax_amount: amt,
        charge_codes: cc,
        sheet: sheetName,
      });
      sheetCount++;
    }

    if (sheetCount > 0) sheetsUsed.push(sheetName);
  }

  // Deduplicate: same BL + amount across multiple sheets = keep first only
  const seen = new Set<string>();
  const deduped: TWUserRecord[] = [];
  for (const r of records) {
    const key = `${r.bl_number}|${r.total_tax_amount}|${r.charge_codes}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(r);
    }
  }

  return { records: deduped, info: { total_rows: deduped.length, sheets_used: sheetsUsed } };
}

// ─── SAP file parser ─────────────────────────────────────────

export function parseTWSAPFile(buf: ArrayBuffer): { records: TWSAPRecord[]; info: { total_rows: number; onp_rows: number; jep_rows: number } } {
  const wb = XLSX.read(buf, { type: "array" });

  // Find best sheet (prefer "NEW")
  let sheetName = wb.SheetNames[0];
  for (const s of wb.SheetNames) {
    if (s.trim().toUpperCase() === "NEW") { sheetName = s; break; }
  }

  const rows = sheetToRows(wb, sheetName);
  if (rows.length === 0) return { records: [], info: { total_rows: 0, onp_rows: 0, jep_rows: 0 } };

  const cols = Object.keys(rows[0]);

  const colSys = findCol(cols, ["SAP System ID", "System ID", "System", "SYSID", "SAPSystem"]);
  const colBL = findCol(cols, ["BL Number", "BL", "Reference Key 3", "BL_Number", "BLNO", "product_ref"]);
  const colBN = findCol(cols, ["Booking number", "Booking Number", "BookingNumber", "Booking No", "BookingNo"]);
  const colPay = findCol(cols, ["Pay Office", "Contract Number", "PayOffice"]);
  const colMT = findCol(cols, ["Main Transactions", "Main Transaction", "Main Trans", "HVORG", "MainTrans"]);
  const colST = findCol(cols, ["Subtransactions", "Subtransaction", "Sub Transaction", "TVORG", "Subtrans"]);
  const colAmt = findCol(cols, ["Amount", "WRBTR", "BETRW", "Tax Amount", "total_local_amount"]);
  const colPD = findCol(cols, ["Posting Date", "BUDAT", "PostingDate"]);
  const colDD = findCol(cols, ["Document Date", "BLDAT", "DocDate"]);
  const colED = findCol(cols, ["Entry Date", "CPUDT", "EntryDate"]);
  const colCS = findCol(cols, ["Clearing Status", "AUGST", "ClearingStatus"]);
  const colGM = findCol(cols, ["GL/MIG", "GLMIG", "GL MIG"]);
  const colDT = findCol(cols, ["Document Type", "BLART", "DocType"]);
  const colDN = findCol(cols, ["Document Number", "BELNR", "OPBEL", "DocNumber"]);
  const colCur = findCol(cols, ["Currency", "WAERS", "Ccy"]);
  const colGLPD = findCol(cols, ["Posting Date.1"]);

  const records: TWSAPRecord[] = [];

  for (const row of rows) {
    const sysId = colSys ? String(row[colSys] ?? "").trim().toUpperCase() : "";
    const bl = colBL ? String(row[colBL] ?? "").trim() : "";
    if (!sysId || !bl || sysId === "NAN" || bl === "NAN") continue;

    const d = bestDate(row, colPD, colDD, colED);
    const glPd = colGLPD ? parseDate(row[colGLPD]) : "";

    let mt = colMT ? String(row[colMT] ?? "").trim().toUpperCase() : "";
    if (mt === "NAN" || mt === "NONE") mt = "";
    let st = colST ? String(row[colST] ?? "").trim().toUpperCase() : "";
    if (st === "NAN" || st === "NONE") st = "";

    let bn = colBN ? String(row[colBN] ?? "").trim() : "";
    if (["nan", "NaN", "None", "none", "NAN", ""].includes(bn)) bn = "";

    records.push({
      sap_system_id: sysId,
      pay_office: colPay ? String(row[colPay] ?? "").trim() : "",
      bl_number: bl,
      booking_number: bn,
      main_trans: mt,
      subtrans: st,
      amount: colAmt ? parseAmount(row[colAmt]) : 0,
      posting_date: d,
      gl_posting_date: glPd,
      period: toPeriod(d),
      clearing_status: colCS ? String(row[colCS] ?? "").trim() : "",
      glmig: colGM ? String(row[colGM] ?? "").trim().toUpperCase() : "",
      doc_type: colDT ? String(row[colDT] ?? "").trim() : "",
      doc_number: colDN ? String(row[colDN] ?? "").trim() : "",
      currency: colCur ? String(row[colCur] ?? "").trim() : "",
    });
  }

  return {
    records,
    info: {
      total_rows: records.length,
      onp_rows: records.filter((r) => r.sap_system_id === "ONP").length,
      jep_rows: records.filter((r) => r.sap_system_id === "JEP").length,
    },
  };
}
