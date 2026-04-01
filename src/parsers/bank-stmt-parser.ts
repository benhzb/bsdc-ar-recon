/**
 * Bank Statement parsers — ONP and JEP FEBEP exports
 *
 * ONP: Debatching OFF → single NONREF batch lines
 * JEP: Debatching ON → individual lines with bank refs
 * JEP exports both MT940 and MT942; tool filters to MT940 only.
 */

export interface BankStmtRow {
  pm: "C" | "D";       // Credit or Debit
  amt: number;          // Signed: Credit positive, Debit negative
  date: string;         // Booking/statement date
  valueDate: string;
  stmtDate: string;
  bankRef: string;      // Bank reference — matching key
  postRule: string;
  extTrans: string;     // External transaction type
  shrtKey: string;
  mrNo: string;
  docno: string;
  src: "ONP" | "JEP";
  stmtType?: string;    // MT940 | MT942 (JEP only)
}

function fa(s: string | undefined): number | null {
  if (!s) return null;
  const v = parseFloat(s.replace(/,/g, "").replace(/\s/g, ""));
  return isNaN(v) ? null : v;
}

function normDate(d: string): string {
  if (!d) return "";
  // Convert YYYY.MM.DD → DD.MM.YYYY
  const m = d.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  return d.trim();
}

function colFind(hdr: string[], ...needles: string[]): number {
  const lower = hdr.map((h) => h.toLowerCase().trim());
  for (const needle of needles) {
    const idx = lower.findIndex((h) => h.includes(needle.toLowerCase()));
    if (idx >= 0) return idx;
  }
  return -1;
}

function g(fields: string[], idx: number): string {
  return idx >= 0 ? (fields[idx] || "").trim() : "";
}

// ─── ONP Bank Statement ───────────────────────────────────────

export function parseONPStmt(text: string): BankStmtRow[] {
  const lines = text.split(/\r?\n/);

  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const upper = lines[i].toUpperCase();
    if (upper.includes("AMOUNT") && (upper.includes("+-") || upper.includes("BKPOST"))) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  const hdr = lines[headerIdx].split("\t").map((h) => h.trim());
  const pmI = colFind(hdr, "+-", "+/-");
  const amtI = colFind(hdr, "Amount");
  const dateI = colFind(hdr, "BkPost", "Value Date");
  const valI = colFind(hdr, "Value Date");
  const refI = colFind(hdr, "Bank Reference");
  const ruleI = colFind(hdr, "Post. Rule", "PostRule");
  const extI = colFind(hdr, "Ext Trans");
  const stmtI = colFind(hdr, "Stmt Date");
  const shrtI = colFind(hdr, "Shrt Key");
  const mrI = colFind(hdr, "MR No");
  const docI = colFind(hdr, "DocumentNo");

  const rows: BankStmtRow[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const f = lines[i].split("\t");
    if (f.length < 3) continue;

    const pm = g(f, pmI).toUpperCase();
    if (pm !== "C" && pm !== "D") continue;

    const rawAmt = fa(g(f, amtI));
    if (rawAmt === null) continue;

    const amt = pm === "D" ? -Math.abs(rawAmt) : Math.abs(rawAmt);

    rows.push({
      pm: pm as "C" | "D",
      amt,
      date: g(f, dateI),
      valueDate: g(f, valI),
      stmtDate: g(f, stmtI),
      bankRef: g(f, refI),
      postRule: g(f, ruleI),
      extTrans: g(f, extI),
      shrtKey: g(f, shrtI),
      mrNo: g(f, mrI),
      docno: g(f, docI),
      src: "ONP",
    });
  }

  return rows;
}

// ─── JEP Bank Statement ──────────────────────────────────────

export function parseJEPStmt(text: string): BankStmtRow[] {
  const lines = text.split(/\r?\n/);

  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const upper = lines[i].toUpperCase();
    if (upper.includes("ADJ.AMT") || (upper.includes("HOUSE BANK") && upper.includes("STATUS"))) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  const hdr = lines[headerIdx].split("\t").map((h) => h.trim());
  const adjI = colFind(hdr, "Adj.Amt");
  const dcI = colFind(hdr, "Debit/Credit Key", "D/C");
  const dateI = colFind(hdr, "Statement Date", "Value Date");
  const valI = colFind(hdr, "Value Date");
  const postDI = colFind(hdr, "Posting Date");
  const refI = colFind(hdr, "Bank Reference");
  const ruleI = colFind(hdr, "Posting Rule");
  const extI = colFind(hdr, "External Transaction");
  const statI = colFind(hdr, "Status");
  const docI = colFind(hdr, "Document Number");
  const shrtI = colFind(hdr, "Short Key");
  const mrI = colFind(hdr, "Memo Record Number");
  const typeI = colFind(hdr, "Type");

  // Collect all rows, then filter MT940/MT942
  const allRows: (BankStmtRow & { stmtType: string })[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const f = lines[i].split("\t");
    if (f.length < 3) continue;

    const rawAmt = fa(g(f, adjI));
    if (rawAmt === null || rawAmt === 0) continue;

    const dcRaw = g(f, dcI);
    const pm: "C" | "D" = dcRaw === "S" ? "D" : "C";
    const amt = pm === "D" ? -Math.abs(rawAmt) : Math.abs(rawAmt);

    const stmtType = g(f, typeI);

    allRows.push({
      pm,
      amt,
      stmtType,
      date: normDate(g(f, dateI)),
      valueDate: normDate(g(f, valI)),
      stmtDate: "",
      bankRef: g(f, refI),
      postRule: g(f, ruleI),
      extTrans: g(f, extI),
      shrtKey: g(f, shrtI),
      mrNo: g(f, mrI),
      docno: g(f, docI),
      src: "JEP",
    });
  }

  // MT940/MT942 filter: if MT940 exists, discard MT942
  const hasMT940 = allRows.some((r) => r.stmtType === "MT940");
  const hasMT942 = allRows.some((r) => r.stmtType === "MT942");

  if (hasMT940 && hasMT942) {
    return allRows.filter((r) => r.stmtType !== "MT942");
  }

  return allRows;
}
