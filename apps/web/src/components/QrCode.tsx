import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

/**
 * QR-код ссылки подключения телефона. Рисуем SVG сами (библиотека qrcode-generator),
 * без внешних картинок — работает и без интернета.
 */
export default function QrCode({ text, size = 190 }: { text: string; size?: number }) {
  const svg = useMemo(() => {
    try {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch {
      return '';
    }
  }, [text]);
  if (!svg) return null;
  return <div className="ra-qr" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
