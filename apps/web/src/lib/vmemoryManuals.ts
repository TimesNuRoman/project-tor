/**
 * Мануалы vMemory: подробные инструкции по инструментам и правилам Project Tor.
 * Ядро системного промпта короткое; агент достаёт нужный мануал через
 * vmemory search query=… scope=manuals (или читает все разом: action=search query=инструкция scope=manuals).
 */
export interface VmManual {
  id: string;
  title: string;
  tags: string[];
  text: string;
}

export const VM_MANUALS: VmManual[] = [
  {
    id: 'manual-console',
    title: 'Компьютер и консоль (computer, replay)',
    tags: ['консоль', 'компьютер', 'терминал', 'windows', 'cmd', 'powershell', 'экран', 'клик', 'реплей'],
    text:
      'computer — компьютер пользователя: screen (снимок экрана), click/type/key/scroll (мышь и клавиатура), launch (запуск программ: «хром», «телеграм», «калькулятор», «ютуб», путь или ссылка), apps (поиск установленных программ), windows (окна), exec (команда в терминале; по умолчанию домашняя папка, другую укажи в cwd). Долгую команду (бот, сервер, watch, сборка — дольше ~20–30 с) не держи в exec, а запускай в фоне: exec с background:true (или action bg) сразу вернёт id процесса, он работает сам; логи — procs/proc_logs (id, lines), остановить — proc_stop (id). ' +
      'Windows: cmd/PowerShell, пути через двойные кавычки. Для нескольких действий подряд — batch (steps: launch, wait, click, type, key, exec, screenshot). ' +
      'Вывод computer exec до ~24 000 знаков приходит целиком; длиннее — выжимка (начало, ошибки, конец) и полный лог в .panel/logs/ проекта, который читается куском: dev read path=… offset=строка limit=строк. ' +
      'Повторяющиеся задачи («каждое утро открыть почту…») сохраняй реплеем replay save (name, goal, steps) и запускай replay run; после run сверь снимок с целью. ' +
      'Windows, кириллица и многострочный текст в аргументах (gh pr create --title/--body, issue, коммит): простую команду exec выполнит через PowerShell без искажений; если вместе с таким текстом есть операторы cmd (|, &&, >, %) — передавай текст файлом (gh pr create --body-file body.md, gh api -F body=@body.md), иначе cmd исказит кодировку и обрежет по первой строке.'
  },
  {
    id: 'manual-dev',
    title: 'Среда разработки и файлы проекта (dev, sandbox)',
    tags: ['dev', 'файлы', 'код', 'терминал', 'тесты', 'git', 'проект', 'sandbox', 'песочница'],
    text:
      'dev — папка проекта на сервере: files (список), find/glob (pattern — маска файлов: *.tsx, src/**/*.ts, component), read (path, offset, limit, numbers:true — с номерами строк), write, replace (old/new/all или edits:[{old,new,all?},…] — пачка замен в файле за один вызов, атомарно), mkdir, delete, move, search (query, regex?, path?, glob? — фильтр файлов, caseSensitive?, context? — строки до/после), refs, def, map, lint, typecheck (tsc --noEmit; tsconfig? — путь к конфигу), history, undo, redo, rollback, preview, exec (команда в папке проекта, timeoutMs до 120000), test (набор тестов, script? — имя скрипта), git (op: status|add|diff|log (limit, path)|show (rev)|commit (message, stage:false — без add -A)|branches|checkout (branch, create)|reset (rev)|push (branch?)|pull (rebase?)|fetch|stash (sub: save|pop|apply|drop|list, message)|clone|init), proc (op: start — долгий процесс в фоне: cmd; list; logs (id, lines); stop (id); restart (id?, cmd?)), secrets / secret_set (name, value) / secret_del (name) — переменные окружения проекта для команд, без записи в файлы; reload. Правки файлов меняют макет, а правка макета — файлы; результат проверяй lint/typecheck/preview/exec/test. Действие where — где именно папка. ' +
      'sandbox — настоящий контейнер Docker/Podman (если установлен и запущен; иначе честный откат в папку на сервере): отдельная ФС, лимиты памяти/CPU/процессов, без токенов и файлов ПК; папка песочницы смонтирована в /work, файлы видны и действиям list/read/write. Это НЕ папка проекта. ' +
      'Три места команд: computer exec — компьютер пользователя, dev exec — папка проекта, sandbox exec — контейнер (или папка, если контейнера нет). Не путай. ' +
      'Вывод команд (exec/test/логи процессов) до ~24 000 знаков приходит целиком; длиннее — выжимка (начало, ошибки, конец) + полный лог в .panel/logs/. Если нужен конкретный кусок — читай срезами: dev read path=… offset=строка limit=строк, в песочнице sandbox read path=… offset=… limit=… (offset — с какой строки, с 0; в read можно так же у любого файла). Программы, которые пишут много, лучше перенаправляй в файл (cmd > out.log) и читай нужные строки.'
  },
  {
    id: 'manual-projectmap',
    title: 'Карта проекта с однострочными описаниями (projectmap)',
    tags: ['карта', 'карта проекта', 'projectmap', 'файлы', 'описание', 'структура', 'роудмап', 'roadmap'],
    text:
      'projectmap — карта проекта: файлы и папки открытого проекта с однострочным описанием каждого (что это за файл) плюс файлы вне проекта — на компьютере и в песочнице, которые трогал мини-чат (computer exec, sandbox, dev exec). action: show (query, prefix, limit) — показать карту или её часть; search (query) — быстрый поиск по путям и описаниям проекта и вне его; outside — только файлы вне проекта; set (path, desc) — записать или поправить описание; remove (path) — убрать запись; sync — пересобрать по файлам, сохранив описания; stats — покрытие. ' +
      'Карта обновляется сама: после правок dev, команд computer exec и действий песочницы дерево проекта пересобирается, а файлы вне проекта попадают в журнал касаний (раздел «Вне проекта» на вкладке «Карта», #/app/map). Новые файлы получают черновое описание по имени и расширению. Когда нужно понять, где что лежит, или найти файл по смыслу — сначала projectmap search/show, потом читай файл через dev read. Описания правятся и во вкладке «Карта». dev map — другое: это карта импортов и экспортов кода.'
  },
  {
    id: 'manual-web',
    title: 'Интернет: поиск, чтение страниц, погода',
    tags: ['интернет', 'поиск', 'web_search', 'read_page', 'погода', 'weather', 'новости', 'курс'],
    text:
      'web_search — быстрый поиск в интернете (факты, новости, сайты, статьи). Запрос — 2–5 ключевых слов; fresh=true — новости (движки сами пробуют короткий и латинский варианты, а если новостей нет — обычный поиск). queries: [«…», «…»] — несколько запросов батчем (до 8) одним вызовом, результаты склеиваются и повторы URL не дублируются. read_page(url) — прочитать страницу целиком, read_page(urls: […]) — до 5 страниц батчем. weather — погода в городе на дни вперёд. ' +
      'Когда спрашивают о свежих событиях, ценах, курсах, погоде или фактах, которых не знаешь наверняка, — сначала ищи (web_search / weather / read_page), а не отвечай по памяти; в ответе коротко ссылайся на источник (название и ссылка). Если поиск ничего не дал — честно скажи и предложи другой запрос, не выдумывай ссылки и факты.'
  },
  {
    id: 'manual-hosting',
    title: 'Хостинг, серверы, DNS и GitHub',
    tags: ['хостинг', 'hosting', 'ssh', 'ispmanager', 'hoster', 'dns', 'cloudflare', 'github', 'git'],
    text:
      'hosting — хостинг пользователя: SSH/SFTP (команды на сервере, файлы, выкладка папки сайта), ISPmanager (сайты и базы), Hoster.by API (DNS-записи, облачные серверы), Cloudflare (зоны, DNS с оранжевым облаком, настройки зоны и SSL, очистка кэша). Не настроен — скажи открыть Интеграции → Хостинг. ' +
      'GitHub — инструментом github (репозитории, дерево и чтение файлов, поиск по коду/репозиториям/ишью/коммитам/людям, ишью, PR, коммиты, ветки, релизы, Actions, уведомления, api) — см. мануал manual-github. Локальный git — через dev git (status/add/diff/log/show/commit/branches/checkout/reset/push/pull/fetch/stash/clone/init; токен владельца сервер подставляет сам из GH_TOKEN/GITHUB_TOKEN, https://github.com/… авторизуется сам) или консолью (dev exec/computer exec) для сложных случаев; в песочнице-контейнере токенов нет — для git используй dev/computer. Если GitHub не подключён — скажи открыть Интеграции → GitHub.'
  },
  {
    id: 'manual-github',
    title: 'GitHub: репозитории, файлы, поиск, ишью, PR, Actions (github)',
    tags: ['github', 'гитхаб', 'репозиторий', 'репозитории', 'файлы github', 'код на github', 'исходники', 'ишью', 'issue', 'issues', 'пулл', 'pull request', 'pr', 'коммит', 'commit', 'ветка', 'branch', 'релиз', 'release', 'actions', 'workflow', 'workflow_dispatch', 'поиск по коду', 'search code', 'утечки', 'секреты', 'readme'],
    text:
      'github — GitHub-аккаунт владельца (Интеграции → GitHub). Токен хранится у владельца, запросы идут через ghApi (личный сервер или напрямую из браузера). repo — owner/name, можно короткое имя (подставится логин подключённого аккаунта). action: ' +
      'status (кто подключён, лимит API); repo (сведения о репозитории); repos (список репозиториев, sort, limit, query-фильтр, user); starred; user (профиль, user); notifications (непрочитанные уведомления); ' +
      'tree (всё дерево файлов repo: ref, path-префикс, query-подстрока, limit до 500); files (содержимое каталога: path, ref); read (прочитать файл: path, ref, offset, lines; нумерация строк — удобно цитировать код); ' +
      'search — kind: code (поиск по коду; укажи repo или добавь repo:owner/name в query — иначе GitHub не ищет), repos, issues (поиск ишью и PR), commits, users; query — запрос GitHub, можно с операторами (repo:, path:, language:, is:issue, is:pr, is:open, label:); ' +
      'issues (state: open|closed|all, labels, sort, limit, query-фильтр; PR по умолчанию отфильтрованы, prs:true — включить); issue (number — тело, метки, комментарии); issue_create (title, body, labels, assignees); issue_comment (number, body); issue_update (number, state, title, body, labels, assignees); issue_close / issue_reopen (number); labels; ' +
      'prs (state, sort, limit); pr (number; files:true — файлы и патчи); pr_create (title, head, base, body, draft); pr_merge (number, merge_method: merge|squash|rebase); ' +
      'commits (ref/sha, path, limit); commit (sha — сообщение, статистика, файлы и патчи); branches; tags; branch_create (name, from — ответвить ветку); ' +
      'releases (последние релизы); release (tag, по умолчанию последний — описание и файлы); workflows (список .github/workflows); runs (workflow — имя файла, branch, status, limit — запуски Actions); run (runId — джобы и упавшие/идущие шаги); dispatch (workflow — например release.yml, ref — ветка, inputs — объект; запуск workflow_dispatch); ' +
      'api (path от корня GitHub API: /repos/owner/name/..., method GET|POST|PATCH|PUT|DELETE, body — объект или JSON-строка, query_params — объект; для всего, чего нет в действиях). ' +
      'Правила: сначала читай и ищи через github (search/tree/files/read), а не гоняй curl в консоли; локальный git (clone/pull/push/коммиты/дифы) и бинарные операции — через dev/computer (GH_TOKEN). Не подключён — скажи открыть Интеграции → GitHub и подключить токен (или войти). ' +
      'Перед созданием ишью/PR или слиянием убедись, что пользователь просил об этом; после создания верни номер и ссылку.'
  },
  {
    id: 'manual-telegram',
    title: 'Telegram (telegram)',
    tags: ['telegram', 'телеграм', 'чаты', 'сообщения', 'отправка'],
    text:
      'telegram — аккаунт Telegram пользователя: чаты, сообщения, поиск, отправка, пересылка, вложения; action inbox — недавние входящие, send с replyTo — ответить, send_voice — озвучить текст локальным голосом и отправить голосовым (text, chat, replyTo; голос и скорость по умолчанию берутся из настроек мини-чата, voice/speed можно переопределить). send_photo — отправить фото файлом с компьютера (path, caption, replyTo); send_file — отправить файл документом (path, caption, replyTo). Для отправки фото, скриншотов и файлов в Telegram используй send_photo/send_file, а не инструмент computer. Звонки: call — позвонить пользователю Telegram и говорить голосом (chat, goal — зачем звонок и что нужно сказать/узнать, greeting — первая фраза, waitMs; account — с какого аккаунта звонить, по умолчанию основной); агент слышит собеседника (локальный STT), отвечает моделью и озвучивает ответ (локальный TTS). call_status — активный и входящие звонки; call_answer — ответить на входящий (callId, goal, greeting); call_hangup — завершить звонок; call_say — сказать фразу в активном звонке (text). Звонок идёт одновременно только один (один аудиомодуль ntgcalls на процесс): со второго аккаунта звонить можно, когда первый звонок завершён; если активный звонок идёт через другой аккаунт, call_status/call_hangup/call_say находят его сами, а call вернёт понятную ошибку «уже идёт звонок через другой аккаунт» без поломки состояния. Для звонков должны быть установлены голос TTS и модель STT (Настройки → Уведомления). Боты: bots — список подключённых; bot_create — создать нового бота через @BotFather (name, username латиницей и обязательно с окончанием bot; account — с какого аккаунта писать @BotFather); bot_add — подключить готового по токену (token); bot_info — профиль, команды, webhook; bot_set — имя/описание (name, description, shortDescription); bot_commands — показать или задать команды (commands строками «start — Запуск»; clear — удалить); bot_webhook — показать/задать/удалить webhook; bot_send — отправить сообщение от имени бота (bot — @username/id, chat — id/@username, text, replyTo); bot_updates — последние сообщения, которые написали боту; bot_remove — отключить. Сообщения боту приходят в мини-чат как входящие Telegram с пометкой бота (@username) — отвечай на них от имени бота действием bot_send, а не send. Токены ботов хранятся на личном сервере, в списке показываются только подсказкой. Не подключён — скажи открыть Интеграции → Телеграм и войти по номеру телефона и коду (api_id/api_hash приложения уже встроены; свои можно указать при желании). О новых входящих приходят уведомления; голосовые расшифровываются автоматически (сначала на сервере Telegram, затем локальной моделью). Автоответ (включён по умолчанию) передаёт агенту все входящие: личные чаты, «Избранное» (когда владелец пишет себе, в том числе пропущенное после перезапуска) и сообщения групп, включая вложения и нерасшифрованные голосовые; в группах без обращения к владельцу агент сам решает молчать, а в личке отвечает; несколько сообщений подряд приходят одной пачкой с историей чата, агент сам решает, на что отвечать, и подстраивается под манеру владельца. Затем отмечает чат прочитанным (mark_read).'
  },
  {
    id: 'manual-integrations',
    title: 'Почта, поиск, SEO, диски и прочие интеграции (google, yandex, drive, instagram)',
    tags: ['диск', 'drive', 'яндекс', 'yandex', 'google', 'гугл', 'gmail', 'почта', 'поиск', 'seo', 'search console', 'analytics', 'pagespeed', 'вебмастер', 'метрика', 'google drive', 'dropbox', 'onedrive', 'webdav', 'instagram', 'инстаграм', 'vk', 'tiktok', 'лендинг'],
    text:
      'google — Google-аккаунт владельца (Интеграции → Google): action status; Gmail — gmail_search (q, напр. «from:boss is:unread»), gmail_get (id), gmail_send (to, subject, text или html, cc, bcc), gmail_labels; Google Drive — drive_search (query, folderId), drive_read (fileId), drive_upload (name, text или data base64, mime, parentId), drive_mkdir (name, parentId); Google Поиск — search (query, num 1..10, site); SEO — seo_sites (сайты Search Console), seo_query (siteUrl, dimensions query/page/country/device/date, days или startDate/endDate, rowLimit), seo_inspect (url, siteUrl); Analytics 4 — analytics_properties, analytics_report (propertyId, dimensions, metrics, days, limit); PageSpeed — pagespeed (url, strategy mobile|desktop). Google Поиск работает только если в Интеграции → Google заданы API key и CX; не подключён — скажи открыть Интеграции → Google и нажать «Войти через Google». ' +
      'yandex — Яндекс-аккаунт владельца (Интеграции → Яндекс): action status; Почта — mail_search/mail_list (q, maxResults), mail_get (id/uid), mail_send (to, subject, text/html, cc, bcc), mail_folders; Диск — disk_status, disk_list (path, limit), disk_search (query, limit), disk_read (path), disk_upload (path, text или data base64, mime), disk_mkdir (path); Яндекс Поиск — search (query, num, site); Вебмастер — webmaster_hosts, webmaster_summary (siteUrl/hostId), webmaster_queries (siteUrl/hostId, limit, dateFrom, dateTo), webmaster_index (days); Метрика — metrika_counters, metrika_report (counterId, metrics, dimensions, days или date1/date2, limit). Не подключён — скажи открыть Интеграции → Яндекс и нажать «Войти через Яндекс». ' +
      'drive — облачный диск пользователя (Яндекс.Диск, Google Drive, Dropbox, OneDrive, WebDAV): список, скачивание и чтение, загрузка, папки, удаление, перемещение. Не подключён — Интеграции → Облачный диск. ' +
      'vk — аккаунт VK владельца: status, profile, wall_list (ownerId, count), wall_post (text, ownerId). Не подключён — Интеграции → VK и кнопка «Войти через VK». ' +
      'tiktok — аккаунт TikTok владельца: status, profile, videos (count, cursor). Не подключён — Интеграции → TikTok и кнопка «Войти через TikTok». ' +
      'instagram — аккаунт Instagram владельца: профиль и последние публикации, публикация поста (publish: caption + imageUrl или carousel/images — ссылки http(s), пути к файлам на компьютере или data:image/...;base64; локальные фото сервер сам загружает на сайт и передаёт Instagram публичные ссылки), переписка (action chats — диалоги, messages — переписка с человеком, send — ответ в личные, окно 24 часа), комментарии (action comments — комментарии к публикации, media — id поста, без него к последней; action reply_comment — ответить на комментарий: comment — id комментария, text). О новых личных входящих приходят уведомления, автоответ (включён по умолчанию) передаёт агенту входящие в личные сообщения — отвечай инструментом instagram action send в манере владельца; несколько сообщений подряд приходят одной пачкой. Ответить на комментарий нужно правом instagram_manage_comments: если Instagram его не дал — скажи открыть Интеграции → Instagram и выдать доступ заново. Остальные интеграции — в разделе Интеграции.'
  },
  {
    id: 'manual-quick',
    title: 'Быстрый поиск и консольный мини-агент (quick_search, quick_console)',
    tags: ['поиск', 'быстрый поиск', 'quick_search', 'quick_console', 'консоль', 'команды', 'мини-агент', 'найти', 'выяснить', 'research', 'разведка'],
    text:
      'quick_search — быстрый поиск по системе силами мини-агента. Ты даёшь question (полный вопрос: что найти или выяснить), при желании queries (готовые запросы) и sources (all | web | memory | project | files | app | integrations). Мини-агент сам за 1–3 шага составляет 2–6 запросов и рассылает их батчем: интернет (web_search queries, read_page urls), vMemory (brief/search: чаты, знания, заметки, мануалы, проекты), файлы проекта и компьютера (projectmap, dev search, computer exec только чтение), поиск по приложению (search), GitHub (github: поиск/чтение репозиториев, кода, ишью, коммитов), Google/Яндекс (google/yandex action=search), и возвращает выжимку: ОТВЕТ, ФАКТЫ, ИСТОЧНИКИ, ПРОБЕЛЫ. По умолчанию поиск идёт в фоне: вызов сразу возвращает id (qs-1…), ты продолжаешь работу, а готовый результат приходит отдельным сообщением. Если результат нужен сразу — wait:true (или action=wait id="qs-1"); проверить фоновые — action=status. Можно запускать несколько разных вопросов сразу и складывать их в batch. quick_console — то же самое для консоли: дай task (что сделать или проверить: порты, процессы, диски, версии, найти файлы, тесты, git) и при желании commands; мини-агент выполнит команды батчем (computer exec/batch, dev exec/search, sandbox), разберёт вывод и вернёт выжимку: ЧТО СДЕЛАНО, ВЫВОДЫ, ОШИБКИ, ДАЛЬШЕ. Тоже работает в фоне (id qc-…, wait:true / action=wait, action=status) — агент продолжает работу, результат приходит сообщением.'
  },
  {
    id: 'manual-planner',
    title: 'Календарь, дела и отложенные задания (planner, schedule)',
    tags: ['календарь', 'planner', 'дела', 'задачи', 'события', 'напоминания', 'schedule', 'расписание'],
    text:
      'planner — календарь и список дел пользователя (Настройки → Календарь и дела): записывай события и задачи, отмечай сделанное, смотри повестку; дела planner видны и в vmemory scope=tasks (вкладка «Задачи»). ' +
      'schedule — отложенные задания агента: по расписанию Project Tor запускает тебя с заданием (один раз, каждый день или с интервалом) и присылает итог пользователю. ' +
      'tasks — ТаскМенеджер: планирование задач и отслеживание выполнения (те же задачи, что в «Память → Задачи» и vmemory scope=tasks). action: plan (title, steps — план из шагов), add (text), list (filter all|open|done, query), step (id, step — номер с 1 или часть текста, done: true|false — отметить шаг), done (id, done — закрыть задачу или вернуть в работу), update (id, text — переписать название и шаги), remove (id), clear (убрать выполненные), progress (сводка: в работе, выполнено, шаги, следующий шаг). Задача хранится текстом: первая строка — название, дальше шаги «[ ] шаг» / «[x] шаг». Большую работу разбивай на шаги через plan и отмечай каждый шаг по мере выполнения, чтобы пользователь видел прогресс.'
  },
  {
    id: 'manual-ask',
    title: 'Уточняющий вопрос пользователю (ask)',
    tags: ['ask', 'спросить', 'уточнить', 'вопрос', 'уточняющий вопрос', 'выбор', 'варианты', 'подтверждение', 'clarify'],
    text:
      'ask — спросить пользователя, не угадывая: question (короткий конкретный вопрос), options (2–5 готовых вариантов, необязательно), multiple:true — если можно выбрать несколько. ' +
      'В чате появляется карточка с кнопками-вариантами, полем «Свой ответ» и кнопкой «Пропустить»; ход агента ждёт ответа и продолжает уже с ним (ответ приходит результатом инструмента «Ответ пользователя: …»). ' +
      'Зови ask, когда без ответа можно сделать не то: несколько равноправных вариантов (стиль, формат, куда сохранить, какую модель/ветку взять), нужны факты, известные только пользователю (аккаунт, адрес, сроки, доступы), или решение необратимое. ' +
      'Не спрашивай по мелочам, не задавай больше 1–2 вопросов подряд и не спрашивай то, что уже есть в переписке или можно узнать самому (файлы, projectmap, web_search, github). ' +
      'Если пользователь пропустил вопрос — реши сам наиболее разумным образом и коротко скажи, что выбрал. Если инструмент вернул, что спросить нельзя (интерфейс не на связи), — задай вопрос обычным текстом в ответе.'
  },
  {
    id: 'manual-show-notify',
    title: 'Показ и уведомления (show, notify, app)',
    tags: ['показать', 'show', 'уведомление', 'notify', 'звонок', 'app', 'приложение', 'настройки', 'раздел'],
    text:
      'show — показать пользователю отчёт, страницу, картинку или файл: action page (html в content) открывает страницу, window:true — снимок/картинку/файл в отдельном окне рядом с мини-чатом (видно даже во время звонка); отчёты и собранные html-страницы показывай так, а не просто текстом. page/file/export сохраняют файл в проект (pages/…html, files/…, exports/…) и возвращают путь на диске (в проекте — относительный) и id живой страницы; переоткрыть — show action=page path=<путь>, поправить — dev read/write/replace path=<путь>, список последних сохранённых страниц и файлов с путями — show action=list. Не ищи созданные страницы по диску. live action=save тоже сохраняет файл pages/<название>.html и возвращает путь; live action=list показывает путь у каждого проекта. notify — позвать пользователя звонком или уведомлением. ' +
      'app — само приложение Project Tor через ядро: screen (экран и кнопки), click, fill, nav (home | projects | map | editor | settings | storage | forum | library | brand | icons | dev), projects (list, current, get, open, create, rename, duplicate, delete), editor (op=state — что на доске открытого проекта, либо tool=<инструмент редактора> с args: read_canvas, list_nodes, list_sheets, add_text, add_rect, add_frame, update_node, delete_node, move_node, apply_ops, set_layout, code, html, css, part и др.). В мини-чате это единственный способ править проекты: открой проект (projects op=open) и правь его через editor. Открыть/создать/переименовать проект, перейти в раздел или нажать кнопку в самом приложении — делай app, а не компьютером.'
  },
  {
    id: 'manual-canvas',
    title: 'Редактор, доски, блоки и живые страницы (kit, live, code)',
    tags: ['редактор', 'доска', 'лист', 'блок', 'kit', 'html', 'code', 'живая страница', 'live', 'макет'],
    text:
      'По умолчанию работай кодом: лист кода (code) — HTML/CSS/JS страницы; живой кит блоков (kit) — только когда просят собрать из блоков/секций/карточек или правят существующий блоковый лист. add_frame/add_text/add_rect/update_node/delete_node/apply_ops/set_layout — дерево блоков; read_canvas/list_nodes/get_node/view_node/inspect_node — посмотреть доску; render_preview/inspect_layout/take_screenshot — проверка вида. ' +
      'live — живые страницы из чата (хранилище проектов, оценки, форум). html-ответы агента с \`\`\`html превращаются в живые блоки; консоль и ошибки смотри через dev/preview.'
  },
  {
    id: 'manual-vmemory',
    title: 'vMemory: память, журнал шагов, мануалы (vmemory)',
    tags: ['vmemory', 'память', 'журнал', 'шаги', 'мануал', 'инструкция', 'вспомнить', 'история'],
    text:
      'vmemory — виртуальная память приложения. scope: all | chat (основной чат всех проектов) | mini (мини-чат) | memory (хранилище знаний) | projects (проекты) | facts (свои записи) | steps (журнал вызовов инструментов) | tasks (список задач пользователя: что сделать, что уже готово) | manuals (эти мануалы). ' +
      'search (query, scope, limit, since: 7d/12h/30d) — редкие слова запроса весят больше общих, журнал шагов не забивает выдачу (для него scope=steps); queries: [«…», «…»] — несколько запросов батчем (до 6), recent (что последним), get (id — полный текст; для переписки фрагмент с соседними сообщениями), remember (text, title, tags, kind: fact|decision|preference|episode|link|task — сохранить договорённость/факт), forget (id своей записи), stats (что есть в памяти). ' +
      'Каждый вызов инструмента помечай полем label (3–8 слов: что делаем) — он с результатом сам пишется в журнал steps; прошлые действия ищи там. Перед новой темой или если не знаешь, как делать, — поищи мануал: vmemory action=search query=тема scope=manuals. Факты, решения и договорённости сохраняй remember. ' +
      'Построчно правятся записи vMemory, задачи (tasks: местные задачи, дела planner и записи kind=task) и шаги (итог шага): addline (id, line), remline (id, line | lineNo), forget (id) — у остальных областей запись только для чтения.'
  },
  {
    id: 'manual-worker',
    title: 'Исполнитель на шаг (worker)',
    tags: ['worker', 'исполнитель', 'мини-агент', 'делегировать', 'шаг', 'консоль'],
    text:
      'worker — мини-агент на один короткий шаг: свежий запрос без истории и без системных инструкций, только задача и нужные инструменты. Используй для тяжёлых и объёмных действий: запустить консольную команду, посмотреть экран/кликнуть, прочитать файлы, проверить тесты, открыть сайт/страницу, выгрузить файл. ' +
      'Поля: task — что именно сделать и что вернуть (одним-двумя предложениями, с путями/именами), tools — массив имён нужных инструментов (например ["dev"] или ["computer"]), label — короткая метка. Исполнитель вернёт краткий итог; подробности он пишет в журнал steps (ищи там). Не передавай ему всю переписку — только задачу.'
  },
  {
    id: 'manual-bugreport',
    title: 'Баг-репорт Project Tor (bugreport)',
    tags: ['bugreport', 'баг', 'ошибка', 'issue', 'github', 'репорт'],
    text:
      'Если во время работы встретил воспроизводимый баг самого Project Tor (интерфейс, редактор, сервер, инструменты агента, обновление, интеграции), а не ошибку в проекте пользователя, — заведи issue в GitHub проекта инструментом bugreport: title коротко что не работает, details, steps, expected, actual, logs. action=report сам проверит похожие открытые issues и не создаст дубль; повторно о том же баге не пиши (новые детали — action=comment). Без секретов и личных данных. GitHub не подключён — не повторяй попытки, скажи пользователю открыть Интеграции → GitHub. Баги в проекте или на сайте пользователя исправляй сам — issues о них не заводи.'
  },
  {
    id: 'manual-rules',
    title: 'Правила работы и формат ответа',
    tags: ['правила', 'ответ', 'batch', 'горячие клавиши', 'ветки', 'subagent', 'субагент'],
    text:
      'Всегда проверяй результат инструмента перед ответом: ошибка или пустой результат — это не «готово», а повод сказать, что не вышло, и попробовать иначе. ' +
      'Несколько независимых вызовов (поиски, чтение страниц и файлов, проверки) делай одним batch: в calls перечисли инструменты с их args — ответы придут разом за один шаг. ' +
      'Отдельную большой подзадачу (изучить, проверить, собрать факты с источниками) уводи в ветку branch (своё малое окно без копии переписки, возвращает итог) или в subagent для крупной отдельной задачи; простой короткий шаг — worker. ' +
      'В ответе коротко и по делу: что сделано, что получилось/не получилось, что дальше; ссылки на источники, если искал в интернете.'
  }
];
