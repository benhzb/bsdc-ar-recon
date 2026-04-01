"use client";

import { cn } from "@/lib/format";

interface FilterOption {
  id: string;
  label: string;
  count?: number;
}

interface FilterBarProps {
  options: FilterOption[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
}

export default function FilterBar({
  options,
  active,
  onChange,
  className,
}: FilterBarProps) {
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {options.map((opt) => (
        <button
          key={opt.id}
          onClick={() => onChange(opt.id)}
          className={cn(
            "px-3 py-1.5 rounded-full text-xs font-medium transition-colors",
            active === opt.id
              ? "bg-cyan text-bg"
              : "bg-surface-2 text-text-dim hover:bg-border hover:text-text"
          )}
        >
          {opt.label}
          {opt.count != null && (
            <span className="ml-1.5 opacity-70">{opt.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}
