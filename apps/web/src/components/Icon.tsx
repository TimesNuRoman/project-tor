import type { CSSProperties, ReactNode } from 'react';

/**
 * Система иконок Project Tor v2.0: сетка 24 px, штрих 1.6, скруглённые торцы,
 * поле 18 px (форма не ближе 3 px к краю), один акцент #FF4D2E — смысловое ядро
 * знака («что здесь главное»). 18 знаков листа 06 — точная геометрия листа,
 * остальные собраны по тем же правилам.
 */
/* Акцент-ядро: по умолчанию фирменный #FF4D2E, но на акцентной подложке становится белым
   (переменную --icon-accent задаёт плитка или проп accent). */
const ACCENT = 'var(--icon-accent, #FF4D2E)';

const P: Record<string, ReactNode> = {
  cursor: <path d="M5.8 3.4l12.2 8.2-5.4 1.2-2.2 5.4z" />,
  hand: (
    <>
      <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11" />
      <path d="M12 10.5V4.5a1.5 1.5 0 0 1 3 0V11" />
      <path d="M15 11V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6v-3a1.5 1.5 0 0 1 3 0" />
    </>
  ),
  window: (
    <>
      <rect x="3.4" y="4.6" width="17.2" height="14.8" rx="2.8" />
      <path d="M3.4 9.2h17.2" />
      <circle cx="6.9" cy="6.9" r="1" fill={ACCENT} stroke="none" />
    </>
  ),
  frame: (
    <path d="M3.6 9V5.4a1.8 1.8 0 0 1 1.8-1.8H9M15 3.6h3.6a1.8 1.8 0 0 1 1.8 1.8V9M20.4 15v3.6a1.8 1.8 0 0 1-1.8 1.8H15M9 20.4H5.4a1.8 1.8 0 0 1-1.8-1.8V15" />
  ),
  square: <rect x="4" y="4" width="16" height="16" rx="2.6" />,
  circle: <circle cx="12" cy="12" r="8" />,
  line: <path d="M5 19L19 5" />,
  type: (
    <>
      <path d="M5.4 6.4V5h13.2v1.4M12 5v14" />
      <path d="M9.2 19h5.6" stroke={ACCENT} />
    </>
  ),
  image: (
    <>
      <rect x="3.4" y="4.2" width="17.2" height="15.6" rx="2.6" />
      <circle cx="8.6" cy="9.4" r="1.5" fill={ACCENT} stroke="none" />
      <path d="M4.4 17.2l4.8-4.6 3.8 3.6 2.6-2.4 4.4 4.2" />
    </>
  ),
  file: (
    <>
      <path d="M7 3.2h6.4L18.8 8.6V19.8a1.2 1.2 0 0 1-1.2 1.2H7a1.2 1.2 0 0 1-1.2-1.2V4.4A1.2 1.2 0 0 1 7 3.2z" />
      <path d="M13.4 3.2v5.4h5.4" />
      <path d="M9.2 12.6h6.4" />
      <path d="M9.2 16.2h4.2" stroke={ACCENT} />
    </>
  ),
  plus: <path d="M12 5.2v13.6M5.2 12h13.6" />,
  pencil: (
    <>
      <path d="M4.4 19.6h3.9L19.1 8.8a2.7 2.7 0 0 0-3.9-3.9L4.4 15.7z" />
      <path d="M13.3 6.8l3.9 3.9" stroke={ACCENT} />
    </>
  ),
  edit: (
    <>
      <path d="M4.4 19.6h3.9L19.1 8.8a2.7 2.7 0 0 0-3.9-3.9L4.4 15.7z" />
      <path d="M13.3 6.8l3.9 3.9" stroke={ACCENT} />
    </>
  ),
  calendar: (
    <>
      <rect x="3.6" y="5.2" width="16.8" height="15.2" rx="2.4" />
      <path d="M3.6 10.2h16.8" />
      <path d="M8.4 3v3.6M15.6 3v3.6" />
      <circle cx="12" cy="15.2" r="1.6" fill={ACCENT} stroke="none" />
    </>
  ),
  link: (
    <>
      <path d="M10.2 13.8a3.6 3.6 0 0 0 5.1 0l2.9-2.9a3.6 3.6 0 0 0-5.1-5.1l-1.1 1.1" />
      <path d="M13.8 10.2a3.6 3.6 0 0 0-5.1 0l-2.9 2.9a3.6 3.6 0 0 0 5.1 5.1l1.1-1.1" stroke={ACCENT} />
    </>
  ),
  flask: (
    <>
      <path d="M10 3.4v5.6L4.6 18.2A1.9 1.9 0 0 0 6.3 21h11.4a1.9 1.9 0 0 0 1.7-2.8L14 9V3.4" />
      <path d="M9 3.4h6" />
      <path d="M7.4 15h9.2" stroke={ACCENT} />
    </>
  ),
  layers: (
    <>
      <path d="M12 3.4l8.4 4.4L12 12.2 3.6 7.8z" />
      <path d="M4.6 12.4L12 16.3l7.4-3.9" />
      <path d="M4.6 16.4L12 20.3l7.4-3.9" stroke={ACCENT} />
    </>
  ),
  map: (
    <>
      <path d="M3.6 6.6l5.2-2.2 6.4 2.2 5.2-2.2v13l-5.2 2.2-6.4-2.2-5.2 2.2z" />
      <path d="M8.8 4.4v13" />
      <path d="M15.2 6.6v13" />
      <circle cx="12" cy="11.2" r="1.7" fill={ACCENT} stroke="none" />
    </>
  ),
  aim: (
    <>
      <circle cx="12" cy="12" r="7.8" />
      <path d="M12 2.8v3.4M12 17.8v3.4M2.8 12h3.4M17.8 12h3.4" />
      <circle cx="12" cy="12" r="1.9" fill={ACCENT} stroke="none" />
    </>
  ),
  sliders: (
    <>
      <path d="M3.4 7.2h3.2M11.6 7.2h9M3.4 12h8.2M16.8 12h3.8M3.4 16.8h2.4M10.4 16.8h10.2" />
      <circle cx="9" cy="7.2" r="2.4" />
      <circle cx="14.2" cy="12" r="2.4" stroke={ACCENT} />
      <circle cx="7.8" cy="16.8" r="2.4" />
    </>
  ),
  upload: (
    <>
      <path d="M4.4 14.6v4.2a1.6 1.6 0 0 0 1.6 1.6h12a1.6 1.6 0 0 0 1.6-1.6v-4.2" />
      <path d="M12 15.4V4" />
      <path d="M8 8l4-4 4 4" stroke={ACCENT} />
    </>
  ),
  download: (
    <>
      <path d="M4.4 14.6v4.2a1.6 1.6 0 0 0 1.6 1.6h12a1.6 1.6 0 0 0 1.6-1.6v-4.2" />
      <path d="M12 3.8v11.4" />
      <path d="M8 11.2l4 4 4-4" stroke={ACCENT} />
    </>
  ),
  export: (
    <>
      <path d="M4.4 14.6v4.2a1.6 1.6 0 0 0 1.6 1.6h12a1.6 1.6 0 0 0 1.6-1.6v-4.2" />
      <path d="M12 15.4V4" />
      <path d="M8 8l4-4 4 4" stroke={ACCENT} />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 7.2V12l3.4 2.1" stroke={ACCENT} />
    </>
  ),
  measure: (
    <>
      <rect x="2.6" y="8.2" width="18.8" height="7.6" rx="2" />
      <path d="M6.8 8.2v2.6M10.4 8.2v1.8M18 8.2v2.6" />
      <path d="M14.2 8.2v3.6" stroke={ACCENT} />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.2" r="3.8" />
      <path d="M4.8 20.4a7.2 7.2 0 0 1 14.4 0" stroke={ACCENT} />
    </>
  ),
  agents: (
    <>
      <circle cx="9.2" cy="8.6" r="3.4" />
      <path d="M2.8 20.4a6.4 6.4 0 0 1 12.8 0" />
      <path d="M16 5.5a3.4 3.4 0 0 1 0 6.4" stroke={ACCENT} />
      <path d="M17.8 20.4a6.4 6.4 0 0 0-2.3-4.7" stroke={ACCENT} />
    </>
  ),
  bell: (
    <>
      <path d="M6.6 16.2c1.1-1.3 1.3-2.9 1.3-6.5a4.1 4.1 0 0 1 8.2 0c0 3.6.2 5.2 1.3 6.5z" />
      <path d="M9.8 19.2a2.3 2.3 0 0 0 4.4 0" />
      <circle cx="18.4" cy="5.6" r="2.1" fill={ACCENT} stroke="none" />
    </>
  ),
  monitor: (
    <>
      <rect x="3.4" y="4.4" width="17.2" height="11.6" rx="2.4" />
      <path d="M12 16v4M9 20h6" stroke={ACCENT} />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="6.6" />
      <path d="M12 2.9v2.4M12 18.7v2.4M2.9 12h2.4M18.7 12h2.4M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7" />
      <circle cx="12" cy="12" r="2.8" stroke={ACCENT} />
    </>
  ),
  chat: (
    <>
      <path d="M4.6 5.4h14.8a1.6 1.6 0 0 1 1.6 1.6v8.2a1.6 1.6 0 0 1-1.6 1.6h-8.6L6 20.2v-3.4H4.6A1.6 1.6 0 0 1 3 15.2V7a1.6 1.6 0 0 1 1.6-1.6z" />
      <circle cx="8.6" cy="11.1" r="1.25" fill={ACCENT} stroke="none" />
      <circle cx="12.4" cy="11.1" r="1.25" fill={ACCENT} stroke="none" />
      <circle cx="16.2" cy="11.1" r="1.25" fill={ACCENT} stroke="none" />
    </>
  ),
  arrowUp: <path d="M12 19.2V4.8M6.2 10.6L12 4.8l5.8 5.8" />,
  arrowLeft: <path d="M19.2 12H4.8M10.6 6.2L4.8 12l5.8 5.8" />,
  arrowRight: <path d="M4.8 12h14.4M13.4 6.2L19.2 12l-5.8 5.8" />,
  search: (
    <>
      <circle cx="10.8" cy="10.8" r="6.6" />
      <path d="M15.6 15.6l4.8 4.8" stroke={ACCENT} />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="3.8" stroke={ACCENT} />
      <path d="M12 2.9v2.3M12 18.8v2.3M2.9 12h2.3M18.8 12h2.3M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6" />
    </>
  ),
  moon: (
    <>
      <path d="M19.8 14.2A8.2 8.2 0 0 1 9.8 4.2a8.2 8.2 0 1 0 10 10z" />
      <circle cx="16.6" cy="6.6" r="1.4" fill={ACCENT} stroke="none" />
    </>
  ),
  undo: (
    <>
      <path d="M4.4 11.2h9.4a4.4 4.4 0 0 1 0 8.8H9.2" />
      <path d="M8.2 6.6L3.8 11.2l4.4 4.6" />
    </>
  ),
  redo: (
    <>
      <path d="M19.6 11.2h-9.4a4.4 4.4 0 0 0 0 8.8h4.6" />
      <path d="M15.8 6.6l4.4 4.6-4.4 4.6" />
    </>
  ),
  trash: (
    <>
      <path d="M4.2 6.8h15.6" />
      <path d="M9.4 6.8V5a1.2 1.2 0 0 1 1.2-1.2h2.8A1.2 1.2 0 0 1 14.6 5v1.8" />
      <path d="M6.4 6.8l.9 12.4a1.4 1.4 0 0 0 1.4 1.2h6.6a1.4 1.4 0 0 0 1.4-1.2l.9-12.4" />
      <path d="M10.2 11v5.6" stroke={ACCENT} />
      <path d="M13.8 11v5.6" />
    </>
  ),
  copy: (
    <>
      <rect x="8.8" y="8.8" width="11.2" height="11.2" rx="2.4" />
      <path d="M4.8 15.2V6.2a2 2 0 0 1 2-2h9" />
      <path d="M12.4 12.6h4.2" stroke={ACCENT} />
    </>
  ),
  lock: (
    <>
      <rect x="4.8" y="10.2" width="14.4" height="10.2" rx="2.4" />
      <path d="M8.4 10.2V7.9a3.6 3.6 0 0 1 7.2 0v2.3" />
      <circle cx="12" cy="15.2" r="1.6" fill={ACCENT} stroke="none" />
    </>
  ),
  unlock: (
    <>
      <rect x="4.8" y="10.2" width="14.4" height="10.2" rx="2.4" />
      <path d="M8.4 10.2V7.9a3.6 3.6 0 0 1 6.9-1.3" />
      <circle cx="12" cy="15.2" r="1.6" fill={ACCENT} stroke="none" />
    </>
  ),
  eye: (
    <>
      <path d="M2.9 12S6.2 5.8 12 5.8 21.1 12 21.1 12 17.8 18.2 12 18.2 2.9 12 2.9 12z" />
      <circle cx="12" cy="12" r="2.6" stroke={ACCENT} />
    </>
  ),
  eyeOff: (
    <>
      <path d="M4.2 4.2l15.6 15.6" stroke={ACCENT} />
      <path d="M9.9 5.9A9.6 9.6 0 0 1 12 5.8c5.8 0 9.1 6.2 9.1 6.2a16 16 0 0 1-3.2 3.9M6.4 8A15.5 15.5 0 0 0 2.9 12S6.2 18.2 12 18.2c1.2 0 2.3-.2 3.3-.6" />
    </>
  ),
  chevronDown: <path d="M6.4 9.2L12 14.8l5.6-5.6" />,
  chevronUp: <path d="M6.4 14.8L12 9.2l5.6 5.6" />,
  expand: (
    <>
      <path d="M4 10V6a2 2 0 0 1 2-2h4M14 4h4a2 2 0 0 1 2 2v4M20 14v4a2 2 0 0 1-2 2h-4M10 20H6a2 2 0 0 1-2-2v-4" />
      <path d="M4.2 4.2l4 4M19.8 4.2l-4 4M19.8 19.8l-4-4M4.2 19.8l4-4" />
    </>
  ),
  collapse: (
    <path d="M9 4v3a2 2 0 0 1-2 2H4M15 4v3a2 2 0 0 0 2 2h3M20 15h-3a2 2 0 0 0-2 2v3M4 15h3a2 2 0 0 1 2 2v3" />
  ),
  expandPanel: (
    <>
      <rect x="3.4" y="4.4" width="17.2" height="15.2" rx="2.8" />
      <path d="M8.2 14.2L12 10.4l3.8 3.8" stroke={ACCENT} />
    </>
  ),
  collapsePanel: (
    <>
      <rect x="3.4" y="4.4" width="17.2" height="15.2" rx="2.8" />
      <path d="M8.2 9.8L12 13.6l3.8-3.8" stroke={ACCENT} />
    </>
  ),
  command: (
    <path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z" />
  ),
  alignLeft: (
    <>
      <path d="M4.4 3.6v16.8" stroke={ACCENT} />
      <path d="M8 8h11.4M8 13h7.6M8 18h10.2" />
    </>
  ),
  alignCenter: (
    <>
      <path d="M12 3.6v16.8" stroke={ACCENT} />
      <path d="M5.6 8h12.8M8.2 13h7.6M6.4 18h11.2" />
    </>
  ),
  alignRight: (
    <>
      <path d="M19.6 3.6v16.8" stroke={ACCENT} />
      <path d="M4.6 8h11.4M8.4 13h7.6M5.8 18h10.2" />
    </>
  ),
  alignTop: (
    <>
      <path d="M3.6 4.4h16.8" stroke={ACCENT} />
      <path d="M8.2 8.4v11.2M12 8.4v7.6M15.8 8.4v9.6" />
    </>
  ),
  alignMiddle: (
    <>
      <path d="M3.6 12h16.8" stroke={ACCENT} />
      <path d="M8.2 6v12M12 8.4v7.2M15.8 5.2v13.6" />
    </>
  ),
  alignBottom: (
    <>
      <path d="M3.6 19.6h16.8" stroke={ACCENT} />
      <path d="M8.2 4.4v11.2M12 8v7.6M15.8 5.8v9.6" />
    </>
  ),
  textLeft: <path d="M4.4 6.4h15.2M4.4 12h10M4.4 17.6h12.6" />,
  textCenter: <path d="M4.4 6.4h15.2M7 12h10M5.7 17.6h12.6" />,
  textRight: <path d="M4.4 6.4h15.2M9.6 12h10M6.8 17.6h12.6" />,
  corner: (
    <>
      <path d="M4.4 19.6V10.4a6 6 0 0 1 6-6h9.2" />
      <circle cx="4.4" cy="19.6" r="1.5" fill={ACCENT} stroke="none" />
    </>
  ),
  stroke: (
    <>
      <path d="M4 12h16" stroke={ACCENT} />
      <path d="M4 8v8M20 8v8" />
    </>
  ),
  distribute: (
    <>
      <path d="M4.2 4v16M19.8 4v16" />
      <rect x="8.8" y="8.2" width="6.4" height="7.6" rx="1.8" stroke={ACCENT} />
    </>
  ),
  toFront: (
    <>
      <path d="M12 3.4l8.4 4.3L12 12 3.6 7.7z" stroke={ACCENT} />
      <path d="M4.6 12.2L12 16l7.4-3.8M4.6 16.2L12 20l7.4-3.8" />
    </>
  ),
  toBack: (
    <>
      <path d="M12 3.4l8.4 4.3L12 12 3.6 7.7z" />
      <path d="M4.6 12.2L12 16l7.4-3.8" />
      <path d="M4.6 16.2L12 20l7.4-3.8" stroke={ACCENT} />
    </>
  ),
  sparkles: (
    <>
      <path d="M10 3.4l1.9 4.9 4.9 1.9-4.9 1.9L10 17l-1.9-4.9L3.2 10.2l4.9-1.9z" />
      <path d="M18 13.8l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" stroke={ACCENT} />
    </>
  ),
  grid: (
    <>
      <rect x="3.4" y="3.4" width="7.2" height="7.2" rx="2" fill={ACCENT} stroke="none" />
      <rect x="13.4" y="3.4" width="7.2" height="7.2" rx="2" />
      <rect x="3.4" y="13.4" width="7.2" height="7.2" rx="2" />
      <rect x="13.4" y="13.4" width="7.2" height="7.2" rx="2" />
    </>
  ),
  home: (
    <>
      <path d="M3.4 10.8L12 3.8l8.6 7" />
      <path d="M5.6 9.4v10.2h12.8V9.4" />
      <path d="M9.8 19.6v-5.4h4.4v5.4" stroke={ACCENT} />
    </>
  ),
  logout: (
    <>
      <path d="M14.4 5.2H7.2a2 2 0 0 0-2 2v9.6a2 2 0 0 0 2 2h7.2" />
      <path d="M16.6 8.4l3.6 3.6-3.6 3.6M20.2 12H10" stroke={ACCENT} />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M9.4 9.4a2.7 2.7 0 0 1 5.2.9c0 1.8-2.6 2.3-2.6 4" />
      <circle cx="12" cy="17.3" r="1.3" fill={ACCENT} stroke="none" />
    </>
  ),
  code: (
    <>
      <path d="M9 8.2l-4 3.8 4 3.8M15 8.2l4 3.8-4 3.8" />
      <path d="M13.4 6.4l-2.8 11.2" stroke={ACCENT} />
    </>
  ),
  folder: (
    <>
      <path d="M3.4 7.4a2 2 0 0 1 2-2h3.2l2 2.4h7.9a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2z" />
      <path d="M3.4 11.4h17.2" stroke={ACCENT} />
    </>
  ),
  minus: <path d="M5.2 12h13.6" />,
  check: <path d="M4.8 12.4l4.6 4.6L19.2 6.8" />,
  mic: (
    <>
      <rect x="9.2" y="3.4" width="5.6" height="10.4" rx="2.8" />
      <path d="M5.4 11.4a6.6 6.6 0 0 0 13.2 0" />
      <path d="M12 18v2.8M9.2 20.8h5.6" />
      <path d="M12 6.8v3.2" stroke={ACCENT} />
    </>
  ),
  model: (
    <>
      <rect x="6.6" y="6.6" width="10.8" height="10.8" rx="2.6" />
      <rect x="9.6" y="9.6" width="4.8" height="4.8" rx="1.4" stroke={ACCENT} />
      <path d="M9.2 3.2v3.4M14.8 3.2v3.4M9.2 17.4v3.4M14.8 17.4v3.4M3.2 9.2h3.4M3.2 14.8h3.4M17.4 9.2h3.4M17.4 14.8h3.4" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 7.4v5.4" stroke={ACCENT} />
      <circle cx="12" cy="16.4" r="1.2" fill={ACCENT} stroke="none" />
    </>
  ),
  resizeHorizontal: (
    <>
      <path d="M4.6 12h14.8" stroke={ACCENT} />
      <path d="M8.2 8.2L4.4 12l3.8 3.8M15.8 8.2L19.6 12l-3.8 3.8" />
    </>
  ),
  resizeVertical: (
    <>
      <path d="M12 4.6v14.8" stroke={ACCENT} />
      <path d="M8.2 8.2L12 4.4l3.8 3.8M8.2 15.8L12 19.6l3.8-3.8" />
    </>
  ),
  rotate: (
    <>
      <path d="M19.4 12a7.4 7.4 0 1 1-2.1-5.2" />
      <path d="M19.6 4.4v4.4h-4.4" stroke={ACCENT} />
    </>
  ),
  group: (
    <>
      <rect x="4" y="4" width="11.2" height="11.2" rx="2.4" />
      <rect x="8.8" y="8.8" width="11.2" height="11.2" rx="2.4" stroke={ACCENT} />
    </>
  ),
  ungroup: (
    <>
      <rect x="3.6" y="3.6" width="7.2" height="7.2" rx="2" stroke={ACCENT} />
      <rect x="13.2" y="13.2" width="7.2" height="7.2" rx="2" />
    </>
  ),
  pause: (
    <>
      <path d="M9.2 5.2v13.6M14.8 5.2v13.6" />
    </>
  ),
  play: <path d="M7.4 4.8l11.2 7.2-11.2 7.2z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="2.2" />,
  brush: (
    <>
      <path d="M19.4 4.2a2 2 0 0 1 0 2.8l-8.2 8.2-2.8-2.8 8.2-8.2a2 2 0 0 1 2.8 0z" />
      <path d="M9.4 12.4c-2.2.2-3.8 1.8-3.8 3.8 0 1.5-.8 2.5-2 3.2 2.8.6 6.8 0 7.8-3.2" stroke={ACCENT} />
    </>
  ),
  polygon: <path d="M12 3.4l7.4 4.3v8.6L12 20.6l-7.4-4.3V7.7z" />,
  star: <path d="M12 3.6l2.5 5.4 5.9.8-4.3 4.1 1 5.9-5.1-2.8-5.1 2.8 1-5.9-4.3-4.1 5.9-.8z" />,
  flipH: (
    <>
      <path d="M12 3.4v17.2" stroke={ACCENT} />
      <path d="M9.4 7.2L4.6 12l4.8 4.8z" />
      <path d="M14.6 7.2l4.8 4.8-4.8 4.8z" />
    </>
  ),
  flipV: (
    <>
      <path d="M3.4 12h17.2" stroke={ACCENT} />
      <path d="M7.2 9.4L12 4.6l4.8 4.8z" />
      <path d="M7.2 14.6l4.8 4.8 4.8-4.8z" />
    </>
  ),
  replace: (
    <>
      <path d="M4.4 12a7.8 7.8 0 0 1 13.3-5.5l2.3 2.3" />
      <path d="M20 4.4v4.4h-4.4" stroke={ACCENT} />
      <path d="M19.6 12a7.8 7.8 0 0 1-13.3 5.5L4 15.2" />
      <path d="M4 19.6v-4.4h4.4" />
    </>
  ),
  crop: (
    <>
      <path d="M6.4 3.4v14.2h14.2" />
      <path d="M3.4 6.4h14.2v14.2" />
    </>
  ),
  rotateLeft: (
    <>
      <path d="M4.4 10.2a7.8 7.8 0 1 1 2.2 6" />
      <path d="M4.4 4.6v5.6h5.6" stroke={ACCENT} />
    </>
  ),
  rotateRight: (
    <>
      <path d="M19.6 10.2a7.8 7.8 0 1 0-2.2 6" />
      <path d="M19.6 4.6v5.6h-5.6" stroke={ACCENT} />
    </>
  ),
  more: (
    <>
      <circle cx="5.2" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="18.8" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  pin: (
    <>
      <path d="M9 3.6h6l-1 4.6 2.6 2.6v2H7.4v-2l2.6-2.6z" />
      <path d="M12 13v7.4" stroke={ACCENT} />
    </>
  ),
  library: (
    <>
      <rect x="3.8" y="4.4" width="3.8" height="15.2" rx="1.2" />
      <rect x="9" y="4.4" width="3.8" height="15.2" rx="1.2" />
      <path d="M14.6 5.8l3.4-1 3.8 14.6-3.4 1z" stroke={ACCENT} />
    </>
  ),
  printer: (
    <>
      <path d="M7.2 9.2V4.4h9.6v4.8" />
      <rect x="3.8" y="9.2" width="16.4" height="7.8" rx="2.2" />
      <path d="M7 14.4h10v5.4H7z" />
      <circle cx="16.8" cy="12.2" r="1.1" fill={ACCENT} stroke="none" />
    </>
  ),
  close: <path d="M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6" />,
  phone: (
    <>
      <path d="M7.9 4.6H5.4c-.9 0-1.6.8-1.5 1.7.6 7.7 5.1 12.2 12.8 12.8.9.1 1.7-.6 1.7-1.5v-2.5l-3.7-1.1-1.6 1.8a13.7 13.7 0 0 1-6.1-6.1l1.8-1.6z" />
      <path d="M14.6 4.8a5 5 0 0 1 4.6 4.6" stroke={ACCENT} />
    </>
  ),
  speaker: (
    <>
      <path d="M4.4 9.6h3.2l4.2-3.8v12.4l-4.2-3.8H4.4z" />
      <path d="M15.2 9.2a4 4 0 0 1 0 5.6M17.6 6.8a7.4 7.4 0 0 1 0 10.4" stroke={ACCENT} />
    </>
  ),
  cloud: (
    <>
      <path d="M7.4 18.6h9.4a4 4 0 0 0 .7-7.94A6 6 0 0 0 5.9 9.8a4.45 4.45 0 0 0 1.5 8.8z" />
      <path d="M12 11.4v5M9.8 14.2L12 16.4l2.2-2.2" stroke={ACCENT} />
    </>
  ),
  drive: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <circle cx="12" cy="12" r="2.2" fill={ACCENT} stroke="none" />
      <path d="M12 3.8a8.2 8.2 0 0 1 7.1 4.1M4.9 16.1A8.2 8.2 0 0 0 12 20.2" />
    </>
  ),
  github: (
    <>
      <path d="M9.2 20.2v-2.4c-3.1.7-3.8-1.4-4.1-2-.3-.7-.9-1.5-1.7-1.9M14.8 20.2v-2.6c0-.7.1-1.1-.4-1.6 2.4-.3 4.5-1.3 4.5-5.4a4.2 4.2 0 0 0-1.2-3c.2-.6.3-1.7-.1-3 0 0-1-.3-3.2 1.2a11 11 0 0 0-4.8 0C7.4 2.5 6.4 2.8 6.4 2.8c-.4 1.3-.3 2.4-.1 3a4.2 4.2 0 0 0-1.2 3c0 4.1 2.1 5.1 4.5 5.4-.4.4-.6.9-.6 1.6v2.6" />
      <circle cx="8.2" cy="17.2" r="1" fill={ACCENT} stroke="none" />
    </>
  ),
  hosting: (
    <>
      <rect x="3.6" y="4.2" width="16.8" height="6.4" rx="1.8" />
      <rect x="3.6" y="13.4" width="16.8" height="6.4" rx="1.8" />
      <circle cx="7.2" cy="7.4" r="1" fill={ACCENT} stroke="none" />
      <path d="M10.4 7.4h6.4M7.2 16.6h9.6" />
    </>
  ),
  telegram: (
    <>
      <path d="M20.3 3.9 3.4 10.4c-.8.3-.8 1.4 0 1.7l4.1 1.4 1.5 4.7c.2.7 1.1.9 1.6.4l2.1-2 3.9 2.9c.6.4 1.4.1 1.6-.6l2.9-14c.2-.9-.7-1.6-1.5-1.3z" />
      <path d="M7.5 13.5 20.3 3.9" stroke={ACCENT} />
    </>
  ),
  sandbox: (
    <>
      <path d="M4 7.6 12 3.6l8 4v8.8l-8 4-8-4z" />
      <path d="M4 7.6 12 11.4l8-3.8M12 11.4v9" />
      <path d="M7.2 13.4 9 14.8l-1.8 1.4" stroke={ACCENT} />
    </>
  ),
  instagram: (
    <>
      <rect x="3.4" y="3.4" width="17.2" height="17.2" rx="5" />
      <circle cx="12" cy="12" r="4.1" />
      <circle cx="17.1" cy="6.9" r="1.05" fill={ACCENT} stroke="none" />
    </>
  ),
  threads: (
    <>
      <path d="M12 20.8c-4.6 0-7.8-3.2-7.8-8.8s3.2-8.8 7.8-8.8c3.5 0 6 1.8 7 4.8" />
      <path d="M20.6 14.3c-.3 1.9-1.6 3.4-3.9 3.4-2.4 0-3.9-1.6-4-3.6-.1-2 1.5-3.5 4-3.5 1.5 0 2.9.4 3.9 1" />
      <path d="M16.7 14.2v2.3c0 .9.5 1.4 1.3 1.4" stroke={ACCENT} />
    </>
  ),
  vk: (
    <>
      <rect x="3.4" y="4.4" width="17.2" height="15.2" rx="4.2" />
      <path d="M7.4 9l2.4 6.2L12.2 9" />
      <path d="M14.2 9v6.2M14.2 12l2.8-3M14.2 12l3 3.2" stroke={ACCENT} />
    </>
  ),
  tiktok: (
    <>
      <path d="M13.4 4.2v10.6a3.4 3.4 0 1 1-3-3.4" />
      <path d="M13.4 6.2c1 1.7 2.4 2.7 4.4 2.9" />
      <circle cx="10.4" cy="14.8" r="1" fill={ACCENT} stroke="none" />
    </>
  )
};

export type IconName = keyof typeof P;

export default function Icon({
  name,
  size = 20,
  strokeWidth = 1.6,
  className,
  accent
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  /** Цвет смыслового ядра (по умолчанию #FF4D2E); на акцентной плитке передают '#ffffff'. */
  accent?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={accent ? ({ ['--icon-accent']: accent } as CSSProperties) : undefined}
      aria-hidden="true"
    >
      {P[name]}
    </svg>
  );
}
