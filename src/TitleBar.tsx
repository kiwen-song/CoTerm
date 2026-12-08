import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Command, Copy, Menu, Minus, PanelsTopLeft, Plus, Square, Terminal, X } from 'lucide-react';
import { collectPaneIds } from './layout';
import { paneLabel, panePath, type DesktopInfo, type PaneState, type TabState } from './model';

export type MenuPosition = { kind: 'main' | 'new'; left: number; top: number };

type Props = {
  tabs: TabState[];
  panes: Record<string, PaneState>;
  active: string;
  closingTabs: Set<string>;
  desktop?: DesktopInfo;
  menu?: MenuPosition;
  onMenu: (menu: MenuPosition) => void;
  onCommandPalette: () => void;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
};

type Indicator = { x: number; width: number; ready: boolean; animate: boolean };

export function TitleBar({
  tabs,
  panes,
  active,
  closingTabs,
  desktop,
  menu,
  onMenu,
  onCommandPalette,
  onSelect,
  onClose,
}: Props) {
  const [maximized, setMaximized] = useState(false);
  const [indicator, setIndicator] = useState<Indicator>({ x: 0, width: 0, ready: false, animate: false });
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

  const liveTabs = tabs.filter((tab) => !closingTabs.has(tab.id));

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
          className="icon-button"
          title="Command palette (Ctrl+Shift+P)"
          aria-label="Command palette"
          onClick={onCommandPalette}
        >
          <Command />
        </button>
      </div>
      <div className="workspace" data-tauri-drag-region>
        <PanelsTopLeft size={15} />
        <span>
          <strong>Local workspace</strong>
          <small>{desktop?.hostname ?? 'Windows'}</small>
        </span>
      </div>
      <div
        className="tab-strip"
        ref={tabStrip}
        role="tablist"
        aria-label="Terminal tabs"
        onKeyDown={(e) => {
          if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || !liveTabs.length) return;
          e.preventDefault();
          const offset = e.key === 'ArrowLeft' ? -1 : 1;
          const idx = liveTabs.findIndex((t) => t.id === active);
          onSelect(liveTabs[((idx < 0 ? 0 : idx) + offset + liveTabs.length) % liveTabs.length].id);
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
          const paneIds = collectPaneIds(tab.root);
          const activePane = panes[tab.activePaneId] ?? panes[paneIds[0]];
          const label = activePane ? paneLabel(activePane, desktop) : 'Shell';
          const path = activePane ? panePath(activePane, desktop) : '';
          const isClosing = closingTabs.has(tab.id);
          const isSelected = tab.id === active && !isClosing;
          const isExited = paneIds.some((pid) => Boolean(panes[pid]?.exited));
          const displayLabel = paneIds.length > 1 ? `${label} (${paneIds.length})` : label;

          return (
            <div className={`tab${isSelected ? ' selected' : ''}${isClosing ? ' closing' : ''}`} key={tab.id}>
              <button
                className="tab-select"
                role="tab"
                id={`tab-${tab.id}`}
                aria-controls={`pane-${tab.id}`}
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                title={`${displayLabel} ${path}`}
                onClick={() => onSelect(tab.id)}
              >
                <span className="shell-glyph">
                  <Terminal size={12} />
                </span>
                <span className="tab-text">
                  <span className="tab-name">{displayLabel}</span>
                  <span className="tab-path">{path}</span>
                </span>
                <i className={`status-dot${isExited ? ' exited' : ''}`} aria-hidden="true" />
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
          onClick={() => void desktopWindow?.close()}
        >
          <X />
        </button>
      </div>
    </header>
  );
}
