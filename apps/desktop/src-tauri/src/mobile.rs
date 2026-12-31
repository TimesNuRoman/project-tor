//! Project Tor для Android: окно с веб-приложением (P2P-клиент к компьютеру).
//!
//! Сервер и локальные модели остаются на компьютере — телефон подключается к нему
//! по коду/QR через WebRTC (см. apps/web/src/lib/p2p.ts). Здесь только открытие
//! внешних ссылок в системном браузере (OAuth, документация, релизы).

use tauri_plugin_opener::OpenerExt;

/// Открыть внешнюю ссылку в системном браузере (разрешены только http(s)).
#[tauri::command]
fn open_external(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let url = url.trim().to_string();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("разрешены только http(s)-ссылки".into());
    }
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| e.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![open_external])
        .run(tauri::generate_context!())
        .expect("ошибка запуска Project Tor");
}
