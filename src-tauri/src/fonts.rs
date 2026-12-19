use serde::Serialize;
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use windows_sys::Win32::Foundation::LPARAM;
use windows_sys::Win32::Graphics::Gdi::{
    EnumFontFamiliesExW, GetDC, ReleaseDC, CHINESEBIG5_CHARSET, DEFAULT_CHARSET, FIXED_PITCH,
    GB2312_CHARSET, HANGEUL_CHARSET, LOGFONTW, SHIFTJIS_CHARSET, TEXTMETRICW,
};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFont {
    pub family: String,
    pub monospace: bool,
    pub supports_cjk: bool,
}

#[derive(Default)]
struct FontFlags {
    monospace: bool,
    supports_cjk: bool,
}

fn contains_cjk_char(s: &str) -> bool {
    s.chars().any(|c| {
        matches!(
            c as u32,
            0x3040..=0x30FF | 0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xAC00..=0xD7AF | 0xF900..=0xFAFF
        )
    })
}

fn looks_like_cjk_name(name: &str) -> bool {
    if contains_cjk_char(name) {
        return true;
    }
    let lower = name.to_ascii_lowercase();
    const CJK_HINTS: &[&str] = &[
        "yahei",
        "jhenghei",
        "simsun",
        "simhei",
        "nsimsun",
        "fangsong",
        "kaiti",
        "dengxian",
        "youyuan",
        "lishu",
        "pingfang",
        "hiragino",
        "sarasa",
        "noto sans cjk",
        "noto serif cjk",
        "noto sans mono cjk",
        "noto sans sc",
        "noto sans tc",
        "source han",
        "wenquanyi",
        "lxgw",
        "maple mono cn",
        "maple mono nf cn",
        "maple mono sc",
        "harmonyos sans sc",
        "misans",
        "oppo sans",
        "alibaba puhuiti",
        "yu gothic",
        "meiryo",
        "malgun",
        "ms gothic",
        "ms mincho",
        "mingliu",
        "pmingliu",
        "gulim",
        "batang",
        "dotum",
    ];
    CJK_HINTS.iter().any(|hint| lower.contains(hint))
}

fn looks_like_monospace_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    const MONO_HINTS: &[&str] = &[
        " mono",
        "mono ",
        "consolas",
        "courier",
        "fira code",
        "firacode",
        "cascadia",
        "jetbrains",
        "hack",
        "iosevka",
        "sarasa term",
        "sarasa mono",
        "sarasa fixed",
        "meslo",
        "menlo",
        "monaco",
        "inconsolata",
        "source code",
        "ubuntu mono",
        "victor mono",
        "maple mono",
        "fantasque",
        "monaspace",
        "geist mono",
        "ibm plex mono",
        "roboto mono",
        "sf mono",
        "dejavu sans mono",
        "anonymous pro",
        "fixedsys",
        "terminal",
        "nf ",
        "nerd font mono",
        "nerd font",
        "等宽",
    ];
    lower.ends_with("mono")
        || lower.ends_with("code")
        || MONO_HINTS.iter().any(|hint| lower.contains(hint))
}

fn wide_buf_to_string(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    OsString::from_wide(&buf[..len])
        .to_string_lossy()
        .trim()
        .to_owned()
}

unsafe extern "system" fn enum_font_proc(
    lpelfe: *const LOGFONTW,
    _lpntme: *const TEXTMETRICW,
    _font_type: u32,
    lparam: LPARAM,
) -> i32 {
    if lpelfe.is_null() || lparam == 0 {
        return 1;
    }
    let lf = &*lpelfe;
    let map = &mut *(lparam as *mut BTreeMap<String, FontFlags>);
    let name = wide_buf_to_string(&lf.lfFaceName);
    if name.is_empty() || name.starts_with('@') {
        return 1;
    }

    let entry = map.entry(name.clone()).or_default();
    if (lf.lfPitchAndFamily & 0x03) == FIXED_PITCH as u8 || looks_like_monospace_name(&name) {
        entry.monospace = true;
    }
    let charset = lf.lfCharSet;
    if charset == GB2312_CHARSET as u8
        || charset == CHINESEBIG5_CHARSET as u8
        || charset == SHIFTJIS_CHARSET as u8
        || charset == HANGEUL_CHARSET as u8
        || looks_like_cjk_name(&name)
    {
        entry.supports_cjk = true;
    }
    1
}

pub fn discover_system_fonts() -> Vec<SystemFont> {
    let mut map: BTreeMap<String, FontFlags> = BTreeMap::new();
    unsafe {
        let hdc = GetDC(std::ptr::null_mut());
        if !hdc.is_null() {
            let mut lf: LOGFONTW = std::mem::zeroed();
            lf.lfCharSet = DEFAULT_CHARSET as u8;
            EnumFontFamiliesExW(
                hdc,
                &lf,
                Some(enum_font_proc),
                (&mut map as *mut BTreeMap<String, FontFlags>) as LPARAM,
                0,
            );
            ReleaseDC(std::ptr::null_mut(), hdc);
        }
    }

    let mut fonts: Vec<SystemFont> = map
        .into_iter()
        .map(|(family, flags)| SystemFont {
            family,
            monospace: flags.monospace,
            supports_cjk: flags.supports_cjk,
        })
        .collect();

    fonts.sort_by(|a, b| a.family.to_lowercase().cmp(&b.family.to_lowercase()));
    fonts
}

#[tauri::command]
pub fn list_system_fonts() -> Vec<SystemFont> {
    discover_system_fonts()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovers_windows_system_fonts() {
        let fonts = discover_system_fonts();
        assert!(!fonts.is_empty(), "expected installed Windows fonts");
        assert!(
            fonts.iter().all(|f| !f.family.starts_with('@') && !f.family.is_empty()),
            "vertical @ fonts should be filtered out"
        );
        assert!(
            fonts.iter().any(|f| f.family.eq_ignore_ascii_case("Consolas") && f.monospace),
            "expected Consolas to be discovered as monospace"
        );
    }
}
