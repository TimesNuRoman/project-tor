import { create } from 'zustand';

/** Видимость чата Довуда поверх приложения. Открывается с экрана «Проекты»
 *  кнопкой «Начать работу», закрывается свайпом/тапом по ручке или по фону. */
interface DavydStore {
  open: boolean;
  setOpen(v: boolean): void;
}

export const useDavyd = create<DavydStore>((set) => ({
  open: false,
  setOpen: (open) => set({ open })
}));

export function openDavyd(): void {
  useDavyd.setState({ open: true });
}

export function closeDavyd(): void {
  useDavyd.setState({ open: false });
}
