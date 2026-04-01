/**
 * AR Reconciliation Engine
 * GHQ (JEP / SAP FI) vs BRIM (ONP / SAP BRIM)
 *
 * Ported from BSDC_AR_Recon_Report.html
 */

import type { JepRow } from "@/parsers/jep-parser";
import type { OnpRow } from "@/parsers/onp-parser";
import type { GhqRow } from "@/parsers/ghq-parser";
import type { ZficaRow } from "@/parsers/zfica-parser";

// ─── Types ────────────────────────────────────────────────────

export type BaseMode = "brim-open" | "brim-all" | "ghq-open" | "ghq-all";

export interface BalRow {
  ba: string;
  crcy: string;
  jC: number; jU: number; jN: number;  // JEP charge, USD, count
  oC: number; oU: number; oN: number;  // ONP charge, USD, count
  dC: number; dU: number;              // Diff
  status: "Match" | "FX Diff" | "Break";
}

export interface BLRow {
  bl: string;
  ba: string;
  crcy: string;
  jC: number | null; jU: number | null; jN: number;
  oC: number | null; oU: number | null; oN: number;
  dC: number | null; dU: number | null;
  hasJ: boolean;
  hasO: boolean;
  jItems: JepRow[];
  oItems: OnpRow[];
  jepSrc: "open" | "closed" | "mixed" | null;
  status: string;
}

export interface GhqReconRow extends GhqRow {
  status: string;
}

export interface ZficaReconRow extends ZficaRow {
  inJEP: boolean;
  inONP: boolean;
  status: string;
}

export interface ARReconResult {
  bal: BalRow[];
  openBL: BLRow[];
  closedBL: BLRow[];
  ghq: GhqReconRow[];
  zfica: ZficaReconRow[];
  summary: ARSummary;
  allDocTypes: string[];
}

export interface ARSummary {
  balMatched: number;
  balBreaks: number;
  balFxDiff: number;
  openBLCount: number;
  closedBLCount: number;
  baseOnlyCount: number;
  otherOnlyCount: number;
  netChargeDiff: number;
  netUsdDiff: number;
  topBreaks: BalRow[];
}

// ─── Aggregation helpers ──────────────────────────────────────

interface AggBACcy {
  ba: string;
  crcy: string;
  charge: number;
  usd: number;
  cnt: number;
}

interface AggBL {
  bl: string;
  ba: string;
  crcy: string;
  charge: number;
  usd: number;
  cnt: number;
  items: (JepRow | OnpRow)[];
  jepSrc?: "open" | "closed" | "mixed";
}

function aggJEP_BACcy(rows: JepRow[]): Map<string, AggBACcy> {
  const m = new Map<string, AggBACcy>();
  for (const r of rows) {
    const key = `${r.ba}|${r.crcy}`;
    const e = m.get(key);
    if (e) {
      e.charge += r.amount;
      e.usd += r.amtLC;
      e.cnt++;
    } else {
      m.set(key, { ba: r.ba, crcy: r.crcy, charge: r.amount, usd: r.amtLC, cnt: 1 });
    }
  }
  return m;
}

function aggJEP_BL(rows: JepRow[]): Map<string, AggBL> {
  const m = new Map<string, AggBL>();
  for (const r of rows) {
    const key = r.refKey3;
    const e = m.get(key);
    if (e) {
      e.charge += r.amount;
      e.usd += r.amtLC;
      e.cnt++;
      (e.items as JepRow[]).push(r);
      if (e.jepSrc !== r.src) e.jepSrc = "mixed";
    } else {
      m.set(key, {
        bl: key,
        ba: r.ba,
        crcy: r.crcy,
        charge: r.amount,
        usd: r.amtLC,
        cnt: 1,
        items: [r],
        jepSrc: r.src,
      });
    }
  }
  return m;
}

function aggONP_BACcy(rows: OnpRow[]): Map<string, AggBACcy> {
  const m = new Map<string, AggBACcy>();
  for (const r of rows) {
    const crcy = r.chargeCrcy || r.waers;
    const key = `${r.ba}|${crcy}`;
    const e = m.get(key);
    if (e) {
      e.charge += r.chargeAmt;
      e.usd += r.betrh;
      e.cnt++;
    } else {
      m.set(key, { ba: r.ba, crcy, charge: r.chargeAmt, usd: r.betrh, cnt: 1 });
    }
  }
  return m;
}

function aggONP_BL(rows: OnpRow[]): Map<string, AggBL> {
  const m = new Map<string, AggBL>();
  for (const r of rows) {
    const key = r.blSrcNo;
    const e = m.get(key);
    if (e) {
      e.charge += r.chargeAmt;
      e.usd += r.betrh;
      e.cnt++;
      (e.items as OnpRow[]).push(r);
    } else {
      m.set(key, {
        bl: key,
        ba: r.ba,
        crcy: r.chargeCrcy || r.waers,
        charge: r.chargeAmt,
        usd: r.betrh,
        cnt: 1,
        items: [r],
      });
    }
  }
  return m;
}

// ─── Scoped aggregation ───────────────────────────────────────

interface ScopedData {
  bal_jep: JepRow[];
  bal_onp: OnpRow[];
  openBL_jep: JepRow[];
  openBL_onp: OnpRow[];
  clsdBL_jep: JepRow[];
  clsdBL_onp: OnpRow[];
}

function scopedAgg(
  jepO: JepRow[],
  jepC: JepRow[],
  onpO: OnpRow[],
  onpC: OnpRow[],
  base: BaseMode
): ScopedData {
  const isBrim = base.startsWith("brim");
  const jepAll = [...jepO, ...jepC];
  const onpAll = [...onpO, ...onpC];

  if (isBrim) {
    // ONP as base
    const onpBase = base === "brim-open" ? onpO : onpAll;

    // Build ONP currency-BL keys for cross-currency scoping
    const onpCcyBLKeys = new Set<string>();
    for (const r of onpBase) {
      onpCcyBLKeys.add(`${r.ba}|${r.chargeCrcy || r.waers}|${r.blSrcNo}`);
    }

    // Filter JEP to matching ONP keys
    const bal_jep = jepAll.filter((r) =>
      onpCcyBLKeys.has(`${r.ba}|${r.crcy}|${r.refKey3}`)
    );

    // Open BL tab: ONP open vs all JEP for those BLs
    const onpOpenBLs = new Set(onpO.map((r) => r.blSrcNo));
    const openBL_jep = jepAll.filter((r) => onpOpenBLs.has(r.refKey3));

    // Closed BL tab: ONP closed vs all JEP for those BLs
    const onpClosedBLs = new Set(onpC.map((r) => r.blSrcNo));
    const clsdBL_jep = jepAll.filter((r) => onpClosedBLs.has(r.refKey3));

    return {
      bal_jep,
      bal_onp: onpBase,
      openBL_jep,
      openBL_onp: onpO,
      clsdBL_jep,
      clsdBL_onp: onpC,
    };
  } else {
    // JEP as base
    const jepBase = base === "ghq-open" ? jepO : jepAll;

    // Build JEP currency-BL keys
    const jepCcyBLKeys = new Set<string>();
    for (const r of jepBase) {
      jepCcyBLKeys.add(`${r.ba}|${r.crcy}|${r.refKey3}`);
    }

    // Filter ONP to matching JEP keys
    const bal_onp = onpAll.filter((r) =>
      jepCcyBLKeys.has(`${r.ba}|${r.chargeCrcy || r.waers}|${r.blSrcNo}`)
    );

    // Open BL tab: ONP open vs JEP for those BLs
    const onpOpenBLs = new Set(onpO.map((r) => r.blSrcNo));
    const openBL_jep = jepAll.filter((r) => onpOpenBLs.has(r.refKey3));

    // Closed BL tab: ONP closed vs JEP for those BLs
    const onpClosedBLs = new Set(onpC.map((r) => r.blSrcNo));
    const clsdBL_jep = jepAll.filter((r) => onpClosedBLs.has(r.refKey3));

    return {
      bal_jep: jepBase,
      bal_onp,
      openBL_jep,
      openBL_onp: onpO,
      clsdBL_jep,
      clsdBL_onp: onpC,
    };
  }
}

// ─── Merge helpers ────────────────────────────────────────────

function mergeBACcy(
  jepAgg: Map<string, AggBACcy>,
  onpAgg: Map<string, AggBACcy>,
  threshold: number
): BalRow[] {
  const allKeys = new Set([...jepAgg.keys(), ...onpAgg.keys()]);
  const result: BalRow[] = [];

  for (const key of allKeys) {
    const j = jepAgg.get(key) || { ba: "", crcy: "", charge: 0, usd: 0, cnt: 0 };
    const o = onpAgg.get(key) || { ba: "", crcy: "", charge: 0, usd: 0, cnt: 0 };
    const ba = j.ba || o.ba;
    const crcy = j.crcy || o.crcy;
    const dC = j.charge - o.charge;
    const dU = j.usd - o.usd;

    let status: BalRow["status"];
    if (Math.abs(dC) <= threshold && Math.abs(dU) <= threshold) {
      status = "Match";
    } else if (Math.abs(dC) <= threshold && Math.abs(dU) > threshold) {
      status = "FX Diff";
    } else {
      status = "Break";
    }

    result.push({
      ba, crcy,
      jC: j.charge, jU: j.usd, jN: j.cnt,
      oC: o.charge, oU: o.usd, oN: o.cnt,
      dC, dU, status,
    });
  }

  return result.sort((a, b) => a.ba.localeCompare(b.ba) || a.crcy.localeCompare(b.crcy));
}

function mergeBL(
  jepAgg: Map<string, AggBL>,
  onpAgg: Map<string, AggBL>,
  threshold: number,
  base: BaseMode
): BLRow[] {
  const allKeys = new Set([...jepAgg.keys(), ...onpAgg.keys()]);
  const result: BLRow[] = [];
  const isBrim = base.startsWith("brim");

  for (const key of allKeys) {
    if (!key) continue;
    const j = jepAgg.get(key);
    const o = onpAgg.get(key);
    const hasJ = !!j;
    const hasO = !!o;
    const ba = j?.ba || o?.ba || "";
    const crcy = j?.crcy || o?.crcy || "";

    const jC = j ? j.charge : null;
    const jU = j ? j.usd : null;
    const oC = o ? o.charge : null;
    const oU = o ? o.usd : null;
    const dC = hasJ && hasO ? j!.charge - o!.charge : null;
    const dU = hasJ && hasO ? j!.usd - o!.usd : null;
    const jepSrc = (j?.jepSrc as BLRow["jepSrc"]) || null;

    // Status classification
    let status: string;
    if (!hasO && hasJ) {
      status = isBrim ? "JEP Only" : "No ONP Data";
    } else if (hasO && !hasJ) {
      status = isBrim ? "No JEP Data" : "JEP Only";
    } else {
      // Both present
      const chargeDiff = Math.abs(dC!);
      const isJepCleared = jepSrc === "closed";
      const isOnpZero = hasO && Math.abs(oC!) <= threshold;
      const clearedBothSides = isBrim
        ? isOnpZero && isJepCleared
        : Math.abs(jC!) <= threshold && isJepCleared;

      if (chargeDiff <= threshold || clearedBothSides) {
        status = "Match";
      } else {
        status = "Break";
      }
    }

    result.push({
      bl: key, ba, crcy,
      jC, jU, jN: j?.cnt || 0,
      oC, oU, oN: o?.cnt || 0,
      dC, dU, hasJ, hasO,
      jItems: (j?.items as JepRow[]) || [],
      oItems: (o?.items as OnpRow[]) || [],
      jepSrc, status,
    });
  }

  return result.sort((a, b) => {
    // Breaks first, then by BL
    const sa = a.status === "Break" ? 0 : a.status === "Match" ? 2 : 1;
    const sb = b.status === "Break" ? 0 : b.status === "Match" ? 2 : 1;
    return sa - sb || a.bl.localeCompare(b.bl);
  });
}

// ─── GHQ reconciliation ──────────────────────────────────────

function reconGHQ(ghqRows: GhqRow[]): GhqReconRow[] {
  return ghqRows.map((r) => {
    let status: string;
    if (r.hasBIT && r.hasGHQ) {
      status = Math.abs(r.diffAmt) < 0.01 ? "Match" : "Break";
    } else if (r.hasBIT && !r.hasGHQ) {
      status = "ONP Only";
    } else if (!r.hasBIT && r.hasGHQ) {
      status = "JEP Only";
    } else {
      status = "Partial";
    }
    return { ...r, status };
  });
}

// ─── ZFICA reconciliation ─────────────────────────────────────

function reconZFICA(
  zficaRows: ZficaRow[],
  jepRefs: Set<string>,
  onpIfIds: Set<string>
): ZficaReconRow[] {
  return zficaRows.map((r) => {
    const inJEP = jepRefs.has(r.ghqRef.substring(0, 13));
    const inONP = onpIfIds.has(r.bitIfId);
    const amtMatch = Math.abs(r.bitAmt - r.ghqAmt) < 0.01;

    let status: string;
    if (r.bitAmt && r.ghqAmt && amtMatch && inONP) {
      status = "Match";
    } else if (r.bitAmt && r.ghqAmt && amtMatch && !inONP) {
      status = "Billable";
    } else if (r.bitAmt && r.ghqAmt && !amtMatch) {
      status = "Break";
    } else if (r.bitAmt && !r.ghqAmt) {
      status = "ONP Only";
    } else if (!r.bitAmt && r.ghqAmt) {
      status = "JEP Only";
    } else {
      status = "Partial";
    }

    return { ...r, inJEP, inONP, status };
  });
}

// ─── Main reconciliation ─────────────────────────────────────

export interface ARReconInput {
  jepOpen: JepRow[];
  jepClosed: JepRow[];
  onpOpen: OnpRow[];
  onpClosed: OnpRow[];
  ghqRows?: GhqRow[];
  zficaRows?: ZficaRow[];
  base: BaseMode;
  threshold: number;
  selectedDocTypes?: Set<string>;
}

export function runARRecon(input: ARReconInput): ARReconResult {
  const {
    base,
    threshold,
    ghqRows = [],
    zficaRows = [],
    selectedDocTypes,
  } = input;

  // Apply document type filter
  let jepO = input.jepOpen;
  let jepC = input.jepClosed;
  if (selectedDocTypes && selectedDocTypes.size > 0) {
    jepO = jepO.filter((r) => selectedDocTypes.has(r.type));
    jepC = jepC.filter((r) => selectedDocTypes.has(r.type));
  }

  const onpO = input.onpOpen;
  const onpC = input.onpClosed;

  // Collect all doc types
  const allDocTypes = [
    ...new Set([...input.jepOpen, ...input.jepClosed].map((r) => r.type)),
  ].sort();

  // Scoped aggregation
  const scoped = scopedAgg(jepO, jepC, onpO, onpC, base);

  // Balance summary (BA × Currency)
  const jepBalAgg = aggJEP_BACcy(scoped.bal_jep);
  const onpBalAgg = aggONP_BACcy(scoped.bal_onp);
  const bal = mergeBACcy(jepBalAgg, onpBalAgg, threshold);

  // Open BL
  const jepOpenBLAgg = aggJEP_BL(scoped.openBL_jep);
  const onpOpenBLAgg = aggONP_BL(scoped.openBL_onp);
  const openBL = mergeBL(jepOpenBLAgg, onpOpenBLAgg, threshold, base);

  // Closed BL
  const jepClsdBLAgg = aggJEP_BL(scoped.clsdBL_jep);
  const onpClsdBLAgg = aggONP_BL(scoped.clsdBL_onp);
  const closedBL = mergeBL(jepClsdBLAgg, onpClsdBLAgg, threshold, base);

  // GHQ reconciliation
  const ghq = reconGHQ(ghqRows);

  // ZFICA reconciliation
  const jepRefs = new Set(
    [...input.jepOpen, ...input.jepClosed].map((r) => r.reference.substring(0, 13))
  );
  const onpIfIds = new Set(
    [...onpO, ...onpC].map((r) => r.ifId)
  );
  const zfica = reconZFICA(zficaRows, jepRefs, onpIfIds);

  // Summary
  const isBrim = base.startsWith("brim");
  const balMatched = bal.filter((r) => r.status === "Match").length;
  const balBreaks = bal.filter((r) => r.status === "Break").length;
  const balFxDiff = bal.filter((r) => r.status === "FX Diff").length;

  const baseOnlyCount = openBL.filter((r) =>
    isBrim ? r.hasO && !r.hasJ : r.hasJ && !r.hasO
  ).length;
  const otherOnlyCount = openBL.filter((r) =>
    isBrim ? r.hasJ && !r.hasO : r.hasO && !r.hasJ
  ).length;

  const netChargeDiff = bal.reduce((s, r) =>
    s + (isBrim ? r.oC - r.jC : r.dC), 0
  );
  const netUsdDiff = bal.reduce((s, r) =>
    s + (isBrim ? r.oU - r.jU : r.dU), 0
  );

  const topBreaks = [...bal]
    .filter((r) => r.status === "Break")
    .sort((a, b) => Math.abs(b.dC) - Math.abs(a.dC))
    .slice(0, 3);

  const summary: ARSummary = {
    balMatched,
    balBreaks,
    balFxDiff,
    openBLCount: openBL.length,
    closedBLCount: closedBL.length,
    baseOnlyCount,
    otherOnlyCount,
    netChargeDiff,
    netUsdDiff,
    topBreaks,
  };

  return { bal, openBL, closedBL, ghq, zfica, summary, allDocTypes };
}
