import { create } from 'zustand';

/** Состояние открытия студии «Векторная анимация». */
interface AnimUiState {
  open: boolean;
  setOpen: (v: boolean) => void;
}

export const useAnimUi = create<AnimUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

/** Открыть студию анимации. */
export function openAnimStudio(): void {
  useAnimUi.getState().setOpen(true);
}

/** Закрыть студию анимации. */
export function closeAnimStudio(): void {
  useAnimUi.getState().setOpen(false);
}
