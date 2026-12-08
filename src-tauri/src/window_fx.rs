use serde::Deserialize;
use std::mem::size_of;
use tauri::{
    window::{Color, Effect, EffectsBuilder},
    WebviewWindow,
};
use windows_sys::Win32::{
    Foundation::HWND,
    Graphics::Dwm::{
        DwmEnableBlurBehindWindow, DwmExtendFrameIntoClientArea, DwmSetWindowAttribute,
        DWMSBT_MAINWINDOW, DWMSBT_NONE, DWMSBT_TRANSIENTWINDOW, DWMWA_BORDER_COLOR,
        DWMWA_SYSTEMBACKDROP_TYPE, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE,
        DWMWCP_ROUND, DWM_BB_ENABLE, DWM_BLURBEHIND,
    },
    UI::Controls::MARGINS,
};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WindowMaterial {
    Acrylic,
    Mica,
    Solid,
}

fn set_attr<T>(hwnd: HWND, attr: i32, value: &T) {
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            attr as u32,
            (value as *const T).cast(),
            size_of::<T>() as u32,
        );
    }
}

pub fn apply_material(window: &WebviewWindow, material: WindowMaterial) {
    let Ok(raw_hwnd) = window.hwnd() else {
        return;
    };
    let hwnd: HWND = raw_hwnd.0;
    let build = windows_version::OsVersion::current().build;

    // Enforce dark chrome and subtle neutral 1px frame border (COLORREF: 0x00BBGGRR).
    let dark: u32 = 1;
    set_attr(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark);

    if build >= 22000 {
        set_attr(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, &DWMWCP_ROUND);
        let neutral_border: u32 = 0x002c2b2a;
        set_attr(hwnd, DWMWA_BORDER_COLOR, &neutral_border);
    }

    if build >= 22523 {
        // Clear tao's empty-region blur-behind so Windows 11 system backdrop renders cleanly.
        let clear_blur = DWM_BLURBEHIND {
            dwFlags: DWM_BB_ENABLE,
            fEnable: 0,
            hRgnBlur: std::ptr::null_mut(),
            fTransitionOnMaximized: 0,
        };
        let sheet = MARGINS {
            cxLeftWidth: -1,
            cxRightWidth: -1,
            cyTopHeight: -1,
            cyBottomHeight: -1,
        };
        unsafe {
            let _ = DwmEnableBlurBehindWindow(hwnd, &clear_blur);
            let _ = DwmExtendFrameIntoClientArea(hwnd, &sheet);
        }
        let backdrop = match material {
            WindowMaterial::Acrylic => DWMSBT_TRANSIENTWINDOW,
            WindowMaterial::Mica => DWMSBT_MAINWINDOW,
            WindowMaterial::Solid => DWMSBT_NONE,
        };
        set_attr(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, &backdrop);
    } else {
        let effects = match material {
            WindowMaterial::Acrylic => Some(
                EffectsBuilder::new()
                    .effect(Effect::Acrylic)
                    .color(Color(18, 19, 20, 190))
                    .build(),
            ),
            WindowMaterial::Mica => Some(EffectsBuilder::new().effect(Effect::MicaDark).build()),
            WindowMaterial::Solid => None,
        };
        let _ = window.set_effects(effects);
    }
}

#[tauri::command]
pub fn set_window_material(material: WindowMaterial, window: WebviewWindow) {
    apply_material(&window, material);
}
