import { create } from "zustand";
import type { BankClearingResult } from "@/engines/bank-clearing";

interface BankState {
  result: BankClearingResult | null;
  keyDate: string;
  running: boolean;

  setResult: (result: BankClearingResult) => void;
  setKeyDate: (kd: string) => void;
  setRunning: (running: boolean) => void;
  clear: () => void;
}

export const useBankStore = create<BankState>((set) => ({
  result: null,
  keyDate: "",
  running: false,

  setResult: (result) => set({ result, running: false }),
  setKeyDate: (keyDate) => set({ keyDate }),
  setRunning: (running) => set({ running }),
  clear: () => set({ result: null }),
}));
