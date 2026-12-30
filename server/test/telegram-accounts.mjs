/**
 * Проверка Telegram-аккаунтов без настоящего Telegram (PANEL_TELEGRAM_FAKE=1):
 * вход, несколько аккаунтов, выбор основного, действия агента по каждому.
 *
 * Запуск: cd server && npm run test:telegram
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

// 9. входящие сообщения и уведомления
process.env.PANEL_TELEGRAM_FAKE = '1';
let poll = await tg.pollTelegramInbox(undefined, 0);
ok('первый опрос без after — только запоминает позицию', poll.ok && poll.events.length === 0, poll);
ok('по умолчанию уведомления и автоответ включены', poll.notify === true && poll.autoReply === true, poll);
const baseCursor = poll.cursor;

a = await tg.runTelegramAction({ action: 'test_incoming', text: 'Привет от Анны', chat: '777' });
ok('test_incoming кладёт входящее в очередь', a.ok && a.queued >= 1, a);

poll = await tg.pollTelegramInbox(baseCursor, 0);
ok('опрос отдаёт входящее после курсора', poll.events.length === 1 && poll.events[0].text === 'Привет от Анны' && poll.events[0].chatTitle === 'Анна', poll.events);
ok('курсор сдвинулся', poll.cursor > baseCursor, poll.cursor);
poll = await tg.pollTelegramInbox(poll.cursor, 0);
ok('то же сообщение не приходит повторно', poll.events.length === 0, poll.events);

const dup = await tg.runTelegramAction({ action: 'test_incoming', text: 'Привет от Анны', chat: '777', messageId: a.messageId });
const afterDup = await tg.pollTelegramInbox(baseCursor, 0);
ok('дубль по тому же id не добавляется', dup.ok && afterDup.events.filter((e) => e.messageId === a.messageId).length === 1, afterDup.events);

// Запоминание виденных входящих переживает перезапуск сервера: свежий модуль
// с тем же каталогом данных не должен снова отдать уже обработанное сообщение.
await new Promise((r2) => setTimeout(r2, 450));
const tgRestart = await import(new URL('../src/telegram.ts?restart=1', import.meta.url).href);
const again = await tgRestart.runTelegramAction({ action: 'test_incoming', text: 'Привет от Анны', chat: '777', messageId: a.messageId });
const afterRestart = await tgRestart.pollTelegramInbox(0, 0);
ok('после перезапуска уже виденное входящее не отдаётся снова', again.ok && !afterRestart.events.some((e) => e.messageId === a.messageId), afterRestart.events);

const chan = await tg.runTelegramAction({ action: 'test_incoming', text: 'Новость канала', chat: '-100123', chatType: 'channel', from: 'Канал', title: 'Новости' });
const afterChan = await tg.pollTelegramInbox(baseCursor, 0);
ok('сообщения каналов не попадают в уведомления', chan.ok && !afterChan.events.some((e) => e.chatId === '-100123'), afterChan.events);

// long-poll просыпается от нового сообщения
let lateCursor = afterChan.cursor;
const waiting = tg.pollTelegramInbox(lateCursor, 3000);
setTimeout(() => void tg.runTelegramAction({ action: 'test_incoming', text: 'Ответь пожалуйста', chat: '888', messageId: 999111 }), 60);
const woken = await waiting;
ok('long-poll дождался нового входящего', woken.events.length === 1 && woken.events[0].text === 'Ответь пожалуйста', woken.events);

// действие агента inbox
a = await tg.runTelegramAction({ action: 'inbox', since: 0, limit: 50 });
ok('действие inbox отдаёт список', a.ok && a.events.length >= 2 && typeof a.cursor === 'number', a);

// выключение уведомлений
st = tg.setTelegramWatch({ notify: false, autoReply: false });
ok('notify=false сохраняется в статусе', st.notify === false, st);
await tg.runTelegramAction({ action: 'test_incoming', text: 'Тишина', chat: '999', messageId: 555111 });
let muted = await tg.pollTelegramInbox(woken.cursor, 0);
ok('при выключенных уведомлениях новые не копятся', !muted.events.some((e) => e.messageId === 555111) && muted.notify === false, muted);
st = tg.setTelegramWatch({ notify: true });
ok('уведомления снова включены', st.notify === true, st);

// автоответ
st = tg.setTelegramWatch({ autoReply: true });
ok('autoReply включается', st.autoReply === true, st);
await tg.runTelegramAction({ action: 'test_incoming', text: 'Нужен автоответ', chat: '1000', messageId: 555222 });
muted = await tg.pollTelegramInbox(woken.cursor, 0);
ok('при включённом автоответе входящие снова приходят', muted.events.some((e) => e.messageId === 555222) && muted.autoReply === true, muted);
st = tg.setTelegramWatch({ autoReply: false });
ok('autoReply выключается', st.autoReply === false, st);

// смена курса после перезапуска сервера (курсор больше текущего)
poll = await tg.pollTelegramInbox(999999, 0);
ok('после перезапуска (курсор больше текущего) отдаёт то, что есть', poll.ok && poll.events.length > 0, poll);

console.log(results.join('\n'));
const bad = results.filter((x) => x.startsWith('✗')).length;
console.log('\n' + (bad ? 'ПРОВАЛЕНО: ' + bad : 'ВСЕ ПРОВЕРКИ ПРОШЛИ') + ' (' + results.length + ')');
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  /* временная папка не удалилась — не страшно */
}
process.exit(bad ? 1 : 0);
