#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{webview::NewWindowResponse, WebviewWindowBuilder};

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let window = app.config().app.windows[0].clone();
            WebviewWindowBuilder::from_config(app.handle(), &window)?
                .on_new_window(|url, _| {
                    open_in_browser(url.as_str());
                    NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("could not start p2p_pool");
}

/// The links in the About window open in the user's own browser.
fn open_in_browser(url: &str) {
    if !url.starts_with("https://") {
        return;
    }
    let windows = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
    let _ = std::process::Command::new(format!("{windows}\\System32\\rundll32.exe"))
        .args(["url.dll,FileProtocolHandler", url])
        .spawn();
}
