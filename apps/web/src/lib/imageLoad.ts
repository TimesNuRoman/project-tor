/**
 * Загрузка картинки для попиксельной обработки.
 *
 * Прямо из внешнего URL пиксели не достать: canvas становится
 * «испорченным» (tainted), и getImageData падает. Поэтому внешний
 * адрес сначала скачивается через fetch и превращается в blob —
 * blob уже наш, и пиксели читаются свободно.
 *
 * Вторая причина скачивания: подписанные ссылки картинок живут
 * недолго и потом перестают открываться. Скачанный blob от этого
 * не зависит.
 */

export interface LoadedImage {
  img: HTMLImageElement;
  /** Освободить временный адрес — вызывать после отрисовки. */
  release: () => void;
}

/**
 * Адрес картинки через прокси сервера.
 *
 * Нужен для серверов без CORS: напрямую браузер их не читает,
 * а сервер скачает и отдаст байтами.
 */
export function proxyImageUrl(url: string): string {
  const base = (typeof localStorage !== 'undefined' && localStorage.getItem('panel.serverUrl')) || '';
  if (!base) return url;
  return base.replace(/\/$/, '') + '/api/image/proxy?url=' + encodeURIComponent(url);
}

/** Загрузка без crossOrigin — для своих адресов (data:, blob:). */
function loadPlain(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('не загрузилась'));
    img.src = src;
  });
}

/** Загрузка с требованием CORS — иначе пиксели недоступны. */
function loadCors(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('не загрузилась'));
    img.src = src;
  });
}

/**
 * Готовит картинку к обработке пикселей.
 *
 * Порядок: свой адрес → скачивание в blob → прямая загрузка с CORS.
 * Последний шаг — для серверов, которые отдают CORS, но не проходят
 * через fetch (редко, но бывает).
 */
export async function loadImageForPixels(src: string): Promise<LoadedImage> {
  const trimmed = (src ?? '').trim();
  if (!trimmed) throw new Error('у картинки нет адреса');

  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return { img: await loadPlain(trimmed), release: () => {} };
  }

  // 1. Скачиваем: blob даёт и пиксели, и защиту от протухания ссылки.
  try {
    const res = await fetch(trimmed, { mode: 'cors', credentials: 'omit' });
    if (res.ok) {
      const blob = await res.blob();
      if (blob.type.startsWith('image/')) {
        const objUrl = URL.createObjectURL(blob);
        try {
          const img = await loadPlain(objUrl);
          return { img, release: () => URL.revokeObjectURL(objUrl) };
        } catch {
          URL.revokeObjectURL(objUrl);
        }
      }
    }
  } catch {
    /* нет CORS или сеть недоступна — пробуем напрямую */
  }

  // 2. Прямая загрузка: сработает, только если сервер отдаёт CORS.
  try {
    return { img: await loadCors(trimmed), release: () => {} };
  } catch {
    /* идём дальше — пробуем прокси */
  }

  // 3. Прокси через сервер: спасает серверы без CORS.
  const proxied = proxyImageUrl(trimmed);
  if (proxied !== trimmed) {
    try {
      // Прокси требует авторизации — берём токен из хранилища.
      const token = (typeof localStorage !== 'undefined' && localStorage.getItem('panel.token')) || '';
      const res = await fetch(proxied, {
        credentials: 'omit',
        headers: token ? { authorization: 'Bearer ' + token } : {}
      });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.type.startsWith('image/')) {
          const objUrl = URL.createObjectURL(blob);
          try {
            const img = await loadPlain(objUrl);
            return { img, release: () => URL.revokeObjectURL(objUrl) };
          } catch {
            URL.revokeObjectURL(objUrl);
          }
        }
      }
    } catch {
      /* сервер недоступен — сообщаем понятно */
    }
  }

  throw new Error(
    'картинка недоступна: ссылка истекла или сервер не разрешает обработку — загрузите файл вручную'
  );
}

/**
 * Скачивает картинку в data URL — чтобы положить её в документ
 * навсегда: подписанная ссылка протухнет, а картинка останется.
 */
export async function toDataUrl(src: string, maxBytes = 12 * 1024 * 1024): Promise<string | null> {
  const trimmed = (src ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:')) return trimmed;
  try {
    const res = await fetch(trimmed, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') || blob.size > maxBytes) return null;
    return await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => resolve('');
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}
