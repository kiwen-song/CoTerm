import type { ITheme } from '@xterm/xterm';
import type { PaneActivity } from './activity';
import {
  applyAppearance,
  defaultAppearance,
  normalizeAppearance,
  type Appearance,
  type AppliedWindowFx,
  type ResolvedColorMode,
  type WindowMaterial,
} from './appearance';
import { defaultTerminalFont, normalizeTerminalFont, type TerminalFontConfig } from './fonts';
import { collectTabPaneIds } from './layout';

export type { Appearance, AppliedWindowFx, ResolvedColorMode, WindowMaterial };
export { defaultAppearance };

export type ProfileKind = 'powershell' | 'cmd' | 'gitbash' | 'wsl';

export type ShellProfile = {
  id: string;
  name: string;
  kind: ProfileKind;
  executable: string;
  detail: string;
};

export type DesktopInfo = {
  hostname: string;
  cwd: string;
  version: string;
  profiles: ShellProfile[];
  defaultProfileId: string;
};

export type ThemeId = 'obsidian' | 'graphite' | 'monochrome' | 'nordic' | 'amber' | 'alabaster' | 'paper';
export type CursorStyle = 'block' | 'underline' | 'bar';

export type TerminalSettings = {
  font: TerminalFontConfig;
  cursorStyle: CursorStyle;
  cursorBlink: boolean;
  scrollback: number;
  copyOnSelect: boolean;
  confirmMultilinePaste: boolean;
  themeId: ThemeId;
};

export type AppConfig = {
  version: 3;
  defaultProfileId: string;
  appearance: Appearance;
  terminal: TerminalSettings;
  favorites: string[];
};

export type PaneState = {
  id: string;
  profileId: string;
  cwd?: string;
  title?: string;
  customTitle?: string;
  exited?: string;
  activity: PaneActivity;
};

export type FloatingPaneState = {
  paneId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized?: boolean;
};

export type LayoutNode =
  | { kind: 'pane'; paneId: string }
  | {
      kind: 'split';
      id: string;
      direction: 'horizontal' | 'vertical';
      ratio: number;
      a: LayoutNode;
      b: LayoutNode;
    };

export type TabState = {
  id: string;
  name?: string;
  root: LayoutNode;
  activePaneId: string;
  maximizedPaneId?: string;
  floatingPanes?: FloatingPaneState[];
};

export type TerminalThemePreset = {
  id: ThemeId;
  mode: ResolvedColorMode;
  canvasHex: string;
  name: string;
  description: string;
  swatches: [string, string, string, string];
  theme: ITheme;
};

export const terminalThemes: readonly TerminalThemePreset[] = [
  {
    id: 'obsidian',
    mode: 'dark',
    canvasHex: '#0b0d10',
    name: 'Obsidian Neutral',
    description: 'CoTerm default neutral charcoal with muted ANSI accents.',
    swatches: ['#0b0d10', '#e6e6e7', '#83a8da', '#9bbb8c'],
    theme: {
      background: '#0b0d1000',
      foreground: '#e6e6e7',
      cursor: '#efefef',
      cursorAccent: '#0b0d10',
      selectionBackground: 'rgba(255, 255, 255, 0.18)',
      black: '#262626',
      brightBlack: '#787878',
      red: '#df8383',
      green: '#9bbb8c',
      yellow: '#dbc38c',
      blue: '#83a8da',
      magenta: '#c7a4ca',
      cyan: '#8fbfbd',
      white: '#d4d4d4',
      brightRed: '#f19a9a',
      brightGreen: '#b2d5a4',
      brightYellow: '#e9d09c',
      brightBlue: '#a1c0e7',
      brightMagenta: '#d9b8dc',
      brightCyan: '#aad3d1',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'graphite',
    mode: 'dark',
    canvasHex: '#141517',
    name: 'Graphite Soft',
    description: 'Lower-glare neutral gray ink for extended coding sessions.',
    swatches: ['#141517', '#dcdcdc', '#92aed0', '#a3be95'],
    theme: {
      background: '#14151700',
      foreground: '#dcdcdc',
      cursor: '#e4e4e5',
      cursorAccent: '#141517',
      selectionBackground: 'rgba(255, 255, 255, 0.16)',
      black: '#2c2d30',
      brightBlack: '#7a7b80',
      red: '#d68989',
      green: '#a3be95',
      yellow: '#d5c091',
      blue: '#92aed0',
      magenta: '#be9fc2',
      cyan: '#92bab8',
      white: '#cececf',
      brightRed: '#e8a2a2',
      brightGreen: '#b8d3aa',
      brightYellow: '#e5d1a4',
      brightBlue: '#adc7e6',
      brightMagenta: '#d3b5d6',
      brightCyan: '#add1cf',
      brightWhite: '#f5f5f6',
    },
  },
  {
    id: 'monochrome',
    mode: 'dark',
    canvasHex: '#0b0d10',
    name: 'Monochrome Precision',
    description: 'Pure grayscale hierarchy with minimal chromatic distraction.',
    swatches: ['#0b0d10', '#f0f0f0', '#b4b4b6', '#767679'],
    theme: {
      background: '#0b0d1000',
      foreground: '#ededee',
      cursor: '#ffffff',
      cursorAccent: '#0b0d10',
      selectionBackground: 'rgba(255, 255, 255, 0.22)',
      black: '#232426',
      brightBlack: '#6f7074',
      red: '#d49a9a',
      green: '#c9ccca',
      yellow: '#d8d5c9',
      blue: '#b4b8bf',
      magenta: '#c5c1c9',
      cyan: '#bcc3c4',
      white: '#d8d8da',
      brightRed: '#e6b2b2',
      brightGreen: '#e0e2e0',
      brightYellow: '#ebe8dc',
      brightBlue: '#cfd3da',
      brightMagenta: '#dedae2',
      brightCyan: '#d5dcdd',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'nordic',
    mode: 'dark',
    canvasHex: '#0d0f12',
    name: 'Ash & Frost',
    description: 'Neutral charcoal paired with crisp cool-gray highlights.',
    swatches: ['#0d0f12', '#e4e7eb', '#7ca7d9', '#8bc2b5'],
    theme: {
      background: '#0d0f1200',
      foreground: '#e4e7eb',
      cursor: '#eef1f5',
      cursorAccent: '#0d0f12',
      selectionBackground: 'rgba(255, 255, 255, 0.18)',
      black: '#27292d',
      brightBlack: '#727780',
      red: '#dc858d',
      green: '#90bf9c',
      yellow: '#dcc791',
      blue: '#7ca7d9',
      magenta: '#be9fd1',
      cyan: '#8bc2b5',
      white: '#d2d5da',
      brightRed: '#ee9ea5',
      brightGreen: '#a8d6b3',
      brightYellow: '#ebd7a4',
      brightBlue: '#9bc0eb',
      brightMagenta: '#d4b7e6',
      brightCyan: '#a4d8cc',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'amber',
    mode: 'dark',
    canvasHex: '#100f0d',
    name: 'Warm Studio',
    description: 'Muted tungsten tones with warm ochre and olive terminal hues.',
    swatches: ['#100f0d', '#eae4d9', '#d8b47c', '#9eb88c'],
    theme: {
      background: '#100f0d00',
      foreground: '#eae4d9',
      cursor: '#f3ede2',
      cursorAccent: '#100f0d',
      selectionBackground: 'rgba(255, 245, 230, 0.18)',
      black: '#2a2824',
      brightBlack: '#7d7870',
      red: '#dc867a',
      green: '#9eb88c',
      yellow: '#d8b47c',
      blue: '#8fa9c4',
      magenta: '#c59eb8',
      cyan: '#8fb8ae',
      white: '#d7d0c5',
      brightRed: '#ee9f94',
      brightGreen: '#b5cfa3',
      brightYellow: '#e8c793',
      brightBlue: '#aac1d9',
      brightMagenta: '#d9b5cd',
      brightCyan: '#a6cec4',
      brightWhite: '#fcfaf5',
    },
  },
  {
    id: 'alabaster',
    mode: 'light',
    canvasHex: '#f8f9fb',
    name: 'Alabaster Light',
    description: 'High-clarity neutral daylight canvas with calibrated dark ink.',
    swatches: ['#f8f9fb', '#1c1e22', '#2660c4', '#2c7a48'],
    theme: {
      background: '#f8f9fb00',
      foreground: '#1c1e22',
      cursor: '#181a1d',
      cursorAccent: '#f8f9fb',
      selectionBackground: 'rgba(47, 111, 235, 0.18)',
      black: '#24272c',
      brightBlack: '#6b7280',
      red: '#c53b3b',
      green: '#2c7a48',
      yellow: '#9c6c15',
      blue: '#2660c4',
      magenta: '#7f42a6',
      cyan: '#1f787d',
      white: '#d6dae0',
      brightRed: '#db4d4d',
      brightGreen: '#378f56',
      brightYellow: '#b57f1e',
      brightBlue: '#3574de',
      brightMagenta: '#9553be',
      brightCyan: '#288f94',
      brightWhite: '#ffffff',
    },
  },
  {
    id: 'paper',
    mode: 'light',
    canvasHex: '#faf8f3',
    name: 'Warm Paper Light',
    description: 'Gentle off-white paper canvas with soft low-glare ink contrast.',
    swatches: ['#faf8f3', '#27241f', '#35639e', '#3c7a4e'],
    theme: {
      background: '#faf8f300',
      foreground: '#27241f',
      cursor: '#2b2722',
      cursorAccent: '#faf8f3',
      selectionBackground: 'rgba(130, 108, 72, 0.2)',
      black: '#2f2b25',
      brightBlack: '#7a746a',
      red: '#b84238',
      green: '#3c7a4e',
      yellow: '#9a6b1b',
      blue: '#35639e',
      magenta: '#7e4a87',
      cyan: '#2e7672',
      white: '#dfd9ce',
      brightRed: '#cf5349',
      brightGreen: '#4b8f5e',
      brightYellow: '#b37e24',
      brightBlue: '#4476b5',
      brightMagenta: '#945d9e',
      brightCyan: '#3b8c87',
      brightWhite: '#fffdf9',
    },
  },
];

export const fallbackProfiles: ShellProfile[] = [
  {
    id: 'pwsh',
    name: 'PowerShell',
    kind: 'powershell',
    executable: 'pwsh.exe',
    detail: 'pwsh.exe',
  },
  {
    id: 'wsl',
    name: 'WSL',
    kind: 'wsl',
    executable: 'wsl.exe',
    detail: 'wsl.exe · Default distribution',
  },
];

export const defaultTerminalSettings: TerminalSettings = {
  font: { ...defaultTerminalFont },
  cursorStyle: 'block',
  cursorBlink: true,
  scrollback: 10000,
  copyOnSelect: true,
  confirmMultilinePaste: true,
  themeId: 'obsidian',
};

export function createDefaultConfig(): AppConfig {
  return {
    version: 3,
    defaultProfileId: 'pwsh',
    appearance: { ...defaultAppearance },
    terminal: {
      ...defaultTerminalSettings,
      font: { ...defaultTerminalFont, extraFallbacks: [] },
    },
    favorites: [],
  };
}

const configKeyV3 = 'coterm.config.v3';
const configKeyV2 = 'coterm.config.v2';
const legacyShellKey = 'coterm.defaultShell';
const legacyAppearanceKey = 'coterm.appearance';

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

type RawConfigInput = {
  version?: number;
  defaultProfileId?: unknown;
  appearance?: Partial<Appearance>;
  terminal?: Partial<TerminalSettings> & {
    fontFamily?: string;
    fontSize?: number;
    lineHeight?: number;
  };
  favorites?: unknown;
};

export function normalizeConfig(raw: RawConfigInput): AppConfig {
  const themeId: ThemeId = terminalThemes.some((t) => t.id === raw.terminal?.themeId)
    ? (raw.terminal!.themeId as ThemeId)
    : 'obsidian';
  const cursorStyle: CursorStyle =
    raw.terminal?.cursorStyle === 'underline' || raw.terminal?.cursorStyle === 'bar'
      ? raw.terminal.cursorStyle
      : 'block';

  return {
    version: 3,
    defaultProfileId:
      typeof raw.defaultProfileId === 'string' && raw.defaultProfileId.trim()
        ? raw.defaultProfileId.trim()
        : 'pwsh',
    appearance: normalizeAppearance(raw.appearance),
    terminal: {
      font: normalizeTerminalFont(raw.terminal?.font, {
        fontFamily: raw.terminal?.fontFamily,
        fontSize: raw.terminal?.fontSize,
        lineHeight: raw.terminal?.lineHeight,
      }),
      cursorStyle,
      cursorBlink: raw.terminal?.cursorBlink ?? true,
      scrollback: clamp(Number(raw.terminal?.scrollback) || 10000, 1000, 50000),
      copyOnSelect: raw.terminal?.copyOnSelect ?? true,
      confirmMultilinePaste: raw.terminal?.confirmMultilinePaste ?? true,
      themeId,
    },
    favorites: Array.isArray(raw.favorites)
      ? raw.favorites.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      : [],
  };
}

export function readConfig(): AppConfig {
  try {
    const rawV3 = localStorage.getItem(configKeyV3);
    if (rawV3) {
      return normalizeConfig(JSON.parse(rawV3) as RawConfigInput);
    }

    const rawV2 = localStorage.getItem(configKeyV2);
    if (rawV2) {
      return normalizeConfig(JSON.parse(rawV2) as RawConfigInput);
    }

    // Migrate Phase 1 settings seamlessly.
    const legacyShell = localStorage.getItem(legacyShellKey);
    const legacyApp = JSON.parse(localStorage.getItem(legacyAppearanceKey) ?? '{}') as Partial<Appearance>;
    return normalizeConfig({
      defaultProfileId: legacyShell === 'wsl' ? 'wsl' : 'pwsh',
      appearance: legacyApp,
    });
  } catch {
    return createDefaultConfig();
  }
}

export function saveConfig(config: AppConfig) {
  localStorage.setItem(configKeyV3, JSON.stringify(config));
}

export function exportConfigJson(config: AppConfig): string {
  return JSON.stringify(config, null, 2);
}

export function parseImportedConfig(
  rawJson: string,
): { ok: true; config: AppConfig } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Configuration must be a JSON object.' };
    }
    const obj = parsed as RawConfigInput;
    if (!obj.appearance && !obj.terminal && !obj.defaultProfileId && !obj.favorites) {
      return { ok: false, error: 'JSON does not contain recognizable CoTerm settings.' };
    }
    return { ok: true, config: normalizeConfig(obj) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON file.',
    };
  }
}

export function applyAppAppearance(config: AppConfig, runtime: 'tauri' | 'web'): AppliedWindowFx {
  const preset = getThemePreset(config.terminal.themeId);
  return applyAppearance(config.appearance, preset.canvasHex, runtime);
}

export function getThemePreset(themeId: ThemeId): TerminalThemePreset {
  return terminalThemes.find((t) => t.id === themeId) ?? terminalThemes[0];
}

export function defaultThemeForMode(mode: ResolvedColorMode): ThemeId {
  return mode === 'light' ? 'alabaster' : 'obsidian';
}

export function availableProfiles(desktop?: DesktopInfo): ShellProfile[] {
  return desktop?.profiles?.length ? desktop.profiles : fallbackProfiles;
}

export function resolveProfile(profileId: string, desktop?: DesktopInfo): ShellProfile {
  const profiles = availableProfiles(desktop);
  const exact = profiles.find((p) => p.id === profileId);
  if (exact) return exact;
  if (profileId === 'wsl') {
    const firstWsl = profiles.find((p) => p.kind === 'wsl');
    if (firstWsl) return firstWsl;
  }
  if (profileId === 'powershell' || profileId === 'pwsh') {
    const firstPs = profiles.find((p) => p.kind === 'powershell');
    if (firstPs) return firstPs;
  }
  return profiles[0];
}

export function paneLabel(pane: PaneState, desktop?: DesktopInfo): string {
  return pane.customTitle || resolveProfile(pane.profileId, desktop).name;
}

export function tabLabel(tab: TabState, panes: Record<string, PaneState>, desktop?: DesktopInfo): string {
  if (tab.name) return tab.name;
  const pane = panes[tab.activePaneId];
  const label = pane ? paneLabel(pane, desktop) : 'Shell';
  const paneCount = collectTabPaneIds(tab).length;
  return paneCount > 1 ? `${label} (${paneCount})` : label;
}

export function panePath(pane: PaneState, desktop?: DesktopInfo): string {
  if (pane.cwd) return pane.cwd;
  const profile = resolveProfile(pane.profileId, desktop);
  return profile.kind === 'wsl' ? profile.detail : desktop?.cwd ?? '';
}

export function formatShortPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const winHome = /^[A-Za-z]:\\Users\\[^\\]+(?:\\(.*))?$/i.exec(trimmed);
  if (winHome) {
    return winHome[1] ? `~\\${winHome[1]}` : '~';
  }
  const posixHome = /^\/home\/[^/]+(?:\/(.*))?$/.exec(trimmed);
  if (posixHome) {
    return posixHome[1] ? `~/${posixHome[1]}` : '~';
  }
  return trimmed;
}

export function paneDisplayPath(pane: PaneState, desktop?: DesktopInfo): string {
  if (pane.cwd) return formatShortPath(pane.cwd);
  const profile = resolveProfile(pane.profileId, desktop);
  if (profile.kind === 'wsl') return '';
  return formatShortPath(desktop?.cwd ?? '');
}

export function cleanPaneTitle(title: string | undefined, label: string, fullPath: string): string {
  const trimmed = title?.trim() ?? '';
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === label.toLowerCase() || lower === fullPath.toLowerCase()) return '';
  // Suppress noisy default ConPTY / Windows shell executable paths (e.g. C:\Program Files\...\pwsh.exe)
  if (/^[a-z]:[\\/].+\.exe$/i.test(trimmed)) return '';
  if (/^(?:windows\s+powershell|powershell(?:\s+7)?|pwsh|command\s+prompt|cmd(?:\.exe)?|bash(?:\.exe)?|mingw64:.*)$/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export function windowsPathToWsl(path: string): string {
  const drive = /^([A-Za-z]):(?:[\\/](.*))?$/.exec(path.trim());
  if (!drive) return path;
  const letter = drive[1].toLowerCase();
  const rest = (drive[2] ?? '').replace(/\\/g, '/').replace(/\/+$/, '');
  return rest ? `/mnt/${letter}/${rest}` : `/mnt/${letter}`;
}
