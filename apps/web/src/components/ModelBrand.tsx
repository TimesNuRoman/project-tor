import type { ReactNode } from 'react';
import { agyModelLabel, bridgeModelId, zedModelLabel } from '@panel/core';

export type Brand =
  | 'minimax'
  | 'pollinations'
  | 'openai'
  | 'deepseek'
  | 'local'
  | 'antigravity'
  | 'zed'
  | 'generic';

/** Официальные логотипы из GitHub: MiniMax-AI/cli (assets/logo.png),
 *  pollinations/pollinations (frontend/public/icon-512.png), brand/organizations. */
const LOGO: Record<Brand, string> = {
  minimax: '/brand/minimax-mark.png',
  pollinations: '/brand/pollinations-icon.png',
  openai: '/brand/openai.svg',
  deepseek: '/brand/deepseek.svg',
  local: '',
  antigravity: '',
  zed: '',
  generic: ''
};

export function brandOf(model: string): Brand {
  const id = model.toLowerCase();
  if (id.startsWith('local/')) return 'local';
  if (id.startsWith('antigravity/')) return 'antigravity';
  if (id.startsWith('zed/')) return 'zed';
  if (id.startsWith('pollinations/')) {
    return id.includes('openai') || id.includes('gpt') ? 'openai' : 'pollinations';
  }
  if (id.includes('deepseek')) return 'deepseek';
  if (id.includes('minimax')) return 'minimax';
  return 'generic';
}

/** Короткая подпись: версия модели без длинного имени провайдера. */
export function shortModel(model: string): string {
  if (model.startsWith('local/')) {
    const file = model.slice('local/'.length).replace(/\.gguf$/i, '');
    const base = file.split(/[-_]/).slice(0, 2).join('-');
    return base.charAt(0).toUpperCase() + base.slice(1);
  }
  if (model.startsWith('antigravity/')) {
    return agyModelLabel(bridgeModelId(model));
  }
  if (model.startsWith('zed/')) {
    return zedModelLabel(bridgeModelId(model));
  }
  const id = model.startsWith('pollinations/')
    ? model.slice('pollinations/'.length)
    : model;
  const table: Record<string, string> = {
    'openai-fast': 'Fast',
    'gpt-oss': 'GPT-OSS',
    'gpt-oss-20b': 'GPT-20B',
    'MiniMax-M4-Highspeed': 'M4 HS',
    'MiniMax-M4': 'M4',
    'MiniMax-M3.1-Flash': 'M3.1F',
    'MiniMax-M3': 'M3',
    'MiniMax-M2.7': 'M2.7',
    'MiniMax-M2.5': 'M2.5',
    'MiniMax-M2.1': 'M2.1',
    'DeepSeek-Flash': 'DS Flash'
  };
  if (table[id]) return table[id];
  return id.replace(/^minimax-/i, '');
}

export function BrandMark({
  brand,
  size = 16
}: {
  brand: Brand;
  size?: number;
}) {
  const src = LOGO[brand];
  if (brand === 'antigravity') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="brand-mark brand-antigravity">
        <path
          d="M4 19.5 12 4l8 15.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="15.2" r="2.2" fill="currentColor" />
      </svg>
    );
  }
  if (brand === 'zed') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="brand-mark brand-zed">
        <path
          d="M5 5.2h14L8.6 18.8H19"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (brand === 'local') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="brand-mark brand-local">
        <circle cx="12" cy="12" r="5.6" stroke="currentColor" strokeWidth="1.75" />
        <path
          d="M12 4.2v3.4M12 16.4v3.4M4.2 12h3.4M16.4 12h3.4"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="1.6" fill="#FF4D2E" />
      </svg>
    );
  }
  if (!src) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="brand-mark">
        <path
          d="M12 4l7 4v8l-7 4-7-4V8z"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <img
      className={'brand-mark brand-' + brand}
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
    />
  );
}

export type { ReactNode };
