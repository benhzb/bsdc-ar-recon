import { create } from "zustand";
import type { ARReconResult, BaseMode } from "@/engines/ar-recon";

interface ARState {
  result: ARReconResult | null;
  base: BaseMode;
  threshold: number;
  selectedDocTypes: Set<string>;
  running: boolean;

  setResult: (result: ARReconResult) => void;
  setBase: (base: BaseMode) => void;
  setThreshold: (threshold: number) => void;
  setSelectedDocTypes: (dt: Set<string>) => void;
  setRunning: (running: boolean) => void;
  clear: () => void;
}

export const useARStore = create<ARState>((set) => ({
  result: null,
  base: "brim-open",
  threshold: 0.01,
  selectedDocTypes: new Set(["H1", "U1"]),
  running: false,

  setResult: (result) => set({ result, running: false }),
  setBase: (base) => set({ base }),
  setThreshold: (threshold) => set({ threshold }),
  setSelectedDocTypes: (dt) => set({ selectedDocTypes: dt }),
  setRunning: (running) => set({ running }),
  clear: () => set({ result: null }),
}));
