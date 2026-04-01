/**
 * Bank Clearing Reconciliation Engine
 * ONP vs JEP GL Clearing + Bank Statement reconciliation
 *
 * Primary matching key: ONP Assignment ↔ JEP Reference Key 3
 */

import type { OnpGLRow, JepGLRow } from "@/parsers/gl-parser";
import type { BankStmtRow } from "@/parsers/bank-stmt-parser";

// ─── Types ────────────────────────────────────────────────────

export interface GLReconRow {
  ref: string;           // ONP Assignment / JEP rk3
  docdate: string;
  onpAmt: number;
  onpItem: OnpGLRow;
  jOpenU2: JepGLRow[];
  jOpen1A: JepGLRow[];
  jAllU2: JepGLRow[];
  jAllU2Clr: JepGLRow[];
  u2Total: number;
  a1Total: number;
  jepNet: number;
  diff: number;
  status: "agreed" | "timing-onp" | "r1" | "diff";
}

export interface InternalPair {
  dr: JepGLRow;
  cr: JepGLRow;
}

export interface StmtDetailRow {
  ref: string;
  oItems: BankStmtRow[];
  jItems: BankStmtRow[];
  oAmt: number;
  jAmt: number;
  diff: number;
  matchStatus: string;
  date: string;
  extTrans: string;
  pm: string;
}

export interface StmtReconResult {
  onpCr: number; onpDr: number;
  jepCr: number; jepDr: number;
  crDiff: number; drDiff: number;
  onpCount: number; jepCount: number;
  matchedRefs: number;
  onpOnlyCount: number;
  jepOnlyCount: number;
  batchOkCount: number;
  sweepOkCount: number;
  batchReconciled: boolean;
  sweepReconciled: boolean;
  fullyReconciled: boolean;
  onpNonrefCrAmt: number;
  jepOnlyCrAmt: number;
  onpSweepDrAmt: number;
  jepSweepDrAmt: number;
  detailRows: StmtDetailRow[];
}

export interface BankClearingResult {
  // GL Reconciliation
  rows: GLReconRow[];
  keyDate: string;
  jepTimingAhead: JepGLRow[];
  jepTrulyNew: JepGLRow[];
  internalPairs: InternalPair[];

  // Amounts
  onpAllDr: number;
  onpClrDr: number;
  onpOpenDr: number;
  jepAllU2Dr: number;
  jepClrU2Dr: number;
  jepOpenNet: number;

  // Counts
  onpU2Count: number;
  jepU2Count: number;
  agreedCount: number;
  timingCount: number;
  r1Count: number;
  diffCount: number;
  timingAmt: number;

  // Statement reconciliation (optional)
  stmt: StmtReconResult | null;
}

// ─── GL Reconciliation ───────────────────────────────────────

export function reconcileGL(
  onpGL: OnpGLRow[],
  jepGL: JepGLRow[],
  keyDate: string
): Omit<BankClearingResult, "stmt"> {
  // Step 1: Filter to relevant types
  const onpU2 = onpGL.filter((o) => o.type === "U2" || o.type === "H2");
  const jepU2 = jepGL.filter((j) => j.type === "U2" || j.type === "H2");
  const jepOpen1A = jepGL.filter(
    (j) => (j.type === "1A" || j.type === "2A") && j.isOpen
  );

  // Step 2: Separate open vs cleared
  const onpOpenU2 = onpU2.filter((o) => o.isOpen);
  const jepOpenU2 = jepU2.filter((j) => j.isOpen);

  // Step 3: Key sets
  const onpOpenKeys = new Set(onpOpenU2.map((o) => o.assign));
  const onpAllKeys = new Set(onpU2.map((o) => o.assign));

  // JEP index by rk3
  const jIdx = new Map<string, JepGLRow[]>();
  for (const j of jepGL) {
    if (!j.rk3) continue;
    const arr = jIdx.get(j.rk3) || [];
    arr.push(j);
    jIdx.set(j.rk3, arr);
  }

  // Step 4: Match ONP open items to JEP
  const rows: GLReconRow[] = onpOpenU2
    .filter((o) => o.assign)
    .map((o) => {
      const jepItems = jIdx.get(o.assign) || [];

      const jOpenU2 = jepItems.filter(
        (j) => (j.type === "U2" || j.type === "H2") && j.isOpen
      );
      const jOpen1A = jepItems.filter(
        (j) => (j.type === "1A" || j.type === "2A") && j.isOpen
      );
      const jAllU2 = jepItems.filter(
        (j) => j.type === "U2" || j.type === "H2"
      );
      const jAllU2Clr = jAllU2.filter((j) => !j.isOpen);

      const u2Total = jOpenU2.reduce((a, j) => a + j.amt, 0);
      const a1Total = jOpen1A.reduce((a, j) => a + j.amt, 0);
      const jepNet = Math.round((u2Total + a1Total) * 100) / 100;
      const diff = Math.round((o.amt - jepNet) * 100) / 100;

      let status: GLReconRow["status"];
      if (!jOpenU2.length && !jAllU2.length) {
        status = "timing-onp";
      } else if (Math.abs(jepNet) < 0.01 && jOpenU2.length > 0) {
        status = "r1";
      } else if (Math.abs(diff) < 0.01) {
        status = "agreed";
      } else {
        status = "diff";
      }

      return {
        ref: o.assign,
        docdate: o.docdate,
        onpAmt: o.amt,
        onpItem: o,
        jOpenU2,
        jOpen1A,
        jAllU2,
        jAllU2Clr,
        u2Total,
        a1Total,
        jepNet,
        diff,
        status,
      };
    });

  // Step 5: JEP-only open items
  const jepOnlyOpen = jepOpenU2.filter((j) => !onpOpenKeys.has(j.rk3));
  const jepTimingAhead = jepOnlyOpen.filter((j) => onpAllKeys.has(j.rk3));
  const jepTrulyNew = jepOnlyOpen.filter((j) => !onpAllKeys.has(j.rk3));

  // Step 6: Internal JEP pairs (Dr + Cr netting to zero)
  const jepInternalDr = jepTrulyNew.filter((j) => j.amt > 0);
  const jepInternalCr = jepGL.filter(
    (j) => j.isOpen && j.amt < 0 && !onpAllKeys.has(j.rk3)
  );
  const internalPairs: InternalPair[] = [];
  const usedCr = new Set<string>();
  for (const dr of jepInternalDr) {
    const match = jepInternalCr.find(
      (cr) => !usedCr.has(cr.docno) && Math.abs(cr.amt + dr.amt) < 0.02
    );
    if (match) {
      usedCr.add(match.docno);
      internalPairs.push({ dr, cr: match });
    }
  }

  // Step 7: Period totals
  const onpAllDr = onpU2.reduce((a, o) => a + (o.amt > 0 ? o.amt : 0), 0);
  const onpClrDr = onpU2
    .filter((o) => !o.isOpen && o.amt > 0)
    .reduce((a, o) => a + o.amt, 0);
  const onpOpenDr = onpOpenU2.reduce((a, o) => a + o.amt, 0);
  const jepAllU2Dr = jepU2.reduce((a, j) => a + (j.amt > 0 ? j.amt : 0), 0);
  const jepClrU2Dr = jepU2
    .filter((j) => !j.isOpen && j.amt > 0)
    .reduce((a, j) => a + j.amt, 0);
  const jepOpenNet =
    jepOpenU2.reduce((a, j) => a + j.amt, 0) +
    jepOpen1A.reduce((a, j) => a + j.amt, 0);

  // Step 8: Counts
  const agreedCount = rows.filter((r) => r.status === "agreed").length;
  const timingCount = rows.filter((r) => r.status === "timing-onp").length;
  const r1Count = rows.filter((r) => r.status === "r1").length;
  const diffCount = rows.filter((r) => r.status === "diff").length;
  const timingAmt = rows
    .filter((r) => r.status === "timing-onp")
    .reduce((a, r) => a + r.onpAmt, 0);

  return {
    rows,
    keyDate,
    jepTimingAhead,
    jepTrulyNew,
    internalPairs,
    onpAllDr,
    onpClrDr,
    onpOpenDr,
    jepAllU2Dr,
    jepClrU2Dr,
    jepOpenNet,
    onpU2Count: onpU2.length,
    jepU2Count: jepU2.length,
    agreedCount,
    timingCount,
    r1Count,
    diffCount,
    timingAmt,
  };
}

// ─── Bank Statement Reconciliation ────────────────────────────

export function reconcileStmt(
  onpStmt: BankStmtRow[],
  jepStmt: BankStmtRow[]
): StmtReconResult {
  // Step 1: Totals
  const onpCr = onpStmt.filter((s) => s.pm === "C").reduce((a, s) => a + s.amt, 0);
  const onpDr = onpStmt.filter((s) => s.pm === "D").reduce((a, s) => a + Math.abs(s.amt), 0);
  const jepCr = jepStmt.filter((s) => s.pm === "C").reduce((a, s) => a + s.amt, 0);
  const jepDr = jepStmt.filter((s) => s.pm === "D").reduce((a, s) => a + Math.abs(s.amt), 0);
  const crDiff = Math.round((jepCr - onpCr) * 100) / 100;
  const drDiff = Math.round((jepDr - onpDr) * 100) / 100;

  // Step 2: Index by bank ref
  const onpByRef = new Map<string, BankStmtRow[]>();
  const jepByRef = new Map<string, BankStmtRow[]>();
  for (const s of onpStmt) {
    const arr = onpByRef.get(s.bankRef) || [];
    arr.push(s);
    onpByRef.set(s.bankRef, arr);
  }
  for (const s of jepStmt) {
    const arr = jepByRef.get(s.bankRef) || [];
    arr.push(s);
    jepByRef.set(s.bankRef, arr);
  }

  // Step 3: Sweep detection
  const sweepRefs = new Set(
    onpStmt.filter((s) => s.extTrans === "CAMTACCBSWEP").map((s) => s.bankRef).filter(Boolean)
  );
  const jepSweepRefs = new Set(
    jepStmt.filter((s) => s.extTrans === "NCMS").map((s) => s.bankRef).filter(Boolean)
  );

  // Step 4: Batch reconciliation (NONREF)
  const obsRefSet = new Set(onpByRef.keys());
  const jbsRefSet = new Set(jepByRef.keys());

  const onpNonrefItems = onpByRef.get("NONREF") || [];
  const onpNonrefCrAmt = onpNonrefItems
    .filter((s) => s.pm === "C")
    .reduce((a, s) => a + s.amt, 0);

  const jepOnlyRefs = [...jbsRefSet].filter(
    (r) => !obsRefSet.has(r) && !jepSweepRefs.has(r)
  );
  const jepOnlyCrAmt = jepOnlyRefs.reduce((a, r) => {
    const items = jepByRef.get(r) || [];
    return a + items.filter((s) => s.pm === "C").reduce((b, s) => b + s.amt, 0);
  }, 0);
  const batchReconciled = Math.abs(onpNonrefCrAmt - jepOnlyCrAmt) < 0.01;

  // Step 5: Sweep totals
  const onpSweepDrAmt = [...sweepRefs].reduce((a, r) => {
    const items = onpByRef.get(r) || [];
    return a + items.filter((s) => s.pm === "D").reduce((b, s) => b + Math.abs(s.amt), 0);
  }, 0);
  const jepSweepDrAmt = [...jepSweepRefs].reduce((a, r) => {
    const items = jepByRef.get(r) || [];
    return a + items.filter((s) => s.pm === "D").reduce((b, s) => b + Math.abs(s.amt), 0);
  }, 0);
  const sweepReconciled = Math.abs(onpSweepDrAmt - jepSweepDrAmt) < 0.01;

  // Step 6: Detail rows
  const allRefs = new Set([...onpByRef.keys(), ...jepByRef.keys()]);
  const detailRows: StmtDetailRow[] = [];

  for (const ref of allRefs) {
    const oItems = onpByRef.get(ref) || [];
    const jItems = jepByRef.get(ref) || [];
    const oAmt = oItems.reduce((a, s) => a + s.amt, 0);
    const jAmt = jItems.reduce((a, s) => a + s.amt, 0);
    const diff = Math.round((Math.abs(oAmt) - Math.abs(jAmt)) * 100) / 100;
    const primary = oItems[0] || jItems[0];

    let matchStatus: string;
    if (ref === "NONREF") {
      matchStatus = batchReconciled ? "batch-ok" : "nonref";
    } else if (sweepRefs.has(ref)) {
      matchStatus = sweepReconciled ? "sweep-ok" : "onp-only";
    } else if (jepSweepRefs.has(ref)) {
      matchStatus = sweepReconciled ? "sweep-ok" : "jep-only";
    } else if (batchReconciled && !oItems.length) {
      matchStatus = "batch-ok";
    } else if (!oItems.length) {
      matchStatus = "jep-only";
    } else if (!jItems.length) {
      matchStatus = "onp-only";
    } else if (Math.abs(diff) < 0.01) {
      matchStatus = "matched";
    } else {
      matchStatus = "diff";
    }

    detailRows.push({
      ref,
      oItems,
      jItems,
      oAmt,
      jAmt,
      diff,
      matchStatus,
      date: primary?.date || primary?.valueDate || "",
      extTrans: primary?.extTrans || "",
      pm: primary?.pm || "",
    });
  }

  // Step 7: Sort
  const sortOrder: Record<string, number> = {
    diff: 0, "jep-only": 1, "onp-only": 2, nonref: 3, matched: 4, "batch-ok": 5, "sweep-ok": 6,
  };
  detailRows.sort((a, b) => {
    const sa = sortOrder[a.matchStatus] ?? 7;
    const sb = sortOrder[b.matchStatus] ?? 7;
    if (sa !== sb) return sa - sb;
    return a.date.localeCompare(b.date);
  });

  // Step 8: Counts
  const matchedRefs = detailRows.filter((r) => r.matchStatus === "matched").length;
  const onpOnlyCount = detailRows.filter((r) => r.matchStatus === "onp-only").length;
  const jepOnlyCount = detailRows.filter((r) => r.matchStatus === "jep-only").length;
  const batchOkCount = detailRows.filter((r) => r.matchStatus === "batch-ok").length;
  const sweepOkCount = detailRows.filter((r) => r.matchStatus === "sweep-ok").length;

  const fullyReconciled =
    onpOnlyCount === 0 &&
    jepOnlyCount === 0 &&
    detailRows.filter((r) => r.matchStatus === "diff").length === 0;

  return {
    onpCr, onpDr, jepCr, jepDr, crDiff, drDiff,
    onpCount: onpStmt.length,
    jepCount: jepStmt.length,
    matchedRefs, onpOnlyCount, jepOnlyCount, batchOkCount, sweepOkCount,
    batchReconciled, sweepReconciled, fullyReconciled,
    onpNonrefCrAmt, jepOnlyCrAmt, onpSweepDrAmt, jepSweepDrAmt,
    detailRows,
  };
}

// ─── Combined runner ──────────────────────────────────────────

export interface BankClearingInput {
  onpGL: OnpGLRow[];
  jepGL: JepGLRow[];
  keyDate: string;
  onpStmt?: BankStmtRow[];
  jepStmt?: BankStmtRow[];
}

export function runBankClearing(input: BankClearingInput): BankClearingResult {
  const gl = reconcileGL(input.onpGL, input.jepGL, input.keyDate);

  let stmt: StmtReconResult | null = null;
  if (input.onpStmt?.length && input.jepStmt?.length) {
    stmt = reconcileStmt(input.onpStmt, input.jepStmt);
  }

  return { ...gl, stmt };
}
