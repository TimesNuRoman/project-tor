/**
 * Инструмент агента «github»: осмотр и работа с GitHub владельца — репозитории,
 * дерево и чтение файлов, поиск (код, репозитории, ишью/PR, коммиты, люди),
 * ишью и пулл-реквесты, коммиты, ветки, релизы, Actions, уведомления и
 * произвольный REST-вызов. Запросы идут через ghApi: токен хранится на личном
 * сервере (или в браузере владельца) и не уходит никуда, кроме api.github.com.
 */
import type { ToolSchema } from '@panel/core';
import { GH_NEED_SETUP, ghApi, ghLogin, ghStatus, type GhResp } from './github';

export const GITHUB_TOOL_SCHEMA: ToolSchema = {
  name: 'github',
  description:
    'GitHub владельца (Интеграции → GitHub): репозитории, файлы, поиск, ишью, пулл-реквесты, коммиты, ветки, релизы, Actions, уведомления. ' +
    'Умей ориентироваться: repo=owner/name (или просто name — подставится логин владельца). ' +
    'action: status | repo | repos | tree | files | read | search | issues | issue | issue_create | issue_comment | issue_update | issue_close | issue_reopen | labels | prs | pr | pr_create | pr_merge | commits | commit | branches | tags | branch_create | releases | release | workflows | runs | run | dispatch | notifications | user | starred | api. ' +
    'tree — всё дерево файлов repo (path-фильтр, ref, query); files — содержимое каталога (path, ref); read — прочитать файл (path, ref, offset/строки, lines — сколько строк, head — только начало); ' +
    'search — kind: code (код, repo ограничивает), repos, issues, commits, users; query — поисковый запрос GitHub (можно с операторами repo:, path:, is:issue, label:); ' +
    'issues/prs — state (open|closed|all), labels, sort, limit; issue/pr — number (у PR поле files=true добавит файлы и патчи); ' +
    'issue_create/pr_create — title, body, labels/assignees (для PR ещё head, base, draft); issue_comment/pr_comment — number, body; issue_update — state, title, body, labels; ' +
    'commits — ref/sha, path, limit; commit — sha; branches/tags; branch_create — name, from; releases/release — tag; workflows; runs — workflow, branch, status, limit; run — runId (шаги и джобы); ' +
    'dispatch — workflow (имя файла, напр. release.yml), ref (ветка), inputs (объект); notifications — limit; user — user (логин); starred; ' +
    'api — произвольный REST GitHub: path (/repos/...), method (GET|POST|PATCH|PUT|DELETE), body (объект или JSON), query (объект). ' +
    'Для локальных правок и git-команд по-прежнему есть dev/computer; для чтения и поиска на GitHub сначала используй этот инструмент.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | repo | repos | tree | files | read | search | issues | issue | issue_create | issue_comment | issue_update | issue_close | issue_reopen | labels | prs | pr | pr_create | pr_merge | commits | commit | branches | tags | branch_create | releases | release | workflows | runs | run | dispatch | notifications | user | starred | api' },
      repo: { type: 'string', description: 'Репозиторий: owner/name или короткое name (владелец — логин подключённого аккаунта)' },
      path: { type: 'string', description: 'Путь файла или каталога внутри репозитория (read, files, tree, commits) или путь REST API (api)' },
      ref: { type: 'string', description: 'Ветка, тег или коммит (read, files, tree, commits); для dispatch — ветка запуска' },
      query: { type: 'string', description: 'Поисковый запрос (search) или фильтр по подстроке (tree, repos, notifications)' },
      kind: { type: 'string', description: 'Что искать: code | repos | issues | commits | users (search)' },
      number: { type: 'number', description: 'Номер ишью или пулл-реквеста (issue, pr, комментарии)' },
      title: { type: 'string', description: 'Заголовок ишью или PR (issue_create, pr_create, issue_update)' },
      body: { type: 'string', description: 'Текст ишью, PR, комментария или изменения; для api — JSON-тело запроса' },
      method: { type: 'string', description: 'Метод REST для api: GET | POST | PATCH | PUT | DELETE' },
      labels: { type: 'string', description: 'Метки через запятую (issues, issue_create, pr_create, issue_update)' },
      assignees: { type: 'string', description: 'Исполнители через запятую (issue_create, issue_update)' },
      state: { type: 'string', description: 'open | closed | all (issues, prs, issue_update)' },
      sort: { type: 'string', description: 'Сортировка: updated | created | comments | popularity (issues, repos)' },
      limit: { type: 'number', description: 'Сколько записей вернуть (по умолчанию 15–20)' },
      lines: { type: 'number', description: 'Сколько строк файла прочитать (read, по умолчанию 160)' },
      offset: { type: 'number', description: 'С какой строки читать файл (read, по умолчанию 1)' },
      sha: { type: 'string', description: 'SHA коммита (commit) или родительского коммита (branch_create)' },
      head: { type: 'string', description: 'Ветка с изменениями (pr_create)' },
      base: { type: 'string', description: 'Ветка, куда вливать (pr_create)' },
      draft: { type: 'boolean', description: 'Черновик PR (pr_create)' },
      files: { type: 'boolean', description: 'true — показать файлы и патчи (pr)' },
      merge_method: { type: 'string', description: 'merge | squash | rebase (pr_merge)' },
      name: { type: 'string', description: 'Имя новой ветки (branch_create)' },
      from: { type: 'string', description: 'От какой ветки ответвить (branch_create, по умолчанию main/master)' },
      tag: { type: 'string', description: 'Тег релиза (release)' },
      workflow: { type: 'string', description: 'Workflow: имя файла (release.yml) или id (workflows, runs, dispatch)' },
      runId: { type: 'number', description: 'id запуска Actions (run)' },
      branch: { type: 'string', description: 'Фильтр по ветке (runs)' },
      status: { type: 'string', description: 'Фильтр запусков: completed | in_progress | queued | success | failure (runs)' },
      inputs: { type: 'object', description: 'Входные параметры workflow (dispatch) — объект' },
      query_params: { type: 'object', description: 'Query-параметры REST-запроса (api) — объект' },
      user: { type: 'string', description: 'Логин пользователя GitHub (user, repos)' }
    },
    required: ['action']
  }
};

const MAX_OUT = 9000;
function cap(s: string): string {
  const t = String(s ?? '');
  return t.length > MAX_OUT ? t.slice(0, MAX_OUT) + '\n… (вывод обрезан — уточни запрос или уменьши limit)' : t;
}
function one(s: unknown, n = 200): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}
function dateOnly(s: unknown): string {
  const t = String(s ?? '');
  return t.length >= 10 ? t.slice(0, 10) : t;
}
function encPath(p: string): string {
  return p
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean)
    .map((x) => encodeURIComponent(x))
    .join('/');
}
function list(x: unknown): Record<string, unknown>[] {
  return Array.isArray(x) ? (x as Record<string, unknown>[]) : [];
}
function parseBody(v: unknown): unknown {
  if (typeof v === 'string') {
    const t = v.trim();
    if (!t) return undefined;
    if (/^[\[{]/.test(t)) {
      try {
        return JSON.parse(t);
      } catch {
        return v;
      }
    }
    return v;
  }
  return v;
}
function csv(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x ?? '').trim()).filter(Boolean);
  return String(v ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}
function decodeBase64(b64: string): string {
  try {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

async function resolveRepo(input: Record<string, unknown>): Promise<{ repo: string; error?: string }> {
  let repo = String(input?.repo ?? input?.repository ?? '').trim();
  repo = repo.replace(/^https?:\/\/github\.com\//i, '').replace(/^github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  if (!repo) return { repo: '', error: 'Укажи repo — owner/name (или короткое имя своего репозитория).' };
  if (!repo.includes('/')) {
    const login = await ghLogin();
    if (login) repo = login + '/' + repo;
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return { repo: '', error: 'Не похоже на репозиторий «' + one(repo, 80) + '» — нужен вид owner/name.' };
  }
  return { repo };
}

function ghErr(what: string, r: GhResp): string {
  if (r.needSetup) return GH_NEED_SETUP;
  const msg = r.error || 'код ' + r.status;
  const tail =
    r.status === 404
      ? ' Проверь repo, path, ref и номер.'
      : r.status === 401
        ? ' Токен не принят — переподключи GitHub в Интеграциях → GitHub.'
        : r.status === 403 && /rate limit/i.test(msg)
          ? ' Лимит запросов GitHub исчерпан — подожди или уменьши число вызовов.'
          : '';
  return 'GitHub (' + what + '): ' + msg + '.' + tail;
}

async function getFile(repo: string, path: string, ref: string): Promise<{ ok: boolean; content?: string; sha?: string; size?: number; error?: string; status?: number }> {
  const p = encPath(path);
  const r = await ghApi('/repos/' + repo + '/contents/' + p, { query: ref ? { ref } : {} });
  if (!r.ok) {
    return { ok: false, error: ghErr('read', r), status: r.status };
  }
  const d = r.data as Record<string, unknown> | Record<string, unknown>[] | null;
  if (Array.isArray(d)) return { ok: false, error: 'Это каталог, а не файл: ' + path };
  if (!d) return { ok: false, error: 'Пустой ответ GitHub.' };
  if (d.type && d.type !== 'file') return { ok: false, error: 'Это не файл (' + String(d.type) + '): ' + path };
  const sha = String(d.sha ?? '');
  const size = Number(d.size) || 0;
  if (typeof d.content === 'string' && d.content) {
    const text = d.encoding === 'base64' ? decodeBase64(d.content) : d.content;
    return { ok: true, content: text, sha, size };
  }
  // Большой файл: contents не отдаёт содержимое — берём blob по sha (base64).
  if (sha) {
    const b = await ghApi('/repos/' + repo + '/git/blobs/' + sha);
    if (b.ok && b.data && typeof b.data === 'object') {
      const bd = b.data as Record<string, unknown>;
      const text = String(bd.encoding ?? '') === 'base64' ? decodeBase64(String(bd.content ?? '')) : String(bd.content ?? '');
      if (text) return { ok: true, content: text, sha, size };
    }
  }
  return { ok: true, content: '', sha, size };
}

function fmtRepo(r: Record<string, unknown>): string {
  const lang = r.language ? String(r.language) : '';
  return cap(
    String(r.full_name ?? '') + (r.private ? ' (приватный)' : '') + (r.archived ? ' · архив' : '') + (r.fork ? ' · форк' : '') + '\n' +
      (r.description ? one(r.description, 300) + '\n' : '') +
      'Ветка по умолчанию: ' + String(r.default_branch ?? '—') +
      ' · ★ ' + (Number(r.stargazers_count) || 0) +
      ' · форков ' + (Number(r.forks_count) || 0) +
      ' · открытых ишью ' + (Number(r.open_issues_count) || 0) +
      (lang ? ' · язык ' + lang : '') + '\n' +
      'Обновлён: ' + dateOnly(r.pushed_at ?? r.updated_at) + ' · создан: ' + dateOnly(r.created_at) +
      ' · размер ' + (Number(r.size) || 0) + ' КБ\n' +
      (r.homepage ? 'Сайт: ' + String(r.homepage) + '\n' : '') +
      (r.html_url ? 'URL: ' + String(r.html_url) : '')
  );
}

function fmtTree(items: Record<string, unknown>[], limit: number): string {
  const files = items.filter((x) => x.type === 'blob');
  const dirs = items.filter((x) => x.type === 'tree');
  const shown = items.slice(0, limit);
  return cap(
    'Файлов ' + files.length + ', папок ' + dirs.length + (items.length > shown.length ? ', показано ' + shown.length : '') + ':\n' +
      shown.map((x) => (x.type === 'tree' ? '  [папка] ' : '  ') + String(x.path ?? '') + (x.size ? ' · ' + String(x.size) + ' Б' : '')).join('\n')
  );
}

function fmtIssue(issue: Record<string, unknown>): string {
  const isPr = !!issue.pull_request;
  const labels = list(issue.labels).map((l) => String(l.name ?? '')).filter(Boolean);
  return (
    (isPr ? 'PR #' : 'Ишью #') + String(issue.number ?? '') + ' [' + String(issue.state ?? '') + '] ' + one(issue.title, 140) +
    (labels.length ? ' · метки: ' + labels.join(', ') : '') +
    ' · ' + one((issue.user as Record<string, unknown> | undefined)?.login ?? '', 40) +
    ' · ' + dateOnly(issue.updated_at ?? issue.created_at) +
    (issue.comments ? ' · комментариев ' + String(issue.comments) : '')
  );
}

export async function runGitHubAction(input: Record<string, unknown>): Promise<{ summary: string }> {
  const act = String(input?.action ?? '').trim().toLowerCase().split(/\s+/)[0] || 'status';

  if (act === 'status' || act === 'whoami' || act === 'me') {
    const st = await ghStatus(true);
    if (!st.configured) {
      return { summary: GH_NEED_SETUP + (st.error ? '\nПричина: ' + st.error : '') };
    }
    const rate = await ghApi('/rate_limit');
    const core = rate.ok && rate.data ? ((rate.data as Record<string, unknown>).resources as Record<string, unknown> | undefined)?.core as Record<string, unknown> | undefined : undefined;
    return {
      summary: cap(
        'GitHub подключён' + (st.login ? ': ' + st.login : '') + (st.name ? ' (' + st.name + ')' : '') +
          (st.scopes && st.scopes.length ? ' · scopes: ' + st.scopes.join(', ') : '') +
          (st.publicRepos !== undefined ? ' · публичных репозиториев ' + st.publicRepos : '') +
          (st.source ? ' · источник токена: ' + st.source : '') + '\n' +
          (core ? 'Лимит API: осталось ' + String(core.remaining ?? '?') + ' из ' + String(core.limit ?? '?') + ', сброс ' + new Date((Number(core.reset) || 0) * 1000).toLocaleString('ru-RU') + '.' : '') +
          '\nДействия: repo, repos, tree, files, read, search, issues, issue, issue_create, issue_comment, issue_update, issue_close, labels, prs, pr, pr_create, pr_merge, commits, commit, branches, tags, branch_create, releases, release, workflows, runs, run, dispatch, notifications, user, starred, api.'
      )
    };
  }

  if (act === 'api') {
    const path = String(input?.path ?? '').trim();
    if (!path.startsWith('/') || /^\/\//.test(path) || path.includes('..')) {
      return { summary: 'Для api нужен path вида /repos/owner/name/issues (путь GitHub API от корня).' };
    }
    const method = String(input?.method ?? 'GET').trim().toUpperCase();
    if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
      return { summary: 'Для api допустимы методы GET, POST, PATCH, PUT, DELETE.' };
    }
    const body = method === 'GET' || method === 'DELETE' ? undefined : parseBody(input?.body ?? input?.data);
    const qp = input?.query_params && typeof input.query_params === 'object' ? (input.query_params as Record<string, unknown>) : undefined;
    const r = await ghApi(path, { method, body, query: qp });
    if (!r.ok) return { summary: ghErr('api', r) };
    const txt = typeof r.data === 'string' ? r.data : JSON.stringify(r.data, null, 1);
    return { summary: cap('GitHub API ' + method + ' ' + path + ' → ' + r.status + '\n' + String(txt ?? '').slice(0, MAX_OUT)) };
  }

  if (act === 'repos' || act === 'list_repos' || act === 'my_repos') {
    const limit = Math.max(1, Math.min(100, Math.round(Number(input?.limit) || 30)));
    const user = String(input?.user ?? '').trim();
    const sort = String(input?.sort ?? 'updated').trim();
    const r = user
      ? await ghApi('/users/' + encodeURIComponent(user) + '/repos', { query: { per_page: limit, sort, direction: 'desc' } })
      : await ghApi('/user/repos', { query: { per_page: limit, sort, direction: 'desc', affiliation: 'owner,collaborator,organization_member' } });
    if (!r.ok) return { summary: ghErr('repos', r) };
    let items = list(r.data);
    const q = String(input?.query ?? '').trim().toLowerCase();
    if (q) items = items.filter((x) => (String(x.full_name ?? '') + ' ' + String(x.description ?? '')).toLowerCase().includes(q));
    if (!items.length) return { summary: 'Репозиториев не найдено' + (q ? ' по фильтру «' + one(q, 60) + '»' : '') + '.' };
    return {
      summary: cap(
        'Репозитории' + (user ? ' пользователя ' + user : '') + ': ' + items.length + '\n' +
          items.map((x) => '- ' + String(x.full_name ?? '') + (x.private ? ' (приватный)' : '') + ' · ★' + (Number(x.stargazers_count) || 0) + ' · обновлён ' + dateOnly(x.pushed_at ?? x.updated_at) + (x.description ? ' — ' + one(x.description, 110) : '')).join('\n')
      )
    };
  }

  if (act === 'starred' || act === 'stars') {
    const limit = Math.max(1, Math.min(100, Math.round(Number(input?.limit) || 30)));
    const r = await ghApi('/user/starred', { query: { per_page: limit, sort: 'updated' } });
    if (!r.ok) return { summary: ghErr('starred', r) };
    const items = list(r.data);
    if (!items.length) return { summary: 'Нет отмеченных репозиториев.' };
    return { summary: cap('Отмечено ★: ' + items.length + '\n' + items.map((x) => '- ' + String(x.full_name ?? '') + ' · ★' + (Number(x.stargazers_count) || 0) + (x.description ? ' — ' + one(x.description, 100) : '')).join('\n')) };
  }

  if (act === 'user' || act === 'profile') {
    const u = String(input?.user ?? '').trim();
    const r = await ghApi(u ? '/users/' + encodeURIComponent(u) : '/user');
    if (!r.ok) return { summary: ghErr('user', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    return {
      summary: cap(
        (d.login ? String(d.login) : '') + (d.name ? ' (' + String(d.name) + ')' : '') + '\n' +
          (d.bio ? one(d.bio, 200) + '\n' : '') +
          'Репозиториев: ' + (Number(d.public_repos) || 0) + ' · подписчиков ' + (Number(d.followers) || 0) + ' · подписан ' + (Number(d.following) || 0) + '\n' +
          (d.company ? 'Компания: ' + String(d.company) + '\n' : '') +
          (d.location ? 'Город: ' + String(d.location) + '\n' : '') +
          (d.blog ? 'Сайт: ' + String(d.blog) + '\n' : '') +
          (d.html_url ? 'URL: ' + String(d.html_url) : '')
      )
    };
  }

  if (act === 'notifications') {
    const limit = Math.max(1, Math.min(50, Math.round(Number(input?.limit) || 15)));
    const r = await ghApi('/notifications', { query: { all: input?.all === true || input?.state === 'all' ? 'true' : 'false', per_page: limit } });
    if (!r.ok) return { summary: ghErr('notifications', r) };
    const items = list(r.data);
    const q = String(input?.query ?? '').trim().toLowerCase();
    const shown = q ? items.filter((x) => JSON.stringify(x).toLowerCase().includes(q)) : items;
    if (!shown.length) return { summary: 'Непрочитанных уведомлений нет.' };
    return {
      summary: cap(
        'Уведомления: ' + shown.length + '\n' +
          shown.map((n) => '- [' + String(n.id ?? '') + '] ' + one(n.title, 130) + ' · ' + String((n.repository as Record<string, unknown> | undefined)?.full_name ?? '') + ' · ' + String(n.type ?? '') + (n.reason ? ' · ' + String(n.reason) : '') + ' · ' + dateOnly(n.updated_at)).join('\n')
      )
    };
  }

  // Поиск может работать без repo (по всему GitHub), остальное требует repo.
  const noRepoSearch = ['search', 'find', 'search_repos', 'search_issues', 'search_commits', 'search_users', 'search_code', 'code'];
  let repo = '';
  if (!noRepoSearch.includes(act)) {
    const rr = await resolveRepo(input);
    if (rr.error) return { summary: rr.error };
    repo = rr.repo;
  }
  const ref = String(input?.ref ?? '').trim();
  const limitRaw = Math.round(Number(input?.limit) || 0);

  if (act === 'repo' || act === 'info' || act === 'about') {
    const r = await ghApi('/repos/' + repo);
    if (!r.ok) return { summary: ghErr('repo', r) };
    return { summary: fmtRepo((r.data ?? {}) as Record<string, unknown>) };
  }

  if (act === 'tree' || act === 'files_tree' || act === 'ls_files') {
    const limit = Math.max(1, Math.min(500, limitRaw || 200));
    const r = await ghApi('/repos/' + repo + '/git/trees/' + encodeURIComponent(ref || 'HEAD'), { query: { recursive: '1' } });
    if (!r.ok) return { summary: ghErr('tree', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    let items = list(d.tree);
    const prefix = String(input?.path ?? '').replace(/^\/+|\/+$/g, '');
    if (prefix) items = items.filter((x) => String(x.path ?? '') === prefix || String(x.path ?? '').startsWith(prefix + '/'));
    const q = String(input?.query ?? '').trim().toLowerCase();
    if (q) items = items.filter((x) => String(x.path ?? '').toLowerCase().includes(q));
    if (!items.length) return { summary: 'В дереве ' + repo + (ref ? ' @ ' + ref : '') + ' ничего не найдено' + (prefix ? ' в ' + prefix : '') + (q ? ' по «' + one(q, 50) + '»' : '') + '.' };
    return { summary: fmtTree(items, limit) + (d.truncated ? '\n(дерево у GitHub обрезано — используй path или files)' : '') };
  }

  if (act === 'files' || act === 'ls' || act === 'dir' || act === 'list_files') {
    const path = String(input?.path ?? '').replace(/^\/+|\/+$/g, '');
    const r = await ghApi('/repos/' + repo + '/contents/' + encPath(path), { query: ref ? { ref } : {} });
    if (!r.ok) return { summary: ghErr('files', r) };
    const d = r.data;
    if (!Array.isArray(d)) {
      const f = (d ?? {}) as Record<string, unknown>;
      if (f.type === 'file') return { summary: 'Это файл: ' + String(f.path ?? path) + ' (' + String(f.size ?? '?') + ' Б). Прочитай его действием read.' };
      return { summary: 'Пусто: ' + path };
    }
    const items = (d as Record<string, unknown>[]).slice().sort((a, b) => String(a.path ?? '').localeCompare(String(b.path ?? '')));
    if (!items.length) return { summary: 'Каталог пуст: ' + (path || '/') + ' (' + repo + ').' };
    return {
      summary: cap(
        'Каталог ' + repo + ' ' + (path || '/') + (ref ? ' @ ' + ref : '') + ': записей ' + items.length + '\n' +
          items.map((x) => (x.type === 'dir' ? '  [папка] ' : '  ') + String(x.name ?? x.path ?? '') + (x.type === 'file' && x.size ? ' · ' + String(x.size) + ' Б' : '')).join('\n')
      )
    };
  }

  if (act === 'read' || act === 'file' || act === 'cat' || act === 'show_file' || act === 'fetch') {
    const path = String(input?.path ?? '').trim().replace(/^\/+/, '');
    if (!path) return { summary: 'Для read нужен path — путь файла в репозитории ' + repo + '.' };
    const f = await getFile(repo, path, ref);
    if (!f.ok) return { summary: f.error || 'Не удалось прочитать файл.' };
    const text = f.content ?? '';
    if (!text) return { summary: 'Файл пуст или это бинарник: ' + repo + '/' + path + (f.size ? ' (' + f.size + ' Б)' : '') + '.' };
    const all = text.split(/\r?\n/);
    const off = Math.max(1, Math.round(Number(input?.offset) || 1));
    const linesN = Math.max(1, Math.min(2000, Math.round(Number(input?.lines) || 160)));
    const slice = all.slice(off - 1, off - 1 + linesN);
    const numbered = slice.length <= 260;
    const body = (numbered ? slice.map((l, i) => String(off + i).padStart(4, ' ') + ' | ' + l) : slice).join('\n');
    return {
      summary: cap(
        repo + '/' + path + (ref ? ' @ ' + ref : '') + ' · строк всего ' + all.length + (f.size ? ' · ' + f.size + ' Б' : '') +
          (off > 1 ? ' · с ' + off + ' по ' + (off + slice.length - 1) : '') + ':\n' + body +
          (off - 1 + slice.length < all.length ? '\n… дальше — offset=' + (off + slice.length) : '')
      )
    };
  }

  if (act === 'search' || act === 'find' || act === 'search_code' || act === 'code' || act === 'search_repos' || act === 'search_issues' || act === 'search_commits' || act === 'search_users') {
    const query = String(input?.query ?? input?.q ?? '').trim();
    if (!query) return { summary: 'Для поиска нужен query — строка запроса GitHub (можно операторы: repo:, path:, is:issue, label:, language:).' };
    let kind = String(input?.kind ?? '').trim().toLowerCase();
    if (!kind) kind = act === 'search_repos' ? 'repos' : act === 'search_issues' ? 'issues' : act === 'search_commits' ? 'commits' : act === 'search_users' ? 'users' : act === 'code' || act === 'search_code' ? 'code' : input?.repo ? 'code' : 'repos';
    const limit = Math.max(1, Math.min(50, limitRaw || 12));
    if (kind === 'code' || kind === 'code_open' || kind === 'codeissues') {
      let q = query;
      if (!/\brepo:/i.test(q)) {
        if (input?.repo) {
          const pr = await resolveRepo(input);
          if (pr.error) return { summary: pr.error };
          q += ' repo:' + pr.repo;
        } else if (act === 'search_code' || act === 'code') {
          return { summary: 'Для поиска по коду укажи repo=owner/name (или добавь repo:owner/name в query — GitHub не ищет код без репозитория/владельца).' };
        }
      }
      const r = await ghApi('/search/code', { query: { q, per_page: limit } });
      if (!r.ok) return { summary: ghErr('search code', r) };
      const d = (r.data ?? {}) as Record<string, unknown>;
      const items = list(d.items);
      if (!items.length) return { summary: 'По коду ничего не нашлось: «' + one(query, 120) + '».' + (input?.repo ? '' : ' Для поиска по коду укажи repo=owner/name или добавь repo:owner/name в query.') };
      return {
        summary: cap(
          'Поиск по коду: «' + one(query, 120) + '» · найдено ' + String(d.total_count ?? items.length) + '\n' +
            items.map((x) => '- ' + String((x.repository as Record<string, unknown> | undefined)?.full_name ?? '') + ' · ' + String(x.path ?? '') + ' · ' + String(x.html_url ?? '') + '\n   ' + String(x.name ?? '')).join('\n') +
            '\nЧитать файл — github action=read repo=<owner/name> path=<путь>.'
        )
      };
    }
    if (kind === 'issues' || kind === 'issue' || kind === 'prs' || kind === 'pulls') {
      let q = query;
      if (input?.repo && !/\brepo:/i.test(q)) {
        const pr = await resolveRepo(input);
        if (pr.error) return { summary: pr.error };
        q += ' repo:' + pr.repo;
      }
      // GitHub требует явного типа в поиске по ишью/PR.
      if (!/\bis:(issue|pull-request|pr)\b/i.test(q)) {
        q += ' ' + (kind === 'prs' || kind === 'pulls' ? 'is:pr' : 'is:issue');
      }
      const r = await ghApi('/search/issues', { query: { q, per_page: limit, sort: 'updated', order: 'desc' } });
      if (!r.ok) return { summary: ghErr('search issues', r) };
      const d = (r.data ?? {}) as Record<string, unknown>;
      const items = list(d.items);
      if (!items.length) return { summary: 'Ишью и PR ничего не нашлось: «' + one(query, 120) + '».' };
      return {
        summary: cap(
          'Поиск по ишью/PR: «' + one(query, 120) + '» · найдено ' + String(d.total_count ?? items.length) + '\n' +
            items.map((x) => '- ' + fmtIssue(x) + ' · ' + String((x.repository_url ?? '').toString().replace('https://api.github.com/repos/', ''))).join('\n')
        )
      };
    }
    if (kind === 'commits' || kind === 'commit') {
      const r = await ghApi('/search/commits', { query: { q: query, per_page: limit } });
      if (!r.ok) return { summary: ghErr('search commits', r) };
      const d = (r.data ?? {}) as Record<string, unknown>;
      const items = list(d.items);
      if (!items.length) return { summary: 'Коммиты не найдены: «' + one(query, 120) + '».' };
      return {
        summary: cap(
          'Поиск по коммитам: «' + one(query, 120) + '» · найдено ' + String(d.total_count ?? items.length) + '\n' +
            items.map((x) => {
              const c = (x.commit ?? {}) as Record<string, unknown>;
              return '- ' + String(x.sha ?? '').slice(0, 7) + ' · ' + String((x.repository as Record<string, unknown> | undefined)?.full_name ?? '') + ' · ' + dateOnly((c.author as Record<string, unknown> | undefined)?.date) + ' · ' + one(c.message, 100);
            }).join('\n')
        )
      };
    }
    if (kind === 'users' || kind === 'user') {
      const r = await ghApi('/search/users', { query: { q: query, per_page: limit } });
      if (!r.ok) return { summary: ghErr('search users', r) };
      const d = (r.data ?? {}) as Record<string, unknown>;
      const items = list(d.items);
      if (!items.length) return { summary: 'Пользователи не найдены: «' + one(query, 120) + '».' };
      return {
        summary: cap(
          'Поиск пользователей: «' + one(query, 120) + '» · найдено ' + String(d.total_count ?? items.length) + '\n' +
            items.map((x) => '- ' + String(x.login ?? '') + ' · ' + String(x.html_url ?? '')).join('\n')
        )
      };
    }
    // Репозитории.
    const r = await ghApi('/search/repositories', { query: { q: query, per_page: limit, sort: input?.sort ? String(input.sort) : 'stars', order: 'desc' } });
    if (!r.ok) return { summary: ghErr('search repos', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    const items = list(d.items);
    if (!items.length) return { summary: 'Репозитории не найдены: «' + one(query, 120) + '».' };
    return {
      summary: cap(
        'Поиск репозиториев: «' + one(query, 120) + '» · найдено ' + String(d.total_count ?? items.length) + '\n' +
          items.map((x) => '- ' + String(x.full_name ?? '') + ' · ★' + (Number(x.stargazers_count) || 0) + ' · ' + (x.language ? String(x.language) + ' · ' : '') + 'обновлён ' + dateOnly(x.pushed_at ?? x.updated_at) + (x.description ? '\n   ' + one(x.description, 150) : '')).join('\n')
      )
    };
  }

  if (act === 'issues' || act === 'list_issues') {
    const limit = Math.max(1, Math.min(100, limitRaw || 15));
    const state = ['open', 'closed', 'all'].includes(String(input?.state ?? '')) ? String(input?.state) : 'open';
    const labels = csv(input?.labels).join(',');
    const r = await ghApi('/repos/' + repo + '/issues', {
      query: { state, per_page: limit, sort: String(input?.sort ?? 'updated'), direction: 'desc', ...(labels ? { labels } : {}) }
    });
    if (!r.ok) return { summary: ghErr('issues', r) };
    let items = list(r.data);
    const wantPr = input?.prs === true || input?.include_pr === true;
    items = items.filter((x) => wantPr || !x.pull_request);
    const q = String(input?.query ?? '').trim().toLowerCase();
    if (q) items = items.filter((x) => (String(x.title ?? '') + ' ' + String(x.body ?? '')).toLowerCase().includes(q));
    if (!items.length) return { summary: 'В ' + repo + ' ишью не найдено (' + state + ').' };
    return {
      summary: cap(
        'Ишью ' + repo + ' (' + state + '): ' + items.length + '\n' +
          items.map((x) => '- ' + fmtIssue(x)).join('\n') +
          '\nПодробнее — github action=issue repo=' + repo + ' number=<номер>.'
      )
    };
  }

  if (act === 'labels') {
    const r = await ghApi('/repos/' + repo + '/labels', { query: { per_page: 100 } });
    if (!r.ok) return { summary: ghErr('labels', r) };
    const items = list(r.data);
    if (!items.length) return { summary: 'Меток в ' + repo + ' нет.' };
    return { summary: cap('Метки ' + repo + ': ' + items.map((l) => String(l.name ?? '') + (l.description ? ' (' + one(l.description, 40) + ')' : '')).join(', ')) };
  }

  if (act === 'issue' || act === 'view_issue' || act === 'show_issue' || act === 'pr' || act === 'pull' || act === 'view_pr' || act === 'show_pr') {
    const num = Math.round(Number(input?.number ?? input?.id) || 0);
    if (!num) return { summary: 'Укажи number — номер ишью или пулл-реквеста в ' + repo + '.' };
    const r = await ghApi('/repos/' + repo + '/issues/' + num);
    if (!r.ok) return { summary: ghErr('issue', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    const comments = await ghApi('/repos/' + repo + '/issues/' + num + '/comments', { query: { per_page: 20 } });
    const cm = comments.ok ? list(comments.data) : [];
    const labels = list(d.labels).map((l) => String(l.name ?? '')).filter(Boolean);
    const lines: string[] = [];
    lines.push((d.pull_request ? 'PR #' : 'Ишью #') + num + ' [' + String(d.state ?? '') + (d.state_reason ? ' · ' + String(d.state_reason) : '') + '] ' + String(d.title ?? ''));
    lines.push(
      'Автор: ' + String((d.user as Record<string, unknown> | undefined)?.login ?? '') +
        ' · создано ' + dateOnly(d.created_at) + ' · обновлено ' + dateOnly(d.updated_at) +
        (d.closed_at ? ' · закрыто ' + dateOnly(d.closed_at) : '') +
        (labels.length ? '\nМетки: ' + labels.join(', ') : '')
    );
    if (d.pull_request && typeof d.pull_request === 'object') {
      const pr = d.pull_request as Record<string, unknown>;
      lines.push('PR: ' + String(pr.html_url ?? '') + (pr.merged_at ? ' · влит ' + dateOnly(pr.merged_at) : ''));
    }
    if (d.body) lines.push('\n' + String(d.body));
    if (cm.length) {
      lines.push('\nКомментарии (' + cm.length + '):');
      for (const c of cm.slice(0, 12)) {
        lines.push('— ' + String((c.user as Record<string, unknown> | undefined)?.login ?? '') + ' · ' + dateOnly(c.created_at) + ': ' + one(c.body, 500));
      }
    }
    if (d.pull_request && input?.files === true) {
      const fl = await ghApi('/repos/' + repo + '/pulls/' + num + '/files', { query: { per_page: 30 } });
      if (fl.ok) {
        const fs = list(fl.data);
        lines.push('\nФайлы PR (' + fs.length + '):');
        for (const f of fs) {
          lines.push('— ' + String(f.filename ?? '') + ' [' + String(f.status ?? '') + '] +' + String(f.additions ?? 0) + ' -' + String(f.deletions ?? 0));
          if (typeof f.patch === 'string' && f.patch) lines.push(String(f.patch).slice(0, 700));
        }
      }
    }
    lines.push('\nURL: ' + String(d.html_url ?? ''));
    return { summary: cap(lines.join('\n')) };
  }

  if (act === 'issue_create' || act === 'new_issue' || act === 'create_issue' || act === 'pr_create' || act === 'new_pr' || act === 'create_pr') {
    const isPr = act.startsWith('pr_') || act === 'new_pr' || act === 'create_pr';
    const title = String(input?.title ?? '').trim();
    if (!title) return { summary: 'Укажи title — заголовок ' + (isPr ? 'пулл-реквеста' : 'ишью') + '.' };
    if (isPr) {
      const head = String(input?.head ?? '').trim();
      const base = String(input?.base ?? '').trim();
      if (!head || !base) return { summary: 'Для pr_create нужны head (ветка с изменениями) и base (куда вливать).' };
      const r = await ghApi('/repos/' + repo + '/pulls', {
        method: 'POST',
        body: { title: title.slice(0, 200), head, base, body: String(input?.body ?? ''), draft: input?.draft === true }
      });
      if (!r.ok) return { summary: ghErr('pr_create', r) };
      const d = (r.data ?? {}) as Record<string, unknown>;
      return { summary: 'PR создан: #' + String(d.number ?? '') + ' ' + String(d.title ?? '') + ' · ' + String(d.html_url ?? '') };
    }
    const labels = csv(input?.labels);
    const assignees = csv(input?.assignees);
    const r = await ghApi('/repos/' + repo + '/issues', {
      method: 'POST',
      body: { title: title.slice(0, 200), body: String(input?.body ?? ''), ...(labels.length ? { labels } : {}), ...(assignees.length ? { assignees } : {}) }
    });
    if (!r.ok) return { summary: ghErr('issue_create', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    return { summary: 'Ишью создано: #' + String(d.number ?? '') + ' ' + String(d.title ?? '') + ' · ' + String(d.html_url ?? '') };
  }

  if (act === 'issue_comment' || act === 'comment' || act === 'pr_comment' || act === 'reply') {
    const num = Math.round(Number(input?.number ?? input?.id) || 0);
    const body = String(input?.body ?? input?.text ?? '').trim();
    if (!num) return { summary: 'Укажи number — номер ишью или PR.' };
    if (!body) return { summary: 'Укажи body — текст комментария.' };
    const r = await ghApi('/repos/' + repo + '/issues/' + num + '/comments', { method: 'POST', body: { body } });
    if (!r.ok) return { summary: ghErr('issue_comment', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    return { summary: 'Комментарий добавлен: ' + String(d.html_url ?? ('#' + num + ' в ' + repo)) };
  }

  if (act === 'issue_update' || act === 'edit_issue' || act === 'update_issue' || act === 'issue_close' || act === 'close_issue' || act === 'issue_reopen' || act === 'reopen_issue') {
    const num = Math.round(Number(input?.number ?? input?.id) || 0);
    if (!num) return { summary: 'Укажи number — номер ишью или PR.' };
    const body: Record<string, unknown> = {};
    if (act === 'issue_close' || act === 'close_issue') body.state = 'closed';
    else if (act === 'issue_reopen' || act === 'reopen_issue') body.state = 'open';
    else if (['open', 'closed'].includes(String(input?.state ?? ''))) body.state = String(input?.state);
    if (input?.title) body.title = String(input.title).slice(0, 200);
    if (input?.body !== undefined) body.body = String(input.body ?? '');
    if (input?.labels !== undefined) body.labels = csv(input.labels);
    if (input?.assignees !== undefined) body.assignees = csv(input.assignees);
    if (!Object.keys(body).length) return { summary: 'Нечего менять: укажи state, title, body, labels или assignees.' };
    const r = await ghApi('/repos/' + repo + '/issues/' + num, { method: 'PATCH', body });
    if (!r.ok) return { summary: ghErr('issue_update', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    return { summary: 'Ишью #' + num + ' обновлено: [' + String(d.state ?? '') + '] ' + String(d.title ?? '') + ' · ' + String(d.html_url ?? '') };
  }

  if (act === 'prs' || act === 'list_prs' || act === 'pulls' || act === 'list_pulls') {
    const limit = Math.max(1, Math.min(100, limitRaw || 15));
    const state = ['open', 'closed', 'all'].includes(String(input?.state ?? '')) ? String(input?.state) : 'open';
    const r = await ghApi('/repos/' + repo + '/pulls', { query: { state, per_page: limit, sort: String(input?.sort ?? 'updated'), direction: 'desc' } });
    if (!r.ok) return { summary: ghErr('prs', r) };
    const items = list(r.data);
    if (!items.length) return { summary: 'В ' + repo + ' пулл-реквестов не найдено (' + state + ').' };
    return {
      summary: cap(
        'Пулл-реквесты ' + repo + ' (' + state + '): ' + items.length + '\n' +
          items.map((x) => {
            const head = (x.head as Record<string, unknown> | undefined)?.ref ?? '';
            const base = (x.base as Record<string, unknown> | undefined)?.ref ?? '';
            return '- #' + String(x.number ?? '') + ' [' + String(x.state ?? '') + (x.draft ? ' · черновик' : '') + '] ' + one(x.title, 120) + ' · ' + String(head) + ' → ' + String(base) + ' · ' + one((x.user as Record<string, unknown> | undefined)?.login ?? '', 40) + ' · ' + dateOnly(x.updated_at);
          }).join('\n')
      )
    };
  }

  if (act === 'pr_merge' || act === 'merge_pr' || act === 'merge') {
    const num = Math.round(Number(input?.number ?? input?.id) || 0);
    if (!num) return { summary: 'Укажи number — номер пулл-реквеста.' };
    const mm = ['merge', 'squash', 'rebase'].includes(String(input?.merge_method ?? '')) ? String(input?.merge_method) : 'merge';
    const r = await ghApi('/repos/' + repo + '/pulls/' + num + '/merge', { method: 'PUT', body: { merge_method: mm, ...(input?.title ? { commit_title: String(input.title).slice(0, 120) } : {}) } });
    if (!r.ok) return { summary: ghErr('pr_merge', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    return { summary: 'PR #' + num + ' ' + (d.merged ? 'влит' : 'не влит') + ' (' + mm + ')' + (d.message ? ': ' + String(d.message) : '') };
  }

  if (act === 'commits' || act === 'log' || act === 'list_commits') {
    const limit = Math.max(1, Math.min(100, limitRaw || 15));
    const path = String(input?.path ?? '').replace(/^\/+/, '');
    const r = await ghApi('/repos/' + repo + '/commits', { query: { per_page: limit, ...(ref ? { sha: ref } : {}), ...(path ? { path } : {}) } });
    if (!r.ok) return { summary: ghErr('commits', r) };
    const items = list(r.data);
    if (!items.length) return { summary: 'Коммитов не найдено.' };
    return {
      summary: cap(
        'Коммиты ' + repo + (ref ? ' @ ' + ref : '') + (path ? ' · ' + path : '') + ': ' + items.length + '\n' +
          items.map((c) => {
            const cm = (c.commit ?? {}) as Record<string, unknown>;
            const au = (cm.author ?? {}) as Record<string, unknown>;
            return '- ' + String(c.sha ?? '').slice(0, 7) + ' · ' + dateOnly(au.date) + ' · ' + one(au.name, 30) + ': ' + one(cm.message, 120);
          }).join('\n')
      )
    };
  }

  if (act === 'commit' || act === 'view_commit' || act === 'show_commit') {
    const sha = String(input?.sha ?? input?.ref ?? input?.query ?? '').trim();
    if (!sha) return { summary: 'Укажи sha — хеш коммита.' };
    const r = await ghApi('/repos/' + repo + '/commits/' + encodeURIComponent(sha));
    if (!r.ok) return { summary: ghErr('commit', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    const cm = (d.commit ?? {}) as Record<string, unknown>;
    const au = (cm.author ?? {}) as Record<string, unknown>;
    const stats = (d.stats ?? {}) as Record<string, unknown>;
    const fs = list(d.files);
    return {
      summary: cap(
        'Коммит ' + String(d.sha ?? sha).slice(0, 10) + ' в ' + repo + '\n' +
          'Автор: ' + String(au.name ?? '') + ' <' + String(au.email ?? '') + '> · ' + dateOnly(au.date) + '\n' +
          'Изменено файлов ' + (Number(stats.total) || fs.length) + ', +' + String(stats.additions ?? 0) + ' -' + String(stats.deletions ?? 0) + '\n\n' +
          String(cm.message ?? '') + '\n' +
          (fs.length ? '\nФайлы:\n' + fs.map((f) => '— ' + String(f.filename ?? '') + ' [' + String(f.status ?? '') + '] +' + String(f.additions ?? 0) + ' -' + String(f.deletions ?? 0) + (typeof f.patch === 'string' && f.patch ? '\n' + String(f.patch).slice(0, 1200) : '')).join('\n') : '')
      )
    };
  }

  if (act === 'branches') {
    const limit = Math.max(1, Math.min(100, limitRaw || 30));
    const r = await ghApi('/repos/' + repo + '/branches', { query: { per_page: limit } });
    if (!r.ok) return { summary: ghErr('branches', r) };
    const items = list(r.data);
    if (!items.length) return { summary: 'Веток нет.' };
    return {
      summary: cap(
        'Ветки ' + repo + ': ' + items.length + '\n' +
          items.map((b) => '- ' + String(b.name ?? '') + (b.protected ? ' (защищена)' : '') + ' · ' + String((b.commit as Record<string, unknown> | undefined)?.sha ?? '').slice(0, 7)).join('\n')
      )
    };
  }

  if (act === 'tags') {
    const limit = Math.max(1, Math.min(100, limitRaw || 30));
    const r = await ghApi('/repos/' + repo + '/tags', { query: { per_page: limit } });
    if (!r.ok) return { summary: ghErr('tags', r) };
    const items = list(r.data);
    if (!items.length) return { summary: 'Тегов нет.' };
    return { summary: cap('Теги ' + repo + ': ' + items.map((t) => String(t.name ?? '')).join(', ')) };
  }

  if (act === 'branch_create' || act === 'create_branch' || act === 'new_branch') {
    const name = String(input?.name ?? input?.branch ?? '').trim();
    if (!name) return { summary: 'Укажи name — имя новой ветки.' };
    let from = String(input?.from ?? '').trim();
    let sha = String(input?.sha ?? '').trim();
    if (!sha) {
      if (!from) {
        const ri = await ghApi('/repos/' + repo);
        from = ri.ok && ri.data ? String((ri.data as Record<string, unknown>).default_branch ?? 'main') : 'main';
      }
      const br = await ghApi('/repos/' + repo + '/git/ref/heads/' + encPath(from));
      if (!br.ok) return { summary: ghErr('branch_create', br) };
      const obj = (((br.data ?? {}) as Record<string, unknown>).object ?? {}) as Record<string, unknown>;
      sha = String(obj.sha ?? '');
      if (!sha) return { summary: 'Не удалось найти ветку «' + from + '» в ' + repo + '.' };
    }
    const r = await ghApi('/repos/' + repo + '/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + name, sha } });
    if (!r.ok) return { summary: ghErr('branch_create', r) };
    return { summary: 'Ветка создана: ' + name + ' в ' + repo + ' (от ' + (from || sha.slice(0, 7)) + ').' };
  }

  if (act === 'releases' || act === 'list_releases') {
    const limit = Math.max(1, Math.min(30, limitRaw || 10));
    const r = await ghApi('/repos/' + repo + '/releases', { query: { per_page: limit } });
    if (!r.ok) return { summary: ghErr('releases', r) };
    const items = list(r.data);
    if (!items.length) return { summary: 'Релизов нет.' };
    return {
      summary: cap(
        'Релизы ' + repo + ': ' + items.length + '\n' +
          items.map((x) => '- ' + String(x.tag_name ?? '') + (x.name ? ' — ' + one(x.name, 80) : '') + (x.draft ? ' (черновик)' : '') + (x.prerelease ? ' (пререлиз)' : '') + ' · ' + dateOnly(x.published_at ?? x.created_at) + (Array.isArray(x.assets) && x.assets.length ? ' · файлов ' + x.assets.length : '')).join('\n')
      )
    };
  }

  if (act === 'release') {
    const tag = String(input?.tag ?? '').trim();
    const r = tag ? await ghApi('/repos/' + repo + '/releases/tags/' + encodeURIComponent(tag)) : await ghApi('/repos/' + repo + '/releases/latest');
    if (!r.ok) return { summary: ghErr('release', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    const assets = list(d.assets);
    return {
      summary: cap(
        'Релиз ' + String(d.tag_name ?? d.name ?? '') + ' в ' + repo + (d.draft ? ' (черновик)' : '') + (d.prerelease ? ' (пререлиз)' : '') + ' · ' + dateOnly(d.published_at ?? d.created_at) + '\n' +
          'Автор: ' + String((d.author as Record<string, unknown> | undefined)?.login ?? '') + ' · ' + String(d.html_url ?? '') + '\n' +
          (assets.length ? 'Файлы: ' + assets.map((a) => String(a.name ?? '') + ' (' + String(a.size ?? 0) + ' Б, скачиваний ' + String(a.download_count ?? 0) + ')').join('; ') + '\n' : '') +
          '\n' + String(d.body ?? '')
      )
    };
  }

  if (act === 'workflows') {
    const r = await ghApi('/repos/' + repo + '/actions/workflows', { query: { per_page: 50 } });
    if (!r.ok) return { summary: ghErr('workflows', r) };
    const items = list((((r.data ?? {}) as Record<string, unknown>).workflows) ?? []);
    if (!items.length) return { summary: 'Workflow в ' + repo + ' нет.' };
    return {
      summary: cap(
        'Workflow ' + repo + ': ' + items.length + '\n' +
          items.map((w) => '- ' + String(w.name ?? '') + ' · ' + String(w.path ?? '').replace('.github/workflows/', '') + ' · ' + String(w.state ?? '')).join('\n')
      )
    };
  }

  if (act === 'runs' || act === 'actions' || act === 'list_runs') {
    const limit = Math.max(1, Math.min(50, limitRaw || 10));
    let wf = String(input?.workflow ?? '').trim();
    let basePath = '/repos/' + repo + '/actions/runs';
    if (wf) {
      // Имя файла (release.yml) или id — оба принимает эндпоинт runs по workflow.
      basePath = '/repos/' + repo + '/actions/workflows/' + encodeURIComponent(wf) + '/runs';
      if (/^\d+$/.test(wf)) basePath = '/repos/' + repo + '/actions/runs';
    }
    const r = await ghApi(basePath, {
      query: { per_page: limit, ...(input?.branch ? { branch: String(input.branch) } : {}), ...(input?.status ? { status: String(input.status) } : {}) }
    });
    if (!r.ok) return { summary: ghErr('runs', r) };
    const items = list((((r.data ?? {}) as Record<string, unknown>).workflow_runs) ?? []);
    if (!items.length) return { summary: 'Запусков Actions не найдено.' };
    return {
      summary: cap(
        'Запуски Actions ' + repo + ': ' + items.length + '\n' +
          items.map((x) => '- #' + String(x.id ?? '') + ' · ' + String(x.name ?? '') + ' [' + String(x.status ?? '') + (x.conclusion ? '/' + String(x.conclusion) : '') + '] · ' + String(x.head_branch ?? '') + ' · ' + String(x.head_sha ?? '').slice(0, 7) + ' · ' + dateOnly(x.created_at)).join('\n') +
          '\nПодробности — github action=run repo=' + repo + ' runId=<id>.'
      )
    };
  }

  if (act === 'run' || act === 'view_run' || act === 'jobs') {
    const id = Math.round(Number(input?.runId ?? input?.id ?? input?.number) || 0);
    if (!id) return { summary: 'Укажи runId — id запуска Actions.' };
    const r = await ghApi('/repos/' + repo + '/actions/runs/' + id);
    if (!r.ok) return { summary: ghErr('run', r) };
    const d = (r.data ?? {}) as Record<string, unknown>;
    const jobsRes = await ghApi('/repos/' + repo + '/actions/runs/' + id + '/jobs', { query: { per_page: 50 } });
    const jobs = jobsRes.ok ? list((((jobsRes.data ?? {}) as Record<string, unknown>).jobs) ?? []) : [];
    const lines: string[] = [];
    lines.push('Запуск #' + id + ' · ' + String(d.name ?? '') + ' [' + String(d.status ?? '') + (d.conclusion ? '/' + String(d.conclusion) : '') + ']');
    lines.push('Ветка: ' + String(d.head_branch ?? '') + ' · коммит ' + String(d.head_sha ?? '').slice(0, 7) + ' · начат ' + dateOnly(d.created_at) + (d.run_started_at ? '' : '') + ' · завершён ' + dateOnly(d.updated_at));
    lines.push('URL: ' + String(d.html_url ?? ''));
    if (jobs.length) {
      lines.push('\nДжобы (' + jobs.length + '):');
      for (const j of jobs) {
        lines.push('— ' + String(j.name ?? '') + ' [' + String(j.status ?? '') + (j.conclusion ? '/' + String(j.conclusion) : '') + ']');
        const steps = list(j.steps);
        for (const s of steps.filter((x) => x.conclusion === 'failure' || x.conclusion === 'cancelled' || x.status === 'in_progress').slice(0, 8)) {
          lines.push('   · ' + String(s.number ?? '') + '. ' + String(s.name ?? '') + ' [' + String(s.status ?? '') + (s.conclusion ? '/' + String(s.conclusion) : '') + ']');
        }
      }
    }
    return { summary: cap(lines.join('\n')) };
  }

  if (act === 'dispatch' || act === 'run_workflow' || act === 'workflow_dispatch') {
    const wf = String(input?.workflow ?? '').trim();
    if (!wf) return { summary: 'Укажи workflow — имя файла (release.yml) или id workflow.' };
    const refName = String(input?.ref ?? input?.branch ?? '').trim();
    if (!refName) return { summary: 'Укажи ref — ветка, для которой запустить workflow.' };
    const inputs = input?.inputs && typeof input.inputs === 'object' && !Array.isArray(input.inputs) ? (input.inputs as Record<string, unknown>) : {};
    const r = await ghApi('/repos/' + repo + '/actions/workflows/' + encodeURIComponent(wf) + '/dispatches', {
      method: 'POST',
      body: { ref: refName, ...(Object.keys(inputs).length ? { inputs } : {}) }
    });
    if (!r.ok) return { summary: ghErr('dispatch', r) };
    return { summary: 'Workflow ' + wf + ' запущен в ' + repo + ' на ветке ' + refName + ' (204 — принят). Статус — github action=runs repo=' + repo + '.' };
  }

  return {
    summary:
      'Неизвестное действие github: ' + one(act, 40) + '. Доступно: status, repo, repos, tree, files, read, search, issues, issue, issue_create, issue_comment, issue_update, issue_close, issue_reopen, labels, prs, pr, pr_create, pr_merge, commits, commit, branches, tags, branch_create, releases, release, workflows, runs, run, dispatch, notifications, user, starred, api.'
  };
}
