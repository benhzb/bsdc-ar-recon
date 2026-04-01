"use client";

import { cn } from "@/lib/format";

interface Tab {
  id: string;
  label: string;
  count?: number;
}

interface TabsProps {
  tabs: Tab[];
  active: string;
  onChange: (id: string) => void;
  className?: string;
}

export default function Tabs({ tabs, active, onChange, className }: TabsProps) {
  return (
    <div
      className={cn(
        "flex gap-1 border-b border-border overflow-x-auto",
        className
      )}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            "px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors relative",
            active === tab.id
              ? "text-cyan"
              : "text-text-muted hover:text-text-dim"
          )}
        >
          <span className="flex items-center gap-2">
            {tab.label}
            {tab.count != null && (
              <span
                className={cn(
                  "px-1.5 py-0.5 rounded-full text-[10px] font-mono",
                  active === tab.id
                    ? "bg-cyan-dim text-cyan"
                    : "bg-surface-2 text-text-muted"
                )}
              >
                {tab.count}
              </span>
            )}
          </span>
          {active === tab.id && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-cyan rounded-t" />
          )}
        </button>
      ))}
    </div>
  );
}
