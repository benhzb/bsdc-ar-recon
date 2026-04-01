import { create } from "zustand";
import type { TWReconResult, CompareMode } from "@/engines/tw-tax";

interface TWState {
  result: TWReconResult | null;
  compareMode: CompareMode;
  tolerance: number;
  periodShift: number;
  anyPeriod: boolean;
  tvaOnly: boolean;
  running: boolean;

  setResult: (result: TWReconResult) => void;
  setCompareMode: (mode: CompareMode) => void;
  setTolerance: (t: number) => void;
  setPeriodShift: (s: number) => void;
  setAnyPeriod: (a: boolean) => void;
  setTvaOnly: (t: boolean) => void;
  setRunning: (r: boolean) => void;
  clear: () => void;
}

export const useTWStore = create<TWState>((set) => ({
  result: null,
  compareMode: "ALL",
  tolerance: 0.02,
  periodShift: 3,
  anyPeriod: false,
  tvaOnly: true,
  running: false,

  setResult: (result) => set({ result, running: false }),
  setCompareMode: (compareMode) => set({ compareMode }),
  setTolerance: (tolerance) => set({ tolerance }),
  setPeriodShift: (periodShift) => set({ periodShift }),
  setAnyPeriod: (anyPeriod) => set({ anyPeriod }),
  setTvaOnly: (tvaOnly) => set({ tvaOnly }),
  setRunning: (running) => set({ running }),
  clear: () => set({ result: null }),
}));
