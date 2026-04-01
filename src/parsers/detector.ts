import type { FileType } from "@/lib/constants";

/**
 * Detect file type from filename + first few lines of content (header row).
 * Returns a FileType that determines which store and parser to use.
 */
export function detectFileType(
  filename: string,
  headerLine: string
): FileType {
  const fn = filename.replace(/[_\s]+/g, "_").toUpperCase();
  const hdr = headerLine.toUpperCase();

  // --- BKAV eBiz (Vietnamese invoice export) ---
  if (
    hdr.includes("SOHOAON") ||
    hdr.includes("SOHOADON") ||
    hdr.includes("KYHIEU") ||
    hdr.includes("NGAYTHANGNAMHD")
  ) {
    return "bkav";
  }

  // --- DFKKINVDOC_I ---
  if (hdr.includes("BETRW") && hdr.includes("INVDOCNO") && hdr.includes("ITEMTYPE")) {
    return "dfkk_inv";
  }

  // --- Billable Items (OPUS) ---
  if (
    hdr.includes("BILLABLE ITEM TYPE") ||
    (hdr.includes("BILLABLE ITEM") && hdr.includes("AR INTERFACE"))
  ) {
    return "billable_items";
  }

  // --- ONP DFKKOP files ---
  if (hdr.includes("ZZ1_PAYOFFICE_OP1") || hdr.includes("OPBEL")) {
    // Distinguish open vs closed by filename
    if (fn.includes("CLOS") || fn.includes("CLOSED")) return "onp_closed";
    return "onp_open";
  }

  // --- JEP BSID / BSAD ---
  if (hdr.includes("CONTRACT") && hdr.includes("CRCY")) {
    if (fn.includes("BSAD")) return "jep_cleared";
    if (fn.includes("BSID")) return "jep_open";
    // Fallback: try filename patterns
    return fn.includes("CLEAR") ? "jep_cleared" : "jep_open";
  }

  // --- GHQ vs BRIM comparison (ZFICA_OPENDATA_GHQ) ---
  if (
    (hdr.includes("BIT PAY OFFICE") || hdr.includes("BIT_PAY")) &&
    (hdr.includes("GHQ PAY OFFICE") || hdr.includes("GHQ_PAY"))
  ) {
    return "ghq_brim";
  }

  // --- ZFICA Billing ---
  if (fn.includes("ZFICA_BILL") || (hdr.includes("BIT IF_ID") && hdr.includes("BIT BL"))) {
    return "zfica_billing";
  }

  // --- GL exports (FAGLL03H) ---
  if (
    hdr.includes("G/L ACCT") ||
    hdr.includes("GL ACCT") ||
    (hdr.includes("HOUSE BANK") && hdr.includes("DOCUMENTNO"))
  ) {
    if (fn.includes("ONP") || fn.includes("BRIM")) return "gl_onp";
    if (fn.includes("JEP") || fn.includes("GHQ")) return "gl_jep";
    // Fallback by column hints
    if (hdr.includes("ASSIGNMENT") && !hdr.includes("REFERENCE KEY 3"))
      return "gl_onp";
    if (hdr.includes("REFERENCE KEY 3")) return "gl_jep";
    return "gl_onp"; // Default
  }

  // --- Bank statement ---
  if (
    fn.includes("BANK") ||
    fn.includes("STMT") ||
    fn.includes("STATEMENT") ||
    (hdr.includes("VALUE DATE") && hdr.includes("AMOUNT"))
  ) {
    return "bank_stmt";
  }

  // --- Filename-only fallbacks ---
  if (fn.includes("BSID")) return "jep_open";
  if (fn.includes("BSAD")) return "jep_cleared";
  if (fn.includes("DFKKOP") && fn.includes("OPEN")) return "onp_open";
  if (fn.includes("DFKKOP") && fn.includes("CLOS")) return "onp_closed";
  if (fn.includes("GHQ") && fn.includes("BRIM")) return "ghq_brim";

  return "unknown";
}

/**
 * Read the first non-empty line that looks like a header from raw text.
 */
export function extractHeaderLine(text: string): string {
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    // Skip empty lines and common date header lines
    if (!trimmed) continue;
    if (/^\d{2}[./]\d{2}[./]\d{4}/.test(trimmed)) continue;
    if (/^\d{4}[./]\d{2}[./]\d{2}/.test(trimmed)) continue;
    // Must have at least 2 tab-separated fields or commas to be a header
    if (trimmed.includes("\t") || trimmed.split(",").length > 3) {
      return trimmed;
    }
  }
  return lines[0] || "";
}
