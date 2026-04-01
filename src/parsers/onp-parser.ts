/**
 * ONP (BIT / SAP BRIM) parser — DFKKOP_OPEN and DFKKOP_CLOSED
 *
 * Input:  Tab-delimited text exported from SAP DFKKOP
 * Header: Line containing "ZZ1_PAYOFFICE_OP1"
 * Output: Normalized OnpRow[]
 *
 * Handles two export formats:
 *   - Old: leading \t on both header and data (aligned)
 *   - New: no leading \t on header, but data has it (auto-realign)
 */

export interface OnpRow {
  ba: string;             // GSBER = Business area
  blSrcNo: string;        // ZZ1_BL_SRC_NO_OP1 (join key to JEP Ref. Key 3)
  ifId: string;           // ZZ1_IF_ID_BLH_OP1 (Interface ID)
  betrh: number;          // USD amount (VVD rate)
  betrw: number;          // Transaction currency amount
  chargeAmt: number;      // ZZ1_CHARGE_AMOUNT_OP1 (zeroed if billable)
  rawCharge: number;      // Original charge before billable filter
  chargeCrcy: string;     // ZZ1_CHARGE_AMOUNT_OP1C
  waers: string;          // WAERS — document currency
  opbel: string;          // Item number
  xblnr: string;          // External reference
  opupz: string;          // Processing flag
  gpart: string;          // Partner
  budat: string;          // Document date DD.MM.YYYY
  bldat: string;          // Billing date
  hvorg: string;          // Originating org
  tvorg: string;          // Receiving org
  kursf: string;          // Exchange rate
  augbl: string;          // Clearing document
  billable: boolean;      // OPUPZ set or BETRW=0 with charge
  src: "open" | "closed";
}

function pn(s: string | undefined): number {
  if (!s) return 0;
  const v = parseFloat(s.replace(/,/g, "").replace(/\s/g, ""));
  return isNaN(v) ? 0 : v;
}

export function parseONP(text: string, src: "open" | "closed"): OnpRow[] {
  const lines = text.split(/\r?\n/);

  // Find header line
  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    if (lines[i].toUpperCase().includes("ZZ1_PAYOFFICE_OP1")) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  let hdr = lines[headerIdx].split("\t").map((h) => h.trim());

  // Auto-detect misalignment: data row has one more field than header
  if (headerIdx + 1 < lines.length) {
    const sampleFields = lines[headerIdx + 1].split("\t");
    if (sampleFields.length === hdr.length + 1) {
      hdr = ["", ...hdr];
    }
  }

  // Build column index
  const col = (name: string) => hdr.findIndex((h) => h === name);
  const iBA = col("GSBER");
  const iBL = col("ZZ1_BL_SRC_NO_OP1");
  const iIfId = col("ZZ1_IF_ID_BLH_OP1");
  const iBETRH = col("BETRH");
  const iBETRW = col("BETRW");
  const iCharge = col("ZZ1_CHARGE_AMOUNT_OP1");
  const iChargeCcy = col("ZZ1_CHARGE_AMOUNT_OP1C");
  const iWAERS = col("WAERS");
  const iOPBEL = col("OPBEL");
  const iXBLNR = col("XBLNR");
  const iOPUPZ = col("OPUPZ");
  const iGPART = col("GPART");
  const iBUDAT = col("BUDAT");
  const iBLDAT = col("BLDAT");
  const iHVORG = col("HVORG");
  const iTVORG = col("TVORG");
  const iKURSF = col("KURSF");
  const iAUGBL = col("AUGBL");
  const iSTAKZ = col("STAKZ");

  const rows: OnpRow[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const fields = lines[i].split("\t");
    if (fields.length < 4) continue;

    // STAKZ filter: skip if 1-3 uppercase letters (block flag)
    const stakz = (fields[iSTAKZ] || "").trim();
    if (stakz && /^[A-Z]{1,3}$/.test(stakz)) continue;

    const betrw = pn(fields[iBETRW]);
    const opupz = (fields[iOPUPZ] || "").trim();
    const rawCharge = pn(fields[iCharge]);

    // Billable: OPUPZ set, or BETRW=0 with non-zero raw charge
    const billable = !!(opupz || (betrw === 0 && rawCharge !== 0));

    // Zero charge for billable items
    let ch = rawCharge;
    if (betrw === 0 || opupz) ch = 0;

    const ba = (fields[iBA] || "").trim();
    if (!ba && !(fields[iBL] || "").trim()) continue;

    rows.push({
      ba,
      blSrcNo: (fields[iBL] || "").trim(),
      ifId: (fields[iIfId] || "").trim(),
      betrh: pn(fields[iBETRH]),
      betrw,
      chargeAmt: ch,
      rawCharge,
      chargeCrcy: (fields[iChargeCcy] || "").trim(),
      waers: (fields[iWAERS] || "").trim(),
      opbel: (fields[iOPBEL] || "").trim(),
      xblnr: (fields[iXBLNR] || "").trim(),
      opupz,
      gpart: (fields[iGPART] || "").trim(),
      budat: (fields[iBUDAT] || "").trim(),
      bldat: (fields[iBLDAT] || "").trim(),
      hvorg: (fields[iHVORG] || "").trim(),
      tvorg: (fields[iTVORG] || "").trim(),
      kursf: (fields[iKURSF] || "").trim(),
      augbl: (fields[iAUGBL] || "").trim(),
      billable,
      src,
    });
  }

  return rows;
}
