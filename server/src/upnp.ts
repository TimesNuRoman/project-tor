/**
 * Прямой доступ к личному серверу Project Tor на компьютере из интернета:
 * проброс порта на домашнем роутере через UPnP (IGD WANIPConnection/WANPPPConnection).
 * Никаких внешних зависимостей и сторонних туннелей: телефон ходит напрямую на ПК
 * по внешнему адресу роутера и порту сервера.
 */
import dgram from 'node:dgram';
import http from 'node:http';
import os from 'node:os';

export interface UpnpResult {
  ok: boolean;
  mapped?: boolean;
  externalIp?: string;
  localIp?: string;
  error?: string;
}

/** Локальный IP компьютера в домашней сети (192.168.x.x / 10.x / 172.16-31). */
export function localLanIp(): string {
  try {
    const ifs = os.networkInterfaces();
    const ips: string[] = [];
    for (const list of Object.values(ifs)) {
      for (const it of list ?? []) {
        if (!it || it.family !== 'IPv4' || it.internal) continue;
        if (/^169\.254\./.test(it.address)) continue;
        ips.push(it.address);
      }
    }
    const rank = (ip: string) => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
    ips.sort((a, b) => rank(a) - rank(b));
    return ips[0] ?? '';
  } catch {
    return '';
  }
}

function httpText(url: string, opts: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}): Promise<{ ok: boolean; status: number; text: string }> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (res: { ok: boolean; status: number; text: string }) => {
      if (done) return;
      done = true;
      resolve(res);
    };
    try {
      const u = new URL(url);
      const req = http.request(
        {
          hostname: u.hostname,
          port: u.port || 80,
          path: u.pathname + u.search,
          method: opts.method ?? 'GET',
          headers: opts.headers ?? {},
          timeout: opts.timeoutMs ?? 2500
        },
        (res) => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', (c) => (data += c));
          res.on('end', () => finish({ ok: (res.statusCode ?? 0) < 400, status: res.statusCode ?? 0, text: data }));
        }
      );
      req.on('timeout', () => {
        req.destroy();
        finish({ ok: false, status: 0, text: '' });
      });
      req.on('error', () => finish({ ok: false, status: 0, text: '' }));
      if (opts.body !== undefined) req.write(opts.body);
      req.end();
    } catch {
      finish({ ok: false, status: 0, text: '' });
    }
  });
}

/** Поиск интернет-шлюза (роутера) по SSDP. */
function ssdpLocations(timeoutMs = 2400): Promise<string[]> {
  return new Promise((resolve) => {
    const found = new Set<string>();
    let sock: dgram.Socket | null = null;
    try {
      sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    } catch {
      resolve([]);
      return;
    }
    const finish = () => {
      try {
        sock?.close();
      } catch {
        /* уже закрыт */
      }
      resolve([...found]);
    };
    const timer = setTimeout(finish, timeoutMs);
    sock.on('error', () => {
      clearTimeout(timer);
      finish();
    });
    sock.on('message', (msg) => {
      const text = msg.toString('utf8');
      const m = text.match(/^LOCATION:\s*(.+)$/im);
      if (m && m[1]) found.add(m[1].trim());
    });
    sock.bind(() => {
      try {
        sock!.setBroadcast(true);
        const msg = Buffer.from(
          'M-SEARCH * HTTP/1.1\r\n' +
            'HOST: 239.255.255.250:1900\r\n' +
            'MAN: "ssdp:discover"\r\n' +
            'MX: 2\r\n' +
            'ST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n\r\n'
        );
        sock!.send(msg, 1900, '239.255.255.250', () => undefined);
      } catch {
        clearTimeout(timer);
        finish();
      }
    });
  });
}

function tag(xml: string, name: string): string {
  const m = xml.match(new RegExp('<' + name + '>([^<]*)</' + name + '>', 'i'));
  return m ? m[1].trim() : '';
}

function xmlEsc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function soapCall(controlUrl: string, serviceType: string, action: string, args: [string, string][]): Promise<{ ok: boolean; text: string }> {
  const body =
    '<?xml version="1.0"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    '<s:Body><u:' + action + ' xmlns:u="' + serviceType + '">' +
    args.map(([k, v]) => '<' + k + '>' + xmlEsc(v) + '</' + k + '>').join('') +
    '</u:' + action + '></s:Body></s:Envelope>';
  return httpText(controlUrl, {
    method: 'POST',
    headers: {
      'content-type': 'text/xml; charset="utf-8"',
      'content-length': String(Buffer.byteLength(body)),
      soapaction: '"' + serviceType + '#' + action + '"'
    },
    body,
    timeoutMs: 3000
  }).then((r) => ({ ok: r.ok, text: r.text }));
}

interface IgdService {
  location: string;
  serviceType: string;
  controlUrl: string;
}

async function findIgd(): Promise<IgdService | null> {
  const locs = await ssdpLocations();
  for (const loc of locs) {
    const desc = await httpText(loc, { timeoutMs: 2500 });
    if (!desc.ok || !desc.text) continue;
    const blocks = desc.text.match(/<service>[\s\S]*?<\/service>/gi) ?? [];
    for (const b of blocks) {
      const st = tag(b, 'serviceType');
      if (!/WAN(IP|PPP)Connection/.test(st)) continue;
      const cu = tag(b, 'controlURL');
      if (!cu) continue;
      try {
        const controlUrl = new URL(cu, loc).toString();
        return { location: loc, serviceType: st, controlUrl };
      } catch {
        /* кривой controlURL — следующий */
      }
    }
  }
  return null;
}

async function publicIpFallback(): Promise<string> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch('https://api.ipify.org?format=json', { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return '';
    const data = (await res.json()) as { ip?: string };
    return String(data.ip ?? '').trim();
  } catch {
    return '';
  }
}

/** Пробросить порт сервера на роутере и узнать внешний адрес. */
export async function mapServerPort(port: number): Promise<UpnpResult> {
  const localIp = localLanIp();
  const igd = await findIgd();
  if (!igd) {
    const externalIp = await publicIpFallback();
    return { ok: false, externalIp, localIp, error: 'Роутер не поддерживает UPnP — пробрось порт ' + port + ' вручную' };
  }
  let externalIp = '';
  const ipRes = await soapCall(igd.controlUrl, igd.serviceType, 'GetExternalIPAddress', []);
  if (ipRes.ok) externalIp = tag(ipRes.text, 'NewExternalIPAddress');
  if (!externalIp) externalIp = await publicIpFallback();
  if (!localIp) return { ok: false, externalIp, error: 'Не удалось определить локальный адрес компьютера' };
  const add = await soapCall(igd.controlUrl, igd.serviceType, 'AddPortMapping', [
    ['NewRemoteHost', ''],
    ['NewExternalPort', String(port)],
    ['NewProtocol', 'TCP'],
    ['NewInternalPort', String(port)],
    ['NewInternalClient', localIp],
    ['NewEnabled', '1'],
    ['NewPortMappingDescription', 'Project Tor'],
    ['NewLeaseDuration', '0']
  ]);
  if (!add.ok) {
    return { ok: false, externalIp, localIp, error: 'Роутер отказался пробросить порт' };
  }
  if (!externalIp) return { ok: false, mapped: true, localIp, error: 'Не удалось узнать внешний адрес' };
  return { ok: true, mapped: true, externalIp, localIp };
}

/** Убрать проброшенный порт (по возможности). */
export async function unmapServerPort(port: number): Promise<void> {
  try {
    const igd = await findIgd();
    if (!igd) return;
    await soapCall(igd.controlUrl, igd.serviceType, 'DeletePortMapping', [
      ['NewRemoteHost', ''],
      ['NewExternalPort', String(port)],
      ['NewProtocol', 'TCP']
    ]);
  } catch {
    /* проброс мог уже исчезнуть */
  }
}
