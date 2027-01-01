/**
 * Настоящие голосовые звонки Telegram (P2P, MTProto) для режима аккаунта.
 * Сигналинг — GramJS (phone.requestCall/acceptCall/confirmCall/sendSignalingData),
 * медиа и E2E-шифрование — ntgcalls (pytgcalls). Голос собеседника распознаётся
 * локальным STT, ответ генерирует модель и озвучивает локальный TTS.
 */
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Api } from 'telegram';
import bigInt from 'big-integer';
import { NTgCalls, MediaSource, StreamMode, StreamDevice, ConnectionState } from 'ntgcalls';
import { chatRequest, defaultChatModel, extractDelta } from './ai.js';
import { speakLocal, ttsStatus } from './tts.js';
import { transcribeLocal, sttStatus } from './stt.js';

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function callsDir(): string {
  const dir = resolve(dataRoot(), 'telegram', 'calls');
  mkdirSync(dir, { recursive: true });
  return dir;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface CallUser {
  userId: bigint;
  accessHash: bigint;
  title: string;
}

export interface CallManagerDeps {
  /** Вызвать MTProto-метод на активном клиенте аккаунта. */
  invoke: (req: any) => Promise<any>;
  /** Найти пользователя Telegram по имени/@username/id. */
  resolveUser: (ref: string) => Promise<CallUser>;
  /** Отправить событие о входящем звонке (для уведомлений/inbox). */
  onIncomingCall?: (info: { id: string; userId: string; title: string; at: number }) => void;
}

interface IncomingCall {
  id: string;
  inputCall: { id: bigint; accessHash: bigint };
  uid: bigint;
  gAHash: Buffer;
  title: string;
  at: number;
}

interface CallState {
  id: string;
  uid: bigint;
  inputCall: { id: bigint; accessHash: bigint };
  title: string;
  outgoing: boolean;
  phase: 'calling' | 'ringing' | 'accepted' | 'connecting' | 'connected' | 'ended';
  goal: string;
  greeting: string;
  error?: string;
  createdAt: number;
  connectedAt?: number;
  endedAt?: number;
  history: { role: 'user' | 'assistant'; content: string }[];
  rx: Buffer;
  speaking: boolean;
  speechStart: number;
  lastVoice: number;
  busy: boolean;
  listen: boolean;
  seq: number;
  accepting?: boolean;
  connecting?: boolean;
}

interface WavFormat {
  sampleRate: number;
  channels: number;
  durationMs: number;
}

function parseWav(buf: Buffer): WavFormat {
  let sampleRate = 22050;
  let channels = 1;
  let dataSize = 0;
  if (buf.length >= 44 && buf.toString('ascii', 0, 4) === 'RIFF') {
    let off = 12;
    while (off + 8 <= buf.length) {
      const id = buf.toString('ascii', off, off + 4);
      const size = buf.readUInt32LE(off + 4);
      if (id === 'fmt ' && off + 16 <= buf.length) {
        channels = buf.readUInt16LE(off + 10) || 1;
        sampleRate = buf.readUInt32LE(off + 12) || 22050;
      } else if (id === 'data') {
        dataSize = Math.min(size, buf.length - off - 8);
        break;
      }
      off += 8 + size + (size & 1);
    }
  }
  if (!dataSize) dataSize = Math.max(0, buf.length - 44);
  const bytesPerSec = Math.max(1, sampleRate * channels * 2);
  return { sampleRate, channels, durationMs: Math.round((dataSize / bytesPerSec) * 1000) };
}

function makeWavHeader(dataSize: number, sampleRate: number, channels: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + dataSize, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(dataSize, 40);
  return h;
}

/** 48 кГц стерео s16le (из ntgcalls) → WAV 16 кГц моно для локального STT. */
function pcm48StereoToWav16k(pcm: Buffer): Buffer {
  const frames = Math.floor(pcm.length / 4);
  const outFrames = Math.floor(frames / 3);
  const data = Buffer.alloc(outFrames * 2);
  for (let i = 0; i < outFrames; i++) {
    const src = i * 3 * 4;
    const l = pcm.readInt16LE(src);
    const r = pcm.readInt16LE(src + 2);
    data.writeInt16LE(Math.round((l + r) / 2), i * 2);
  }
  return Buffer.concat([makeWavHeader(data.length, 16000, 1), data]);
}

function rmsOf(pcm: Buffer): number {
  const n = Math.floor(pcm.length / 2);
  if (!n) return 0;
  const step = Math.max(1, Math.floor(n / 400));
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i += step) {
    const v = pcm.readInt16LE(i * 2);
    sum += v * v;
    count++;
  }
  return Math.sqrt(count ? sum / count : 0);
}

function callSummary(c: CallState | null): Record<string, unknown> | null {
  if (!c) return null;
  return {
    id: c.id,
    userId: String(c.uid),
    title: c.title,
    outgoing: c.outgoing,
    phase: c.phase,
    ...(c.error ? { error: c.error } : {}),
    createdAt: c.createdAt,
    ...(c.connectedAt ? { connectedAt: c.connectedAt } : {}),
    ...(c.endedAt ? { endedAt: c.endedAt } : {}),
    turns: c.history.length
  };
}

function cleanSpoken(s: string): string {
  return String(s || '')
    .replace(/[*_`#>|~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

/**
 * ntgcalls (WebRTC-соединение) — один на процесс: второй экземпляр на Windows падает
 * с «Connection cannot be initialized more than once». Менеджеры аккаунтов делят
 * один NTgCalls, а нативные события идут владельцу активного звонка (NT_OWNER).
 */
let SHARED_NT: NTgCalls | null = null;
let NT_OWNER: TelegramCallManager | null = null;

function ntInitError(e: unknown): string {
  const raw = String((e as Error)?.message || e || 'ошибка');
  if (/initialized more than once/i.test(raw)) {
    return 'Аудиосоединение для звонка уже занято (ntgcalls). Заверши активный звонок (call_hangup) и повтори; если не помогло — перезапусти сервер Project Tor.';
  }
  return 'Не удалось поднять аудиосоединение звонка: ' + raw.slice(0, 180);
}

export class TelegramCallManager {
  private nt: NTgCalls | null = null;
  private active: CallState | null = null;
  private incoming = new Map<string, IncomingCall>();
  private lastCall: Record<string, unknown> | null = null;
  private silencePath = '';

  constructor(private deps: CallManagerDeps) {}

  /** Есть ли у этого аккаунта активный (не завершённый) звонок. */
  hasActive(): boolean {
    return !!this.active && this.active.phase !== 'ended';
  }

  private ensureNt(): NTgCalls {
    if (this.nt) return this.nt;
    if (!SHARED_NT) {
      const nt = new NTgCalls();
      nt.onSignalingData((chatId: bigint, data: any) => {
        try {
          NT_OWNER?.handleNativeSignaling(chatId, data);
        } catch {
          /* не роняем нативный колбэк */
        }
      });
      nt.onFrames((chatId: bigint, mode: number, device: number, frames: any[]) => {
        try {
          NT_OWNER?.handleNativeFrames(chatId, mode, device, frames);
        } catch {
          /* не роняем нативный колбэк */
        }
      });
      nt.onConnectionChange((chatId: bigint, info: any) => {
        try {
          NT_OWNER?.handleNativeConnection(chatId, info);
        } catch {
          /* не роняем нативный колбэк */
        }
      });
      SHARED_NT = nt;
    }
    this.nt = SHARED_NT;
    return this.nt;
  }

  private handleNativeSignaling(chatId: bigint, data: any): void {
    const call = this.active;
    if (!call || call.uid !== chatId || !call.inputCall) return;
    const buf = Buffer.from(data);
    void this.deps
      .invoke(
        new Api.phone.SendSignalingData({
          peer: new Api.InputPhoneCall({ id: bigInt(String(call.inputCall.id)), accessHash: bigInt(String(call.inputCall.accessHash)) }),
          data: buf
        })
      )
      .catch(() => {});
  }

  private handleNativeFrames(chatId: bigint, mode: number, device: number, frames: any[]): void {
    this.handleFrames(chatId, mode, device, frames);
  }

  private handleNativeConnection(chatId: bigint, info: any): void {
    const call = this.active;
    if (!call || call.uid !== chatId) return;
    const st = Number(info?.state);
    if (st === Number(ConnectionState.CONNECTED)) {
      if (call.phase !== 'connected' && call.phase !== 'ended') {
        call.phase = 'connected';
        call.connectedAt = Date.now();
        call.listen = true;
        void this.greet(call).catch((e) => {
          call.error = String((e as Error)?.message || e);
        });
      }
    } else if (st === Number(ConnectionState.FAILED) || st === Number(ConnectionState.TIMEOUT) || st === Number(ConnectionState.CLOSED)) {
      if (call.phase !== 'ended') {
        call.error = call.error || 'Соединение звонка закрыто';
        this.endCall(call);
      }
    }
  }

  private protocol(): any {
    const p = NTgCalls.getProtocol();
    return new Api.PhoneCallProtocol({
      minLayer: p.minLayer,
      maxLayer: p.maxLayer,
      udpP2p: p.udpP2p,
      udpReflector: p.udpReflector,
      libraryVersions: p.libraryVersions
    });
  }

  private async getDh(): Promise<{ g: number; p: number[]; random: number[] }> {
    const res: any = await this.deps.invoke(new Api.messages.GetDhConfig({ version: 0, randomLength: 256 }));
    const p = Buffer.from(res?.p ?? []);
    const random = Buffer.from(res?.random ?? []);
    if (p.length < 128 || random.length < 128) throw new Error('Telegram не выдал параметры DH для звонка');
    return { g: Number(res.g) || 3, p: Array.from(p), random: Array.from(random) };
  }

  private silenceWav(): string {
    if (this.silencePath && existsSync(this.silencePath)) return this.silencePath;
    const rate = 16000;
    const samples = rate / 2;
    const data = Buffer.alloc(samples * 2);
    const path = join(callsDir(), 'silence.wav');
    writeFileSync(path, Buffer.concat([makeWavHeader(data.length, rate, 1), data]));
    this.silencePath = path;
    return path;
  }

  private async setupAudio(uid: bigint): Promise<void> {
    const nt = this.ensureNt();
    await nt.setStreamSources(uid, Number(StreamMode.CAPTURE) as any, {
      microphone: {
        mediaSource: Number(MediaSource.FILE),
        sampleRate: 16000,
        channelCount: 1,
        input: this.silenceWav(),
        keepOpen: false
      }
    } as any);
    await nt.setStreamSources(uid, Number(StreamMode.PLAYBACK) as any, {
      microphone: {
        mediaSource: Number(MediaSource.EXTERNAL),
        sampleRate: 48000,
        channelCount: 2,
        input: '',
        keepOpen: false
      }
    } as any);
  }

  private async playWav(call: CallState, wav: Buffer): Promise<void> {
    const nt = this.ensureNt();
    if (this.active !== call || call.phase !== 'connected') return;
    const fmt = parseWav(wav);
    const path = join(callsDir(), 'say-' + call.id + '-' + ++call.seq + '.wav');
    writeFileSync(path, wav);
    call.busy = true;
    call.listen = false;
    call.rx = Buffer.alloc(0);
    call.speaking = false;
    try {
      await nt.setStreamSources(call.uid, Number(StreamMode.CAPTURE) as any, {
        microphone: {
          mediaSource: Number(MediaSource.FILE),
          sampleRate: fmt.sampleRate,
          channelCount: fmt.channels,
          input: path,
          keepOpen: false
        }
      } as any);
      await sleep(Math.max(400, fmt.durationMs + 350));
    } catch (e) {
      call.error = String((e as Error)?.message || e);
    } finally {
      if (this.active === call && call.phase === 'connected') {
        call.busy = false;
        call.listen = true;
        call.rx = Buffer.alloc(0);
        call.speaking = false;
      }
    }
  }

  private async speak(call: CallState, text: string): Promise<boolean> {
    const clean = cleanSpoken(text);
    if (!clean) return false;
    try {
      const speech = await speakLocal({ text: clean });
      await this.playWav(call, speech.audio);
      return true;
    } catch (e) {
      call.error = String((e as Error)?.message || e);
      return false;
    }
  }

  private async llmText(call: CallState, userText: string, opening = false): Promise<string> {
    const goal = call.goal || 'просто поговорить и помочь, чем можешь';
    const sys =
      'Ты говоришь по телефону в Telegram как голосовой ассистент Project Tor. ' +
      'Цель звонка: ' + goal + '. ' +
      'Отвечай по-русски коротко: одно-два предложения, без списков, ссылок, форматирования и эмодзи. ' +
      'Говори естественно и вежливо, не упоминай, что ты текстовая модель. ' +
      'Если собеседник прощается или цель достигнута — коротко попрощайся.' +
      (opening ? ' Сейчас ты начинаешь разговор сам: поздоровайся и коротко скажи, зачем звонишь.' : '');
    const messages = [
      { role: 'system', content: sys },
      ...call.history.slice(-12),
      { role: 'user', content: opening ? 'Начни разговор.' : userText }
    ];
    const ask = async (model: string): Promise<string> => {
      const res = await chatRequest({ messages: messages as any, model, temperature: 0.5, maxTokens: 260 });
      const ctype = String(res.headers.get('content-type') || '').toLowerCase();
      const body = await res.text();
      if (ctype.includes('application/json')) {
        const data = JSON.parse(body) as any;
        const txt = data?.choices?.[0]?.message?.content ?? data?.message ?? data?.error?.message ?? '';
        return String(txt || '');
      }
      const parsed = extractDelta(body);
      return String(parsed.replace ? parsed.text : parsed.text || '').trim();
    };
    try {
      return cleanSpoken(await ask(defaultChatModel()));
    } catch {
      try {
        return cleanSpoken(await ask('pollinations/openai-fast'));
      } catch (e) {
        throw new Error('Модель не ответила: ' + String((e as Error)?.message || e));
      }
    }
  }

  private async greet(call: CallState): Promise<void> {
    await sleep(500);
    if (this.active !== call || call.phase !== 'connected') return;
    let text = cleanSpoken(call.greeting);
    if (!text) {
      try {
        text = await this.llmText(call, '', true);
      } catch (e) {
        call.error = String((e as Error)?.message || e);
      }
    }
    if (!text) text = 'Алло, здравствуйте! Это Project Tor. Чем могу помочь?';
    const ok = await this.speak(call, text);
    if (ok) call.history.push({ role: 'assistant', content: text });
    if (this.active === call) {
      call.busy = false;
      call.listen = true;
      call.rx = Buffer.alloc(0);
    }
  }

  private handleFrames(chatId: bigint, mode: number, device: number, frames: any[]): void {
    const call = this.active;
    if (!call || call.uid !== chatId) return;
    if (Number(mode) !== Number(StreamMode.PLAYBACK) || Number(device) !== Number(StreamDevice.MICROPHONE)) return;
    if (call.phase !== 'connected' || call.busy || !call.listen) return;
    const now = Date.now();
    for (const f of frames) {
      const data: Buffer = Buffer.from(f?.data ?? []);
      if (!data.length) continue;
      const rms = rmsOf(data);
      if (!call.speaking) {
        if (rms > 450) {
          call.speaking = true;
          call.speechStart = now;
          call.lastVoice = now;
          call.rx = Buffer.from(data);
        }
        continue;
      }
      call.rx = Buffer.concat([call.rx, data]);
      if (rms > 450) call.lastVoice = now;
      const silenceMs = now - call.lastVoice;
      const totalMs = now - call.speechStart;
      if ((silenceMs > 900 && totalMs > 500) || totalMs > 14000) {
        const pcm = call.rx;
        const hadVoice = call.lastVoice - call.speechStart > 150;
        call.rx = Buffer.alloc(0);
        call.speaking = false;
        if (hadVoice && pcm.length > 48000) {
          call.busy = true;
          call.listen = false;
          void this.onUtterance(call, pcm).catch((e) => {
            call.error = String((e as Error)?.message || e);
            call.busy = false;
            call.listen = true;
          });
          return;
        }
      }
    }
  }

  private async onUtterance(call: CallState, pcm: Buffer): Promise<void> {
    if (this.active !== call || call.phase !== 'connected') return;
    let text = '';
    try {
      const wav = pcm48StereoToWav16k(pcm);
      const stt = await transcribeLocal({ audio: wav.toString('base64'), language: 'ru' });
      text = String(stt?.text || '').trim();
    } catch (e) {
      call.error = 'STT: ' + String((e as Error)?.message || e);
    }
    if (!text || text.length < 2) {
      if (this.active === call) {
        call.busy = false;
        call.listen = true;
        call.rx = Buffer.alloc(0);
      }
      return;
    }
    call.history.push({ role: 'user', content: text });
    let reply = '';
    try {
      reply = await this.llmText(call, text);
    } catch (e) {
      call.error = String((e as Error)?.message || e);
    }
    if (reply) {
      const ok = await this.speak(call, reply);
      if (ok) call.history.push({ role: 'assistant', content: reply });
    } else {
      await this.speak(call, 'Извините, я не расслышал. Повторите, пожалуйста.');
    }
    if (this.active === call) {
      call.busy = false;
      call.listen = true;
      call.rx = Buffer.alloc(0);
      call.speaking = false;
    }
  }

  private connectServers(connections: any[]): any[] {
    const out: any[] = [];
    for (const s of Array.isArray(connections) ? connections : []) {
      try {
        const cls = String(s?.className || s?.constructor?.name || '');
        const base = {
          id: BigInt(s.id),
          ipv4: String(s.ip || ''),
          ipv6: String(s.ipv6 || ''),
          port: Number(s.port) || 0
        };
        if (cls === 'PhoneConnectionWebrtc' || s.username !== undefined || s.stun !== undefined || s.turn !== undefined) {
          out.push({ ...base, username: String(s.username || ''), password: String(s.password || ''), turn: !!s.turn, stun: !!s.stun, tcp: false, peerTag: [] });
        } else {
          out.push({ ...base, username: '', password: '', turn: true, stun: false, tcp: !!s.tcp, peerTag: s.peerTag ? Array.from(Buffer.from(s.peerTag)) : [] });
        }
      } catch {
        /* пропускаем битый сервер */
      }
    }
    return out;
  }

  private async connectMedia(call: CallState, pc: any): Promise<void> {
    if (call.connecting || call.phase === 'connected' || call.phase === 'ended') return;
    call.connecting = true;
    call.phase = 'connecting';
    try {
      const nt = this.ensureNt();
      const servers = this.connectServers(pc.connections || []);
      const proto = pc.protocol || {};
      const versions = Array.isArray(proto.libraryVersions) && proto.libraryVersions.length ? proto.libraryVersions : NTgCalls.getProtocol().libraryVersions;
      const p2pAllowed = pc.p2pAllowed !== false;
      let custom = '{}';
      const raw = pc.customParameters && typeof pc.customParameters === 'object' ? String(pc.customParameters.data ?? '') : '';
      if (raw && raw.trim().startsWith('{')) custom = raw;
      await nt.connectP2p(call.uid, servers, versions, p2pAllowed, custom);
    } catch (e) {
      call.error = 'P2P: ' + String((e as Error)?.message || e);
      this.endCall(call);
      throw e;
    } finally {
      call.connecting = false;
    }
  }

  private inputPeerCall(call: CallState): any {
    return new Api.InputPhoneCall({ id: bigInt(String(call.inputCall.id)), accessHash: bigInt(String(call.inputCall.accessHash)) });
  }

  private findCallByPhoneId(id: unknown): CallState | null {
    const key = String(id ?? '');
    if (this.active && this.active.id === key) return this.active;
    return null;
  }

  private endCall(call: CallState, reason?: string): void {
    if (call.phase !== 'ended') {
      call.phase = 'ended';
      call.endedAt = Date.now();
      if (reason) call.error = reason;
    }
    if (this.active === call) {
      this.lastCall = callSummary(call);
      this.active = null;
      if (NT_OWNER === this) NT_OWNER = null;
    }
    try {
      const nt = this.nt;
      if (nt) {
        void nt.stop(call.uid).catch(() => {});
      }
    } catch {
      /* ignore */
    }
  }

  /** Разбор UpdatePhoneCall / UpdatePhoneCallSignalingData из GramJS. */
  handleUpdate(upd: any): void {
    try {
      const cn = String(upd?.className || upd?.constructor?.name || '');
      if (cn === 'UpdatePhoneCallSignalingData') {
        const id = String(upd.phoneCallId ?? '');
        const call = this.findCallByPhoneId(id);
        if (call && call.phase === 'connected') {
          void this.ensureNt()
            .sendSignalingData(call.uid, Array.from(Buffer.from(upd.data ?? [])) as any)
            .catch(() => {});
        }
        return;
      }
      if (cn === 'UpdatePhoneCall') {
        void this.onPhoneCall(upd.phoneCall).catch(() => {});
      }
    } catch {
      /* ignore */
    }
  }

  private async onPhoneCall(pc: any): Promise<void> {
    const cls = String(pc?.className || pc?.constructor?.name || '');
    const id = String(pc?.id ?? '');
    if (cls === 'PhoneCallRequested') {
      const uid = BigInt(pc.adminId ?? pc.participantId ?? 0);
      const entry: IncomingCall = {
        id,
        inputCall: { id: BigInt(pc.id), accessHash: BigInt(pc.accessHash) },
        uid,
        gAHash: Buffer.from(pc.gAHash ?? []),
        title: '',
        at: Date.now()
      };
      this.incoming.set(id, entry);
      try {
        await this.deps.invoke(new Api.phone.ReceivedCall({ peer: new Api.InputPhoneCall({ id: bigInt(String(entry.inputCall.id)), accessHash: bigInt(String(entry.inputCall.accessHash)) }) }));
      } catch {
        /* необязательно */
      }
      this.deps.onIncomingCall?.({ id, userId: String(uid), title: '', at: entry.at });
      return;
    }
    if (cls === 'PhoneCallAccepted') {
      const call = this.findCallByPhoneId(id);
      if (!call || !call.outgoing || call.accepting || call.phase === 'connected' || call.phase === 'ended') return;
      call.accepting = true;
      try {
        const nt = this.ensureNt();
        const auth = await nt.exchangeKeys(call.uid, Array.from(Buffer.from(pc.gB ?? [])) as any, 0n);
        call.phase = 'accepted';
        const res: any = await this.deps.invoke(
          new Api.phone.ConfirmCall({
            peer: this.inputPeerCall(call),
            gA: Buffer.from(auth.gAOrB),
            keyFingerprint: bigInt(String(auth.keyFingerprint)),
            protocol: this.protocol()
          })
        );
        const confirmed = res?.phoneCall ?? res;
        await this.connectMedia(call, confirmed);
      } catch (e) {
        call.error = String((e as Error)?.message || e);
        this.endCall(call);
      }
      return;
    }
    if (cls === 'PhoneCall') {
      const call = this.findCallByPhoneId(id);
      if (!call || call.phase === 'connected' || call.phase === 'ended' || call.phase === 'connecting') return;
      if (call.outgoing) {
        await this.connectMedia(call, pc);
        return;
      }
      // Входящий: получили подтверждённые серверы и gAOrB — подтверждаем ключ и подключаемся.
      try {
        const nt = this.ensureNt();
        if (pc.gAOrB && pc.keyFingerprint !== undefined) {
          await nt.exchangeKeys(call.uid, Array.from(Buffer.from(pc.gAOrB)) as any, BigInt(pc.keyFingerprint));
        }
        await this.connectMedia(call, pc);
      } catch (e) {
        call.error = String((e as Error)?.message || e);
        this.endCall(call);
      }
      return;
    }
    if (cls === 'PhoneCallDiscarded') {
      const call = this.findCallByPhoneId(id);
      if (call) {
        const rn = String(pc.reason?.className || '');
        this.endCall(call, rn.includes('Busy') ? 'Собеседник занят или отклонил звонок' : 'Звонок завершён');
      }
      this.incoming.delete(id);
      return;
    }
  }

  private async preflight(): Promise<string | null> {
    if (process.env.PANEL_TTS_FAKE === '1') return null;
    try {
      const tts = await ttsStatus();
      if (!tts.installedVoices || !tts.installedVoices.length) {
        return 'Не установлен голос для озвучки — открой Настройки → Уведомления и установи голос (например, «Дмитрий»), затем повтори звонок';
      }
    } catch {
      /* проверим при озвучке */
    }
    try {
      const stt = sttStatus();
      if (!stt.installedModels || !stt.installedModels.length) {
        return 'Не установлена модель распознавания речи — открой Настройки → Уведомления и установи модель STT, затем повтори звонок';
      }
    } catch {
      /* проверим при распознавании */
    }
    return null;
  }

  async callStart(input: { chat: string; goal?: string; greeting?: string; waitMs?: number }): Promise<Record<string, unknown>> {
    const chat = String(input.chat ?? '').trim();
    if (!chat) return { ok: false, error: 'Укажи кому звонить: chat — имя, @username или id пользователя' };
    const pre = await this.preflight();
    if (pre) return { ok: false, error: pre };
    if (this.active && this.active.phase !== 'ended') {
      return { ok: false, error: 'Уже идёт звонок с ' + (this.active.title || this.active.id) + ' — сначала заверши его (call_hangup)' };
    }
    if (NT_OWNER && NT_OWNER !== this && NT_OWNER.hasActive()) {
      return { ok: false, error: 'Уже идёт звонок через другой аккаунт Telegram — сначала заверши его (call_hangup), затем звони с этого аккаунта' };
    }
    const user = await this.deps.resolveUser(chat);
    if (!user.userId || user.userId <= 0n) return { ok: false, error: 'Не удалось найти пользователя для звонка: ' + chat };
    let nt: NTgCalls;
    try {
      NT_OWNER = this;
      nt = this.ensureNt();
    } catch (e) {
      if (NT_OWNER === this && !this.hasActive()) NT_OWNER = null;
      return { ok: false, error: ntInitError(e) };
    }
    let dh: { g: number; p: number[]; random: number[] };
    try {
      dh = await this.getDh();
    } catch (e) {
      return { ok: false, error: String((e as Error)?.message || e) };
    }
    try {
      await nt.createP2pCall(user.userId);
      await this.setupAudio(user.userId);
      const gAHash = await nt.initExchange(user.userId, dh as any, null as any);
      const res: any = await this.deps.invoke(
        new Api.phone.RequestCall({
          userId: new Api.InputUser({ userId: bigInt(String(user.userId)), accessHash: bigInt(String(user.accessHash)) }),
          randomId: randomInt(1, 0x7fffffff),
          gAHash: Buffer.from(gAHash),
          protocol: this.protocol(),
          video: false
        })
      );
      const pc = res?.phoneCall ?? res;
      if (!pc || pc.id === undefined || pc.accessHash === undefined) return { ok: false, error: 'Telegram не создал звонок' };
      const call: CallState = {
        id: String(pc.id),
        uid: user.userId,
        inputCall: { id: BigInt(pc.id), accessHash: BigInt(pc.accessHash) },
        title: user.title || chat,
        outgoing: true,
        phase: 'calling',
        goal: String(input.goal ?? '').trim(),
        greeting: String(input.greeting ?? '').trim(),
        createdAt: Date.now(),
        history: [],
        rx: Buffer.alloc(0),
        speaking: false,
        speechStart: 0,
        lastVoice: 0,
        busy: false,
        listen: false,
        seq: 0
      };
      this.active = call;
      const rawWait = input.waitMs === undefined ? 20000 : Number(input.waitMs);
      const waitMs = Math.max(0, Math.min(60000, Number.isFinite(rawWait) ? rawWait : 20000));
      const until = Date.now() + waitMs;
      while (Date.now() < until && this.active === call && call.phase !== 'connected' && call.phase !== 'ended') {
        await sleep(250);
      }
      if (this.active !== call) return { ok: false, phase: 'ended', error: call.error || 'Звонок завершён' };
      return { ok: true, call: callSummary(call), ...(call.phase === 'connected' ? {} : { note: 'Звонок идёт — собеседник ещё не ответил' }) };
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      if (this.active && this.active.outgoing && this.active.uid === user.userId) {
        this.lastCall = callSummary({ ...this.active, phase: 'ended', endedAt: Date.now(), error: msg });
        this.active = null;
      }
      try {
        await nt.stop(user.userId);
      } catch {
        /* ignore */
      }
      if (NT_OWNER === this && !this.hasActive()) NT_OWNER = null;
      return { ok: false, error: /initialized more than once/i.test(msg) ? ntInitError(e) : 'Не удалось позвонить: ' + msg };
    }
  }

  async callAnswer(input: { callId?: string; goal?: string; greeting?: string; waitMs?: number }): Promise<Record<string, unknown>> {
    if (this.active && this.active.phase !== 'ended') return { ok: false, error: 'Уже идёт звонок' };
    if (NT_OWNER && NT_OWNER !== this && NT_OWNER.hasActive()) {
      return { ok: false, error: 'Уже идёт звонок через другой аккаунт Telegram — сначала заверши его (call_hangup)' };
    }
    const pre = await this.preflight();
    if (pre) return { ok: false, error: pre };
    const id = String(input.callId ?? '').trim();
    const entry = id ? this.incoming.get(id) : [...this.incoming.values()].sort((a, b) => b.at - a.at)[0];
    if (!entry) return { ok: false, error: 'Нет входящего звонка для ответа' };
    this.incoming.delete(entry.id);
    let nt: NTgCalls;
    try {
      NT_OWNER = this;
      nt = this.ensureNt();
    } catch (e) {
      if (NT_OWNER === this && !this.hasActive()) NT_OWNER = null;
      this.incoming.set(entry.id, entry);
      return { ok: false, error: ntInitError(e) };
    }
    try {
      const dh = await this.getDh();
      await nt.createP2pCall(entry.uid);
      await this.setupAudio(entry.uid);
      const gB = await nt.initExchange(entry.uid, dh as any, Array.from(entry.gAHash) as any);
      const call: CallState = {
        id: entry.id,
        uid: entry.uid,
        inputCall: entry.inputCall,
        title: entry.title || String(entry.uid),
        outgoing: false,
        phase: 'accepted',
        goal: String(input.goal ?? '').trim(),
        greeting: String(input.greeting ?? '').trim(),
        createdAt: Date.now(),
        history: [],
        rx: Buffer.alloc(0),
        speaking: false,
        speechStart: 0,
        lastVoice: 0,
        busy: false,
        listen: false,
        seq: 0
      };
      this.active = call;
      const res: any = await this.deps.invoke(
        new Api.phone.AcceptCall({
          peer: new Api.InputPhoneCall({ id: bigInt(String(entry.inputCall.id)), accessHash: bigInt(String(entry.inputCall.accessHash)) }),
          gB: Buffer.from(gB),
          protocol: this.protocol()
        })
      );
      const accepted = res?.phoneCall ?? res;
      call.phase = 'accepted';
      if (accepted && String(accepted.className || '') === 'PhoneCall') {
        try {
          if (accepted.gAOrB && accepted.keyFingerprint !== undefined) {
            await nt.exchangeKeys(call.uid, Array.from(Buffer.from(accepted.gAOrB)) as any, BigInt(accepted.keyFingerprint));
          }
          await this.connectMedia(call, accepted);
        } catch (e) {
          call.error = String((e as Error)?.message || e);
          this.endCall(call);
        }
      }
      const rawWait = input.waitMs === undefined ? 15000 : Number(input.waitMs);
      const waitMs = Math.max(0, Math.min(60000, Number.isFinite(rawWait) ? rawWait : 15000));
      const until = Date.now() + waitMs;
      while (Date.now() < until && this.active === call && String(call.phase) !== 'connected' && String(call.phase) !== 'ended') await sleep(250);
      if (this.active !== call) return { ok: false, phase: 'ended', error: call.error || 'Звонок завершён' };
      return { ok: true, call: callSummary(call) };
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      if (this.active && !this.active.outgoing && this.active.uid === entry.uid) {
        this.lastCall = callSummary({ ...this.active, phase: 'ended', endedAt: Date.now(), error: msg });
        this.active = null;
      }
      try {
        await nt.stop(entry.uid);
      } catch {
        /* ignore */
      }
      if (NT_OWNER === this && !this.hasActive()) NT_OWNER = null;
      return { ok: false, error: /initialized more than once/i.test(msg) ? ntInitError(e) : 'Не удалось ответить на звонок: ' + msg };
    }
  }

  async callHangup(): Promise<Record<string, unknown>> {
    const call = this.active;
    if (!call) return { ok: true, note: 'Активного звонка нет' };
    try {
      if (call.inputCall) {
        const duration = call.connectedAt ? Math.max(1, Math.round((Date.now() - call.connectedAt) / 1000)) : 0;
        await this.deps.invoke(
          new Api.phone.DiscardCall({
            peer: this.inputPeerCall(call),
            duration,
            reason: new Api.PhoneCallDiscardReasonHangup(),
            connectionId: bigInt(0)
          })
        );
      }
    } catch {
      /* уже завершён */
    }
    this.endCall(call, 'Звонок завершён');
    return { ok: true, call: this.lastCall };
  }

  async callSay(text: string): Promise<Record<string, unknown>> {
    const call = this.active;
    if (!call || call.phase !== 'connected') return { ok: false, error: 'Нет активного соединённого звонка' };
    const clean = cleanSpoken(text);
    if (!clean) return { ok: false, error: 'Пустой текст' };
    const ok = await this.speak(call, clean);
    if (ok) call.history.push({ role: 'assistant', content: clean });
    return ok ? { ok: true, call: callSummary(call) } : { ok: false, error: call.error || 'Не удалось озвучить' };
  }

  callStatus(): Record<string, unknown> {
    return {
      ok: true,
      active: callSummary(this.active),
      incoming: [...this.incoming.values()].map((i) => ({ id: i.id, userId: String(i.uid), at: i.at })),
      last: this.lastCall
    };
  }

  async stop(): Promise<void> {
    if (this.active) {
      try {
        await this.callHangup();
      } catch {
        /* ignore */
      }
    }
    this.incoming.clear();
    try {
      this.nt = null;
      if (NT_OWNER === this) NT_OWNER = null;
    } catch {
      /* ignore */
    }
  }
}
