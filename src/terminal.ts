import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { FitAddon } from '@xterm/addon-fit';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import type { Shell } from './model';

type ExitMessage = { exitCode: number | null; error: string | null };
type Size = { cols: number; rows: number };

export function attachTerminal(
  host: HTMLElement,
  shell: Shell,
  onExit: (message: string) => void,
  onDirectory: (cwd: string) => void,
) {
  const terminal = new Terminal({
    allowProposedApi: true,
    fontFamily: '"Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace',
    fontSize: 16,
    lineHeight: 1.15,
    cursorStyle: 'block',
    cursorInactiveStyle: 'outline',
    cursorBlink: true,
    scrollback: 10000,
    theme: {
      background: '#0b0d10', foreground: '#e3e3e3', cursor: '#eeeeee', cursorAccent: '#0b0d10',
      selectionBackground: '#47494c', black: '#262626', brightBlack: '#787878',
      red: '#df8383', green: '#9bbb8c', yellow: '#dbc38c', blue: '#83a8da',
      magenta: '#c7a4ca', cyan: '#8fbfbd', white: '#d4d4d4',
      brightRed: '#f19a9a', brightGreen: '#b2d5a4', brightYellow: '#e9d09c',
      brightBlue: '#a1c0e7', brightMagenta: '#d9b8dc', brightCyan: '#aad3d1', brightWhite: '#ffffff',
    },
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.loadAddon(new Unicode11Addon());
  terminal.unicode.activeVersion = '11';
  terminal.open(host);
  const webgl = new WebglAddon();
  try {
    terminal.loadAddon(webgl);
    webgl.onContextLoss(() => webgl.dispose());
  } catch {
    webgl.dispose();
  }

  const fitView = () => {
    if (host.clientWidth && host.clientHeight) fit.fit();
  };
  fitView();
  let frame = 0;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fitView);
  });
  observer.observe(host);

  // OSC 9;9 is emitted by our PowerShell prompt; OSC 7 is used by GNU/Linux shells.
  terminal.parser.registerOscHandler(9, (data) => {
    if (!data.startsWith('9;')) return false;
    onDirectory(data.slice(2).replace(/^"|"$/g, ''));
    return true;
  });
  terminal.parser.registerOscHandler(7, (data) => {
    try {
      const url = new URL(data);
      if (url.protocol !== 'file:') return false;
      onDirectory(decodeURIComponent(url.pathname));
      return true;
    } catch { return false; }
  });

  const id = crypto.randomUUID();
  let disposed = false;
  let ended = false;
  let connected = false;
  let ackTimer: number | undefined;
  let parsedBytes = 0;
  let pendingSize: Size | undefined;
  let resizing = false;

  function finish(message: string) {
    if (disposed || ended) return;
    ended = true;
    terminal.options.disableStdin = true;
    onExit(message);
  }

  function fail(error: unknown) {
    if (disposed || ended) return;
    finish(String(error));
    if (connected) void invoke('close_pty', { id });
  }

  function acknowledge() {
    window.clearTimeout(ackTimer);
    ackTimer = undefined;
    if (disposed || !parsedBytes) return;
    const bytes = parsedBytes;
    parsedBytes = 0;
    void invoke('ack_output', { id, bytes }).catch(fail);
  }

  async function resize(size: Size) {
    pendingSize = size;
    if (resizing || !connected) return;
    resizing = true;
    try {
      while (pendingSize && !disposed && !ended) {
        const next = pendingSize;
        pendingSize = undefined;
        await invoke('resize_pty', { id, ...next });
      }
    } catch (error) { fail(error); }
    finally { resizing = false; }
  }

  async function connect() {
    if (!isTauri()) {
      finish('Open the desktop terminal with npm run tauri dev.');
      return;
    }
    const output = new Channel<ArrayBuffer | ExitMessage>((message) => {
      if (disposed) return;
      if (message instanceof ArrayBuffer) {
        const bytes = message.byteLength;
        // xterm decodes across chunk boundaries, including split UTF-8 characters.
        terminal.write(new Uint8Array(message), () => {
          if (disposed) return;
          parsedBytes += bytes;
          if (parsedBytes >= 64 * 1024) acknowledge();
          else ackTimer ??= window.setTimeout(acknowledge, 16);
        });
      } else {
        finish(message.error ?? `Process exited with code ${message.exitCode ?? 'unknown'}.`);
      }
    });
    const buildNumber = await invoke<number>('open_pty', { id, shell, cols: terminal.cols, rows: terminal.rows, output });
    connected = true;
    if (disposed) await invoke('close_pty', { id });
    else {
      terminal.options.windowsPty = { backend: 'conpty', buildNumber };
      if (pendingSize) await resize(pendingSize);
    }
  }
  let writes = connect().catch(fail);
  const encoder = new TextEncoder();
  function send(bytes: Uint8Array) {
    writes = writes.then(async () => {
      if (disposed || ended) return;
      await invoke('write_pty', { id, data: Array.from(bytes) });
    }).catch(fail);
  }
  terminal.onData((text) => send(encoder.encode(text)));
  terminal.onBinary((data) => send(Uint8Array.from(data, (char) => char.charCodeAt(0))));
  terminal.onResize(resize);
  terminal.attachCustomKeyEventHandler((event) => {
    if (!event.ctrlKey || !event.shiftKey || event.altKey) return true;
    const key = event.key.toLowerCase();
    if (key !== 'c' && key !== 'v') return true;
    if (event.type === 'keydown') {
      if (key === 'c' && terminal.hasSelection()) {
        event.preventDefault();
        void navigator.clipboard.writeText(terminal.getSelection()).catch(() => {});
      }
      // Chromium's native paste event preserves bracketed-paste mode and IME.
    }
    return false;
  });
  return {
    focus() { fitView(); terminal.focus(); },
    dispose() {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(ackTimer);
      if (connected) void invoke('close_pty', { id });
      terminal.dispose();
    },
  };
}
