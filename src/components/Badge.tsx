import { cn } from "@/lib/format";

type Variant =
  | "match"
  | "break"
  | "warn"
  | "info"
  | "muted"
  | "cyan"
  | "purple"
  | "magenta"
  | "teal";

const STYLES: Record<Variant, string> = {
  match: "bg-green-dim text-green",
  break: "bg-red-dim text-red",
  warn: "bg-amber-dim text-amber",
  info: "bg-blue-dim text-blue",
  muted: "bg-surface-2 text-text-muted",
  cyan: "bg-cyan-dim text-cyan",
  purple: "bg-purple-dim text-purple",
  magenta: "bg-magenta-dim text-magenta",
  teal: "bg-teal-dim text-teal",
};

interface BadgeProps {
  variant: Variant;
  children: React.ReactNode;
  className?: string;
  dot?: boolean;
}

export default function Badge({
  variant,
  children,
  className,
  dot,
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap",
        STYLES[variant],
        className
      )}
    >
      {dot && (
        <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />
      )}
      {children}
    </span>
  );
}
