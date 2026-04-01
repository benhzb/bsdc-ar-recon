/**
 * GL Export parser — FAGLL03H exports from ONP and JEP
 *
 * ONP GL: Assignment is the key matching field
 * JEP GL: Reference Key 3 is the key matching field
 */

export interface OnpGLRow {
  gl: string;
  bank: string;
  docno: string;
  refkey: string;
  assign: string;    // Assignment — matching key
  docdate: string;
  ccy: string;
  amt: number;
  type: string;      // U2, H2, 1A, 2A, AB, etc.
  offset: string;
  clrdate: string;
  clrdoc: string;
  creadate: string;
  refkey1: string;
  isOpen: boolean;
}

export interface JepGLRow {
  gl: string;
  rk3: string;       // Reference Key 3 — matching key
  type: string;
  ccy: string;
  amt: number;
  rk1: string;
  rk2: string;
  assign: string;
  docno: string;
  offset: string;
  clrdate: string;
  clrdoc: string;
  creadate: string;
  text: string;
  isOpen: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────

function fa(s: string | undefined): number | null {
  if (!s) return null;
  const v = parseFloat(s.replace(/,/g, "").replace(/\s/g, ""));
  return isNaN(v) ? null : v;
}

function isGL8(s: string): boolean {
  return /^\d{8}$/.test(s);
}

function dateToTup(d: string): [number, number, number] {
  if (!d) return [9999, 99, 99];
  const parts = d.split(".");
  if (parts.length !== 3) return [9999, 99, 99];
  // YYYY.MM.DD or DD.MM.YYYY
  const a = parseInt(parts[0]), b = parseInt(parts[1]), c = parseInt(parts[2]);
  if (a > 1000) return [a, b, c];  // YYYY.MM.DD
  return [c, b, a];                 // DD.MM.YYYY
}

function dateLte(a: string, b: string): boolean {
  const [ay, am, ad] = dateToTup(a);
  const [by, bm, bd] = dateToTup(b);
  return ay < by || (ay === by && (am < bm || (am === bm && ad <= bd)));
}

function openAtKey(clrdate: string, docdate: string, kd: string): boolean {
  if (!kd) return !clrdate;
  if (docdate && !dateLte(docdate, kd)) return false;
  return !clrdate || !dateLte(clrdate, kd);
}

// ─── Column mapper ───────────────────────────────────────────

function colMap(
  hdr: string[],
  defs: Record<string, string[]>
): Record<string, number> {
  const result: Record<string, number> = {};
  const lower = hdr.map((h) => h.toLowerCase().trim());

  for (const [key, aliases] of Object.entries(defs)) {
    for (const alias of aliases) {
      const idx = lower.indexOf(alias.toLowerCase());
      if (idx >= 0) {
        result[key] = idx;
        break;
      }
    }
    if (result[key] === undefined) result[key] = -1;
  }
  return result;
}

function g(fields: string[], idx: number): string {
  return idx >= 0 ? (fields[idx] || "").trim() : "";
}

// ─── ONP GL Parser ────────────────────────────────────────────

export function parseONPGL(text: string, keyDate: string): OnpGLRow[] {
  const lines = text.split(/\r?\n/);

  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const upper = lines[i].toUpperCase();
    if (
      (upper.includes("G/L ACCT") || upper.includes("G/L ACCOUNT")) &&
      upper.includes("HOUSE BANK")
    ) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  const hdr = lines[headerIdx].split("\t").map((h) => h.trim());
  const c = colMap(hdr, {
    gl: ["G/L Acct", "G/L Account"],
    bank: ["House Bank"],
    docno: ["DocumentNo"],
    refkey: ["Reference Key"],
    assign: ["Assignment"],
    docdate: ["Doc. Date", "Doc Date"],
    ccy: ["CCodeCurr"],
    amt: ["Doc Curr Value", "DC Value", "DCValue"],
    type: ["Type"],
    offset: ["OffsetAcct", "Offset Account"],
    clrdate: ["Clearing"],
    clrdoc: ["Clrng doc."],
    creadate: ["Created On", "Entry Date"],
    refkey1: ["Ref. Key 1"],
  });

  const rows: OnpGLRow[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const f = lines[i].split("\t");
    if (f.length < 4) continue;

    const gl = g(f, c.gl);
    if (!isGL8(gl)) continue;

    const amt = fa(g(f, c.amt));
    if (amt === null) continue;

    const clrdate = g(f, c.clrdate);
    const docdate = g(f, c.docdate);

    rows.push({
      gl,
      bank: g(f, c.bank),
      docno: g(f, c.docno),
      refkey: g(f, c.refkey),
      assign: g(f, c.assign),
      docdate,
      ccy: g(f, c.ccy) || "USD",
      amt,
      type: g(f, c.type),
      offset: g(f, c.offset),
      clrdate,
      clrdoc: g(f, c.clrdoc),
      creadate: g(f, c.creadate),
      refkey1: g(f, c.refkey1),
      isOpen: openAtKey(clrdate, docdate, keyDate),
    });
  }

  return rows;
}

// ─── JEP GL Parser ────────────────────────────────────────────

export function parseJEPGL(text: string, keyDate: string): JepGLRow[] {
  const lines = text.split(/\r?\n/);

  let headerIdx = -1;
  for (let i = 0; i < Math.min(lines.length, 20); i++) {
    const upper = lines[i].toUpperCase();
    if (
      (upper.includes("G/L ACCT") || upper.includes("G/L ACCOUNT")) &&
      upper.includes("REFERENCE KEY 3")
    ) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) return [];

  const hdr = lines[headerIdx].split("\t").map((h) => h.trim());
  const c = colMap(hdr, {
    gl: ["G/L Acct", "G/L Account"],
    rk3: ["Reference Key 3"],
    type: ["Type"],
    ccy: ["CCodeCurr"],
    amt: ["DC Value", "CC Value"],
    rk1: ["Ref. Key 1"],
    rk2: ["Ref. Key 2", "Ref.key 2"],
    assign: ["Assignment"],
    docno: ["DocumentNo"],
    offset: ["OffsetAcct", "Offset Account"],
    clrdate: ["Clearing"],
    clrdoc: ["Clrng doc."],
    creadate: ["Created On", "Entry Date"],
    text: ["Text"],
  });

  const rows: JepGLRow[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const f = lines[i].split("\t");
    if (f.length < 4) continue;

    const gl = g(f, c.gl);
    if (!isGL8(gl)) continue;

    const amt = fa(g(f, c.amt));
    if (amt === null) continue;

    const clrdate = g(f, c.clrdate);

    rows.push({
      gl,
      rk3: g(f, c.rk3),
      type: g(f, c.type),
      ccy: g(f, c.ccy) || "USD",
      amt,
      rk1: g(f, c.rk1),
      rk2: g(f, c.rk2),
      assign: g(f, c.assign),
      docno: g(f, c.docno),
      offset: g(f, c.offset),
      clrdate,
      clrdoc: g(f, c.clrdoc),
      creadate: g(f, c.creadate),
      text: g(f, c.text),
      isOpen: openAtKey(clrdate, "", keyDate),
    });
  }

  return rows;
}
