import type { ReactNode } from 'react';
import { agyModelLabel, bridgeModelId, zedModelLabel } from '@panel/core';

export type Brand =
  | 'minimax'
  | 'pollinations'
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'deepseek'
  | 'openrouter'
  | 'groq'
  | 'xai'
  | 'cloudflare'
  | 'custom'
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
  anthropic: '',
  google: '',
  deepseek: '/brand/deepseek.svg',
  openrouter: '',
  groq: '',
  xai: '',
  cloudflare: '',
  custom: '',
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
  if (id.startsWith('openai/')) return 'openai';
  if (id.startsWith('anthropic/')) return 'anthropic';
  if (id.startsWith('google/')) return 'google';
  if (id.startsWith('deepseek/')) return 'deepseek';
  if (id.startsWith('openrouter/')) return 'openrouter';
  if (id.startsWith('groq/')) return 'groq';
  if (id.startsWith('xai/')) return 'xai';
  if (id.startsWith('cloudflare/')) return 'cloudflare';
  if (id.startsWith('custom/')) return 'custom';
  if (id.includes('claude')) return 'anthropic';
  if (id.includes('gemini')) return 'google';
  if (id.includes('deepseek')) return 'deepseek';
  if (id.includes('minimax')) return 'minimax';
  if (id.includes('gpt') || /^o[134]/.test(id)) return 'openai';
  if (id.includes('grok')) return 'xai';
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
  const slash = model.indexOf('/');
  const head = slash > 0 ? model.slice(0, slash).toLowerCase() : '';
  const known = ['openai', 'anthropic', 'google', 'deepseek', 'openrouter', 'groq', 'xai', 'cloudflare', 'custom'];
  let id = model.startsWith('pollinations/') ? model.slice('pollinations/'.length) : model;
  if (known.includes(head)) {
    id = model.slice(slash + 1);
    if (head === 'openrouter' && id.includes('/')) id = id.split('/').pop() ?? id;
  }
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
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    className: 'brand-mark brand-' + brand,
    'aria-hidden': true as const
  };
  if (brand === 'antigravity') {
    return (
      <svg {...common}>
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
      <svg {...common}>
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
      <svg {...common}>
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
  if (brand === 'anthropic') {
    return (
      <svg {...common}>
        <path
          d="M12 4.2v15.6M4.2 12h15.6M6.5 6.5l11 11M17.5 6.5l-11 11"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="2.4" fill="currentColor" />
      </svg>
    );
  }
  if (brand === 'google') {
    return (
      <svg {...common}>
        <path
          d="M12 3.8c.7 4.2 2.8 6.3 7.2 7.2-4.4.9-6.5 3-7.2 7.2-.7-4.2-2.8-6.3-7.2-7.2 4.4-.9 6.5-3 7.2-7.2Z"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (brand === 'openrouter') {
    return (
      <svg {...common}>
        <path
          d="M4.5 12h4.2l3 4.2h7.8M8.7 12l3-4.2h7.8M17.8 5.6 20 7.8l-2.2 2.2M17.8 13.8 20 16l-2.2 2.2"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (brand === 'groq') {
    return (
      <svg {...common}>
        <path
          d="M13.4 3.8 6.8 13h4.6l-1 7.2L17.2 11h-4.6l.8-7.2Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (brand === 'xai') {
    return (
      <svg {...common}>
        <path
          d="M5 5l14 14M19 5 5 19"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (brand === 'cloudflare') {
    return (
      <svg {...common}>
        <path
          d="M7.6 17.6h8.9a3.1 3.1 0 0 0 .4-6.18 4.9 4.9 0 0 0-9.4-1.3A3.7 3.7 0 0 0 7.6 17.6Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M9.2 20.2h6.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (brand === 'custom') {
    return (
      <svg {...common}>
        <rect x="4.2" y="5" width="15.6" height="14" rx="2.6" stroke="currentColor" strokeWidth="1.75" />
        <path
          d="M8.4 9.4 6.2 12l2.2 2.6M15.6 9.4l2.2 2.6-2.2 2.6M13.2 8.6l-2.4 6.8"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  const src = LOGO[brand];
  if (!src) {
    return (
      <svg {...common}>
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
