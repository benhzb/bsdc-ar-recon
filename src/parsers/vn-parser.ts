/**
 * VN Tax Recon parsers — SAP (DFKKINVDOC_I / Billable Items) + BKAV eBiz
 * Ported from ONE_VN_Recon_v1.8.1.html
 */

import { LC, CG, BDG, GT } from "./vn-config";

// ─── Types ────────────────────────────────────────────────────

export interface VNSapRow {
  bl: string;
  it: string;         // Item type / charge code
  ptc: string;        // Per type code (container)
  unit: string;
  amt: number;        // VND amount
  amtRaw: number;     // Original FCY amount
  tier: string;       // T1 | T2 | T3
  grp: string;        // Charge group
  custId: string;
  bitSt: string;      // open | partial | closed | closed_like
  saDate: string;     // YYYYMMDD
  crcy: string;
  missingExch: boolean;
  arIntf: string;
  arOrig: string;
}

export interface VNBkavRow {
  bl: string;
  unit: string;
  desc: string;
  amt: number;        // Charge amount excl. VAT
  vatAmt: number;     // VAT amount
  grp: string;
  tier: string;
  invNo: string;
  invDate: string;
  invSign: string;
  invType: string;    // ORIGINAL | ADJUSTMENT | CANCELLED
  custId: string;
  multibl: boolean;
  allBls: string;
}

export type SAPFormat = "dfkk" | "bit";

// ─── Helpers ──────────────────────────────────────────────────

export function normBL(b: unknown): string {
  if (b == null) return "";
  let s = String(b).trim().toUpperCase();
  s = s.replace(/^ONEY/i, "");
  s = s.replace(/[,\s]+$/, "");
  return s;
}

function parseAmt(v: unknown): number {
  if (v == null) return 0;
  const s = String(v).replace(/,/g, "").trim();
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

function parseSADate(v: unknown): string {
  if (v == null) return "";
  // Excel serial date
  if (typeof v === "number" && v > 40000 && v < 60000) {
    const d = new Date((v - 25569) * 86400000);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}${m}${day}`;
  }
  const s = String(v).replace(/\D/g, "");
  return s.length >= 8 ? s.slice(0, 8) : "";
}

function normBitSt(raw: string): string {
  const s = raw.toLowerCase().trim();
  if (s.startsWith("o")) return "open";
  if (s.startsWith("p")) return "partial";
  if (s.startsWith("c")) return "closed";
  if (!s || s === "none" || s === "n/a" || s === "-") return "closed_like";
  return "closed_like";
}

function findCol(headers: string[], ...candidates: string[]): number {
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const c of candidates) {
    const idx = lower.findIndex((h) => h.includes(c.toLowerCase()));
    if (idx >= 0) return idx;
  }
  return -1;
}

function g(fields: string[], idx: number): string {
  return idx >= 0 ? (fields[idx] || "").trim() : "";
}

// ─── SAP Classification ──────────────────────────────────────

export function detectSAPFormat(headerLine: string): SAPFormat {
  const upper = headerLine.toUpperCase();
  if (upper.includes("BETRW") || upper.includes("INVDOCNO")) return "dfkk";
  if (upper.includes("BILLABLE ITEM TYPE") || upper.includes("BILLABLE ITEM")) return "bit";
  return "dfkk"; // default
}

export function classifySAP(text: string): VNSapRow[] {
  const lines = text.split(/\r?\n/);

  // Find header
  let headerIdx = -1;
  let fmt: SAPFormat = "dfkk";
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const upper = lines[i].toUpperCase();
    if (upper.includes("BETRW") && upper.includes("ITEMTYPE")) {
      headerIdx = i; fmt = "dfkk"; break;
    }
    if (upper.includes("BILLABLE ITEM TYPE") || (upper.includes("BILLABLE ITEM") && upper.includes("AR INTERFACE"))) {
      headerIdx = i; fmt = "bit"; break;
    }
  }
  if (headerIdx < 0) return [];

  const sep = lines[headerIdx].includes("\t") ? "\t" : ",";
  const hdr = lines[headerIdx].split(sep).map((h) => h.trim());

  // Column indices
  let iBL: number, iIT: number, iPTC: number, iCrcy: number, iAmt: number, iExch: number;
  let iCust: number, iBitSt: number, iSADate: number, iArIntf: number, iArOrig: number;

  if (fmt === "dfkk") {
    iBL = findCol(hdr, "ZZ1_BL_SRC_NO_IDI", "BL_SRC_NO", "BL Number");
    iIT = findCol(hdr, "ITEMTYPE", "Item Type");
    iPTC = findCol(hdr, "PERTYPECODE", "Per Type Code");
    iCrcy = findCol(hdr, "WAERS", "Currency");
    iAmt = findCol(hdr, "BETRW", "Amount");
    iExch = findCol(hdr, "KURSF", "Exchange Rate");
    iCust = findCol(hdr, "GPART", "Business Partner");
    iBitSt = findCol(hdr, "AUGST", "Billing Status");
    iSADate = findCol(hdr, "ZZ1_SA_DATE", "Sailing Date", "SA Date");
    iArIntf = findCol(hdr, "AR Interface", "ARINTFNO");
    iArOrig = findCol(hdr, "AR Original", "ARORIG");
  } else {
    iBL = findCol(hdr, "BL Number", "BL");
    iIT = findCol(hdr, "Billable Item Type", "Charge Code");
    iPTC = findCol(hdr, "Container Type", "Equip Type");
    iCrcy = findCol(hdr, "Currency", "BIT Curr");
    iAmt = findCol(hdr, "Billable Item Amt", "Amount");
    iExch = findCol(hdr, "VVD Exch", "Exchange Rate");
    iCust = findCol(hdr, "BP Number", "Customer");
    iBitSt = findCol(hdr, "Billable Status", "BIT Status");
    iSADate = findCol(hdr, "Sailing Date", "SA Date", "Arrival");
    iArIntf = findCol(hdr, "AR Interface Number", "AR Interface");
    iArOrig = findCol(hdr, "AR Original Interface", "AR Original");
  }

  const rows: VNSapRow[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const f = lines[i].split(sep);
    if (f.length < 3) continue;

    const bl = normBL(g(f, iBL));
    const it = g(f, iIT).toUpperCase();
    if (!bl || !it) continue;

    const crcy = g(f, iCrcy).toUpperCase();
    let rawAmt = parseAmt(g(f, iAmt));
    const exchRate = parseAmt(g(f, iExch));
    const isNonVND = crcy !== "VND" && crcy !== "";
    const missingExch = isNonVND && (exchRate === 0);

    let amt: number;
    const amtRaw = rawAmt;
    if (missingExch) {
      amt = 0;
    } else if (isNonVND && exchRate > 1) {
      amt = fmt === "dfkk" ? rawAmt * exchRate * 1000 : rawAmt * exchRate;
    } else {
      amt = rawAmt;
    }

    // Tier classification
    let tier: string, grp: string;
    if (it === "VVN" || it === "TVA") {
      tier = "T3"; grp = "VVN_TVA";
    } else if (it === "OBS") {
      tier = "T1"; grp = "OBS";
    } else if (it === "OFT" || !LC.has(it)) {
      tier = "T1"; grp = "OFT_SURCHARGE";
    } else {
      tier = "T2"; grp = CG[it] || "OTHER_LOCAL";
    }

    rows.push({
      bl, it,
      ptc: g(f, iPTC),
      unit: g(f, iPTC) || "BL",
      amt, amtRaw,
      tier, grp,
      custId: g(f, iCust),
      bitSt: normBitSt(g(f, iBitSt)),
      saDate: parseSADate(g(f, iSADate)),
      crcy,
      missingExch,
      arIntf: g(f, iArIntf),
      arOrig: g(f, iArOrig),
    });
  }

  return rows;
}

// ─── BKAV Classification ─────────────────────────────────────

const BL_PREFIX = /^(Số BL:|So BL:)\s*(ONEY)?/i;

function extractBLsFromNote(note: string): string[] {
  if (!note) return [];
  const m = note.match(/-\s*(.+)$/);
  if (!m) return [];
  return m[1]
    .split(",")
    .map((s) => normBL(s.trim()))
    .filter((s) => /^[A-Z0-9]{6,20}$/.test(s));
}

function matchBDG(desc: string): string {
  for (const [key, group] of BDG) {
    if (desc.includes(key)) return group;
  }
  return "OTHER_LOCAL";
}

export function classifyBKAV(text: string): VNBkavRow[] {
  const lines = text.split(/\r?\n/);

  // Find header
  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const upper = lines[i].toUpperCase();
    if (
      upper.includes("SOHOAON") || upper.includes("SOHOADON") ||
      upper.includes("KYHIEU") || upper.includes("NGAYTHANGNAMHD")
    ) {
      headerIdx = i; break;
    }
  }
  if (headerIdx < 0) return [];

  const sep = lines[headerIdx].includes("\t") ? "\t" : ",";
  const hdr = lines[headerIdx].split(sep).map((h) => h.trim());

  const iInvNo = findCol(hdr, "SoHoaDon", "SoHoaon");
  const iSign = findCol(hdr, "KyHieu");
  const iDate = findCol(hdr, "NgayThangNamHD", "NgayThangNam");
  const iDesc = findCol(hdr, "TenHangHoaDichVu", "TenHangHoa");
  const iUnit = findCol(hdr, "DonViTinh");
  const iAmt = findCol(hdr, "ThanhTien");
  const iVat = findCol(hdr, "TienThueGTGT", "TienThue");
  const iCust = findCol(hdr, "MaSoThue");
  const iNote = findCol(hdr, "GhiChu");

  // Group by invoice
  const invMap = new Map<string, { fields: string[][] }>();
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const f = lines[i].split(sep);
    if (f.length < 3) continue;
    const invNo = g(f, iInvNo);
    if (!invNo) continue;
    if (!invMap.has(invNo)) invMap.set(invNo, { fields: [] });
    invMap.get(invNo)!.fields.push(f);
  }

  const results: VNBkavRow[] = [];

  for (const [invNo, inv] of invMap) {
    const invRows = inv.fields;
    if (invRows.length === 0) continue;

    const invSign = g(invRows[0], iSign);
    const invDate = g(invRows[0], iDate);
    const custId = g(invRows[0], iCust);

    // Invoice type from sign
    let invType = "ORIGINAL";
    if (invSign.toUpperCase().includes("TAD")) invType = "ADJUSTMENT";
    else if (invSign.toUpperCase().includes("THH")) invType = "CANCELLED";

    // Extract BLs from first row's note
    const noteText = g(invRows[0], iNote);
    let blList = extractBLsFromNote(noteText);

    // Also scan for BL context markers in descriptions
    const contextBLs: string[] = [];
    for (const f of invRows) {
      const desc = g(f, iDesc);
      const m = desc.match(BL_PREFIX);
      if (m) {
        const remainder = desc.replace(BL_PREFIX, "").trim();
        const bls = remainder.split(/[,;\s]+/).map((s) => normBL(s)).filter((s) => s.length >= 6);
        contextBLs.push(...bls);
      }
    }
    if (contextBLs.length > 0 && blList.length === 0) {
      blList = [...new Set(contextBLs)];
    }

    const multibl = blList.length > 1;
    const allBls = blList.join(",");

    // Process charge rows with BL context tracking
    let currentBL = blList[0] || "";

    for (const f of invRows) {
      const desc = g(f, iDesc);

      // Check if this is a BL context marker row
      if (BL_PREFIX.test(desc)) {
        const remainder = desc.replace(BL_PREFIX, "").trim();
        const bls = remainder.split(/[,;\s]+/).map((s) => normBL(s)).filter((s) => s.length >= 6);
        if (bls.length > 0) currentBL = bls[0];
        continue; // Context row — skip from output
      }

      const unit = g(f, iUnit);
      const amt = parseAmt(g(f, iAmt));
      const vatAmt = parseAmt(g(f, iVat));

      // Skip non-charge rows (no unit AND no amounts)
      if (!unit && amt === 0 && vatAmt === 0) continue;

      const grp = matchBDG(desc);
      const tier = GT[grp] || "T2";

      results.push({
        bl: currentBL || normBL(desc), // fallback: try to extract BL from desc
        unit,
        desc: desc.slice(0, 80),
        amt,
        vatAmt,
        grp,
        tier,
        invNo,
        invDate,
        invSign,
        invType,
        custId,
        multibl,
        allBls,
      });
    }
  }

  return results;
}
