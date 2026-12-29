import { create } from 'zustand';

export interface AgentCursor {
  name: string;
  color: string;
  /** позиция в координатах холста */
  x: number;
  y: number;
  active: boolean;
}

export const PERSONA_COLORS: Record<string, string> = {
  'Дизайнер': '#3b6ef5',
  'Копирайтер': '#f5a524',
  'Инженер': '#30a46c',
  'Критик': '#e5484d',
  'Арт-директор': '#8e4ec6'
};

export const PERSONA_NAMES = ['Дизайнер', 'Копирайтер', 'Арт-директор', 'Критик', 'Инженер'];

/** Понятные роли агентов: одно поле ролей на курсоры и на чат. */
export interface Persona {
  name: string;
  /** Короткая роль агента — влияет на то, что он делает. */
  brief: string;
}

export const PERSONAS: Persona[] = [
  {
    name: 'Дизайнер',
    brief: 'Ведущий дизайнер.'
  },
  {
    name: 'Копирайтер',
    brief: 'Копирайтер.'
  },
  {
    name: 'Арт-директор',
    brief: 'Арт-директор.'
  },
  {
    name: 'Критик',
    brief: 'Критик.'
  },
  {
    name: 'Инженер',
    brief: 'Инженер.'
  }
];

export function personaColor(name: string): string {
  return PERSONA_COLORS[name] ?? '#3b6ef5';
}

interface AgentsState {
  cursors: AgentCursor[];
  start(count: number): void;
  move(name: string, x: number, y: number): void;
  stop(): void;
  clear(): void;
}

export const useAgents = create<AgentsState>((set) => ({
  cursors: [],
  start: (count) =>
    set({
      cursors: PERSONA_NAMES.slice(0, Math.max(1, Math.min(count, PERSONA_NAMES.length))).map(
        (name, i) => ({
          name,
          color: PERSONA_COLORS[name] ?? '#3b6ef5',
          x: 120 + i * 90,
          y: 160 + i * 70,
          active: false
        })
      )
    }),
  move: (name, x, y) =>
    set((s) => ({
      cursors: s.cursors.map((c) => (c.name === name ? { ...c, x, y, active: true } : c))
    })),
  stop: () => set((s) => ({ cursors: s.cursors.map((c) => ({ ...c, active: false })) })),
  clear: () => set({ cursors: [] })
}));
