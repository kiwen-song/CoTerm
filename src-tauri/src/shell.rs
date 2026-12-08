use portable_pty::CommandBuilder;
use serde::Serialize;
use std::{
    env,
    ffi::OsStr,
    os::windows::{ffi::OsStrExt, process::CommandExt},
    path::{Component, Path, PathBuf},
    process::Command,
};
use windows_sys::Win32::UI::Shell::ShellExecuteW;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ProfileKind {
    Powershell,
    Cmd,
    GitBash,
    Wsl,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellProfile {
    pub id: String,
    pub name: String,
    pub kind: ProfileKind,
    pub executable: String,
    pub detail: String,
    #[serde(skip_serializing)]
    pub wsl_distro: Option<String>,
}

fn on_path(exe: &str) -> Option<PathBuf> {
    env::split_paths(&env::var_os("PATH")?)
        .map(|dir| dir.join(exe))
        .find(|path| path.is_file())
}

fn system32() -> PathBuf {
    PathBuf::from(env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
        .join("System32")
}

fn powershell_7() -> Option<PathBuf> {
    on_path("pwsh.exe").or_else(|| {
        let path = PathBuf::from(env::var_os("ProgramFiles")?).join("PowerShell/7/pwsh.exe");
        path.is_file().then_some(path)
    })
}

fn windows_powershell() -> Option<PathBuf> {
    let path = system32().join("WindowsPowerShell/v1.0/powershell.exe");
    path.is_file().then_some(path)
}

fn cmd_exe() -> Option<PathBuf> {
    let path = system32().join("cmd.exe");
    path.is_file().then_some(path)
}

fn git_bash() -> Option<PathBuf> {
    let candidates = [
        env::var_os("ProgramFiles").map(|p| PathBuf::from(p).join("Git/bin/bash.exe")),
        env::var_os("ProgramFiles(x86)").map(|p| PathBuf::from(p).join("Git/bin/bash.exe")),
        env::var_os("LocalAppData").map(|p| PathBuf::from(p).join("Programs/Git/bin/bash.exe")),
    ];
    for candidate in candidates.into_iter().flatten() {
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    // Scoop / portable Git puts git.exe in .../cmd/ or .../ucrt64/bin/ or .../mingw64/bin/.
    if let Some(git) = on_path("git.exe") {
        for ancestor in git.ancestors().skip(1).take(3) {
            for rel in ["bin/bash.exe", "usr/bin/bash.exe"] {
                let candidate = ancestor.join(rel);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn wsl_exe() -> Option<PathBuf> {
    on_path("wsl.exe").or_else(|| {
        let p = system32().join("wsl.exe");
        p.is_file().then_some(p)
    })
}

fn decode_wsl_output(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    // `wsl.exe -l -q` emits UTF-16LE unless WSL_UTF8=1 is honored by the installed WSL build.
    let looks_utf16 = bytes.len() >= 2 && bytes.len() % 2 == 0 && bytes.contains(&0);
    if looks_utf16 {
        let units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    }
}

fn wsl_distros(wsl: &Path) -> Vec<String> {
    let Ok(output) = Command::new(wsl)
        .args(["-l", "-q"])
        .env("WSL_UTF8", "1")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    decode_wsl_output(&output.stdout)
        .lines()
        .map(|l| l.trim().trim_start_matches('\u{feff}'))
        .filter(|l| !l.is_empty())
        .map(ToOwned::to_owned)
        .collect()
}

pub fn discover_profiles() -> Vec<ShellProfile> {
    let mut profiles = Vec::new();

    if let Some(pwsh) = powershell_7() {
        profiles.push(ShellProfile {
            id: "pwsh".into(),
            name: "PowerShell 7".into(),
            kind: ProfileKind::Powershell,
            executable: pwsh.to_string_lossy().into_owned(),
            detail: "pwsh.exe".into(),
            wsl_distro: None,
        });
    }

    if let Some(ps) = windows_powershell() {
        profiles.push(ShellProfile {
            id: "powershell".into(),
            name: "Windows PowerShell".into(),
            kind: ProfileKind::Powershell,
            executable: ps.to_string_lossy().into_owned(),
            detail: "powershell.exe".into(),
            wsl_distro: None,
        });
    }

    if let Some(cmd) = cmd_exe() {
        profiles.push(ShellProfile {
            id: "cmd".into(),
            name: "Command Prompt".into(),
            kind: ProfileKind::Cmd,
            executable: cmd.to_string_lossy().into_owned(),
            detail: "cmd.exe".into(),
            wsl_distro: None,
        });
    }

    if let Some(bash) = git_bash() {
        profiles.push(ShellProfile {
            id: "git-bash".into(),
            name: "Git Bash".into(),
            kind: ProfileKind::GitBash,
            executable: bash.to_string_lossy().into_owned(),
            detail: "bash.exe · Git for Windows".into(),
            wsl_distro: None,
        });
    }

    if let Some(wsl) = wsl_exe() {
        let exe = wsl.to_string_lossy().into_owned();
        let distros = wsl_distros(&wsl);
        if distros.is_empty() {
            profiles.push(ShellProfile {
                id: "wsl".into(),
                name: "WSL".into(),
                kind: ProfileKind::Wsl,
                executable: exe,
                detail: "wsl.exe · Default distribution".into(),
                wsl_distro: None,
            });
        } else {
            for (idx, distro) in distros.into_iter().enumerate() {
                let id = format!("wsl:{distro}");
                let detail = if idx == 0 {
                    format!("wsl.exe · {distro} (default)")
                } else {
                    format!("wsl.exe · {distro}")
                };
                profiles.push(ShellProfile {
                    id,
                    name: distro.clone(),
                    kind: ProfileKind::Wsl,
                    executable: exe.clone(),
                    detail,
                    wsl_distro: Some(distro),
                });
            }
        }
    }

    profiles
}

pub fn starting_directory() -> PathBuf {
    let home = env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_default();
    let dir = env::current_dir().unwrap_or_else(|_| home.clone());
    if cfg!(debug_assertions) && dir == Path::new(env!("CARGO_MANIFEST_DIR")) {
        return dir.parent().unwrap_or(&dir).to_owned();
    }
    if dir == system32() && home.is_dir() {
        home
    } else {
        dir
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopInfo {
    hostname: String,
    cwd: PathBuf,
    version: &'static str,
    profiles: Vec<ShellProfile>,
    default_profile_id: String,
}

#[tauri::command]
pub fn desktop_info() -> DesktopInfo {
    let profiles = discover_profiles();
    let default_profile_id = profiles
        .first()
        .map(|p| p.id.clone())
        .unwrap_or_else(|| "powershell".into());
    DesktopInfo {
        hostname: env::var("COMPUTERNAME").unwrap_or_else(|_| "Windows".into()),
        cwd: starting_directory(),
        version: env!("CARGO_PKG_VERSION"),
        profiles,
        default_profile_id,
    }
}

fn find_profile(profile_id: &str) -> Result<ShellProfile, String> {
    let profiles = discover_profiles();
    if let Some(found) = profiles.iter().find(|p| p.id == profile_id) {
        return Ok(found.clone());
    }
    // Backwards-compatible fallback for legacy ids ('powershell' -> 'pwsh' if missing, 'wsl' -> first wsl)
    if profile_id == "wsl" {
        if let Some(first_wsl) = profiles.iter().find(|p| p.kind == ProfileKind::Wsl) {
            return Ok(first_wsl.clone());
        }
    }
    if profile_id == "powershell" {
        if let Some(first_ps) = profiles.iter().find(|p| p.kind == ProfileKind::Powershell) {
            return Ok(first_ps.clone());
        }
    }
    profiles
        .into_iter()
        .next()
        .ok_or_else(|| format!("Shell profile '{profile_id}' could not be found."))
}

pub fn build_command(profile_id: &str, cwd: Option<&str>) -> Result<CommandBuilder, String> {
    let profile = find_profile(profile_id)?;
    let exe = PathBuf::from(&profile.executable);
    if !exe.is_file() {
        return Err(format!("{} could not be found.", exe.display()));
    }
    let mut command = CommandBuilder::new(exe);
    let trimmed_cwd = cwd.map(str::trim).filter(|s| !s.is_empty());

    // Resolve working directory cleanly across Windows and WSL paths.
    let mut wsl_cd: Option<String> = None;
    let win_cwd = match trimmed_cwd {
        Some(path) if profile.kind == ProfileKind::Wsl && path.starts_with('/') => {
            wsl_cd = Some(path.to_owned());
            starting_directory()
        }
        Some(path) if Path::new(path).is_dir() => PathBuf::from(path),
        _ => starting_directory(),
    };

    command.cwd(win_cwd);
    command.env("TERM_PROGRAM", "CoTerm");

    match profile.kind {
        ProfileKind::Powershell => {
            command.args(["-NoLogo", "-NoExit", "-Command", include_str!("prompt.ps1")]);
        }
        ProfileKind::Cmd => {}
        ProfileKind::GitBash => {
            command.args(["--login", "-i"]);
        }
        ProfileKind::Wsl => {
            if let Some(distro) = profile.wsl_distro {
                command.args(["-d", &distro]);
            }
            if let Some(linux_dir) = wsl_cd {
                command.args(["--cd", &linux_dir]);
            }
        }
    }
    Ok(command)
}

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn strip_line_suffix(raw: &str) -> &str {
    // Strip trailing :line or :line:col (e.g., src/App.tsx:42:10)
    let mut s = raw;
    if let Some((prefix, tail)) = s.rsplit_once(':') {
        if !tail.is_empty() && tail.chars().all(|c| c.is_ascii_digit()) {
            s = prefix;
            if let Some((prefix2, tail2)) = s.rsplit_once(':') {
                if !tail2.is_empty() && tail2.chars().all(|c| c.is_ascii_digit()) && prefix2.len() > 2 {
                    s = prefix2;
                }
            }
        }
    }
    s
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryListing {
    pub base_dir: String,
    pub parent_dir: Option<String>,
    pub entries: Vec<DirEntryInfo>,
}

fn resolve_base_dir(cwd: Option<&str>) -> PathBuf {
    if let Some(raw) = cwd.map(str::trim).filter(|s| !s.is_empty()) {
        let candidate = PathBuf::from(raw);
        if candidate.is_dir() {
            return candidate;
        }
    }
    starting_directory()
}

fn expand_home(raw: &str) -> PathBuf {
    if raw == "~" {
        return env::var_os("USERPROFILE")
            .or_else(|| env::var_os("HOME"))
            .map(PathBuf::from)
            .unwrap_or_else(starting_directory);
    }
    if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        let home = env::var_os("USERPROFILE")
            .or_else(|| env::var_os("HOME"))
            .map(PathBuf::from)
            .unwrap_or_else(starting_directory);
        return home.join(rest);
    }
    PathBuf::from(raw)
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if matches!(out.components().next_back(), Some(Component::Normal(_))) {
                    out.pop();
                } else if !matches!(
                    out.components().next_back(),
                    Some(Component::RootDir | Component::Prefix(_))
                ) {
                    out.push(comp);
                }
            }
            other => out.push(other),
        }
    }
    out
}

fn is_drive_only(s: &str) -> bool {
    let bytes = s.as_bytes();
    bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

pub fn list_directory_impl(
    cwd: Option<&str>,
    query: Option<&str>,
    dirs_only: bool,
) -> Result<DirectoryListing, String> {
    let fallback_base = resolve_base_dir(cwd);
    let raw_query = query.unwrap_or("").trim();

    let (target_dir, prefix) = if raw_query.is_empty() || raw_query == "." {
        (fallback_base, String::new())
    } else if raw_query == "~" {
        (expand_home("~"), String::new())
    } else if raw_query == ".." {
        (normalize_lexical(&fallback_base.join("..")), String::new())
    } else if is_drive_only(raw_query) {
        (PathBuf::from(format!("{raw_query}\\")), String::new())
    } else {
        let normalized = raw_query.replace('/', "\\");
        let expanded = expand_home(&normalized);
        let ends_with_sep = normalized.ends_with('\\');
        if ends_with_sep {
            let dir = if expanded.is_absolute() {
                expanded
            } else {
                fallback_base.join(&expanded)
            };
            (normalize_lexical(&dir), String::new())
        } else if normalized.contains('\\') {
            let full = if expanded.is_absolute() {
                expanded
            } else {
                fallback_base.join(&expanded)
            };
            if normalized.ends_with("\\..") || normalized.ends_with("\\.") {
                (normalize_lexical(&full), String::new())
            } else {
                let parent = full
                    .parent()
                    .map(normalize_lexical)
                    .unwrap_or_else(|| fallback_base.clone());
                let name = full
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                (parent, name)
            }
        } else {
            (fallback_base, raw_query.to_owned())
        }
    };

    if !target_dir.is_dir() {
        return Ok(DirectoryListing {
            base_dir: target_dir.to_string_lossy().into_owned(),
            parent_dir: target_dir.parent().map(|p| p.to_string_lossy().into_owned()),
            entries: Vec::new(),
        });
    }

    let prefix_lower = prefix.to_lowercase();
    let mut entries = Vec::new();
    let read_dir = std::fs::read_dir(&target_dir).map_err(|e| e.to_string())?;
    for item in read_dir.flatten() {
        let name = item.file_name().to_string_lossy().into_owned();
        if !prefix_lower.is_empty() && !name.to_lowercase().contains(&prefix_lower) {
            continue;
        }
        let path = item.path();
        let is_dir = item
            .file_type()
            .map(|ft| {
                if ft.is_dir() {
                    true
                } else if ft.is_symlink() || !ft.is_file() {
                    path.is_dir()
                } else {
                    false
                }
            })
            .unwrap_or_else(|_| path.is_dir());
        if dirs_only && !is_dir {
            continue;
        }
        entries.push(DirEntryInfo {
            name,
            path: path.to_string_lossy().into_owned(),
            is_dir,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    entries.truncate(150);

    Ok(DirectoryListing {
        base_dir: target_dir.to_string_lossy().into_owned(),
        parent_dir: target_dir.parent().map(|p| p.to_string_lossy().into_owned()),
        entries,
    })
}

#[tauri::command]
pub fn list_directory(
    cwd: Option<String>,
    query: Option<String>,
    dirs_only: bool,
) -> Result<DirectoryListing, String> {
    list_directory_impl(cwd.as_deref(), query.as_deref(), dirs_only)
}

#[tauri::command]
pub fn open_external(target: String, cwd: Option<String>) -> Result<(), String> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err("Empty target.".into());
    }

    let resolved = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_owned()
    } else {
        let stripped = strip_line_suffix(trimmed);
        let candidate = PathBuf::from(stripped);
        let path = if candidate.is_absolute() {
            candidate
        } else if let Some(base) = cwd.as_deref().filter(|s| !s.trim().is_empty()) {
            PathBuf::from(base).join(candidate)
        } else {
            starting_directory().join(candidate)
        };
        if !path.exists() {
            return Err(format!("Path does not exist: {}", path.display()));
        }
        path.to_string_lossy().into_owned()
    };

    let verb = to_wide("open");
    let file = to_wide(&resolved);
    let rc = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    };
    if (rc as isize) <= 32 {
        Err(format!("Could not open target (ShellExecuteW code {}).", rc as isize))
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf16le_wsl_output() {
        let utf16: Vec<u8> = "Ubuntu-24.04-LTS\r\n"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        assert_eq!(decode_wsl_output(&utf16), "Ubuntu-24.04-LTS\r\n");
    }

    #[test]
    fn decodes_utf8_wsl_output() {
        assert_eq!(decode_wsl_output(b"Ubuntu-24.04-LTS\n"), "Ubuntu-24.04-LTS\n");
    }

    #[test]
    fn strips_line_and_column_suffixes() {
        assert_eq!(strip_line_suffix("src/App.tsx:42:10"), "src/App.tsx");
        assert_eq!(strip_line_suffix("C:\\CoTerm\\src\\main.rs:12"), "C:\\CoTerm\\src\\main.rs");
        assert_eq!(strip_line_suffix("C:\\CoTerm\\README.md"), "C:\\CoTerm\\README.md");
    }

    #[test]
    fn discovers_windows_profiles() {
        let profiles = discover_profiles();
        assert!(!profiles.is_empty());
        assert!(profiles.iter().any(|p| p.kind == ProfileKind::Cmd));
    }

    #[test]
    fn lists_directory_entries_and_filters_dirs() {
        let root = std::env::temp_dir().join(format!("coterm-dir-test-{}", std::process::id()));
        let sub = root.join("sub_alpha");
        let unicode_sub = root.join("ÜberFolder");
        let file = root.join("note.txt");
        let junction = root.join("link_alpha");
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::create_dir_all(&unicode_sub).unwrap();
        std::fs::write(&file, "hi").unwrap();

        let status = Command::new("cmd.exe")
            .args([
                "/C",
                "mklink",
                "/J",
                junction.to_str().unwrap(),
                sub.to_str().unwrap(),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .unwrap();
        assert!(status.success());

        let all = list_directory_impl(Some(root.to_str().unwrap()), None, false).unwrap();
        assert_eq!(all.entries.len(), 4);
        assert!(all.entries.iter().any(|e| e.name == "link_alpha" && e.is_dir));

        let dirs = list_directory_impl(Some(root.to_str().unwrap()), Some("alpha"), true).unwrap();
        assert_eq!(dirs.entries.len(), 2);
        assert!(dirs.entries.iter().any(|e| e.name == "sub_alpha" && e.is_dir));
        assert!(dirs.entries.iter().any(|e| e.name == "link_alpha" && e.is_dir));

        let unicode = list_directory_impl(Some(root.to_str().unwrap()), Some("über"), true).unwrap();
        assert_eq!(unicode.entries.len(), 1);
        assert_eq!(unicode.entries[0].name, "ÜberFolder");

        let parent = list_directory_impl(Some(sub.to_str().unwrap()), Some(".."), true).unwrap();
        assert_eq!(PathBuf::from(&parent.base_dir), root);
        assert!(parent.entries.iter().any(|e| e.name == "sub_alpha"));

        let rel_parent = list_directory_impl(Some(root.to_str().unwrap()), Some("sub_alpha\\.."), true).unwrap();
        assert_eq!(PathBuf::from(&rel_parent.base_dir), root);
        assert!(rel_parent.entries.iter().any(|e| e.name == "sub_alpha"));

        let home = list_directory_impl(Some(root.to_str().unwrap()), Some("~"), true).unwrap();
        assert_eq!(PathBuf::from(&home.base_dir), expand_home("~"));

        let drive = list_directory_impl(Some(root.to_str().unwrap()), Some("C:"), true).unwrap();
        assert_eq!(drive.base_dir, "C:\\");
        assert!(!drive.entries.is_empty());

        let _ = std::fs::remove_dir_all(&root);
    }
}
