import { create } from 'zustand';
import type { Document } from '@panel/core';

export interface ExportTarget {
  title: string;
  doc: Document;
  projectId?: string | null;
}

interface ExportUi {
  target: ExportTarget | null;
  open(target: ExportTarget): void;
  close(): void;
}

export const useExportUi = create<ExportUi>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null })
}));

export function openExportDialog(target: ExportTarget): void {
  useExportUi.setState({ target });
}
