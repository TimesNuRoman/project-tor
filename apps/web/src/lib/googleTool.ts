/**
 * Инструмент агента «google»: Gmail, Google Drive, Google Поиск (Custom Search),
 * Search Console, Analytics 4 и PageSpeed Insights через личный сервер Project Tor.
 */
import type { ToolSchema } from '@panel/core';
import { GOOGLE_NEED_SETUP, googleAction, type GoogleStatus } from './google';

export const GOOGLE_TOOL_SCHEMA: ToolSchema = {
  name: 'google',
  description:
    'Google-аккаунт пользователя (Интеграции → Google): Gmail, Google Drive, Google Поиск, SEO. ' +
    'action: status | gmail_search | gmail_get | gmail_send | gmail_labels | drive_search | drive_read | drive_upload | drive_mkdir | search | seo_sites | seo_query | seo_inspect | analytics_properties | analytics_report | pagespeed. ' +
    'gmail_search — q (запрос Gmail, напр. «from:boss is:unread»), maxResults; gmail_get — id; gmail_send — to, subject, text (или html), cc, bcc; ' +
    'drive_search — query (имя), folderId, maxResults; drive_read — fileId; drive_upload — name, text или data (base64), mime, parentId; drive_mkdir — name, parentId; ' +
    'search — query, num (1..10), site (домен); seo_sites — список сайтов Search Console; seo_query — siteUrl, dimensions (query,page,country,device,date), startDate/endDate или days (28), rowLimit; ' +
    'seo_inspect — url, siteUrl; analytics_properties — свойства GA4; analytics_report — propertyId, dimensions, metrics, days или startDate/endDate, limit; pagespeed — url, strategy (mobile|desktop).',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | gmail_search | gmail_get | gmail_send | gmail_labels | drive_search | drive_read | drive_upload | drive_mkdir | search | seo_sites | seo_query | seo_inspect | analytics_properties | analytics_report | pagespeed' },
      q: { type: 'string', description: 'Поисковый запрос Gmail (gmail_search)' },
      id: { type: 'string', description: 'id письма (gmail_get)' },
      to: { type: 'string', description: 'Получатель письма (gmail_send)' },
      cc: { type: 'string', description: 'Копия (gmail_send)' },
      bcc: { type: 'string', description: 'Скрытая копия (gmail_send)' },
      subject: { type: 'string', description: 'Тема письма (gmail_send)' },
      text: { type: 'string', description: 'Текст письма (gmail_send) или содержимое файла (drive_upload)' },
      html: { type: 'string', description: 'HTML-тело письма вместо text (gmail_send)' },
      query: { type: 'string', description: 'Поисковый запрос (search) или имя файла (drive_search)' },
      num: { type: 'number', description: 'Сколько результатов поиска Google вернуть (1..10)' },
      site: { type: 'string', description: 'Ограничить поиск доменом (search)' },
      maxResults: { type: 'number', description: 'Сколько писем или файлов вернуть' },
      fileId: { type: 'string', description: 'id файла Google Drive (drive_read, drive_upload)' },
      folderId: { type: 'string', description: 'id папки Google Drive' },
      name: { type: 'string', description: 'Имя файла или папки (drive_upload, drive_mkdir)' },
      mime: { type: 'string', description: 'MIME-тип файла (drive_upload)' },
      data: { type: 'string', description: 'Содержимое файла в base64 (drive_upload)' },
      parentId: { type: 'string', description: 'Родительская папка (drive_upload, drive_mkdir)' },
      siteUrl: { type: 'string', description: 'Сайт в Search Console, напр. https://site.ru/' },
      dimensions: { type: 'string', description: 'Измерения Search Console или Analytics через запятую' },
      metrics: { type: 'string', description: 'Метрики Analytics через запятую (по умолчанию activeUsers,sessions,pageviews)' },
      startDate: { type: 'string', description: 'Начало периода YYYY-MM-DD' },
      endDate: { type: 'string', description: 'Конец периода YYYY-MM-DD' },
      days: { type: 'number', description: 'Сколько последних дней взять (по умолчанию 28)' },
      rowLimit: { type: 'number', description: 'Предел строк Search Console' },
      propertyId: { type: 'string', description: 'Свойство GA4: properties/123456789 или 123456789' },
      limit: { type: 'number', description: 'Предел строк отчёта Analytics' },
      url: { type: 'string', description: 'URL для PageSpeed или проверки индексации' },
      strategy: { type: 'string', description: 'mobile или desktop (pagespeed)' }
    },
    required: ['action']
  }
};

const MAX_OUT = 6500;
function cap(s: string): string {
  const t = String(s ?? '');
  return t.length > MAX_OUT ? t.slice(0, MAX_OUT) + '\n… (обрезано)' : t;
}
function tr(s: unknown, n: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function fmtStatus(st: Record<string, unknown>): string {
  const s = st as unknown as GoogleStatus;
  if (!s.connected && !s.clientId) return GOOGLE_NEED_SETUP;
  const lines: string[] = [];
  if (s.connected) lines.push('Google подключён' + (s.email ? ': ' + s.email : '') + '.');
  else lines.push('Google OAuth настроен, но вход не выполнен — нажми «Войти через Google» в Интеграциях → Google.');
  lines.push('Google Поиск: ' + (s.searchReady ? 'готов (API key и CX заданы)' : 'не настроен — нужны API key и CX.'));
  lines.push('Доступно: gmail_search/gmail_get/gmail_send, drive_search/drive_read/drive_upload, search, seo_sites/seo_query/seo_inspect, analytics_properties/analytics_report, pagespeed.');
  return cap(lines.join('\n'));
}

function fmtResult(action: string, r: Record<string, unknown>): string {
  if (!r.ok) {
    if (r.needSetup) return GOOGLE_NEED_SETUP;
    return 'Google: ' + (String(r.error ?? '') || 'действие не выполнено');
  }
  switch (action) {
    case 'status':
      return fmtStatus(r);
    case 'gmail_search':
    case 'gmail_list': {
      const list = Array.isArray(r.messages) ? (r.messages as Record<string, unknown>[]) : [];
      if (!list.length) return 'Gmail: писем не найдено.';
      return cap(
        'Gmail: найдено ' + list.length + (r.total ? ' из ' + r.total : '') + ' писем.\n' +
          list.map((m, i) => (i + 1) + '. [' + String(m.id ?? '') + '] ' + String(m.subject ?? '') + ' — ' + tr(m.from, 80) + ' · ' + tr(m.date, 40) + '\n   ' + tr(m.snippet, 180)).join('\n')
      );
    }
    case 'gmail_get':
      return cap(
        'Gmail · ' + String(r.subject ?? '') + '\nОт: ' + String(r.from ?? '') + (r.to ? '\nКому: ' + String(r.to) : '') + '\nДата: ' + String(r.date ?? '') +
          (Array.isArray(r.attachments) && r.attachments.length ? '\nВложения: ' + (r.attachments as unknown[]).join(', ') : '') +
          '\n\n' + String(r.text ?? '')
      );
    case 'gmail_send':
      return 'Gmail: письмо отправлено' + (r.id ? ' (id ' + String(r.id) + ')' : '') + '.';
    case 'gmail_labels': {
      const labels = Array.isArray(r.labels) ? (r.labels as Record<string, unknown>[]) : [];
      return 'Gmail ярлыки: ' + labels.map((l) => String(l.name ?? l.id ?? '')).join(', ');
    }
    case 'drive_search':
    case 'drive_list': {
      const files = Array.isArray(r.files) ? (r.files as Record<string, unknown>[]) : [];
      if (!files.length) return 'Google Drive: файлов не найдено.';
      return cap(
        'Google Drive: найдено ' + files.length + ' файлов.\n' +
          files.map((f, i) => (i + 1) + '. [' + String(f.id ?? '') + '] ' + String(f.name ?? '') + ' · ' + String(f.mimeType ?? '') + ' · ' + String(f.modifiedTime ?? '')).join('\n')
      );
    }
    case 'drive_read':
      return cap('Google Drive · ' + String(r.name ?? '') + ' · ' + String(r.mimeType ?? '') + (r.size ? ' · ' + r.size + ' Б' : '') + '\n' + String(r.text ?? r.note ?? ''));
    case 'drive_upload':
      return 'Google Drive: файл загружен — ' + String(r.name ?? '') + ' (id ' + String(r.id ?? '') + ')' + (r.webViewLink ? ' · ' + String(r.webViewLink) : '');
    case 'drive_mkdir':
      return 'Google Drive: папка создана — ' + String(r.name ?? '') + ' (id ' + String(r.id ?? '') + ')';
    case 'search': {
      const items = Array.isArray(r.results) ? (r.results as Record<string, unknown>[]) : [];
      if (!items.length) return 'Google Поиск: ничего не найдено.';
      return cap(
        (r.engine === 'fallback' ? 'Обычный веб-поиск' : 'Google Поиск') + (r.note ? ' (' + String(r.note) + ')' : '') + ':\n' +
          items.map((it, i) => (i + 1) + '. ' + String(it.title ?? '') + ' — ' + String(it.link ?? it.url ?? '') + '\n   ' + tr(it.snippet, 220)).join('\n')
      );
    }
    case 'seo_sites': {
      const sites = Array.isArray(r.sites) ? (r.sites as Record<string, unknown>[]) : [];
      if (!sites.length) return 'Search Console: сайтов нет — проверь, что аккаунт добавлен в Search Console.';
      return 'Search Console: сайты —\n' + sites.map((s) => '· ' + String(s.siteUrl ?? '') + ' (' + String(s.permissionLevel ?? '') + ')').join('\n');
    }
    case 'seo_query': {
      const rows = Array.isArray(r.rows) ? (r.rows as Record<string, unknown>[]) : [];
      if (!rows.length) return 'Search Console: за этот период данных нет.';
      const dims = Array.isArray(r.dimensions) ? (r.dimensions as unknown[]).map(String) : ['query'];
      let out = 'Search Console ' + String(r.siteUrl ?? '') + ' · ' + String(r.startDate ?? '') + ' — ' + String(r.endDate ?? '') + '\n';
      if (dims.length === 1 && dims[0] === 'query' && rows.length === 1) {
        const row = rows[0];
        const vals = Array.isArray(row.keys) ? (row.keys as unknown[]).join(' ') : '';
        return cap(out + 'Итого по запросу «' + vals + '»: кликов ' + String(row.clicks ?? 0) + ', показов ' + String(row.impressions ?? 0) + ', CTR ' + (Number(row.ctr ?? 0) * 100).toFixed(1) + '%, позиция ' + Number(row.position ?? 0).toFixed(1));
      }
      out += rows.map((row, i) => {
        const k = Array.isArray(row.keys) ? (row.keys as unknown[]).map(String).join(' / ') : '';
        return (i + 1) + '. ' + tr(k, 90) + ' — клики ' + String(row.clicks ?? 0) + ', показы ' + String(row.impressions ?? 0) + ', CTR ' + (Number(row.ctr ?? 0) * 100).toFixed(1) + '%, поз. ' + Number(row.position ?? 0).toFixed(1);
      }).join('\n');
      return cap(out);
    }
    case 'seo_inspect':
      return cap(
        'Search Console индексация ' + String(r.inspectionUrl ?? '') + '\n' +
          'Вердикт: ' + String(r.verdict ?? '—') + ' · состояние: ' + String(r.coverageState ?? '—') + ' · робот: ' + String(r.robotsTxtState ?? '—') +
          (r.lastCrawlTime ? '\nПоследнее сканирование: ' + String(r.lastCrawlTime) : '') +
          (r.mobileUsability ? '\nМобильная версия: ' + String(r.mobileUsability) : '')
      );
    case 'analytics_properties': {
      const props = Array.isArray(r.properties) ? (r.properties as Record<string, unknown>[]) : [];
      if (!props.length) return 'Analytics: свойства GA4 не найдены.';
      return 'Analytics 4 свойства:\n' + props.map((p) => '· ' + String(p.displayName ?? '') + ' — ' + String(p.property ?? '') + (p.account ? ' · ' + String(p.account) : '')).join('\n');
    }
    case 'analytics_report': {
      const rows = Array.isArray(r.rows) ? (r.rows as Record<string, unknown>[]) : [];
      if (!rows.length) return 'Analytics: данных за период нет.';
      const dims = Array.isArray(r.dimensions) ? (r.dimensions as unknown[]).map(String) : [];
      const mets = Array.isArray(r.metrics) ? (r.metrics as unknown[]).map(String) : [];
      let out = 'Analytics ' + String(r.property ?? '') + ' · ' + String(r.startDate ?? '') + ' — ' + String(r.endDate ?? '') + ' (' + mets.join(', ') + ')\n';
      if (Array.isArray(r.totals) && (r.totals as unknown[]).length) out += 'Итого: ' + (r.totals as unknown[]).map(String).join(', ') + '\n';
      out += rows.slice(0, 40).map((row, i) => {
        const d = Array.isArray(row.dimensions) ? (row.dimensions as unknown[]).map(String).join(' / ') : '';
        const m = Array.isArray(row.metrics) ? (row.metrics as unknown[]).map(String).join(', ') : '';
        return (i + 1) + '. ' + (dims.length ? tr(d, 60) + ' — ' : '') + m;
      }).join('\n');
      return cap(out);
    }
    case 'pagespeed': {
      const sc = (r.scores && typeof r.scores === 'object' ? r.scores : {}) as Record<string, unknown>;
      const m = (r.metrics && typeof r.metrics === 'object' ? r.metrics : {}) as Record<string, unknown>;
      return cap(
        'PageSpeed ' + String(r.url ?? '') + ' (' + String(r.strategy ?? 'mobile') + '): ' +
          Object.entries(sc).map(([k, v]) => k + ' ' + String(v)).join(' · ') +
          '\n' + Object.entries(m).map(([k, v]) => k + ': ' + String(v)).join(' · ')
      );
    }
    default:
      return cap('Google: готово. ' + JSON.stringify(r).slice(0, 500));
  }
}

export async function runGoogleAction(input: Record<string, unknown>): Promise<{ summary: string }> {
  const action = String(input?.action ?? 'status').trim().toLowerCase();
  try {
    const r = await googleAction(input ?? {});
    return { summary: fmtResult(action, r) };
  } catch (e) {
    return { summary: 'Google: ' + String((e as Error)?.message || e || 'ошибка') };
  }
}
