import { useCallback, useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AppMenu } from './AppMenu';
import { Dialogs, type DialogKind } from './Dialogs';
import { TerminalPane } from './TerminalPane';
import { TitleBar, type MenuPosition } from './TitleBar';
import { defaultShellKey, newTab, readDefaultShell, type DesktopInfo, type Shell } from './model';

export default function App() {
  const [defaultShell, setDefaultShell] = useState(readDefaultShell);
  const [workspace, setWorkspace] = useState(() => {
    const first = newTab(defaultShell);
    return { tabs: [first], active: first.id };
  });
  const [desktop, setDesktop] = useState<DesktopInfo>();
  const [menu, setMenu] = useState<MenuPosition>();
  const [dialog, setDialog] = useState<DialogKind>();
  const { tabs, active } = workspace;

  useEffect(() => {
    if (isTauri()) void invoke<DesktopInfo>('desktop_info').then(setDesktop);
  }, []);
  const dismissMenu = useCallback(() => setMenu(undefined), []);
  function openTab(shell: Shell) {
    const tab = newTab(shell);
    setWorkspace((prev) => ({ tabs: [...prev.tabs, tab], active: tab.id }));
    setMenu(undefined); setDialog(undefined);
  }
  function selectTab(id: string) {
    setWorkspace((prev) => ({ ...prev, active: id }));
    setMenu(undefined);
  }
  function closeWindow() {
    if (isTauri()) void getCurrentWindow().close();
  }
  function closeTab(id: string) {
    if (tabs.length === 1) { closeWindow(); return; }
    setWorkspace((prev) => {
      const index = prev.tabs.findIndex((t) => t.id === id);
      const next = prev.tabs.filter((t) => t.id !== id);
      return { tabs: next, active: prev.active === id ? next[Math.min(index, next.length - 1)].id : prev.active };
    });
    setMenu(undefined);
  }
  function showDialog(kind: DialogKind) { setMenu(undefined); setDialog(kind); }
  const onDirectory = useCallback((id: string, cwd: string) => {
    setWorkspace((prev) => {
      if (!prev.tabs.some((tab) => tab.id === id && tab.cwd !== cwd)) return prev;
      return { ...prev, tabs: prev.tabs.map((tab) => tab.id === id ? { ...tab, cwd } : tab) };
    });
  }, []);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.isComposing || e.altKey && e.ctrlKey || dialog) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey && e.shiftKey && key === 't') openTab(defaultShell);
      else if (e.ctrlKey && e.shiftKey && key === 'w') closeTab(active);
      else if (e.ctrlKey && key === 'tab') {
        const offset = e.shiftKey ? -1 : 1;
        selectTab(tabs[(tabs.findIndex((t) => t.id === active) + offset + tabs.length) % tabs.length].id);
      } else if (e.ctrlKey && !e.shiftKey && key === ',') showDialog('settings');
      else if (key === 'f1') showDialog('about');
      else if (e.altKey && key === 'f') document.querySelector<HTMLButtonElement>('[data-menu-trigger="main"]')?.click();
      else return;
      e.preventDefault(); e.stopPropagation();
    }
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  });

  return <main className="desktop">
    <TitleBar {...{ tabs, active, desktop, menu }} onSelect={selectTab} onClose={closeTab}
      onMenu={(position) => setMenu((prev) => prev?.kind === position.kind ? undefined : position)} />
    <div className="terminal-deck">
      {tabs.map((tab) => <TerminalPane key={tab.id} tab={tab} desktop={desktop} visible={tab.id === active}
        focused={tab.id === active && !menu && !dialog} onDirectory={onDirectory} />)}
    </div>
    {menu && <AppMenu key={menu.kind} position={menu} defaultShell={defaultShell} onDismiss={dismissMenu}
      onNew={openTab} onSettings={() => showDialog('settings')} onAbout={() => showDialog('about')} onCloseWindow={closeWindow} />}
    {dialog && <Dialogs key={dialog} kind={dialog} desktop={desktop} defaultShell={defaultShell}
      onDefault={(shell) => { localStorage.setItem(defaultShellKey, shell); setDefaultShell(shell); }}
      onNew={openTab} onClose={() => setDialog(undefined)} />}
  </main>;
}
