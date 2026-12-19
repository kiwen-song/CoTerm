import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Command, Copy, Eye, Menu, Minus, PanelsTopLeft, Plus, Square, Terminal, X } from 'lucide-react';
import { summarizeWorkspaceActivity, tabActivityIndicator } from './activity';
import { collectTabPaneIds } from './layout';
import { paneDisplayPath, panePath, tabLabel, type DesktopInfo, type PaneState, type TabState } from './model';

export type MenuPosition = { kind: 'main' | 'new'; left: number; top: number };

type Props = {
  tabs: TabState[];
  panes: Record<string, PaneState>;
  active: string;
  closingTabs: Set<string>;
  desktop?: DesktopInfo;
  menu?: MenuPosition;
  sidebarOpen: boolean;
  showWorkspaceBadge?: boolean;
  activityActive: boolean;
  processesByPane: Record<string, string[]>;
  onMenu: (menu: MenuPosition) => void;
  onCommandPalette: () => void;
  onToggleActivity: () => void;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onRename: (id: string) => void;
  onReorder: (source: string, target: string, side: 'before' | 'after') => void;
  onTabMenu: (id: string, x: number, y: number) => void;
  onCloseWindow: () => void;
};

type Indicator = { x: number; width: number; ready: boolean; animate: boolean };

export function TitleBar({
  tabs,
  panes,
  active,
  closingTabs,
  desktop,
  menu,
  sidebarOpen,
  showWorkspaceBadge = true,
  activityActive,
  processesByPane,
  onMenu,
  onCommandPalette,
  onToggleActivity,
  onSelect,
  onClose,
  onRename,
  onReorder,
  onTabMenu,
  onCloseWindow,
}: Props) {
  const [maximized, setMaximized] = useState(false);
  const [indicator, setIndicator] = useState<Indicator>({ x: 0, width: 0, ready: false, animate: false });
  const [draggedId, setDraggedId] = useState<string>();
  const [dropTarget, setDropTarget] = useState<{ id: string; side: 'before' | 'after' }>();
  const tabStrip = useRef<HTMLDivElement>(null);
  const hasMeasured = useRef(false);
  const desktopWindow = isTauri() ? getCurrentWindow() : undefined;

  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    let live = true;
    const update = async () => {
      const value = await win.isMaximized();
      if (live) setMaximized(value);
    };
    void update();
    const listener = win.onResized(update);
    return () => {
      live = false;
      void listener.then((unlisten) => unlisten());
    };
  }, []);

  const syncIndicator = useCallback(() => {
    const strip = tabStrip.current;
    const selected = strip?.querySelector<HTMLElement>('.tab.selected:not(.closing)');
    if (!strip || !selected) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const x = selected.offsetLeft;
    const width = selected.offsetWidth;
    const shouldAnimate = hasMeasured.current;
    hasMeasured.current = true;
    setIndicator((prev) =>
      prev.x === x && prev.width === width && prev.ready && prev.animate === shouldAnimate
        ? prev
        : { x, width, ready: true, animate: shouldAnimate },
    );
  }, []);

  useLayoutEffect(() => {
    syncIndicator();
    tabStrip.current
      ?.querySelector('[aria-selected="true"]')
      ?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [active, tabs, closingTabs, syncIndicator]);

  useEffect(() => {
    const strip = tabStrip.current;
    if (!strip) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(syncIndicator);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(strip);
    const activeTab = strip.querySelector<HTMLElement>('.tab.selected');
    if (activeTab) observer.observe(activeTab);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [active, tabs, closingTabs, syncIndicator]);

  function showMenu(event: MouseEvent<HTMLButtonElement>, kind: MenuPosition['kind']) {
    const bounds = event.currentTarget.getBoundingClientRect();
    onMenu({ kind, left: bounds.left, top: bounds.bottom + 5 });
  }

  function dragOver(event: DragEvent<HTMLDivElement>, id: string) {
    if (!draggedId || draggedId === id || closingTabs.has(id)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const bounds = event.currentTarget.getBoundingClientRect();
    setDropTarget({ id, side: event.clientX < bounds.left + bounds.width / 2 ? 'before' : 'after' });
  }

  const liveTabs = tabs.filter((tab) => !closingTabs.has(tab.id));
  const activitySummary = summarizeWorkspaceActivity(tabs, panes, closingTabs, processesByPane);

  if (sidebarOpen) {
    return (
      <header className="titlebar titlebar-compact" data-tauri-drag-region>
        <div className="window-drag-space" data-tauri-drag-region />
        <div className="window-controls">
          <button aria-label="Minimize" title="Minimize" onClick={() => void desktopWindow?.minimize()}>
            <Minus />
          </button>
          <button
            aria-label={maximized ? 'Restore' : 'Maximize'}
            title={maximized ? 'Restore' : 'Maximize'}
            onClick={() => void desktopWindow?.toggleMaximize()}
          >
            {maximized ? <Copy /> : <Square />}
          </button>
          <button
            className="window-close"
            aria-label="Close window"
            title="Close window"
            onClick={onCloseWindow}
          >
            <X />
          </button>
        </div>
      </header>
    );
  }

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="app-identity" data-tauri-drag-region>
        <img src="/coterm.png" alt="CoTerm" draggable={false} />
      </div>
      <button
        className="icon-button main-trigger"
        aria-label="Main menu"
        aria-haspopup="menu"
        aria-expanded={menu?.kind === 'main'}
        data-menu-trigger="main"
        onClick={(e) => showMenu(e, 'main')}
        title="Main menu (Alt+F)"
      >
        <Menu />
      </button>
      <i className="title-divider" />
      <div className="workspace-tools">
        <button
          className={`icon-button activity-trigger${activityActive ? ' active' : ''}`}
          title="Show Activity (Ctrl+.)"
          aria-label="Show activity"
          aria-pressed={activityActive}
          onClick={onToggleActivity}
        >
          <Eye />
          {activitySummary.badgeStatus && (
            <i className={`activity-corner-dot status-${activitySummary.badgeStatus}`} aria-hidden="true" />
          )}
        </button>
        <button
          className="icon-button"
          title="Command palette (Ctrl+Shift+P)"
          aria-label="Command palette"
          onClick={onCommandPalette}
        >
          <Command />
        </button>
      </div>
      {showWorkspaceBadge && (
        <div className="workspace" data-tauri-drag-region>
          <PanelsTopLeft size={15} />
          <span>
            <strong>Local workspace</strong>
            <small>{desktop?.hostname ?? 'Windows'}</small>
          </span>
        </div>
      )}
      <div
        className="tab-strip"
        ref={tabStrip}
        role="tablist"
        aria-label="Terminal tabs"
        onKeyDown={(e) => {
          if (e.key === 'ContextMenu' || e.key === 'F10' && e.shiftKey) {
            const button = (e.target as HTMLElement).closest<HTMLButtonElement>('.tab-select');
            const id = button?.dataset.tabId;
            if (button && id) {
              e.preventDefault();
              const bounds = button.getBoundingClientRect();
              onTabMenu(id, bounds.left, bounds.bottom + 5);
            }
            return;
          }
          if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !liveTabs.length) return;
          if (e.altKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          const offset = e.key === 'ArrowLeft' ? -1 : 1;
          const idx = liveTabs.findIndex((t) => t.id === active);
          onSelect(liveTabs[((idx < 0 ? 0 : idx) + offset + liveTabs.length) % liveTabs.length].id);
        }}
        onDragOver={(e) => {
          if (!draggedId || !tabStrip.current) return;
          const bounds = tabStrip.current.getBoundingClientRect();
          if (e.clientX < bounds.left + 32) tabStrip.current.scrollLeft -= 16;
          if (e.clientX > bounds.right - 32) tabStrip.current.scrollLeft += 16;
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(undefined);
        }}
      >
        <div
          className={`tab-indicator${indicator.ready ? ' visible' : ''}${indicator.animate ? ' animated' : ''}`}
          aria-hidden="true"
          style={{
            transform: `translate3d(${indicator.x}px, 0, 0)`,
            width: `${indicator.width}px`,
          }}
        />
        {tabs.map((tab) => {
          const paneIds = collectTabPaneIds(tab);
          const activePane = panes[tab.activePaneId] ?? panes[paneIds[0]];
          const label = tabLabel(tab, panes, desktop);
          const fullPath = activePane ? panePath(activePane, desktop) : '';
          const displayPath = activePane ? paneDisplayPath(activePane, desktop) : '';
          const isClosing = closingTabs.has(tab.id);
          const isSelected = tab.id === active && !isClosing;
          const isExited = paneIds.some((pid) => Boolean(panes[pid]?.exited));
          const tabStatus = tabActivityIndicator(tab, panes, processesByPane);
          const displayLabel = label;
          const dropSide = dropTarget?.id === tab.id ? dropTarget.side : undefined;

          return (
            <div className={`tab${isSelected ? ' selected' : ''}${isClosing ? ' closing' : ''}${draggedId === tab.id ? ' dragging-tab' : ''}${dropSide ? ` drop-${dropSide}` : ''}`}
              key={tab.id} draggable={!isClosing}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!isClosing) onTabMenu(tab.id, e.clientX, e.clientY);
              }}
              onDragStart={(e) => {
                if (isClosing) { e.preventDefault(); return; }
                e.dataTransfer.setData('application/x-coterm-tab', tab.id);
                e.dataTransfer.effectAllowed = 'move';
                setDraggedId(tab.id);
              }}
              onDragOver={(e) => dragOver(e, tab.id)}
              onDrop={(e) => {
                e.preventDefault();
                const source = e.dataTransfer.getData('application/x-coterm-tab');
                if (source && dropTarget?.id === tab.id) onReorder(source, tab.id, dropTarget.side);
                setDraggedId(undefined);
                setDropTarget(undefined);
              }}
              onDragEnd={() => { setDraggedId(undefined); setDropTarget(undefined); }}>
              <button
                className="tab-select"
                role="tab"
                id={`tab-${tab.id}`}
                data-tab-id={tab.id}
                aria-controls={`pane-${tab.id}`}
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                title={fullPath ? `${displayLabel} — ${fullPath}` : displayLabel}
                onClick={() => onSelect(tab.id)}
                onDoubleClick={() => onRename(tab.id)}
              >
                <span className="icon-badge">
                  <Terminal size={12} />
                  {(tabStatus.status === 'blocked' ||
                    tabStatus.status === 'failed' ||
                    tabStatus.status === 'working' ||
                    tabStatus.unread ||
                    isExited) && (
                    <i
                      className={`status-dot status-${tabStatus.status}${isExited ? ' exited' : ''}${tabStatus.unread ? ' unread' : ''}`}
                      aria-hidden="true"
                    />
                  )}
                </span>
                <span className="tab-text">
                  <span className="tab-name">{displayLabel}</span>
                  {!tab.name && displayPath && <span className="tab-path">{displayPath}</span>}
                </span>
              </button>
              <button
                className="tab-close icon-button"
                title="Close tab"
                aria-label={`Close ${label} tab`}
                onClick={() => onClose(tab.id)}
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        className="icon-button new-trigger"
        title="New tab (Ctrl+Shift+T)"
        aria-label="New tab"
        aria-haspopup="menu"
        aria-expanded={menu?.kind === 'new'}
        data-menu-trigger="new"
        onClick={(e) => showMenu(e, 'new')}
      >
        <Plus />
      </button>
      <div className="window-drag-space" data-tauri-drag-region />
      <div className="window-controls">
        <button aria-label="Minimize" title="Minimize" onClick={() => void desktopWindow?.minimize()}>
          <Minus />
        </button>
        <button
          aria-label={maximized ? 'Restore' : 'Maximize'}
          title={maximized ? 'Restore' : 'Maximize'}
          onClick={() => void desktopWindow?.toggleMaximize()}
        >
          {maximized ? <Copy /> : <Square />}
        </button>
        <button
          className="window-close"
          aria-label="Close window"
          title="Close window"
          onClick={onCloseWindow}
        >
          <X />
        </button>
      </div>
    </header>
  );
}
