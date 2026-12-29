/**
 * Cloudflare API: проверка токена, зоны, DNS-записи (с оранжевым облаком — proxied),
 * настройки зоны (SSL, HTTPS и прочее) и очистка кэша. Часть платформы «Хостинг».
 * Авторизация: API-токен (Bearer) или Global API Key + email (X-Auth-Email/X-Auth-Key).
 */

export interface CfCfg {
  mode?: 'token' | 'key';
  token?: string;
  email?: string;
  apiKey?: string;
  accountName?: string;
  zoneCount?: number;
  verifiedAt?: number;
}

function cfBase(): string {
  return (process.env.CLOUDFLARE_API_BASE ?? 'https://api.cloudflare.com/client/v4').replace(/\/$/, '');
}

export function cfReady(cfg: CfCfg | undefined): boolean {
  if (!cfg) return false;
  if (cfg.mode === 'key') return !!(cfg.email && cfg.apiKey);
  return !!cfg.token;
}

interface CfError {
  code?: number;
  message?: string;
}

interface CfRes {
  ok: boolean;
  status: number;
  result?: any;
  total?: number;
  errors?: CfError[];
  error?: string;
}

function errText(data: any, status: number): string {
  const errs: CfError[] = Array.isArray(data?.errors) ? (data.errors as CfError[]) : [];
  const first = errs[0];
  const code = Number(first?.code) || status;
  const msg = String(first?.message || 'ошибка ' + status);
  let hint = '';
  if ([9109, 9106, 10000, 10001, 6003].includes(code)) {
    hint = ' — проверь API-токен и права (Zone:Read, Zone:DNS:Edit, Cache Purge) или пару email + Global API Key';
  } else if ([1003, 7003, 7000].includes(code)) {
    hint = ' — проверь домен: зона должна быть добавлена в этот аккаунт Cloudflare';
  } else if ([81044, 81045, 81057].includes(code)) {
    hint = ' — такая запись уже есть или значение не подходит';
  }
  return 'Cloudflare: ' + msg + ' (код ' + code + ')' + hint;
}

async function cfRequest(cfg: CfCfg, method: string, path: string, body?: unknown): Promise<CfRes> {
  const auth: Record<string, string> =
    cfg.mode === 'key'
      ? { 'x-auth-email': String(cfg.email ?? ''), 'x-auth-key': String(cfg.apiKey ?? '') }
      : { authorization: 'Bearer ' + String(cfg.token ?? '') };
  let res: Response;
  try {
    res = await fetch(cfBase() + path, {
      method,
      headers: {
        accept: 'application/json',
        'user-agent': 'Project-Tor',
        ...auth,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20000)
    });
  } catch (e) {
    return { ok: false, status: 0, error: 'Cloudflare не отвечает: ' + String((e as Error)?.message || e).slice(0, 160) };
  }
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok || !data || data.success === false) {
    return { ok: false, status: res.status, error: errText(data, res.status), errors: Array.isArray(data?.errors) ? data.errors : [] };
  }
  return {
    ok: true,
    status: res.status,
    result: data.result,
    total: Number(data.result_info?.total_count) || undefined,
    errors: []
  };
}

function normDomain(d: unknown): string {
  return String(d ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')
    .replace(/\.$/, '');
}

const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SPF', 'SRV', 'CAA', 'PTR'];
const PROXYABLE = new Set(['A', 'AAAA', 'CNAME']);
const TYPE_LABEL: Record<string, string> = {
  A: 'A', AAAA: 'AAAA', CNAME: 'CNAME', MX: 'MX', TXT: 'TXT', NS: 'NS', SPF: 'SPF', SRV: 'SRV', CAA: 'CAA', PTR: 'PTR'
};
export const CF_DNS_TYPES = DNS_TYPES;

export interface CfZone {
  id: string;
  name: string;
  status: string;
  paused: boolean;
  plan: string;
  nameServers: string[];
  account: string;
}

function mapZone(z: any): CfZone {
  return {
    id: String(z?.id ?? ''),
    name: String(z?.name ?? ''),
    status: String(z?.status ?? ''),
    paused: !!z?.paused,
    plan: String(z?.plan?.name ?? ''),
    nameServers: Array.isArray(z?.name_servers) ? (z.name_servers as string[]).map(String) : [],
    account: String(z?.account?.name ?? '')
  };
}

async function cfZones(cfg: CfCfg): Promise<{ ok: boolean; zones?: CfZone[]; total?: number; error?: string }> {
  const r = await cfRequest(cfg, 'GET', '/zones?per_page=50&order=name&direction=asc');
  if (!r.ok) return { ok: false, error: r.error };
  const list = Array.isArray(r.result) ? r.result : [];
  return { ok: true, zones: list.map(mapZone), total: r.total ?? list.length };
}

/** Зона, к которой относится домен (учитывает www. и поддомены). */
async function cfZoneResolve(
  cfg: CfCfg,
  domainRaw: unknown
): Promise<{ ok: boolean; zone?: CfZone; error?: string }> {
  const domain = normDomain(domainRaw);
  if (!domain) return { ok: false, error: 'Укажи домен: domain' };
  const zs = await cfZones(cfg);
  if (!zs.ok || !zs.zones) return { ok: false, error: zs.error };
  const names = new Set(zs.zones.map((z) => z.name.toLowerCase()));
  const parts = domain.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const cand = parts.slice(i).join('.');
    if (names.has(cand)) {
      const zone = zs.zones.find((z) => z.name.toLowerCase() === cand)!;
      return { ok: true, zone };
    }
  }
  const avail = zs.zones.map((z) => z.name).join(', ') || 'нет зон';
  return { ok: false, error: 'Зона ' + domain + ' не найдена в аккаунте Cloudflare (зоны аккаунта: ' + avail + ')' };
}

function fqdnFor(nameRaw: unknown, zoneName: string, type: string): string {
  const name = String(nameRaw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  const zone = zoneName.toLowerCase();
  if (!name || name === '@') return zone;
  void type;
  if (name === zone || name.endsWith('.' + zone)) return name;
  return name + '.' + zone;
}

function clampTtl(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  if (n === 1) return 1;
  return Math.min(86400, Math.max(60, Math.round(n)));
}

interface CfRecord {
  id: string;
  name: string;
  type: string;
  content: string;
  ttl: number;
  proxied: boolean;
  priority?: number;
  proxiable?: boolean;
}

function mapRecord(x: any): CfRecord {
  return {
    id: String(x?.id ?? ''),
    name: String(x?.name ?? ''),
    type: String(x?.type ?? ''),
    content: String(x?.content ?? ''),
    ttl: Number(x?.ttl) || 1,
    proxied: !!x?.proxied,
    ...(x?.priority !== undefined ? { priority: Number(x.priority) } : {}),
    ...(x?.proxiable !== undefined ? { proxiable: !!x.proxiable } : {})
  };
}

async function cfListRecords(
  cfg: CfCfg,
  zoneId: string,
  typeRaw?: string
): Promise<{ ok: boolean; records?: CfRecord[]; error?: string }> {
  const type = String(typeRaw ?? '').trim().toUpperCase();
  const q = '/zones/' + encodeURIComponent(zoneId) + '/dns_records?per_page=100' + (type && type !== 'ALL' ? '&type=' + encodeURIComponent(type) : '');
  const r = await cfRequest(cfg, 'GET', q);
  if (!r.ok) return { ok: false, error: r.error };
  const list = Array.isArray(r.result) ? r.result : [];
  return { ok: true, records: list.map(mapRecord) };
}

async function cfFindRecord(
  cfg: CfCfg,
  zoneId: string,
  input: Record<string, unknown>,
  zoneName: string
): Promise<{ ok: boolean; record?: CfRecord; error?: string }> {
  const id = String(input.id ?? '').trim();
  const type = String(input.type ?? '').trim().toUpperCase();
  const lr = await cfListRecords(cfg, zoneId, '');
  if (!lr.ok || !lr.records) return { ok: false, error: lr.error };
  if (id) {
    const rec = lr.records.find((x) => x.id === id);
    if (rec) return { ok: true, record: rec };
    return { ok: false, error: 'DNS-запись с id ' + id + ' не найдена' };
  }
  const wantName = input.fqdn ? normDomain(input.fqdn) + '.' : fqdnFor(input.name, zoneName, type) + '.';
  const wantNameDotless = wantName.replace(/\.$/, '');
  const cands = lr.records.filter((x) => {
    const xname = x.name.toLowerCase().replace(/\.$/, '');
    const sameName = xname === wantNameDotless;
    const sameType = !type || x.type.toUpperCase() === type;
    return sameName && sameType;
  });
  if (!cands.length) {
    return { ok: false, error: 'Запись ' + wantName + (type ? ' (' + type + ')' : '') + ' не найдена в зоне ' + zoneName + '. Укажи type или id записи.' };
  }
  return { ok: true, record: cands[0] };
}

/* ---------------- проверка подключения ---------------- */

export async function cfVerify(
  cfg: CfCfg
): Promise<{ ok: boolean; summary?: string; zoneCount?: number; accountName?: string; error?: string }> {
  if (!cfReady(cfg)) {
    return {
      ok: false,
      error:
        cfg.mode === 'key'
          ? 'Cloudflare не настроен: нужны email и Global API Key'
          : 'Cloudflare не настроен: нужен API-токен'
    };
  }
  let tokenNote = '';
  if (cfg.mode !== 'key') {
    const v = await cfRequest(cfg, 'GET', '/user/tokens/verify');
    if (!v.ok) return { ok: false, error: v.error };
    const st = String(v.result?.status ?? '');
    tokenNote = 'токен ' + (st === 'active' ? 'активен' : st || 'проверен');
  }
  const zs = await cfZones(cfg);
  if (!zs.ok || !zs.zones) return { ok: false, error: zs.error };
  const accountName = zs.zones[0]?.account ?? '';
  const total = zs.total ?? zs.zones.length;
  const summary =
    (cfg.mode === 'key' ? 'Cloudflare (Global API Key, ' + String(cfg.email ?? '') + ')' : 'Cloudflare (' + tokenNote + ')') +
    ' · зон: ' +
    total +
    (accountName ? ' · аккаунт ' + accountName : '');
  return { ok: true, summary, zoneCount: total, accountName };
}

/* ---------------- действия ---------------- */

export async function cfZonesAction(
  cfg: CfCfg
): Promise<{ ok: boolean; zones?: CfZone[]; total?: number; error?: string }> {
  return await cfZones(cfg);
}

export async function cfDnsRecords(
  cfg: CfCfg,
  domainRaw: unknown,
  typeRaw?: unknown
): Promise<{ ok: boolean; domain?: string; type?: string; records?: { id: string; name: string; type: string; content: string; ttl: number; proxied: boolean }[]; error?: string }> {
  const type = String(typeRaw ?? '').trim().toUpperCase();
  if (type && type !== 'ALL' && !DNS_TYPES.includes(type)) {
    return { ok: false, error: 'Неизвестный тип записи: ' + type + ' (можно ' + DNS_TYPES.join(', ') + ' или ALL)' };
  }
  const zr = await cfZoneResolve(cfg, domainRaw);
  if (!zr.ok || !zr.zone) return { ok: false, error: zr.error };
  const lr = await cfListRecords(cfg, zr.zone.id, type);
  if (!lr.ok || !lr.records) return { ok: false, error: lr.error };
  return {
    ok: true,
    domain: zr.zone.name,
    type: type || 'ALL',
    records: lr.records.map((r) => ({
      id: r.id,
      name: r.name.endsWith('.') ? r.name : r.name + '.',
      type: r.type,
      content: r.content,
      ttl: r.ttl,
      proxied: r.proxied,
      ...(r.priority !== undefined ? { priority: r.priority } : {})
    }))
  };
}

export async function cfDnsAdd(cfg: CfCfg, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const type = String(input.type ?? 'A').trim().toUpperCase();
  if (!DNS_TYPES.includes(type)) {
    return { ok: false, error: 'Неизвестный тип записи: ' + type + ' (можно ' + DNS_TYPES.join(', ') + ')' };
  }
  const content = String(input.content ?? input.value ?? '').trim();
  if (!content) return { ok: false, error: 'Укажи значение записи: content' };
  const wantProxied = input.proxied === true || input.proxied === 'true' || input.proxied === 'on';
  if (wantProxied && !PROXYABLE.has(type)) {
    return { ok: false, error: 'Прокси Cloudflare (оранжевое облако) можно включить только для A, AAAA и CNAME, а не для ' + type };
  }
  const zr = await cfZoneResolve(cfg, input.domain);
  if (!zr.ok || !zr.zone) return { ok: false, error: zr.error };
  const fqdn = fqdnFor(input.name, zr.zone.name, type);
  const proxied = wantProxied && PROXYABLE.has(type);
  const ttl = proxied ? 1 : clampTtl(input.ttl);
  const body: Record<string, unknown> = { type, name: fqdn, content, ttl, proxied };
  if (input.priority !== undefined && Number.isFinite(Number(input.priority))) body.priority = Number(input.priority);
  const r = await cfRequest(cfg, 'POST', '/zones/' + encodeURIComponent(zr.zone.id) + '/dns_records', body);
  if (!r.ok) return { ok: false, error: r.error };
  const rec = mapRecord(r.result);
  return {
    ok: true,
    domain: zr.zone.name,
    type,
    fqdn: fqdn + '.',
    content,
    ttl: rec.ttl || ttl,
    proxied,
    id: rec.id,
    ...(rec.priority !== undefined ? { priority: rec.priority } : {})
  };
}

export async function cfDnsUpdate(cfg: CfCfg, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const zr = await cfZoneResolve(cfg, input.domain);
  if (!zr.ok || !zr.zone) return { ok: false, error: zr.error };
  const fr = await cfFindRecord(cfg, zr.zone.id, input, zr.zone.name);
  if (!fr.ok || !fr.record) return { ok: false, error: fr.error };
  const rec = fr.record;
  const content = input.content !== undefined ? String(input.content ?? input.value ?? '').trim() : rec.content;
  if (!content) return { ok: false, error: 'Укажи новое значение записи: content' };
  const wantProxied = input.proxied !== undefined ? input.proxied === true || input.proxied === 'true' || input.proxied === 'on' : rec.proxied;
  if (wantProxied && !PROXYABLE.has(rec.type.toUpperCase())) {
    return { ok: false, error: 'Прокси Cloudflare бывает только у A, AAAA и CNAME, а не у ' + rec.type };
  }
  const ttl = wantProxied ? 1 : input.ttl !== undefined ? clampTtl(input.ttl) : rec.ttl;
  const body: Record<string, unknown> = {
    type: rec.type,
    name: rec.name,
    content,
    ttl,
    proxied: wantProxied,
    ...(input.priority !== undefined && Number.isFinite(Number(input.priority))
      ? { priority: Number(input.priority) }
      : rec.priority !== undefined
        ? { priority: rec.priority }
        : {})
  };
  const r = await cfRequest(cfg, 'PATCH', '/zones/' + encodeURIComponent(zr.zone.id) + '/dns_records/' + encodeURIComponent(rec.id), body);
  if (!r.ok) return { ok: false, error: r.error };
  const upd = mapRecord(r.result);
  return {
    ok: true,
    domain: zr.zone.name,
    type: rec.type,
    fqdn: rec.name.endsWith('.') ? rec.name : rec.name + '.',
    content,
    ttl: upd.ttl || ttl,
    proxied: wantProxied,
    id: rec.id
  };
}

export async function cfDnsDelete(cfg: CfCfg, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const zr = await cfZoneResolve(cfg, input.domain);
  if (!zr.ok || !zr.zone) return { ok: false, error: zr.error };
  const fr = await cfFindRecord(cfg, zr.zone.id, input, zr.zone.name);
  if (!fr.ok || !fr.record) return { ok: false, error: fr.error };
  const rec = fr.record;
  const r = await cfRequest(cfg, 'DELETE', '/zones/' + encodeURIComponent(zr.zone.id) + '/dns_records/' + encodeURIComponent(rec.id));
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, domain: zr.zone.name, type: rec.type, fqdn: rec.name.endsWith('.') ? rec.name : rec.name + '.', id: rec.id };
}

export async function cfZoneSettings(cfg: CfCfg, domainRaw: unknown): Promise<Record<string, unknown>> {
  const zr = await cfZoneResolve(cfg, domainRaw);
  if (!zr.ok || !zr.zone) return { ok: false, error: zr.error };
  const r = await cfRequest(cfg, 'GET', '/zones/' + encodeURIComponent(zr.zone.id) + '/settings');
  if (!r.ok) return { ok: false, error: r.error };
  const list = Array.isArray(r.result) ? r.result : [];
  const settings = list
    .filter((s: any) => s && s.id)
    .map((s: any) => ({
      id: String(s.id),
      value: s.value,
      editable: s.editable !== false,
      ...(s.modified_on ? { modifiedOn: String(s.modified_on) } : {})
    }));
  return { ok: true, domain: zr.zone.name, settings };
}

function normSettingValue(v: unknown): unknown {
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  const s = String(v ?? '').trim();
  if (/^(true|вкл|on|да)$/i.test(s)) return 'on';
  if (/^(false|выкл|off|нет)$/i.test(s)) return 'off';
  return s;
}

export async function cfZoneSet(
  cfg: CfCfg,
  domainRaw: unknown,
  changes: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const zr = await cfZoneResolve(cfg, domainRaw);
  if (!zr.ok || !zr.zone) return { ok: false, error: zr.error };
  const entries = Object.entries(changes).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!entries.length) return { ok: false, error: 'Укажи что изменить: setting и value или settings {ssl: \"full\", always_use_https: \"on\"}' };
  const changed: { setting: string; value: unknown }[] = [];
  let firstErr = '';
  for (const [setting, raw] of entries) {
    const id = setting.trim().toLowerCase();
    const value = normSettingValue(raw);
    const r = await cfRequest(cfg, 'PATCH', '/zones/' + encodeURIComponent(zr.zone.id) + '/settings/' + encodeURIComponent(id), { value });
    if (!r.ok) {
      if (!firstErr) firstErr = r.error || 'Настройка ' + id + ' не изменилась';
      continue;
    }
    const got = r.result && typeof r.result === 'object' ? r.result.value : value;
    changed.push({ setting: id, value: got });
  }
  return {
    ok: !firstErr && changed.length === entries.length,
    domain: zr.zone.name,
    changed,
    ...(firstErr ? { error: firstErr } : {})
  };
}

export async function cfPurgeCache(
  cfg: CfCfg,
  domainRaw: unknown,
  urlsRaw: unknown
): Promise<Record<string, unknown>> {
  const zr = await cfZoneResolve(cfg, domainRaw);
  if (!zr.ok || !zr.zone) return { ok: false, error: zr.error };
  const urls = (Array.isArray(urlsRaw) ? urlsRaw : typeof urlsRaw === 'string' && urlsRaw.trim() ? [urlsRaw] : [])
    .map((u) => String(u).trim())
    .filter(Boolean);
  for (const u of urls) {
    if (!/^https?:\/\//i.test(u)) return { ok: false, error: 'Ссылка для очистки кэша должна начинаться с https://: ' + u.slice(0, 80) };
  }
  const body = urls.length ? { files: urls } : { purge_everything: true };
  const r = await cfRequest(cfg, 'POST', '/zones/' + encodeURIComponent(zr.zone.id) + '/purge_cache', body);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, domain: zr.zone.name, purgedEverything: !urls.length, files: urls };
}

export type { CfRecord };
