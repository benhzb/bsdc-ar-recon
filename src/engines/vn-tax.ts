/**
 * VN E-Invoice Reconciliation Engine
 * SAP/OPUS vs BKAV eBiz — 5-pass reconciliation
 * Ported from ONE_VN_Recon_v1.8.1.html
 */

import type { VNSapRow, VNBkavRow } from "@/parsers/vn-parser";
import { normBL } from "@/parsers/vn-parser";

// ─── Types ────────────────────────────────────────────────────

export type VNStatus =
  | "MATCH_EXACT" | "MATCH_TOL" | "AMOUNT_DIFF"
  | "SAP_ONLY" | "BKAV_ONLY"
  | "MULTI_BL_MATCH" | "EBIZ_REFERENCED" | "OPUS_REVERSED";

export interface BLSummary {
  bl: string;
  status: VNStatus;
  s_t1: number; s_t2: number; s_t3: number; sTotal: number;
  b_t1: number; b_t2: number; b_t3: number; bTotal: number;
  diff: number;
  diffPct: number;
  bitSt: string;
  saDate: string;
  invNos: string[];
  custId: string;
  multibl: boolean;
  siblingBls: string[];
  missingExch: boolean;
  futureSA: boolean;
  missingTax: boolean;
  oldUnmatched: boolean;
  opusReversed: boolean;
}

export interface ChargeRow {
  bl: string;
  grp: string;
  unit: string;
  tier: string;
  sa: number;       // SAP amount
  ba: number;       // BKAV amount
  diff: number;
  pct: number;
  status: string;
  blStatus: VNStatus;
  its: string;
  invs: string;
}

export interface VNReconResult {
  blSum: BLSummary[];
  chargeRows: ChargeRow[];
  metrics: VNMetrics;
}

export interface VNMetrics {
  totalBLs: number;
  matchExact: number;
  matchTol: number;
  multiBLMatch: number;
  amountDiff: number;
  sapOnly: number;
  bkavOnly: number;
  ebizReferenced: number;
  opusReversed: number;
  matchRate: number;
  sapRows: number;
  bkavRows: number;
  sapBLs: number;
  bkavBLs: number;
}

// ─── Helpers ──────────────────────────────────────────────────

function mkStatus(sa: number, ba: number, tolPct: number): string {
  if (sa === 0 && ba === 0) return "MATCH_EXACT";
  if (sa === 0) return "BKAV_ONLY";
  if (ba === 0) return "SAP_ONLY";
  const pct = Math.abs((sa - ba) / ba) * 100;
  if (pct < 0.01) return "MATCH_EXACT";
  if (pct <= tolPct) return "MATCH_TOL";
  return "AMOUNT_DIFF";
}

const BIT_ST_ORDER: Record<string, number> = {
  open: 0, partial: 1, closed: 2, closed_like: 3,
};

function worstBitSt(statuses: Set<string>): string {
  let worst = "closed_like";
  let worstRank = 3;
  for (const s of statuses) {
    const rank = BIT_ST_ORDER[s] ?? 3;
    if (rank < worstRank) { worst = s; worstRank = rank; }
  }
  return worst;
}

// ─── Main Reconciliation ─────────────────────────────────────

export function runVNRecon(sapRows: VNSapRow[], bkavRows: VNBkavRow[]): VNReconResult {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const OLD_DATE = "20260201";

  // ── Pre-pass: build multi-BL maps ──
  const invToBls = new Map<string, Set<string>>();
  const blToInvs = new Map<string, Set<string>>();
  const invDates = new Map<string, string>();

  for (const r of bkavRows) {
    if (!invToBls.has(r.invNo)) invToBls.set(r.invNo, new Set());
    invToBls.get(r.invNo)!.add(r.bl);
    if (r.allBls) {
      for (const b of r.allBls.split(",")) {
        const nb = normBL(b);
        if (nb) {
          invToBls.get(r.invNo)!.add(nb);
          if (!blToInvs.has(nb)) blToInvs.set(nb, new Set());
          blToInvs.get(nb)!.add(r.invNo);
        }
      }
    }
    if (!blToInvs.has(r.bl)) blToInvs.set(r.bl, new Set());
    blToInvs.get(r.bl)!.add(r.invNo);

    const existing = invDates.get(r.invNo);
    if (!existing || r.invDate < existing) invDates.set(r.invNo, r.invDate);
  }

  // Invoice group keys
  const invGroupKey = new Map<string, string>();
  const groupKeyInvs = new Map<string, Set<string>>();
  for (const [invNo, bls] of invToBls) {
    const gk = [...bls].sort().join("|");
    invGroupKey.set(invNo, gk);
    if (!groupKeyInvs.has(gk)) groupKeyInvs.set(gk, new Set());
    groupKeyInvs.get(gk)!.add(invNo);
  }

  // ── PASS 1: BL aggregates + status ──
  interface SapAgg { t1: number; t2: number; t3: number; bitSts: Set<string>; missingExchRows: number; arIntfs: Set<string>; arOrigs: Set<string>; saDate: string; custId: string; }
  interface BkavAgg { t1: number; t2: number; t3: number; invs: Set<string>; mbl: boolean; sibs: Set<string>; }

  const sapBlMap = new Map<string, SapAgg>();
  const bkavBlMap = new Map<string, BkavAgg>();

  for (const r of sapRows) {
    if (!sapBlMap.has(r.bl)) {
      sapBlMap.set(r.bl, { t1: 0, t2: 0, t3: 0, bitSts: new Set(), missingExchRows: 0, arIntfs: new Set(), arOrigs: new Set(), saDate: "", custId: "" });
    }
    const a = sapBlMap.get(r.bl)!;
    if (r.tier === "T1") a.t1 += r.amt;
    else if (r.tier === "T2") a.t2 += r.amt;
    else if (r.tier === "T3") a.t3 += r.amt;
    a.bitSts.add(r.bitSt);
    if (r.missingExch) a.missingExchRows++;
    if (r.arIntf) a.arIntfs.add(r.arIntf);
    if (r.arOrig) a.arOrigs.add(r.arOrig);
    if (r.saDate && (!a.saDate || r.saDate < a.saDate)) a.saDate = r.saDate;
    if (r.custId) a.custId = r.custId;
  }

  for (const r of bkavRows) {
    if (!bkavBlMap.has(r.bl)) {
      bkavBlMap.set(r.bl, { t1: 0, t2: 0, t3: 0, invs: new Set(), mbl: false, sibs: new Set() });
    }
    const a = bkavBlMap.get(r.bl)!;
    if (r.tier === "T1") a.t1 += r.amt;
    else if (r.tier === "T2") a.t2 += r.amt;
    a.t3 += r.vatAmt;
    a.invs.add(r.invNo);
    if (r.multibl) {
      a.mbl = true;
      for (const b of r.allBls.split(",")) {
        const nb = normBL(b);
        if (nb && nb !== r.bl) a.sibs.add(nb);
      }
    }
  }

  // Build BL summaries
  const allBLs = new Set([...sapBlMap.keys(), ...bkavBlMap.keys()]);
  const blSumMap = new Map<string, BLSummary>();

  for (const bl of allBLs) {
    const s = sapBlMap.get(bl);
    const b = bkavBlMap.get(bl);
    const s_t1 = s?.t1 ?? 0, s_t2 = s?.t2 ?? 0, s_t3 = s?.t3 ?? 0;
    const b_t1 = b?.t1 ?? 0, b_t2 = b?.t2 ?? 0, b_t3 = b?.t3 ?? 0;
    const sTotal = s_t1 + s_t2 + s_t3;
    const bTotal = b_t1 + b_t2 + b_t3;
    const diff = sTotal - bTotal;
    const diffPct = bTotal !== 0 ? Math.abs(diff / bTotal) * 100 : (sTotal !== 0 ? 100 : 0);

    let status: VNStatus = mkStatus(sTotal, bTotal, 1) as VNStatus;

    // Override: OPUS_REVERSED
    const hasMissingExch = (s?.missingExchRows ?? 0) > 0;
    if ((status === "BKAV_ONLY" || sTotal === 0) && s && bTotal > 0) {
      const isReversed = s.arOrigs.size > 0 && [...s.arOrigs].some((o) => s.arIntfs.has(o));
      if (isReversed) status = "OPUS_REVERSED";
    }

    // Override: Missing exch → SAP_ONLY
    if (status === "BKAV_ONLY" && hasMissingExch && sapBlMap.has(bl)) {
      status = "SAP_ONLY";
    }

    // Override: EBIZ_REFERENCED
    if (status === "SAP_ONLY" && blToInvs.has(bl) && blToInvs.get(bl)!.size > 0) {
      status = "EBIZ_REFERENCED";
    }

    const bitSt = s ? worstBitSt(s.bitSts) : "";
    const saDate = s?.saDate ?? "";
    const futureSA = saDate > today;

    blSumMap.set(bl, {
      bl, status,
      s_t1, s_t2, s_t3, sTotal,
      b_t1, b_t2, b_t3, bTotal,
      diff, diffPct,
      bitSt, saDate,
      invNos: b ? [...b.invs] : [],
      custId: s?.custId || "",
      multibl: b?.mbl ?? false,
      siblingBls: b ? [...b.sibs] : [],
      missingExch: hasMissingExch,
      futureSA,
      missingTax: false,
      oldUnmatched: false,
      opusReversed: status === "OPUS_REVERSED",
    });
  }

  // ── PASS 2: Multi-BL sibling propagation ──
  for (const [invNo, bls] of invToBls) {
    if (bls.size < 2) continue;
    const blArr = [...bls];
    const invDate = invDates.get(invNo) || "";

    for (const bl of blArr) {
      const sum = blSumMap.get(bl);
      if (!sum) continue;
      if (!sum.invNos.includes(invNo)) sum.invNos.push(invNo);
      sum.multibl = true;
      sum.siblingBls = [...new Set([...sum.siblingBls, ...blArr.filter((b) => b !== bl)])];
      if (sum.status === "SAP_ONLY") sum.status = "EBIZ_REFERENCED";
    }
  }

  // ── PASS 3: Multi-BL group matching ──
  for (const [gk, invNos] of groupKeyInvs) {
    const blsInGroup = gk.split("|");
    if (blsInGroup.length < 2) continue;

    // Combined SAP
    let combinedSAP = 0;
    const coveredBls: string[] = [];
    for (const bl of blsInGroup) {
      const sum = blSumMap.get(bl);
      if (sum) { combinedSAP += sum.sTotal; coveredBls.push(bl); }
    }

    // Combined BKAV (from invoices in this group)
    let bkavCharge = 0;
    for (const invNo of invNos) {
      for (const r of bkavRows) {
        if (r.invNo === invNo) bkavCharge += r.amt + r.vatAmt;
      }
    }

    if (bkavCharge === 0) continue;
    const pct = Math.abs(combinedSAP - bkavCharge) / bkavCharge * 100;
    const isMatch = pct <= 2 && coveredBls.length > 1;

    for (const bl of coveredBls) {
      const sum = blSumMap.get(bl);
      if (!sum) continue;
      if (isMatch) {
        sum.status = "MULTI_BL_MATCH";
      } else if (sum.status === "SAP_ONLY") {
        sum.status = "EBIZ_REFERENCED";
      }
    }
  }

  // ── PASS 4: Old unmatched highlighting ──
  for (const sum of blSumMap.values()) {
    const notMatched = !["MATCH_EXACT", "MATCH_TOL", "MULTI_BL_MATCH"].includes(sum.status);
    const saOld = sum.saDate && sum.saDate < OLD_DATE;
    if (notMatched && saOld) sum.oldUnmatched = true;
  }

  // ── PASS 5: Missing tax item detection ──
  for (const sum of blSumMap.values()) {
    if (sum.status !== "AMOUNT_DIFF") continue;
    if (sum.s_t3 <= 0) continue;
    if (sum.b_t3 !== 0 && Math.abs(sum.s_t3 - sum.b_t3) / sum.s_t3 <= 0.5) continue;

    const chargeDiff = Math.abs((sum.s_t1 + sum.s_t2) - (sum.b_t1 + sum.b_t2));
    const chargeBase = Math.max(sum.s_t1 + sum.s_t2, sum.b_t1 + sum.b_t2, 1);
    const chargePct = chargeDiff / chargeBase * 100;

    if (chargePct <= 5) sum.missingTax = true;
  }

  // ── Charge row aggregation (T1/T2) ──
  const chargeRows: ChargeRow[] = [];

  // SAP aggregation by (bl, grp, unit)
  const sm = new Map<string, { amt: number; its: Set<string> }>();
  for (const r of sapRows) {
    if (r.tier === "T3") continue;
    const key = `${r.bl}||${r.grp}||${r.unit}`;
    const e = sm.get(key);
    if (e) { e.amt += r.amt; e.its.add(r.it); }
    else sm.set(key, { amt: r.amt, its: new Set([r.it]) });
  }

  // BKAV aggregation by (bl, grp, unit)
  const bm = new Map<string, { amt: number; invs: Set<string> }>();
  for (const r of bkavRows) {
    if (r.tier === "T3") continue;
    const key = `${r.bl}||${r.grp}||${r.unit || "BL"}`;
    const e = bm.get(key);
    if (e) { e.amt += r.amt; e.invs.add(r.invNo); }
    else bm.set(key, { amt: r.amt, invs: new Set([r.invNo]) });
  }

  const allChargeKeys = new Set([...sm.keys(), ...bm.keys()]);
  for (const key of allChargeKeys) {
    const [bl, grp, unit] = key.split("||");
    const sEntry = sm.get(key);
    const bEntry = bm.get(key);
    const sa = sEntry?.amt ?? 0;
    const ba = bEntry?.amt ?? 0;
    const diff = sa - ba;
    const pct = ba !== 0 ? Math.abs(diff / ba) * 100 : (sa !== 0 ? 100 : 0);
    const blSum = blSumMap.get(bl);
    const tier = grp === "OFT_SURCHARGE" || grp === "OBS" ? "T1" : "T2";

    chargeRows.push({
      bl, grp, unit, tier,
      sa, ba, diff, pct,
      status: mkStatus(sa, ba, 1),
      blStatus: blSum?.status ?? "SAP_ONLY",
      its: sEntry ? [...sEntry.its].join(",") : "",
      invs: bEntry ? [...bEntry.invs].join(",") : "",
    });
  }

  // T3 VAT rows per BL
  for (const bl of allBLs) {
    const s = sapBlMap.get(bl);
    const b = bkavBlMap.get(bl);
    const sa = s?.t3 ?? 0;
    const ba = b?.t3 ?? 0;
    if (sa === 0 && ba === 0) continue;
    const diff = sa - ba;
    const pct = ba !== 0 ? Math.abs(diff / ba) * 100 : (sa !== 0 ? 100 : 0);
    const blSum = blSumMap.get(bl);

    chargeRows.push({
      bl, grp: "VVN_TVA", unit: "BL", tier: "T3",
      sa, ba, diff, pct,
      status: mkStatus(sa, ba, 5),
      blStatus: blSum?.status ?? "SAP_ONLY",
      its: "VVN/TVA", invs: "",
    });
  }

  // ── Metrics ──
  const blSum = [...blSumMap.values()];
  const matchExact = blSum.filter((s) => s.status === "MATCH_EXACT").length;
  const matchTol = blSum.filter((s) => s.status === "MATCH_TOL").length;
  const multiBLMatch = blSum.filter((s) => s.status === "MULTI_BL_MATCH").length;
  const matched = matchExact + matchTol + multiBLMatch;

  const metrics: VNMetrics = {
    totalBLs: blSum.length,
    matchExact, matchTol, multiBLMatch,
    amountDiff: blSum.filter((s) => s.status === "AMOUNT_DIFF").length,
    sapOnly: blSum.filter((s) => s.status === "SAP_ONLY").length,
    bkavOnly: blSum.filter((s) => s.status === "BKAV_ONLY").length,
    ebizReferenced: blSum.filter((s) => s.status === "EBIZ_REFERENCED").length,
    opusReversed: blSum.filter((s) => s.status === "OPUS_REVERSED").length,
    matchRate: blSum.length > 0 ? Math.round((matched / blSum.length) * 1000) / 10 : 0,
    sapRows: sapRows.length,
    bkavRows: bkavRows.length,
    sapBLs: sapBlMap.size,
    bkavBLs: bkavBlMap.size,
  };

  return { blSum, chargeRows, metrics };
}
