import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AppWindow,
  Check,
  Download,
  Keyboard,
  LayoutPanelLeft,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Search,
  SquareTerminal,
  Terminal,
  Upload,
} from 'lucide-react';
import {
  accentPresets,
  defaultPresetForMode,
  resolveColorMode,
  uiPresets,
  type Appearance,
  type ColorMode,
  type PaneHeaderMode,
  type TabLayoutMode,
  type UiDensity,
  type WindowMaterial,
} from './appearance';
import type { CommandDef } from './commands';
import { FontPicker } from './FontPicker';
import {
  composeTerminalFontFamily,
  fontSupportsCjk,
  loadSystemFonts,
  parseFontList,
  type SystemFont,
  type TerminalFontConfig,
} from './fonts';
import {
  availableProfiles,
  defaultThemeForMode,
  exportConfigJson,
  getThemePreset,
  parseImportedConfig,
  terminalThemes,
  type AppConfig,
  type CursorStyle,
  type DesktopInfo,
  type TerminalSettings,
} from './model';

type SettingsSection = 'Interface' | 'Layout' | 'Theme' | 'Terminal' | 'Shells' | 'Shortcuts';

type Props = {
  desktop?: DesktopInfo;
  config: AppConfig;
  commands: CommandDef[];
  onDefaultProfile: (profileId: string) => void;
  onAppearance: (patch: Partial<Appearance>) => void;
  onTerminal: (patch: Partial<TerminalSettings>) => void;
  onTerminalFont: (patch: Partial<TerminalFontConfig>) => void;
  onReplaceConfig: (next: AppConfig) => void;
  onResetDefaults: () => void;
  onNew: (profileId: string) => void;
};

const sections = [
  [AppWindow, 'Interface', 'appearance color mode light dark opacity accent material surface ui font animation'],
  [LayoutPanelLeft, 'Layout', 'sidebar tabs header toolbar padding split dim workspace position width'],
  [Palette, 'Theme', 'terminal palette colors ansi dark light'],
  [SquareTerminal, 'Terminal', 'font family monospace english chinese cjk fallback size line height weight letter spacing cursor scrollback clipboard'],
  [Terminal, 'Shells', 'default profile powershell wsl cmd git bash directory'],
  [Keyboard, 'Shortcuts', 'keybindings hotkeys'],
] as const;

const colorModes: readonly { id: ColorMode; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'System' },
];

const materials: readonly { id: WindowMaterial; label: string }[] = [
  { id: 'acrylic', label: 'Acrylic' },
  { id: 'mica', label: 'Mica' },
  { id: 'solid', label: 'Solid' },
];

const densities: readonly { id: UiDensity; label: string }[] = [
  { id: 'compact', label: 'Compact' },
  { id: 'default', label: 'Default' },
  { id: 'comfortable', label: 'Spacious' },
];

const paneHeaderModes: readonly { id: PaneHeaderMode; label: string }[] = [
  { id: 'always', label: 'Always' },
  { id: 'multi', label: 'Split only' },
  { id: 'hidden', label: 'Hidden' },
];

const tabLayouts: readonly { id: TabLayoutMode; label: string }[] = [
  { id: 'top', label: 'Top tabs' },
  { id: 'sidebar', label: 'Sidebar' },
];

const sidebarSides: readonly { id: 'left' | 'right'; label: string }[] = [
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
];

const cursorStyles: readonly { id: CursorStyle; label: string }[] = [
  { id: 'block', label: 'Block' },
  { id: 'underline', label: 'Underline' },
  { id: 'bar', label: 'Bar' },
];

export function SettingsDialog({
  desktop,
  config,
  commands,
  onDefaultProfile,
  onAppearance,
  onTerminal,
  onTerminalFont,
  onReplaceConfig,
  onResetDefaults,
  onNew,
}: Props) {
  const searchInput = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<SettingsSection>('Interface');
  const [systemFonts, setSystemFonts] = useState<SystemFont[]>([]);
  const [fontsLoading, setFontsLoading] = useState(true);
  const [extraFallbackDraft, setExtraFallbackDraft] = useState(() => config.terminal.font.extraFallbacks.join(', '));
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const { appearance, terminal, defaultProfileId } = config;

  useEffect(() => {
    searchInput.current?.focus();
  }, []);

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [section]);

  useEffect(() => {
    let active = true;
    void loadSystemFonts().then((list) => {
      if (!active) return;
      setSystemFonts(list);
      setFontsLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setExtraFallbackDraft(terminal.font.extraFallbacks.join(', '));
  }, [terminal.font.extraFallbacks]);

  useEffect(() => {
    if (!statusMessage) return;
    const timer = window.setTimeout(() => setStatusMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  const resolvedMode = resolveColorMode(appearance.colorMode);
  const colorModeIndex = Math.max(0, colorModes.findIndex((m) => m.id === appearance.colorMode));
  const materialIndex = Math.max(0, materials.findIndex((m) => m.id === appearance.material));
  const densityIndex = Math.max(0, densities.findIndex((d) => d.id === appearance.density));
  const headerModeIndex = Math.max(0, paneHeaderModes.findIndex((m) => m.id === appearance.paneHeaderMode));
  const tabLayoutIndex = Math.max(0, tabLayouts.findIndex((m) => m.id === appearance.defaultTabLayout));
  const sidebarSideIndex = Math.max(0, sidebarSides.findIndex((m) => m.id === appearance.sidebarSide));
  const cursorIndex = Math.max(0, cursorStyles.findIndex((c) => c.id === terminal.cursorStyle));

  const profiles = availableProfiles(desktop);
  const activeThemePreset = getThemePreset(terminal.themeId);
  const composedFontFamily = composeTerminalFontFamily(terminal.font);
  const primaryHasCjk = fontSupportsCjk(terminal.font.primary, systemFonts);

  const filteredSections = sections.filter(([, name, keywords]) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return name.toLowerCase().includes(q) || keywords.includes(q);
  });

  function handleColorModeChange(nextMode: ColorMode) {
    const nextResolved = resolveColorMode(nextMode);
    const currentPreset = uiPresets.find((p) => p.id === appearance.uiPreset);
    const appearancePatch: Partial<Appearance> = { colorMode: nextMode };
    if (appearance.uiPreset !== 'custom' && (!currentPreset || currentPreset.mode !== nextResolved)) {
      appearancePatch.uiPreset = defaultPresetForMode(nextResolved);
    }
    onAppearance(appearancePatch);

    // Pair terminal palette polarity smoothly when switching Dark <-> Light
    if (activeThemePreset.mode !== nextResolved) {
      onTerminal({ themeId: defaultThemeForMode(nextResolved) });
    }
  }

  function handleExportJson() {
    try {
      const json = exportConfigJson(config);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'coterm-settings.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setStatusMessage({ kind: 'ok', text: 'Exported coterm-settings.json' });
    } catch {
      setStatusMessage({ kind: 'error', text: 'Failed to export settings.' });
    }
  }

  function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseImportedConfig(text);
      if (!parsed.ok) {
        setStatusMessage({ kind: 'error', text: parsed.error });
        return;
      }
      onReplaceConfig(parsed.config);
      setStatusMessage({ kind: 'ok', text: `Imported settings from ${file.name}` });
    };
    reader.onerror = () => {
      setStatusMessage({ kind: 'error', text: 'Could not read selected file.' });
    };
    reader.readAsText(file);
  }

  const modePresets = uiPresets.filter((p) => p.mode === resolvedMode);
  const darkThemes = terminalThemes.filter((t) => t.mode === 'dark');
  const lightThemes = terminalThemes.filter((t) => t.mode === 'light');

  return (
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
          {filteredSections.map(([Icon, name]) => {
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

        <div className="settings-nav-footer">
          <div className="settings-io-row">
            <button type="button" className="settings-io-btn" onClick={handleExportJson} title="Export settings to JSON">
              <Download size={13} aria-hidden="true" />
              <span>Export</span>
            </button>
            <button
              type="button"
              className="settings-io-btn"
              onClick={() => fileInputRef.current?.click()}
              title="Import settings from JSON"
            >
              <Upload size={13} aria-hidden="true" />
              <span>Import</span>
            </button>
          </div>
          <button
            type="button"
            className="settings-io-btn settings-reset-btn"
            onClick={() => {
              onResetDefaults();
              setStatusMessage({ kind: 'ok', text: 'Restored default appearance and terminal settings.' });
            }}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Reset defaults</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={handleImportFile}
          />
          {statusMessage && (
            <p className={`settings-status ${statusMessage.kind}`} role="status">
              {statusMessage.text}
            </p>
          )}
        </div>
      </aside>

      <div className="settings-content" ref={contentRef}>
        <div className="settings-panel" key={section}>
          {section === 'Interface' && (
            <>
              <h1>Interface</h1>
              <p>Color mode, surfaces, accent, translucency, and UI typography.</p>

              <section>
                <h3>Appearance</h3>
                <div className="setting-row">
                  <div>
                    <span id="color-mode-label">Appearance mode</span>
                    <small>Dark, light, or follow Windows theme.</small>
                  </div>
                  <div className="segmented" role="radiogroup" aria-labelledby="color-mode-label">
                    <span
                      className="segmented-thumb"
                      aria-hidden="true"
                      style={{ transform: `translate3d(${colorModeIndex * 100}%, 0, 0)` }}
                    />
                    {colorModes.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={appearance.colorMode === item.id}
                        className={`segmented-option${appearance.colorMode === item.id ? ' active' : ''}`}
                        onClick={() => handleColorModeChange(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-row setting-row-block">
                  <div>
                    <span>Surface preset</span>
                    <small>Neutral chrome and canvas tones.</small>
                  </div>
                  <div className="preset-strip" role="radiogroup" aria-label="Surface preset">
                    {modePresets.map((preset) => {
                      const active = appearance.uiPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          title={preset.description}
                          className={`preset-pill${active ? ' active' : ''}`}
                          onClick={() =>
                            onAppearance({
                              uiPreset: preset.id,
                              customChromeColor: preset.chrome,
                              customCanvasColor: preset.canvas,
                            })
                          }
                        >
                          <span className="preset-chip" aria-hidden="true">
                            <i style={{ background: preset.chrome }} />
                            <i style={{ background: preset.canvas }} />
                          </span>
                          <span className="preset-pill-name">{preset.name}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={appearance.uiPreset === 'custom'}
                      title="Pick custom chrome and canvas hex colors"
                      className={`preset-pill${appearance.uiPreset === 'custom' ? ' active' : ''}`}
                      onClick={() => onAppearance({ uiPreset: 'custom' })}
                    >
                      <span className="preset-chip" aria-hidden="true">
                        <i style={{ background: appearance.customChromeColor }} />
                        <i style={{ background: appearance.customCanvasColor }} />
                      </span>
                      <span className="preset-pill-name">Custom</span>
                    </button>
                  </div>
                </div>

                {appearance.uiPreset === 'custom' && (
                  <div className="setting-row">
                    <div>
                      <span>Custom surface colors</span>
                      <small>Hex values for chrome and terminal canvas.</small>
                    </div>
                    <div className="color-pair-inputs">
                      <label className="color-pill">
                        <span>Chrome</span>
                        <input
                          type="color"
                          aria-label="Custom chrome color"
                          value={appearance.customChromeColor}
                          onChange={(e) => onAppearance({ customChromeColor: e.target.value })}
                        />
                        <code>{appearance.customChromeColor}</code>
                      </label>
                      <label className="color-pill">
                        <span>Canvas</span>
                        <input
                          type="color"
                          aria-label="Custom canvas color"
                          value={appearance.customCanvasColor}
                          onChange={(e) =>
                            onAppearance({ customCanvasColor: e.target.value, syncCanvasWithTheme: false })
                          }
                        />
                        <code>{appearance.customCanvasColor}</code>
                      </label>
                    </div>
                  </div>
                )}

                <div className="setting-row">
                  <div>
                    <span id="sync-canvas-label">Sync canvas with terminal theme</span>
                    <small>Match pane background to the active terminal palette.</small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-labelledby="sync-canvas-label"
                    aria-checked={appearance.syncCanvasWithTheme}
                    className="toggle-switch"
                    onClick={() => onAppearance({ syncCanvasWithTheme: !appearance.syncCanvasWithTheme })}
                  >
                    <span className="toggle-knob" />
                  </button>
                </div>

                <div className="setting-row">
                  <div>
                    <span>Accent color</span>
                    <small>Used for active toggles and selection highlights.</small>
                  </div>
                  <div className="accent-controls">
                    <div className="accent-swatches" role="radiogroup" aria-label="Accent color presets">
                      {accentPresets.map((item) => {
                        const active = appearance.accentColor.toLowerCase() === item.hex;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            aria-label={`${item.label} accent`}
                            title={item.label}
                            className={`accent-swatch${active ? ' active' : ''}`}
                            style={{ background: item.hex }}
                            onClick={() => onAppearance({ accentColor: item.hex })}
                          />
                        );
                      })}
                    </div>
                    <label className="color-pill color-pill-compact" title="Custom accent color">
                      <input
                        type="color"
                        aria-label="Custom accent color"
                        value={appearance.accentColor}
                        onChange={(e) => onAppearance({ accentColor: e.target.value })}
                      />
                      <code>{appearance.accentColor}</code>
                    </label>
                  </div>
                </div>
              </section>

              <section>
                <h3>Window translucency</h3>
                <div className="setting-row">
                  <div>
                    <span id="material-label">Backdrop material</span>
                    <small>Native desktop blur behind window chrome.</small>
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

                {appearance.material !== 'solid' && (
                  <>
                    <div className="setting-row">
                      <div>
                        <label htmlFor="chrome-opacity">Window chrome opacity</label>
                        <small>Opacity of the titlebar and sidebar.</small>
                      </div>
                      <div className="slider-control">
                        <input
                          id="chrome-opacity"
                          type="range"
                          min={0.45}
                          max={1}
                          step={0.01}
                          value={appearance.chromeOpacity}
                          onChange={(e) => onAppearance({ chromeOpacity: Number(e.target.value) })}
                        />
                        <span className="slider-value">{Math.round(appearance.chromeOpacity * 100)}%</span>
                      </div>
                    </div>

                    <div className="setting-row">
                      <div>
                        <span id="pane-glass-label">Translucent terminal canvas</span>
                        <small>Allow frosted blur behind terminal output.</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-labelledby="pane-glass-label"
                        aria-checked={appearance.translucentPane}
                        className="toggle-switch"
                        onClick={() => onAppearance({ translucentPane: !appearance.translucentPane })}
                      >
                        <span className="toggle-knob" />
                      </button>
                    </div>

                    {appearance.translucentPane && (
                      <div className="setting-row">
                        <div>
                          <label htmlFor="pane-opacity">Terminal canvas opacity</label>
                          <small>Balance text legibility against desktop blur.</small>
                        </div>
                        <div className="slider-control">
                          <input
                            id="pane-opacity"
                            type="range"
                            min={0.45}
                            max={1}
                            step={0.01}
                            value={appearance.paneOpacity}
                            onChange={(e) => onAppearance({ paneOpacity: Number(e.target.value) })}
                          />
                          <span className="slider-value">{Math.round(appearance.paneOpacity * 100)}%</span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>

              <section>
                <h3>UI Typography &amp; motion</h3>
                <div className="setting-row">
                  <div>
                    <label htmlFor="ui-font-family">Interface font</label>
                    <small>Used for tabs, menus, sidebar, and dialogs.</small>
                  </div>
                  <FontPicker
                    id="ui-font-family"
                    label="Interface font"
                    mode="ui"
                    value={appearance.uiFontFamily}
                    placeholder="System default (Segoe UI)"
                    allowEmpty
                    emptyLabel="System default (Segoe UI)"
                    fonts={systemFonts}
                    loading={fontsLoading}
                    onChange={(family) => onAppearance({ uiFontFamily: family })}
                  />
                </div>

                <div className="setting-row">
                  <div>
                    <span id="density-label">Interface density</span>
                    <small>Tab bar, sidebar, and chrome spacing scale.</small>
                  </div>
                  <div className="segmented" role="radiogroup" aria-labelledby="density-label">
                    <span
                      className="segmented-thumb"
                      aria-hidden="true"
                      style={{ transform: `translate3d(${densityIndex * 100}%, 0, 0)` }}
                    />
                    {densities.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={appearance.density === item.id}
                        className={`segmented-option${appearance.density === item.id ? ' active' : ''}`}
                        onClick={() => onAppearance({ density: item.id })}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-row">
                  <div>
                    <span id="motion-label">Smooth animations</span>
                    <small>Transitions for tabs, menus, and dialogs.</small>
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

          {section === 'Layout' && (
            <>
              <h1>Layout</h1>
              <p>Control tab navigation placement, sidebar geometry, and chrome element visibility.</p>

              <section>
                <h3>Navigation &amp; sidebar</h3>
                <div className="setting-row">
                  <div>
                    <span id="tab-layout-label">Default navigation style</span>
                    <small>Show tabs along the top titlebar or in the vertical sidebar (toggle anytime with Ctrl+/).</small>
                  </div>
                  <div className="segmented segmented-2" role="radiogroup" aria-labelledby="tab-layout-label">
                    <span
                      className="segmented-thumb"
                      aria-hidden="true"
                      style={{ transform: `translate3d(${tabLayoutIndex * 100}%, 0, 0)` }}
                    />
                    {tabLayouts.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={appearance.defaultTabLayout === item.id}
                        className={`segmented-option${appearance.defaultTabLayout === item.id ? ' active' : ''}`}
                        onClick={() => onAppearance({ defaultTabLayout: item.id })}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-row">
                  <div>
                    <span id="sidebar-side-label">Sidebar position</span>
                    <small>Dock the tab and activity sidebar on the left or right edge.</small>
                  </div>
                  <div className="segmented segmented-2" role="radiogroup" aria-labelledby="sidebar-side-label">
                    <span
                      className="segmented-thumb"
                      aria-hidden="true"
                      style={{ transform: `translate3d(${sidebarSideIndex * 100}%, 0, 0)` }}
                    />
                    {sidebarSides.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={appearance.sidebarSide === item.id}
                        className={`segmented-option${appearance.sidebarSide === item.id ? ' active' : ''}`}
                        onClick={() => onAppearance({ sidebarSide: item.id })}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-row">
                  <div>
                    <label htmlFor="sidebar-width">Sidebar width</label>
                    <small>Width of the vertical tab and activity panel when open.</small>
                  </div>
                  <div className="slider-control">
                    <input
                      id="sidebar-width"
                      type="range"
                      min={200}
                      max={340}
                      step={4}
                      value={appearance.sidebarWidth}
                      onChange={(e) => onAppearance({ sidebarWidth: Number(e.target.value) })}
                    />
                    <span className="slider-value">{appearance.sidebarWidth} px</span>
                  </div>
                </div>
              </section>

              <section>
                <h3>Chrome &amp; pane elements</h3>
                <div className="setting-row">
                  <div>
                    <span id="pane-header-label">Pane header toolbar</span>
                    <small>Show the shell title, path, and split controls above each terminal pane.</small>
                  </div>
                  <div className="segmented" role="radiogroup" aria-labelledby="pane-header-label">
                    <span
                      className="segmented-thumb"
                      aria-hidden="true"
                      style={{ transform: `translate3d(${headerModeIndex * 100}%, 0, 0)` }}
                    />
                    {paneHeaderModes.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={appearance.paneHeaderMode === item.id}
                        className={`segmented-option${appearance.paneHeaderMode === item.id ? ' active' : ''}`}
                        onClick={() => onAppearance({ paneHeaderMode: item.id })}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-row">
                  <div>
                    <label htmlFor="pane-padding">Terminal inner padding</label>
                    <small>Horizontal breathing room between pane border and terminal text.</small>
                  </div>
                  <div className="slider-control">
                    <input
                      id="pane-padding"
                      type="range"
                      min={0}
                      max={20}
                      step={1}
                      value={appearance.panePadding}
                      onChange={(e) => onAppearance({ panePadding: Number(e.target.value) })}
                    />
                    <span className="slider-value">{appearance.panePadding} px</span>
                  </div>
                </div>

                <div className="setting-row">
                  <div>
                    <span id="dim-inactive-label">Dim inactive split panes</span>
                    <small>Subtly lower opacity on unfocused panes when a tab has multiple splits.</small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-labelledby="dim-inactive-label"
                    aria-checked={appearance.dimInactivePanes}
                    className="toggle-switch"
                    onClick={() => onAppearance({ dimInactivePanes: !appearance.dimInactivePanes })}
                  >
                    <span className="toggle-knob" />
                  </button>
                </div>

                <div className="setting-row">
                  <div>
                    <span id="workspace-badge-label">Show workspace badge in titlebar</span>
                    <small>Display &ldquo;Local workspace&rdquo; and computer name next to the tab strip.</small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-labelledby="workspace-badge-label"
                    aria-checked={appearance.showWorkspaceBadge}
                    className="toggle-switch"
                    onClick={() => onAppearance({ showWorkspaceBadge: !appearance.showWorkspaceBadge })}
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
              <p>Select a calibrated dark or light terminal color palette.</p>
              <section>
                <h3>Dark palettes</h3>
                <div className="theme-list" role="radiogroup" aria-label="Dark terminal themes">
                  {darkThemes.map((preset) => {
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

              <section>
                <h3>Light palettes</h3>
                <div className="theme-list" role="radiogroup" aria-label="Light terminal themes">
                  {lightThemes.map((preset) => {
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
              <p>Configure primary English monospace font, Chinese fallback font, metrics, cursor, and clipboard.</p>

              <section>
                <h3>Live font preview</h3>
                <div
                  className="font-preview-card"
                  style={{
                    background: activeThemePreset.canvasHex,
                    color: activeThemePreset.theme.foreground,
                    fontFamily: composedFontFamily,
                    fontSize: `${terminal.font.size}px`,
                    lineHeight: terminal.font.lineHeight,
                    fontWeight: terminal.font.weight,
                    letterSpacing: `${terminal.font.letterSpacing}px`,
                  }}
                >
                  <div>
                    <span style={{ color: activeThemePreset.theme.green }}>PS Z:\CoTerm&gt;</span>{' '}
                    <span>git status --short</span>
                  </div>
                  <div>
                    <span style={{ color: activeThemePreset.theme.blue }}>const</span>{' '}
                    <span>msg = </span>
                    <span style={{ color: activeThemePreset.theme.yellow }}>&quot;你好，CoTerm 终端渲染预览 0123456789&quot;</span>;
                  </div>
                  <div style={{ fontWeight: terminal.font.boldWeight }}>
                    <span style={{ color: activeThemePreset.theme.cyan }}>INFO</span>{' '}
                    <span>Bold 粗体对齐测试 · -&gt; === != &lt;= &gt;= [✓]</span>
                  </div>
                </div>
                <div className="font-stack-readout" title={composedFontFamily}>
                  <span>Active CSS stack:</span>
                  <code>{composedFontFamily}</code>
                </div>
              </section>

              <section>
                <h3>Typography &amp; CJK fallback</h3>
                <div className="setting-row">
                  <div>
                    <label htmlFor="primary-font">Primary font (Latin / English)</label>
                    <small>Shows installed monospace fonts by default. Type to search or enter any font name.</small>
                  </div>
                  <FontPicker
                    id="primary-font"
                    label="Primary terminal font"
                    mode="terminal-primary"
                    value={terminal.font.primary}
                    placeholder="e.g. Cascadia Mono, JetBrains Mono"
                    fonts={systemFonts}
                    loading={fontsLoading}
                    onChange={(primary) => onTerminalFont({ primary })}
                  />
                </div>

                <div className="setting-row">
                  <div>
                    <label htmlFor="cjk-font">Chinese / CJK fallback font</label>
                    <small>
                      {primaryHasCjk
                        ? 'Your primary font already includes CJK glyphs; fallback applies only to missing glyphs.'
                        : 'Used automatically for Chinese/CJK characters missing from the primary English font.'}
                    </small>
                  </div>
                  <FontPicker
                    id="cjk-font"
                    label="Chinese fallback font"
                    mode="terminal-cjk"
                    value={terminal.font.cjkFallback}
                    placeholder="e.g. Microsoft YaHei UI, Sarasa Mono SC"
                    allowEmpty
                    emptyLabel="System default (Auto)"
                    fonts={systemFonts}
                    loading={fontsLoading}
                    onChange={(cjkFallback) => onTerminalFont({ cjkFallback })}
                  />
                </div>

                <div className="setting-row">
                  <div>
                    <label htmlFor="extra-fallbacks">Extra fallback fonts</label>
                    <small>Optional comma-separated symbol or icon fonts (e.g. Symbols Nerd Font Mono, Segoe UI Emoji).</small>
                  </div>
                  <input
                    id="extra-fallbacks"
                    type="text"
                    className="setting-text-input"
                    placeholder="Symbols Nerd Font Mono, Segoe UI Emoji"
                    value={extraFallbackDraft}
                    onChange={(e) => setExtraFallbackDraft(e.target.value)}
                    onBlur={() => onTerminalFont({ extraFallbacks: parseFontList(extraFallbackDraft) })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        onTerminalFont({ extraFallbacks: parseFontList(extraFallbackDraft) });
                      }
                    }}
                  />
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
                      disabled={terminal.font.size <= 10}
                      onClick={() => onTerminalFont({ size: Math.max(10, terminal.font.size - 1) })}
                    >
                      <Minus />
                    </button>
                    <span className="stepper-value">{terminal.font.size} px</span>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Increase font size"
                      disabled={terminal.font.size >= 28}
                      onClick={() => onTerminalFont({ size: Math.min(28, terminal.font.size + 1) })}
                    >
                      <Plus />
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <label htmlFor="line-height">Line height</label>
                  <select
                    id="line-height"
                    value={String(terminal.font.lineHeight)}
                    onChange={(e) => onTerminalFont({ lineHeight: Number(e.target.value) })}
                  >
                    <option value="1">1.00 (Tight)</option>
                    <option value="1.05">1.05 (Compact)</option>
                    <option value="1.15">1.15 (Default)</option>
                    <option value="1.25">1.25 (Relaxed)</option>
                    <option value="1.4">1.40 (Spacious)</option>
                    <option value="1.5">1.50 (Extra)</option>
                  </select>
                </div>

                <div className="setting-row">
                  <label htmlFor="font-weight">Font weight</label>
                  <select
                    id="font-weight"
                    value={String(terminal.font.weight)}
                    onChange={(e) => onTerminalFont({ weight: Number(e.target.value) as TerminalFontConfig['weight'] })}
                  >
                    <option value="400">400 (Regular)</option>
                    <option value="500">500 (Medium)</option>
                    <option value="600">600 (SemiBold)</option>
                    <option value="700">700 (Bold)</option>
                  </select>
                </div>

                <div className="setting-row">
                  <label htmlFor="font-bold-weight">Bold weight</label>
                  <select
                    id="font-bold-weight"
                    value={String(terminal.font.boldWeight)}
                    onChange={(e) =>
                      onTerminalFont({ boldWeight: Number(e.target.value) as TerminalFontConfig['boldWeight'] })
                    }
                  >
                    <option value="600">600 (SemiBold)</option>
                    <option value="700">700 (Bold)</option>
                    <option value="800">800 (ExtraBold)</option>
                  </select>
                </div>

                <div className="setting-row">
                  <div>
                    <span>Letter spacing</span>
                    <small>Adjust horizontal glyph spacing in pixels.</small>
                  </div>
                  <div className="stepper">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Decrease letter spacing"
                      disabled={terminal.font.letterSpacing <= -2}
                      onClick={() =>
                        onTerminalFont({ letterSpacing: Number(Math.max(-2, terminal.font.letterSpacing - 0.5).toFixed(1)) })
                      }
                    >
                      <Minus />
                    </button>
                    <span className="stepper-value">{terminal.font.letterSpacing} px</span>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Increase letter spacing"
                      disabled={terminal.font.letterSpacing >= 4}
                      onClick={() =>
                        onTerminalFont({ letterSpacing: Number(Math.min(4, terminal.font.letterSpacing + 0.5).toFixed(1)) })
                      }
                    >
                      <Plus />
                    </button>
                  </div>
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
              <p>Built-in keyboard bindings across tabs, panes, editing, and navigation.</p>
              {(['Tab', 'Pane', 'Edit', 'View', 'App'] as const).map((cat) => {
                const items = commands.filter((c) => c.category === cat && c.shortcut);
                if (!items.length) return null;
                return (
                  <section key={cat}>
                    <h3>{cat}</h3>
                    {items.map((cmd) => (
                      <div className="setting-row" key={cmd.id}>
                        <span>{cmd.label}</span>
                        <kbd className="shortcut-chip">{cmd.shortcut}</kbd>
                      </div>
                    ))}
                  </section>
                );
              })}
            </>
          )}
        </div>
      </div>
    </>
  );
}
