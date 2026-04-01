/**
 * ZFICA Billing Data parser
 * Verifies interface completeness: OPUS → JEP → ONP
 */

export interface ZficaRow {
  bitIfId: string;    // Bit IF_ID = ZZ1_IF_ID_BLH_OP1
  bitCrcy: string;    // Bit Charge currency
  bitAmt: number;     // Bit Amount
  ghqRef: string;     // GHQ reference
  ghqCrcy: string;    // GHQ doc currency
  ghqAmt: number;     // GHQ Amount
}

function pn(s: string | undefined): number {
  if (!s) return 0;
  const v = parseFloat(s.replace(/,/g, "").replace(/\s/g, ""));
  return isNaN(v) ? 0 : v;
}

export function parseZFICA(text: string): ZficaRow[] {
  const lines = text.split(/\r?\n/);

  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const upper = lines[i].toUpperCase();
    if (upper.includes("BIT IF_ID") || upper.includes("GHQ REFERENCE")) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  const hdr = lines[headerIdx].split("\t").map((h) => h.trim());
  const col = (name: string) =>
    hdr.findIndex((h) => h.toLowerCase().includes(name.toLowerCase()));

  const iBitIfId = col("Bit IF_ID");
  const iBitCrcy = col("Bit Charge currency");
  const iBitAmt = col("Bit Amount");
  const iGhqRef = col("GHQ reference");
  const iGhqCrcy = col("GHQ doc currency");
  const iGhqAmt = col("GHQ Amount");

  const rows: ZficaRow[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const f = lines[i].split("\t");
    if (f.length < 3) continue;

    const bitIfId = (f[iBitIfId] || "").trim();
    const ghqRef = (f[iGhqRef] || "").trim();
    if (!bitIfId && !ghqRef) continue;

    rows.push({
      bitIfId,
      bitCrcy: (f[iBitCrcy] || "").trim(),
      bitAmt: pn(f[iBitAmt]),
      ghqRef,
      ghqCrcy: (f[iGhqCrcy] || "").trim(),
      ghqAmt: pn(f[iGhqAmt]),
    });
  }

  return rows;
}
