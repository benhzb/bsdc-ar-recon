/**
 * GHQ Comparison parser — ZFICA_OPENDATA_GHQ output
 * Compares BIT (ONP) open items vs GHQ (JEP) open items at BL level.
 */

export interface GhqRow {
  bitPO: string;     // Bit pay office
  bitBL: string;     // Bit BL
  bitAmt: number;    // Bit Amount (USD, VVD rate)
  bitAmt2: number;   // BIT_AMOUNT 2
  bitAmt3: number;   // BIT_AMOUNT 3
  invAmt: number;    // Invoiced amt
  bitCrcy: string;   // Bit Currency
  ghqPO: string;     // GHQ pay office
  ghqBL: string;     // GHQ BL
  ghqAmt: number;    // GHQ Amount (USD, M rate)
  ghqCrcy: string;   // GHQ Currency
  diffAmt: number;   // Difference Amount
  hasBIT: boolean;
  hasGHQ: boolean;
}

function pn(s: string | undefined): number {
  if (!s) return 0;
  const v = parseFloat(s.replace(/,/g, "").replace(/\s/g, ""));
  return isNaN(v) ? 0 : v;
}

export function parseGHQ(text: string): GhqRow[] {
  const lines = text.split(/\r?\n/);

  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const upper = lines[i].toUpperCase();
    if (upper.includes("BIT PAY OFFICE") || upper.includes("BIT_PAY")) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  const hdr = lines[headerIdx].split("\t").map((h) => h.trim());
  const col = (name: string) =>
    hdr.findIndex((h) => h.toLowerCase().includes(name.toLowerCase()));

  const iBitPO = col("Bit pay office");
  const iBitBL = col("Bit BL");
  const iBitAmt = col("Bit Amount");
  const iBitAmt2 = col("BIT_AMOUNT 2");
  const iBitAmt3 = col("BIT_AMOUNT 3");
  const iInvAmt = col("invoiced amt");
  const iBitCrcy = col("Bit Currency");
  const iGhqPO = col("GHQ pay office");
  const iGhqBL = col("GHQ BL");
  const iGhqAmt = col("GHQ Amount");
  const iGhqCrcy = col("GHQ Currency");
  const iDiff = col("Difference Amount");

  const rows: GhqRow[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const f = lines[i].split("\t");
    if (f.length < 3) continue;

    const bitPO = (f[iBitPO] || "").trim();
    const ghqPO = (f[iGhqPO] || "").trim();
    if (!bitPO && !ghqPO) continue;

    rows.push({
      bitPO,
      bitBL: (f[iBitBL] || "").trim(),
      bitAmt: pn(f[iBitAmt]),
      bitAmt2: pn(f[iBitAmt2]),
      bitAmt3: pn(f[iBitAmt3]),
      invAmt: pn(f[iInvAmt]),
      bitCrcy: (f[iBitCrcy] || "").trim(),
      ghqPO,
      ghqBL: (f[iGhqBL] || "").trim(),
      ghqAmt: pn(f[iGhqAmt]),
      ghqCrcy: (f[iGhqCrcy] || "").trim(),
      diffAmt: pn(f[iDiff]),
      hasBIT: !!bitPO.trim(),
      hasGHQ: !!ghqPO.trim(),
    });
  }

  return rows;
}
