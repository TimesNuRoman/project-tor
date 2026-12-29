import { create } from 'zustand';
import { trackFeatureUse } from './usageStats';

/** Состояние окна «Компоненты макета». */
interface KitUiState {
  open: boolean;
  setOpen: (v: boolean) => void;
}

export const useKitUi = create<KitUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

/** Открыть окно компонентов макета. */
export function openKitSheet(): void {
  trackFeatureUse('kit:open');
  useKitUi.getState().setOpen(true);
}

/** Закрыть окно компонентов макета. */
export function closeKitSheet(): void {
  useKitUi.getState().setOpen(false);
}
