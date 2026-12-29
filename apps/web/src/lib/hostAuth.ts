/**
 * Токен владельца компьютера (личный сервер Project Tor в десктоп-приложении).
 *
 * Сервер в host-режиме выдаёт его только с этого компьютера (POST /api/host/session),
 * без входа в аккаунт. Этим токеном пользуются синхронизация проектов (hostSync),
 * рабочая среда проекта (wsApi) и подключение к серверу (devStudio) — терминал,
 * файлы, тесты и git доступны сразу, без регистрации.
 */
import { getServerUrl } from './api';

const TOKEN_KEY = 'panel.hostToken';

/** Адрес, для которого сервер уже ответил «host-режима нет»: не дёргаем его снова. */
let deniedFor = '';

function readStored(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

/** Забыть сохранённый токен (например, после 401 — сервер сменил секрет). */
export function clearHostToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* нет доступа к localStorage */
  }
}

/**
 * Токен владельца компьютера или null, если сервер не в host-режиме / недоступен.
 * force — перезапросить у сервера, даже если токен уже был.
 */
export async function hostToken(force = false): Promise<string | null> {
  const cached = readStored();
  if (cached && !force) return cached;
  if (!force && deniedFor === getServerUrl()) return null;
  try {
    const res = await fetch(getServerUrl() + '/api/host/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    });
    if (!res.ok) {
      deniedFor = getServerUrl();
      return null;
    }
    const text = await res.text();
    let data: { token?: string } = {};
    try {
      data = JSON.parse(text) as { token?: string };
    } catch {
      // Статический хостинг отвечает index.html на любой /api/* — host-режима здесь нет.
      deniedFor = getServerUrl();
      return null;
    }
    if (!data?.token) {
      deniedFor = getServerUrl();
      return null;
    }
    try {
      localStorage.setItem(TOKEN_KEY, data.token);
    } catch {
      /* нет места — токен останется в памяти на этот запрос */
    }
    deniedFor = '';
    return data.token;
  } catch {
    return null;
  }
}
