#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod fonts;
mod processes;
mod pty;
mod shell;
mod window_fx;

use pty::Terminals;
use tauri::{webview::PageLoadEvent, Manager, WebviewWindowBuilder};
use window_fx::{WindowMaterial, WindowThemeMode};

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
            #[cfg(debug_assertions)]
            if let Ok(args) = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS") {
                window = window.additional_browser_args(&args);
            }
            let built = window.build()?;
            window_fx::apply_material(&built, WindowMaterial::Acrylic, WindowThemeMode::Dark, None);
            Ok(())
        })
        .on_page_load(|view, payload| match payload.event() {
            PageLoadEvent::Started => {
                view.state::<Terminals>().close_all();
            }
            PageLoadEvent::Finished => {
                let win = view.window();
                if !win.is_visible().unwrap_or(true) {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window.state::<Terminals>().close_all();
            }
        })
        .invoke_handler(tauri::generate_handler![
            fonts::list_system_fonts,
            shell::desktop_info,
            shell::list_directory,
            shell::open_external,
            window_fx::set_window_material,
            pty::open_pty,
            pty::write_pty,
            pty::resize_pty,
            pty::ack_output,
            pty::close_pty,
            pty::terminal_processes
        ])
        .run(tauri::generate_context!())
        .expect("could not run CoTerm");
}
