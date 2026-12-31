//! Project Tor: одна Tauri-точка входа для компьютера и Android.
//!
//! На компьютере (Windows/macOS/Linux) работает desktop.rs: локальный сервер-sidecar,
//! трей, горячая клавиша, туннель. На Android — mobile.rs: окно с веб-приложением,
//! которое подключается к Project Tor на компьютере по P2P.

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop;

#[cfg(any(target_os = "android", target_os = "ios"))]
mod mobile;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    desktop::run();

    #[cfg(any(target_os = "android", target_os = "ios"))]
    mobile::run();
}
