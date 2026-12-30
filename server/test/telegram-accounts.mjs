/**
 * Проверка Telegram-аккаунтов без настоящего Telegram (PANEL_TELEGRAM_FAKE=1):
 * вход, несколько аккаунтов, выбор основного, действия агента по каждому.
 *
 * Запуск: cd server && npm run test:telegram
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'panel-tg-'));
process.env.PANEL_TELEGRAM_FAKE = '1';
process.env.PANEL_DATA_DIR = dir;

const tg = await import(new URL('../src/telegram.ts', import.meta.url).href);

function existsSyncSafe(p) {
  try {
    return !!p && readFileSync(p).length > 0;
  } catch {
    return false;
  }
}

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

// 9b. Отправка фото и файлов вложениями (вместо computer use)
const imgPath = join(dir, 'photo_test.jpg');
writeFileSync(imgPath, Buffer.from('fake-jpeg-image-bytes-1234567890'));
const docPath = join(dir, 'doc_test.txt');
writeFileSync(docPath, Buffer.from('text file'));
a = await tg.runTelegramAction({ action: 'send_photo', chat: '1', path: imgPath, caption: 'Вот фото' });
ok('send_photo отправляет фото с подписью', a.ok === true && a.kind === 'photo' && a.message?.media === 'photo' && a.message?.text === 'Вот фото', a);
const dlPhoto = await tg.runTelegramAction({ action: 'download', chat: '1', id: a.message?.id });
ok('отправленное фото скачивается из чата', dlPhoto.ok === true && dlPhoto.mime === 'image/jpeg' && existsSyncSafe(String(dlPhoto.path)), dlPhoto);
a = await tg.runTelegramAction({ action: 'send_file', chat: '1', path: docPath, caption: 'Документ' });
ok('send_file отправляет файл документом', a.ok === true && a.kind === 'document' && a.message?.media === 'document' && a.message?.text === 'Документ', a);
a = await tg.runTelegramAction({ action: 'send_photo', chat: '1', path: join(dir, 'no_such_photo.jpg') });
ok('send_photo понятно сообщает, что файла нет', a.ok === false && /не найден/i.test(String(a.error ?? '')), a);
a = await tg.runTelegramAction({ action: 'send_photo', chat: '1', path: docPath });
ok('send_photo не отправляет не-картинку как фото', a.ok === false && /изображени/i.test(String(a.error ?? '')), a);

// 10. Telegram-боты: создание, подключение по токену и управление через Bot API
a = await tg.runTelegramAction({ action: 'bot_create', name: 'Помощник', username: 'bad_name' });
ok('bot_create не принимает username без окончания bot', a.ok === false && /оканчивается|заканчивается/i.test(String(a.error ?? '')), a);
a = await tg.runTelegramAction({ action: 'bot_create', name: 'Помощник', username: 'script_helper_bot' });
ok('bot_create создаёт бота через @BotFather и сохраняет', a.ok === true && a.bot?.username === 'script_helper_bot' && !JSON.stringify(a).includes('AAFakeBot_'), a);

a = await tg.runTelegramAction({ action: 'bots' });
ok('bots показывает подключённого бота без полного токена', a.ok === true && a.bots.some((b) => b.username === 'script_helper_bot') && /…/.test(String(a.bots[0]?.tokenHint ?? '')), a);

a = await tg.runTelegramAction({ action: 'bot_add', token: '123:bad' });
ok('bot_add отклоняет некорректный токен', a.ok === false && /не похож/i.test(String(a.error ?? '')), a);
a = await tg.runTelegramAction({ action: 'bot_add', token: ['123456789', 'AAFakeSecondHelperBot_' + 'xxxxxxxxxxxx'].join(':') });
ok('bot_add подключает готового бота по токену', a.ok === true && !!a.bot?.id && !JSON.stringify(a).includes('AAFakeSecondHelperBot'), a);

a = await tg.runTelegramAction({ action: 'bot_set', bot: '@script_helper_bot', name: 'Бот-помощник', description: 'Отвечает на вопросы', shortDescription: 'Коротко о боте' });
ok('bot_set меняет имя и описания', a.ok === true && Array.isArray(a.updated) && a.updated.length === 3, a);
a = await tg.runTelegramAction({ action: 'bot_commands', bot: '@script_helper_bot', commands: 'start — Запуск бота\nhelp — Помощь' });
ok('bot_commands задаёт команды', a.ok === true && a.updated === true && a.commands.length === 2 && a.commands[0].command === 'start', a);
a = await tg.runTelegramAction({ action: 'bot_commands', bot: '@script_helper_bot' });
ok('bot_commands показывает команды', a.ok === true && a.updated === false && a.commands.length === 2, a);
a = await tg.runTelegramAction({ action: 'bot_webhook', bot: '@script_helper_bot', webhook: 'https://example.com/hook' });
ok('bot_webhook устанавливает webhook', a.ok === true && a.webhook?.url === 'https://example.com/hook', a);
a = await tg.runTelegramAction({ action: 'bot_webhook', bot: '@script_helper_bot', webhook: '-' });
ok('bot_webhook удаляет webhook', a.ok === true && !a.webhook?.url && a.updated === true, a);
a = await tg.runTelegramAction({ action: 'bot_send', bot: '@script_helper_bot', chat: '1', text: 'Привет от бота' });
ok('bot_send отправляет сообщение от имени бота', a.ok === true && a.message?.id > 0 && a.message.text === 'Привет от бота', a);
a = await tg.runTelegramAction({ action: 'bot_info', bot: '@script_helper_bot' });
ok('bot_info отдаёт профиль, команды и webhook', a.ok === true && a.profile?.name === 'Бот-помощник' && a.commands.length === 2 && a.webhook?.url === '', a);
a = await tg.runTelegramAction({ action: 'bot_updates', bot: '@script_helper_bot' });
ok('bot_updates возвращает обновления', a.ok === true && Array.isArray(a.updates), a);
a = await tg.runTelegramAction({ action: 'test_bot_incoming', bot: '@script_helper_bot', chat: '1', from: 'Анна', username: 'anna_k', text: 'Привет, бот!', messageId: 555 });
ok('test_bot_incoming кладёт сообщение боту', a.ok === true && a.updateId > 0, a);
await tg.pollTelegramBotsNow();
a = await tg.runTelegramAction({ action: 'inbox', limit: 20 });
let botEv = a.events.filter((e) => e.botUsername === 'script_helper_bot' && e.text === 'Привет, бот!');
ok('сообщение боту приходит во входящие с пометкой бота', botEv.length === 1 && botEv[0].chatId === '1' && botEv[0].from === 'Анна', a.events);
await tg.pollTelegramBotsNow();
a = await tg.runTelegramAction({ action: 'inbox', limit: 20 });
botEv = a.events.filter((e) => e.botUsername === 'script_helper_bot' && e.text === 'Привет, бот!');
ok('повторный опрос не дублирует сообщение боту', botEv.length === 1, a.events);
a = await tg.runTelegramAction({ action: 'bot_updates', bot: '@script_helper_bot' });
ok('bot_updates показывает сообщение, написанное боту', a.ok === true && a.updates.some((u) => u.message?.text === 'Привет, бот!'), a);
a = await tg.runTelegramAction({ action: 'bot_send', bot: '@script_helper_bot', chat: '1', text: 'Привет! Я бот.', replyTo: 555 });
ok('bot_send отвечает на конкретное сообщение (replyTo)', a.ok === true && a.message?.replyTo === 555, a);
a = await tg.runTelegramAction({ action: 'bot_commands', bot: '@script_helper_bot', clear: true });
ok('bot_commands очищает команды', a.ok === true && a.commands.length === 0 && a.updated === true, a);
a = await tg.runTelegramAction({ action: 'bot_remove', bot: '@script_helper_bot' });
ok('bot_remove отключает бота', a.ok === true && a.removed?.username === 'script_helper_bot', a);
a = await tg.runTelegramAction({ action: 'bot_info', bot: '@script_helper_bot' });
ok('после удаления бот не находится', a.ok === false && /не найден/i.test(String(a.error ?? '')), a);

console.log(results.join('\n'));
const bad = results.filter((x) => x.startsWith('✗')).length;
console.log('\n' + (bad ? 'ПРОВАЛЕНО: ' + bad : 'ВСЕ ПРОВЕРКИ ПРОШЛИ') + ' (' + results.length + ')');
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  /* временная папка не удалилась — не страшно */
}
process.exit(bad ? 1 : 0);
