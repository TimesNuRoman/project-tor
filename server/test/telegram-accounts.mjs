/**
 * Проверка Telegram-аккаунтов без настоящего Telegram (PANEL_TELEGRAM_FAKE=1):
 * вход, несколько аккаунтов, выбор основного, действия агента по каждому.
 *
 * Запуск: npm run test:telegram -w @panel/server
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'panel-tg-'));
process.env.PANEL_TELEGRAM_FAKE = '1';
process.env.PANEL_DATA_DIR = dir;

const tg = await import(new URL('../src/telegram.ts', import.meta.url).href);

const API_ID = 12345;
const API_HASH = '0123456789abcdef0123456789abcdef';
const results = [];
function ok(name, cond, extra) {
  results.push((cond ? '✓ ' : '✗ ') + name + (cond ? '' : ' — ' + JSON.stringify(extra)));
}

// 1. вход первого аккаунта
let r = await tg.loginStart(API_ID, API_HASH, '+375291112233', 'Личный');
ok('loginStart #1', r.ok, r);
let c = await tg.loginCode('12345', r.accountId);
ok('loginCode → needPassword', c.needPassword === true, c);
let p = await tg.loginPassword('secret2fa', r.accountId);
ok('loginPassword #1', p.ok, p);

let st = tg.telegramStatus();
ok('один аккаунт после входа', st.accounts.length === 1, st.accounts);
ok('подпись сохранена', st.accounts[0].label === 'Личный', st.accounts[0]);
ok('аккаунт основной', st.accounts[0].isDefault === true, st.accounts[0]);
ok('конфиг отвечает за старый API', st.configured === true && !!st.me, st);

// 2. вход второго аккаунта
r = await tg.loginStart(API_ID, API_HASH, '+375297778899', 'Рабочий');
ok('loginStart #2', r.ok, r);
const acc2 = r.accountId;
ok('второй аккаунт получил свой id', acc2 && acc2 !== st.accounts[0].id, { acc2, first: st.accounts[0].id });
c = await tg.loginCode('12345', acc2);
p = await tg.loginPassword('secret2fa', acc2);
ok('loginPassword #2', p.ok, p);

st = tg.telegramStatus();
ok('два аккаунта', st.accounts.length === 2, st.accounts.map((a) => a.id));
ok('основной не сменился сам', st.accounts.find((a) => a.isDefault).label === 'Личный', st.accounts.map((a) => [a.label, a.isDefault]));
ok('у аккаунтов разные сессии', st.accounts[0].hasSession && st.accounts[1].hasSession);
ok('телефоны замаскированы', !JSON.stringify(st).includes('375291112233'), st);

// 3. поиск аккаунта
const cfg = tg.loadConfig();
ok('findAccount по подписи', tg.findAccount(cfg, 'Рабочий')?.id === acc2, tg.findAccount(cfg, 'Рабочий'));
ok('findAccount по id', tg.findAccount(cfg, acc2)?.id === acc2);
ok('findAccount по телефону', tg.findAccount(cfg, '+375297778899')?.id === acc2);
ok('findAccount по @username', tg.findAccount(cfg, '@owner')?.id === st.defaultId, tg.findAccount(cfg, '@owner'));
ok('findAccount без ссылки → основной', tg.findAccount(cfg, '')?.id === st.defaultId);
ok('findAccount мусор → null', tg.findAccount(cfg, 'нет-такого') === null);

// 4. действия по выбранному аккаунту
let a = await tg.runTelegramAction({ action: 'accounts' });
ok('run accounts', a.ok && a.accounts.length === 2, a);

a = await tg.runTelegramAction({ action: 'chats', limit: 5 });
ok('chats по основному', a.ok && a.account.id === st.defaultId && a.chats.length > 0, a);

a = await tg.runTelegramAction({ action: 'chats', account: 'Рабочий', limit: 5 });
ok('chats по подписи', a.ok && a.account.id === acc2, a);

a = await tg.runTelegramAction({ action: 'chats', account: 'Нет такого' });
ok('несуществующий аккаунт — понятная ошибка', a.ok === false && /не найден/i.test(a.error) && /Рабочий/.test(a.error), a);

a = await tg.runTelegramAction({ action: 'send', chat: 'Анна', text: 'Проверка мультиаккаунта', account: acc2 });
ok('send через второй аккаунт', a.ok && a.account.id === acc2 && a.message && a.message.id, a);

a = await tg.runTelegramAction({ action: 'read', chat: 'Анна', limit: 3 });
ok('read по основному', a.ok && a.account.id === st.defaultId && a.messages.length > 0, a);

// 5. переименование и основной
st = tg.renameAccount(acc2, 'Работа');
ok('renameAccount', st.accounts.find((x) => x.id === acc2).label === 'Работа', st.accounts.map((x) => x.label));
st = tg.setDefaultAccount('Работа');
ok('setDefaultAccount по подписи', st.defaultId === acc2 && st.me.username === 'alt_user', st.defaultId);
a = await tg.runTelegramAction({ action: 'chats', limit: 3 });
ok('без account теперь берётся новый основной', a.ok && a.account.id === acc2, a);

// 6. выход только из одного
st = await tg.resetTelegram('Работа');
ok('reset одного аккаунта', st.accounts.length === 1 && st.accounts[0].id !== acc2, st.accounts.map((x) => x.id));
ok('основной переехал на оставшийся', st.defaultId === st.accounts[0].id, st.defaultId);
a = await tg.runTelegramAction({ action: 'accounts' });
ok('accounts после выхода', a.ok && a.accounts.length === 1, a);

// 7. полный выход
st = await tg.resetTelegram();
ok('reset всех', st.accounts.length === 0 && st.configured === false, st);

// 8. старый одиночный формат файла
const fs = await import('node:fs');
const path = dir + '/telegram.json';
fs.writeFileSync(
  path,
  JSON.stringify({
    apiId: API_ID,
    apiHash: API_HASH,
    phone: '+375291112233',
    session: 'fake-session-owner:+375291112233',
    me: { id: '42', username: 'owner', firstName: 'Иван', lastName: 'Петров', phone: '+375291112233' }
  })
);
st = tg.telegramStatus();
ok('старый формат → один аккаунт default', st.accounts.length === 1 && st.accounts[0].id === 'default' && st.configured, st.accounts);
a = await tg.runTelegramAction({ action: 'chats', limit: 2 });
ok('старый формат работает в действиях', a.ok && a.chats.length > 0, a);

console.log(results.join('\n'));
const bad = results.filter((x) => x.startsWith('✗')).length;
console.log('\n' + (bad ? 'ПРОВАЛЕНО: ' + bad : 'ВСЕ ПРОВЕРКИ ПРОШЛИ') + ' (' + results.length + ')');
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  /* временная папка не удалилась — не страшно */
}
process.exit(bad ? 1 : 0);
