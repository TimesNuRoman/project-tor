/**
 * Инструмент агента «hosting» — хостинг владельца: команды и файлы по SSH, выкладка
 * папки сайта, сайты и базы ISPmanager, DNS и облачные серверы Hoster.by API,
 * Cloudflare (зоны, DNS с оранжевым облаком, настройки зоны, очистка кэша).
 * Живёт вне TOOLS / toolContract() (отдельная схема, как github, computer, replay).
 * Пароли, ключи и токены хранит личный сервер — инструмент их не видит.
 */
import type { ToolSchema } from '@panel/core';
import { HOSTING_NEED_SETUP, hostingRun, hostingStatus, hostingTest, type HostingStatus } from './hosting';

export const HOSTING_TOOL_SCHEMA: ToolSchema = {
  name: 'hosting',
  description:
    'Хостинг пользователя (настраивается в Интеграции → Хостинг). ' +
    'action: status | test | ssh_exec | ssh_upload | deploy | sites | databases | dns_list | dns_records | dns_add | dns_update | dns_delete | vps_list | ' +
    'cf_zones | cf_dns_records | cf_dns_add | cf_dns_update | cf_dns_delete | cf_zone_settings | cf_zone_set | cf_purge_cache. ' +
    'ssh_exec — выполнить команду на сервере (cmd); ssh_upload — записать файлы в папку хостинга (files [{path, content}]); ' +
    'deploy — выложить локальную папку (dir) на хостинг (remoteDir — папка сайта, по умолчанию из настроек); ' +
    'sites / databases — сайты и базы ISPmanager; dns_add|dns_update|dns_delete — записи Hoster.by (domain, type, name, content, ttl; fqdn для изменения/удаления); ' +
    'dns_list / dns_records / vps_list — DNS-заказы, записи и облачные серверы. ' +
    'Cloudflare: cf_zones — зоны аккаунта; cf_dns_records — записи (domain, type или ALL); cf_dns_add|cf_dns_update|cf_dns_delete — записи (domain, type, name, content, ttl, proxied — оранжевое облако, priority для MX); ' +
    'cf_zone_settings — настройки зоны (domain); cf_zone_set — изменить (setting + value или settings {ssl, always_use_https…}); cf_purge_cache — очистить весь кэш или urls. ' +
    'Действие работает только на своей платформе (SSH, ISPmanager, Hoster.by API или Cloudflare).',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | test | ssh_exec | ssh_upload | deploy | sites | databases | dns_list | dns_records | dns_add | dns_update | dns_delete | vps_list | cf_zones | cf_dns_records | cf_dns_add | cf_dns_update | cf_dns_delete | cf_zone_settings | cf_zone_set | cf_purge_cache' },
      cmd: { type: 'string', description: 'Команда для ssh_exec' },
      dir: { type: 'string', description: 'Локальная папка сайта для deploy' },
      remoteDir: { type: 'string', description: 'Папка сайта на хостинге (по умолчанию из настроек)' },
      files: {
        type: 'array',
        description: 'Файлы для ssh_upload: [{path, content}] — путь относительно папки сайта и текст',
        items: { type: 'object' }
      },
      path: { type: 'string', description: 'Путь одного файла для ssh_upload (если не передан files)' },
      content: { type: 'string', description: 'Содержимое файла или значение DNS-записи' },
      domain: { type: 'string', description: 'Домен для DNS-действий' },
      type: { type: 'string', description: 'Тип DNS-записи: A, AAAA, CNAME, MX, TXT, NS…' },
      name: { type: 'string', description: 'Имя поддомена: @, www, api…' },
      fqdn: { type: 'string', description: 'Полное имя записи (dns_update, dns_delete)' },
      ttl: { type: 'number', description: 'TTL DNS-записи в секундах' },
      proxied: { type: 'boolean', description: 'Cloudflare: включить оранжевое облако (прокси) для A, AAAA, CNAME' },
      priority: { type: 'number', description: 'Приоритет записи MX (Cloudflare)' },
      setting: { type: 'string', description: 'Cloudflare: имя настройки зоны, например ssl или always_use_https' },
      value: { type: 'string', description: 'Cloudflare: значение настройки, например full или on' },
      settings: { type: 'string', description: 'Cloudflare: несколько настроек зоны объектом {"ssl":"full","always_use_https":"on"}' },
      urls: { type: 'array', description: 'Cloudflare: ссылки для очистки кэша (пусто — очистить всё)', items: { type: 'string' } }
    },
    required: ['action']
  }
};

export interface HostingOut {
  summary: string;
}

const MAX_OUT = 6500;

function tr(s: unknown, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function cap(s: string): string {
  const t = String(s ?? '');
  return t.length > MAX_OUT ? t.slice(0, MAX_OUT) + '\n… (обрезано)' : t;
}

function humanBytes(n: number): string {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' Б';
  if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' КБ';
  return (v / 1024 / 1024).toFixed(1) + ' МБ';
}

function normAction(a: string): string {
  const s = String(a ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (s === 'info' || s === 'setup' || s === 'state') return 'status';
  if (s === 'check' || s === 'ping') return 'test';
  if (s === 'exec' || s === 'cmd' || s === 'command' || s === 'shell' || s === 'run' || s === 'ssh') return 'ssh_exec';
  if (s === 'upload' || s === 'upload_files' || s === 'put_files' || s === 'write_files' || s === 'put') return 'ssh_upload';
  if (s === 'publish' || s === 'publish_site' || s === 'deploy_site' || s === 'upload_dir' || s === 'deploy_folder') return 'deploy';
  if (s === 'list_sites' || s === 'site_list' || s === 'webdomains' || s === 'sites_list') return 'sites';
  if (s === 'db' || s === 'db_list' || s === 'databases_list' || s === 'list_databases') return 'databases';
  if (s === 'dns' || s === 'domains' || s === 'dns_zones' || s === 'list_dns' || s === 'list_domains') return 'dns_list';
  if (s === 'records' || s === 'list_records' || s === 'dns_get' || s === 'dns_list_records') return 'dns_records';
  if (s === 'dns_create' || s === 'add_dns' || s === 'add_record' || s === 'create_record' || s === 'dns_set') return 'dns_add';
  if (s === 'dns_change' || s === 'update_record' || s === 'change_record' || s === 'edit_record') return 'dns_update';
  if (s === 'dns_remove' || s === 'delete_record' || s === 'remove_record' || s === 'del_dns') return 'dns_delete';
  if (s === 'vps' || s === 'cloud' || s === 'servers' || s === 'list_vps' || s === 'cloud_orders') return 'vps_list';
  if (s === 'cf' || s === 'cloudflare' || s === 'cf_zones' || s === 'zones' || s === 'cf_list_zones' || s === 'list_zones' || s === 'зоны') return 'cf_zones';
  if (s === 'cf_records' || s === 'cf_dns_list' || s === 'cf_list_records' || s === 'cloudflare_records') return 'cf_dns_records';
  if (s === 'cf_dns_create' || s === 'cf_add_record' || s === 'cf_create_record' || s === 'cf_add') return 'cf_dns_add';
  if (s === 'cf_dns_change' || s === 'cf_update_record' || s === 'cf_edit_record' || s === 'cf_dns_set') return 'cf_dns_update';
  if (s === 'cf_dns_remove' || s === 'cf_delete_record' || s === 'cf_remove_record' || s === 'cf_del_dns') return 'cf_dns_delete';
  if (s === 'cf_settings' || s === 'cf_zone_setting' || s === 'zone_settings') return 'cf_zone_settings';
  if (s === 'cf_set' || s === 'cf_set_setting' || s === 'cf_change_setting' || s === 'cf_zone_change' || s === 'cf_ssl') return 'cf_zone_set';
  if (s === 'cf_purge' || s === 'purge' || s === 'purge_cache' || s === 'cf_clear_cache' || s === 'cf_cache_purge' || s === 'cf_clear') return 'cf_purge_cache';
  return s;
}

function utf8ToB64(s: string): string {
  if (typeof btoa === 'function' && typeof TextEncoder !== 'undefined') {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  return s;
}

function failOf(r: Record<string, unknown>, fallback = 'Хостинг не выполнил действие'): HostingOut {
  const err = String(r.error ?? '');
  if (/не настроен|не выбран|выбери платформу/i.test(err)) return { summary: HOSTING_NEED_SETUP };
  return { summary: 'Хостинг: ' + (err || fallback) };
}

function fmtStatus(st: HostingStatus): string {
  if (!st.platform) return HOSTING_NEED_SETUP;
  const label = st.platformLabel || st.platform;
  if (!st.ready) {
    const need =
      st.platform === 'ssh'
        ? 'для SSH: адрес сервера, логин и ключ или пароль'
        : st.platform === 'isp'
          ? 'для ISPmanager: адрес панели (https://сервер:1500), логин и пароль'
          : st.platform === 'cf'
            ? 'для Cloudflare: API-токен с правами Zone:Read, Zone:DNS:Edit и Cache Purge или email и Global API Key'
            : 'для Hoster.by API: Access-Key и Secret-Key';
    return (
      'Хостинг: выбрана платформа ' + label + ', но доступы заполнены не до конца (' + need + '). ' +
      'Открой Интеграции → Хостинг и заверши настройку.'
    );
  }
  if (st.platform === 'ssh') {
    const s = st.ssh;
    const caps = [
      'ssh_exec — команды на сервере',
      'ssh_upload — запись файлов',
      'deploy — выкладка папки сайта в ' + s.remoteDir
    ];
    return (
      'Хостинг подключён: ' + label + ' · ' + s.user + '@' + s.host + ':' + s.port +
      ' · папка сайта: ' + s.remoteDir + ' · вход: ' + (s.useKey && s.hasKey ? 'ключом' + (s.hasPassword ? ' (пароль тоже сохранён)' : '') : 'паролем') + '.\n' +
      'Доступно: ' + caps.join('; ') + '.'
    );
  }
  if (st.platform === 'isp') {
    return (
      'Хостинг подключён: ' + label + ' · ' + st.isp.user + '@' + st.isp.url + '.\n' +
      'Доступно: sites — сайты и домены; databases — базы данных.'
    );
  }
  if (st.platform === 'cf') {
    const c = st.cf;
    return (
      'Хостинг подключён: ' + label + ' · вход ' +
      (c.mode === 'key' ? 'по Global API Key (' + (c.email || 'email сохранён') + ')' : 'по API-токену' + (c.tokenHint ? ' ' + c.tokenHint : '')) +
      (c.accountName ? ' · аккаунт ' + c.accountName : '') +
      (c.zoneCount ? ' · зон: ' + c.zoneCount : '') +
      '.\n' +
      'Доступно: cf_zones — зоны; cf_dns_records, cf_dns_add, cf_dns_update, cf_dns_delete — DNS-записи (proxied — оранжевое облако); ' +
      'cf_zone_settings, cf_zone_set — настройки зоны (SSL и др.); cf_purge_cache — очистка кэша.'
    );
  }
  return (
    'Хостинг подключён: ' + label + ' · ключи ' + (st.hoster.accessKeyHint || 'сохранены') + '.\n' +
    'Доступно: dns_list, dns_records, dns_add, dns_update, dns_delete — DNS-записи; vps_list — облачные серверы.'
  );
}

/** Форматирует результат действия сервера в короткий отчёт для модели. */
function fmtResult(action: string, r: Record<string, unknown>): HostingOut {
  if (!r.ok) {
    if (action === 'ssh_exec') {
      const out = [String(r.stdout ?? '').trim(), String(r.stderr ?? '').trim()].filter(Boolean).join('\n');
      return {
        summary: cap('Команда на сервере завершилась с ошибкой' + (r.code !== undefined && r.code !== null ? ' (код ' + r.code + ')' : '') + '.' + (out ? '\n' + tr(out, 3000) : '') + (r.error ? '\n' + String(r.error) : ''))
      };
    }
    if (action === 'ssh_upload' || action === 'deploy') {
      const f = r.failed as { path?: string; error?: string } | undefined;
      return {
        summary: 'Хостинг: не удалось загрузить' + (f?.path ? ' файл ' + f.path : '') + ': ' + String(r.error ?? f?.error ?? 'ошибка SSH') + '.'
      };
    }
    return failOf(r);
  }
  if (action === 'test') {
    return { summary: 'Хостинг на связи: ' + String(r.summary ?? 'подключение работает') + '.' };
  }
  if (action === 'ssh_exec') {
    const out = String(r.stdout ?? '').trim();
    const err = String(r.stderr ?? '').trim();
    return {
      summary: cap(
        'Команда выполнена (код ' + String(r.code ?? 0) + ').' +
          (out ? '\n' + tr(out, 5200) : '\n(пустой вывод)') +
          (err ? '\nОшибки (stderr):\n' + tr(err, 1200) : '')
      )
    };
  }
  if (action === 'ssh_upload') {
    const list = Array.isArray(r.written) ? (r.written as string[]) : [];
    return {
      summary: cap(
        'Записано файлов: ' + list.length + ' (' + humanBytes(Number(r.bytes) || 0) + ').' +
          (list.length ? '\n' + list.slice(0, 30).map((p) => '- ' + p).join('\n') : '')
      )
    };
  }
  if (action === 'deploy') {
    const list = Array.isArray(r.written) ? (r.written as string[]) : [];
    return {
      summary: cap(
        'Сайт выложен на хостинг: ' + (Number(r.files) || 0) + ' файлов (' + humanBytes(Number(r.bytes) || 0) + ') в папку ' +
          String(r.remoteDir ?? '') + '.' +
          (Number(r.skipped) ? ' Пропущено служебных файлов: ' + Number(r.skipped) + '.' : '') +
          (list.length ? '\nФайлы: ' + list.slice(0, 24).join(', ') + (list.length > 24 ? ' …' : '') : '')
      )
    };
  }
  if (action === 'sites') {
    const list = Array.isArray(r.sites) ? (r.sites as Record<string, unknown>[]) : [];
    if (!list.length) return { summary: 'В ISPmanager нет сайтов.' };
    return {
      summary: cap(
        'Сайты ISPmanager (' + list.length + '):\n' +
          list.map((s) => '- ' + String(s.name ?? '?') + (s.docroot ? ' — ' + String(s.docroot) : '') + (s.php ? ' · PHP ' + String(s.php) : '') + (s.ssl ? ' · SSL' : '')).join('\n')
      )
    };
  }
  if (action === 'databases') {
    const list = Array.isArray(r.databases) ? (r.databases as Record<string, unknown>[]) : [];
    if (!list.length) return { summary: 'В ISPmanager нет баз данных.' };
    return {
      summary: cap(
        'Базы данных ISPmanager (' + list.length + '):\n' +
          list.map((d) => '- ' + String(d.name ?? '?') + (d.owner ? ' — владелец ' + String(d.owner) : '') + (d.type ? ' · ' + String(d.type) : '')).join('\n')
      )
    };
  }
  if (action === 'dns_list') {
    const list = Array.isArray(r.orders) ? (r.orders as Record<string, unknown>[]) : [];
    if (!list.length) return { summary: 'В Hoster.by нет DNS-заказов.' };
    return {
      summary: cap(
        'DNS-заказы Hoster.by (' + list.length + '):\n' + list.map((o) => '- ' + String(o.domainName ?? o.domain ?? '?') + ' (id ' + String(o.id ?? '?') + ')').join('\n')
      )
    };
  }
  if (action === 'dns_records') {
    const list = Array.isArray(r.records) ? (r.records as Record<string, unknown>[]) : [];;
    const dom = String(r.domain ?? '');
    const type = String(r.type ?? '');
    if (!list.length) return { summary: 'У ' + dom + ' нет записей типа ' + type + '.' };
    return {
      summary: cap(
        'DNS ' + dom + ' (' + type + ', ' + list.length + '):\n' +
          list.map((x) => '- ' + String(x.name ?? '?') + ' · TTL ' + String(x.ttl ?? '?') + ' → ' + String(x.content ?? '') + (x.disabled ? ' (выключена)' : '')).join('\n')
      )
    };
  }
  if (action === 'dns_add') {
    return {
      summary: 'DNS-запись добавлена в ' + String(r.domain ?? '') + ': ' + String(r.type ?? '') + ' ' + String(r.fqdn ?? '') + ' → ' + String(r.content ?? '') + ' (TTL ' + String(r.ttl ?? '') + ').'
    };
  }
  if (action === 'dns_update') {
    return {
      summary: 'DNS-запись изменена в ' + String(r.domain ?? '') + ': ' + String(r.type ?? '') + ' ' + String(r.fqdn ?? '') + ' → ' + String(r.content ?? '') + ' (TTL ' + String(r.ttl ?? '') + ').'
    };
  }
  if (action === 'dns_delete') {
    return { summary: 'DNS-запись удалена в ' + String(r.domain ?? '') + ': ' + String(r.type ?? '') + ' ' + String(r.fqdn ?? '') + '.' };
  }
  if (action === 'cf_zones') {
    const list = Array.isArray(r.zones) ? (r.zones as Record<string, unknown>[]) : [];
    if (!list.length) return { summary: 'В аккаунте Cloudflare нет зон.' };
    return {
      summary: cap(
        'Зоны Cloudflare (' + (Number(r.total) || list.length) + '):\n' +
          list.map((z) => '- ' + String(z.name ?? '?') + (z.status ? ' [' + String(z.status) + ']' : '') + (z.plan ? ' · ' + String(z.plan) : '') + (Array.isArray(z.nameServers) && z.nameServers.length ? ' · NS ' + (z.nameServers as string[]).join(', ') : '')).join('\n')
      )
    };
  }
  if (action === 'cf_dns_records') {
    const list = Array.isArray(r.records) ? (r.records as Record<string, unknown>[]) : [];
    const dom = String(r.domain ?? '');
    const type = String(r.type ?? '');
    if (!list.length) return { summary: 'У ' + dom + ' в Cloudflare нет записей типа ' + type + '.' };
    return {
      summary: cap(
        'DNS Cloudflare ' + dom + ' (' + type + ', ' + list.length + '):\n' +
          list.map(
            (x) =>
              '- ' + String(x.name ?? '?') + ' · ' + String(x.type ?? '') + ' → ' + String(x.content ?? '') +
              ' · TTL ' + String(x.ttl ?? '?') +
              (x.priority !== undefined ? ' · приоритет ' + String(x.priority) : '') +
              ' · ' + (x.proxied ? 'облако включено' : 'только DNS') +
              (x.id ? ' · id ' + String(x.id) : '')
          ).join('\n')
      )
    };
  }
  if (action === 'cf_dns_add' || action === 'cf_dns_update') {
    return {
      summary:
        (action === 'cf_dns_add' ? 'DNS-запись добавлена в Cloudflare: ' : 'DNS-запись изменена в Cloudflare: ') +
        String(r.domain ?? '') + ': ' + String(r.type ?? '') + ' ' + String(r.fqdn ?? '') + ' → ' + String(r.content ?? '') +
        ' (TTL ' + String(r.ttl ?? '') + ', ' + (r.proxied ? 'оранжевое облако включено' : 'без прокси') + ').'
    };
  }
  if (action === 'cf_dns_delete') {
    return { summary: 'DNS-запись удалена в Cloudflare: ' + String(r.domain ?? '') + ': ' + String(r.type ?? '') + ' ' + String(r.fqdn ?? '') + '.' };
  }
  if (action === 'cf_zone_settings') {
    const list = Array.isArray(r.settings) ? (r.settings as Record<string, unknown>[]) : [];
    const show = list.filter((s) => /^(ssl|always_use_https|automatic_https_rewrites|min_tls_version|security_level|browser_cache_ttl|development_mode|rocket_loader|websockets|http3|zero_rtt|opportunistic_encryption|tls_1_3|security_header)$/.test(String(s.id ?? '')));
    const pick = show.length ? show : list.slice(0, 30);
    if (!pick.length) return { summary: 'Cloudflare не вернул настроек зоны ' + String(r.domain ?? '') + '.' };
    return {
      summary: cap(
        'Настройки зоны Cloudflare ' + String(r.domain ?? '') + ':\n' +
          pick.map((s) => '- ' + String(s.id ?? '') + ': ' + (typeof s.value === 'object' ? JSON.stringify(s.value) : String(s.value ?? '')) + (s.editable === false ? ' (только чтение)' : '')).join('\n')
      )
    };
  }
  if (action === 'cf_zone_set') {
    const changed = Array.isArray(r.changed) ? (r.changed as Record<string, unknown>[]) : [];
    return {
      summary: cap(
        'Настройки зоны Cloudflare ' + String(r.domain ?? '') + ' изменены: ' +
          (changed.map((c) => String(c.setting ?? '') + ' = ' + String(c.value ?? '')).join(', ') || 'ничего не изменилось') + '.'
      )
    };
  }
  if (action === 'cf_purge_cache') {
    const files = Array.isArray(r.files) ? (r.files as string[]) : [];
    return {
      summary: r.purgedEverything
        ? 'Кэш Cloudflare для ' + String(r.domain ?? '') + ' очищен полностью.'
        : 'Кэш Cloudflare для ' + String(r.domain ?? '') + ' очищен для ' + files.length + ' ссылок: ' + files.slice(0, 10).join(', ') + (files.length > 10 ? ' …' : '') + '.'
    };
  }
  if (action === 'vps_list') {
    const list = Array.isArray(r.orders) ? (r.orders as Record<string, unknown>[]) : [];
    if (!list.length) return { summary: 'В Hoster.by нет облачных серверов.' };
    return {
      summary: cap(
        'Облачные серверы Hoster.by (' + list.length + '):\n' +
          list.map((o) => '- ' + String(o.name ?? o.id) + (o.status ? ' [' + String(o.status) + ']' : '') + (o.ip ? ' · ' + String(o.ip) : '')).join('\n')
      )
    };
  }
  return { summary: 'Хостинг: действие выполнено.' };
}

/** Выполнить действие инструмента «hosting». */
export async function runHostingAction(input: Record<string, unknown>): Promise<HostingOut> {
  let action = normAction(String(input.action ?? ''));
  try {
    if (action === 'status') {
      try {
        const st = await hostingStatus();
        return { summary: fmtStatus(st) };
      } catch (e) {
        return { summary: 'Хостинг: ' + tr((e as Error)?.message || e, 300) };
      }
    }
    const params: Record<string, unknown> = {};
    if (action === 'ssh_exec' || action === 'exec') {
      action = 'ssh_exec';
      const cmd = String(input.cmd ?? input.command ?? '').trim();
      if (!cmd) return { summary: 'Укажи команду для ssh_exec: cmd.' };
      params.cmd = cmd;
    } else if (action === 'ssh_upload' || action === 'upload') {
      action = 'ssh_upload';
      const raw = Array.isArray(input.files)
        ? (input.files as Record<string, unknown>[])
        : input.path && typeof input.content === 'string'
          ? [{ path: input.path, content: input.content }]
          : [];
      if (!raw.length) return { summary: 'Для ssh_upload нужны files: [{path, content}] — путь относительно папки сайта и текст файла.' };
      params.files = raw.map((f) => ({
        path: String(f.path ?? ''),
        ...(typeof f.contentBase64 === 'string' ? { contentBase64: f.contentBase64 } : { contentBase64: utf8ToB64(String(f.content ?? '')) })
      }));
      if (input.remoteDir) params.remoteDir = String(input.remoteDir);
    } else if (action === 'deploy') {
      const dir = String(input.dir ?? '').trim();
      if (!dir) return { summary: 'Для deploy укажи папку сайта на этом компьютере: dir.' };
      params.dir = dir;
      if (input.remoteDir) params.remoteDir = String(input.remoteDir);
    } else if (action === 'dns_records') {
      params.domain = String(input.domain ?? '').trim();
      params.type = String(input.type ?? 'A').trim().toUpperCase();
    } else if (action === 'dns_add' || action === 'dns_update') {
      params.domain = String(input.domain ?? '').trim();
      params.type = String(input.type ?? 'A').trim().toUpperCase();
      params.name = String(input.name ?? '').trim();
      params.content = String(input.content ?? input.value ?? '').trim();
      if (input.fqdn) params.fqdn = String(input.fqdn);
      if (input.ttl !== undefined) params.ttl = Number(input.ttl);
    } else if (action === 'dns_delete') {
      params.domain = String(input.domain ?? '').trim();
      params.type = String(input.type ?? 'A').trim().toUpperCase();
      if (input.fqdn) params.fqdn = String(input.fqdn);
      else if (input.name) params.name = String(input.name).trim();
    } else if (action === 'cf_dns_records') {
      params.domain = String(input.domain ?? '').trim();
      params.type = String(input.type ?? 'ALL').trim().toUpperCase() || 'ALL';
    } else if (action === 'cf_dns_add' || action === 'cf_dns_update' || action === 'cf_dns_delete') {
      params.domain = String(input.domain ?? '').trim();
      if (action !== 'cf_dns_delete') {
        params.type = String(input.type ?? 'A').trim().toUpperCase();
        if (action === 'cf_dns_add') params.name = String(input.name ?? '').trim();
        if (input.content !== undefined || input.value !== undefined) params.content = String(input.content ?? input.value ?? '').trim();
        if (input.ttl !== undefined) params.ttl = Number(input.ttl);
        if (input.proxied !== undefined) params.proxied = input.proxied === true || input.proxied === 'true' || input.proxied === 'on';
        if (input.priority !== undefined) params.priority = Number(input.priority);
      }
      if (input.id) params.id = String(input.id);
      if (input.fqdn) params.fqdn = String(input.fqdn);
      if (input.name) params.name = String(input.name).trim();
      if (action === 'cf_dns_delete' && input.type) params.type = String(input.type).trim().toUpperCase();
    } else if (action === 'cf_zone_settings') {
      params.domain = String(input.domain ?? '').trim();
    } else if (action === 'cf_zone_set') {
      params.domain = String(input.domain ?? '').trim();
      if (input.setting !== undefined) params.setting = String(input.setting ?? '').trim();
      if (input.value !== undefined) params.value = input.value;
      if (input.settings !== undefined) {
        params.settings =
          typeof input.settings === 'string' ? input.settings : JSON.stringify(input.settings ?? {});
      }
    } else if (action === 'cf_purge_cache') {
      params.domain = String(input.domain ?? '').trim();
      const raw = input.urls ?? input.files ?? input.url;
      if (raw !== undefined) params.urls = Array.isArray(raw) ? raw.map((u) => String(u)) : String(raw);
    }
    const needsSetupCheck = action === 'test' ? !params : false;
    void needsSetupCheck;
    const r = await hostingRun(action, params);
    return fmtResult(action, r);
  } catch (e) {
    return { summary: 'Хостинг: ' + tr((e as Error)?.message || e, 300) };
  }
}

/** Короткая проверка хостинга для агента (действие test без исключений). */
export async function testHostingForAgent(): Promise<HostingOut> {
  try {
    const r = await hostingTest();
    return r.ok ? { summary: 'Хостинг на связи: ' + (r.summary || 'подключение работает') + '.' } : failOf({ error: r.error });
  } catch (e) {
    return { summary: 'Хостинг: ' + tr((e as Error)?.message || e, 300) };
  }
}
