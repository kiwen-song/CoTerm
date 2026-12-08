import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AppMenu } from './AppMenu';
import { CommandPalette } from './CommandPalette';
import { buildCommands } from './commands';
import { Dialogs, type DialogKind } from './Dialogs';
import {
  collectPaneIds,
  createPane,
  createTab,
  findDirectionalPane,
  removeLayoutLeaf,
  splitLayoutNode,
  updateSplitRatio,
  type FocusDirection,
} from './layout';
import {
  applyAppearanceAttrs,
  availableProfiles,
  readConfig,
  saveConfig,
  type Appearance,
  type DesktopInfo,
  type PaneState,
  type TabState,
  type TerminalSettings,
} from './model';
import { PasteConfirmDialog } from './PasteConfirmDialog';
import { SplitView } from './SplitView';
import type { TerminalController } from './terminal';
import { TitleBar, type MenuPosition } from './TitleBar';

type MenuState = { position: MenuPosition; closing: boolean };
type DialogState = { kind: DialogKind; closing: boolean };
type PaletteState = { closing: boolean };
type PastePromptState = { text: string; accept: () => void; closing: boolean };

type WorkspaceState = {
  tabs: TabState[];
  active: string;
  panes: Record<string, PaneState>;
};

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

  const controllers = useRef<Map<string, TerminalController>>(new Map());
  const menuTimer = useRef<number | undefined>(undefined);
  const dialogTimer = useRef<number | undefined>(undefined);
  const paletteTimer = useRef<number | undefined>(undefined);
  const pasteTimer = useRef<number | undefined>(undefined);
  const tabTimers = useRef<Map<string, number>>(new Map());
  const findSeq = useRef(0);

  const { tabs, active, panes } = workspace;
  const liveTabs = tabs.filter((tab) => !closingTabs.has(tab.id));
  const activeTab = tabs.find((t) => t.id === active) ?? liveTabs[0];
  const activePaneIds = activeTab ? collectPaneIds(activeTab.root) : [];
  const activePaneId = activeTab?.activePaneId ?? activePaneIds[0];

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

  const closeWindow = useCallback(() => {
    if (isTauri()) void getCurrentWindow().close();
  }, []);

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

  const closeTab = useCallback(
    (id: string) => {
      if (closingTabs.has(id)) return;
      const remaining = tabs.filter((tab) => !closingTabs.has(tab.id) && tab.id !== id);
      if (!remaining.length) {
        closeWindow();
        return;
      }
      const index = liveTabs.findIndex((tab) => tab.id === id);
      const nextActive = active === id ? remaining[Math.min(Math.max(index, 0), remaining.length - 1)].id : active;
      dismissMenu();

      const dropTabAndPanes = (prev: WorkspaceState, fallbackActive: string): WorkspaceState => {
        const target = prev.tabs.find((t) => t.id === id);
        if (!target) return prev;
        const removedIds = new Set(collectPaneIds(target.root));
        const nextPanes = { ...prev.panes };
        for (const pid of removedIds) delete nextPanes[pid];
        return {
          tabs: prev.tabs.filter((t) => t.id !== id),
          active: prev.active === id ? fallbackActive : prev.active,
          panes: nextPanes,
        };
      };

      if (reducedMotion(config.appearance)) {
        setWorkspace((prev) => dropTabAndPanes(prev, nextActive));
        return;
      }

      setWorkspace((prev) => ({ ...prev, active: nextActive }));
      setClosingTabs((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      const timer = window.setTimeout(() => {
        tabTimers.current.delete(id);
        setWorkspace((prev) => dropTabAndPanes(prev, nextActive));
        setClosingTabs((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }, 145);
      tabTimers.current.set(id, timer);
    },
    [closingTabs, tabs, liveTabs, active, closeWindow, dismissMenu, config.appearance],
  );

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
      let closeWholeTab = false;
      setWorkspace((prev) => {
        const tab = prev.tabs.find((t) => t.id === tabId);
        if (!tab) return prev;
        const paneIds = collectPaneIds(tab.root);
        if (paneIds.length <= 1) {
          closeWholeTab = true;
          return prev;
        }
        const res = removeLayoutLeaf(tab.root, paneId);
        if (!res.removed || !res.next) {
          closeWholeTab = true;
          return prev;
        }
        const nextPanes = { ...prev.panes };
        delete nextPanes[paneId];
        const nextActive =
          tab.activePaneId === paneId
            ? res.fallbackPaneId ?? collectPaneIds(res.next)[0]
            : tab.activePaneId;
        return {
          ...prev,
          panes: nextPanes,
          tabs: prev.tabs.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  root: res.next!,
                  activePaneId: nextActive,
                  maximizedPaneId: t.maximizedPaneId === paneId ? undefined : t.maximizedPaneId,
                }
              : t,
          ),
        };
      });
      if (closeWholeTab) closeTab(tabId);
    },
    [closeTab],
  );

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
      selectTab,
      splitPane,
      duplicatePane,
      toggleMaximizePane,
      closePane,
      movePaneFocus,
      zoomDelta,
      showDialog,
      closeWindow,
    ],
  );

  const byId = useMemo(() => new Map(commands.map((c) => [c.id, c])), [commands]);

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.isComposing || (e.altKey && e.ctrlKey)) return;
      if ((dialog && !dialog.closing) || (palette && !palette.closing) || (pastePrompt && !pastePrompt.closing)) {
        return;
      }
      const key = e.key.toLowerCase();
      if (e.ctrlKey && e.shiftKey && !e.altKey) {
        if (key === 't') byId.get('tab.new')?.run();
        else if (key === 'w') byId.get('tab.close')?.run();
        else if (key === 'e') byId.get('pane.splitVertical')?.run();
        else if (key === 'o') byId.get('pane.splitHorizontal')?.run();
        else if (key === 'd') byId.get('pane.duplicate')?.run();
        else if (key === 'z') byId.get('pane.maximize')?.run();
        else if (key === 'f') byId.get('edit.find')?.run();
        else if (key === 'p') openPalette();
        else if (e.key === 'Tab') byId.get('tab.prev')?.run();
        else return;
      } else if (e.ctrlKey && !e.shiftKey && !e.altKey) {
        if (e.key === 'Tab') byId.get('tab.next')?.run();
        else if (key === ',') byId.get('app.settings')?.run();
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
  }, [dialog, palette, pastePrompt, byId, openPalette]);

  const activeMenuPosition = menu && !menu.closing ? menu.position : undefined;
  const anyModalOpen = Boolean(
    activeMenuPosition || (dialog && !dialog.closing) || (palette && !palette.closing) || (pastePrompt && !pastePrompt.closing),
  );
  const profiles = availableProfiles(desktop);

  return (
    <main className={`desktop${windowFocused ? '' : ' window-inactive'}`}>
      <TitleBar
        tabs={tabs}
        panes={panes}
        active={active}
        closingTabs={closingTabs}
        desktop={desktop}
        menu={activeMenuPosition}
        onSelect={selectTab}
        onClose={closeTab}
        onMenu={toggleMenu}
        onCommandPalette={openPalette}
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
              onSplit={splitPane}
              onDuplicate={duplicatePane}
              onToggleMaximize={toggleMaximizePane}
              onClosePane={closePane}
              onUpdateRatio={updateRatio}
              onConfirmPaste={openConfirmPaste}
              onZoomDelta={zoomDelta}
              registerController={registerController}
              findTrigger={findTrigger}
            />
          );
        })}
      </div>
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
