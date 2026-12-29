import { describe, expect, it } from 'vitest';
import {
  normalizeWsHistory,
  normalizeWsProject,
  wsBuildPreview,
  wsCommit,
  wsCopy,
  wsDelete,
  wsDiff,
  wsDiffStat,
  wsEmptyHistory,
  wsEmptyProject,
  wsFiles,
  wsFindDefinition,
  wsFindReferences,
  wsGrep,
  wsLint,
  wsMkdir,
  wsMove,
  wsNormPath,
  wsProjectMap,
  wsRecordStep,
  wsRedo,
  wsRename,
  wsRollback,
  wsStarterProject,
  wsTree,
  wsUndo,
  wsWriteFile,
  type WsProject
} from '../src/workspace';

const NOW = 1700000000000;

function apply(p: WsProject, plan: ReturnType<typeof wsWriteFile>): WsProject {
  expect(plan.ok).toBe(true);
  return plan.project;
}

/** Собирает простой проект из пар путь → содержимое. */
function mk(files: Record<string, string>, name = 'Тест'): WsProject {
  let p = wsEmptyProject(name);
  for (const [path, content] of Object.entries(files)) p = apply(p, wsWriteFile(p, path, content));
  return p;
}

describe('пути', () => {
  it('нормализует и отвергает опасные пути', () => {
    expect(wsNormPath('./src/app.js')).toBe('src/app.js');
    expect(wsNormPath('/a\\b\\c.css')).toBe('a/b/c.css');
    expect(wsNormPath('a//b/./c')).toBe('a/b/c');
    expect(wsNormPath('../secret')).toBeNull();
    expect(wsNormPath('a/../../b')).toBeNull();
    expect(wsNormPath('C:\\Windows\\win.ini')).toBeNull();
    expect(wsNormPath('a b/c*d.js')).toBeNull();
    expect(wsNormPath('')).toBeNull();
    expect(wsNormPath('...')).toBe('...');
  });
});

describe('файлы и папки', () => {
  it('пишет файл и создаёт родительские папки', () => {
    let p = wsEmptyProject();
    const plan = wsWriteFile(p, 'src/lib/util.js', 'export const x = 1;');
    expect(plan.ok).toBe(true);
    expect(plan.project.entries['src']?.kind).toBe('dir');
    expect(plan.project.entries['src/lib']?.kind).toBe('dir');
    expect(plan.project.entries['src/lib/util.js']).toEqual({ kind: 'file', content: 'export const x = 1;' });
    expect(plan.changes.map((c) => c.path).sort()).toEqual(['src', 'src/lib', 'src/lib/util.js']);
    p = plan.project;
    const same = wsWriteFile(p, 'src/lib/util.js', 'export const x = 1;');
    expect(same.changes).toEqual([]);
  });

  it('не даёт писать файл поверх папки и наоборот', () => {
    const p = mk({ 'src/a.js': '1' });
    const bad1 = wsWriteFile(p, 'src', 'текст');
    expect(bad1.ok).toBe(false);
    const bad2 = wsMkdir(p, 'src/a.js');
    expect(bad2.ok).toBe(false);
    const ok = wsMkdir(p, 'src/new/nested');
    expect(ok.ok).toBe(true);
    expect(ok.project.entries['src/new/nested']?.kind).toBe('dir');
  });

  it('переносит папку с содержимым и переименовывает файл', () => {
    const p = mk({ 'src/a.js': 'a', 'src/lib/b.js': 'b', 'index.html': 'x' });
    const mv = wsMove(p, 'src/lib', 'src/utils');
    expect(mv.ok).toBe(true);
    const files = wsFiles(mv.project);
    expect(files['src/utils/b.js']).toBe('b');
    expect(files['src/lib/b.js']).toBeUndefined();
    expect(files['src/a.js']).toBe('a');
    const rn = wsRename(mv.project, 'src/a.js', 'app.js');
    expect(rn.ok).toBe(true);
    expect(wsFiles(rn.project)['src/app.js']).toBe('a');
  });

  it('запрещает перенос внутрь себя и на занятое место', () => {
    const p = mk({ 'src/a.js': 'a', 'other/x.js': 'x' });
    expect(wsMove(p, 'src', 'src/sub').ok).toBe(false);
    expect(wsMove(p, 'src', 'other').ok).toBe(false);
    expect(wsMove(p, 'src', 'other/src').ok).toBe(true);
    expect(wsRename(p, 'src/a.js', 'a/b.js').ok).toBe(false);
  });

  it('удаляет папку со всем содержимым и копирует', () => {
    const p = mk({ 'src/a.js': 'a', 'src/lib/b.js': 'b', 'readme.md': 'r' });
    const del = wsDelete(p, 'src');
    expect(del.ok).toBe(true);
    expect(Object.keys(del.project.entries)).toEqual(['readme.md']);
    expect(del.changes.length).toBe(4);
    const cp = wsCopy(p, 'src/lib', 'vendor/lib');
    expect(cp.ok).toBe(true);
    expect(wsFiles(cp.project)['vendor/lib/b.js']).toBe('b');
    expect(wsFiles(cp.project)['src/lib/b.js']).toBe('b');
  });

  it('дерево: папки раньше файлов, с отступами', () => {
    const p = mk({ 'index.html': 'x', 'src/lib/b.js': 'b', 'src/a.js': 'a', 'assets/x.png': 'p' });
    const rows = wsTree(p);
    expect(rows.map((r) => r.path)).toEqual(['assets', 'assets/x.png', 'src', 'src/lib', 'src/lib/b.js', 'src/a.js', 'index.html']);
    expect(rows[4].depth).toBe(2);
    expect(rows[6].dir).toBe(false);
  });
});

describe('дифф', () => {
  it('помечает добавленные, удалённые и общие строки', () => {
    const d = wsDiff('a\nb\nc', 'a\nB\nc\nd');
    expect(d.map((l) => l.kind + ':' + l.text)).toEqual(['same:a', 'del:b', 'add:B', 'same:c', 'add:d']);
    expect(wsDiffStat(d)).toEqual({ add: 2, del: 1 });
  });
  it('одинаковые тексты — ни одного изменения', () => {
    const d = wsDiff('x\ny', 'x\ny');
    expect(wsDiffStat(d)).toEqual({ add: 0, del: 0 });
  });
});

describe('история и откат', () => {
  it('ведёт шаги, откатывает и повторяет', () => {
    let p = wsEmptyProject();
    let h = wsEmptyHistory();
    const s1 = wsCommit(p, h, wsWriteFile(p, 'a.js', '1'), 'Создать a', NOW);
    p = s1.project;
    h = s1.history;
    const s2 = wsCommit(p, h, wsWriteFile(p, 'a.js', '2'), 'Правка a', NOW + 1);
    p = s2.project;
    h = s2.history;
    const s3 = wsCommit(p, h, wsMkdir(p, 'lib'), 'Папка lib', NOW + 2);
    p = s3.project;
    h = s3.history;
    expect(h.steps.length).toBe(3);
    expect(h.cursor).toBe(3);
    expect(p.entries['a.js'].content).toBe('2');
    expect(p.entries['lib']?.kind).toBe('dir');

    const u1 = wsUndo(p, h);
    expect(u1.ok).toBe(true);
    expect(u1.project.entries['lib']).toBeUndefined();
    expect(u1.history.cursor).toBe(2);

    const u2 = wsUndo(u1.project, u1.history);
    expect(u2.project.entries['a.js'].content).toBe('1');

    const r1 = wsRedo(u2.project, u2.history);
    expect(r1.ok).toBe(true);
    expect(r1.project.entries['a.js'].content).toBe('2');

    // откат к самому началу
    const root = wsRollback(r1.project, r1.history, -1);
    expect(root.project.entries['a.js']).toBeUndefined();
    expect(root.history.cursor).toBe(0);
    expect(wsUndo(root.project, root.history).ok).toBe(false);
  });

  it('новый шаг после отката обрезает будущее', () => {
    let p = wsEmptyProject();
    let h = wsEmptyHistory();
    for (const text of ['1', '2', '3']) {
      const r = wsCommit(p, h, wsWriteFile(p, 'a.js', text), 'шаг ' + text, NOW);
      p = r.project;
      h = r.history;
    }
    const back = wsRollback(p, h, 0);
    expect(back.project.entries['a.js'].content).toBe('1');
    const r = wsCommit(back.project, back.history, wsWriteFile(back.project, 'a.js', 'новое'), 'новое', NOW);
    expect(r.history.steps.length).toBe(2);
    expect(r.history.cursor).toBe(2);
    expect(wsRedo(r.project, r.history).ok).toBe(false);
  });

  it('откат переноса папки восстанавливает старые пути', () => {
    let p = mk({ 'src/a.js': 'a', 'src/b.js': 'b' });
    let h = wsEmptyHistory();
    const mv = wsMove(p, 'src', 'app');
    const r = wsCommit(p, h, mv, 'Перенос', NOW);
    p = r.project;
    h = r.history;
    expect(wsFiles(p)['app/a.js']).toBe('a');
    expect(wsFiles(p)['src/a.js']).toBeUndefined();
    const u = wsUndo(p, h);
    expect(wsFiles(u.project)['src/a.js']).toBe('a');
    expect(wsFiles(u.project)['app/a.js']).toBeUndefined();
    expect(u.project.entries['app']).toBeUndefined();
  });

  it('запись без изменений не создаёт шаг', () => {
    const h = wsRecordStep(wsEmptyHistory(), 'пусто', [], NOW);
    expect(h.steps).toEqual([]);
  });
});

describe('сборка превью', () => {
  it('стартовый проект собирается: стили внутри, модули собраны', () => {
    const p = wsStarterProject();
    const out = wsBuildPreview(p);
    expect(out.ok).toBe(true);
    expect(out.errors).toEqual([]);
    expect(out.styles).toEqual(['styles.css']);
    expect(out.modules.sort()).toEqual(['src/lib/format.js', 'src/main.js']);
    expect(out.html).toContain('.wrap {');
    expect(out.html).not.toContain('<link rel="stylesheet"');
    expect(out.html).toContain('__wsRequire("src/main.js")');
    expect(out.html).not.toContain("import { add, plural }");
    expect(out.html).toContain('exports["add"] = add;');
  });

  it('собранный код исполняется: импорт и экспорт работают', () => {
    const p = mk({
      'index.html': '<script type="module" src="./src/main.js"></script>',
      'src/main.js': "import { add } from './util.js';\nimport def from './def.js';\nconsole.log('сумма', add(2, 3), def);\n",
      'src/util.js': 'export function add(a, b) { return a + b; }\nexport const secret = 42;\n',
      'src/def.js': 'export default 7;\n'
    });
    const out = wsBuildPreview(p);
    expect(out.ok).toBe(true);
    const logs: string[] = [];
    const code = /<script[^>]*>([\s\S]*?)<\/script>/.exec(out.html)![1];
    new Function('console', code)({ log: (...a: unknown[]) => logs.push(a.join(' ')) });
    expect(logs).toEqual(['сумма 5 7']);
  });

  it('поддерживает export const, export { }, export default function и реэкспорт', () => {
    const p = mk({
      'index.html': '<script type="module" src="./main.js"></script>',
      'main.js': "import { a, b, c } from './lib.js';\nimport fn from './fn.js';\nconsole.log(a, b, c, fn());\n",
      'lib.js': "export const a = 1;\nexport const b = 2, c = 3;\nexport { a as aa };\n",
      'fn.js': 'export default function () { return 9; }\n'
    });
    const out = wsBuildPreview(p);
    expect(out.ok).toBe(true);
    const logs: string[] = [];
    const code = /<script[^>]*>([\s\S]*?)<\/script>/.exec(out.html)![1];
    new Function('console', code)({ log: (...a: unknown[]) => logs.push(a.join(' ')) });
    expect(logs).toEqual(['1 2 3 9']);
  });

  it('сообщает о битом импорте и о синтаксической ошибке', () => {
    const p = mk({
      'index.html': '<script type="module" src="./main.js"></script>',
      'main.js': "import { x } from './nope.js';\nconst = ;\n"
    });
    const out = wsBuildPreview(p);
    expect(out.ok).toBe(false);
    const msgs = out.errors.map((e) => e.path + ':' + e.message).join('\n');
    expect(msgs).toContain('main.js');
    expect(msgs).toContain('не найден модуль');
    expect(msgs).toContain('синтаксис');
  });

  it('внешний пакет честно помечается ошибкой', () => {
    const p = mk({
      'index.html': '<script type="module" src="./main.js"></script>',
      'main.js': "import { createRoot } from 'react-dom/client';\nconsole.log(createRoot);\n"
    });
    const out = wsBuildPreview(p);
    expect(out.ok).toBe(false);
    expect(out.errors.some((e) => e.message.includes('react-dom/client'))).toBe(true);
  });

  it('включает @import в CSS и обычные скрипты', () => {
    const p = mk({
      'index.html': '<link rel="stylesheet" href="./css/app.css"><script src="./legacy.js"></script>',
      'css/app.css': '@import "./base.css";\nbody { color: red; }\n',
      'css/base.css': 'html { margin: 0; }\n',
      'legacy.js': 'window.__ok = true;\n'
    });
    const out = wsBuildPreview(p);
    expect(out.ok).toBe(true);
    expect(out.html).toContain('html { margin: 0; }');
    expect(out.html).toContain('body { color: red; }');
    expect(out.html).toContain('window.__ok = true;');
  });

  it('без index.html — ошибка', () => {
    const out = wsBuildPreview(mk({ 'a.js': '1' }));
    expect(out.ok).toBe(false);
    expect(out.errors[0].message).toContain('index.html');
  });
});

describe('поиск, определения, карта, линтер', () => {
  it('grep находит строки в файлах', () => {
    const p = wsStarterProject();
    const hits = wsGrep(p, 'plural');
    expect(hits.some((h) => h.path === 'src/lib/format.js' && h.line === 5)).toBe(true);
    expect(hits.some((h) => h.path === 'src/main.js' && h.line === 1)).toBe(true);
    expect(wsGrep(p, 'add\\(', { regex: true }).length).toBeGreaterThan(0);
  });

  it('определение и ссылки', () => {
    const p = wsStarterProject();
    const def = wsFindDefinition(p, 'add');
    expect(def).toEqual({ path: 'src/lib/format.js', line: 1, text: 'export function add(a, b) {' });
    const refs = wsFindReferences(p, 'add');
    expect(refs.some((r) => r.path === 'src/main.js')).toBe(true);
    expect(refs.some((r) => r.path === 'src/lib/format.js')).toBe(false);
    expect(wsFindDefinition(p, 'с пробелом')).toBeNull();
  });

  it('карта проекта: импорты, экспорты, скрипты', () => {
    const p = wsStarterProject();
    const map = wsProjectMap(p);
    expect(map.missing).toEqual([]);
    expect(map.imports.some((i) => i.from === 'src/main.js' && i.to === 'src/lib/format.js')).toBe(true);
    expect(map.imports.some((i) => i.from === 'index.html' && i.to === 'styles.css')).toBe(true);
    expect(map.exports.map((e) => e.name).sort()).toEqual(['add', 'plural']);
    expect(map.scripts.dev).toBe('vite');
    expect(map.scripts.test).toBe('node --test');
    expect(map.entries).toContain('index.html');
    expect(map.entries).toContain('src/main.js');
    expect(map.entries).not.toContain('src/lib/format.js');
    expect(map.entries).not.toContain('README.md');
  });

  it('линтер ловит битый package.json и отсутствие title', () => {
    const p = mk({ 'index.html': '<p>без заголовка</p>', 'package.json': '{ битый' });
    const issues = wsLint(p);
    expect(issues.some((i) => i.path === 'package.json' && /не разбирается/.test(i.message))).toBe(true);
    expect(issues.some((i) => i.path === 'index.html' && /title/.test(i.message))).toBe(true);
    expect(wsLint(wsStarterProject()).filter((i) => i.level === 'error')).toEqual([]);
  });
});

describe('сериализация', () => {
  it('проект и история переживают JSON-круг', () => {
    let p = wsStarterProject('Крутой');
    let h = wsEmptyHistory();
    const r = wsCommit(p, h, wsWriteFile(p, 'notes.md', '# Заметки'), 'Заметка', NOW);
    p = r.project;
    h = r.history;
    const p2 = normalizeWsProject(JSON.parse(JSON.stringify(p)));
    expect(p2).toEqual(p);
    const h2 = normalizeWsHistory(JSON.parse(JSON.stringify(h)));
    expect(h2).toEqual(h);
  });

  it('нормализация чистит опасные пути и достраивает папки', () => {
    const p = normalizeWsProject({ name: ' x ', entries: { '../evil.js': { kind: 'file', content: '1' }, 'a/b.js': { kind: 'file', content: '2' } } });
    expect(Object.keys(p.entries).sort()).toEqual(['a', 'a/b.js']);
    expect(p.entries['a']?.kind).toBe('dir');
    expect(p.name).toBe('x');
  });
});
