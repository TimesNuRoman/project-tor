/**
 * Текст из консоли Windows: UTF-8, если байты валидные; иначе OEM-кодировка
 * (cp866, её пишет cmd и старые консольные программы) или ANSI (cp1251).
 * Общий модуль для computer exec, песочницы и терминала рабочей среды.
 */
export function decodeWinOutput(buf: Buffer): string {
  if (!buf.length) return '';
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    /* старые консольные программы пишут в кодировке консоли, а не в UTF-8 */
  }
  let high = 0;
  let low = 0;
  for (const b of buf) {
    if (b >= 0x80) {
      high++;
      if (b < 0xc0) low++;
    }
  }
  const enc = high > 0 && low / high > 0.12 ? 'ibm866' : 'windows-1251';
  try {
    return new TextDecoder(enc).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

/** Текст вывода: на Windows — с подбором кодировки, на остальных — UTF-8. */
export function decodeOutput(buf: Buffer): string {
  return process.platform === 'win32' ? decodeWinOutput(buf) : buf.toString('utf8');
}
