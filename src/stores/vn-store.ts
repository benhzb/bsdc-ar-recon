import { create } from "zustand";
import type { VNReconResult } from "@/engines/vn-tax";

interface VNState {
  result: VNReconResult | null;
  running: boolean;
  setResult: (result: VNReconResult) => void;
  setRunning: (running: boolean) => void;
  clear: () => void;
}

export const useVNStore = create<VNState>((set) => ({
  result: null,
  running: false,
  setResult: (result) => set({ result, running: false }),
  setRunning: (running) => set({ running }),
  clear: () => set({ result: null }),
}));
