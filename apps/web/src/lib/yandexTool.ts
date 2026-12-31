/**
 * Инструмент агента «yandex»: Яндекс Почта (IMAP/SMTP), Яндекс Диск, Яндекс Поиск
 * (Search API v2), Вебмастер и Метрика через личный сервер Project Tor.
 */
import type { ToolSchema } from '@panel/core';
import { YANDEX_NEED_SETUP, yandexAction, type YandexStatus } from './yandex';

export const YANDEX_TOOL_SCHEMA: ToolSchema = {
  name: 'yandex',
  description:
    'Яндекс-аккаунт пользователя (Интеграции → Яндекс): Почта, Диск, Поиск, Вебмастер, Метрика. ' +
    'action: status | mail_search | mail_get | mail_send | mail_folders | disk_status | disk_list | disk_search | disk_read | disk_upload | disk_mkdir | search | webmaster_hosts | webmaster_summary | webmaster_queries | webmaster_index | metrika_counters | metrika_report. ' +
    'mail_search — q (запрос: from:boss, is:unread, тема словами), maxResults; mail_get — id (uid письма); mail_send — to, subject, text (или html), cc, bcc; ' +
    'disk_list — path (папка, /), limit; disk_search — query, limit; disk_read — path; disk_upload — path, text или data (base64), mime; disk_mkdir — path; ' +
    'search — query, num (1..10), site; webmaster_hosts — сайты; webmaster_summary — hostId или siteUrl; webmaster_queries — hostId или siteUrl, limit, dateFrom, dateTo; webmaster_index — hostId или siteUrl, days; ' +
    'metrika_counters — счётчики; metrika_report — counterId, metrics (ym:s:visits,ym:s:users,ym:s:pageviews), dimensions (ym:s:date), date1/date2 или days, limit.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | mail_search | mail_get | mail_send | mail_folders | disk_status | disk_list | disk_search | disk_read | disk_upload | disk_mkdir | search | webmaster_hosts | webmaster_summary | webmaster_queries | webmaster_index | metrika_counters | metrika_report' },
      q: { type: 'string', description: 'Поисковый запрос почты (mail_search)' },
      id: { type: 'string', description: 'uid письма (mail_get)' },
      to: { type: 'string', description: 'Получатель письма (mail_send)' },
      cc: { type: 'string', description: 'Копия (mail_send)' },
      bcc: { type: 'string', description: 'Скрытая копия (mail_send)' },
      subject: { type: 'string', description: 'Тема письма (mail_send)' },
      text: { type: 'string', description: 'Текст письма (mail_send) или содержимое файла (disk_upload)' },
      html: { type: 'string', description: 'HTML-тело письма вместо text' },
      query: { type: 'string', description: 'Поисковый запрос Яндекса или поиск по Диску' },
      num: { type: 'number', description: 'Сколько результатов поиска вернуть (1..10)' },
      site: { type: 'string', description: 'Ограничить поиск доменом (search)' },
      maxResults: { type: 'number', description: 'Сколько писем вернуть' },
      path: { type: 'string', description: 'Путь на Яндекс Диске: /, /Документы, /Документы/файл.txt' },
      name: { type: 'string', description: 'Имя файла' },
      mime: { type: 'string', description: 'MIME-тип файла (disk_upload)' },
      data: { type: 'string', description: 'Содержимое файла в base64 (disk_upload)' },
      limit: { type: 'number', description: 'Предел количества элементов' },
      hostId: { type: 'string', description: 'ID сайта в Вебмастере' },
      siteUrl: { type: 'string', description: 'Адрес сайта для Вебмастера, напр. https://site.ru/' },
      dateFrom: { type: 'string', description: 'Начало периода YYYY-MM-DD' },
      dateTo: { type: 'string', description: 'Конец периода YYYY-MM-DD' },
      counterId: { type: 'string', description: 'Номер счётчика Метрики (metrika_report)' },
      metrics: { type: 'string', description: 'Метрики Метрики через запятую' },
      dimensions: { type: 'string', description: 'Измерения Метрики через запятую' },
      date1: { type: 'string', description: 'Начало периода Метрики YYYY-MM-DD' },
      date2: { type: 'string', description: 'Конец периода Метрики YYYY-MM-DD' },
      days: { type: 'number', description: 'Сколько последних дней взять' }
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
function humanBytes(n: unknown): string {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' Б';
  if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' КБ';
  if (v < 1024 * 1024 * 1024) return (v / 1048576).toFixed(1) + ' МБ';
  return (v / 1073741824).toFixed(2) + ' ГБ';
}

function fmtStatus(r: Record<string, unknown>): string {
  const s = r as unknown as YandexStatus;
  if (!s.connected && !s.clientId) return YANDEX_NEED_SETUP;
  const lines: string[] = [];
  if (s.connected) lines.push('Яндекс подключён' + (s.email ? ': ' + s.email : s.login ? ': ' + s.login : '') + '.');
  else lines.push('Яндекс OAuth настроен, но вход не выполнен — нажми «Войти через Яндекс» в Интеграциях → Яндекс.');
  lines.push('Почта: ' + (s.mailConfigured ? 'готова (IMAP/SMTP)' : 'недоступна') + '.');
  lines.push('Поиск: ' + (s.searchReady ? 'готов (API-ключ и folderId заданы)' : 'не настроен — нужны API-ключ и folderId.'));
  lines.push('Доступно: mail_search/mail_get/mail_send, disk_list/disk_search/disk_read/disk_upload/disk_mkdir, search, webmaster_hosts/webmaster_summary/webmaster_queries/webmaster_index, metrika_counters/metrika_report.');
  return cap(lines.join('\n'));
}

function fmtResult(action: string, r: Record<string, unknown>): string {
  if (!r.ok) {
    if (r.needSetup) return YANDEX_NEED_SETUP;
    return 'Яндекс: ' + (String(r.error ?? '') || 'действие не выполнено');
  }
  switch (action) {
    case 'status':
      return fmtStatus(r);
    case 'mail_search':
    case 'mail_list': {
      const list = Array.isArray(r.messages) ? (r.messages as Record<string, unknown>[]) : [];
      if (!list.length) return 'Яндекс Почта: писем не найдено.';
      return cap(
        'Яндекс Почта: найдено ' + list.length + ' писем.\n' +
          list.map((m, i) => (i + 1) + '. [' + String(m.id ?? '') + '] ' + String(m.subject ?? '') + ' — ' + tr(m.from, 80) + ' · ' + tr(m.date, 40) + (m.seen ? '' : ' · не прочитано')).join('\n')
      );
    }
    case 'mail_get':
      return cap(
        'Яндекс Почта · ' + String(r.subject ?? '') + '\nОт: ' + String(r.from ?? '') + (r.to ? '\nКому: ' + String(r.to) : '') + '\nДата: ' + String(r.date ?? '') +
          (Array.isArray(r.attachments) && r.attachments.length ? '\nВложения: ' + (r.attachments as unknown[]).join(', ') : '') +
          '\n\n' + String(r.text ?? '')
      );
    case 'mail_send':
      return 'Яндекс Почта: письмо отправлено' + (r.id ? ' (' + String(r.id) + ')' : '') + '.';
    case 'mail_folders': {
      const folders = Array.isArray(r.folders) ? (r.folders as Record<string, unknown>[]) : [];
      return 'Яндекс Почта, папки: ' + folders.map((f) => String(f.name || f.path || '')).join(', ');
    }
    case 'disk_status':
      return 'Яндекс Диск' + (r.login ? ' (' + String(r.login) + ')' : '') + ': занято ' + humanBytes(r.used) + (r.total ? ' из ' + humanBytes(r.total) : '') + '.';
    case 'disk_list':
    case 'disk_search': {
      const items = Array.isArray(r.items) ? (r.items as Record<string, unknown>[]) : [];
      if (!items.length) return 'Яндекс Диск: файлов не найдено.';
      return cap(
        'Яндекс Диск (' + String(r.count ?? items.length) + '):\n' +
          items.map((it, i) => (i + 1) + '. ' + String(it.path ?? it.name ?? '') + (it.dir ? ' — папка' : ' · ' + humanBytes(it.size) + (it.modified ? ' · ' + String(it.modified) : ''))).join('\n')
      );
    }
    case 'disk_read':
      return cap('Яндекс Диск · ' + String(r.name ?? r.path ?? '') + (r.size ? ' · ' + humanBytes(r.size) : '') + '\n' + String(r.text ?? r.note ?? ''));
    case 'disk_upload':
      return 'Яндекс Диск: файл загружен — ' + String(r.path ?? r.name ?? '');
    case 'disk_mkdir':
      return 'Яндекс Диск: папка создана — ' + String(r.path ?? '');
    case 'search': {
      const items = Array.isArray(r.results) ? (r.results as Record<string, unknown>[]) : [];
      if (!items.length) return 'Яндекс Поиск: ничего не найдено.';
      return cap(
        (r.engine === 'fallback' ? 'Обычный веб-поиск' : 'Яндекс Поиск') + (r.note ? ' (' + String(r.note) + ')' : '') + ':\n' +
          items.map((it, i) => (i + 1) + '. ' + String(it.title ?? '') + ' — ' + String(it.url ?? it.link ?? '') + '\n   ' + tr(it.snippet, 220)).join('\n')
      );
    }
    case 'webmaster_hosts': {
      const hosts = Array.isArray(r.hosts) ? (r.hosts as Record<string, unknown>[]) : [];
      if (!hosts.length) return 'Вебмастер: сайтов нет — добавь сайт в Яндекс Вебмастер.';
      return 'Вебмастер, сайты:\n' + hosts.map((h) => '· ' + String(h.url ?? '') + ' [' + String(h.hostId ?? '') + ']' + (h.verified ? ' · подтверждён' : '')).join('\n');
    }
    case 'webmaster_summary': {
      const s = r.indicators && typeof r.indicators === 'object' ? (r.indicators as Record<string, unknown>) : r;
      return cap(
        'Вебмастер ' + String(r.hostId ?? '') + ':\n' +
          Object.entries(s).filter(([, v]) => typeof v !== 'object').map(([k, v]) => '· ' + k + ': ' + String(v)).join('\n')
      );
    }
    case 'webmaster_queries': {
      const rows = Array.isArray(r.rows) ? (r.rows as Record<string, unknown>[]) : [];
      if (!rows.length) return 'Вебмастер: популярных запросов нет за этот период.';
      return cap(
        'Вебмастер, запросы ' + String(r.hostId ?? '') + ':\n' +
          rows.map((q, i) => (i + 1) + '. ' + tr(q.query, 80) + ' — показы ' + String(q.shows ?? 0) + ', клики ' + String(q.clicks ?? 0) + ', поз. ' + Number(q.showPos ?? 0).toFixed(1)).join('\n')
      );
    }
    case 'webmaster_index': {
      const pts = Array.isArray(r.points) ? (r.points as Record<string, unknown>[]) : [];
      if (!pts.length) return 'Вебмастер: данных индексации нет.';
      return cap('Вебмастер, индексация ' + String(r.hostId ?? '') + ':\n' + pts.slice(-30).map((p) => '· ' + String(p.date ?? '') + ': ' + String(p.pages ?? 0) + ' стр.').join('\n'));
    }
    case 'metrika_counters': {
      const counters = Array.isArray(r.counters) ? (r.counters as Record<string, unknown>[]) : [];
      if (!counters.length) return 'Метрика: счётчиков нет.';
      return 'Метрика, счётчики:\n' + counters.map((c) => '· ' + String(c.id ?? '') + ' — ' + String(c.name ?? '') + (c.site ? ' · ' + String(c.site) : '')).join('\n');
    }
    case 'metrika_report': {
      const rows = Array.isArray(r.rows) ? (r.rows as Record<string, unknown>[]) : [];
      if (!rows.length) return 'Метрика: данных за период нет.';
      const dims = Array.isArray(r.dimensions) ? (r.dimensions as unknown[]).map(String) : [];
      const mets = Array.isArray(r.metrics) ? (r.metrics as unknown[]).map(String) : [];
      let out = 'Метрика ' + String(r.counterId ?? '') + ' · ' + String(r.date1 ?? '') + ' — ' + String(r.date2 ?? '') + ' (' + mets.join(', ') + ')\n';
      if (Array.isArray(r.totals) && (r.totals as unknown[]).length) out += 'Итого: ' + (r.totals as unknown[]).map(String).join(', ') + '\n';
      out += rows.slice(0, 40).map((row, i) => {
        const d = Array.isArray(row.dimensions) ? (row.dimensions as unknown[]).map(String).join(' / ') : '';
        const m = Array.isArray(row.metrics) ? (row.metrics as unknown[]).map(String).join(', ') : '';
        return (i + 1) + '. ' + (dims.length ? tr(d, 60) + ' — ' : '') + m;
      }).join('\n');
      return cap(out);
    }
    default:
      return cap('Яндекс: готово. ' + JSON.stringify(r).slice(0, 500));
  }
}

export async function runYandexAction(input: Record<string, unknown>): Promise<{ summary: string }> {
  const action = String(input?.action ?? 'status').trim().toLowerCase();
  try {
    const r = await yandexAction(input ?? {});
    return { summary: fmtResult(action, r) };
  } catch (e) {
    return { summary: 'Яндекс: ' + String((e as Error)?.message || e || 'ошибка') };
  }
}
