/**
 * Голосовые OGG Opus (Telegram) ↔ WAV PCM16.
 * Кодирование и декодирование — libopus через opusscript (WASM), OGG-контейнер
 * разбираем и собираем сами: Telegram присылает голосовые как OGG Opus, а локальный
 * распознаватель (Whisper / Vosk / Parakeet) и TTS работают с WAV 16 кГц / моно.
 */
import OpusScript from 'opusscript';

const OGG_CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    t[i] = r >>> 0;
  }
  return t;
})();

function oggCrc(buf: Buffer): number {
  let crc = 0;
  for (let i = 0; i < buf.length; i++) {
    crc = ((crc << 8) ^ OGG_CRC_TABLE[((crc >>> 24) & 0xff) ^ buf[i]]) >>> 0;
  }
  return crc >>> 0;
}

/** WAV PCM16 (моно или стерео) → { sampleRate, channels, samples моно Int16 }. */
export function parseWav(buf: Buffer): { sampleRate: number; channels: number; samples: Int16Array } {
  if (buf.length < 44 || buf.subarray(0, 4).toString('latin1') !== 'RIFF') throw new Error('Не WAV-файл');
  let off = 12;
  let channels = 1;
  let sampleRate = 16000;
  let bits = 16;
  let dataStart = -1;
  let dataLen = 0;
  while (off + 8 <= buf.length) {
    const id = buf.subarray(off, off + 4).toString('latin1');
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ' && body + 16 <= buf.length) {
      channels = Math.max(1, buf.readUInt16LE(body + 2));
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
    } else if (id === 'data') {
      dataStart = body;
      dataLen = Math.min(size, buf.length - body);
      break;
    }
    off = body + size + (size & 1);
  }
  if (dataStart < 0 || dataLen <= 0) throw new Error('В WAV нет звуковых данных');
  if (bits !== 16) throw new Error('Поддерживается только WAV PCM16');
  const frames = Math.floor(dataLen / (2 * channels));
  const mono = new Int16Array(frames);
  const dv = new DataView(buf.buffer, buf.byteOffset + dataStart, frames * 2 * channels);
  for (let i = 0; i < frames; i++) {
    if (channels === 1) {
      mono[i] = dv.getInt16(i * 2, true);
    } else {
      let s = 0;
      for (let c = 0; c < channels; c++) s += dv.getInt16((i * channels + c) * 2, true);
      mono[i] = Math.max(-32768, Math.min(32767, Math.round(s / channels)));
    }
  }
  return { sampleRate, channels, samples: mono };
}

/** WAV PCM16 16 кГц моно из Int16-сэмплов. */
export function makeWav16k(samples: Int16Array, sampleRate = 16000): Buffer {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0, 'latin1');
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write('WAVE', 8, 'latin1');
  out.write('fmt ', 12, 'latin1');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 'latin1');
  out.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) out.writeInt16LE(samples[i], 44 + i * 2);
  return out;
}

function resamplePcm(samples: Int16Array, from: number, to: number): Int16Array {
  if (from === to || !samples.length) return samples;
  const ratio = from / to;
  const outLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Int16Array(outLen);
  // При понижении частоты усредняем несколько соседних сэмплов — меньше шума и алиасов.
  const span = ratio > 1.5 ? Math.round(ratio) : 1;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    if (span > 1) {
      const start = Math.max(0, Math.floor(pos - span / 2));
      let sum = 0;
      let n = 0;
      for (let k = 0; k < span && start + k < samples.length; k++) {
        sum += samples[start + k];
        n++;
      }
      out[i] = Math.max(-32768, Math.min(32767, Math.round(sum / Math.max(1, n))));
    } else {
      const i0 = Math.floor(pos);
      const i1 = Math.min(samples.length - 1, i0 + 1);
      const frac = pos - i0;
      out[i] = Math.round(samples[i0] * (1 - frac) + samples[i1] * frac);
    }
  }
  return out;
}

/* ---------------- OGG-страницы ---------------- */

/** Разобрать OGG-поток на пакеты (склейка сегментов через границы страниц). */
function oggPackets(buf: Buffer): Buffer[] {
  const packets: Buffer[] = [];
  let off = 0;
  let cur: Buffer[] = [];
  let curLen = 0;
  while (off + 27 <= buf.length) {
    if (buf.subarray(off, off + 4).toString('latin1') !== 'OggS') {
      const next = buf.indexOf('OggS', off + 1, 'latin1');
      if (next < 0) break;
      off = next;
      continue;
    }
    const segs = buf[off + 26];
    const tableStart = off + 27;
    const dataStart = tableStart + segs;
    if (dataStart > buf.length) break;
    let p = dataStart;
    for (let i = 0; i < segs; i++) {
      const len = buf[tableStart + i];
      if (p + len > buf.length) return packets;
      if (len > 0) {
        cur.push(buf.subarray(p, p + len));
        curLen += len;
      }
      p += len;
      if (len < 255) {
        if (curLen > 0) packets.push(Buffer.concat(cur, curLen));
        cur = [];
        curLen = 0;
      }
    }
    off = p;
  }
  return packets;
}

function oggPage(headerType: number, granule: bigint, serial: number, seq: number, packet: Buffer): Buffer {
  const segs: number[] = [];
  let left = packet.length;
  while (left >= 255) {
    segs.push(255);
    left -= 255;
  }
  segs.push(left);
  const page = Buffer.alloc(27 + segs.length + packet.length);
  page.write('OggS', 0, 'latin1');
  page[4] = 0;
  page[5] = headerType;
  page.writeBigUInt64LE(granule, 6);
  page.writeUInt32LE(serial >>> 0, 14);
  page.writeUInt32LE(seq >>> 0, 18);
  page.writeUInt32LE(0, 22);
  page[26] = segs.length;
  for (let i = 0; i < segs.length; i++) page[27 + i] = segs[i];
  packet.copy(page, 27 + segs.length);
  const crc = oggCrc(page);
  page.writeUInt32LE(crc, 22);
  return page;
}

/**
 * Декодировать OGG Opus (голосовое Telegram) в моно PCM16 48 кГц.
 * Понимает OpusHead/OpusTags и пакеты, разбитые между страницами.
 */
export function decodeOggOpus(ogg: Buffer): { samples: Int16Array; sampleRate: 48000; preSkip: number } {
  const packets = oggPackets(ogg);
  const head = packets.find((p) => p.length >= 19 && p.subarray(0, 8).toString('latin1') === 'OpusHead');
  if (!head) throw new Error('В файле нет дорожки Opus');
  const channels = Math.max(1, Math.min(2, head[9]));
  const preSkip = head.readUInt16LE(10);
  const audio = packets.filter(
    (p) => p.length > 0 && p.subarray(0, 8).toString('latin1') !== 'OpusHead' && p.subarray(0, 8).toString('latin1') !== 'OpusTags'
  );
  if (!audio.length) throw new Error('В голосовом нет звука');
  const dec = new OpusScript(48000, channels, OpusScript.Application.AUDIO);
  const parts: Int16Array[] = [];
  let total = 0;
  try {
    for (const pkt of audio) {
      let pcm: Buffer;
      try {
        pcm = dec.decode(pkt);
      } catch {
        continue;
      }
      const frames = Math.floor(pcm.length / (2 * channels));
      if (!frames) continue;
      const mono = new Int16Array(frames);
      for (let i = 0; i < frames; i++) {
        if (channels === 1) mono[i] = pcm.readInt16LE(i * 2);
        else mono[i] = Math.round((pcm.readInt16LE(i * 4) + pcm.readInt16LE(i * 4 + 2)) / 2);
      }
      parts.push(mono);
      total += frames;
    }
  } finally {
    try {
      dec.delete();
    } catch {
      /* ignore */
    }
  }
  if (!total) throw new Error('Не удалось декодировать голосовое');
  const all = new Int16Array(total);
  let off = 0;
  for (const p of parts) {
    all.set(p, off);
    off += p.length;
  }
  const skip = Math.min(preSkip, all.length);
  return { samples: all.subarray(skip), sampleRate: 48000, preSkip };
}

/** Голосовое OGG Opus → WAV PCM16 16 кГц моно (для локального распознавания речи). */
export function oggOpusToWav(ogg: Buffer): Buffer {
  const { samples } = decodeOggOpus(ogg);
  return makeWav16k(resamplePcm(samples, 48000, 16000), 16000);
}

/** Собрать OGG Opus из моно PCM (любая частота, обычно WAV от TTS). */
export function encodeOggOpusFromWav(wav: Buffer): { ogg: Buffer; durationSec: number } {
  const parsed = parseWav(wav);
  const pcm48 = resamplePcm(parsed.samples, parsed.sampleRate, 48000);
  const FRAME = 960; // 20 мс при 48 кГц
  const realFrames = Math.max(1, Math.ceil(pcm48.length / FRAME));
  const enc = new OpusScript(48000, 1, OpusScript.Application.AUDIO);
  const packets: Buffer[] = [];
  try {
    try {
      enc.setBitrate(24000);
    } catch {
      /* не критично */
    }
    for (let i = 0; i < realFrames; i++) {
      // opusscript ждёт сырые байты PCM16 little-endian (Buffer), а не Int16Array.
      const frame = Buffer.alloc(FRAME * 2);
      const start = i * FRAME;
      const len = Math.min(FRAME, Math.max(0, pcm48.length - start));
      for (let k = 0; k < len; k++) frame.writeInt16LE(pcm48[start + k], k * 2);
      packets.push(enc.encode(frame, FRAME));
    }
  } finally {
    try {
      enc.delete();
    } catch {
      /* ignore */
    }
  }
  const preSkip = 312;
  const serial = (Math.random() * 0xffffffff) >>> 0;
  const pages: Buffer[] = [];
  // OpusHead
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'latin1');
  head[8] = 1;
  head[9] = 1;
  head.writeUInt16LE(preSkip, 10);
  head.writeUInt32LE(48000, 12);
  head.writeInt16LE(0, 16);
  head[18] = 0;
  pages.push(oggPage(0x02, 0n, serial, 0, head));
  // OpusTags
  const vendor = Buffer.from('Project Tor', 'utf8');
  const tags = Buffer.alloc(8 + 4 + vendor.length + 4);
  tags.write('OpusTags', 0, 'latin1');
  tags.writeUInt32LE(vendor.length, 8);
  vendor.copy(tags, 12);
  tags.writeUInt32LE(0, 12 + vendor.length);
  pages.push(oggPage(0, 0n, serial, 1, tags));
  // Аудио: один пакет на страницу; последняя страница подрезает хвост до реальной длины.
  let seq = 2;
  for (let i = 0; i < packets.length; i++) {
    const last = i === packets.length - 1;
    const realSamples = Math.min(pcm48.length, (i + 1) * FRAME);
    const granule = BigInt(preSkip + realSamples);
    pages.push(oggPage(last ? 0x04 : 0, granule, serial, seq++, packets[i]));
  }
  return { ogg: Buffer.concat(pages), durationSec: Math.round((pcm48.length / 48000) * 100) / 100 };
}
