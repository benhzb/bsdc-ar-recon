import { cn } from "@/lib/format";

type Accent = "cyan" | "green" | "amber" | "red" | "purple" | "magenta" | "blue" | "teal";

const ACCENT_BORDER: Record<Accent, string> = {
  cyan: "border-r-cyan",
  green: "border-r-green",
  amber: "border-r-amber",
  red: "border-r-red",
  purple: "border-r-purple",
  magenta: "border-r-magenta",
  blue: "border-r-blue",
  teal: "border-r-teal",
};

const ACCENT_TEXT: Record<Accent, string> = {
  cyan: "text-cyan",
  green: "text-green",
  amber: "text-amber",
  red: "text-red",
  purple: "text-purple",
  magenta: "text-magenta",
  blue: "text-blue",
  teal: "text-teal",
};

interface StatCardProps {
  label: string;
  value: string | number;
  accent?: Accent;
  subtitle?: string;
  className?: string;
}

export default function StatCard({
  label,
  value,
  accent = "cyan",
  subtitle,
  className,
}: StatCardProps) {
  return (
    <div
      className={cn(
        "bg-surface border border-border rounded-lg p-4 border-r-2",
        ACCENT_BORDER[accent],
        className
      )}
    >
      <div className="text-xs text-text-muted uppercase tracking-wider mb-1">
        {label}
      </div>
      <div className={cn("text-2xl font-mono font-bold", ACCENT_TEXT[accent])}>
        {value}
      </div>
      {subtitle && (
        <div className="text-xs text-text-muted mt-1">{subtitle}</div>
      )}
    </div>
  );
}
