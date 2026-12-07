use portable_pty::CommandBuilder;
use serde::{Deserialize, Serialize};
use std::{env, path::PathBuf};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Shell {
    Powershell,
    Wsl,
}

fn on_path(exe: &str) -> Option<PathBuf> {
    env::split_paths(&env::var_os("PATH")?)
        .map(|dir| dir.join(exe))
        .find(|path| path.is_file())
}

fn powershell() -> PathBuf {
    on_path("pwsh.exe")
        .or_else(|| {
            let path = PathBuf::from(env::var_os("ProgramFiles")?).join("PowerShell/7/pwsh.exe");
            path.is_file().then_some(path)
        })
        .unwrap_or_else(|| system32().join("WindowsPowerShell/v1.0/powershell.exe"))
}

fn system32() -> PathBuf {
    PathBuf::from(env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()))
        .join("System32")
}

fn starting_directory() -> PathBuf {
    let home = env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .unwrap_or_default();
    let dir = env::current_dir().unwrap_or_else(|_| home.clone());
    if cfg!(debug_assertions) && dir == std::path::Path::new(env!("CARGO_MANIFEST_DIR")) {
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
    powershell_name: String,
    version: &'static str,
}

#[tauri::command]
pub fn desktop_info() -> DesktopInfo {
    DesktopInfo {
        hostname: env::var("COMPUTERNAME").unwrap_or_else(|_| "Windows".into()),
        cwd: starting_directory(),
        powershell_name: powershell()
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        version: env!("CARGO_PKG_VERSION"),
    }
}

impl Shell {
    pub fn command(self) -> Result<CommandBuilder, String> {
        let exe = match self {
            Self::Powershell => powershell(),
            Self::Wsl => on_path("wsl.exe").unwrap_or_else(|| system32().join("wsl.exe")),
        };
        if !exe.is_file() {
            return Err(format!("{} could not be found.", exe.display()));
        }
        let mut command = CommandBuilder::new(exe);
        command.cwd(starting_directory());
        command.env("TERM_PROGRAM", "CoTerm");
        if matches!(self, Self::Powershell) {
            command.args(["-NoLogo", "-NoExit", "-Command", include_str!("prompt.ps1")]);
        }
        Ok(command)
    }
}
