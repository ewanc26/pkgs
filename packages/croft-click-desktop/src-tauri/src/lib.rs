mod files;
mod keychain;
mod oauth;

use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    os: String,
    arch: String,
    /// Optional local-network overrides for Atmosphere in a Box testing.
    plc_url: Option<String>,
    handle_resolver: Option<String>,
}

fn env_value(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        plc_url: env_value("ATPROTO_PLC_URL"),
        handle_resolver: env_value("ATPROTO_HANDLE_RESOLVER"),
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(oauth::OAuthState::default())
        .invoke_handler(tauri::generate_handler![
            app_info,
            keychain::keychain_get,
            keychain::keychain_set,
            keychain::keychain_delete,
            files::read_export_files,
            files::write_text_file,
            files::write_markdown_files,
            files::read_archive_file,
            oauth::oauth_listen_start,
            oauth::oauth_listen_wait,
            oauth::oauth_listen_cancel,
        ])
        .run(tauri::generate_context!())
        .expect("error while running croft.click desktop");
}
