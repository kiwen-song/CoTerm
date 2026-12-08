import { useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Check,
  Keyboard,
  Minus,
  Palette,
  Plus,
  Search,
  SquareTerminal,
  Terminal,
  X,
} from 'lucide-react';
import type { CommandDef } from './commands';
import {
  availableProfiles,
  fontPresets,
  terminalThemes,
  type Appearance,
  type CursorStyle,
  type DesktopInfo,
  type TerminalSettings,
  type WindowMaterial,
} from './model';

export type DialogKind = 'settings' | 'about';
type SettingsSection = 'Interface' | 'Theme' | 'Terminal' | 'Shells' | 'Shortcuts';

type Props = {
  kind: DialogKind;
  closing: boolean;
  desktop?: DesktopInfo;
  defaultProfileId: string;
  appearance: Appearance;
  terminal: TerminalSettings;
  commands: CommandDef[];
  onDefaultProfile: (profileId: string) => void;
  onAppearance: (patch: Partial<Appearance>) => void;
  onTerminal: (patch: Partial<TerminalSettings>) => void;
  onNew: (profileId: string) => void;
  onClose: () => void;
};

const sections = [
  [AppWindow, 'Interface'],
  [Palette, 'Theme'],
  [SquareTerminal, 'Terminal'],
  [Terminal, 'Shells'],
  [Keyboard, 'Shortcuts'],
] as const;

const materials: readonly { id: WindowMaterial; label: string }[] = [
  { id: 'acrylic', label: 'Acrylic' },
  { id: 'mica', label: 'Mica' },
  { id: 'solid', label: 'Solid' },
];

const cursorStyles: readonly { id: CursorStyle; label: string }[] = [
  { id: 'block', label: 'Block' },
  { id: 'underline', label: 'Underline' },
  { id: 'bar', label: 'Bar' },
];

export function Dialogs({
  kind,
  closing,
  desktop,
  defaultProfileId,
  appearance,
  terminal,
  commands,
  onDefaultProfile,
  onAppearance,
  onTerminal,
  onNew,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<SettingsSection>('Interface');
  const settings = kind === 'settings';

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    if (settings) searchInput.current?.focus();
    else dialog.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [settings]);

  const materialIndex = Math.max(
    0,
    materials.findIndex((m) => m.id === appearance.material),
  );
  const cursorIndex = Math.max(
    0,
    cursorStyles.findIndex((c) => c.id === terminal.cursorStyle),
  );
  const profiles = availableProfiles(desktop);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={settings ? 'settings-dialog' : 'about-dialog'}
      data-state={closing ? 'closing' : 'open'}
      aria-label={settings ? 'Settings' : 'About CoTerm'}
      onCancel={(e) => {
        e.preventDefault();
        if (!closing) onClose();
      }}
      onClick={(e) => {
        if (closing || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
      }}
    >
      <button className="icon-button dialog-close" aria-label="Close dialog" onClick={onClose}>
        <X />
      </button>
      {settings ? (
        <>
          <aside className="settings-nav">
            <label className="settings-search">
              <Search size={14} aria-hidden="true" />
              <input
                ref={searchInput}
                placeholder="Search…"
                aria-label="Search settings"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <h2>Settings</h2>
            <nav aria-label="Settings sections">
              {sections
                .filter(([, name]) => name.toLowerCase().includes(search.toLowerCase()))
                .map(([Icon, name]) => {
                  const current = name === section;
                  return (
                    <button
                      key={name}
                      aria-current={current ? 'page' : undefined}
                      onClick={() => setSection(name)}
                    >
                      <Icon />
                      <span>{name}</span>
                    </button>
                  );
                })}
            </nav>
          </aside>
          <div className="settings-content">
            <div className="settings-panel" key={section}>
              {section === 'Interface' && (
                <>
                  <h1>Interface</h1>
                  <p>Tune window translucency, frosted surfaces, and UI transitions.</p>
                  <section>
                    <h3>Window surface</h3>
                    <div className="setting-row">
                      <div>
                        <span id="material-label">Backdrop material</span>
                        <small>Controls native desktop blur behind chrome and floating layers.</small>
                      </div>
                      <div className="segmented" role="radiogroup" aria-labelledby="material-label">
                        <span
                          className="segmented-thumb"
                          aria-hidden="true"
                          style={{ transform: `translate3d(${materialIndex * 100}%, 0, 0)` }}
                        />
                        {materials.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="radio"
                            aria-checked={appearance.material === item.id}
                            className={`segmented-option${appearance.material === item.id ? ' active' : ''}`}
                            onClick={() => onAppearance({ material: item.id })}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="setting-row">
                      <div>
                        <span id="pane-glass-label">Translucent terminal canvas</span>
                        <small>
                          {appearance.material === 'solid'
                            ? 'Switch backdrop material to Acrylic or Mica to enable canvas translucency.'
                            : 'Allow subtle frosted backdrop bleed behind terminal output.'}
                        </small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-labelledby="pane-glass-label"
                        aria-checked={appearance.translucentPane && appearance.material !== 'solid'}
                        disabled={appearance.material === 'solid'}
                        className="toggle-switch"
                        onClick={() => onAppearance({ translucentPane: !appearance.translucentPane })}
                      >
                        <span className="toggle-knob" />
                      </button>
                    </div>
                  </section>
                  <section>
                    <h3>Motion</h3>
                    <div className="setting-row">
                      <div>
                        <span id="motion-label">Smooth animations</span>
                        <small>Subtle transitions for tabs, menus, dialogs, and pane switching.</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-labelledby="motion-label"
                        aria-checked={appearance.animations}
                        className="toggle-switch"
                        onClick={() => onAppearance({ animations: !appearance.animations })}
                      >
                        <span className="toggle-knob" />
                      </button>
                    </div>
                  </section>
                </>
              )}

              {section === 'Theme' && (
                <>
                  <h1>Theme</h1>
                  <p>Select a calibrated terminal color palette designed for neutral dark surfaces.</p>
                  <section>
                    <h3>Terminal palette</h3>
                    <div className="theme-list" role="radiogroup" aria-label="Terminal theme">
                      {terminalThemes.map((preset) => {
                        const active = preset.id === terminal.themeId;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`theme-option${active ? ' active' : ''}`}
                            onClick={() => onTerminal({ themeId: preset.id })}
                          >
                            <div className="theme-swatches" aria-hidden="true">
                              {preset.swatches.map((hex, idx) => (
                                <span key={idx} style={{ background: hex }} />
                              ))}
                            </div>
                            <div className="theme-meta">
                              <strong>{preset.name}</strong>
                              <small>{preset.description}</small>
                            </div>
                            {active && <Check size={14} className="theme-check" />}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </>
              )}

              {section === 'Terminal' && (
                <>
                  <h1>Terminal</h1>
                  <p>Configure typography, cursor behavior, scrollback, and clipboard safeguards.</p>
                  <section>
                    <h3>Typography</h3>
                    <div className="setting-row">
                      <label htmlFor="font-family">Font family</label>
                      <select
                        id="font-family"
                        value={terminal.fontFamily}
                        onChange={(e) => onTerminal({ fontFamily: e.target.value })}
                      >
                        {fontPresets.map((f) => (
                          <option key={f.label} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="setting-row">
                      <div>
                        <span>Font size</span>
                        <small>Use Ctrl+Scroll or Ctrl+= / Ctrl+- to zoom quickly.</small>
                      </div>
                      <div className="stepper">
                        <button
                          type="button"
                          className="icon-button"
                          aria-label="Decrease font size"
                          disabled={terminal.fontSize <= 10}
                          onClick={() => onTerminal({ fontSize: Math.max(10, terminal.fontSize - 1) })}
                        >
                          <Minus />
                        </button>
                        <span className="stepper-value">{terminal.fontSize} px</span>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label="Increase font size"
                          disabled={terminal.fontSize >= 28}
                          onClick={() => onTerminal({ fontSize: Math.min(28, terminal.fontSize + 1) })}
                        >
                          <Plus />
                        </button>
                      </div>
                    </div>
                    <div className="setting-row">
                      <label htmlFor="line-height">Line height</label>
                      <select
                        id="line-height"
                        value={String(terminal.lineHeight)}
                        onChange={(e) => onTerminal({ lineHeight: Number(e.target.value) })}
                      >
                        <option value="1.05">1.05 (Compact)</option>
                        <option value="1.15">1.15 (Default)</option>
                        <option value="1.25">1.25 (Relaxed)</option>
                        <option value="1.4">1.40 (Spacious)</option>
                      </select>
                    </div>
                  </section>
                  <section>
                    <h3>Cursor &amp; buffer</h3>
                    <div className="setting-row">
                      <span id="cursor-style-label">Cursor shape</span>
                      <div className="segmented" role="radiogroup" aria-labelledby="cursor-style-label">
                        <span
                          className="segmented-thumb"
                          aria-hidden="true"
                          style={{ transform: `translate3d(${cursorIndex * 100}%, 0, 0)` }}
                        />
                        {cursorStyles.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            role="radio"
                            aria-checked={terminal.cursorStyle === item.id}
                            className={`segmented-option${terminal.cursorStyle === item.id ? ' active' : ''}`}
                            onClick={() => onTerminal({ cursorStyle: item.id })}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="setting-row">
                      <span id="cursor-blink-label">Blinking cursor</span>
                      <button
                        type="button"
                        role="switch"
                        aria-labelledby="cursor-blink-label"
                        aria-checked={terminal.cursorBlink}
                        className="toggle-switch"
                        onClick={() => onTerminal({ cursorBlink: !terminal.cursorBlink })}
                      >
                        <span className="toggle-knob" />
                      </button>
                    </div>
                    <div className="setting-row">
                      <label htmlFor="scrollback-lines">Scrollback lines</label>
                      <select
                        id="scrollback-lines"
                        value={String(terminal.scrollback)}
                        onChange={(e) => onTerminal({ scrollback: Number(e.target.value) })}
                      >
                        <option value="5000">5,000</option>
                        <option value="10000">10,000</option>
                        <option value="25000">25,000</option>
                        <option value="50000">50,000</option>
                      </select>
                    </div>
                  </section>
                  <section>
                    <h3>Clipboard</h3>
                    <div className="setting-row">
                      <div>
                        <span id="copy-select-label">Copy on select</span>
                        <small>Automatically copy selected terminal text to the clipboard.</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-labelledby="copy-select-label"
                        aria-checked={terminal.copyOnSelect}
                        className="toggle-switch"
                        onClick={() => onTerminal({ copyOnSelect: !terminal.copyOnSelect })}
                      >
                        <span className="toggle-knob" />
                      </button>
                    </div>
                    <div className="setting-row">
                      <div>
                        <span id="multiline-paste-label">Confirm multi-line paste</span>
                        <small>Ask before pasting text containing line breaks to avoid unintended execution.</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-labelledby="multiline-paste-label"
                        aria-checked={terminal.confirmMultilinePaste}
                        className="toggle-switch"
                        onClick={() => onTerminal({ confirmMultilinePaste: !terminal.confirmMultilinePaste })}
                      >
                        <span className="toggle-knob" />
                      </button>
                    </div>
                  </section>
                </>
              )}

              {section === 'Shells' && (
                <>
                  <h1>Shells</h1>
                  <p>Choose the default shell profile for new terminal tabs.</p>
                  <section>
                    <h3>Startup</h3>
                    <div className="setting-row">
                      <label htmlFor="default-shell">Default profile</label>
                      <select
                        id="default-shell"
                        value={defaultProfileId}
                        onChange={(e) => onDefaultProfile(e.target.value)}
                      >
                        {profiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </section>
                  <section>
                    <h3>Detected profiles</h3>
                    {profiles.map((profile) => (
                      <div className="setting-row" key={profile.id}>
                        <div>
                          <span>{profile.name}</span>
                          <small>{profile.detail}</small>
                        </div>
                        <button
                          className="secondary-button"
                          aria-label={`Open ${profile.name} tab`}
                          onClick={() => onNew(profile.id)}
                        >
                          Open tab
                        </button>
                      </div>
                    ))}
                  </section>
                  <section>
                    <h3>Local workspace</h3>
                    <div className="setting-row">
                      <span>Starting directory</span>
                      <span className="setting-value">{desktop?.cwd ?? '—'}</span>
                    </div>
                    <div className="setting-row">
                      <span>Computer</span>
                      <span className="setting-value">{desktop?.hostname ?? '—'}</span>
                    </div>
                  </section>
                </>
              )}

              {section === 'Shortcuts' && (
                <>
                  <h1>Shortcuts</h1>
                  <p>Built-in keyboard bindings across tabs, split panes, and editing.</p>
                  <section>
                    <h3>Keybindings</h3>
                    {commands
                      .filter((c) => c.shortcut)
                      .map((cmd) => (
                        <div className="setting-row" key={cmd.id}>
                          <span>{cmd.label}</span>
                          <kbd className="shortcut-chip">{cmd.shortcut}</kbd>
                        </div>
                      ))}
                  </section>
                </>
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="about-content">
          <img src="/coterm.png" alt="" className="about-mark" draggable={false} />
          <h1>CoTerm</h1>
          <p className="about-version">Version {desktop?.version ?? '0.1.0'}</p>
          <p>Windows desktop</p>
          <p className="about-detail">PowerShell, Command Prompt, Git Bash, and WSL via ConPTY</p>
        </div>
      )}
    </dialog>
  );
}
