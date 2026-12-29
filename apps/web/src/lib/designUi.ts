import { create } from 'zustand';

/** Состояние открытия модального окна плагина. */
interface SheetUiState {
  open: boolean;
  setOpen: (v: boolean) => void;
}

/** Окно «Бренд-бук». */
export const useBrandBookUi = create<SheetUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

/** Окно «Дизайн-код». */
export const useDesignCodeUi = create<SheetUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

/** Открыть окно «Бренд-бук». */
export function openBrandBook(): void {
  useBrandBookUi.getState().setOpen(true);
}

/** Закрыть окно «Бренд-бук». */
export function closeBrandBook(): void {
  useBrandBookUi.getState().setOpen(false);
}

/** Открыть окно «Дизайн-код». */
export function openDesignCode(): void {
  useDesignCodeUi.getState().setOpen(true);
}

/** Закрыть окно «Дизайн-код». */
export function closeDesignCode(): void {
  useDesignCodeUi.getState().setOpen(false);
}

/** Окно «Дизайнерские композиции». */
export const useCompositionUi = create<SheetUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

/** Открыть окно «Дизайнерские композиции». */
export function openComposition(): void {
  useCompositionUi.getState().setOpen(true);
}

/** Закрыть окно «Дизайнерские композиции». */
export function closeComposition(): void {
  useCompositionUi.getState().setOpen(false);
}

/** Окно «Подложки для фото». */
export const useBackdropUi = create<SheetUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

/** Открыть окно «Подложки для фото». */
export function openBackdrop(): void {
  useBackdropUi.getState().setOpen(true);
}

/** Закрыть окно «Подложки для фото». */
export function closeBackdrop(): void {
  useBackdropUi.getState().setOpen(false);
}

/** Окно «Кастомизация шрифта». */
export const useLetteringUi = create<SheetUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

/** Открыть окно «Кастомизация шрифта». */
export function openLettering(): void {
  useLetteringUi.getState().setOpen(true);
}

/** Закрыть окно «Кастомизация шрифта». */
export function closeLettering(): void {
  useLetteringUi.getState().setOpen(false);
}

/** Окно «Генератор шрифтов». */
export const useFontGenUi = create<SheetUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

/** Открыть окно «Генератор шрифтов». */
export function openFontGen(): void {
  useFontGenUi.getState().setOpen(true);
}

/** Закрыть окно «Генератор шрифтов». */
export function closeFontGen(): void {
  useFontGenUi.getState().setOpen(false);
}

/** Окно «Пост из Instagram → скилл». */
export const useInstaUi = create<SheetUiState>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

/** Открыть окно «Пост из Instagram → скилл». */
export function openInsta(): void {
  useInstaUi.getState().setOpen(true);
}

/** Закрыть окно «Пост из Instagram → скилл». */
export function closeInsta(): void {
  useInstaUi.getState().setOpen(false);
}
