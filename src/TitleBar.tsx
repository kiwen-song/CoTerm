import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Command, Copy, Eye, Menu, Minus, PanelsTopLeft, Plus, Square, Terminal, X } from 'lucide-react';
import { tabLabel, tabPath, type DesktopInfo, type Tab } from './model';

export type MenuPosition = { kind: 'main' | 'new'; left: number; top: number };
type Props = {
  tabs: Tab[];
  active: string;
  desktop?: DesktopInfo;
  menu?: MenuPosition;
  onMenu: (menu: MenuPosition) => void;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
};

export function TitleBar({ tabs, active, desktop, menu, onMenu, onSelect, onClose }: Props) {
  const [maximized, setMaximized] = useState(false);
  const tabStrip = useRef<HTMLDivElement>(null);
  const desktopWindow = isTauri() ? getCurrentWindow() : undefined;
  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    let live = true;
    const update = async () => { const value = await win.isMaximized(); if (live) setMaximized(value); };
    void update();
    const listener = win.onResized(update);
    return () => { live = false; void listener.then((unlisten) => unlisten()); };
  }, []);
  useEffect(() => {
    tabStrip.current?.querySelector('[aria-selected="true"]')?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  function showMenu(event: MouseEvent<HTMLButtonElement>, kind: MenuPosition['kind']) {
    const bounds = event.currentTarget.getBoundingClientRect();
    onMenu({ kind, left: bounds.left, top: bounds.bottom + 1 });
  }
  return <header className="titlebar" data-tauri-drag-region>
      <div className="app-identity" data-tauri-drag-region><img src="/coterm.png" alt="CoTerm" draggable={false} /></div>
      <button className="icon-button main-trigger" aria-label="Main menu" aria-haspopup="menu"
        aria-expanded={menu?.kind === 'main'} data-menu-trigger="main" onClick={(e) => showMenu(e, 'main')} title="Main menu (Alt+F)"><Menu /></button>
      <i className="title-divider" />
      <div className="workspace-tools">
        <button className="icon-button" title="Views" aria-label="Views" disabled><Eye /></button>
        <button className="icon-button" title="Command palette" aria-label="Command palette" disabled><Command /></button>
      </div>
      <div className="workspace" data-tauri-drag-region>
        <PanelsTopLeft size={15} />
        <span><strong>Local workspace</strong><small>{desktop?.hostname ?? 'Windows'}</small></span>
      </div>
      <div className="tab-strip" ref={tabStrip} role="tablist" aria-label="Terminal tabs" onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const offset = e.key === 'ArrowLeft' ? -1 : 1;
        onSelect(tabs[(tabs.findIndex((t) => t.id === active) + offset + tabs.length) % tabs.length].id);
      }}>
        {tabs.map((tab) => {
          const label = tabLabel(tab, desktop);
          const path = tabPath(tab, desktop);
          return <div className={`tab${tab.id === active ? ' selected' : ''}`} key={tab.id}>
            <button className="tab-select" role="tab" id={`tab-${tab.id}`} aria-controls={`pane-${tab.id}`}
              aria-selected={tab.id === active} tabIndex={tab.id === active ? 0 : -1}
              title={`${label} ${path}`} onClick={() => onSelect(tab.id)}>
              <span className="shell-glyph"><Terminal size={13} /></span>
              <span className="tab-text">{label} <span>{path}</span></span>
            </button>
            <button className="tab-close icon-button" title="Close tab" aria-label={`Close ${label} tab`} onClick={() => onClose(tab.id)}><X size={13} /></button>
          </div>;
        })}
      </div>
      <button className="icon-button new-trigger" title="New tab" aria-label="New tab" aria-haspopup="menu"
        aria-expanded={menu?.kind === 'new'} data-menu-trigger="new" onClick={(e) => showMenu(e, 'new')}><Plus /></button>
      <div className="window-drag-space" data-tauri-drag-region />
      <div className="window-controls">
        <button aria-label="Minimize" title="Minimize" onClick={() => void desktopWindow?.minimize()}><Minus /></button>
        <button aria-label={maximized ? 'Restore' : 'Maximize'} title={maximized ? 'Restore' : 'Maximize'} onClick={() => void desktopWindow?.toggleMaximize()}>
          {maximized ? <Copy /> : <Square />}
        </button>
        <button className="window-close" aria-label="Close window" title="Close window" onClick={() => void desktopWindow?.close()}><X /></button>
      </div>
  </header>;
}
