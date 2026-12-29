/**
 * Инструмент агента «github» — работа с GitHub владельца: профиль, репозитории,
 * issues, pull request, коммиты, файлы (чтение и коммит), поиск и уведомления.
 * Живёт вне TOOLS / toolContract() (отдельная схема, как computer, replay, dev).
 * Токен хранится на личном сервере (или в браузере) — инструмент его не видит.
 */
import type { ToolSchema } from '@panel/core';
import { GH_NEED_SETUP, ghApi, ghLogin } from './github';

export const GITHUB_TOOL_SCHEMA: ToolSchema = {
  name: 'github',
  description:
    'GitHub пользователя: профиль, репозитории, issues, pull request, коммиты, файлы, поиск, уведомления. ' +
    'action: me | repos | repo | issues | issue | issue_create | issue_comment | issue_update | pulls | pull | pr_create | pr_comment | commits | file | file_put | search | notifications. ' +
    'repo — owner/name, ссылка или просто имя (подставится твой логин); number — номер issue/PR; state — open|closed|all; ' +
    'q — поисковый запрос; type — repos|issues|code|users; path + content + message — файл для file/file_put.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'Действие: me | repos | repo | issues | issue | issue_create | issue_comment | issue_update | pulls | pull | pr_create | pr_comment | commits | file | file_put | search | notifications' },
      repo: { type: 'string', description: 'Репозиторий: owner/name, ссылка или имя (подставится твой логин)' },
      number: { type: 'number', description: 'Номер issue или pull request' },
      title: { type: 'string', description: 'Заголовок (issue_create, pr_create)' },
      body: { type: 'string', description: 'Текст описания или комментария' },
      state: { type: 'string', description: 'open | closed | all (списки и issue_update)' },
      labels: { type: 'string', description: 'Метки через запятую (issue_create, issue_update)' },
      branch: { type: 'string', description: 'Ветка (file, file_put, commits)' },
      ref: { type: 'string', description: 'Ветка или коммит (file)' },
      path: { type: 'string', description: 'Путь к файлу в репозитории (file, file_put)' },
      content: { type: 'string', description: 'Содержимое файла (file_put)' },
      message: { type: 'string', description: 'Сообщение коммита (file_put)' },
      q: { type: 'string', description: 'Поисковый запрос GitHub (search)' },
      type: { type: 'string', description: 'repos | issues | code | users (search)' },
      head: { type: 'string', description: 'Ветка с изменениями (pr_create)' },
      base: { type: 'string', description: 'Целевая ветка (pr_create)' },
      limit: { type: 'number', description: 'Сколько элементов вернуть (1–30)' },
      user: { type: 'string', description: 'Логин пользователя (repos: чужие репозитории)' }
    },
    required: ['action']
  }
};

export interface GithubOut {
  summary: string;
}

const MAX_OUT = 6500;

function tr(s: unknown, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function normAction(a: string): string {
  const s = String(a ?? '').trim().toLowerCase();
  if (s === 'whoami' || s === 'profile' || s === 'user' || s === 'account') return 'me';
  if (s === 'list_repos' || s === 'repositories' || s === 'repos_list' || s === 'listrepos') return 'repos';
  if (s === 'repo_info' || s === 'repository') return 'repo';
  if (s === 'list_issues' || s === 'issues_list') return 'issues';
  if (s === 'get_issue' || s === 'issue_get') return 'issue';
  if (s === 'create_issue' || s === 'new_issue' || s === 'open_issue') return 'issue_create';
  if (s === 'comment' || s === 'comment_issue' || s === 'add_comment') return 'issue_comment';
  if (s === 'close_issue' || s === 'update_issue') return 'issue_update';
  if (s === 'list_pulls' || s === 'prs' || s === 'pull_requests') return 'pulls';
  if (s === 'get_pull' || s === 'pr' || s === 'pull_info') return 'pull';
  if (s === 'create_pr' || s === 'new_pr' || s === 'create_pull') return 'pr_create';
  if (s === 'pr_comment' || s === 'comment_pr') return 'pr_comment';
  if (s === 'log' || s === 'history') return 'commits';
  if (s === 'read_file' || s === 'get_file') return 'file';
  if (s === 'write_file' || s === 'put_file' || s === 'commit_file' || s === 'create_file') return 'file_put';
  if (s === 'find' || s === 'search_github') return 'search';
  if (s === 'notifs' || s === 'notifications_list') return 'notifications';
  return s;
}

function cleanRepo(raw: unknown): string {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  const fromUrl = s.match(/github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#]|$)/i);
  if (fromUrl) return fromUrl[1] + '/' + fromUrl[2];
  s = s.replace(/^github:/i, '').replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
  return s;
}

/** repo из аргументов: owner/name, ссылка или короткое имя (добавим логин владельца). */
async function resolveRepo(raw: unknown): Promise<string> {
  const r = cleanRepo(raw);
  if (!r) return '';
  if (r.includes('/')) return r;
  const login = await ghLogin();
  return login ? login + '/' + r : r;
}

function labelsOf(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  return String(raw ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function lim(v: unknown, def = 10): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(1, Math.min(30, Math.round(n))) : def;
}

function b64ToUtf8(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  try {
    return new TextDecoder().decode(bytes);
  } catch {
    return bin;
  }
}

function utf8ToB64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function cap(text: string): string {
  return text.length > MAX_OUT ? text.slice(0, MAX_OUT) + '\n…(обрезано)' : text;
}

function fail(res: { ok: boolean; status: number; error?: string; needSetup?: boolean }): GithubOut | null {
  if (res.needSetup) return { summary: GH_NEED_SETUP };
  if (!res.ok) return { summary: 'GitHub: ' + String(res.error ?? 'ошибка ' + res.status) };
  return null;
}

function arr(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
}

function dt(s: unknown): string {
  const t = Date.parse(String(s ?? ''));
  if (!Number.isFinite(t)) return '';
  return new Date(t).toISOString().slice(0, 10);
}

export async function runGithubAction(input: Record<string, unknown>): Promise<GithubOut> {
  const action = normAction(String(input.action ?? ''));
  try {
    if (action === 'me') {
      const r = await ghApi('/user');
      const f = fail(r);
      if (f) return f;
      const d = (r.data ?? {}) as Record<string, unknown>;
      return {
        summary:
          'GitHub: @' + String(d.login ?? '') + (d.name ? ' (' + String(d.name) + ')' : '') +
          ', репозиториев: ' + (Number(d.public_repos) || 0) + ' публичных' +
          (d.html_url ? ', профиль: ' + String(d.html_url) : '') + '.'
      };
    }
    if (action === 'repos' || action === 'repo') {
      if (action === 'repo') {
        const repo = await resolveRepo(input.repo);
        if (!repo || !repo.includes('/')) {
          return { summary: 'Укажи репозиторий repo: owner/name, ссылку или имя своего репозитория.' };
        }
        const r = await ghApi('/repos/' + repo);
        const f = fail(r);
        if (f) return f;
        const d = (r.data ?? {}) as Record<string, unknown>;
        return {
          summary:
            String(d.full_name ?? repo) + (d.private ? ' (приватный)' : ' (публичный)') + '\n' +
            (d.description ? tr(d.description, 300) + '\n' : '') +
            'Ветка по умолчанию: ' + String(d.default_branch ?? '—') +
            ' · ★ ' + (Number(d.stargazers_count) || 0) + ' · форков ' + (Number(d.forks_count) || 0) +
            ' · открытых issues ' + (Number(d.open_issues_count) || 0) +
            (d.language ? ' · язык ' + String(d.language) : '') + '\n' +
            'Обновлён: ' + dt(d.pushed_at ?? d.updated_at) + (d.html_url ? ' · ' + String(d.html_url) : '') +
            (d.permissions
              ? '\nПрава: ' +
                ((d.permissions as Record<string, unknown>).admin
                  ? 'админ'
                  : (d.permissions as Record<string, unknown>).push
                    ? 'запись (push)'
                    : 'только чтение')
              : '')
        };
      }
      const user = String(input.user ?? '').trim();
      const query = { sort: 'updated', per_page: lim(input.limit, 10) };
      const r = await ghApi(user ? '/users/' + encodeURIComponent(user) + '/repos' : '/user/repos', {
        query: user ? query : { ...query, affiliation: 'owner,collaborator,organization_member' }
      });
      const f = fail(r);
      if (f) return f;
      const list = arr(r.data);
      if (!list.length) return { summary: user ? 'У пользователя ' + user + ' нет доступных репозиториев.' : 'Репозиториев не видно.' };
      const lines = list.map((x) => {
        const stars = Number(x.stargazers_count) || 0;
        const desc = x.description ? ' — ' + tr(x.description, 80) : '';
        return '- ' + String(x.full_name ?? '?') + (x.private ? ' (приватный)' : '') + desc +
          (stars ? ' · ★ ' + stars : '') + (x.language ? ' · ' + String(x.language) : '') + ' · ' + dt(x.updated_at);
      });
      return { summary: cap((user ? 'Репозитории ' + user : 'Мои репозитории') + ' (' + list.length + '):\n' + lines.join('\n')) };
    }
    if (action === 'issues' || action === 'issue' || action === 'pulls' || action === 'pull') {
      const repo = await resolveRepo(input.repo);
      if (!repo || !repo.includes('/')) return { summary: 'Укажи репозиторий repo: owner/name.' };
      const num = Number(input.number);
      if (action === 'issue' || action === 'pull') {
        if (!num) return { summary: 'Укажи номер number.' };
        const isPr = action === 'pull';
        const r = await ghApi('/repos/' + repo + (isPr ? '/pulls/' : '/issues/') + num);
        const f = fail(r);
        if (f) return f;
        const d = (r.data ?? {}) as Record<string, unknown>;
        const user = (d.user ?? {}) as Record<string, unknown>;
        let out =
          (isPr ? 'PR #' : 'Issue #') + num + ' ' + String(d.title ?? '') + ' [' + String(d.state ?? '') + (d.draft ? ', черновик' : '') + ']\n' +
          'Автор: @' + String(user.login ?? '?') + ' · ' + dt(d.created_at) + (d.html_url ? ' · ' + String(d.html_url) : '');
        if (isPr) {
          const head = d.head as Record<string, unknown> | undefined;
          const base = d.base as Record<string, unknown> | undefined;
          out += '\nВетки: ' + String(head?.label ?? '?') + ' → ' + String(base?.ref ?? base?.label ?? '?') +
            (d.merged ? ' · слит' : d.mergeable === false ? ' · есть конфликты' : '');
          const fl = await ghApi('/repos/' + repo + '/pulls/' + num + '/files', { query: { per_page: 12 } });
          if (fl.ok) {
            const files = arr(fl.data).map((x) => '  ' + String(x.filename ?? '') + ' (+' + (Number(x.additions) || 0) + ' −' + (Number(x.deletions) || 0) + ')');
            if (files.length) out += '\nФайлы (' + arr(fl.data).length + '):\n' + files.join('\n');
          }
        }
        if (Array.isArray(d.labels)) out += '\nМетки: ' + (d.labels as Record<string, unknown>[]).map((l) => String(l.name ?? '')).join(', ');
        if (d.body) out += '\n\n' + tr(d.body, isPr ? 1800 : 2000);
        if (!isPr) {
          const cl = await ghApi('/repos/' + repo + '/issues/' + num + '/comments', { query: { per_page: 8 } });
          if (cl.ok) {
            const comments = arr(cl.data);
            if (comments.length) {
              out += '\n\nКомментарии (' + comments.length + '):\n' + comments.map((c) => {
                const cu = (c.user ?? {}) as Record<string, unknown>;
                return '@' + String(cu.login ?? '?') + ' (' + dt(c.created_at) + '): ' + tr(c.body, 400);
              }).join('\n');
            }
          }
        }
        return { summary: cap(out) };
      }
      const isPr = action === 'pulls';
      const state = ['open', 'closed', 'all'].includes(String(input.state ?? '')) ? String(input.state) : 'open';
      const r = await ghApi('/repos/' + repo + (isPr ? '/pulls' : '/issues'), {
        query: { state, per_page: lim(input.limit, 12), sort: 'updated', direction: 'desc' }
      });
      const f = fail(r);
      if (f) return f;
      let list = arr(r.data);
      if (!isPr) list = list.filter((x) => !x.pull_request);
      if (!list.length) return { summary: (isPr ? 'Pull request' : 'Issues') + ' (' + state + ') в ' + repo + ' не найдены.' };
      const lines = list.map((x) => {
        const user = (x.user ?? {}) as Record<string, unknown>;
        const labels = Array.isArray(x.labels) ? (x.labels as Record<string, unknown>[]).map((l) => String(l.name ?? '')).filter(Boolean) : [];
        return '- #' + String(x.number ?? '?') + ' [' + String(x.state ?? '') + '] ' + tr(x.title, 110) +
          ' — @' + String(user.login ?? '?') + (x.comments ? ' · 💬' + String(x.comments) : '') +
          (labels.length ? ' · ' + labels.join(', ') : '') + ' · ' + dt(x.updated_at ?? x.created_at);
      });
      return { summary: cap((isPr ? 'Pull request' : 'Issues') + ' ' + repo + ' (' + state + ', ' + list.length + '):\n' + lines.join('\n')) };
    }
    if (action === 'issue_create' || action === 'issue_comment' || action === 'issue_update' || action === 'pr_create' || action === 'pr_comment') {
      const repo = await resolveRepo(input.repo);
      if (!repo || !repo.includes('/')) return { summary: 'Укажи репозиторий repo: owner/name.' };
      if (action === 'issue_create') {
        const title = String(input.title ?? '').trim();
        if (!title) return { summary: 'Укажи title — заголовок issue.' };
        const labels = labelsOf(input.labels);
        const r = await ghApi('/repos/' + repo + '/issues', {
          method: 'POST',
          body: { title, ...(input.body ? { body: String(input.body) } : {}), ...(labels.length ? { labels } : {}) }
        });
        const f = fail(r);
        if (f) return f;
        const d = (r.data ?? {}) as Record<string, unknown>;
        return { summary: 'Issue #' + String(d.number ?? '?') + ' создан в ' + repo + ': ' + String(d.title ?? title) + (d.html_url ? '\n' + String(d.html_url) : '') };
      }
      if (action === 'pr_create') {
        const title = String(input.title ?? '').trim();
        const head = String(input.head ?? '').trim();
        if (!title || !head) return { summary: 'Для pull request нужны title, head (ветка с изменениями) и repo.' };
        let base = String(input.base ?? '').trim();
        if (!base) {
          const ri = await ghApi('/repos/' + repo);
          base = ri.ok && ri.data && typeof ri.data === 'object' ? String((ri.data as Record<string, unknown>).default_branch ?? 'main') : 'main';
        }
        const r = await ghApi('/repos/' + repo + '/pulls', {
          method: 'POST',
          body: { title, head, base, ...(input.body ? { body: String(input.body) } : {}), ...(input.draft ? { draft: true } : {}) }
        });
        const f = fail(r);
        if (f) return f;
        const d = (r.data ?? {}) as Record<string, unknown>;
        return { summary: 'Pull request #' + String(d.number ?? '?') + ' создан: ' + String(d.title ?? title) + ' (' + head + ' → ' + base + ')' + (d.html_url ? '\n' + String(d.html_url) : '') };
      }
      if (action === 'issue_update') {
        const num = Number(input.number);
        if (!num) return { summary: 'Укажи номер issue (number).' };
        const body: Record<string, unknown> = {};
        if (['open', 'closed'].includes(String(input.state ?? ''))) body.state = String(input.state);
        if (input.title) body.title = String(input.title);
        const labels = labelsOf(input.labels);
        if (labels.length) body.labels = labels;
        if (!Object.keys(body).length) return { summary: 'Нечего менять: укажи state (open/closed), title или labels.' };
        const r = await ghApi('/repos/' + repo + '/issues/' + num, { method: 'PATCH', body });
        const f = fail(r);
        if (f) return f;
        const d = (r.data ?? {}) as Record<string, unknown>;
        return { summary: 'Issue #' + num + ' обновлён: ' + String(d.state ?? '') + (d.title ? ' — ' + String(d.title) : '') };
      }
      // комментарий к issue или PR — один и тот же маршрут комментариев
      const num = Number(input.number);
      const body = String(input.body ?? input.text ?? '').trim();
      if (!num || !body) return { summary: 'Нужны number и body — текст комментария.' };
      const r = await ghApi('/repos/' + repo + '/issues/' + num + '/comments', { method: 'POST', body: { body } });
      const f = fail(r);
      if (f) return f;
      const d = (r.data ?? {}) as Record<string, unknown>;
      return { summary: 'Комментарий добавлен к #' + num + ' в ' + repo + (d.html_url ? ': ' + String(d.html_url) : '') };
    }
    if (action === 'commits') {
      const repo = await resolveRepo(input.repo);
      if (!repo || !repo.includes('/')) return { summary: 'Укажи репозиторий repo: owner/name.' };
      const query: Record<string, unknown> = { per_page: lim(input.limit, 10) };
      if (input.branch) query.sha = String(input.branch);
      const r = await ghApi('/repos/' + repo + '/commits', { query });
      const f = fail(r);
      if (f) return f;
      const list = arr(r.data);
      if (!list.length) return { summary: 'Коммитов не видно в ' + repo + '.' };
      const lines = list.map((c) => {
        const commit = (c.commit ?? {}) as Record<string, unknown>;
        const author = (commit.author ?? {}) as Record<string, unknown>;
        const msg = String(commit.message ?? '').split('\n')[0];
        return '- ' + String(c.sha ?? '').slice(0, 7) + ' ' + tr(msg, 110) + ' — ' + String(author.name ?? '?') + ' · ' + dt(author.date);
      });
      return { summary: cap('Коммиты ' + repo + ' (' + list.length + '):\n' + lines.join('\n')) };
    }
    if (action === 'file' || action === 'file_put') {
      const repo = await resolveRepo(input.repo);
      const path = String(input.path ?? '').trim().replace(/^\/+/, '');
      if (!repo || !repo.includes('/')) return { summary: 'Укажи репозиторий repo: owner/name.' };
      if (!path) return { summary: action === 'file' ? 'Укажи path — путь к файлу.' : 'Укажи path, content и message для коммита.' };
      if (action === 'file') {
        const ref = String(input.ref ?? input.branch ?? '').trim();
        const r = await ghApi('/repos/' + repo + '/contents/' + path.split('/').map(encodeURIComponent).join('/'), {
          query: ref ? { ref } : {}
        });
        const f = fail(r);
        if (f) return f;
        if (Array.isArray(r.data)) {
          const list = arr(r.data);
          return {
            summary: 'Папка ' + path + ' в ' + repo + ' (' + list.length + '):\n' +
              list.slice(0, 40).map((x) => '- ' + String(x.name ?? '') + (x.type === 'dir' ? '/' : '')).join('\n')
          };
        }
        const d = (r.data ?? {}) as Record<string, unknown>;
        const raw = String(d.content ?? '');
        const text = raw ? b64ToUtf8(raw) : '';
        const shown = tr(text, 6000);
        return {
          summary: cap(
            'Файл ' + path + ' в ' + repo + (ref ? ' (' + ref + ')' : '') + ' · ' + (Number(d.size) || text.length) + ' б' +
            (d.sha ? ' · sha ' + String(d.sha).slice(0, 7) : '') +
            (d.html_url ? '\n' + String(d.html_url) : '') + '\n\n' + (text ? shown : '(пусто)')
          )
        };
      }
      // file_put: создать или обновить файл коммитом
      const content = String(input.content ?? '');
      const message = String(input.message ?? '').trim() || 'Обновить ' + path;
      const branch = String(input.branch ?? '').trim();
      const apiPath = '/repos/' + repo + '/contents/' + path.split('/').map(encodeURIComponent).join('/');
      let sha = '';
      const cur = await ghApi(apiPath, { query: branch ? { ref: branch } : {} });
      if (cur.ok && cur.data && typeof cur.data === 'object' && !Array.isArray(cur.data)) {
        sha = String((cur.data as Record<string, unknown>).sha ?? '');
      } else if (cur.status && cur.status !== 404) {
        const f = fail(cur);
        if (f) return f;
      }
      const r = await ghApi(apiPath, {
        method: 'PUT',
        body: {
          message,
          content: utf8ToB64(content),
          ...(sha ? { sha } : {}),
          ...(branch ? { branch } : {})
        }
      });
      const f = fail(r);
      if (f) return f;
      const d = (r.data ?? {}) as Record<string, unknown>;
      const commit = (d.commit ?? {}) as Record<string, unknown>;
      return {
        summary:
          (sha ? 'Файл обновлён' : 'Файл создан') + ': ' + path + ' в ' + repo + (branch ? ' (' + branch + ')' : '') +
          ' · коммит ' + String(commit.sha ?? '').slice(0, 7) + (d.content && (d.content as Record<string, unknown>).html_url ? '\n' + String((d.content as Record<string, unknown>).html_url) : '')
      };
    }
    if (action === 'search') {
      const q = String(input.q ?? input.query ?? '').trim();
      if (!q) return { summary: 'Укажи q — поисковый запрос (можно с операторами GitHub: repo:owner/name, is:issue, label:bug, user:login).' };
      const type = String(input.type ?? 'repos').toLowerCase();
      const kind = ['repos', 'issues', 'code', 'users'].includes(type) ? type : 'repos';
      const path = kind === 'repos' ? '/search/repositories' : kind === 'issues' ? '/search/issues' : kind === 'code' ? '/search/code' : '/search/users';
      const query: Record<string, unknown> = { q, per_page: lim(input.limit, 10) };
      const r = await ghApi(path, { query });
      const f = fail(r);
      if (f) return f;
      const d = (r.data ?? {}) as Record<string, unknown>;
      const items = arr(d.items);
      if (!items.length) return { summary: 'По запросу «' + q + '» на GitHub ничего не нашлось.' };
      const total = Number(d.total_count) || items.length;
      let lines: string[] = [];
      if (kind === 'repos') {
        lines = items.map((x) => '- ' + String(x.full_name ?? '?') + (x.description ? ' — ' + tr(x.description, 80) : '') + ' · ★ ' + (Number(x.stargazers_count) || 0) + (x.language ? ' · ' + String(x.language) : ''));
      } else if (kind === 'issues') {
        lines = items.map((x) => {
          const repoUrl = String(x.repository_url ?? '');
          const rp = repoUrl.replace(/^.*\/repos\//, '');
          return '- #' + String(x.number ?? '?') + ' [' + String(x.state ?? '') + '] ' + tr(x.title, 100) + ' — ' + rp;
        });
      } else if (kind === 'code') {
        lines = items.map((x) => {
          const rep = (x.repository ?? {}) as Record<string, unknown>;
          return '- ' + String(rep.full_name ?? '?') + ': ' + String(x.path ?? '');
        });
      } else {
        lines = items.map((x) => '- @' + String(x.login ?? '?') + (x.html_url ? ' · ' + String(x.html_url) : ''));
      }
      return { summary: cap('Поиск GitHub (' + kind + ') «' + q + '»: найдено ' + total + '\n' + lines.join('\n')) };
    }
    if (action === 'notifications') {
      const r = await ghApi('/notifications', { query: { all: 'false', per_page: lim(input.limit, 10) } });
      const f = fail(r);
      if (f) return f;
      const list = arr(r.data);
      if (!list.length) return { summary: 'Непрочитанных уведомлений GitHub нет.' };
      const lines = list.map((n) => {
        const rep = (n.repository ?? {}) as Record<string, unknown>;
        const subj = (n.subject ?? {}) as Record<string, unknown>;
        return '- [' + String(n.reason ?? '') + '] ' + String(rep.full_name ?? '?') + ': ' + tr(subj.title, 100) + ' (' + String(subj.type ?? '') + ') · ' + dt(n.updated_at);
      });
      return { summary: cap('Уведомления GitHub (' + list.length + '):\n' + lines.join('\n')) };
    }
    return {
      summary:
        'Неизвестное действие github: ' + action +
        '. Доступно: me, repos, repo, issues, issue, issue_create, issue_comment, issue_update, pulls, pull, pr_create, pr_comment, commits, file, file_put, search, notifications.'
    };
  } catch (e) {
    return { summary: 'GitHub: ' + String((e as Error)?.message ?? e).slice(0, 300) };
  }
}
