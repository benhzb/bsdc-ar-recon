import { create } from "zustand";
import type { FileType } from "@/lib/constants";
import type { FileMeta } from "@/db/schema";

export interface UploadedFile {
  meta: FileMeta;
  status: "parsing" | "ready" | "error";
  error?: string;
}

interface DataState {
  files: UploadedFile[];
  loading: boolean;

  // Actions
  addFile: (f: UploadedFile) => void;
  updateFile: (id: string, update: Partial<UploadedFile>) => void;
  removeFile: (id: string) => void;
  setFiles: (files: UploadedFile[]) => void;
  setLoading: (loading: boolean) => void;
  clearAll: () => void;

  // Derived
  getFilesByType: (type: FileType) => UploadedFile[];
  hasFileType: (type: FileType) => boolean;
}

export const useDataStore = create<DataState>((set, get) => ({
  files: [],
  loading: false,

  addFile: (f) => set((s) => ({ files: [...s.files, f] })),

  updateFile: (id, update) =>
    set((s) => ({
      files: s.files.map((f) =>
        f.meta.id === id ? { ...f, ...update } : f
      ),
    })),

  removeFile: (id) =>
    set((s) => ({ files: s.files.filter((f) => f.meta.id !== id) })),

  setFiles: (files) => set({ files }),

  setLoading: (loading) => set({ loading }),

  clearAll: () => set({ files: [] }),

  getFilesByType: (type) => get().files.filter((f) => f.meta.type === type),

  hasFileType: (type) =>
    get().files.some((f) => f.meta.type === type && f.status === "ready"),
}));
