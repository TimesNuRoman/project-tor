import { describe, expect, it } from 'vitest';
import { exportAnimatedHtml, exportAnimatedSvg } from '../src/export/animSvg';
import { exportSvg } from '../src/export/svg';
import type { Document, SceneNode } from '../src/types';

function node(part: Partial<SceneNode> & { type: SceneNode['type'] }): SceneNode {
  return {
    id: 'n1',
    name: 'node',
    x: 100,
    y: 50,
    w: 200,
    h: 100,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    radius: 0,
    fill: '#123456',
    stroke: null,
    strokeWidth: 1,
    ...part
  } as SceneNode;
}

function txt(part: Partial<SceneNode> & { text: string; id?: string }): SceneNode {
  return {
    ...node({ id: 't1', type: 'text', x: 100, y: 50, w: 200, h: 60, fill: '#000000' }),
    fontSize: 24,
    fontWeight: 700,
    fontFamily: 'Inter',
    align: 'left',
    lineHeight: 1.2,
    ...part
  } as unknown as SceneNode;
}

function group(children: SceneNode[], part: Partial<SceneNode> = {}): SceneNode {
  return {
    ...node({ id: 'g1', type: 'group', fill: null, ...part }),
    children
  } as unknown as SceneNode;
}

function withAnim(n: SceneNode, anim: unknown): SceneNode {
  return { ...n, anim } as unknown as SceneNode;
}

function docOf(nodes: SceneNode[]): Document {
  return { version: 1, size: { w: 800, h: 600 }, background: '#ffffff', nodes };
}

function rectAnim(anim: unknown, extra: Partial<SceneNode> = {}): SceneNode {
  return withAnim(node({ type: 'rect', ...extra }), anim);
}

describe('exportAnimatedSvg: статический фолбэк', () => {
  it('без анимаций вывод идентичен exportSvg(doc)', () => {
    const doc = docOf([
      node({ id: 'a', type: 'rect' }),
      node({ id: 'b', type: 'ellipse' }),
      txt({ text: 'Привет' }),
      group([node({ id: 'c', type: 'rect' })])
    ]);
    const out = exportAnimatedSvg(doc);
    expect(out).toBe(exportSvg(doc));
    expect(out).not.toContain('@keyframes');
    expect(out).not.toContain('<style>');
  });

  it('пустой документ даёт тот же svg', () => {
    const doc = docOf([]);
    expect(exportAnimatedSvg(doc)).toBe(exportSvg(doc));
  });
});

describe('exportAnimatedSvg: 13 эффектов', () => {
  const CASES: Array<{ effect: string; frame: string; node?: SceneNode }> = [
    { effect: 'fade', frame: 'from{opacity:0}to{opacity:1}' },
    { effect: 'slide', frame: 'from{transform:translate(0,48px)}to{transform:translate(0,0)}' },
    { effect: 'zoom', frame: 'from{transform:scale(0.6);opacity:0}to{transform:scale(1);opacity:1}' },
    { effect: 'rotate', frame: 'from{transform:rotate(-90deg);opacity:0}to{transform:rotate(0deg);opacity:1}' },
    { effect: 'pop', frame: 'from{transform:scale(0.4);opacity:0}to{transform:scale(1);opacity:1}' },
    { effect: 'pulse', frame: '0%,100%{transform:scale(1)}50%{transform:scale(1.08)}' },
    { effect: 'float', frame: '0%,100%{transform:translateY(0)}50%{transform:translateY(-14px)}' },
    { effect: 'spin', frame: 'from{transform:rotate(0deg)}to{transform:rotate(360deg)}' },
    {
      effect: 'shake',
      frame: '0%,100%{transform:translateX(0)}25%{transform:translateX(-10px)}50%{transform:translateX(0)}75%{transform:translateX(10px)}'
    },
    {
      effect: 'draw',
      frame: 'from{stroke-dashoffset:600}to{stroke-dashoffset:0}',
      node: withAnim(node({ id: 'r1', type: 'rect', stroke: '#000000', strokeWidth: 2 }), { effect: 'draw' })
    },
    { effect: 'reveal', frame: 'from{transform:scaleX(0)}to{transform:scaleX(1)}' },
    {
      effect: 'typewriter',
      frame: 'from{opacity:0}to{opacity:1}',
      node: withAnim(txt({ text: 'Hi' }), { effect: 'typewriter' })
    }
  ];

  for (const c of CASES) {
    it('эффект ' + c.effect + ': есть @keyframes и animation', () => {
      const n = c.node ?? rectAnim({ effect: c.effect });
      const out = exportAnimatedSvg(docOf([n]));
      expect(out).toContain('@keyframes pta-' + n.id + '-' + c.effect + '{');
      expect(out).toContain(c.frame);
      expect(out).toContain('animation:pta-' + n.id + '-' + c.effect + ' ');
      // draw и typewriter анимируют сам элемент/символы, без обёртки с transform-origin
      if (c.effect !== 'draw' && c.effect !== 'typewriter') expect(out).toContain('transform-origin:');
    });
  }

  it('cascade: дети появляются по очереди со сдвигом', () => {
    const cont = withAnim(
      group([node({ id: 'a', type: 'rect' }), node({ id: 'b', type: 'rect' })], { id: 'c1' }),
      { effect: 'cascade', delay: 100, stagger: 120, distance: 32 }
    );
    const out = exportAnimatedSvg(docOf([cont]));
    // контейнер не оборачивается
    expect(out).not.toContain('pta-c1-cascade');
    // каждый ребёнок — slide-обёртка со своей задержкой
    expect(out).toContain('@keyframes pta-a-slide{from{transform:translate(0,32px)}to{transform:translate(0,0)}}');
    expect(out).toContain('@keyframes pta-b-slide{');
    expect(out).toContain('animation:pta-a-slide 900ms ease-out 100ms 1 both');
    expect(out).toContain('animation:pta-b-slide 900ms ease-out 220ms 1 both');
  });

  it('cascade: своя анимация ребёнка важнее', () => {
    const own = withAnim(node({ id: 'b', type: 'rect' }), { effect: 'spin' });
    const cont = withAnim(group([node({ id: 'a', type: 'rect' }), own], { id: 'c1' }), { effect: 'cascade' });
    const out = exportAnimatedSvg(docOf([cont]));
    expect(out).toContain('pta-a-slide');
    expect(out).toContain('pta-b-spin');
    expect(out).not.toContain('pta-b-slide');
  });

  it('cascade на не-контейнере ведёт себя как slide', () => {
    const out = exportAnimatedSvg(docOf([rectAnim({ effect: 'cascade', distance: 20 })]));
    expect(out).toContain('@keyframes pta-n1-slide{from{transform:translate(0,20px)}to{transform:translate(0,0)}}');
  });
});

describe('exportAnimatedSvg: детали эффектов', () => {
  it('draw ставит stroke-dasharray и dashoffset на фигуру, длина = 600', () => {
    const out = exportAnimatedSvg(docOf([rectAnim({ effect: 'draw' }, { id: 'r1', stroke: '#000', strokeWidth: 3 })]));
    expect(out).toContain('@keyframes pta-r1-draw{from{stroke-dashoffset:600}to{stroke-dashoffset:0}}');
    expect(out).toContain('stroke-dasharray:600 600;animation:pta-r1-draw 1400ms ease-in-out 0ms 1 both');
    // draw — без обёртки <g class="pta">
    expect(out).not.toContain('<g class="pta"');
  });

  it('draw на text / без stroke — фолбэк к fade', () => {
    const t = exportAnimatedSvg(docOf([withAnim(txt({ text: 'x', id: 't1' }), { effect: 'draw' })]));
    expect(t).toContain('pta-t1-fade');
    expect(t).not.toContain('stroke-dasharray');
    const r = exportAnimatedSvg(docOf([rectAnim({ effect: 'draw' }, { id: 'r2', stroke: null })]));
    expect(r).toContain('pta-r2-fade');
    expect(r).not.toContain('stroke-dasharray');
  });

  it('draw для line считает длину гипотенузой', () => {
    const line = withAnim(node({ id: 'l1', type: 'line', x: 0, y: 0, w: 30, h: 40, stroke: '#000' }), { effect: 'draw' });
    const out = exportAnimatedSvg(docOf([line]));
    expect(out).toContain('stroke-dashoffset:50');
    expect(out).toContain('stroke-dasharray:50 50');
  });

  it('typewriter: символы в tspans с нарастающей задержкой, перевод строки не считается', () => {
    const t = withAnim(txt({ id: 't1', text: 'Hi\nAb' }), { effect: 'typewriter', duration: 1200, delay: 100 });
    const out = exportAnimatedSvg(docOf([t]));
    expect(out).toContain('@keyframes pta-t1-typewriter{from{opacity:0}to{opacity:1}}');
    expect(out).toContain('xml:space="preserve"');
    // 4 символа (без \n), charDur = 300
    const chars = out.match(/<tspan style="animation:pta-t1-typewriter /g) ?? [];
    expect(chars.length).toBe(4);
    expect(out).toContain('animation:pta-t1-typewriter 300ms linear 1 both;animation-delay:100ms');
    expect(out).toContain('animation-delay:400ms');
    expect(out).toContain('animation-delay:700ms');
    expect(out).toContain('animation-delay:1000ms');
    expect(out).not.toContain('<g class="pta"');
  });

  it('typewriter на не-text — фолбэк к fade', () => {
    const out = exportAnimatedSvg(docOf([rectAnim({ effect: 'typewriter' })]));
    expect(out).toContain('pta-n1-fade');
    expect(out).not.toContain('typewriter');
  });

  it('reveal: transform-origin по направлению', () => {
    const right = exportAnimatedSvg(docOf([rectAnim({ effect: 'reveal' })]));
    // по умолчанию direction = right → origin по левому краю
    expect(right).toContain('transform-origin:100px 100px');
    const up = exportAnimatedSvg(docOf([rectAnim({ effect: 'reveal', direction: 'up' })]));
    expect(up).toContain('transform-origin:200px 150px');
    expect(up).toContain('from{transform:scaleY(0)}to{transform:scaleY(1)}');
    const left = exportAnimatedSvg(docOf([rectAnim({ effect: 'reveal', direction: 'left' })]));
    expect(left).toContain('transform-origin:300px 100px');
  });

  it('slide: направления дают разные сдвиги', () => {
    expect(exportAnimatedSvg(docOf([rectAnim({ effect: 'slide', direction: 'down', distance: 30 })]))).toContain(
      'translate(0,-30px)'
    );
    expect(exportAnimatedSvg(docOf([rectAnim({ effect: 'slide', direction: 'left', distance: 30 })]))).toContain(
      'translate(30px,0)'
    );
    expect(exportAnimatedSvg(docOf([rectAnim({ effect: 'slide', direction: 'right', distance: 30 })]))).toContain(
      'translate(-30px,0)'
    );
  });

  it('обёртка сохраняет атрибуты узла (rotate, opacity) внутри', () => {
    const out = exportAnimatedSvg(docOf([rectAnim({ effect: 'fade' }, { rotation: 15, opacity: 0.5 })]));
    expect(out).toContain('<g class="pta" style="transform-origin:200px 100px;animation:pta-n1-fade 700ms ease-out 0ms 1 both">');
    expect(out).toContain('transform="rotate(15 200 100)"');
    expect(out).toContain('opacity="0.5"');
  });

  it('polygon и star рендерятся настоящим path', () => {
    const poly = node({ id: 'p1', type: 'polygon', sides: 6 });
    const star = node({ id: 's1', type: 'star', points: 5, innerRatio: 0.45 });
    const out = exportAnimatedSvg(docOf([withAnim(poly, { effect: 'fade' }), withAnim(star, { effect: 'fade' })]));
    expect(out).toContain('<path d="M');
    expect(out).not.toContain('NaN');
  });
});

describe('exportAnimatedSvg: loop', () => {
  it('anim.loop = true → infinite', () => {
    const out = exportAnimatedSvg(docOf([rectAnim({ effect: 'fade', loop: true })]));
    expect(out).toContain('animation:pta-n1-fade 700ms ease-out 0ms infinite both');
  });

  it('anim.loop = false → 1 проход, opts.loop форсирует infinite', () => {
    const doc = docOf([rectAnim({ effect: 'fade', loop: false })]);
    expect(exportAnimatedSvg(doc)).toContain('animation:pta-n1-fade 700ms ease-out 0ms 1 both');
    expect(exportAnimatedSvg(doc)).not.toContain('infinite');
    const forced = exportAnimatedSvg(doc, { loop: true });
    expect(forced).toContain('animation:pta-n1-fade 700ms ease-out 0ms infinite both');
  });

  it('эффекты с дефолтным loop (pulse/float/spin/shake) бесконечны', () => {
    for (const effect of ['pulse', 'float', 'spin', 'shake']) {
      const out = exportAnimatedSvg(docOf([rectAnim({ effect })]));
      expect(out).toContain(' infinite both');
    }
  });
});

describe('exportAnimatedSvg: экранирование и битые данные', () => {
  it('экранирует < > & " в тексте и атрибутах', () => {
    const t = withAnim(txt({ id: 't1', text: 'A < B & "C" > D' }), { effect: 'fade' });
    const out = exportAnimatedSvg(docOf([t]));
    expect(out).toContain('A &lt; B &amp; &quot;C&quot; &gt; D');
    expect(out).not.toContain('< B');
    expect(out).not.toContain('"C"');
  });

  it('экранирует имя пути, атрибуты и id группы', () => {
    const p = node({ id: 'a<b>', type: 'path', d: 'M0 0 L10 10', fill: '#fff' });
    const g = withAnim(group([p], { id: 'g<1>', fill: null }), { effect: 'fade' });
    const out = exportAnimatedSvg(docOf([g]));
    expect(out).toContain('id="g&lt;1&gt;"');
    expect(out).toContain('d="M0 0 L10 10"');
  });

  it('битые anim (NaN, строки, неизвестный effect) не дают NaN/Infinity', () => {
    const bad: unknown[] = [
      { effect: 'nope', duration: 'abc', delay: NaN, ease: 42, direction: 'zzz', distance: Infinity, scale: NaN, rotate: 'x', amount: NaN, stagger: NaN },
      { effect: 'zoom', duration: -Infinity, scale: 'big' },
      { effect: 'slide', distance: 'строка', direction: null },
      { effect: 'reveal', duration: NaN },
      'совсем не объект',
      {}
    ];
    const nodes = bad.map((a, i) => rectAnim(a, { id: 'b' + i }));
    const out = exportAnimatedSvg(docOf(nodes));
    expect(out).not.toContain('NaN');
    expect(out).not.toContain('Infinity');
    expect(out).not.toContain('undefined');
    expect(out).toContain('@keyframes pta-b0-slide');
    expect(out).toContain('@keyframes pta-b1-zoom');
  });

  it('битые координаты не дают NaN', () => {
    const weird = withAnim(
      node({ id: 'w1', type: 'rect', x: NaN, y: Infinity, w: '10' as unknown as number, h: NaN }),
      { effect: 'fade' }
    );
    const out = exportAnimatedSvg(docOf([weird]));
    expect(out).not.toContain('NaN');
    expect(out).not.toContain('Infinity');
  });

  it('несколько узлов с одинаковыми id получают уникальные имена keyframes', () => {
    const doc = docOf([
      rectAnim({ effect: 'fade' }, { id: 'dup' }),
      rectAnim({ effect: 'fade' }, { id: 'dup' }),
      rectAnim({ effect: 'slide' }, { id: 'dup' })
    ]);
    const out = exportAnimatedSvg(doc);
    const names = Array.from(out.matchAll(/@keyframes (pta-[A-Za-z0-9_-]+)\{/g)).map((m) => m[1]);
    expect(names).toContain('pta-dup-fade');
    expect(names).toContain('pta-dup-fade-2');
    expect(names).toContain('pta-dup-slide');
    expect(new Set(names).size).toBe(names.length);
    // обе обёртки ссылаются на разные имена
    expect(out).toContain('animation:pta-dup-fade ');
    expect(out).toContain('animation:pta-dup-fade-2 ');
  });

  it('id с недопустимыми для CSS символами заменяются на дефис', () => {
    const out = exportAnimatedSvg(docOf([rectAnim({ effect: 'fade' }, { id: 'a b.c' })]));
    expect(out).toContain('@keyframes pta-a-b-c-fade{');
  });
});

describe('exportAnimatedHtml', () => {
  it('даёт doctype, title, .pt-stage и встроенный svg с анимацией', () => {
    const doc = docOf([rectAnim({ effect: 'fade' }, { id: 'r1' })]);
    const html = exportAnimatedHtml(doc, { title: 'Мой тест' });
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<title>Мой тест</title>');
    expect(html).toContain('class="pt-stage"');
    expect(html).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(html).toContain('@keyframes pta-r1-fade');
    expect(html).toContain('animation:pta-r1-fade 700ms');
    expect(html).toContain('width:min(100vw,800px)');
    expect(html).toContain('background:#ffffff');
    expect(html).toContain('</html>');
  });

  it('заголовок по умолчанию — Project Tor, opts.loop пробрасывается в svg', () => {
    const doc = docOf([rectAnim({ effect: 'fade' }, { id: 'r1', anim: undefined } as Partial<SceneNode>)]);
    const html = exportAnimatedHtml(doc, { loop: true });
    expect(html).toContain('<title>Project Tor — анимация</title>');
    expect(html).toContain('infinite');
  });

  it('без анимаций встраивает статический svg и экранирует title', () => {
    const doc = docOf([node({ id: 'r1', type: 'rect' })]);
    const html = exportAnimatedHtml(doc, { title: '<b>&"x"' });
    expect(html).toContain('<title>&lt;b&gt;&amp;&quot;x&quot;</title>');
    expect(html).toContain(exportSvg(doc));
    expect(html).not.toContain('@keyframes');
  });

  it('не содержит внешних ссылок', () => {
    const doc = docOf([rectAnim({ effect: 'zoom' }, { id: 'r1' })]);
    const html = exportAnimatedHtml(doc);
    // допустимы только XML-неймспейсы, никаких внешних ресурсов
    expect(html).not.toMatch(/href="https?:/);
    expect(html).not.toContain('url(');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<link');
  });
});
