import { describe, expect, it } from 'vitest';
import {
  aggregateAgentIssues,
  buildBugReportMarkdown,
  bugReportFileName,
  formatWhen,
  issueSignature,
  normalizeErrorMessage,
  type AgentErrorEvent
} from '../src/agentErrors';

function ev(over: Partial<AgentErrorEvent> = {}): AgentErrorEvent {
  return { at: 1_700_000_000_000, source: 'tool', message: 'Инструмент dev упал', ...over };
}

describe('сбор ошибок агентов', () => {
  it('нормализует сообщение: числа, id, даты и времена прячутся', () => {
    const n = normalizeErrorMessage('Нет файла 12 в 2027-01-01 18:04:33 (code 550e8400-e29b-41d4-a716-446655440000)');
    expect(n).not.toContain('550e8400');
    expect(n).not.toContain('2027-01-01');
    expect(n).toContain('N');
    expect(n).toContain('DATE');
    expect(n).toContain('TIME');
  });

  it('одинаковые ошибки сливаются в одну проблему с частотой', () => {
    const issues = aggregateAgentIssues([
      ev({ at: 1000, tool: 'dev', message: 'Инструмент dev: нет файла 12' }),
      ev({ at: 2000, tool: 'dev', message: 'Инструмент dev: нет файла 44' }),
      ev({ at: 3000, tool: 'github', message: 'Инструмент другой: сеть недоступна' })
    ]);
    expect(issues).toHaveLength(2);
    const first = issues[0];
    expect(first.count).toBe(2);
    expect(first.tool).toBe('dev');
    expect(first.firstAt).toBe(1000);
    expect(first.lastAt).toBe(2000);
  });

  it('ключ группировки учитывает источник и инструмент', () => {
    const a = issueSignature(ev({ message: 'одно и то же', tool: 'dev' }));
    const b = issueSignature(ev({ message: 'одно и то же', tool: 'github' }));
    const c = issueSignature(ev({ message: 'одно и то же', tool: 'dev', source: 'model' }));
    expect(new Set([a, b, c]).size).toBe(3);
  });

  it('примеры ограничены, сортировка — по частоте', () => {
    const many = Array.from({ length: 12 }, (_, i) => ev({ at: 1000 + i, message: 'частая ошибка' }));
    const issues = aggregateAgentIssues([...many, ev({ at: 5000, message: 'редкая ошибка' })], { samples: 3 });
    expect(issues[0].count).toBe(12);
    expect(issues[0].samples.length).toBe(3);
    expect(issues[0].samples[issues[0].samples.length - 1].at).toBe(1000 + 11);
    expect(issues[1].count).toBe(1);
  });

  it('максимум проблем режется', () => {
    const events = Array.from({ length: 7 }, (_, i) => ev({ at: 1000 + i, message: 'ошибка ' + String.fromCharCode(97 + i) }));
    expect(aggregateAgentIssues(events, { max: 3 })).toHaveLength(3);
  });

  it('отчёт содержит сводку, окружение и проблемы', () => {
    const issues = aggregateAgentIssues([
      ev({ at: 1000, tool: 'dev', message: 'Инструмент dev упал' }),
      ev({ at: 2000, tool: 'dev', message: 'Инструмент dev упал' })
    ]);
    const md = buildBugReportMarkdown(issues, {
      appVersion: '0.1.0',
      build: 'a1b2c3d',
      platform: 'Windows 11',
      os: 'Windows 11',
      server: 'https://panel-editor.space.mcode.io',
      project: 'project-tor',
      models: ['MiniMax-M3.1-Flash'],
      since: 1000,
      total: 2
    });
    expect(md).toContain('# Отчёт об ошибках Project Tor');
    expect(md).toContain('## Окружение');
    expect(md).toContain('сборка a1b2c3d');
    expect(md).toContain('## Сводка');
    expect(md).toContain('## Подробности');
    expect(md).toContain('Инструмент dev упал');
    expect(md).toContain('Случаев: 2');
    expect(md).toContain('## Как отправить');
  });

  it('имя файла отчёта год-месяц-день', () => {
    const name = bugReportFileName(new Date(2027, 0, 5, 9, 7).getTime());
    expect(name).toBe('project-tor-report-20270105-0907.md');
  });

  it('дата форматируется по-русски или как прочерк', () => {
    expect(formatWhen(0)).toBe('—');
    expect(formatWhen(1_700_000_000_000)).toMatch(/\d{2}\.\d{2}\.\d{4}/);
  });
});
