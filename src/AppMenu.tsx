import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AppWindow, Check, ChevronRight, Command, Info, Plus, Settings, Terminal } from 'lucide-react';
import { shellNames, type Shell } from './model';
import type { MenuPosition } from './TitleBar';

type Props = {
  position: MenuPosition;
  defaultShell: Shell;
  onDismiss: () => void;
  onNew: (shell: Shell) => void;
  onSettings: () => void;
  onAbout: () => void;
  onCloseWindow: () => void;
};
type Item = { label: string; icon?: ReactNode; shortcut?: string; run?: () => void; branch?: boolean };

export function AppMenu({ position, defaultShell, onDismiss, onNew, onSettings, onAbout, onCloseWindow }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const branch = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState('');
  const [flyout, setFlyout] = useState(false);
  const main = position.kind === 'main';
  useEffect(() => {
    if (main) search.current?.focus();
    else root.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const outside = (e: PointerEvent) => {
      const target = e.target as Element;
      if (!root.current?.contains(target) && !target.closest('[data-menu-trigger]')) onDismiss();
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [main, onDismiss]);

  function shellItems() {
    return (Object.keys(shellNames) as Shell[]).map((shell) =>
      <button role="menuitem" key={shell} className="menu-row" onClick={() => onNew(shell)}>
        <Terminal /><span>{shellNames[shell]}</span>{shell === defaultShell && <Check className="default-check" aria-label="Default shell" />}
      </button>);
  }
  const groups: Item[][] = [
    [{ label: 'New Tab', icon: <Plus />, shortcut: 'Ctrl+Shift+T', run: () => onNew(defaultShell) },
      { label: 'New Window', icon: <AppWindow />, shortcut: 'Ctrl+N' },
      { label: 'Open New Tab', branch: true, run: () => setFlyout(true) }],
    ['Tab', 'Pane', 'Edit', 'View', 'Session', 'Favorites', 'Preferences', 'Server'].map((label) => ({ label, branch: true })),
    [{ label: 'Settings…', icon: <Settings />, shortcut: 'Ctrl+,', run: onSettings },
      { label: 'Command Palette…', icon: <Command />, shortcut: 'Ctrl+Shift+P' }],
    [{ label: 'Check for Updates…' }, { label: 'About CoTerm', icon: <Info />, shortcut: 'F1', run: onAbout }],
    [{ label: 'Close Window', icon: <AppWindow />, shortcut: 'Alt+F4', run: onCloseWindow }],
  ];
  const filtered = groups.map((group) => group.filter((item) => item.label.toLowerCase().includes(query.toLowerCase()))).filter((g) => g.length);
  const width = main ? 278 : 202;
  const left = Math.max(4, Math.min(position.left, window.innerWidth - width - 6));
  const branchBounds = branch.current?.getBoundingClientRect();

  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape' || (e.key === 'ArrowLeft' && flyout)) {
      e.preventDefault(); e.stopPropagation();
      if (flyout) { setFlyout(false); branch.current?.focus(); } else onDismiss();
      return;
    }
    if (e.key === 'ArrowRight' && document.activeElement === branch.current) {
      e.preventDefault(); setFlyout(true);
      requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>('.flyout button')?.focus());
      return;
    }
    const container = (document.activeElement as Element | null)?.closest('.flyout') ?? root.current?.querySelector('.menu-surface');
    const buttons = Array.from(container?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []);
    if (e.key === 'Enter' && document.activeElement === search.current) { e.preventDefault(); buttons[0]?.click(); }
    if (!buttons.length || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + (e.key === 'ArrowDown' ? 1 : index < 0 ? 0 : -1) + buttons.length) % buttons.length].focus();
  }

  return <div ref={root} className="menu-position" style={{ left, top: position.top, width }} onKeyDown={keys}>
    <div className="menu-surface" role="menu" aria-label={main ? 'Application menu' : 'New tab shell'} style={{ maxHeight: `calc(100dvh - ${position.top + 6}px)` }}>
      {main ? <>
        <input ref={search} className="menu-search" aria-label="Search menu" placeholder="Search" value={query}
          onChange={(e) => { setQuery(e.target.value); setFlyout(false); }} />
        {filtered.map((group, i) => <div className="menu-group" key={i}>
          {group.map((item) => <button key={item.label} ref={item.branch && item.run ? branch : undefined}
            className="menu-row" role="menuitem" disabled={!item.run} aria-haspopup={item.branch && item.run ? 'menu' : undefined}
            aria-expanded={item.branch && item.run ? flyout : undefined} onClick={item.run}
            onMouseEnter={() => setFlyout(Boolean(item.branch && item.run))}>
            {item.icon ?? <i />}<span>{item.label}</span>
            {item.shortcut ? <kbd>{item.shortcut}</kbd> : item.branch ? <ChevronRight className="menu-chevron" /> : null}
          </button>)}
        </div>)}
        {!filtered.length && <p className="empty-search">No matching commands</p>}
      </> : shellItems()}
    </div>
    {main && flyout && branchBounds && <div className="menu-surface flyout" role="menu" aria-label="Open shell"
      style={{ top: Math.min(branchBounds.top - 4, window.innerHeight - 76), left: left + width + 202 < window.innerWidth ? left + width - 1 : left - 200 }}>
      {shellItems()}
    </div>}
  </div>;
}
