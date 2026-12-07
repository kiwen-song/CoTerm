#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod pty;
mod shell;

use pty::Terminals;
use tauri::{webview::PageLoadEvent, Manager, WebviewWindowBuilder};

fn main() {
    // Launchers can ignore Ctrl+C. Windows passes that flag to each shell we create.
    unsafe { windows_sys::Win32::System::Console::SetConsoleCtrlHandler(None, 0) };
    tauri::Builder::default()
        .manage(Terminals::default())
        .setup(|app| {
            let mut window = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?;
            // Keep Tauri and WebView2 on the same profile when Windows supplies an override.
            if let Some(dir) = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER") {
                let path = std::path::PathBuf::from(dir);
                if path.is_absolute() {
                    window = window.data_directory(path);
                }
            }
            window.build()?;
            Ok(())
        })
        .on_page_load(|view, payload| {
            if matches!(payload.event(), PageLoadEvent::Started) {
                view.state::<Terminals>().close_all();
            }
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window.state::<Terminals>().close_all();
            }
        })
        .invoke_handler(tauri::generate_handler![
            shell::desktop_info,
            pty::open_pty,
            pty::write_pty,
            pty::resize_pty,
            pty::ack_output,
            pty::close_pty
        ])
        .run(tauri::generate_context!())
        .expect("could not run CoTerm");
}
