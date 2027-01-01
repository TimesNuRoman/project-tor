import { describe, expect, it } from 'vitest';
import {
  LOCAL_MODEL_CATALOG,
  isMiniCompatible,
  isReasoningModel,
  LOCAL_MODEL_KINDS,
  LOCAL_PREFIX,
  detectPlatform,
  filterLocalModels,
  findModel,
  formatBytes,
  isLocalModel,
  kindTitle,
  localModelKey,
  modelUrl,
  parseLocalModel,
  pickRuntimeAsset,
  runtimeAssetPattern
} from '../src/localModel';

describe('каталог локальных моделей', () => {
  it('каждая модель каталога описана полностью', () => {
    for (const m of LOCAL_MODEL_CATALOG) {
      expect(m.id).toBeTruthy();
      expect(m.title).toBeTruthy();
      expect(m.note).toBeTruthy();
      expect(m.file.endsWith('.gguf')).toBe(true);
      expect(m.repo).toContain('/');
      expect(m.sizeBytes).toBeGreaterThan(0);
      expect(m.minRamGb).toBeGreaterThan(0);
      expect(m.kinds.length).toBeGreaterThan(0);
      expect(m.tags.length).toBeGreaterThan(0);
      for (const k of m.kinds) {
        expect(LOCAL_MODEL_KINDS.map((x) => x.id)).toContain(k);
      }
      expect(modelUrl(m)).toBe(
        'https://huggingface.co/' + m.repo + '/resolve/main/' + m.file
      );
    }
  });

  it('идентификаторы уникальны', () => {
    const ids = LOCAL_MODEL_CATALOG.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('модель находится по id', () => {
    expect(findModel('llama-3.2-3b')?.quant).toBe('Q4_K_M');
    expect(findModel('qwen2.5-coder-7b')?.title).toContain('Coder');
    expect(findModel('нет-такой')).toBeUndefined();
  });

  it('в каталоге много моделей и все категории заполнены', () => {
    expect(LOCAL_MODEL_CATALOG.length).toBeGreaterThanOrEqual(20);
    for (const k of LOCAL_MODEL_KINDS) {
      expect(LOCAL_MODEL_CATALOG.some((m) => m.kinds.includes(k.id))).toBe(true);
    }
    expect(LOCAL_MODEL_CATALOG.filter((m) => m.kinds.includes('code')).length).toBeGreaterThanOrEqual(3);
    expect(LOCAL_MODEL_CATALOG.filter((m) => m.tools).length).toBeGreaterThanOrEqual(8);
    // есть и лёгкие, и тяжёлые — на любой компьютер
    expect(LOCAL_MODEL_CATALOG.some((m) => m.minRamGb <= 2)).toBe(true);
    expect(LOCAL_MODEL_CATALOG.some((m) => m.minRamGb >= 16)).toBe(true);
  });


  it('моделей много, и среди них много совместимых с мини-чатом', () => {
    expect(LOCAL_MODEL_CATALOG.length).toBeGreaterThanOrEqual(40);
    const withTools = LOCAL_MODEL_CATALOG.filter((m) => m.tools).length;
    const withReasoning = LOCAL_MODEL_CATALOG.filter((m) => isReasoningModel(m)).length;
    const miniOk = LOCAL_MODEL_CATALOG.filter((m) => isMiniCompatible(m)).length;
    expect(withTools).toBeGreaterThanOrEqual(30);
    expect(withReasoning).toBeGreaterThanOrEqual(15);
    expect(miniOk).toBeGreaterThanOrEqual(25);
    // у мини-чат совместимых есть и текст, и инструменты
    for (const m of LOCAL_MODEL_CATALOG.filter((x) => isMiniCompatible(x))) {
      expect(m.tools).toBe(true);
      expect(m.chat ?? true).toBe(true);
    }
  });

  it('фильтры по размышлениям и мини-чату', () => {
    const reasoning = filterLocalModels(LOCAL_MODEL_CATALOG, { reasoningOnly: true });
    expect(reasoning.length).toBeGreaterThan(0);
    expect(reasoning.every((m) => isReasoningModel(m))).toBe(true);
    const mini = filterLocalModels(LOCAL_MODEL_CATALOG, { miniOnly: true });
    expect(mini.length).toBeGreaterThan(0);
    expect(mini.every((m) => isMiniCompatible(m))).toBe(true);
    // поиск понимает слова «размышления» и «мини-чат»
    expect(filterLocalModels(LOCAL_MODEL_CATALOG, { query: 'размышления' }).length).toBeGreaterThan(0);
    expect(filterLocalModels(LOCAL_MODEL_CATALOG, { query: 'мини-чат' }).length).toBeGreaterThan(0);
  });
  it('названия категорий для интерфейса', () => {
    expect(kindTitle('text')).toBe('Тексты и чат');
    expect(kindTitle('code')).toBe('Код');
    expect(kindTitle('reasoning')).toBe('Рассуждения');
  });
});

describe('поиск и фильтры каталога', () => {
  it('без условий возвращает всё', () => {
    expect(filterLocalModels(LOCAL_MODEL_CATALOG).length).toBe(LOCAL_MODEL_CATALOG.length);
    expect(filterLocalModels(LOCAL_MODEL_CATALOG, { kind: 'all' }).length).toBe(LOCAL_MODEL_CATALOG.length);
  });

  it('фильтр по категории', () => {
    const code = filterLocalModels(LOCAL_MODEL_CATALOG, { kind: 'code' });
    expect(code.length).toBeGreaterThan(0);
    expect(code.every((m) => m.kinds.includes('code'))).toBe(true);
    expect(code.some((m) => m.id === 'qwen2.5-coder-7b')).toBe(true);
  });

  it('поиск по названию, тегам и заметке', () => {
    const qwen3 = filterLocalModels(LOCAL_MODEL_CATALOG, { query: 'qwen3' });
    expect(qwen3.length).toBeGreaterThanOrEqual(4);
    expect(qwen3.every((m) => /qwen3/i.test(m.title))).toBe(true);
    const ru = filterLocalModels(LOCAL_MODEL_CATALOG, { query: 'русский' });
    expect(ru.some((m) => m.id === 'saiga-nemo-12b')).toBe(true);
    const code7 = filterLocalModels(LOCAL_MODEL_CATALOG, { query: 'код 7b' });
    expect(code7.map((m) => m.id)).toContain('qwen2.5-coder-7b');
    expect(code7.every((m) => m.kinds.includes('code'))).toBe(true);
  });

  it('только модели с инструментами', () => {
    const t = filterLocalModels(LOCAL_MODEL_CATALOG, { toolsOnly: true });
    expect(t.length).toBeGreaterThan(0);
    expect(t.every((m) => m.tools)).toBe(true);
    // поиск по слову «инструменты» тоже находит их
    const byWord = filterLocalModels(LOCAL_MODEL_CATALOG, { query: 'инструменты' });
    expect(byWord.every((m) => m.tools)).toBe(true);
    expect(byWord.length).toBe(t.length);
  });

  it('модели, которые поместятся в память', () => {
    const light = filterLocalModels(LOCAL_MODEL_CATALOG, { maxRamGb: 4 });
    expect(light.length).toBeGreaterThan(0);
    expect(light.every((m) => m.minRamGb <= 4)).toBe(true);
    expect(light.length).toBeLessThan(LOCAL_MODEL_CATALOG.length);
    const fits16 = filterLocalModels(LOCAL_MODEL_CATALOG, { maxRamGb: 16 });
    expect(fits16.length).toBeLessThan(LOCAL_MODEL_CATALOG.length);
    // есть и тяжёлые модели — для машин побольше
    expect(LOCAL_MODEL_CATALOG.some((m) => m.minRamGb > 16)).toBe(true);
  });

  it('только установленные и комбинация условий', () => {
    const installed = [findModel('qwen2.5-1.5b')!.file, findModel('qwen2.5-coder-7b')!.file];
    const only = filterLocalModels(LOCAL_MODEL_CATALOG, { installedFiles: installed, installedOnly: true });
    expect(only.map((m) => m.id).sort()).toEqual(['qwen2.5-1.5b', 'qwen2.5-coder-7b']);
    const combo = filterLocalModels(LOCAL_MODEL_CATALOG, {
      kind: 'code',
      toolsOnly: true,
      maxRamGb: 10,
      query: 'qwen'
    });
    expect(combo.map((m) => m.id).sort()).toEqual(['qwen2.5-coder-1.5b', 'qwen2.5-coder-3b', 'qwen2.5-coder-7b']);
  });

  it('ничего не нашлось — пустой список', () => {
    expect(filterLocalModels(LOCAL_MODEL_CATALOG, { query: 'нетакоймодели' })).toEqual([]);
  });
});

describe('платформы и сборки движка', () => {
  it('платформа определяется по process', () => {
    expect(detectPlatform('win32', 'x64')).toBe('win-x64');
    expect(detectPlatform('darwin', 'arm64')).toBe('mac-arm64');
    expect(detectPlatform('linux', 'x64')).toBe('linux-x64');
    expect(detectPlatform('linux', 'arm64')).toBe('linux-arm64');
  });

  it('подбирает архив движка под платформу', () => {
    const names = [
      'llama-b13710-bin-ubuntu-x64.tar.gz',
      'llama-b13710-bin-ubuntu-arm64.tar.gz',
      'llama-b13710-bin-win-cpu-x64.zip',
      'llama-b13710-bin-win-cpu-arm64.zip',
      'llama-b13710-bin-macos-arm64.tar.gz'
    ];
    expect(pickRuntimeAsset(names, 'linux-x64')).toBe('llama-b13710-bin-ubuntu-x64.tar.gz');
    expect(pickRuntimeAsset(names, 'win-x64')).toBe('llama-b13710-bin-win-cpu-x64.zip');
    expect(pickRuntimeAsset(names, 'mac-arm64')).toBe('llama-b13710-bin-macos-arm64.tar.gz');
    expect(pickRuntimeAsset(names, 'win-arm64')).toBe('llama-b13710-bin-win-cpu-arm64.zip');
    expect(pickRuntimeAsset([], 'linux-x64')).toBeNull();
  });

  it('на windows ждём zip, на unix — tar.gz', () => {
    expect(runtimeAssetPattern('win-x64').archive).toBe('zip');
    expect(runtimeAssetPattern('linux-x64').archive).toBe('tar.gz');
  });
});

describe('ключи локальных моделей', () => {
  it('модель получает префикс local/', () => {
    expect(localModelKey('model.gguf')).toBe('local/model.gguf');
    expect(parseLocalModel('local/model.gguf')).toBe('model.gguf');
    expect(parseLocalModel('MiniMax-M3.1-Flash')).toBeNull();
    expect(isLocalModel('local/x.gguf')).toBe(true);
    expect(isLocalModel('pollinations/openai-fast')).toBe(false);
    expect(LOCAL_PREFIX).toBe('local/');
  });
});

describe('размер файла', () => {
  it('человек читаемый размер', () => {
    expect(formatBytes(491400032)).toBe('469 МБ');
    expect(formatBytes(2019339975)).toBe('1,9 ГБ');
    expect(formatBytes(0)).toBe('0 Б');
  });
});
