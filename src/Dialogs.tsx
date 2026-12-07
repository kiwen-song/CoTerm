import { useEffect, useRef, useState } from 'react';
import { AppWindow, Bell, Braces, Download, Globe, Keyboard, Palette, Search, Server, SquareTerminal, Terminal, X } from 'lucide-react';
import { shellNames, type DesktopInfo, type Shell } from './model';

export type DialogKind = 'settings' | 'about';
type Props = {
  kind: DialogKind;
  desktop?: DesktopInfo;
  defaultShell: Shell;
  onDefault: (shell: Shell) => void;
  onNew: (shell: Shell) => void;
  onClose: () => void;
};

const sections = [
  [Server, 'Server'], [AppWindow, 'Interface'], [Palette, 'Theme'], [SquareTerminal, 'Terminal'],
  [Terminal, 'Shells'], [Keyboard, 'Shortcuts'], [Bell, 'Notifications'], [Globe, 'Remote Hosts'],
  [Download, 'Setup'], [Braces, 'Developer'],
] as const;

export function Dialogs({ kind, desktop, defaultShell, onDefault, onNew, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [search, setSearch] = useState('');
  const settings = kind === 'settings';
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    if (!settings) closeButton.current?.focus();
    return () => dialog.close();
  }, [settings]);

  return <dialog ref={ref} className={settings ? 'settings-dialog' : 'about-dialog'} aria-label={settings ? 'Settings' : 'About CoTerm'}
    onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => {
      if (e.target !== e.currentTarget) return;
      const r = e.currentTarget.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
    }}>
    <button ref={closeButton} className="icon-button dialog-close" aria-label="Close dialog" onClick={onClose}><X /></button>
    {settings ? <>
      <aside className="settings-nav">
        <label className="settings-search"><Search size={14} /><input autoFocus placeholder="Search…" aria-label="Search settings" value={search}
          onChange={(e) => setSearch(e.target.value)} /></label>
        <h2>Settings</h2>
        <nav aria-label="Settings sections">
          {sections.filter(([, name]) => name.toLowerCase().includes(search.toLowerCase())).map(([Icon, name]) =>
            <button key={name} disabled={name !== 'Shells'} aria-current={name === 'Shells' ? 'page' : undefined}>
              <Icon />{name}
            </button>)}
        </nav>
      </aside>
      <div className="settings-content">
        <h1>Shells</h1>
        <p>Choose which shell opens in a new terminal tab.</p>
        <section>
          <h3>Startup</h3>
          <div className="setting-row">
            <label htmlFor="default-shell">Default shell</label>
            <select id="default-shell" value={defaultShell} onChange={(e) => onDefault(e.target.value as Shell)}>
              <option value="powershell">PowerShell</option><option value="wsl">WSL</option>
            </select>
          </div>
        </section>
        <section>
          <h3>Shell profiles</h3>
          {(Object.keys(shellNames) as Shell[]).map((shell) => <div className="setting-row" key={shell}>
            <div><span>{shellNames[shell]}</span>
              <small>{shell === 'powershell' ? `${desktop?.powershellName ?? 'pwsh'}.exe` : 'wsl.exe · Default distribution'}</small>
            </div>
            <button className="secondary-button" aria-label={`Open ${shellNames[shell]} tab`} onClick={() => onNew(shell)}>Open tab</button>
          </div>)}
        </section>
        <section>
          <h3>Local workspace</h3>
          <div className="setting-row"><span>Starting directory</span><span className="setting-value">{desktop?.cwd ?? '—'}</span></div>
          <div className="setting-row"><span>Computer</span><span className="setting-value">{desktop?.hostname ?? '—'}</span></div>
        </section>
      </div>
    </> : <div className="about-content">
      <img src="/coterm.png" alt="" className="about-mark" draggable={false} />
      <h1>CoTerm</h1>
      <p>Version {desktop?.version ?? '0.1.0'}</p>
      <p>Windows desktop</p>
      <p className="about-detail">PowerShell and WSL via ConPTY</p>
      <button className="secondary-button" disabled>Check for Updates</button>
    </div>}
  </dialog>;
}
