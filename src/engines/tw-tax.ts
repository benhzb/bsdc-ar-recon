/**
 * TW Tax Reconciliation Engine
 * Tri-party: User vs ONP vs JEP
 * Ported from Python taxrecon_v14h/app/recon.py
 */

import type { TWUserRecord, TWSAPRecord } from "@/parsers/tw-parser";

// ─── Types ────────────────────────────────────────────────────

export type CompareMode = "ALL" | "USER_ONP" | "USER_JEP" | "ONP_JEP";

export type ReasonCode =
  | "MATCH_ALL" | "USER_EQ_ONP" | "USER_EQ_JEP"
  | "MISSING_SAP" | "MISSING_ONP" | "MISSING_JEP"
  | "ONP_JEP_ALIGN" | "ONP_JEP_DIFF"
  | "MISMATCH_ALL" | "MISSING_USER" | "PERIOD_SHIFT"
  | "MISSING_JEP_ONLY" | "MISSING_ONP_ONLY" | "SAP_ONLY";

export const REASON_LABELS: Record<string, string> = {
  MATCH_ALL: "Match all",
  USER_EQ_ONP: "User = ONP",
  USER_EQ_JEP: "User = JEP",
  MISSING_SAP: "Missing in SAP",
  MISSING_ONP: "Missing ONP",
  MISSING_JEP: "Missing JEP",
  ONP_JEP_ALIGN: "ONP = JEP",
  ONP_JEP_DIFF: "ONP ≠ JEP",
  MISMATCH_ALL: "Mismatch all",
  MISSING_JEP_ONLY: "Missing JEP",
  MISSING_ONP_ONLY: "Missing ONP",
  MISSING_USER: "Missing User",
  PERIOD_SHIFT: "Period Shift",
  SAP_ONLY: "SAP Only",
};

export interface CompareRow {
  bl_number: string;
  period: string;
  pay_office: string;
  user_amount: number | null;
  onp_amount: number | null;
  jep_amount: number | null;
  diff_u_o: number | null;
  diff_u_j: number | null;
  diff_o_j: number | null;
  reason: string;
  reason_label: string;
  onp_main_trans: string;
  jep_main_trans: string;
  onp_subtrans: string;
  jep_subtrans: string;
  charge_codes: string;
  tva_rule: string;
}

export interface TWReconResult {
  compare: CompareRow[];
  metrics: {
    total_bl: number;
    match_all: number;
    match_all_pct: number;
    user_eq_onp: number;
    user_eq_jep: number;
    period_shift: number;
    mismatch_all: number;
    missing_sap: number;
    missing_onp: number;
    missing_jep: number;
    need_check: number;
    need_check_pct: number;
  };
  compareMode: CompareMode;
}

// ─── Helpers ──────────────────────────────────────────────────

function shiftPeriod(period: string, delta: number): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = period.match(/^(\w{3})'(\d{2})$/);
  if (!m) return period;
  let mon = months.indexOf(m[1]);
  let yr = 2000 + parseInt(m[2]);
  if (mon < 0) return period;
  mon += delta;
  while (mon > 11) { mon -= 12; yr++; }
  while (mon < 0) { mon += 12; yr--; }
  return `${months[mon]}'${String(yr).slice(2)}`;
}

function near(a: number | null, b: number | null, tol: number): boolean {
  if (a == null || b == null) return false;
  return Math.abs(a - b) <= Math.max(tol * Math.max(Math.abs(a), Math.abs(b), 1), tol);
}

type Key = string; // "bl|period"
function k(bl: string, period: string): Key { return `${bl}|${period}`; }

interface AggEntry {
  amount: number;
  mt: Set<string>;
  st: Set<string>;
  pay_office: string;
  tva_rule: string;
  charge_codes?: string;
}

// ─── TVT/TVA rule ─────────────────────────────────────────────

function applyTvtTva(rows: TWSAPRecord[]): TWSAPRecord[] {
  const groups = new Map<string, { tvt: TWSAPRecord[]; tva: TWSAPRecord[]; other: TWSAPRecord[] }>();

  for (const r of rows) {
    const key = k(r.bl_number, r.period);
    if (!groups.has(key)) groups.set(key, { tvt: [], tva: [], other: [] });
    const g = groups.get(key)!;
    if ((r.main_trans === "DND" || r.main_trans === "MDND")) {
      if (r.subtrans === "TVT") g.tvt.push(r);
      else if (r.subtrans === "TVA") g.tva.push(r);
      else g.other.push(r);
    } else {
      g.other.push(r);
    }
  }

  const out: TWSAPRecord[] = [];
  for (const g of groups.values()) {
    out.push(...(g.tvt.length ? g.tvt : g.tva));
    out.push(...g.other);
  }
  return out;
}

// ─── Aggregation ──────────────────────────────────────────────

function aggUser(records: TWUserRecord[]): Map<Key, AggEntry> {
  const agg = new Map<Key, AggEntry>();
  for (const r of records) {
    const key = k(r.bl_number, r.period);
    const e = agg.get(key);
    if (e) {
      e.amount += r.total_tax_amount;
      if (r.charge_codes) {
        for (const c of r.charge_codes.split(",")) {
          const t = c.trim();
          if (t) e.mt.add(t);
        }
      }
    } else {
      const ccs = new Set<string>();
      if (r.charge_codes) {
        for (const c of r.charge_codes.split(",")) {
          const t = c.trim();
          if (t) ccs.add(t);
        }
      }
      agg.set(key, {
        amount: r.total_tax_amount,
        mt: ccs,
        st: new Set(),
        pay_office: "",
        tva_rule: "",
        charge_codes: r.charge_codes,
      });
    }
  }
  return agg;
}

function aggSAP(records: TWSAPRecord[], system: string, applyTvt: boolean): Map<Key, AggEntry> {
  let rows = records.filter((r) => r.sap_system_id === system);

  // TVA rule tracking
  const tvaRuleMap = new Map<Key, string>();
  if (system === "ONP" && applyTvt) {
    const pre = new Map<Key, { hasTvt: boolean; hasTva: boolean }>();
    for (const r of rows) {
      const key = k(r.bl_number, r.period);
      if (!pre.has(key)) pre.set(key, { hasTvt: false, hasTva: false });
      const p = pre.get(key)!;
      if (r.main_trans === "DND" || r.main_trans === "MDND") {
        if (r.subtrans === "TVT") p.hasTvt = true;
        else if (r.subtrans === "TVA") p.hasTva = true;
      }
    }
    for (const [key, v] of pre) {
      if (v.hasTvt) tvaRuleMap.set(key, "TVT_USED");
      else if (v.hasTva) tvaRuleMap.set(key, "TVA_USED_NO_TVT");
    }
    rows = applyTvtTva(rows);
  }

  const agg = new Map<Key, AggEntry>();
  for (const r of rows) {
    const key = k(r.bl_number, r.period);
    const e = agg.get(key);
    if (e) {
      e.amount += r.amount;
      if (r.main_trans) e.mt.add(r.main_trans);
      if (r.subtrans) e.st.add(r.subtrans);
    } else {
      const mts = new Set<string>();
      const sts = new Set<string>();
      if (r.main_trans) mts.add(r.main_trans);
      if (r.subtrans) sts.add(r.subtrans);
      agg.set(key, {
        amount: r.amount,
        mt: mts,
        st: sts,
        pay_office: r.pay_office,
        tva_rule: tvaRuleMap.get(key) || "",
      });
    }
  }
  return agg;
}

function lookupWithShift(
  agg: Map<Key, AggEntry>,
  bl: string,
  period: string,
  shift: number,
  anyPeriod: boolean
): [number | null, number, string] {
  const exact = agg.get(k(bl, period));
  if (exact) return [exact.amount, 0, period];

  if (shift > 0 && !anyPeriod) {
    for (let d = 1; d <= shift; d++) {
      for (const s of [1, -1]) {
        const p2 = shiftPeriod(period, s * d);
        const hit = agg.get(k(bl, p2));
        if (hit) return [hit.amount, s * d, p2];
      }
    }
  }

  if (anyPeriod) {
    let total = 0;
    let found = false;
    for (const [key, v] of agg) {
      if (key.startsWith(bl + "|")) {
        total += v.amount;
        found = true;
      }
    }
    if (found) return [total, 999, ""];
  }

  return [null, 0, ""];
}

// ─── Main Recon ───────────────────────────────────────────────

export interface TWReconInput {
  userRecords: TWUserRecord[];
  sapRecords: TWSAPRecord[];
  compareMode: CompareMode;
  tolerance: number;
  periodShift: number;
  anyPeriod: boolean;
  tvaOnly: boolean;
}

export function runTWRecon(input: TWReconInput): TWReconResult {
  const { userRecords, compareMode, tolerance, periodShift, anyPeriod, tvaOnly } = input;
  let { sapRecords } = input;

  // ── Booking number resolution (TPB/MTPB) ──
  const TPB_TRANS = new Set(["TPB", "MTPB"]);
  const onpBlToBooking = new Map<string, string>();
  for (const r of sapRecords) {
    if (r.sap_system_id === "ONP" && TPB_TRANS.has(r.main_trans) && r.booking_number) {
      onpBlToBooking.set(r.bl_number, r.booking_number);
    }
  }

  // Rewrite bl_number for TPB/MTPB
  const resolved: TWSAPRecord[] = sapRecords.map((r) => {
    if (r.sap_system_id === "ONP" && TPB_TRANS.has(r.main_trans) && r.booking_number) {
      return { ...r, bl_number: r.booking_number };
    }
    if (r.sap_system_id === "JEP") {
      const derived = onpBlToBooking.get(r.bl_number);
      if (derived) return { ...r, bl_number: derived };
    }
    return r;
  });

  const ua = aggUser(userRecords);
  const oa = aggSAP(resolved, "ONP", tvaOnly);
  const ja = aggSAP(resolved, "JEP", false);

  const compare: CompareRow[] = [];

  function getEntry(agg: Map<Key, AggEntry>, bl: string, period: string) {
    return agg.get(k(bl, period));
  }

  function makeRow(
    bl: string, period: string,
    u: number | null, o: number | null, j: number | null,
    oi: AggEntry | undefined, ji: AggEntry | undefined,
    ui: AggEntry | undefined,
    reason: string
  ): CompareRow {
    return {
      bl_number: bl,
      period,
      pay_office: oi?.pay_office || ji?.pay_office || "",
      user_amount: u != null ? Math.round(u * 100) / 100 : null,
      onp_amount: o != null ? Math.round(o * 100) / 100 : null,
      jep_amount: j != null ? Math.round(j * 100) / 100 : null,
      diff_u_o: u != null && o != null ? Math.round((u - o) * 100) / 100 : null,
      diff_u_j: u != null && j != null ? Math.round((u - j) * 100) / 100 : null,
      diff_o_j: o != null && j != null ? Math.round((o + j) * 100) / 100 : null,
      reason,
      reason_label: REASON_LABELS[reason] || reason,
      onp_main_trans: oi ? [...oi.mt].sort().join(" / ") : "",
      jep_main_trans: ji ? [...ji.mt].sort().join(" / ") : "",
      onp_subtrans: oi ? [...oi.st].sort().join(" / ") : "",
      jep_subtrans: ji ? [...ji.st].sort().join(" / ") : "",
      charge_codes: ui?.charge_codes || "",
      tva_rule: oi?.tva_rule || "",
    };
  }

  // Collect all keys
  const allKeys = new Set<Key>();

  if (compareMode === "ALL" || compareMode === "USER_ONP" || compareMode === "USER_JEP") {
    for (const key of ua.keys()) allKeys.add(key);
  }
  if (compareMode === "ALL" || compareMode === "USER_ONP" || compareMode === "ONP_JEP") {
    for (const key of oa.keys()) allKeys.add(key);
  }
  if (compareMode === "ALL" || compareMode === "USER_JEP" || compareMode === "ONP_JEP") {
    for (const key of ja.keys()) allKeys.add(key);
  }

  const sortedKeys = [...allKeys].sort();

  for (const key of sortedKeys) {
    const [bl, period] = key.split("|");
    const ui = getEntry(ua, bl, period);
    let u = ui?.amount ?? null;

    if (compareMode === "ONP_JEP") {
      const oi = getEntry(oa, bl, period);
      const ji = getEntry(ja, bl, period);
      const o = oi?.amount ?? null;
      const j = ji?.amount ?? null;
      const doj = o != null && j != null ? Math.round((o + j) * 100) / 100 : null;

      let reason: string;
      if (o != null && j != null) {
        reason = near(doj, 0, tolerance) ? "ONP_JEP_ALIGN" : "ONP_JEP_DIFF";
      } else if (o != null) {
        reason = "MISSING_JEP_ONLY";
      } else {
        reason = "MISSING_ONP_ONLY";
      }
      compare.push(makeRow(bl, period, null, o, j, oi, ji, undefined, reason));
      continue;
    }

    if (compareMode === "USER_ONP") {
      let o: number | null = null;
      let oi = getEntry(oa, bl, period);
      if (oi) {
        o = oi.amount;
      } else {
        const [found, , ] = lookupWithShift(oa, bl, period, periodShift, anyPeriod);
        o = found;
      }
      let reason: string;
      if (u != null && o != null) {
        reason = near(u - o, 0, tolerance) ? "MATCH_ALL" : "MISMATCH_ALL";
      } else if (u != null) {
        reason = "MISSING_ONP";
      } else {
        reason = "MISSING_USER";
      }
      if (reason !== "MISSING_USER") {
        compare.push(makeRow(bl, period, u, o, null, oi, undefined, ui, reason));
      }
      continue;
    }

    if (compareMode === "USER_JEP") {
      let j: number | null = null;
      let ji = getEntry(ja, bl, period);
      if (ji) {
        j = ji.amount;
      } else {
        const [found, , ] = lookupWithShift(ja, bl, period, periodShift, anyPeriod);
        j = found;
      }
      let reason: string;
      if (u != null && j != null) {
        reason = near(u - j, 0, tolerance) ? "MATCH_ALL" : "MISMATCH_ALL";
      } else if (u != null) {
        reason = "MISSING_JEP";
      } else {
        reason = "MISSING_USER";
      }
      if (reason !== "MISSING_USER") {
        compare.push(makeRow(bl, period, u, null, j, undefined, ji, ui, reason));
      }
      continue;
    }

    // ALL mode (tri-party)
    let oi = getEntry(oa, bl, period);
    let ji = getEntry(ja, bl, period);
    let o = oi?.amount ?? null;
    let j = ji?.amount ?? null;
    let os = 0;

    if (o == null) {
      const [found, shift, ] = lookupWithShift(oa, bl, period, periodShift, anyPeriod);
      o = found;
      os = shift;
    }
    if (j == null) {
      const [found, , ] = lookupWithShift(ja, bl, period, periodShift, anyPeriod);
      j = found;
    }

    const duo = u != null && o != null ? Math.round((u - o) * 100) / 100 : null;
    const duj = u != null && j != null ? Math.round((u - j) * 100) / 100 : null;
    const hu = u != null, ho = o != null, hj = j != null;

    let reason: string;
    if (hu && ho && hj) {
      const uoOk = near(duo, 0, tolerance);
      const ujOk = near(duj, 0, tolerance);
      if (uoOk && ujOk) reason = os !== 0 ? "PERIOD_SHIFT" : "MATCH_ALL";
      else if (uoOk) reason = "USER_EQ_ONP";
      else if (ujOk) reason = "USER_EQ_JEP";
      else reason = "MISMATCH_ALL";
    } else if (hu && !ho && !hj) reason = "MISSING_SAP";
    else if (hu && ho && !hj) reason = "MISSING_JEP";
    else if (hu && !ho && hj) reason = "MISSING_ONP";
    else if (!hu && ho && hj) {
      const doj = Math.round((o! + j!) * 100) / 100;
      reason = near(doj, 0, tolerance) ? "ONP_JEP_ALIGN" : "ONP_JEP_DIFF";
    } else {
      reason = "ONP_JEP_DIFF";
    }

    compare.push(makeRow(bl, period, u, o, j, oi, ji, ui, reason));
  }

  // Filter out rows where all amounts are zero or null (noise)
  const filtered = compare.filter((r) => {
    const uAmt = r.user_amount ?? 0;
    const oAmt = r.onp_amount ?? 0;
    const jAmt = r.jep_amount ?? 0;
    return Math.abs(uAmt) + Math.abs(oAmt) + Math.abs(jAmt) > 0;
  });

  // Metrics
  const total = filtered.length;
  const pct = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);
  const rc = new Map<string, number>();
  for (const r of filtered) {
    rc.set(r.reason, (rc.get(r.reason) || 0) + 1);
  }
  const needCheck = filtered.filter((r) => r.reason !== "MATCH_ALL" && r.reason !== "ONP_JEP_ALIGN").length;

  return {
    compare: filtered,
    metrics: {
      total_bl: total,
      match_all: rc.get("MATCH_ALL") || 0,
      match_all_pct: pct(rc.get("MATCH_ALL") || 0),
      user_eq_onp: rc.get("USER_EQ_ONP") || 0,
      user_eq_jep: rc.get("USER_EQ_JEP") || 0,
      period_shift: rc.get("PERIOD_SHIFT") || 0,
      mismatch_all: rc.get("MISMATCH_ALL") || 0,
      missing_sap: rc.get("MISSING_SAP") || 0,
      missing_onp: rc.get("MISSING_ONP") || 0,
      missing_jep: rc.get("MISSING_JEP") || 0,
      need_check: needCheck,
      need_check_pct: pct(needCheck),
    },
    compareMode,
  };
}
