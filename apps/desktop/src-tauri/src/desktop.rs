//! Десктопная часть Project Tor (Windows/macOS/Linux): окно, трей, локальный сервер.
//! На Android этот модуль не компилируется — там своя точка входа в mobile.rs.


//! Project Tor — десктоп: окно с редактором и локальный сервер внутри (sidecar).
//! Плюс жизнь в трее: автозапуск при входе в систему, значок в трее и мини-чат
//! по глобальной горячей клавише (по умолчанию Ctrl+Shift+Space).

use std::io::{BufRead, BufReader};
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutoLaunchExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const DEFAULT_HOTKEY: &str = "Ctrl+Shift+Space";
const PREFS_FILE: &str = "desktop-prefs.json";

/// Выход по-настоящему (из трея): обычное закрытие окна только прячет его.
static EXITING: AtomicBool = AtomicBool::new(false);

#[derive(Default)]
struct ServerState {
    child: Mutex<Option<CommandChild>>,
    url: Mutex<String>,
}

/// Что показывает отдельное окно просмотра: JSON { title, content }.
#[derive(Default)]
struct LiveState {
    payload: Mutex<Option<String>>,
}

#[derive(Clone, Serialize)]
struct TunnelInfo {
    /// off | starting | on | error
    state: String,
    url: String,
    error: String,
}

impl Default for TunnelInfo {
    fn default() -> Self {
        TunnelInfo::off()
    }
}

impl TunnelInfo {
    fn off() -> Self {
        TunnelInfo {
            state: "off".to_string(),
            url: String::new(),
            error: String::new(),
        }
    }
}

#[derive(Default)]
struct DesktopState {
    hotkey: Mutex<String>,
    tray_mini: Mutex<Option<MenuItem<tauri::Wry>>>,
    tray_auto: Mutex<Option<CheckMenuItem<tauri::Wry>>>,
    /// Туннель Cloudflare для доступа с телефона через интернет.
    tunnel: Mutex<TunnelInfo>,
    tunnel_child: Mutex<Option<std::process::Child>>,
    tunnel_gen: AtomicU64,
}

#[derive(Serialize)]
struct RemoteInfo {
    lan_url: String,
    port: u16,
}

#[derive(Serialize)]
struct ServerInfo {
    url: String,
    port: u16,
}

#[derive(Serialize, Deserialize, Clone)]
struct DesktopPrefs {
    hotkey: String,
    /// Автозапуск уже настроен (при первом запуске включаем сами).
    autostart_set: bool,
}

impl Default for DesktopPrefs {
    fn default() -> Self {
        DesktopPrefs {
            hotkey: DEFAULT_HOTKEY.to_string(),
            autostart_set: false,
        }
    }
}

#[derive(Serialize)]
struct DesktopPrefsOut {
    desktop: bool,
    autostart: bool,
    hotkey: String,
    default_hotkey: String,
}

fn prefs_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|d| d.join(PREFS_FILE))
        .map_err(|e| e.to_string())
}

fn load_prefs(app: &AppHandle) -> DesktopPrefs {
    prefs_path(app)
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<DesktopPrefs>(&s).ok())
        .map(|mut p| {
            if p.hotkey.trim().is_empty() {
                p.hotkey = DEFAULT_HOTKEY.to_string();
            }
            p
        })
        .unwrap_or_default()
}

fn save_prefs(app: &AppHandle, prefs: &DesktopPrefs) {
    if let Ok(path) = prefs_path(app) {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(text) = serde_json::to_string_pretty(prefs) {
            let _ = std::fs::write(path, text);
        }
    }
}

/// Адрес локального сервера для окна (фронт спрашивает его при старте).
#[tauri::command]
fn server_info(state: tauri::State<'_, ServerState>) -> ServerInfo {
    let url = state.url.lock().unwrap().clone();
    let port = url
        .rsplit(':')
        .next()
        .and_then(|p| p.parse::<u16>().ok())
        .unwrap_or(0);
    ServerInfo { url, port }
}

/// Запускает скачанный установщик обновления и закрывает приложение.
/// Установщик кладёт локальный сервер в папку updates в данных приложения.
#[tauri::command]
fn run_update_installer(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let updates = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("updates");
    let updates = updates
        .canonicalize()
        .map_err(|_| "папка обновлений не найдена".to_string())?;
    let exe = PathBuf::from(&path)
        .canonicalize()
        .map_err(|_| "файл установщика не найден".to_string())?;
    if !exe.starts_with(&updates) {
        return Err("установщик не из папки обновлений".to_string());
    }
    if exe
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("exe"))
        != Some(true)
    {
        return Err("это не установщик .exe".to_string());
    }
    // останавливаем локальный сервер, чтобы он не держал файлы приложения
    if let Some(state) = app.try_state::<ServerState>() {
        if let Some(child) = state.child.lock().unwrap().take() {
            let _ = child.kill();
        }
    }
    // тихий режим: /S — без вопросов, /UPDATE — обновление с сохранением данных, /R — перезапуск
    Command::new(&exe)
        .args(["/S", "/UPDATE", "/R"])
        .spawn()
        .map_err(|e| format!("не удалось запустить установщик: {}", e))?;
    thread::sleep(Duration::from_millis(400));
    EXITING.store(true, Ordering::SeqCst);
    app.exit(0);
    Ok(())
}

/// Свободный порт: сначала привычный 8787, иначе любой.
fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:8787")
        .or_else(|_| TcpListener::bind("127.0.0.1:0"))
        .and_then(|l| l.local_addr().map(|a| a.port()))
        .unwrap_or(8787)
}

/// Дописать строку в журнал приложения (server.log в папке данных).
/// Нужен, чтобы запуск локального сервера в сборке можно было разобрать постфактум:
/// в оконном приложении stdout/stderr никуда не видны.
fn append_log(path: &std::path::Path, line: &str) {
    use std::io::Write as _;
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{}", line);
    }
}

fn start_server(app: &tauri::AppHandle) -> Result<(u16, CommandChild), String> {
    let port = free_port();
    let resource_dir = app.path().resource_dir().map_err(|e| e.to_string())?;
    let entry = resource_dir.join("resources").join("server").join("entry.mjs");
    let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let log_path = data_dir.join("server.log");
    append_log(
        &log_path,
        &format!(
            "--- запуск: порт {}, entry {}, exe {}",
            port,
            entry.to_string_lossy(),
            resource_dir.to_string_lossy()
        ),
    );

    // Личный сервер: слушаем все интерфейсы (доступ с других устройств закрыт гейтом на сервере,
    // пока человек не включит его в настройках) и отдаём собранный фронт для телефона.
    let web_dir = resource_dir.join("resources").join("web");
    let sidecar = match app.shell().sidecar("panel-server") {
        Ok(s) => s,
        Err(e) => {
            append_log(&log_path, &format!("sidecar не найден: {}", e));
            return Err(e.to_string());
        }
    };
    let (mut rx, child) = sidecar
        .args([
            "--experimental-sqlite".to_string(),
            entry.to_string_lossy().to_string(),
        ])
        .env("PORT", port.to_string())
        .env("HOST", "0.0.0.0")
        .env("PANEL_HOST_MODE", "1")
        .env("PANEL_STATIC_DIR", web_dir.to_string_lossy().to_string())
        .env("PANEL_DATA_DIR", data_dir.to_string_lossy().to_string())
        .spawn()
        .map_err(|e| {
            append_log(&log_path, &format!("spawn не удался: {}", e));
            e.to_string()
        })?;

    let log_task = log_path.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(line) => {
                    let text = String::from_utf8_lossy(&line).to_string();
                    println!("[server] {}", text);
                    append_log(&log_task, &text);
                }
                CommandEvent::Stderr(line) => {
                    let text = String::from_utf8_lossy(&line).to_string();
                    eprintln!("[server] {}", text);
                    append_log(&log_task, &text);
                }
                CommandEvent::Terminated(payload) => {
                    let text = format!("сервер остановлен: {:?}", payload);
                    eprintln!("[server] {}", text);
                    append_log(&log_task, &text);
                    break;
                }
                _ => {}
            }
        }
    });
    Ok((port, child))
}

// ─── Окна, трей и мини-чат ────────────────────────────────────────────────

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Окно мини-чата: создаётся скрытым при старте, по горячей клавише показывается.
fn ensure_mini(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("mini") {
        return Ok(w);
    }
    let w = WebviewWindowBuilder::new(app, "mini", WebviewUrl::App("index.html#/mini".into()))
        .title("Project Tor — мини-чат")
        .inner_size(404.0, 610.0)
        .min_inner_size(340.0, 440.0)
        .decorations(false)
        .shadow(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .visible(false)
        .center()
        .build()
        .map_err(|e| e.to_string())?;
    Ok(w)
}

fn hide_mini(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("mini") {
        let _ = w.hide();
    }
}

fn show_mini(app: &AppHandle) {
    match ensure_mini(app) {
        Ok(w) => {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
            let _ = w.emit("mini-open", ());
        }
        Err(err) => eprintln!("не удалось открыть мини-чат: {}", err),
    }
}

fn toggle_mini(app: &AppHandle) {
    let visible = app
        .get_webview_window("mini")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if visible {
        hide_mini(app);
    } else {
        show_mini(app);
    }
}

/// Отдельное окно просмотра: отчёт, страница, картинка или файл, которые агент
/// показал из мини-чата. Стоит слева от мини-чата и не перекрывается звонком.
fn ensure_live(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("live") {
        return Ok(w);
    }
    // Размер экрана в логических точках: окно встаёт в левую часть, мини-чат — по центру.
    let (mw, mh) = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| {
            let s = m.scale_factor();
            (m.size().width as f64 / s, m.size().height as f64 / s)
        })
        .unwrap_or((1440.0, 900.0));
    let w = ((mw - 404.0) / 2.0 - 24.0).clamp(360.0, 1040.0);
    let h = (mh - 120.0).clamp(300.0, 760.0);
    let x = 16.0_f64;
    let y = ((mh - h) / 2.0).max(12.0);
    WebviewWindowBuilder::new(app, "live", WebviewUrl::App("index.html#/live".into()))
        .title("Project Tor — окно")
        .inner_size(w, h)
        .min_inner_size(360.0, 280.0)
        .position(x, y)
        .resizable(true)
        .decorations(true)
        .build()
        .map_err(|e| e.to_string())
}

/// Показать содержимое в отдельном окне (создать или обновить его).
///
/// Окно создаётся в отдельном потоке: на Windows WebView2-окно из синхронной
/// команды (на главном потоке) зависает белым — известный дедлок Tauri.
#[tauri::command]
fn live_open(
    app: AppHandle,
    state: tauri::State<'_, LiveState>,
    payload: String,
) -> Result<(), String> {
    *state.payload.lock().unwrap() = Some(payload.clone());
    let handle = app.clone();
    std::thread::spawn(move || {
        match ensure_live(&handle) {
            Ok(w) => {
                let _ = handle.emit_to("live", "live-content", payload);
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            Err(err) => eprintln!("окно просмотра не создано: {}", err),
        }
    });
    Ok(())
}

/// Содержимое для окна просмотра при его загрузке.
#[tauri::command]
fn live_get(state: tauri::State<'_, LiveState>) -> Option<String> {
    state.payload.lock().unwrap().clone()
}

/// Закрыть окно просмотра.
#[tauri::command]
fn live_close(app: AppHandle) {
    if let Some(w) = app.get_webview_window("live") {
        let _ = w.close();
    }
}

fn pretty_hotkey(hk: &str) -> String {
    hk.replace("CommandOrControl", "Ctrl")
        .replace("CommandOrCtrl", "Ctrl")
        .replace("CmdOrCtrl", "Ctrl")
        .replace("Control", "Ctrl")
}

/// Нормализует запись сочетания: «ctrl + shift + space» → «Ctrl+Shift+Space».
fn normalize_hotkey(input: &str) -> Result<String, String> {
    let raw = input.trim();
    if raw.is_empty() {
        return Err("Впиши сочетание, например Ctrl+Shift+Space".to_string());
    }
    let mut parts: Vec<String> = Vec::new();
    for (i, token) in raw.split('+').enumerate() {
        let t = token.trim();
        if t.is_empty() {
            return Err("В сочетании лишний знак +. Пример: Ctrl+Shift+Space".to_string());
        }
        let low = t.to_ascii_lowercase();
        let norm = match low.as_str() {
            "ctrl" | "control" => "Ctrl".to_string(),
            "cmdorctrl" | "commandorcontrol" | "commandorctrl" | "cmdorcontrol" => {
                "CommandOrControl".to_string()
            }
            "alt" | "option" => "Alt".to_string(),
            "shift" => "Shift".to_string(),
            "super" | "cmd" | "command" | "win" | "meta" => "Super".to_string(),
            _ => {
                if i == 0 {
                    return Err("Сначала модификатор: Ctrl, Alt или Shift. Пример: Ctrl+Shift+Space".to_string());
                }
                let mut chars = t.chars();
                let first = chars.next().unwrap();
                let rest: String = chars.collect();
                if rest.is_empty() {
                    first.to_ascii_uppercase().to_string()
                } else if low == "space" {
                    "Space".to_string()
                } else if low.starts_with('f') && low[1..].chars().all(|c| c.is_ascii_digit()) {
                    low.to_ascii_uppercase()
                } else {
                    let mut s = first.to_ascii_uppercase().to_string();
                    s.push_str(&rest.to_ascii_lowercase());
                    s
                }
            }
        };
        if matches!(norm.as_str(), "Ctrl" | "CommandOrControl" | "Alt" | "Shift" | "Super") {
            if parts.iter().any(|p| p == &norm) {
                return Err(format!("Модификатор {} указан дважды", norm));
            }
        } else if !parts.iter().any(|p| {
            matches!(p.as_str(), "Ctrl" | "CommandOrControl" | "Alt" | "Shift" | "Super")
        }) {
            return Err("Нужен модификатор: Ctrl, Alt или Shift. Пример: Ctrl+Shift+Space".to_string());
        }
        parts.push(norm);
    }
    let last = parts.last().cloned().unwrap_or_default();
    if matches!(last.as_str(), "Ctrl" | "CommandOrControl" | "Alt" | "Shift" | "Super") {
        return Err("В конце сочетания нужна клавиша, например Space или K".to_string());
    }
    Ok(parts.join("+"))
}

/// Регистрирует глобальную горячую клавишу мини-чата; при ошибке возвращает старую.
fn apply_hotkey(app: &AppHandle, hotkey: &str) -> Result<(), String> {
    let parsed = Shortcut::from_str(hotkey)
        .map_err(|_| "Не понял сочетание. Пример: Ctrl+Shift+Space".to_string())?;
    let old = app
        .try_state::<DesktopState>()
        .and_then(|s| s.hotkey.lock().ok().map(|h| h.clone()))
        .unwrap_or_else(|| DEFAULT_HOTKEY.to_string());
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    if let Err(err) = gs.register(parsed) {
        let mut restored = false;
        if let Ok(old_sc) = Shortcut::from_str(&old) {
            restored = gs.register(old_sc).is_ok();
        }
        if !restored {
            let _ = gs.register(Shortcut::from_str(DEFAULT_HOTKEY).unwrap());
        }
        return Err(format!(
            "Не удалось назначить {}: сочетание занято другой программой ({})",
            pretty_hotkey(hotkey),
            err
        ));
    }
    Ok(())
}

fn tray_autostart_enabled(app: &AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

fn sync_tray_auto(app: &AppHandle, on: bool) {
    if let Some(st) = app.try_state::<DesktopState>() {
        if let Some(item) = st.tray_auto.lock().unwrap().as_ref() {
            let _ = item.set_checked(on);
        }
    }
}

/// Включает/выключает автозапуск и запоминает, что выбор сделан человеком.
fn set_autostart_impl(app: &AppHandle, enabled: bool) -> Result<bool, String> {
    let mgr = app.autolaunch();
    let res = if enabled { mgr.enable() } else { mgr.disable() };
    res.map_err(|e| format!("Не удалось изменить автозапуск: {}", e))?;
    let mut prefs = load_prefs(app);
    prefs.autostart_set = true;
    save_prefs(app, &prefs);
    sync_tray_auto(app, enabled);
    Ok(enabled)
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let prefs = load_prefs(app);
    let hk = pretty_hotkey(&prefs.hotkey);
    let open_i = MenuItem::with_id(app, "open", "Открыть Project Tor", true, None::<&str>)?;
    let mini_i = MenuItem::with_id(
        app,
        "mini",
        format!("Мини-чат   {}", hk),
        true,
        None::<&str>,
    )?;
    let auto_on = tray_autostart_enabled(app);
    let auto_i = CheckMenuItem::with_id(
        app,
        "autostart",
        "Запускать при входе в систему",
        true,
        auto_on,
        None::<&str>,
    )?;
    let quit_i = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &open_i,
            &mini_i,
            &PredefinedMenuItem::separator(app)?,
            &auto_i,
            &PredefinedMenuItem::separator(app)?,
            &quit_i,
        ],
    )?;
    if let Some(st) = app.try_state::<DesktopState>() {
        *st.tray_mini.lock().unwrap() = Some(mini_i);
        *st.tray_auto.lock().unwrap() = Some(auto_i);
    }
    let mut builder = TrayIconBuilder::with_id("tor-tray")
        .menu(&menu)
        .tooltip(format!("Project Tor — мини-чат по {}", hk))
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "mini" => toggle_mini(app),
            "autostart" => {
                let cur = tray_autostart_enabled(app);
                if let Err(err) = set_autostart_impl(app, !cur) {
                    eprintln!("{}", err);
                    sync_tray_auto(app, cur);
                }
            }
            "quit" => {
                EXITING.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

// ─── Доступ с телефона: LAN-адрес и туннель Cloudflare ───────────────────

fn local_ip() -> Option<String> {
    let sock = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    // UDP-connect пакетов не шлёт, только выбирает маршрут и локальный адрес.
    sock.connect("8.8.8.8:80").ok()?;
    sock.local_addr().ok().map(|a| a.ip().to_string())
}

fn port_of(state: &ServerState) -> u16 {
    state
        .url
        .lock()
        .unwrap()
        .rsplit(':')
        .next()
        .and_then(|p| p.parse::<u16>().ok())
        .unwrap_or(0)
}

/// Адрес для телефона в домашней сети (Wi-Fi).
#[tauri::command]
fn remote_info(server: tauri::State<'_, ServerState>) -> RemoteInfo {
    let port = port_of(&server);
    let ip = local_ip().unwrap_or_else(|| "127.0.0.1".to_string());
    RemoteInfo {
        lan_url: format!("http://{}:{}", ip, port),
        port,
    }
}

fn cloudflared_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "cloudflared.exe"
    } else {
        "cloudflared"
    }
}

fn cloudflared_url() -> Result<&'static str, String> {
    if cfg!(target_os = "windows") {
        Ok("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe")
    } else if cfg!(target_os = "macos") {
        Err("Поставь cloudflared (brew install cloudflared) и включи туннель ещё раз".to_string())
    } else {
        Ok("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64")
    }
}

/// Скачивает cloudflared в папку приложения при первом обращении (через системный curl).
fn ensure_cloudflared(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("bin");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let bin = dir.join(cloudflared_name());
    if bin.exists() {
        return Ok(bin);
    }
    let url = cloudflared_url()?;
    let tmp = dir.join("cloudflared.download");
    let status = Command::new("curl")
        .args(["-L", "--fail", "--silent", "--show-error", "-o"])
        .arg(&tmp)
        .arg(url)
        .status()
        .map_err(|e| format!("не удалось запустить curl: {}", e))?;
    if !status.success() {
        let _ = std::fs::remove_file(&tmp);
        return Err("Не удалось скачать cloudflared — проверь интернет и попробуй ещё раз".to_string());
    }
    std::fs::rename(&tmp, &bin).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755));
    }
    Ok(bin)
}

/// Достаёт ссылку https://….trycloudflare.com из строки вывода cloudflared.
fn extract_tunnel_url(line: &str) -> Option<String> {
    let idx = line.find("https://")?;
    let rest = &line[idx..];
    let mut end = 0;
    for (i, c) in rest.char_indices() {
        let ok = c.is_ascii_alphanumeric()
            || matches!(c, '-' | '.' | '_' | '~' | ':' | '/' | '?' | '#' | '@' | '!' | '$' | '&' | '\'' | '*' | '+' | ',' | ';' | '=' | '%');
        if !ok {
            break;
        }
        end = i + c.len_utf8();
    }
    let url = &rest[..end];
    if url.contains(".trycloudflare.com") && url.len() > "https://".len() + 16 {
        Some(url.to_string())
    } else {
        None
    }
}

fn set_tunnel(app: &AppHandle, gen: u64, info: TunnelInfo) {
    let st = app.state::<DesktopState>();
    if st.tunnel_gen.load(Ordering::SeqCst) != gen {
        return;
    }
    *st.tunnel.lock().unwrap() = info;
}

#[tauri::command]
fn tunnel_status(state: tauri::State<'_, DesktopState>) -> TunnelInfo {
    let info = state.tunnel.lock().unwrap().clone();
    if info.state.is_empty() {
        TunnelInfo::off()
    } else {
        info
    }
}

#[tauri::command]
fn tunnel_start(app: AppHandle, server: tauri::State<'_, ServerState>) -> TunnelInfo {
    let gen = {
        let st = app.state::<DesktopState>();
        let cur = st.tunnel.lock().unwrap().clone();
        if cur.state == "on" || cur.state == "starting" {
            return cur;
        }
        st.tunnel_gen.fetch_add(1, Ordering::SeqCst) + 1
    };
    set_tunnel(
        &app,
        gen,
        TunnelInfo {
            state: "starting".to_string(),
            url: String::new(),
            error: String::new(),
        },
    );
    let port = port_of(&server);
    let handle = app.clone();
    thread::spawn(move || {
        if let Err(err) = run_tunnel(&handle, gen, port) {
            set_tunnel(
                &handle,
                gen,
                TunnelInfo {
                    state: "error".to_string(),
                    url: String::new(),
                    error: err,
                },
            );
            let _ = handle.emit("tunnel-status", ());
        }
    });
    app.state::<DesktopState>().tunnel.lock().unwrap().clone()
}

fn run_tunnel(app: &AppHandle, gen: u64, port: u16) -> Result<(), String> {
    let bin = ensure_cloudflared(app)?;
    let mut cmd = Command::new(&bin);
    cmd.args([
        "tunnel",
        "--url",
        &format!("http://127.0.0.1:{}", port),
        "--no-autoupdate",
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("не удалось запустить cloudflared: {}", e))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "cloudflared не отдал вывод".to_string())?;
    {
        let st = app.state::<DesktopState>();
        *st.tunnel_child.lock().unwrap() = Some(child);
    }
    let mut reader = BufReader::new(stderr);
    let mut line = String::new();
    loop {
        line.clear();
        let n = reader.read_line(&mut line).unwrap_or(0);
        if n == 0 {
            break;
        }
        if let Some(url) = extract_tunnel_url(&line) {
            set_tunnel(
                app,
                gen,
                TunnelInfo {
                    state: "on".to_string(),
                    url,
                    error: String::new(),
                },
            );
            let _ = app.emit("tunnel-status", ());
        }
    }
    // Процесс закрылся сам (не по кнопке «Выключить»).
    let st = app.state::<DesktopState>();
    if st.tunnel_gen.load(Ordering::SeqCst) == gen {
        let mut info = st.tunnel.lock().unwrap();
        if info.state != "off" {
            *info = TunnelInfo {
                state: "error".to_string(),
                url: String::new(),
                error: "Туннель закрылся — попробуй включить ещё раз".to_string(),
            };
            drop(info);
            let _ = app.emit("tunnel-status", ());
        }
    }
    Ok(())
}

#[tauri::command]
fn tunnel_stop(app: AppHandle) -> TunnelInfo {
    let st = app.state::<DesktopState>();
    st.tunnel_gen.fetch_add(1, Ordering::SeqCst);
    if let Some(mut child) = st.tunnel_child.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    *st.tunnel.lock().unwrap() = TunnelInfo::off();
    TunnelInfo::off()
}

#[tauri::command]
fn desktop_prefs(app: AppHandle) -> DesktopPrefsOut {
    let prefs = load_prefs(&app);
    DesktopPrefsOut {
        desktop: true,
        autostart: tray_autostart_enabled(&app),
        hotkey: pretty_hotkey(&prefs.hotkey),
        default_hotkey: pretty_hotkey(DEFAULT_HOTKEY),
    }
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    set_autostart_impl(&app, enabled)
}

#[tauri::command]
fn set_hotkey(app: AppHandle, hotkey: String) -> Result<String, String> {
    let norm = normalize_hotkey(&hotkey)?;
    apply_hotkey(&app, &norm)?;
    let mut prefs = load_prefs(&app);
    prefs.hotkey = norm.clone();
    save_prefs(&app, &prefs);
    let pretty = pretty_hotkey(&norm);
    if let Some(st) = app.try_state::<DesktopState>() {
        *st.hotkey.lock().unwrap() = norm;
        if let Some(item) = st.tray_mini.lock().unwrap().as_ref() {
            let _ = item.set_text(format!("Мини-чат   {}", pretty));
        }
    }
    Ok(pretty)
}

#[tauri::command]
fn mini_toggle(app: AppHandle) {
    toggle_mini(&app);
}

#[tauri::command]
fn mini_show(app: AppHandle) {
    show_mini(&app);
}

#[tauri::command]
fn mini_hide(app: AppHandle) {
    hide_mini(&app);
}

#[tauri::command]
fn open_main(app: AppHandle) {
    show_main(&app);
}

/// Открыть внешнюю ссылку в системном браузере (OAuth-вход, документация, релизы).
/// Разрешены только http(s): file://, javascript: и прочие схемы отклоняются.
#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let url = url.trim().to_string();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("разрешены только http(s)-ссылки".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("cmd")
            .args(["/C", "start", ""])
            .raw_arg(format!("\"{}\"", url))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&url)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
        }))
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--tray"]),
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_mini(app);
                    }
                })
                .build(),
        )
        .manage(ServerState::default())
        .manage(DesktopState::default())
        .manage(LiveState::default())
        .invoke_handler(tauri::generate_handler![
            server_info,
            run_update_installer,
            desktop_prefs,
            set_autostart,
            set_hotkey,
            mini_toggle,
            mini_show,
            mini_hide,
            live_open,
            live_get,
            live_close,
            open_main,
            open_external,
            remote_info,
            tunnel_status,
            tunnel_start,
            tunnel_stop
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            match start_server(&handle) {
                Ok((port, child)) => {
                    let state = handle.state::<ServerState>();
                    *state.child.lock().unwrap() = Some(child);
                    *state.url.lock().unwrap() = format!("http://127.0.0.1:{}", port);
                }
                Err(err) => eprintln!("не удалось запустить локальный сервер: {}", err),
            }

            // Автозапуск: при первом запуске включаем сразу, дальше — как решил человек.
            let mut prefs = load_prefs(&handle);
            if !prefs.autostart_set {
                match handle.autolaunch().enable() {
                    Ok(()) => {
                        prefs.autostart_set = true;
                        save_prefs(&handle, &prefs);
                    }
                    Err(err) => eprintln!("автозапуск не включился: {}", err),
                }
            }
            let dstate = handle.state::<DesktopState>();
            *dstate.hotkey.lock().unwrap() = prefs.hotkey.clone();
            *dstate.tunnel.lock().unwrap() = TunnelInfo::off();
            if let Err(err) = apply_hotkey(&handle, &prefs.hotkey) {
                eprintln!("горячая клавиша не назначена: {}", err);
            }
            if let Err(err) = build_tray(&handle) {
                eprintln!("трей не создан: {}", err);
            }

            // Окно мини-чата готовим заранее (скрытым) — по горячей клавише покажется мгновенно.
            if let Err(err) = ensure_mini(&handle) {
                eprintln!("мини-чат не создан: {}", err);
            }

            // Запуск с автозагрузки (--tray): остаёмся в трее, главное окно не показываем.
            let start_hidden = std::env::args().any(|a| a == "--tray");
            if !start_hidden {
                show_main(&handle);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event {
                if window.label() == "live" {
                    // Окно просмотра закрыли — мини-чат перестаёт считать его открытым.
                    let _ = window.app_handle().emit("live-closed", ());
                }
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                if EXITING.load(Ordering::SeqCst) {
                    return;
                }
                if window.label() == "live" {
                    // Окно просмотра закрывается по-настоящему, а не прячется в трей.
                    return;
                }
                // Крестик прячет окно в трей: приложение и мини-чат продолжают жить.
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("ошибка запуска Project Tor")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app.try_state::<ServerState>() {
                    if let Some(child) = state.child.lock().unwrap().take() {
                        let _ = child.kill();
                    }
                }
                if let Some(st) = app.try_state::<DesktopState>() {
                    if let Some(mut child) = st.tunnel_child.lock().unwrap().take() {
                        let _ = child.kill();
                        let _ = child.wait();
                    }
                }
            }
        });
}
