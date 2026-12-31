/**
 * Значения, вшитые в сборку сервера для установщика: OAuth-приложения Project Tor
 * (Cloudflare и GitHub). В исходниках их нет — build-server.mjs подставляет их
 * из переменных окружения сборки (GitHub Actions secrets) через esbuild define.
 * Переменные окружения в рантайме по-прежнему важнее встроенных значений.
 */
declare const __PANEL_BUILT_ENV__: Record<string, string> | undefined;

const ENV: Record<string, string> =
  typeof __PANEL_BUILT_ENV__ !== 'undefined' && __PANEL_BUILT_ENV__ ? __PANEL_BUILT_ENV__ : {};

/** Встроенное значение по умолчанию (пусто в dev-режиме). */
export function builtEnv(name: string): string {
  return String(ENV[name] ?? '').trim();
}
