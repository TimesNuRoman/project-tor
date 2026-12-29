import { describe, expect, it } from 'vitest';
import {
  KIT_CATS,
  KIT_COMPONENTS,
  KIT_FOOTER_CSS_MARK,
  KIT_FOOTER_JS_MARK,
  KIT_SCROLL_CSS_MARK,
  KIT_SCROLL_JS_MARK,
  KIT_VIDEO_CSS_MARK,
  KIT_VIDEO_JS_MARK,
  KIT_XR_CSS_MARK,
  KIT_XR_JS_MARK,
  addKitComponent,
  kitApplyBg,
  kitBgOf,
  kitBgOn,
  kitDesignCss,
  kitDesignOf,
  kitFind,
  kitFontValue,
  kitColorValue,
  kitMediaSrc,
  kitPreviewDoc,
  kitResolve,
  type Document
} from '../src/index';

const empty = (): Document => ({
  version: 1,
  size: { w: 1200, h: 800 },
  background: '#ffffff',
  nodes: [],
  activeSheetId: 'sheet_1',
  sheets: [{ id: 'sheet_1', name: 'Лист 1', w: 1200, h: 800, background: '#ffffff', nodes: [] }]
});

function htmlOf(r: { doc: Document }): string {
  return r.doc.sheets![0].code!.html;
}
function codeOf(r: { doc: Document }): { html: string; css: string; js: string } {
  return r.doc.sheets![0].code!;
}

describe('kit: новые категории — видео, 3D и AR, прокрутка, подвалы', () => {
  it('категории и число компонентов', () => {
    expect(KIT_CATS.map((c) => c.id)).toContain('video');
    expect(KIT_CATS.map((c) => c.id)).toContain('xr');
    expect(KIT_CATS.map((c) => c.id)).toContain('scroll');
    expect(KIT_CATS.map((c) => c.id)).toContain('footer');
    expect(KIT_CATS.find((c) => c.id === 'video')?.name).toBe('Видео');
    expect(KIT_CATS.find((c) => c.id === 'xr')?.name).toBe('3D и AR');
    expect(KIT_CATS.find((c) => c.id === 'scroll')?.name).toBe('Эффекты прокрутки');
    expect(KIT_CATS.find((c) => c.id === 'footer')?.name).toBe('Подвалы');
    expect(KIT_COMPONENTS.length).toBe(79);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'video').map((c) => c.id)).toEqual([
      'video-hero',
      'video-player',
      'video-cards',
      'video-split'
    ]);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'footer').map((c) => c.id)).toEqual([
      'footer-mini',
      'footer-simple',
      'footer-cols',
      'footer-cta',
      'footer-news'
    ]);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'xr').map((c) => c.id)).toEqual([
      'model3d-viewer',
      'model3d-cube',
      'model3d-carousel',
      'ar-room',
      'ar-stage'
    ]);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'scroll').map((c) => c.id)).toEqual([
      'scroll-reveal',
      'scroll-progress',
      'scroll-parallax',
      'scroll-sticky',
      'scroll-marquee'
    ]);
    expect(kitFind('видео хиро')?.id).toBe('video-hero');
    expect(kitFind('подвал')?.id).toBe('footer-mini');
    expect(kitFind('3d')?.id).toBe('model3d-viewer');
    expect(kitFind('дополненная реальность')?.id).toBe('ar-room');
    expect(kitFind('параллакс')?.id).toBe('scroll-parallax');
  });
});

describe('kit: видео', () => {
  it('video-hero — видео на фоне с автоплеем без звука и постером', () => {
    const r = addKitComponent(empty(), 'video-hero', {});
    expect(r.changed).toBe(true);
    const h = htmlOf(r);
    expect(h).toContain('<video class="mk-vhero-vid"');
    expect(h).toContain('autoplay muted loop playsinline');
    expect(h).toContain('poster="/photos/code.jpg"');
    expect(h).toContain('data-mk-video="hero"');
    const c = codeOf(r);
    expect(c.css).toContain(KIT_VIDEO_CSS_MARK);
    expect(c.js).toContain(KIT_VIDEO_JS_MARK);
    expect(r.summary).toContain('mk-video');
  });

  it('video-player и video-split: нативные контролы, постер и ссылка', () => {
    const r = addKitComponent(empty(), 'video-player', { video: 'https://example.com/a.mp4', poster: 'city' });
    const h = htmlOf(r);
    expect(h).toContain('controls playsinline');
    expect(h).toContain('src="https://example.com/a.mp4"');
    expect(h).toContain('poster="/photos/city.jpg"');
    const r2 = addKitComponent(empty(), 'video-split', { reverse: '1' });
    expect(htmlOf(r2)).toContain('mk-vsplit--rev');
  });

  it('video-cards: карточки с постерами, длительностью и лайтбоксом', () => {
    const r = addKitComponent(empty(), 'video-cards', {});
    const h = htmlOf(r);
    expect(h.match(/class="mk-vcard"/g)?.length).toBe(3);
    expect(h).toContain('data-mk-vsrc="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4"');
    expect(h).toContain('data-mk-vposter="/photos/code.jpg"');
    expect(h).toContain('class="mk-vlight" hidden');
    expect(h).toContain('Обзор проекта');
  });
});

describe('kit: подвалы сайта', () => {
  it('каждый из пяти подвалов собирается по своим данным', () => {
    const cols = addKitComponent(empty(), 'footer-cols', {
      brand: 'Ромашка',
      columns: 'Услуги: Сайты, Приложения; О компании: О нас, Контакты',
      socials: 'TG | https://t.me/rom; VK | https://vk.com/rom'
    });
    const h = htmlOf(cols);
    expect(h).toContain('mk-ft-cols');
    expect(h).toContain('<span class="mk-footer-logo" aria-hidden="true">Р</span>');
    expect(h.match(/class="mk-ft-col"/g)?.length).toBe(2);
    expect(h).toContain('href="https://t.me/rom"');
    expect(h).toContain('Услуги');
    expect(codeOf(cols).css).toContain(KIT_FOOTER_CSS_MARK);
    expect(codeOf(cols).js).toContain(KIT_FOOTER_JS_MARK);

    const cta = addKitComponent(empty(), 'footer-cta', { phone: '+375 29 123-45-67', title: 'Готовы?' });
    expect(htmlOf(cta)).toContain('href="tel:+375291234567"');
    expect(htmlOf(cta)).toContain('Готовы?');

    const news = addKitComponent(empty(), 'footer-news', { ok: 'Принято!' });
    const nh = htmlOf(news);
    expect(nh).toContain('data-mk-news-form');
    expect(nh).toContain('data-mk-news-ok="Принято!"');
    expect(nh).toContain('type="email"');

    const mini = addKitComponent(empty(), 'footer-mini', {});
    expect(htmlOf(mini)).toContain('mk-ft-mini');
    expect(htmlOf(mini)).toContain('mk-footer-links');
  });
});

describe('kit: 3D и AR', () => {
  it('model3d-viewer: model-viewer с камерой, автоповоротом и AR-кнопкой', () => {
    const r = addKitComponent(empty(), 'model3d-viewer', { model: 'https://example.com/model.glb', poster: 'product' });
    const h = htmlOf(r);
    expect(h).toContain('<model-viewer src="https://example.com/model.glb"');
    expect(h).toContain('camera-controls');
    expect(h).toContain('auto-rotate');
    expect(h).toContain('ar ar-modes="webxr scene-viewer quick-look"');
    expect(h).toContain('slot="ar-button"');
    expect(h).toContain('poster="/photos/product.jpg"');
    expect(codeOf(r).css).toContain(KIT_XR_CSS_MARK);
    expect(codeOf(r).js).toContain(KIT_XR_JS_MARK);
    expect(r.summary).toContain('mk-xr');
    const h2 = htmlOf(addKitComponent(empty(), 'model3d-viewer', { auto: '0', ar: '0' }));
    expect(h2).not.toContain('auto-rotate');
    expect(h2).not.toContain('slot="ar-button"');
  });

  it('model3d-cube: шесть граней с фото и подсказки управления', () => {
    const r = addKitComponent(empty(), 'model3d-cube', { front: 'coffee' });
    const h = htmlOf(r);
    expect(h.match(/class="mk-xrc-face"/g)?.length).toBe(6);
    expect(h).toContain('data-face="front"');
    expect(h).toContain('src="/photos/coffee.jpg"');
    expect(h).toContain('data-mk-xrc-auto');
    expect(h).toContain('data-mk-xrc-reset');
  });

  it('model3d-carousel и AR-примерка', () => {
    const c = addKitComponent(empty(), 'model3d-carousel', {});
    expect(htmlOf(c).match(/class="mk-c3d-card"/g)?.length).toBe(5);
    expect(htmlOf(c)).toContain('data-mk-c3d-dir="-1"');
    const a = addKitComponent(empty(), 'ar-room', { photo: 'interior', object: 'product', size: '40' });
    const ah = htmlOf(a);
    expect(ah).toContain('class="mk-arroom-photo"');
    expect(ah).toContain('data-mk-w="40"');
    expect(ah).toContain('data-mk-arroom-size="+"');
  });

  it('ar-stage: AR-витрина с usdz для iPhone и статусом поддержки', () => {
    const r = addKitComponent(empty(), 'ar-stage', { ios: 'https://example.com/model.usdz' });
    const h = htmlOf(r);
    expect(h).toContain('ar ar-modes="webxr scene-viewer quick-look"');
    expect(h).toContain('ios-src="https://example.com/model.usdz"');
    expect(h).toContain('class="mk-ars-status"');
    expect(h).toContain('slot="ar-button"');
  });
});

describe('kit: эффекты прокрутки', () => {
  it('scroll-reveal: карточки с эффектом и задержкой', () => {
    const r = addKitComponent(empty(), 'scroll-reveal', { effect: 'zoom', step: '120' });
    const h = htmlOf(r);
    expect(h).toContain('class="mk-reveal-card mk-rv" data-mk-rv="zoom" data-mk-rv-delay="0"');
    expect(h).toContain('data-mk-rv-delay="120"');
    expect(h).toContain('data-mk-rv-delay="360"');
    expect(codeOf(r).css).toContain(KIT_SCROLL_CSS_MARK);
    expect(codeOf(r).js).toContain(KIT_SCROLL_JS_MARK);
    expect(r.summary).toContain('mk-scroll');
  });

  it('scroll-progress, parallax, sticky, marquee', () => {
    const p = addKitComponent(empty(), 'scroll-progress', { thickness: '6', show: '1' });
    expect(htmlOf(p)).toContain('data-mk-sp');
    expect(htmlOf(p)).toContain('--mk-sp-h:6px');
    const par = addKitComponent(empty(), 'scroll-parallax', { image: 'mountains', power: '0.5' });
    expect(htmlOf(par)).toContain('data-mk-par="0.5"');
    expect(htmlOf(par)).toContain("background-image:url('/photos/mountains.jpg')");
    const st = addKitComponent(empty(), 'scroll-sticky', {});
    expect(htmlOf(st)).toContain('mk-sticky-head');
    expect(htmlOf(st).match(/class="mk-sticky-step"/g)?.length).toBe(4);
    const mq = addKitComponent(empty(), 'scroll-marquee', { items: 'Раз; Два', speed: '12', reverse: '1' });
    expect(htmlOf(mq)).toContain('data-mk-marq-rev="1"');
    expect(htmlOf(mq)).toContain('--mk-marq-dur:12s');
    expect(htmlOf(mq).match(/class="mk-marquee-group"/g)?.length).toBe(2);
  });
});

describe('kit: дизайн-код компонента', () => {
  it('kitColorValue / kitFontValue отбрасывают мусор', () => {
    expect(kitColorValue('#ff4d2e')).toBe('#ff4d2e');
    expect(kitColorValue('rgba(0,0,0,.5)')).toBe('rgba(0,0,0,.5)');
    expect(kitColorValue('red;position:fixed')).toBe('');
    expect(kitColorValue('url(x)')).toBe('');
    expect(kitFontValue('Manrope, sans-serif')).toBe('Manrope, sans-serif');
    expect(kitFontValue('Arial;body{background:red}')).toBe('');
    expect(kitFontValue('"Golos Text"')).toBe('"Golos Text"');
  });

  it('kitDesignOf → CSS-переменные, addKitComponent и kitPreviewDoc применяют их к корню', () => {
    const css = kitDesignCss(kitDesignOf({ design_accent: '#ff4d2e', design_radius: '14', design_font: 'Manrope' }));
    expect(css).toBe('--mk-accent:#ff4d2e;--mk-radius:14px;--mk-font:Manrope');
    const r = addKitComponent(empty(), 'block', {
      design_accent: '#ff4d2e',
      design_card: '#fffaf0',
      design_radius: '12',
      design_font: 'Manrope'
    });
    const h = htmlOf(r);
    expect(h).toMatch(/<section [^>]*class="mk mk-block"[^>]*style="[^"]*--mk-accent:#ff4d2e/);
    expect(h).toContain('--mk-radius:12px');
    expect(h).toContain('--mk-font:Manrope');
    expect(h).toContain('--mk-card:#fffaf0');
    expect(r.summary).toContain('Дизайн-код');
    expect(r.summary).toContain('акцент #ff4d2e');
    const pv = kitPreviewDoc('block', { design_accent: '#00a0ff' }, 320, empty());
    expect(pv).toContain('--mk-accent:#00a0ff');
    // мусор не попадает в разметку
    const bad = addKitComponent(empty(), 'block', { design_accent: 'red;display:none', design_font: 'x;}' });
    expect(htmlOf(bad)).not.toContain('display:none');
    expect(htmlOf(bad)).not.toContain(';--mk');
  });
});

describe('kit: настраиваемый фон за блоком', () => {
  it('kitBgOf/kitBgOn: виды фона и пустые значения', () => {
    expect(kitBgOn(kitBgOf({}))).toBe(false);
    expect(kitBgOn(kitBgOf({ bg_kind: 'none' }))).toBe(false);
    expect(kitBgOn(kitBgOf({ bg_kind: 'image' }))).toBe(false);
    expect(kitBgOn(kitBgOf({ bg_kind: 'image', bg_image: 'interior' }))).toBe(true);
    expect(kitBgOn(kitBgOf({ bg_kind: 'video', bg_video: 'https://x/y.mp4' }))).toBe(true);
    expect(kitBgOf({ bg_kind: 'gradient' }).kind).toBe('gradient');
    expect(kitBgOf({ bg_kind: 'градиент' }).kind).toBe('gradient');
    expect(kitBgOf({ bg_kind: 'pattern' }).kind).toBe('pattern');
    expect(kitBgOf({ bg_kind: 'color', bg_clear: '1' }).clear).toBe(true);
  });

  it('kitApplyBg: обёртка .mk-bg, слой и переменные', () => {
    const color = kitApplyBg('<section class="mk">x</section>', {
      kind: 'color', color: '#101820', color2: '', angle: 135, image: '', poster: '', video: '', dim: 0.25, clear: false
    });
    expect(color).toContain('<div class="mk-bg" data-mk-bg="color" style="--mk-bg-fill:#101820;--mk-bg-dim:0.25">');
    expect(color).toContain('<div class="mk-bg-layer" aria-hidden="true"></div>');
    expect(color).toContain('<section class="mk">x</section>');
    const grad = kitApplyBg('<div class="mk">x</div>', {
      kind: 'gradient', color: '#111111', color2: '#222222', angle: 90, image: '', poster: '', video: '', dim: 0, clear: true
    });
    expect(grad).toContain('class="mk-bg is-clear"');
    expect(grad).toContain('--mk-bg-fill:linear-gradient(90deg, #111111, #222222)');
    const video = kitApplyBg('<div class="mk">x</div>', {
      kind: 'video', color: '', color2: '', angle: 135, image: '', poster: '/photos/code.jpg', video: 'https://x/y.mp4', dim: 0.4, clear: false
    });
    expect(video).toContain('<video src="https://x/y.mp4" poster="/photos/code.jpg" autoplay muted loop playsinline preload="metadata"></video>');
    expect(video).toContain("--mk-bg-fill:url('/photos/code.jpg')");
    const pat = kitApplyBg('<div class="mk">x</div>', {
      kind: 'pattern', color: '#ff0000', color2: '', angle: 135, image: '', poster: '', video: '', dim: 0, clear: false
    });
    expect(pat).toContain('data-mk-bg="pattern"');
    expect(pat).toContain('--mk-bg-dot:#ff0000');
  });

  it('addKitComponent: фон оборачивает компонент, сток превращается в /photos/…, width — на обёртку', () => {
    const r = addKitComponent(empty(), 'block', {
      bg_kind: 'image',
      bg_image: 'mountains',
      bg_dim: '30',
      width: '640'
    });
    const h = htmlOf(r);
    expect(h).toContain('data-mk-id="1"');
    expect(h).toMatch(/<div[^>]*class="mk-bg" data-mk-bg="image"/);
    expect(h.indexOf('<nav class="mk mk-snav"')).toBeLessThan(h.indexOf('class="mk-bg"'));
    expect(h).toContain("--mk-bg-fill:url('/photos/mountains.jpg')");
    expect(h).toContain('--mk-bg-dim:0.3');
    expect(h).toContain('max-width:640px;margin-left:auto;margin-right:auto');
    expect(h).toContain('<section class="mk mk-block"');
    expect(r.summary).toContain('Фон за блоком');
    const pv = kitPreviewDoc('block', { bg_kind: 'gradient', bg_color: '#123456', bg_color2: '#654321' }, 320, empty());
    expect(pv).toContain('data-mk-bg="gradient"');
    expect(pv).toContain('linear-gradient(135deg, #123456, #654321)');
    // без фона разметка не меняется
    const plain = addKitComponent(empty(), 'block', {});
    expect(htmlOf(plain)).not.toContain('mk-bg');
    expect(htmlOf(plain)).toMatch(/<section[^>]*class="mk mk-block"/);
  });
});

describe('kit: фото-параметры и замена фото', () => {
  it('метаданные параметров: kind=image / images и номер картинки в списке', () => {
    const heroImg = kitFind('media-hero')!.params.find((p) => p.key === 'image');
    expect(heroImg?.kind).toBe('image');
    const gal = kitFind('media-gallery')!.params.find((p) => p.key === 'items');
    expect(gal?.kind).toBe('images');
    const vc = kitFind('video-cards')!.params.find((p) => p.key === 'items');
    expect(vc?.kind).toBe('images');
    expect(vc?.imageIndex).toBe(1);
    expect(kitFind('media-compare')!.params.find((p) => p.key === 'before')?.kind).toBe('image');
    expect(kitFind('model3d-cube')!.params.find((p) => p.key === 'front')?.kind).toBe('image');
    expect(kitFind('video-hero')!.params.find((p) => p.key === 'video')?.kind).toBe('video');
    expect(kitFind('ar-stage')!.params.find((p) => p.key === 'model')?.kind).toBe('video');
    expect(kitFind('sheet-gallery')!.params.find((p) => p.key === 'items')?.kind).toBe('images');
  });

  it('kitMediaSrc: сток, путь, ссылка, data:image и blob', () => {
    expect(kitMediaSrc('code')).toBe('/photos/code.jpg');
    expect(kitMediaSrc('')).toBe('/photos/interior.jpg');
    expect(kitMediaSrc('/my/pic.png')).toBe('/my/pic.png');
    expect(kitMediaSrc('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
    expect(kitMediaSrc('data:image/jpeg;base64,AAAA')).toBe('data:image/jpeg;base64,AAAA');
    expect(kitMediaSrc('blob:abc')).toBe('blob:abc');
  });

  it('своё фото (data:image) проходит в разметку и превью', () => {
    const data = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const r = addKitComponent(empty(), 'media-hero', { image: data });
    expect(htmlOf(r)).toContain('src="' + data + '"');
    const pv = kitPreviewDoc('media-hero', { image: data }, 320, empty());
    expect(pv).toContain(data);
    const list = addKitComponent(empty(), 'media-gallery', { items: data + ' | Моё фото; coffee | Кофейня' });
    expect(htmlOf(list)).toContain('src="' + data + '"');
    expect(htmlOf(list)).toContain('Моё фото');
  });

  it('адаптив: компоненты тянутся по ширине (max-width:none в CSS библиотек)', async () => {
    const { KIT_VIDEO_CSS, KIT_FOOTER_CSS, KIT_XR_CSS, KIT_SCROLL_CSS } = await import('../src/index');
    for (const css of [KIT_VIDEO_CSS, KIT_FOOTER_CSS, KIT_XR_CSS, KIT_SCROLL_CSS]) {
      expect(css).toContain('max-width:none');
    }
  });
});
