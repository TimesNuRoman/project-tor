// GET /download — редирект сразу на файл последнего установщика.
// Так кнопка «Скачать» на лендинге всегда отдаёт свежую сборку.
import { latestRelease, primaryAsset, RELEASES_PAGE } from './_lib/release.js';

async function go(env) {
  try {
    const rel = await latestRelease(env);
    const asset = primaryAsset(rel);
    if (asset) return Response.redirect(asset.url, 302);
  } catch { /* упадём на страницу релизов */ }
  return Response.redirect(RELEASES_PAGE, 302);
}

export const onRequestGet = ({ env }) => go(env);
export const onRequestHead = ({ env }) => go(env);
