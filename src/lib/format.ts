const numFmt = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numFmtWhole = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

export function fmtNum(n: number | null | undefined): string {
  if (n == null || isNaN(n)) return "—";
  return numFmt.format(n);
}

export function fmtWhole(n: number | null | undefined): string {
  if (n == null || isNaN(n)) return "—";
  return numFmtWhole.format(n);
}

export function fmtPct(n: number | null | undefined): string {
  if (n == null || isNaN(n)) return "—";
  return `${n.toFixed(2)}%`;
}

export function fmtDate(d: string | null | undefined): string {
  if (!d) return "—";
  // Handle YYYYMMDD, YYYY.MM.DD, DD.MM.YYYY
  const clean = d.replace(/\D/g, "");
  if (clean.length !== 8) return d;

  // Detect DD.MM.YYYY (day > 12 in first two chars)
  if (d.includes(".") && parseInt(d.substring(0, 2)) > 12) {
    return d; // Already readable
  }
  // YYYYMMDD → YYYY-MM-DD
  return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
}

export function fmtFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}
