import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon, type ISearchOptions } from '@xterm/addon-search';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal, type ILink } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import type { TerminalActivityEvent } from './activity';
import { composeTerminalFontFamily } from './fonts';
import { getThemePreset, type TerminalSettings } from './model';

export type ExitInfo = { exitCode: number | null; error: string | null };
type Size = { cols: number; rows: number };

const MAX_ACTIVE_WEBGL = 12;

type WebglSlot = {
  paneId: string;
  addon: WebglAddon;
  lastUsed: number;
};

const webglPool = new Map<string, WebglSlot>();
let webglClock = 0;

function detachWebgl(paneId: string) {
  const slot = webglPool.get(paneId);
  if (!slot) return;
  webglPool.delete(paneId);
  try {
    slot.addon.dispose();
  } catch {
    // Ignore already-disposed addon.
  }
}

function attachWebgl(paneId: string, terminal: Terminal) {
  const existing = webglPool.get(paneId);
  if (existing) {
    existing.lastUsed = ++webglClock;
    return;
  }
  if (webglPool.size >= MAX_ACTIVE_WEBGL) {
    let oldestId: string | undefined;
    let oldestClock = Infinity;
    for (const [id, slot] of webglPool) {
      if (slot.lastUsed < oldestClock) {
        oldestClock = slot.lastUsed;
        oldestId = id;
      }
    }
    if (oldestId) detachWebgl(oldestId);
  }
  const addon = new WebglAddon();
  try {
    terminal.loadAddon(addon);
    const slot: WebglSlot = { paneId, addon, lastUsed: ++webglClock };
    webglPool.set(paneId, slot);
    addon.onContextLoss(() => {
      if (webglPool.get(paneId)?.addon === addon) {
        detachWebgl(paneId);
      }
    });
  } catch {
    try {
      addon.dispose();
    } catch {
      // Ignore fallback disposal errors.
    }
  }
}

const FILE_LINK_RE =
  /(?:[A-Za-z]:\\[^\s"'<>|*?]+|(?:\.\.?\/|\/)[^\s"'<>|*?]+|(?:[A-Za-z0-9._-]+\/)+[A-Za-z0-9._-]+(?::\d+(?::\d+)?)?)/g;

export type SearchMatchState = {
  resultIndex: number;
  resultCount: number;
};

export type AttachTerminalOptions = {
  paneId: string;
  profileId: string;
  cwd?: string;
  settings: TerminalSettings;
  visible: boolean;
  onExit: (info: ExitInfo) => void;
  onActivity: (event: TerminalActivityEvent) => void;
  onDirectory: (cwd: string) => void;
  onTitle: (title: string) => void;
  onSearchResults: (results: SearchMatchState) => void;
  onContextMenu: (x: number, y: number) => void;
  onConfirmPaste: (text: string, accept: () => void) => void;
  onZoomDelta: (delta: number) => void;
};

export type TerminalController = ReturnType<typeof attachTerminal>;

export function attachTerminal(host: HTMLElement, options: AttachTerminalOptions) {
  let currentSettings = options.settings;
  let currentCwd = options.cwd;
  let isVisible = options.visible;

  let currentFontFamily = composeTerminalFontFamily(currentSettings.font);

  const terminal = new Terminal({
    allowProposedApi: true,
    allowTransparency: true,
    fontFamily: currentFontFamily,
    fontSize: currentSettings.font.size,
    lineHeight: currentSettings.font.lineHeight,
    fontWeight: currentSettings.font.weight,
    fontWeightBold: currentSettings.font.boldWeight,
    letterSpacing: currentSettings.font.letterSpacing,
    cursorStyle: currentSettings.cursorStyle,
    cursorInactiveStyle: 'outline',
    cursorBlink: currentSettings.cursorBlink,
    smoothScrollDuration: 90,
    scrollback: currentSettings.scrollback,
    theme: getThemePreset(currentSettings.themeId).theme,
  });

  const fit = new FitAddon();
  const searchAddon = new SearchAddon();
  const webLinks = new WebLinksAddon((event, uri) => {
    if (!event.ctrlKey) return;
    if (isTauri()) {
      void invoke('open_external', { target: uri, cwd: currentCwd ?? null }).catch(() => {});
    } else {
      window.open(uri, '_blank', 'noopener,noreferrer');
    }
  });

  terminal.loadAddon(fit);
  terminal.loadAddon(new Unicode11Addon());
  terminal.unicode.activeVersion = '11';
  terminal.loadAddon(searchAddon);
  terminal.loadAddon(webLinks);
  terminal.open(host);

  const searchDisp = searchAddon.onDidChangeResults((res) => {
    options.onSearchResults(res ?? { resultIndex: -1, resultCount: 0 });
  });

  const linkProviderDisp = terminal.registerLinkProvider({
    provideLinks(bufferLineNumber, callback) {
      const line = terminal.buffer.active.getLine(bufferLineNumber - 1);
      if (!line) {
        callback(undefined);
        return;
      }
      const text = line.translateToString(true);
      const links: ILink[] = [];
      FILE_LINK_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = FILE_LINK_RE.exec(text)) !== null) {
        const raw = match[0].replace(/[),.;:]+$/, (tail) => (tail.startsWith(':') ? tail : ''));
        if (!raw || raw.startsWith('http://') || raw.startsWith('https://')) continue;
        const startX = match.index + 1;
        const endX = match.index + raw.length;
        links.push({
          range: {
            start: { x: startX, y: bufferLineNumber },
            end: { x: endX, y: bufferLineNumber },
          },
          text: raw,
          activate(event, linkText) {
            if (!event.ctrlKey || !isTauri()) return;
            void invoke('open_external', { target: linkText, cwd: currentCwd ?? null }).catch(() => {});
          },
        });
      }
      callback(links.length ? links : undefined);
    },
  });

  if (isVisible) {
    attachWebgl(options.paneId, terminal);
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

  // OSC 9;9 (PowerShell) & OSC 7 (POSIX/WSL) directory tracking, OSC 133 prompt lifecycle.
  let promptState: 'idle' | 'busy' | 'unknown' = 'unknown';
  let submittedBeforePrompt = false;
  let pendingExitCode: number | undefined;
  terminal.parser.registerOscHandler(9, (data) => {
    if (!data.startsWith('9;')) return false;
    const next = data.slice(2).replace(/^"|"$/g, '');
    currentCwd = next;
    options.onDirectory(next);
    return true;
  });
  terminal.parser.registerOscHandler(133, (data) => {
    const [kind, rawArg] = data.split(';', 2);
    if (kind === 'D') {
      if (rawArg !== undefined && rawArg !== '') {
        const parsed = Number.parseInt(rawArg, 10);
        if (!Number.isNaN(parsed)) pendingExitCode = parsed;
      }
      return true;
    }
    if (kind === 'B') {
      const code = pendingExitCode;
      pendingExitCode = undefined;
      if (promptState === 'unknown' && submittedBeforePrompt) {
        promptState = 'busy';
        submittedBeforePrompt = false;
        options.onActivity({ kind: 'command-start', at: Date.now() });
      } else {
        const wasBusy = promptState === 'busy';
        promptState = 'idle';
        submittedBeforePrompt = false;
        options.onActivity({ kind: 'prompt-ready', exitCode: wasBusy ? (code ?? 0) : undefined, at: Date.now() });
      }
      return true;
    }
    if (kind === 'C') {
      if (promptState === 'unknown') {
        submittedBeforePrompt = true;
      } else if (promptState !== 'busy') {
        promptState = 'busy';
        options.onActivity({ kind: 'command-start', at: Date.now() });
      }
      return true;
    }
    return false;
  });
  terminal.parser.registerOscHandler(7, (data) => {
    try {
      const url = new URL(data);
      if (url.protocol !== 'file:') return false;
      const next = decodeURIComponent(url.pathname);
      currentCwd = next;
      options.onDirectory(next);
      return true;
    } catch {
      return false;
    }
  });
  const titleDisp = terminal.onTitleChange((title) => options.onTitle(title));
  const bellDisp = terminal.onBell(() => options.onActivity({ kind: 'bell', at: Date.now() }));
  terminal.parser.registerOscHandler(7501, (data) => {
    const trimmed = data.trim();
    if (!trimmed) return false;
    let state: 'idle' | 'working' | 'done' | 'blocked' | 'error' | undefined;
    let statusKind: string | undefined;
    let message: string | undefined;
    for (const part of trimmed.split(/[;:]/)) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const key = part.slice(0, eq).trim().toLowerCase();
      const val = part.slice(eq + 1).trim();
      if (key === 'state' && (val === 'idle' || val === 'working' || val === 'done' || val === 'blocked' || val === 'error')) {
        state = val;
      } else if (key === 'kind' && val) {
        statusKind = val;
      } else if (key === 'msg' && val) {
        message = val;
      }
    }
    if (!state) return false;
    options.onActivity({
      kind: 'program-status',
      state,
      statusKind,
      message,
      at: Date.now(),
    });
    return true;
  });

  const sessionId = options.paneId;
  let disposed = false;
  let ended = false;
  let connected = false;
  let ackTimer: number | undefined;
  let parsedBytes = 0;
  let pendingSize: Size | undefined;
  let resizing = false;

  function finish(info: ExitInfo) {
    if (disposed || ended) return;
    ended = true;
    terminal.options.disableStdin = true;
    options.onActivity({ kind: 'exit', exitCode: info.exitCode, error: info.error, at: Date.now() });
    options.onExit(info);
  }

  function fail(error: unknown) {
    if (disposed || ended) return;
    finish({ exitCode: null, error: String(error) });
    if (connected) void invoke('close_pty', { id: sessionId });
  }

  function acknowledge() {
    window.clearTimeout(ackTimer);
    ackTimer = undefined;
    if (disposed || !parsedBytes) return;
    const bytes = parsedBytes;
    parsedBytes = 0;
    void invoke('ack_output', { id: sessionId, bytes }).catch(fail);
  }

  async function resize(size: Size) {
    pendingSize = size;
    if (resizing || !connected) return;
    resizing = true;
    try {
      while (pendingSize && !disposed && !ended) {
        const next = pendingSize;
        pendingSize = undefined;
        await invoke('resize_pty', { id: sessionId, ...next });
      }
    } catch (error) {
      fail(error);
    } finally {
      resizing = false;
    }
  }

  async function connect() {
    if (!isTauri()) {
      finish({ exitCode: null, error: 'Open the desktop terminal with npm run tauri dev.' });
      return;
    }
    const output = new Channel<ArrayBuffer | ExitInfo>((message) => {
      if (disposed) return;
      if (message instanceof ArrayBuffer) {
        const bytes = message.byteLength;
        terminal.write(new Uint8Array(message), () => {
          if (disposed) return;
          parsedBytes += bytes;
          if (parsedBytes >= 64 * 1024) acknowledge();
          else ackTimer ??= window.setTimeout(acknowledge, 16);
        });
      } else {
        finish(message);
      }
    });
    const buildNumber = await invoke<number>('open_pty', {
      id: sessionId,
      profileId: options.profileId,
      cwd: options.cwd ?? null,
      cols: terminal.cols,
      rows: terminal.rows,
      output,
    });
    connected = true;
    if (disposed) {
      await invoke('close_pty', { id: sessionId });
    } else {
      terminal.options.windowsPty = { backend: 'conpty', buildNumber };
      if (pendingSize) await resize(pendingSize);
    }
  }

  let writes = connect().catch(fail);
  const encoder = new TextEncoder();
  function send(bytes: Uint8Array) {
    writes = writes
      .then(async () => {
        if (disposed || ended) return;
        await invoke('write_pty', bytes, { headers: { 'x-pty-id': sessionId } });
      })
      .catch(fail);
  }

  terminal.onData((text) => {
    if ((text === '\r' || text === '\n' || /[\r\n]/.test(text)) && !text.startsWith('\x1b[200~')) {
      if (promptState === 'unknown') {
        submittedBeforePrompt = true;
      } else if (promptState !== 'busy') {
        promptState = 'busy';
        options.onActivity({ kind: 'command-start', at: Date.now() });
      }
    }
    send(encoder.encode(text));
  });
  terminal.onBinary((data) => send(Uint8Array.from(data, (char) => char.charCodeAt(0))));
  terminal.onResize(resize);

  // Copy-on-select: copy once selection settles (avoid spamming clipboard mid-drag).
  let pointerDown = false;
  let copyTimer: number | undefined;
  let lastCopied = '';
  const flushCopyOnSelect = () => {
    window.clearTimeout(copyTimer);
    copyTimer = undefined;
    if (disposed || pointerDown || !currentSettings.copyOnSelect || !terminal.hasSelection()) return;
    const text = terminal.getSelection();
    if (text && text !== lastCopied) {
      lastCopied = text;
      void navigator.clipboard.writeText(text).catch(() => {});
    }
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.button === 0) pointerDown = true;
  };
  const onPointerUp = () => {
    if (!pointerDown) return;
    pointerDown = false;
    window.setTimeout(flushCopyOnSelect, 20);
  };
  host.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);

  const selectionDisp = terminal.onSelectionChange(() => {
    if (!currentSettings.copyOnSelect) return;
    if (!terminal.hasSelection()) {
      lastCopied = '';
      return;
    }
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(flushCopyOnSelect, 70);
  });

  // Right-click context menu.
  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    options.onContextMenu(e.clientX, e.clientY);
  };
  host.addEventListener('contextmenu', onContextMenu);

  // Ctrl+Wheel font zoom.
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.deltaY < 0) options.onZoomDelta(1);
    else if (e.deltaY > 0) options.onZoomDelta(-1);
  };
  host.addEventListener('wheel', onWheel, { passive: false });

  // Multiline paste guard (intercepts Ctrl+Shift+V, Ctrl+V if terminal handles paste, right-click native paste).
  const isMultilinePaste = (text: string) => /[\r\n]/.test(text);

  function handlePasteText(text: string) {
    if (!text || ended || disposed) return;
    if (currentSettings.confirmMultilinePaste && isMultilinePaste(text)) {
      options.onConfirmPaste(text, () => {
        if (!disposed && !ended) {
          terminal.paste(text);
          terminal.focus();
        }
      });
    } else {
      terminal.paste(text);
    }
  }

  const onNativePaste = (e: ClipboardEvent) => {
    const text = e.clipboardData?.getData('text/plain');
    if (text === undefined) return;
    if (currentSettings.confirmMultilinePaste && isMultilinePaste(text)) {
      e.preventDefault();
      e.stopPropagation();
      options.onConfirmPaste(text, () => {
        if (!disposed && !ended) {
          terminal.paste(text);
          terminal.focus();
        }
      });
    }
  };
  terminal.textarea?.addEventListener('paste', onNativePaste, true);

  terminal.attachCustomKeyEventHandler((event) => {
    // Allow app-level Ctrl+Shift+F / Ctrl+Shift+P / Ctrl+Shift+T / W / Alt+Arrow / Ctrl+Alt pane shortcuts to bubble.
    if (event.altKey && !event.ctrlKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      return false;
    }
    if (event.ctrlKey && event.altKey) {
      const k = event.key.toLowerCase();
      if (
        event.key === 'Enter' ||
        k === 'm' ||
        (event.shiftKey &&
          (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '[', ']', '{', '}'].includes(event.key) ||
            ['BracketLeft', 'BracketRight'].includes(event.code)))
      ) {
        return false;
      }
    }
    if (event.ctrlKey && !event.shiftKey && !event.altKey) {
      const k = event.key.toLowerCase();
      if (['=', '+', '-', '0', ',', '.', '/', 'p', 'g'].includes(k)) {
        return false;
      }
    }
    if (event.ctrlKey && event.shiftKey && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === 'c') {
        if (event.type === 'keydown' && terminal.hasSelection()) {
          event.preventDefault();
          void navigator.clipboard.writeText(terminal.getSelection()).catch(() => {});
        }
        return false;
      }
      if (key === 'v') {
        // Chromium's native paste event preserves bracketed-paste & IME; captured above for multiline guard.
        return false;
      }
      if (['a', 'f', 'g', 'i', 'p', 't', 'w', 'z', 'd', 'e', 'o', 'r', 'pageup', 'pagedown'].includes(key)) {
        return false;
      }
    }
    return true;
  });

  let lastSearchKey = '';
  function getSearchDecorations() {
    const style = getComputedStyle(document.documentElement);
    const accent = style.getPropertyValue('--accent').trim() || '#2f6feb';
    const accentText = style.getPropertyValue('--accent-text').trim() || '#6ea1ff';
    const isLight = document.documentElement.dataset.themeMode === 'light';
    return {
      matchBackground: isLight ? 'rgba(15, 18, 24, 0.14)' : 'rgba(255, 255, 255, 0.16)',
      matchBorder: isLight ? 'rgba(15, 18, 24, 0.24)' : 'rgba(255, 255, 255, 0.25)',
      matchOverviewRuler: isLight ? 'rgba(15, 18, 24, 0.35)' : 'rgba(255, 255, 255, 0.35)',
      activeMatchBackground: accent,
      activeMatchBorder: accentText,
      activeMatchColorOverviewRuler: accent,
    };
  }

  function runSearch(direction: 'next' | 'previous', query: string, opts?: ISearchOptions) {
    if (!query) {
      lastSearchKey = '';
      searchAddon.clearDecorations();
      options.onSearchResults({ resultIndex: -1, resultCount: 0 });
      return false;
    }
    const optsKey = `${Boolean(opts?.caseSensitive)}:${Boolean(opts?.regex)}:${Boolean(opts?.wholeWord)}`;
    if (optsKey !== lastSearchKey) {
      // @xterm/addon-search updates lastSearchOptions before checking didOptionsChange; clear cache so toggles re-highlight.
      searchAddon.clearDecorations();
      lastSearchKey = optsKey;
    }
    try {
      const merged = { decorations: getSearchDecorations(), ...opts };
      return direction === 'next' ? searchAddon.findNext(query, merged) : searchAddon.findPrevious(query, merged);
    } catch {
      searchAddon.clearDecorations();
      options.onSearchResults({ resultIndex: -1, resultCount: 0 });
      return false;
    }
  }

  return {
    closeState(): 'idle' | 'busy' | 'unknown' | 'exited' {
      return ended || disposed ? 'exited' : promptState;
    },
    focus() {
      fitView();
      terminal.focus();
    },
    setVisible(visible: boolean) {
      if (isVisible === visible || disposed) return;
      isVisible = visible;
      if (visible) {
        attachWebgl(options.paneId, terminal);
        requestAnimationFrame(fitView);
      } else {
        detachWebgl(options.paneId);
      }
    },
    updateSettings(next: TerminalSettings) {
      if (disposed) return;
      const nextFontFamily = composeTerminalFontFamily(next.font);
      const fontChanged =
        nextFontFamily !== currentFontFamily ||
        next.font.size !== currentSettings.font.size ||
        next.font.lineHeight !== currentSettings.font.lineHeight ||
        next.font.weight !== currentSettings.font.weight ||
        next.font.boldWeight !== currentSettings.font.boldWeight ||
        next.font.letterSpacing !== currentSettings.font.letterSpacing;
      const themeChanged = next.themeId !== currentSettings.themeId;
      currentSettings = next;
      currentFontFamily = nextFontFamily;
      terminal.options.fontFamily = nextFontFamily;
      terminal.options.fontSize = next.font.size;
      terminal.options.lineHeight = next.font.lineHeight;
      terminal.options.fontWeight = next.font.weight;
      terminal.options.fontWeightBold = next.font.boldWeight;
      terminal.options.letterSpacing = next.font.letterSpacing;
      terminal.options.cursorStyle = next.cursorStyle;
      terminal.options.cursorBlink = next.cursorBlink;
      terminal.options.scrollback = next.scrollback;
      terminal.options.theme = getThemePreset(next.themeId).theme;
      if (fontChanged || themeChanged) {
        try {
          terminal.clearTextureAtlas();
        } catch {
          // Ignore if renderer is not yet mounted.
        }
      }
      if (fontChanged) fitView();
    },
    hasSelection() {
      return terminal.hasSelection();
    },
    copySelection() {
      if (!terminal.hasSelection()) return;
      const text = terminal.getSelection();
      lastCopied = text;
      void navigator.clipboard.writeText(text).catch(() => {});
    },
    async pasteFromClipboard() {
      try {
        const text = await navigator.clipboard.readText();
        handlePasteText(text);
      } catch {
        // Clipboard read denied.
      }
    },
    selectAll() {
      terminal.selectAll();
    },
    insertText(text: string) {
      if (!disposed && !ended && text) {
        terminal.paste(text);
        terminal.focus();
      }
    },
    sendText(text: string) {
      if (!disposed && !ended && text) {
        if (/[\r\n]/.test(text)) {
          if (promptState === 'unknown') {
            submittedBeforePrompt = true;
          } else if (promptState !== 'busy') {
            promptState = 'busy';
            options.onActivity({ kind: 'command-start', at: Date.now() });
          }
        }
        send(encoder.encode(text));
        terminal.focus();
      }
    },
    clearBuffer() {
      terminal.clear();
    },
    findNext(query: string, opts?: ISearchOptions) {
      return runSearch('next', query, opts);
    },
    findPrevious(query: string, opts?: ISearchOptions) {
      return runSearch('previous', query, opts);
    },
    clearSearch() {
      lastSearchKey = '';
      searchAddon.clearDecorations();
      options.onSearchResults({ resultIndex: -1, resultCount: 0 });
    },
    dispose() {
      disposed = true;
      detachWebgl(options.paneId);
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(ackTimer);
      window.clearTimeout(copyTimer);
      host.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      host.removeEventListener('contextmenu', onContextMenu);
      host.removeEventListener('wheel', onWheel);
      terminal.textarea?.removeEventListener('paste', onNativePaste, true);
      titleDisp.dispose();
      bellDisp.dispose();
      selectionDisp.dispose();
      searchDisp.dispose();
      linkProviderDisp.dispose();
      if (connected) void invoke('close_pty', { id: sessionId });
      terminal.dispose();
    },
  };
}
