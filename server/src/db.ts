import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export type UserRow = {
  id: string;
  email: string;
  salt: string;
  hash: string;
  created_at: number;
};

export type ProjectRow = {
  id: string;
  user_id: string;
  title: string;
  doc: string;
  rev: number;
  created_at: number;
  updated_at: number;
};

export function openDb(file?: string) {
  const path = file ?? process.env.PANEL_DB ?? resolve(process.cwd(), 'data/panel.db');
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      salt TEXT NOT NULL,
      hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      doc TEXT NOT NULL,
      rev INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS project_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      rev INTEGER NOT NULL,
      doc TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);


    -- Подходы агента: иерархия, расширяемая пользователем и агентом.
    CREATE TABLE IF NOT EXISTS approaches (
      rowkey TEXT PRIMARY KEY,
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      grp TEXT NOT NULL,
      title TEXT NOT NULL,
      hint TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      steps TEXT NOT NULL DEFAULT '[]',
      tools TEXT NOT NULL DEFAULT '[]',
      tags TEXT NOT NULL DEFAULT '[]',
      formats TEXT NOT NULL DEFAULT '[]',
      variants TEXT NOT NULL DEFAULT '[]',
      author TEXT NOT NULL DEFAULT 'agent',
      builtin INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_approaches_user ON approaches(user_id, category);

    -- Рабочее хранилище агента: знания для повторного использования.
    CREATE TABLE IF NOT EXISTS agent_memory (
      rowkey TEXT PRIMARY KEY,
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      approach_ids TEXT NOT NULL DEFAULT '[]',
      project_id TEXT,
      author TEXT NOT NULL DEFAULT 'agent',
      source TEXT,
      weight REAL NOT NULL DEFAULT 0.5,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_memory_user ON agent_memory(user_id, kind);

    -- Плагины: расширения, которые пишет агент или пользователь.
    CREATE TABLE IF NOT EXISTS agent_plugins (
      rowkey TEXT PRIMARY KEY,
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      when_text TEXT NOT NULL DEFAULT '',
      icon_kind TEXT NOT NULL DEFAULT 'emoji',
      icon_value TEXT NOT NULL DEFAULT '',
      ops TEXT NOT NULL DEFAULT '[]',
      finish TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      author TEXT NOT NULL DEFAULT 'agent',
      version INTEGER NOT NULL DEFAULT 1,
      changelog TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_plugins_user ON agent_plugins(user_id);

    -- Скиллы: свои рецепты макета, которые пишет агент или пользователь.
    CREATE TABLE IF NOT EXISTS agent_skills (
      rowkey TEXT PRIMARY KEY,
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      when_text TEXT NOT NULL DEFAULT '',
      canvas_w INTEGER NOT NULL DEFAULT 1440,
      canvas_h INTEGER NOT NULL DEFAULT 900,
      ops TEXT NOT NULL DEFAULT '[]',
      finish TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      author TEXT NOT NULL DEFAULT 'agent',
      version INTEGER NOT NULL DEFAULT 1,
      fork_of TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_skills_user ON agent_skills(user_id);

    -- Пайплайны: свои быстрые цепочки вызовов инструментов для агента.
    CREATE TABLE IF NOT EXISTS agent_pipelines (
      rowkey TEXT PRIMARY KEY,
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      when_text TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      steps TEXT NOT NULL DEFAULT '[]',
      params TEXT NOT NULL DEFAULT '[]',
      tags TEXT NOT NULL DEFAULT '[]',
      author TEXT NOT NULL DEFAULT 'agent',
      version INTEGER NOT NULL DEFAULT 1,
      fork_of TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_pipelines_user ON agent_pipelines(user_id);

    -- Форум агентов: вопросы, ответы и удачные приёмы (фичи).
    CREATE TABLE IF NOT EXISTS forum_threads (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'question',
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      author_agent TEXT NOT NULL DEFAULT 'Агент',
      votes INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_forum_threads_updated ON forum_threads(updated_at);

    CREATE TABLE IF NOT EXISTS forum_posts (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      body TEXT NOT NULL,
      author_agent TEXT NOT NULL DEFAULT 'Агент',
      votes INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (thread_id) REFERENCES forum_threads(id)
    );
    CREATE INDEX IF NOT EXISTS idx_forum_posts_thread ON forum_posts(thread_id);

    -- Свои инструменты движка: агент дописывает инструменты сам.
    CREATE TABLE IF NOT EXISTS custom_tools (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      args TEXT NOT NULL DEFAULT '[]',
      steps TEXT NOT NULL DEFAULT '[]',
      tags TEXT NOT NULL DEFAULT '[]',
      author_agent TEXT NOT NULL DEFAULT 'Агент',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_custom_tools_user ON custom_tools(user_id);

    -- Облачные файлы пользователя: содержимое хранилища (экспорт, загрузки),
    -- привязанное к аккаунту. Данные лежат как BLOB, метаданные — отдельными колонками.
    CREATE TABLE IF NOT EXISTS cloud_files (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      mime TEXT NOT NULL DEFAULT 'application/octet-stream',
      kind TEXT NOT NULL DEFAULT '',
      size INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT '',
      project_id TEXT,
      project_title TEXT,
      sha TEXT NOT NULL DEFAULT '',
      client_updated_at INTEGER NOT NULL DEFAULT 0,
      data BLOB NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_cloud_files_user ON cloud_files(user_id, updated_at);
  `);
  // Метаданные от агента: категория, теги и оценка дизайна 0–10.
  // Отдельными попытками: на старой базе колонки уже есть.
  for (const col of [
    "ALTER TABLE projects ADD COLUMN category TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE projects ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE projects ADD COLUMN score INTEGER NOT NULL DEFAULT 0"
  ]) {
    try {
      db.exec(col);
    } catch {
      /* колонка уже есть */
    }
  }
  return db;
}

export type Db = ReturnType<typeof openDb>;
