import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ActivityModal } from './ActivityModal';
import { markPaneSeen, markPaneUnread, reducePaneActivity, type TerminalActivityEvent } from './activity';
import { AppMenu } from './AppMenu';
import { Sidebar } from './Sidebar';
import { CommandPalette } from './CommandPalette';
import { buildCommands } from './commands';
import { Dialogs, type DialogKind } from './Dialogs';
import {
  balanceLayoutNode,
  collectPaneIds,
  collectTabPaneIds,
  createPane,
  createTab,
  findDirectionalPane,
  splitLayoutNode,
  swapLayoutPanes,
  updateSplitRatio,
  type FocusDirection,
  type SplitDirection,
} from './layout';
import {
  applyAppAppearance,
  availableProfiles,
  createDefaultConfig,
  defaultAppearance,
  defaultTerminalSettings,
  paneLabel,
  panePath,
  readConfig,
  resolveProfile,
  saveConfig,
  tabLabel,
  windowsPathToWsl,
  type AppConfig,
  type Appearance,
  type DesktopInfo,
  type FloatingPaneState,
  type TerminalSettings,
} from './model';
import type { TerminalFontConfig } from './fonts';
import { NavigationModal, type NavModalKind } from './NavigationModal';
import { MovePaneModal, RenamePaneDialog } from './PaneDialogs';
import { PasteConfirmDialog } from './PasteConfirmDialog';
import { SplitView } from './SplitView';
import type { TerminalController } from './terminal';
import { TitleBar, type MenuPosition } from './TitleBar';
import { TabContextMenu } from './TabContextMenu';
import { CloseTasksDialog, RenameTabDialog, type ClosingTask } from './TabDialogs';
import {
  addFloatingPane,
  minimizeAllFloatingPanes,
  movePaneToTab,
  paneIdsForClose,
  removePane,
  removePanes,
  removeTabs,
  reorderTabs,
  toggleFloatPane,
  updateFloatingPane,
  type CloseIntent,
  type WorkspaceState,
} from './workspace';

type MenuState = { position: MenuPosition; closing: boolean };
type DialogState = { kind: DialogKind; closing: boolean };
type PaletteState = { closing: boolean };
type PastePromptState = { text: string; accept: () => void; closing: boolean };

type TerminalProcesses = { id: string; alive: boolean; processes: string[] };

type NavHistoryEntry = { tabId: string; paneId: string };

function compactNavHistory(
  stack: NavHistoryEntry[],
  index: number,
  ws: WorkspaceState,
  closing: ReadonlySet<string>,
): { stack: NavHistoryEntry[]; index: number } {
  const next: NavHistoryEntry[] = [];
  let nextIndex = -1;
  for (let i = 0; i < stack.length; i += 1) {
    const entry = stack[i];
    const tab = ws.tabs.find((t) => t.id === entry.tabId && !closing.has(t.id));
    if (!tab || !collectTabPaneIds(tab).includes(entry.paneId) || !ws.panes[entry.paneId]) continue;
    const prev = next[next.length - 1];
    if (!prev || prev.tabId !== entry.tabId || prev.paneId !== entry.paneId) {
      next.push(entry);
    }
    if (i <= index) nextIndex = next.length - 1;
  }
  if (next.length && nextIndex < 0) nextIndex = 0;
  return { stack: next, index: nextIndex };
}

function reducedMotion(appearance: Appearance) {
  return !appearance.animations || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export default function App() {
  const [config, setConfig] = useState(readConfig);
  const [workspace, setWorkspace] = useState<WorkspaceState>(() => {
    const initial = createTab(config.defaultProfileId);
    return {
      tabs: [initial.tab],
      active: initial.tab.id,
      panes: { [initial.pane.id]: initial.pane },
    };
  });
  const [closingTabs, setClosingTabs] = useState<Set<string>>(() => new Set());
  const [desktop, setDesktop] = useState<DesktopInfo>();
  const [menu, setMenu] = useState<MenuState>();
  const [dialog, setDialog] = useState<DialogState>();
  const [palette, setPalette] = useState<PaletteState>();
  const [pastePrompt, setPastePrompt] = useState<PastePromptState>();
  const [findTrigger, setFindTrigger] = useState<{ paneId: string; seq: number }>();
  const [windowFocused, setWindowFocused] = useState(true);
  const [tabMenu, setTabMenu] = useState<{ tabId: string; x: number; y: number }>();
  const [renameTabId, setRenameTabId] = useState<string>();
  const [renamePaneId, setRenamePaneId] = useState<string>();
  const [movePaneTarget, setMovePaneTarget] = useState<{ tabId: string; paneId: string; closing: boolean }>();
  const [closePrompt, setClosePrompt] = useState<{ intent: CloseIntent; tasks: ClosingTask[] }>();
  const [closeChecking, setCloseChecking] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => config.appearance.defaultTabLayout === 'sidebar');
  const [sidebarMode, setSidebarMode] = useState<'tabs' | 'activity'>('tabs');
  const [activityModal, setActivityModal] = useState<PaletteState>();
  const [navModal, setNavModal] = useState<{ kind: NavModalKind; closing: boolean }>();
  const [navHistoryState, setNavHistoryState] = useState<{ canBack: boolean; canForward: boolean }>({
    canBack: false,
    canForward: false,
  });
  const [processesByPane, setProcessesByPane] = useState<Record<string, string[]>>({});
  const closeRequest = useRef(false);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const closingTabsRef = useRef(closingTabs);
  closingTabsRef.current = closingTabs;
  const navHistory = useRef<{ stack: { tabId: string; paneId: string }[]; index: number; jumping: boolean }>({
    stack: [],
    index: -1,
    jumping: false,
  });

  const controllers = useRef<Map<string, TerminalController>>(new Map());
  const menuTimer = useRef<number | undefined>(undefined);
  const dialogTimer = useRef<number | undefined>(undefined);
  const paletteTimer = useRef<number | undefined>(undefined);
  const activityTimer = useRef<number | undefined>(undefined);
  const navTimer = useRef<number | undefined>(undefined);
  const movePaneTimer = useRef<number | undefined>(undefined);
  const pasteTimer = useRef<number | undefined>(undefined);
  const tabTimers = useRef<Map<string, number>>(new Map());
  const findSeq = useRef(0);

  const { tabs, active, panes } = workspace;
  const liveTabs = tabs.filter((tab) => !closingTabs.has(tab.id));
  const activeTab = liveTabs.find((t) => t.id === active) ?? liveTabs[0];
  const activeTiledPaneIds = activeTab ? collectPaneIds(activeTab.root) : [];
  const activePaneIds = activeTab ? collectTabPaneIds(activeTab) : [];
  const activePaneId = activeTab?.activePaneId ?? activePaneIds[0];
  const activeFloatingPane = activeTab?.floatingPanes?.find((f) => f.paneId === activePaneId);
  const visibleActivePaneId =
    windowFocused && activeTab && !closingTabs.has(activeTab.id)
      ? activeTab.maximizedPaneId && panes[activeTab.maximizedPaneId]
        ? activeTab.maximizedPaneId
        : activePaneId
      : undefined;
  const visibleActivePaneIdRef = useRef(visibleActivePaneId);
  visibleActivePaneIdRef.current = visibleActivePaneId;

  useEffect(() => {
    if (!visibleActivePaneId) return;
    setWorkspace((prev) => {
      const pane = prev.panes[visibleActivePaneId];
      if (!pane) return prev;
      const nextActivity = markPaneSeen(pane.activity);
      if (nextActivity === pane.activity) return prev;
      return { ...prev, panes: { ...prev.panes, [visibleActivePaneId]: { ...pane, activity: nextActivity } } };
    });
  }, [visibleActivePaneId]);

  const livePaneKey = useMemo(() => {
    const ids: string[] = [];
    for (const tab of tabs) {
      if (closingTabs.has(tab.id)) continue;
      for (const paneId of collectTabPaneIds(tab)) {
        const pane = panes[paneId];
        if (pane && !pane.exited && pane.activity.status !== 'exited') ids.push(paneId);
      }
    }
    return ids.join(',');
  }, [tabs, panes, closingTabs]);

  useEffect(() => {
    if (!isTauri() || !livePaneKey) {
      setProcessesByPane((prev) => (Object.keys(prev).length ? {} : prev));
      return;
    }
    const ids = livePaneKey.split(',');
    let cancelled = false;
    const poll = async () => {
      try {
        const rows = await invoke<TerminalProcesses[]>('terminal_processes', { ids });
        if (cancelled) return;
        const next: Record<string, string[]> = {};
        for (const row of rows) {
          if (row.alive && row.processes.length) next[row.id] = row.processes;
        }
        setProcessesByPane((prev) => {
          const prevKeys = Object.keys(prev);
          const nextKeys = Object.keys(next);
          if (
            prevKeys.length === nextKeys.length &&
            nextKeys.every((k) => prev[k]?.length === next[k].length && prev[k].every((p, i) => p === next[k][i]))
          ) {
            return prev;
          }
          return next;
        });
      } catch {
        // Ignore transient snapshot errors.
      }
    };
    void poll();
    const intervalMs = activityModal || (sidebarOpen && sidebarMode === 'activity') ? 1200 : 2000;
    const timer = window.setInterval(() => void poll(), intervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [livePaneKey, activityModal, sidebarOpen, sidebarMode]);

  useEffect(() => {
    if (!activeTab || !activePaneId || closingTabs.has(activeTab.id)) return;
    const h = navHistory.current;
    const compacted = compactNavHistory(h.stack, h.index, workspaceRef.current, closingTabs);
    h.stack = compacted.stack;
    h.index = compacted.index;
    if (h.jumping) {
      h.jumping = false;
      setNavHistoryState({ canBack: h.index > 0, canForward: h.index < h.stack.length - 1 });
      return;
    }
    const top = h.stack[h.index];
    if (top && top.tabId === activeTab.id && top.paneId === activePaneId) {
      setNavHistoryState({ canBack: h.index > 0, canForward: h.index < h.stack.length - 1 });
      return;
    }
    const nextStack = h.stack.slice(0, h.index + 1);
    nextStack.push({ tabId: activeTab.id, paneId: activePaneId });
    if (nextStack.length > 50) nextStack.shift();
    h.stack = nextStack;
    h.index = nextStack.length - 1;
    setNavHistoryState({ canBack: h.index > 0, canForward: false });
  }, [activeTab?.id, activePaneId, tabs, panes, closingTabs]);

  useEffect(() => {
    if (renameTabId && !tabs.some((tab) => tab.id === renameTabId)) setRenameTabId(undefined);
    if (renamePaneId && !panes[renamePaneId]) setRenamePaneId(undefined);
    if (tabMenu && !liveTabs.some((tab) => tab.id === tabMenu.tabId)) setTabMenu(undefined);
  }, [tabs, panes, closingTabs, renameTabId, renamePaneId, tabMenu]);

  useEffect(() => {
    if (!isTauri()) return;
    void invoke<DesktopInfo>('desktop_info').then((info) => {
      setDesktop(info);
      // If user never picked a valid profile or legacy 'powershell' maps better, keep valid id.
      setConfig((prev) => {
        const hasMatch =
          info.profiles.some((p) => p.id === prev.defaultProfileId) ||
          (prev.defaultProfileId === 'wsl' && info.profiles.some((p) => p.kind === 'wsl')) ||
          (prev.defaultProfileId === 'powershell' && info.profiles.some((p) => p.kind === 'powershell'));
        if (hasMatch) return prev;
        return { ...prev, defaultProfileId: info.defaultProfileId };
      });
    });
  }, []);

  useEffect(() => {
    const apply = () => {
      const fx = applyAppAppearance(config, isTauri() ? 'tauri' : 'web');
      if (isTauri()) {
        void invoke('set_window_material', {
          material: fx.material,
          themeMode: fx.themeMode,
          borderColor: fx.borderColor,
        }).catch(() => {});
      }
    };
    apply();
    saveConfig(config);
    if (config.appearance.colorMode !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onSystemThemeChange = () => apply();
    mq.addEventListener('change', onSystemThemeChange);
    return () => mq.removeEventListener('change', onSystemThemeChange);
  }, [config]);

  useEffect(() => {
    const onFocus = () => setWindowFocused(true);
    const onBlur = () => setWindowFocused(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    let unlisten: (() => void) | undefined;
    let activeListener = true;
    if (isTauri()) {
      void getCurrentWindow()
        .onFocusChanged(({ payload }) => {
          if (activeListener) setWindowFocused(payload);
        })
        .then((fn) => {
          if (activeListener) unlisten = fn;
          else fn();
        });
    }
    return () => {
      activeListener = false;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const timers = tabTimers.current;
    return () => {
      window.clearTimeout(menuTimer.current);
      window.clearTimeout(dialogTimer.current);
      window.clearTimeout(paletteTimer.current);
      window.clearTimeout(activityTimer.current);
      window.clearTimeout(navTimer.current);
      window.clearTimeout(movePaneTimer.current);
      window.clearTimeout(pasteTimer.current);
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  const registerController = useCallback((paneId: string, controller: TerminalController | null) => {
    if (controller) controllers.current.set(paneId, controller);
    else controllers.current.delete(paneId);
  }, []);

  const updateAppearance = useCallback((patch: Partial<Appearance>) => {
    if (patch.defaultTabLayout) {
      setSidebarOpen(patch.defaultTabLayout === 'sidebar');
    }
    setConfig((prev) => ({ ...prev, appearance: { ...prev.appearance, ...patch } }));
  }, []);

  const updateTerminal = useCallback((patch: Partial<TerminalSettings>) => {
    setConfig((prev) => ({ ...prev, terminal: { ...prev.terminal, ...patch } }));
  }, []);

  const updateTerminalFont = useCallback((patch: Partial<TerminalFontConfig>) => {
    setConfig((prev) => ({
      ...prev,
      terminal: { ...prev.terminal, font: { ...prev.terminal.font, ...patch } },
    }));
  }, []);

  const replaceConfig = useCallback((next: AppConfig) => {
    setSidebarOpen(next.appearance.defaultTabLayout === 'sidebar');
    setConfig(next);
  }, []);

  const resetDefaults = useCallback(() => {
    const fresh = createDefaultConfig();
    setSidebarOpen(fresh.appearance.defaultTabLayout === 'sidebar');
    setConfig((prev) => ({
      ...prev,
      appearance: { ...defaultAppearance },
      terminal: {
        ...defaultTerminalSettings,
        font: { ...defaultTerminalSettings.font, extraFallbacks: [] },
      },
    }));
  }, []);

  const zoomDelta = useCallback((delta: number) => {
    setConfig((prev) => {
      const nextSize = delta === 0 ? 16 : Math.min(28, Math.max(10, prev.terminal.font.size + delta));
      if (nextSize === prev.terminal.font.size) return prev;
      return {
        ...prev,
        terminal: { ...prev.terminal, font: { ...prev.terminal.font, size: nextSize } },
      };
    });
  }, []);

  const clearMenuImmediate = useCallback(() => {
    window.clearTimeout(menuTimer.current);
    menuTimer.current = undefined;
    setMenu(undefined);
    setTabMenu(undefined);
  }, []);

  const dismissMenu = useCallback(() => {
    setMenu((prev) => {
      if (!prev || prev.closing) return prev;
      if (reducedMotion(config.appearance)) return undefined;
      window.clearTimeout(menuTimer.current);
      menuTimer.current = window.setTimeout(() => {
        menuTimer.current = undefined;
        setMenu(undefined);
      }, 125);
      return { ...prev, closing: true };
    });
  }, [config.appearance]);

  const toggleMenu = useCallback(
    (position: MenuPosition) => {
      window.clearTimeout(menuTimer.current);
      menuTimer.current = undefined;
      setMenu((prev) => {
        if (prev && !prev.closing && prev.position.kind === position.kind) {
          if (reducedMotion(config.appearance)) return undefined;
          menuTimer.current = window.setTimeout(() => {
            menuTimer.current = undefined;
            setMenu(undefined);
          }, 125);
          return { ...prev, closing: true };
        }
        return { position, closing: false };
      });
    },
    [config.appearance],
  );

  const dismissDialog = useCallback(() => {
    setDialog((prev) => {
      if (!prev || prev.closing) return prev;
      if (reducedMotion(config.appearance)) return undefined;
      window.clearTimeout(dialogTimer.current);
      dialogTimer.current = window.setTimeout(() => {
        dialogTimer.current = undefined;
        setDialog(undefined);
      }, 155);
      return { ...prev, closing: true };
    });
  }, [config.appearance]);

  const dismissPalette = useCallback(() => {
    setPalette((prev) => {
      if (!prev || prev.closing) return prev;
      if (reducedMotion(config.appearance)) return undefined;
      window.clearTimeout(paletteTimer.current);
      paletteTimer.current = window.setTimeout(() => {
        paletteTimer.current = undefined;
        setPalette(undefined);
      }, 135);
      return { closing: true };
    });
  }, [config.appearance]);

  const dismissActivityModal = useCallback(() => {
    setActivityModal((prev) => {
      if (!prev || prev.closing) return prev;
      if (reducedMotion(config.appearance)) return undefined;
      window.clearTimeout(activityTimer.current);
      activityTimer.current = window.setTimeout(() => {
        activityTimer.current = undefined;
        setActivityModal(undefined);
      }, 135);
      return { closing: true };
    });
  }, [config.appearance]);

  const dismissMovePaneModal = useCallback(() => {
    setMovePaneTarget((prev) => {
      if (!prev || prev.closing) return prev;
      if (reducedMotion(config.appearance)) return undefined;
      window.clearTimeout(movePaneTimer.current);
      movePaneTimer.current = window.setTimeout(() => {
        movePaneTimer.current = undefined;
        setMovePaneTarget(undefined);
      }, 135);
      return { ...prev, closing: true };
    });
  }, [config.appearance]);

  const dismissNavModal = useCallback(() => {
    setNavModal((prev) => {
      if (!prev || prev.closing) return prev;
      if (reducedMotion(config.appearance)) return undefined;
      window.clearTimeout(navTimer.current);
      navTimer.current = window.setTimeout(() => {
        navTimer.current = undefined;
        setNavModal(undefined);
      }, 135);
      return { ...prev, closing: true };
    });
  }, [config.appearance]);

  const dismissPastePrompt = useCallback(
    (confirm: boolean) => {
      setPastePrompt((prev) => {
        if (!prev || prev.closing) return prev;
        if (confirm) prev.accept();
        if (reducedMotion(config.appearance)) return undefined;
        window.clearTimeout(pasteTimer.current);
        pasteTimer.current = window.setTimeout(() => {
          pasteTimer.current = undefined;
          setPastePrompt(undefined);
        }, 125);
        return { ...prev, closing: true };
      });
    },
    [config.appearance],
  );

  const openConfirmPaste = useCallback((text: string, accept: () => void) => {
    window.clearTimeout(pasteTimer.current);
    pasteTimer.current = undefined;
    setPastePrompt({ text, accept, closing: false });
  }, []);

  const finishCloseWindow = useCallback(() => {
    if (isTauri()) {
      void getCurrentWindow().destroy();
    } else {
      const initial = createTab(config.defaultProfileId);
      setWorkspace({ tabs: [initial.tab], active: initial.tab.id, panes: { [initial.pane.id]: initial.pane } });
    }
  }, [config.defaultProfileId]);

  const openTab = useCallback(
    (profileId: string) => {
      const created = createTab(profileId);
      setWorkspace((prev) => ({
        tabs: [...prev.tabs, created.tab],
        active: created.tab.id,
        panes: { ...prev.panes, [created.pane.id]: created.pane },
      }));
      clearMenuImmediate();
      if (dialog) dismissDialog();
    },
    [clearMenuImmediate, dialog, dismissDialog],
  );

  const selectTab = useCallback(
    (id: string) => {
      if (closingTabs.has(id)) return;
      setWorkspace((prev) => (prev.active === id ? prev : { ...prev, active: id }));
      dismissMenu();
    },
    [closingTabs, dismissMenu],
  );

  const applyClose = useCallback((intent: CloseIntent) => {
    if (intent.kind === 'window') {
      finishCloseWindow();
      return;
    }
    const current = workspaceRef.current;
    const remove = (state: WorkspaceState) =>
      intent.kind === 'tabs'
        ? removeTabs(state, intent.ids)
        : intent.kind === 'panes'
          ? removePanes(state, intent.tabId, intent.paneIds)
          : removePane(state, intent.tabId, intent.paneId);
    const surviving = { ...current, tabs: current.tabs.filter((tab) => !closingTabsRef.current.has(tab.id)) };
    const next = remove(surviving);
    if (next === surviving) return;
    if (!next.tabs.length) {
      finishCloseWindow();
      return;
    }
    const removedIds = surviving.tabs.filter((tab) => !next.tabs.some((t) => t.id === tab.id)).map((tab) => tab.id);
    if (!removedIds.length || reducedMotion(config.appearance)) {
      setWorkspace(remove);
      return;
    }
    setWorkspace((prev) => ({ ...prev, active: next.active }));
    const nextClosing = new Set([...closingTabsRef.current, ...removedIds]);
    closingTabsRef.current = nextClosing;
    setClosingTabs(nextClosing);
    const timerKey = removedIds[0];
    const timer = window.setTimeout(() => {
      tabTimers.current.delete(timerKey);
      setWorkspace((prev) => removeTabs(prev, removedIds));
      setClosingTabs((prev) => {
        const updated = new Set(prev);
        removedIds.forEach((id) => updated.delete(id));
        return updated;
      });
    }, 145);
    tabTimers.current.set(timerKey, timer);
  }, [config.appearance, finishCloseWindow]);

  const requestClose = useCallback(async (intent: CloseIntent) => {
    if (closeRequest.current) return;
    closeRequest.current = true;
    setCloseChecking(true);
    clearMenuImmediate();
    setRenameTabId(undefined);
    setRenamePaneId(undefined);
    setMovePaneTarget(undefined);
    setNavModal(undefined);
    setDialog(undefined);
    setPalette(undefined);
    setActivityModal(undefined);
    setPastePrompt(undefined);
    window.clearTimeout(dialogTimer.current);
    window.clearTimeout(paletteTimer.current);
    window.clearTimeout(activityTimer.current);
    window.clearTimeout(navTimer.current);
    window.clearTimeout(movePaneTimer.current);
    window.clearTimeout(pasteTimer.current);
    const current = workspaceRef.current;
    const ids = paneIdsForClose(current, intent).filter((id) => {
      const tab = current.tabs.find((tab) => collectTabPaneIds(tab).includes(id));
      if (tab && closingTabsRef.current.has(tab.id)) return false;
      const controller = controllers.current.get(id);
      return controller && controller.closeState() !== 'exited';
    });
    let processInfo = new Map<string, TerminalProcesses>();
    let inspectionFailed = false;
    if (ids.length && isTauri()) {
      try {
        const statuses = await invoke<TerminalProcesses[]>('terminal_processes', { ids });
        processInfo = new Map(statuses.map((status) => [status.id, status]));
      } catch {
        inspectionFailed = true;
      }
    }
    const tasks: ClosingTask[] = [];
    for (const id of ids) {
      const controller = controllers.current.get(id);
      const state = controller?.closeState();
      const info = processInfo.get(id);
      if (!controller || state === 'exited' || info?.alive === false) continue;
      if (!inspectionFailed && !info?.processes.length && state === 'idle') continue;
      const tab = current.tabs.find((tab) => collectTabPaneIds(tab).includes(id));
      tasks.push({
        paneId: id,
        label: tab ? tabLabel(tab, current.panes, desktop) : 'Terminal',
        detail: info?.processes.length ? info.processes.join(', ')
          : state === 'busy' && !inspectionFailed ? 'Command running in the shell' : 'Unable to confirm this terminal is idle',
      });
    }
    setCloseChecking(false);
    if (tasks.length) {
      setClosePrompt({ intent, tasks });
    } else {
      closeRequest.current = false;
      applyClose(intent);
    }
  }, [applyClose, clearMenuImmediate, desktop]);

  const closeWindow = useCallback(() => { void requestClose({ kind: 'window' }); }, [requestClose]);
  const closeTab = useCallback((id: string) => {
    if (!closingTabsRef.current.has(id)) void requestClose({ kind: 'tabs', ids: [id] });
  }, [requestClose]);

  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow().onCloseRequested((event) => {
      event.preventDefault();
      if (live) closeWindow();
    }).then((listener) => {
      if (live) unlisten = listener;
      else listener();
    });
    return () => { live = false; unlisten?.(); };
  }, [closeWindow]);

  const dismissTabMenu = useCallback(() => {
    setTabMenu(undefined);
  }, []);

  const renameTab = useCallback((id: string) => {
    clearMenuImmediate();
    setRenameTabId(id);
  }, [clearMenuImmediate]);

  const reorderTab = useCallback((source: string, target: string, side: 'before' | 'after') => {
    if (closingTabsRef.current.has(source) || closingTabsRef.current.has(target)) return;
    setWorkspace((prev) => reorderTabs(prev, source, target, side));
  }, []);

  const moveTab = useCallback((id: string, direction: -1 | 1) => {
    const tabs = workspaceRef.current.tabs.filter((t) => !closingTabsRef.current.has(t.id));
    const index = tabs.findIndex((t) => t.id === id);
    const target = tabs[index + direction];
    if (index >= 0 && target) reorderTab(id, target.id, direction === -1 ? 'before' : 'after');
  }, [reorderTab]);

  const closeOtherTabs = useCallback((id: string, rightOnly = false) => {
    const tabs = workspaceRef.current.tabs.filter((t) => !closingTabsRef.current.has(t.id));
    const index = tabs.findIndex((t) => t.id === id);
    if (index < 0) return;
    const ids = (rightOnly ? tabs.slice(index + 1) : tabs.filter((t) => t.id !== id)).map((t) => t.id);
    if (ids.length) void requestClose({ kind: 'tabs', ids });
  }, [requestClose]);

  const focusPane = useCallback((tabId: string, paneId: string) => {
    setWorkspace((prev) => {
      const tab = prev.tabs.find((t) => t.id === tabId);
      if (!tab || tab.activePaneId === paneId) return prev;
      return {
        ...prev,
        tabs: prev.tabs.map((t) => (t.id === tabId ? { ...t, activePaneId: paneId } : t)),
      };
    });
  }, []);

  const splitPane = useCallback((tabId: string, targetPaneId: string, direction: SplitDirection) => {
    setWorkspace((prev) => {
      const tab = prev.tabs.find((t) => t.id === tabId);
      const source = prev.panes[targetPaneId];
      if (!tab || !source) return prev;
      const newPane = createPane(source.profileId, source.cwd);
      const isFloatingTarget = Boolean(tab.floatingPanes?.some((f) => f.paneId === targetPaneId));
      if (isFloatingTarget) {
        const tiledAnchor = collectPaneIds(tab.root)[0];
        if (!tiledAnchor) return prev;
        const nextRoot = splitLayoutNode(tab.root, tiledAnchor, direction, newPane.id);
        return {
          ...prev,
          panes: { ...prev.panes, [newPane.id]: newPane },
          tabs: prev.tabs.map((t) =>
            t.id === tabId ? { ...t, root: nextRoot, activePaneId: newPane.id, maximizedPaneId: undefined } : t,
          ),
        };
      }
      const nextRoot = splitLayoutNode(tab.root, targetPaneId, direction, newPane.id);
      return {
        ...prev,
        panes: { ...prev.panes, [newPane.id]: newPane },
        tabs: prev.tabs.map((t) =>
          t.id === tabId
            ? { ...t, root: nextRoot, activePaneId: newPane.id, maximizedPaneId: undefined }
            : t,
        ),
      };
    });
  }, []);

  const duplicatePane = useCallback(
    (tabId: string, targetPaneId: string) => {
      splitPane(tabId, targetPaneId, 'right');
    },
    [splitPane],
  );

  const balanceSplits = useCallback((tabId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      tabs: prev.tabs.map((t) => (t.id === tabId ? { ...t, root: balanceLayoutNode(t.root) } : t)),
    }));
  }, []);

  const toggleFloat = useCallback((tabId: string, paneId: string) => {
    setWorkspace((prev) => toggleFloatPane(prev, tabId, paneId));
  }, []);

  const newFloatingPaneInTab = useCallback(
    (tabId: string, sourcePaneId?: string) => {
      setWorkspace((prev) => {
        const source = sourcePaneId ? prev.panes[sourcePaneId] : undefined;
        return addFloatingPane(prev, tabId, source?.profileId ?? config.defaultProfileId, source?.cwd);
      });
    },
    [config.defaultProfileId],
  );

  const updateFloat = useCallback((tabId: string, paneId: string, patch: Partial<FloatingPaneState>) => {
    setWorkspace((prev) => updateFloatingPane(prev, tabId, paneId, patch));
  }, []);

  const minimizeAllFloating = useCallback((tabId: string) => {
    setWorkspace((prev) => minimizeAllFloatingPanes(prev, tabId));
  }, []);

  const openMovePaneModal = useCallback(
    (tabId: string, paneId: string) => {
      clearMenuImmediate();
      window.clearTimeout(movePaneTimer.current);
      movePaneTimer.current = undefined;
      setMovePaneTarget({ tabId, paneId, closing: false });
    },
    [clearMenuImmediate],
  );

  const toggleMaximizePane = useCallback((tabId: string, paneId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      tabs: prev.tabs.map((t) => {
        if (t.id !== tabId) return t;
        const tiledIds = collectPaneIds(t.root);
        if (!tiledIds.includes(paneId)) return t;
        if (tiledIds.length <= 1 && !t.maximizedPaneId) return t;
        return {
          ...t,
          maximizedPaneId: t.maximizedPaneId === paneId ? undefined : paneId,
        };
      }),
    }));
  }, []);

  const closePane = useCallback(
    (tabId: string, paneId: string) => {
      void requestClose({ kind: 'pane', tabId, paneId });
    },
    [requestClose],
  );

  const closeOtherPanes = useCallback(
    (tabId: string, keepPaneId: string) => {
      const tab = workspaceRef.current.tabs.find((t) => t.id === tabId);
      if (!tab) return;
      const paneIds = collectTabPaneIds(tab).filter((id) => id !== keepPaneId);
      if (paneIds.length) void requestClose({ kind: 'panes', tabId, paneIds });
    },
    [requestClose],
  );

  const onShellExit = useCallback((tabId: string, paneId: string) => {
    applyClose({ kind: 'pane', tabId, paneId });
  }, [applyClose]);

  const updateRatio = useCallback((tabId: string, splitId: string, ratio: number) => {
    setWorkspace((prev) => ({
      ...prev,
      tabs: prev.tabs.map((t) => (t.id === tabId ? { ...t, root: updateSplitRatio(t.root, splitId, ratio) } : t)),
    }));
  }, []);

  const onDirectory = useCallback((paneId: string, cwd: string) => {
    setWorkspace((prev) => {
      const pane = prev.panes[paneId];
      if (!pane || pane.cwd === cwd) return prev;
      return { ...prev, panes: { ...prev.panes, [paneId]: { ...pane, cwd } } };
    });
  }, []);

  const onTitle = useCallback((paneId: string, title: string) => {
    setWorkspace((prev) => {
      const pane = prev.panes[paneId];
      if (!pane || pane.title === title) return prev;
      return { ...prev, panes: { ...prev.panes, [paneId]: { ...pane, title } } };
    });
  }, []);

  const onExitState = useCallback((paneId: string, exited?: string) => {
    setWorkspace((prev) => {
      const pane = prev.panes[paneId];
      if (!pane || pane.exited === exited) return prev;
      return { ...prev, panes: { ...prev.panes, [paneId]: { ...pane, exited } } };
    });
  }, []);

  const onActivity = useCallback((paneId: string, event: TerminalActivityEvent) => {
    setWorkspace((prev) => {
      const pane = prev.panes[paneId];
      if (!pane) return prev;
      const nextActivity = reducePaneActivity(pane.activity, event, visibleActivePaneIdRef.current === paneId);
      if (nextActivity === pane.activity) return prev;
      return { ...prev, panes: { ...prev.panes, [paneId]: { ...pane, activity: nextActivity } } };
    });
  }, []);

  const jumpToPane = useCallback(
    (tabId: string, paneId: string) => {
      if (closingTabsRef.current.has(tabId)) return;
      setWorkspace((prev) => {
        const tab = prev.tabs.find((t) => t.id === tabId);
        const pane = prev.panes[paneId];
        if (!tab || !pane) return prev;
        const nextActivity = markPaneSeen(pane.activity);
        return {
          ...prev,
          active: tabId,
          panes: nextActivity === pane.activity ? prev.panes : { ...prev.panes, [paneId]: { ...pane, activity: nextActivity } },
          tabs: prev.tabs.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  activePaneId: paneId,
                  maximizedPaneId: t.maximizedPaneId && t.maximizedPaneId !== paneId ? undefined : t.maximizedPaneId,
                  floatingPanes: t.floatingPanes?.some((f) => f.paneId === paneId && f.minimized)
                    ? t.floatingPanes.map((f) => (f.paneId === paneId ? { ...f, minimized: false } : f))
                    : t.floatingPanes,
                }
              : t,
          ),
        };
      });
      dismissMenu();
    },
    [dismissMenu],
  );

  const openNavModal = useCallback(
    (kind: NavModalKind) => {
      clearMenuImmediate();
      window.clearTimeout(navTimer.current);
      navTimer.current = undefined;
      setNavModal({ kind, closing: false });
    },
    [clearMenuImmediate],
  );

  const navigateHistory = useCallback(
    (delta: -1 | 1) => {
      const h = navHistory.current;
      const ws = workspaceRef.current;
      const compacted = compactNavHistory(h.stack, h.index, ws, closingTabsRef.current);
      h.stack = compacted.stack;
      h.index = compacted.index;
      const currentTab = ws.tabs.find((t) => t.id === ws.active && !closingTabsRef.current.has(t.id));
      const currentPaneId = currentTab?.activePaneId;
      let idx = h.index + delta;
      while (idx >= 0 && idx < h.stack.length) {
        const entry = h.stack[idx];
        if (entry.tabId === currentTab?.id && entry.paneId === currentPaneId) {
          idx += delta;
          continue;
        }
        h.index = idx;
        h.jumping = true;
        jumpToPane(entry.tabId, entry.paneId);
        setNavHistoryState({ canBack: idx > 0, canForward: idx < h.stack.length - 1 });
        return;
      }
      setNavHistoryState({ canBack: h.index > 0, canForward: h.index < h.stack.length - 1 });
    },
    [jumpToPane],
  );

  const changeActivePaneDirectory = useCallback(
    (targetPath: string) => {
      if (!activePaneId || !targetPath) return;
      const pane = workspaceRef.current.panes[activePaneId];
      const ctrl = controllers.current.get(activePaneId);
      if (!pane || !ctrl) return;
      const kind = resolveProfile(pane.profileId, desktop).kind;
      const cmd =
        kind === 'powershell'
          ? `Set-Location -LiteralPath '${targetPath.replace(/'/g, "''")}'\r`
          : kind === 'cmd'
            ? `cd /d "${targetPath}"\r`
            : kind === 'wsl'
              ? `cd '${windowsPathToWsl(targetPath).replace(/'/g, "'\\''")}'\r`
              : `cd '${targetPath.replace(/'/g, "'\\''")}'\r`;
      ctrl.sendText(cmd);
    },
    [activePaneId, desktop],
  );

  const insertPathInActivePane = useCallback(
    (pathText: string) => {
      if (!activePaneId) return;
      controllers.current.get(activePaneId)?.insertText(pathText);
    },
    [activePaneId],
  );

  const currentFolder = activePaneId && panes[activePaneId] ? panePath(panes[activePaneId], desktop) : undefined;
  const isCurrentFolderFavorite = Boolean(
    currentFolder && config.favorites.some((f) => f.toLowerCase() === currentFolder.toLowerCase()),
  );

  const toggleFavoriteFolder = useCallback(() => {
    if (!currentFolder) return;
    setConfig((prev) => {
      const exists = prev.favorites.some((f) => f.toLowerCase() === currentFolder.toLowerCase());
      const favorites = exists
        ? prev.favorites.filter((f) => f.toLowerCase() !== currentFolder.toLowerCase())
        : [...prev.favorites, currentFolder];
      return { ...prev, favorites };
    });
  }, [currentFolder]);

  const removeFavorite = useCallback((path: string) => {
    setConfig((prev) => ({
      ...prev,
      favorites: prev.favorites.filter((f) => f.toLowerCase() !== path.toLowerCase()),
    }));
  }, []);

  const openActivityModal = useCallback(() => {
    clearMenuImmediate();
    window.clearTimeout(activityTimer.current);
    activityTimer.current = undefined;
    setActivityModal({ closing: false });
  }, [clearMenuImmediate]);

  const showActivity = useCallback(() => {
    if (sidebarOpen) {
      setSidebarMode((mode) => (mode === 'activity' ? 'tabs' : 'activity'));
      return;
    }
    if (activityModal && !activityModal.closing) {
      dismissActivityModal();
    } else {
      openActivityModal();
    }
  }, [sidebarOpen, activityModal, dismissActivityModal, openActivityModal]);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((open) => {
      if (!open) setSidebarMode('tabs');
      return !open;
    });
  }, []);

  const markCurrentPaneUnread = useCallback(() => {
    if (!activePaneId) return;
    setWorkspace((prev) => {
      const pane = prev.panes[activePaneId];
      if (!pane) return prev;
      return {
        ...prev,
        panes: { ...prev.panes, [activePaneId]: { ...pane, activity: markPaneUnread(pane.activity) } },
      };
    });
  }, [activePaneId]);

  const showDialog = useCallback(
    (kind: DialogKind) => {
      clearMenuImmediate();
      window.clearTimeout(dialogTimer.current);
      dialogTimer.current = undefined;
      setDialog({ kind, closing: false });
    },
    [clearMenuImmediate],
  );

  const openPalette = useCallback(() => {
    clearMenuImmediate();
    window.clearTimeout(paletteTimer.current);
    paletteTimer.current = undefined;
    setPalette({ closing: false });
  }, [clearMenuImmediate]);

  const movePaneFocus = useCallback(
    (direction: FocusDirection) => {
      if (!activeTab || !activePaneId || activeTab.maximizedPaneId) return;
      const target = findDirectionalPane(activePaneId, activeTiledPaneIds, direction);
      if (target) focusPane(activeTab.id, target);
    },
    [activeTab, activePaneId, activeTiledPaneIds, focusPane],
  );

  const movePaneDirection = useCallback(
    (direction: FocusDirection) => {
      if (!activeTab || !activePaneId || activeTab.maximizedPaneId) return;
      const target = findDirectionalPane(activePaneId, activeTiledPaneIds, direction);
      if (!target) return;
      setWorkspace((prev) => ({
        ...prev,
        tabs: prev.tabs.map((t) => (t.id === activeTab.id ? { ...t, root: swapLayoutPanes(t.root, activePaneId, target) } : t)),
      }));
    },
    [activeTab, activePaneId, activeTiledPaneIds],
  );

  const commands = useMemo(
    () =>
      buildCommands({
        newTab: () => openTab(config.defaultProfileId),
        closeTab: () => activeTab && closeTab(activeTab.id),
        renameTab: () => activeTab && renameTab(activeTab.id),
        closeOtherTabs: () => activeTab && closeOtherTabs(activeTab.id),
        closeTabsToRight: () => activeTab && closeOtherTabs(activeTab.id, true),
        moveTabLeft: () => activeTab && moveTab(activeTab.id, -1),
        moveTabRight: () => activeTab && moveTab(activeTab.id, 1),
        canMoveTabLeft: liveTabs.findIndex((t) => t.id === activeTab?.id) > 0,
        canMoveTabRight: liveTabs.findIndex((t) => t.id === activeTab?.id) < liveTabs.length - 1,
        nextTab: () => {
          if (liveTabs.length <= 1 || !activeTab) return;
          const idx = liveTabs.findIndex((t) => t.id === activeTab.id);
          selectTab(liveTabs[(idx + 1) % liveTabs.length].id);
        },
        prevTab: () => {
          if (liveTabs.length <= 1 || !activeTab) return;
          const idx = liveTabs.findIndex((t) => t.id === activeTab.id);
          selectTab(liveTabs[(idx - 1 + liveTabs.length) % liveTabs.length].id);
        },
        splitVertical: () => activeTab && activePaneId && splitPane(activeTab.id, activePaneId, 'right'),
        splitHorizontal: () => activeTab && activePaneId && splitPane(activeTab.id, activePaneId, 'bottom'),
        splitLeft: () => activeTab && activePaneId && splitPane(activeTab.id, activePaneId, 'left'),
        splitTop: () => activeTab && activePaneId && splitPane(activeTab.id, activePaneId, 'top'),
        duplicatePane: () => activeTab && activePaneId && duplicatePane(activeTab.id, activePaneId),
        toggleMaximizePane: () => activeTab && activePaneId && toggleMaximizePane(activeTab.id, activePaneId),
        balanceSplits: () => activeTab && balanceSplits(activeTab.id),
        toggleFloatPane: () => activeTab && activePaneId && toggleFloat(activeTab.id, activePaneId),
        newFloatingPane: () => activeTab && newFloatingPaneInTab(activeTab.id, activePaneId),
        minimizeFloatingPane: () => activeTab && activeFloatingPane && updateFloat(activeTab.id, activeFloatingPane.paneId, { minimized: true }),
        minimizeAllFloatingPanes: () => activeTab && minimizeAllFloating(activeTab.id),
        movePaneToTab: () => activeTab && activePaneId && openMovePaneModal(activeTab.id, activePaneId),
        renamePane: () => activePaneId && setRenamePaneId(activePaneId),
        closePane: () => activeTab && activePaneId && closePane(activeTab.id, activePaneId),
        closeOtherPanes: () => activeTab && activePaneId && closeOtherPanes(activeTab.id, activePaneId),
        focusLeft: () => movePaneFocus('left'),
        focusRight: () => movePaneFocus('right'),
        focusUp: () => movePaneFocus('up'),
        focusDown: () => movePaneFocus('down'),
        movePaneLeft: () => movePaneDirection('left'),
        movePaneRight: () => movePaneDirection('right'),
        movePaneUp: () => movePaneDirection('up'),
        movePaneDown: () => movePaneDirection('down'),
        goToAnything: () => openNavModal('goto'),
        goToTab: () => openNavModal('tabs'),
        goToFolder: () => openNavModal('folder'),
        insertPath: () => openNavModal('insert'),
        goToFavorite: () => openNavModal('favorites'),
        toggleFavoriteFolder,
        navigateBack: () => navigateHistory(-1),
        navigateForward: () => navigateHistory(1),
        canNavigateBack: navHistoryState.canBack,
        canNavigateForward: navHistoryState.canForward,
        hasCurrentFolder: Boolean(currentFolder),
        isCurrentFolderFavorite,
        copy: () => activePaneId && controllers.current.get(activePaneId)?.copySelection(),
        paste: () => activePaneId && void controllers.current.get(activePaneId)?.pasteFromClipboard(),
        selectAll: () => activePaneId && controllers.current.get(activePaneId)?.selectAll(),
        find: () => {
          if (!activePaneId) return;
          findSeq.current += 1;
          setFindTrigger({ paneId: activePaneId, seq: findSeq.current });
        },
        clearBuffer: () => activePaneId && controllers.current.get(activePaneId)?.clearBuffer(),
        zoomIn: () => zoomDelta(1),
        zoomOut: () => zoomDelta(-1),
        zoomReset: () => zoomDelta(0),
        showActivity,
        viewActivityModal: openActivityModal,
        toggleSidebar,
        markPaneUnread: markCurrentPaneUnread,
        openSettings: () => showDialog('settings'),
        openAbout: () => showDialog('about'),
        closeWindow,
        canSplitOrClosePane: Boolean(activeTab && activePaneId),
        isMaximizedPane: Boolean(activeTab?.maximizedPaneId && activeTiledPaneIds.includes(activeTab.maximizedPaneId)),
        isFloatingPane: Boolean(activeFloatingPane),
        canFloatPane: Boolean(activeFloatingPane) || activeTiledPaneIds.length > 1,
        hasFloatingPanes: Boolean(activeTab?.floatingPanes?.some((f) => !f.minimized)),
        hasMultiplePanes: activePaneIds.length > 1,
        hasMultipleTiledPanes: activeTiledPaneIds.length > 1,
        hasMultipleTabs: liveTabs.length > 1,
      }),
    [
      config.defaultProfileId,
      activeTab,
      activePaneId,
      activeFloatingPane,
      activePaneIds.length,
      activeTiledPaneIds.length,
      liveTabs,
      openTab,
      closeTab,
      renameTab,
      closeOtherTabs,
      moveTab,
      selectTab,
      splitPane,
      duplicatePane,
      toggleMaximizePane,
      balanceSplits,
      toggleFloat,
      newFloatingPaneInTab,
      updateFloat,
      minimizeAllFloating,
      openMovePaneModal,
      closePane,
      closeOtherPanes,
      movePaneFocus,
      movePaneDirection,
      openNavModal,
      toggleFavoriteFolder,
      navigateHistory,
      navHistoryState.canBack,
      navHistoryState.canForward,
      currentFolder,
      isCurrentFolderFavorite,
      zoomDelta,
      showActivity,
      openActivityModal,
      toggleSidebar,
      markCurrentPaneUnread,
      showDialog,
      closeWindow,
    ],
  );

  const byId = useMemo(() => new Map(commands.map((c) => [c.id, c])), [commands]);

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.isComposing) return;
      if (
        renameTabId ||
        renamePaneId ||
        closePrompt ||
        closeChecking ||
        (dialog && !dialog.closing) ||
        (palette && !palette.closing) ||
        (activityModal && !activityModal.closing) ||
        (navModal && !navModal.closing) ||
        (movePaneTarget && !movePaneTarget.closing) ||
        (pastePrompt && !pastePrompt.closing)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (e.altKey && e.ctrlKey) {
        if (!e.shiftKey && e.key === 'Enter') byId.get('pane.float')?.run();
        else if (!e.shiftKey && key === 'm') byId.get('pane.minimizeFloating')?.run();
        else if (e.shiftKey && e.key === 'Enter') byId.get('pane.minimizeAllFloating')?.run();
        else if (e.shiftKey && e.key === 'ArrowLeft') byId.get('pane.moveLeft')?.run();
        else if (e.shiftKey && e.key === 'ArrowRight') byId.get('pane.moveRight')?.run();
        else if (e.shiftKey && e.key === 'ArrowUp') byId.get('pane.moveUp')?.run();
        else if (e.shiftKey && e.key === 'ArrowDown') byId.get('pane.moveDown')?.run();
        else if (e.shiftKey && (e.key === '[' || e.key === '{' || e.code === 'BracketLeft')) byId.get('nav.back')?.run();
        else if (e.shiftKey && (e.key === ']' || e.key === '}' || e.code === 'BracketRight')) byId.get('nav.forward')?.run();
        else return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.ctrlKey && e.shiftKey && !e.altKey) {
        if (key === 't') byId.get('tab.new')?.run();
        else if (key === 'w') byId.get('tab.close')?.run();
        else if (key === 'r') byId.get('tab.rename')?.run();
        else if (key === 'pageup') byId.get('tab.moveLeft')?.run();
        else if (key === 'pagedown') byId.get('tab.moveRight')?.run();
        else if (key === 'e') byId.get('pane.splitVertical')?.run();
        else if (key === 'o') byId.get('pane.splitHorizontal')?.run();
        else if (key === 'd') byId.get('pane.duplicate')?.run();
        else if (key === 'z') byId.get('pane.maximize')?.run();
        else if (key === 'f') byId.get('edit.find')?.run();
        else if (key === 'g') byId.get('nav.goToFolder')?.run();
        else if (key === 'i') byId.get('nav.insertPath')?.run();
        else if (key === 'a') byId.get('edit.selectAll')?.run();
        else if (key === 'p') openPalette();
        else if (e.key === 'Tab') byId.get('tab.prev')?.run();
        else return;
      } else if (e.ctrlKey && !e.shiftKey && !e.altKey) {
        if (e.key === 'Tab') byId.get('tab.next')?.run();
        else if (key === ',') byId.get('app.settings')?.run();
        else if (key === '.') byId.get('view.activity')?.run();
        else if (key === '/') byId.get('view.sidebar')?.run();
        else if (key === 'p') byId.get('nav.goToAnything')?.run();
        else if (key === 'g') byId.get('nav.goToFavorite')?.run();
        else if (key === '=' || key === '+') byId.get('view.zoomIn')?.run();
        else if (key === '-') byId.get('view.zoomOut')?.run();
        else if (key === '0') byId.get('view.zoomReset')?.run();
        else return;
      } else if (e.altKey && !e.ctrlKey && !e.shiftKey) {
        if (key === 'f') document.querySelector<HTMLButtonElement>('[data-menu-trigger="main"]')?.click();
        else if (e.key === 'ArrowLeft') byId.get('pane.focusLeft')?.run();
        else if (e.key === 'ArrowRight') byId.get('pane.focusRight')?.run();
        else if (e.key === 'ArrowUp') byId.get('pane.focusUp')?.run();
        else if (e.key === 'ArrowDown') byId.get('pane.focusDown')?.run();
        else return;
      } else if (e.key === 'F1') {
        byId.get('app.about')?.run();
      } else {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    }
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  }, [dialog, palette, activityModal, navModal, movePaneTarget, pastePrompt, renameTabId, renamePaneId, closePrompt, closeChecking, byId, openPalette]);

  const activeMenuPosition = menu && !menu.closing ? menu.position : undefined;
  const anyModalOpen = Boolean(
    tabMenu ||
      renameTabId ||
      renamePaneId ||
      closePrompt ||
      closeChecking ||
      menu ||
      dialog ||
      palette ||
      activityModal ||
      navModal ||
      movePaneTarget ||
      pastePrompt,
  );
  const profiles = availableProfiles(desktop);
  const menuTabIndex = liveTabs.findIndex((tab) => tab.id === tabMenu?.tabId);
  const renamedTab = tabs.find((tab) => tab.id === renameTabId);
  const renamedPane = renamePaneId ? panes[renamePaneId] : undefined;
  const activityButtonActive =
    (sidebarOpen && sidebarMode === 'activity') || Boolean(activityModal && !activityModal.closing);

  return (
    <main
      className={`desktop${windowFocused ? '' : ' window-inactive'}${sidebarOpen ? ' with-sidebar' : ''}${sidebarOpen && config.appearance.sidebarSide === 'right' ? ' sidebar-right' : ''}`}
      inert={closeChecking}
      aria-busy={closeChecking}
    >
      {sidebarOpen && (
        <Sidebar
          mode={sidebarMode}
          tabs={tabs}
          panes={panes}
          active={active}
          activePaneId={activePaneId}
          closingTabs={closingTabs}
          desktop={desktop}
          processesByPane={processesByPane}
          menu={activeMenuPosition}
          onMenu={toggleMenu}
          onToggleActivity={showActivity}
          onCommandPalette={openPalette}
          onSelect={selectTab}
          onClose={closeTab}
          onRename={renameTab}
          onReorder={reorderTab}
          onTabMenu={(tabId, x, y) => {
            clearMenuImmediate();
            setTabMenu({ tabId, x, y });
          }}
          onJumpActivity={jumpToPane}
        />
      )}
      <div className="desktop-main">
        <TitleBar
          tabs={tabs}
          panes={panes}
          active={active}
          closingTabs={closingTabs}
          desktop={desktop}
          menu={activeMenuPosition}
          sidebarOpen={sidebarOpen}
          showWorkspaceBadge={config.appearance.showWorkspaceBadge}
          activityActive={activityButtonActive}
          processesByPane={processesByPane}
          onSelect={selectTab}
          onClose={closeTab}
          onMenu={toggleMenu}
          onCommandPalette={openPalette}
          onToggleActivity={showActivity}
          onRename={renameTab}
          onReorder={reorderTab}
          onTabMenu={(tabId, x, y) => {
            clearMenuImmediate();
            setTabMenu({ tabId, x, y });
          }}
          onCloseWindow={closeWindow}
        />
        <SplitView
          tabs={tabs}
          activeTabId={active}
          closingTabs={closingTabs}
          panes={panes}
          desktop={desktop}
          settings={config.terminal}
          paneHeaderMode={config.appearance.paneHeaderMode}
          anyModalOpen={anyModalOpen}
          onFocusPane={focusPane}
          onDirectory={onDirectory}
          onTitle={onTitle}
          onExitState={onExitState}
          onActivity={onActivity}
          onSplit={splitPane}
          onDuplicate={duplicatePane}
          onToggleMaximize={toggleMaximizePane}
          onToggleFloat={toggleFloat}
          onUpdateFloat={updateFloat}
          onRenamePane={(pid) => setRenamePaneId(pid)}
          onMovePaneToTab={openMovePaneModal}
          onBalanceSplits={balanceSplits}
          onClosePane={closePane}
          onShellExit={onShellExit}
          onUpdateRatio={updateRatio}
          onConfirmPaste={openConfirmPaste}
          onZoomDelta={zoomDelta}
          registerController={registerController}
          findTrigger={findTrigger}
        />
      </div>
      {tabMenu && menuTabIndex >= 0 && (
        <TabContextMenu
          tabId={tabMenu.tabId}
          x={tabMenu.x} y={tabMenu.y}
          canMoveLeft={menuTabIndex > 0}
          canMoveRight={menuTabIndex < liveTabs.length - 1}
          canCloseOthers={liveTabs.length > 1}
          onRename={() => renameTab(tabMenu.tabId)}
          onMove={(direction) => moveTab(tabMenu.tabId, direction)}
          onClose={() => closeTab(tabMenu.tabId)}
          onCloseOthers={() => closeOtherTabs(tabMenu.tabId)}
          onCloseRight={() => closeOtherTabs(tabMenu.tabId, true)}
          onDismiss={dismissTabMenu}
        />
      )}
      {renamedTab && (
        <RenameTabDialog key={renamedTab.id} name={renamedTab.name ?? tabLabel(renamedTab, panes, desktop)}
          onCancel={() => setRenameTabId(undefined)}
          onSave={(name) => {
            setWorkspace((prev) => ({ ...prev, tabs: prev.tabs.map((tab) => tab.id === renamedTab.id ? { ...tab, name: name || undefined } : tab) }));
            setRenameTabId(undefined);
          }} />
      )}
      {renamedPane && (
        <RenamePaneDialog
          key={renamedPane.id}
          name={renamedPane.customTitle ?? paneLabel(renamedPane, desktop)}
          onCancel={() => setRenamePaneId(undefined)}
          onSave={(name) => {
            setWorkspace((prev) => {
              const p = prev.panes[renamedPane.id];
              if (!p) return prev;
              return { ...prev, panes: { ...prev.panes, [renamedPane.id]: { ...p, customTitle: name || undefined } } };
            });
            setRenamePaneId(undefined);
          }}
        />
      )}
      {movePaneTarget && (
        <MovePaneModal
          tabs={tabs}
          panes={panes}
          sourceTabId={movePaneTarget.tabId}
          closingTabs={closingTabs}
          desktop={desktop}
          closing={movePaneTarget.closing}
          onSelectTab={(targetTabId) => {
            setWorkspace((prev) => movePaneToTab(prev, movePaneTarget.tabId, movePaneTarget.paneId, targetTabId));
          }}
          onClose={dismissMovePaneModal}
        />
      )}
      {closePrompt && (
        <CloseTasksDialog tasks={closePrompt.tasks}
          subject={closePrompt.intent.kind === 'window' ? 'window' : closePrompt.intent.kind === 'pane' ? 'pane' : closePrompt.intent.kind === 'panes' ? `${closePrompt.intent.paneIds.length} panes` : closePrompt.intent.ids.length === 1 ? 'tab' : `${closePrompt.intent.ids.length} tabs`}
          onCancel={() => { closeRequest.current = false; setClosePrompt(undefined); }}
          onConfirm={() => {
            const intent = closePrompt.intent;
            closeRequest.current = false;
            setClosePrompt(undefined);
            applyClose(intent);
          }} />
      )}
      {menu && (
        <AppMenu
          key={menu.position.kind}
          position={menu.position}
          closing={menu.closing}
          profiles={profiles}
          defaultProfileId={config.defaultProfileId}
          commands={commands}
          onDismiss={dismissMenu}
          onNew={openTab}
          onOpenCommandPalette={openPalette}
          onSettings={() => showDialog('settings')}
          onAbout={() => showDialog('about')}
          onCloseWindow={closeWindow}
        />
      )}
      {palette && (
        <CommandPalette commands={commands} closing={palette.closing} onClose={dismissPalette} />
      )}
      {activityModal && activeTab && (
        <ActivityModal
          tabs={tabs}
          panes={panes}
          activeTabId={activeTab.id}
          activePaneId={activePaneId}
          closingTabs={closingTabs}
          desktop={desktop}
          processesByPane={processesByPane}
          closing={activityModal.closing}
          onJump={jumpToPane}
          onClose={dismissActivityModal}
        />
      )}
      {navModal && activeTab && (
        <NavigationModal
          kind={navModal.kind}
          closing={navModal.closing}
          tabs={tabs}
          panes={panes}
          activeTabId={activeTab.id}
          activePaneId={activePaneId}
          closingTabs={closingTabs}
          currentCwd={currentFolder}
          shellKind={activePaneId && panes[activePaneId] ? resolveProfile(panes[activePaneId].profileId, desktop).kind : undefined}
          favorites={config.favorites}
          processesByPane={processesByPane}
          desktop={desktop}
          onJumpPane={jumpToPane}
          onChangeDirectory={changeActivePaneDirectory}
          onInsertPath={insertPathInActivePane}
          onRemoveFavorite={removeFavorite}
          onClose={dismissNavModal}
        />
      )}
      {pastePrompt && (
        <PasteConfirmDialog
          text={pastePrompt.text}
          closing={pastePrompt.closing}
          onConfirm={() => dismissPastePrompt(true)}
          onCancel={() => dismissPastePrompt(false)}
        />
      )}
      {dialog && (
        <Dialogs
          key={dialog.kind}
          kind={dialog.kind}
          closing={dialog.closing}
          desktop={desktop}
          config={config}
          commands={commands}
          onDefaultProfile={(profileId) => setConfig((prev) => ({ ...prev, defaultProfileId: profileId }))}
          onAppearance={updateAppearance}
          onTerminal={updateTerminal}
          onTerminalFont={updateTerminalFont}
          onReplaceConfig={replaceConfig}
          onResetDefaults={resetDefaults}
          onNew={openTab}
          onClose={dismissDialog}
        />
      )}
    </main>
  );
}
