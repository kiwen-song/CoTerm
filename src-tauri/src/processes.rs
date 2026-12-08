use std::collections::{BTreeSet, HashSet};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE},
    System::{
        Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
            TH32CS_SNAPPROCESS,
        },
        JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        },
        Threading::{OpenProcess, TerminateProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE},
    },
};

pub struct JobObject(HANDLE);

// SAFETY: A Windows Job Object kernel handle can be used and closed from any thread.
unsafe impl Send for JobObject {}
unsafe impl Sync for JobObject {}

impl JobObject {
    pub fn assign_process(pid: u32) -> Option<Self> {
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() {
                return None;
            }
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let configured = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                (&raw const info).cast(),
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if configured == 0 {
                CloseHandle(job);
                return None;
            }
            let process = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
            if process.is_null() {
                CloseHandle(job);
                return None;
            }
            let assigned = AssignProcessToJobObject(job, process);
            CloseHandle(process);
            if assigned == 0 {
                CloseHandle(job);
                return None;
            }
            Some(Self(job))
        }
    }

    pub fn terminate(&self) {
        unsafe {
            TerminateJobObject(self.0, 1);
        }
    }
}

impl Drop for JobObject {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}

pub struct ProcessEntry {
    pid: u32,
    parent: u32,
    name: String,
}

pub fn snapshot() -> Result<Vec<ProcessEntry>, String> {
    unsafe {
        let handle = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if handle == INVALID_HANDLE_VALUE {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(handle, &mut entry) == 0 {
            let error = std::io::Error::last_os_error().to_string();
            CloseHandle(handle);
            return Err(error);
        }
        let mut entries = Vec::new();
        loop {
            let len = entry
                .szExeFile
                .iter()
                .position(|c| *c == 0)
                .unwrap_or(entry.szExeFile.len());
            entries.push(ProcessEntry {
                pid: entry.th32ProcessID,
                parent: entry.th32ParentProcessID,
                name: String::from_utf16_lossy(&entry.szExeFile[..len]),
            });
            if Process32NextW(handle, &mut entry) == 0 {
                break;
            }
        }
        CloseHandle(handle);
        Ok(entries)
    }
}

pub fn descendant_pids(root: u32, entries: &[ProcessEntry]) -> Vec<u32> {
    let mut pending = vec![root];
    let mut visited = HashSet::from([root]);
    let mut pids = Vec::new();
    while let Some(parent) = pending.pop() {
        for entry in entries.iter().filter(|entry| entry.parent == parent) {
            if !visited.insert(entry.pid) {
                continue;
            }
            pending.push(entry.pid);
            if !matches!(
                entry.name.to_ascii_lowercase().as_str(),
                "conhost.exe" | "openconsole.exe"
            ) {
                pids.push(entry.pid);
            }
        }
    }
    pids
}

pub fn terminate_tree(root: u32) {
    if let Ok(entries) = snapshot() {
        for pid in descendant_pids(root, &entries) {
            unsafe {
                let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
                if !handle.is_null() {
                    TerminateProcess(handle, 1);
                    CloseHandle(handle);
                }
            }
        }
    }
    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE, 0, root);
        if !handle.is_null() {
            TerminateProcess(handle, 1);
            CloseHandle(handle);
        }
    }
}

pub fn descendant_names(root: u32, entries: &[ProcessEntry]) -> Vec<String> {
    let mut pending = vec![root];
    let mut visited = HashSet::from([root]);
    let mut names = BTreeSet::new();
    while let Some(parent) = pending.pop() {
        for entry in entries.iter().filter(|entry| entry.parent == parent) {
            if !visited.insert(entry.pid) {
                continue;
            }
            pending.push(entry.pid);
            if !matches!(
                entry.name.to_ascii_lowercase().as_str(),
                "conhost.exe" | "openconsole.exe"
            ) {
                names.insert(entry.name.clone());
            }
        }
    }
    names.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{os::windows::process::CommandExt, process::Command, time::Duration};

    #[test]
    fn finds_a_real_child_process() {
        let mut child = Command::new("ping.exe")
            .args(["-n", "30", "127.0.0.1"])
            .creation_flags(0x0800_0000)
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let result = snapshot().map(|entries| descendant_names(std::process::id(), &entries));
        let _ = child.kill();
        let _ = child.wait();
        assert!(result
            .unwrap()
            .iter()
            .any(|name| name.eq_ignore_ascii_case("ping.exe")));
    }

    #[test]
    fn traverses_console_helpers_and_deduplicates_names() {
        let entry = |pid, parent, name: &str| ProcessEntry {
            pid,
            parent,
            name: name.into(),
        };
        let entries = vec![
            entry(2, 1, "conhost.exe"),
            entry(3, 2, "node.exe"),
            entry(4, 1, "node.exe"),
            entry(5, 99, "unrelated.exe"),
            entry(1, 4, "shell.exe"),
        ];
        assert_eq!(descendant_names(1, &entries), vec!["node.exe"]);
    }

    #[test]
    fn job_object_terminates_detached_descendants() {
        let temp = std::env::temp_dir().join(format!("coterm-job-test-{}", std::process::id()));
        let _ = std::fs::remove_file(&temp);
        let script = format!(
            "Start-Process ping.exe -ArgumentList '-n','30','127.0.0.1' -WindowStyle Hidden -PassThru | ForEach-Object {{ Set-Content -LiteralPath '{}' -Value $_.Id }}; Start-Sleep -Seconds 30",
            temp.display()
        );
        let mut parent = Command::new("powershell.exe")
            .args(["-NoLogo", "-NoProfile", "-Command", &script])
            .creation_flags(0x0800_0000)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let job = JobObject::assign_process(parent.id()).expect("assign job object");
        let mut child_pid = None;
        for _ in 0..100 {
            if let Ok(text) = std::fs::read_to_string(&temp) {
                if let Ok(pid) = text.trim().parse::<u32>() {
                    child_pid = Some(pid);
                    break;
                }
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let child_pid = child_pid.expect("detached child pid written");
        job.terminate();
        let _ = parent.wait();
        let entries = snapshot().unwrap();
        let _ = std::fs::remove_file(&temp);
        assert!(
            !entries.iter().any(|entry| entry.pid == child_pid),
            "detached child {child_pid} survived JobObject::terminate"
        );
    }
}
