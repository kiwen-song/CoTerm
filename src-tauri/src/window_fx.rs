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

#[derive(Clone, Copy, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum WindowThemeMode {
    #[default]
    Dark,
    Light,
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

fn rgb_to_colorref(rgb: [u8; 3]) -> u32 {
    // Win32 COLORREF is 0x00BBGGRR
    ((rgb[2] as u32) << 16) | ((rgb[1] as u32) << 8) | (rgb[0] as u32)
}

pub fn apply_material(
    window: &WebviewWindow,
    material: WindowMaterial,
    theme_mode: WindowThemeMode,
    border_color: Option<[u8; 3]>,
) {
    let Ok(raw_hwnd) = window.hwnd() else {
        return;
    };
    let hwnd: HWND = raw_hwnd.0;
    let build = windows_version::OsVersion::current().build;
    let is_light = matches!(theme_mode, WindowThemeMode::Light);

    // Sync DWM dark/light chrome and subtle 1px frame border.
    let dark: u32 = if is_light { 0 } else { 1 };
    set_attr(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, &dark);

    if build >= 22000 {
        set_attr(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, &DWMWCP_ROUND);
        let default_border = if is_light {
            [0xd2, 0xd4, 0xd8]
        } else {
            [0x2a, 0x2b, 0x2c]
        };
        let border_ref = rgb_to_colorref(border_color.unwrap_or(default_border));
        set_attr(hwnd, DWMWA_BORDER_COLOR, &border_ref);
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
            WindowMaterial::Acrylic => {
                let tint = if is_light {
                    Color(242, 244, 247, 200)
                } else {
                    Color(18, 19, 20, 190)
                };
                Some(
                    EffectsBuilder::new()
                        .effect(Effect::Acrylic)
                        .color(tint)
                        .build(),
                )
            }
            WindowMaterial::Mica => Some(
                EffectsBuilder::new()
                    .effect(if is_light {
                        Effect::MicaLight
                    } else {
                        Effect::MicaDark
                    })
                    .build(),
            ),
            WindowMaterial::Solid => None,
        };
        let _ = window.set_effects(effects);
    }
}

#[tauri::command]
pub fn set_window_material(
    material: WindowMaterial,
    theme_mode: Option<WindowThemeMode>,
    border_color: Option<[u8; 3]>,
    window: WebviewWindow,
) {
    apply_material(&window, material, theme_mode.unwrap_or_default(), border_color);
}
