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
  collectPaneIds,
  createPane,
  createTab,
  findDirectionalPane,
  splitLayoutNode,
  updateSplitRatio,
  type FocusDirection,
} from './layout';
import {
  applyAppearanceAttrs,
  availableProfiles,
  readConfig,
  saveConfig,
  tabLabel,
  type Appearance,
  type DesktopInfo,
  type TerminalSettings,
} from './model';
import { PasteConfirmDialog } from './PasteConfirmDialog';
import { SplitView } from './SplitView';
import type { TerminalController } from './terminal';
import { TitleBar, type MenuPosition } from './TitleBar';
import { TabContextMenu } from './TabContextMenu';
import { CloseTasksDialog, RenameTabDialog, type ClosingTask } from './TabDialogs';
import { paneIdsForClose, removePane, removeTabs, reorderTabs, type CloseIntent, type WorkspaceState } from './workspace';

type MenuState = { position: MenuPosition; closing: boolean };
type DialogState = { kind: DialogKind; closing: boolean };
type PaletteState = { closing: boolean };
type PastePromptState = { text: string; accept: () => void; closing: boolean };

type TerminalProcesses = { id: string; alive: boolean; processes: string[] };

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
  const [closePrompt, setClosePrompt] = useState<{ intent: CloseIntent; tasks: ClosingTask[] }>();
  const [closeChecking, setCloseChecking] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarMode, setSidebarMode] = useState<'tabs' | 'activity'>('tabs');
  const [activityModal, setActivityModal] = useState<PaletteState>();
  const [processesByPane, setProcessesByPane] = useState<Record<string, string[]>>({});
  const closeRequest = useRef(false);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const closingTabsRef = useRef(closingTabs);
  closingTabsRef.current = closingTabs;

  const controllers = useRef<Map<string, TerminalController>>(new Map());
  const menuTimer = useRef<number | undefined>(undefined);
  const dialogTimer = useRef<number | undefined>(undefined);
  const paletteTimer = useRef<number | undefined>(undefined);
  const activityTimer = useRef<number | undefined>(undefined);
  const pasteTimer = useRef<number | undefined>(undefined);
  const tabTimers = useRef<Map<string, number>>(new Map());
  const findSeq = useRef(0);

  const { tabs, active, panes } = workspace;
  const liveTabs = tabs.filter((tab) => !closingTabs.has(tab.id));
  const activeTab = liveTabs.find((t) => t.id === active) ?? liveTabs[0];
  const activePaneIds = activeTab ? collectPaneIds(activeTab.root) : [];
  const activePaneId = activeTab?.activePaneId ?? activePaneIds[0];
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
      for (const paneId of collectPaneIds(tab.root)) {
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
    if (renameTabId && !tabs.some((tab) => tab.id === renameTabId)) setRenameTabId(undefined);
    if (tabMenu && !liveTabs.some((tab) => tab.id === tabMenu.tabId)) setTabMenu(undefined);
  }, [tabs, closingTabs, renameTabId, tabMenu]);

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
    applyAppearanceAttrs(config.appearance, isTauri() ? 'tauri' : 'web');
    saveConfig(config);
    if (isTauri()) {
      void invoke('set_window_material', { material: config.appearance.material }).catch(() => {});
    }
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
    setConfig((prev) => ({ ...prev, appearance: { ...prev.appearance, ...patch } }));
  }, []);

  const updateTerminal = useCallback((patch: Partial<TerminalSettings>) => {
    setConfig((prev) => ({ ...prev, terminal: { ...prev.terminal, ...patch } }));
  }, []);

  const zoomDelta = useCallback((delta: number) => {
    setConfig((prev) => {
      const nextSize = delta === 0 ? 16 : Math.min(28, Math.max(10, prev.terminal.fontSize + delta));
      if (nextSize === prev.terminal.fontSize) return prev;
      return { ...prev, terminal: { ...prev.terminal, fontSize: nextSize } };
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
    const remove = (state: WorkspaceState) => intent.kind === 'tabs'
      ? removeTabs(state, intent.ids) : removePane(state, intent.tabId, intent.paneId);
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
    setDialog(undefined);
    setPalette(undefined);
    setActivityModal(undefined);
    setPastePrompt(undefined);
    window.clearTimeout(dialogTimer.current);
    window.clearTimeout(paletteTimer.current);
    window.clearTimeout(activityTimer.current);
    window.clearTimeout(pasteTimer.current);
    const current = workspaceRef.current;
    const ids = paneIdsForClose(current, intent).filter((id) => {
      const tab = current.tabs.find((tab) => collectPaneIds(tab.root).includes(id));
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
      const tab = current.tabs.find((tab) => collectPaneIds(tab.root).includes(id));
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

  const splitPane = useCallback((tabId: string, targetPaneId: string, direction: 'vertical' | 'horizontal') => {
    setWorkspace((prev) => {
      const tab = prev.tabs.find((t) => t.id === tabId);
      const source = prev.panes[targetPaneId];
      if (!tab || !source) return prev;
      const newPane = createPane(source.profileId, source.cwd);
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
      splitPane(tabId, targetPaneId, 'vertical');
    },
    [splitPane],
  );

  const toggleMaximizePane = useCallback((tabId: string, paneId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      tabs: prev.tabs.map((t) => {
        if (t.id !== tabId) return t;
        const paneCount = collectPaneIds(t.root).length;
        if (paneCount <= 1 && !t.maximizedPaneId) return t;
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
                }
              : t,
          ),
        };
      });
      dismissMenu();
    },
    [dismissMenu],
  );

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
      const target = findDirectionalPane(activePaneId, activePaneIds, direction);
      if (target) focusPane(activeTab.id, target);
    },
    [activeTab, activePaneId, activePaneIds, focusPane],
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
        splitVertical: () => activeTab && activePaneId && splitPane(activeTab.id, activePaneId, 'vertical'),
        splitHorizontal: () => activeTab && activePaneId && splitPane(activeTab.id, activePaneId, 'horizontal'),
        duplicatePane: () => activeTab && activePaneId && duplicatePane(activeTab.id, activePaneId),
        toggleMaximizePane: () => activeTab && activePaneId && toggleMaximizePane(activeTab.id, activePaneId),
        closePane: () => activeTab && activePaneId && closePane(activeTab.id, activePaneId),
        focusLeft: () => movePaneFocus('left'),
        focusRight: () => movePaneFocus('right'),
        focusUp: () => movePaneFocus('up'),
        focusDown: () => movePaneFocus('down'),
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
        isMaximizedPane: Boolean(activeTab?.maximizedPaneId),
        hasMultiplePanes: activePaneIds.length > 1,
        hasMultipleTabs: liveTabs.length > 1,
      }),
    [
      config.defaultProfileId,
      activeTab,
      activePaneId,
      activePaneIds.length,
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
      closePane,
      movePaneFocus,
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
      if (e.isComposing || (e.altKey && e.ctrlKey)) return;
      if (
        renameTabId ||
        closePrompt ||
        closeChecking ||
        (dialog && !dialog.closing) ||
        (palette && !palette.closing) ||
        (activityModal && !activityModal.closing) ||
        (pastePrompt && !pastePrompt.closing)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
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
        else if (key === 'a') byId.get('edit.selectAll')?.run();
        else if (key === 'p') openPalette();
        else if (e.key === 'Tab') byId.get('tab.prev')?.run();
        else return;
      } else if (e.ctrlKey && !e.shiftKey && !e.altKey) {
        if (e.key === 'Tab') byId.get('tab.next')?.run();
        else if (key === ',') byId.get('app.settings')?.run();
        else if (key === '.') byId.get('view.activity')?.run();
        else if (key === '/') byId.get('view.sidebar')?.run();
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
  }, [dialog, palette, activityModal, pastePrompt, renameTabId, closePrompt, closeChecking, byId, openPalette]);

  const activeMenuPosition = menu && !menu.closing ? menu.position : undefined;
  const anyModalOpen = Boolean(
    tabMenu ||
      renameTabId ||
      closePrompt ||
      closeChecking ||
      activeMenuPosition ||
      (dialog && !dialog.closing) ||
      (palette && !palette.closing) ||
      (activityModal && !activityModal.closing) ||
      (pastePrompt && !pastePrompt.closing),
  );
  const profiles = availableProfiles(desktop);
  const menuTabIndex = liveTabs.findIndex((tab) => tab.id === tabMenu?.tabId);
  const renamedTab = tabs.find((tab) => tab.id === renameTabId);
  const activityButtonActive =
    (sidebarOpen && sidebarMode === 'activity') || Boolean(activityModal && !activityModal.closing);

  return (
    <main
      className={`desktop${windowFocused ? '' : ' window-inactive'}${sidebarOpen ? ' with-sidebar' : ''}`}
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
        <div className="terminal-deck">
          {tabs.map((tab) => {
            const isVisible = tab.id === active && !closingTabs.has(tab.id);
            return (
              <SplitView
                key={tab.id}
                tab={tab}
                panes={panes}
                desktop={desktop}
                settings={config.terminal}
                visible={isVisible}
                tabFocused={isVisible && !anyModalOpen}
                onFocusPane={focusPane}
                onDirectory={onDirectory}
                onTitle={onTitle}
                onExitState={onExitState}
                onActivity={onActivity}
                onSplit={splitPane}
                onDuplicate={duplicatePane}
                onToggleMaximize={toggleMaximizePane}
                onClosePane={closePane}
                onShellExit={onShellExit}
                onUpdateRatio={updateRatio}
                onConfirmPaste={openConfirmPaste}
                onZoomDelta={zoomDelta}
                registerController={registerController}
                findTrigger={findTrigger}
              />
            );
          })}
        </div>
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
      {closePrompt && (
        <CloseTasksDialog tasks={closePrompt.tasks}
          subject={closePrompt.intent.kind === 'window' ? 'window' : closePrompt.intent.kind === 'pane' ? 'pane' : closePrompt.intent.ids.length === 1 ? 'tab' : `${closePrompt.intent.ids.length} tabs`}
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
          defaultProfileId={config.defaultProfileId}
          appearance={config.appearance}
          terminal={config.terminal}
          commands={commands}
          onDefaultProfile={(profileId) => setConfig((prev) => ({ ...prev, defaultProfileId: profileId }))}
          onAppearance={updateAppearance}
          onTerminal={updateTerminal}
          onNew={openTab}
          onClose={dismissDialog}
        />
      )}
    </main>
  );
}
