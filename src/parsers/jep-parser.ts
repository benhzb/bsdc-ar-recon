/**
 * JEP (GHQ / SAP FI) parser — BSID (open) and BSAD (cleared)
 *
 * Input:  Tab-delimited text exported from SAP transaction TPEBB
 * Header: Line containing both "Contract" and "Crcy"
 * Output: Normalized JepRow[]
 */

export interface JepRow {
  ba: string;           // Business area — Contract first 4 chars
  contract: string;     // Full contract number
  customer: string;
  refKey3: string;      // Ref. Key 3 = BL Source Number (join key to ONP)
  crcy: string;         // Charge currency
  dc: string;           // D/C: 'S'=Debit, 'H'=Credit
  amount: number;       // Charge currency amount (signed)
  amtLC: number;        // Amount LC = USD (signed)
  docNo: string;
  pstngDate: string;
  docDate: string;      // YYYY.MM.DD
  reference: string;    // Full reference (first 13 chars = Interface ID)
  type: string;         // Document type: H1, U1, etc.
  src: "open" | "closed";
}

function pn(s: string | undefined): number {
  if (!s) return 0;
  const v = parseFloat(s.replace(/,/g, "").replace(/\s/g, ""));
  return isNaN(v) ? 0 : v;
}

export function parseJEP(text: string, src: "open" | "closed"): JepRow[] {
  const lines = text.split(/\r?\n/);

  // Find header line
  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const upper = lines[i].toUpperCase();
    if (upper.includes("CONTRACT") && upper.includes("CRCY")) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  const hdr = lines[headerIdx].split("\t").map((h) => h.trim());

  // Build column index
  const col = (name: string) => hdr.findIndex((h) => h === name);
  const iContract = col("Contract");
  const iCustomer = col("Customer");
  const iRefKey3 = col("Ref. Key 3");
  const iCrcy = col("Crcy");
  const iDC = col("D/C");
  const iAmtLC = col("Amount LC");
  const iAmount = col("Amount");
  const iDocNo = col("DocumentNo");
  const iPstng = col("Pstng Date");
  const iDocDate = col("Doc. Date");
  const iRef = col("Reference");
  const iType = col("Type");

  const rows: JepRow[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const fields = lines[i].split("\t");
    if (fields.length < 4) continue;

    const contract = (fields[iContract] || "").trim();
    if (!contract) continue;

    const dc = (fields[iDC] || "").trim();
    const sign = dc === "H" ? -1 : 1;

    rows.push({
      ba: contract.substring(0, 4),
      contract,
      customer: (fields[iCustomer] || "").trim(),
      refKey3: (fields[iRefKey3] || "").trim(),
      crcy: (fields[iCrcy] || "").trim(),
      dc,
      amount: pn(fields[iAmount]) * sign,
      amtLC: pn(fields[iAmtLC]) * sign,
      docNo: (fields[iDocNo] || "").trim(),
      pstngDate: (fields[iPstng] || "").trim(),
      docDate: (fields[iDocDate] || "").trim(),
      reference: (fields[iRef] || "").trim(),
      type: (fields[iType] || "").trim(),
      src,
    });
  }

  return rows;
}
