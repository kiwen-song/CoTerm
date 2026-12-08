use crate::{processes, shell};
use portable_pty::{native_pty_system, ChildKiller, MasterPty, PtySize};
use std::{
    collections::{HashMap, VecDeque},
    io::{self, Read, Write},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex,
    },
    thread,
};
use tauri::{
    ipc::{Channel, InvokeBody, InvokeResponseBody, Request},
    State,
};

const READ_SIZE: usize = 32 * 1024;
const OUTPUT_LIMIT: usize = 512 * 1024;
const WRITE_CHUNK: usize = 4096;

#[derive(Default)]
struct OutputState {
    pending: usize,
    closed: bool,
}

#[derive(Default)]
struct OutputWindow {
    state: Mutex<OutputState>,
    changed: Condvar,
}

impl OutputWindow {
    // The renderer returns credit after xterm has parsed these bytes.
    fn reserve(&self, bytes: usize) -> bool {
        let mut state = self
            .changed
            .wait_while(self.state.lock().unwrap(), |state| {
                !state.closed && state.pending + bytes > OUTPUT_LIMIT
            })
            .unwrap();
        if state.closed {
            return false;
        }
        state.pending += bytes;
        true
    }

    fn acknowledge(&self, bytes: usize) {
        let mut state = self.state.lock().unwrap();
        state.pending = state.pending.saturating_sub(bytes);
        self.changed.notify_one();
    }

    fn close(&self) {
        self.state.lock().unwrap().closed = true;
        self.changed.notify_all();
    }
}

#[derive(Default)]
struct WriteState {
    queue: VecDeque<Vec<u8>>,
    closed: bool,
}

#[derive(Default)]
struct WriteQueue {
    state: Mutex<WriteState>,
    ready: Condvar,
}

impl WriteQueue {
    fn push(&self, data: Vec<u8>) {
        if data.is_empty() {
            return;
        }
        let mut state = self.state.lock().unwrap();
        if state.closed {
            return;
        }
        // Ctrl+C cancels queued large-paste chunks so interrupts are never starved.
        if data == [0x03] {
            state.queue.clear();
            state.queue.push_front(data);
        } else if data.len() > WRITE_CHUNK {
            for chunk in data.chunks(WRITE_CHUNK) {
                state.queue.push_back(chunk.to_vec());
            }
        } else {
            state.queue.push_back(data);
        }
        self.ready.notify_one();
    }

    fn pop(&self) -> Option<Vec<u8>> {
        let mut state = self
            .ready
            .wait_while(self.state.lock().unwrap(), |s| {
                !s.closed && s.queue.is_empty()
            })
            .unwrap();
        if state.closed && state.queue.is_empty() {
            return None;
        }
        state.queue.pop_front()
    }

    fn close(&self) {
        let mut state = self.state.lock().unwrap();
        state.closed = true;
        state.queue.clear();
        self.ready.notify_all();
    }
}

struct Session {
    pid: Option<u32>,
    job: Option<processes::JobObject>,
    running: AtomicBool,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    input: WriteQueue,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    output: OutputWindow,
}

impl Session {
    fn stop(&self) {
        self.output.close();
        self.input.close();
        if let Some(job) = &self.job {
            job.terminate();
        }
        if let Some(pid) = self.pid {
            processes::terminate_tree(pid);
        }
        let _ = self.killer.lock().unwrap().kill();
    }
}

#[derive(Default)]
struct Registry {
    generation: u64,
    sessions: HashMap<String, Arc<Session>>,
}

#[derive(Clone, Default)]
pub struct Terminals(Arc<Mutex<Registry>>);

impl Terminals {
    fn get(&self, id: &str) -> Result<Arc<Session>, String> {
        self.0
            .lock()
            .unwrap()
            .sessions
            .get(id)
            .cloned()
            .ok_or_else(|| "Session has closed.".into())
    }

    pub fn close_all(&self) {
        let sessions = {
            let mut registry = self.0.lock().unwrap();
            registry.generation += 1;
            std::mem::take(&mut registry.sessions)
        };
        for session in sessions.into_values() {
            session.stop();
        }
    }
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols: cols.clamp(2, i16::MAX as u16),
        rows: rows.clamp(1, i16::MAX as u16),
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn read_output(
    mut reader: Box<dyn Read + Send>,
    session: &Session,
    channel: &Channel<InvokeResponseBody>,
) -> io::Result<()> {
    let mut buffer = vec![0; READ_SIZE];
    loop {
        let count = match reader.read(&mut buffer) {
            Ok(0) => return Ok(()),
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) if e.kind() == io::ErrorKind::BrokenPipe => return Ok(()),
            Err(e) => return Err(e),
        };
        // Keep draining during ClosePseudoConsole, even if the pane has gone.
        if session.output.reserve(count)
            && channel
                .send(InvokeResponseBody::Raw(buffer[..count].to_vec()))
                .is_err()
        {
            session.stop();
        }
    }
}

#[tauri::command]
pub async fn open_pty(
    id: String,
    profile_id: String,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    output: Channel<InvokeResponseBody>,
    terminals: State<'_, Terminals>,
) -> Result<u32, String> {
    let terminals = terminals.inner().clone();
    let generation = terminals.0.lock().unwrap().generation;
    tauri::async_runtime::spawn_blocking(move || {
        start_session(
            terminals,
            generation,
            id,
            &profile_id,
            cwd.as_deref(),
            size(cols, rows),
            output,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

fn start_session(
    terminals: Terminals,
    generation: u64,
    id: String,
    profile_id: &str,
    cwd: Option<&str>,
    initial_size: PtySize,
    output: Channel<InvokeResponseBody>,
) -> Result<u32, String> {
    let command = shell::build_command(profile_id, cwd)?;
    let pair = native_pty_system()
        .openpty(initial_size)
        .map_err(|e| format!("Could not open ConPTY: {e}"))?;
    let reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let mut writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let mut child = pair
        .slave
        .spawn_command(command)
        .map_err(|e| format!("Could not start shell: {e}"))?;
    drop(pair.slave);

    let pid = child.process_id();
    let job = pid.and_then(processes::JobObject::assign_process);
    let session = Arc::new(Session {
        pid,
        job,
        running: AtomicBool::new(true),
        master: Mutex::new(Some(pair.master)),
        input: WriteQueue::default(),
        killer: Mutex::new(child.clone_killer()),
        output: OutputWindow::default(),
    });
    {
        let mut registry = terminals.0.lock().unwrap();
        if generation != registry.generation || registry.sessions.contains_key(&id) {
            session.stop();
            return Err("Session closed during startup.".into());
        }
        registry.sessions.insert(id.clone(), session.clone());
    }

    let write_session = session.clone();
    thread::spawn(move || {
        while let Some(chunk) = write_session.input.pop() {
            if writer.write_all(&chunk).is_err() {
                break;
            }
        }
    });

    let read_session = session.clone();
    let read_channel = output.clone();
    let pump = thread::spawn(move || {
        let result = read_output(reader, &read_session, &read_channel);
        if result.is_err() {
            read_session.stop();
        }
        result
    });

    thread::spawn(move || {
        let status = child.wait();
        session.running.store(false, Ordering::Release);
        session.input.close();
        // Closing the pseudoconsole releases the output pipe. Its reader is still live.
        let master = session.master.lock().unwrap().take();
        drop(master);
        let read_result = pump.join();
        let error = match read_result {
            Ok(Ok(())) => status.as_ref().err().map(ToString::to_string),
            Ok(Err(error)) => Some(error.to_string()),
            Err(_) => Some("Terminal output stopped unexpectedly.".into()),
        };
        let event =
            serde_json::json!({ "exitCode": status.ok().map(|s| s.exit_code()), "error": error });
        let _ = output.send(InvokeResponseBody::Json(event.to_string()));
        let mut registry = terminals.0.lock().unwrap();
        if registry
            .sessions
            .get(&id)
            .is_some_and(|s| Arc::ptr_eq(s, &session))
        {
            registry.sessions.remove(&id);
        }
    });
    Ok(windows_version::OsVersion::current().build)
}

#[tauri::command]
pub fn write_pty(request: Request<'_>, terminals: State<'_, Terminals>) -> Result<(), String> {
    let id = request
        .headers()
        .get("x-pty-id")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-pty-id header.".to_owned())?;
    let session = terminals.get(id)?;
    let bytes = match request.body() {
        InvokeBody::Raw(raw) => raw.clone(),
        InvokeBody::Json(val) => serde_json::from_value::<Vec<u8>>(val.clone())
            .map_err(|e| format!("Invalid write payload: {e}"))?,
    };
    session.input.push(bytes);
    Ok(())
}

#[tauri::command]
pub async fn resize_pty(
    id: String,
    cols: u16,
    rows: u16,
    terminals: State<'_, Terminals>,
) -> Result<(), String> {
    let session = terminals.get(&id)?;
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(master) = session.master.lock().unwrap().as_ref() {
            master.resize(size(cols, rows)).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn ack_output(id: String, bytes: usize, terminals: State<'_, Terminals>) {
    if let Ok(session) = terminals.get(&id) {
        session.output.acknowledge(bytes);
    }
}

#[tauri::command]
pub fn close_pty(id: String, terminals: State<'_, Terminals>) {
    let session = terminals.0.lock().unwrap().sessions.remove(&id);
    if let Some(session) = session {
        session.stop();
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalProcesses {
    id: String,
    pid: Option<u32>,
    alive: bool,
    processes: Vec<String>,
}

#[tauri::command]
pub async fn terminal_processes(
    ids: Vec<String>,
    terminals: State<'_, Terminals>,
) -> Result<Vec<TerminalProcesses>, String> {
    let terminals = terminals.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let entries = processes::snapshot()?;
        Ok(ids
            .into_iter()
            .map(|id| {
                let session = terminals.get(&id).ok();
                let pid = session.as_ref().and_then(|session| session.pid);
                let alive = session
                    .as_ref()
                    .is_some_and(|session| session.running.load(Ordering::Acquire));
                let names = if alive {
                    pid.map(|pid| processes::descendant_names(pid, &entries))
                        .unwrap_or_default()
                } else {
                    Vec::new()
                };
                TerminalProcesses {
                    id,
                    pid,
                    alive,
                    processes: names,
                }
            })
            .collect())
    })
    .await
    .map_err(|error| error.to_string())?
}
