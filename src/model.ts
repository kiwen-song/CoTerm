import type { ITheme } from '@xterm/xterm';
import type { PaneActivity } from './activity';
import { collectTabPaneIds } from './layout';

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

export type WindowMaterial = 'acrylic' | 'mica' | 'solid';

export type Appearance = {
  material: WindowMaterial;
  translucentPane: boolean;
  animations: boolean;
};

export type ThemeId = 'obsidian' | 'graphite' | 'monochrome' | 'nordic' | 'amber';
export type CursorStyle = 'block' | 'underline' | 'bar';

export type TerminalSettings = {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  cursorStyle: CursorStyle;
  cursorBlink: boolean;
  scrollback: number;
  copyOnSelect: boolean;
  confirmMultilinePaste: boolean;
  themeId: ThemeId;
};

export type AppConfig = {
  version: 2;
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
  name: string;
  description: string;
  swatches: [string, string, string, string];
  theme: ITheme;
};

export const terminalThemes: readonly TerminalThemePreset[] = [
  {
    id: 'obsidian',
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
    name: 'Graphite Soft',
    description: 'Lower-glare neutral gray ink for extended coding sessions.',
    swatches: ['#141517', '#dcdcdc', '#92aed0', '#a3be95'],
    theme: {
      background: '#0b0d1000',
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
    name: 'Ash & Frost',
    description: 'Neutral charcoal paired with crisp cool-gray highlights.',
    swatches: ['#0d0f12', '#e4e7eb', '#7ca7d9', '#8bc2b5'],
    theme: {
      background: '#0b0d1000',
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
    name: 'Warm Studio',
    description: 'Muted tungsten tones with warm ochre and olive terminal hues.',
    swatches: ['#100f0d', '#eae4d9', '#d8b47c', '#9eb88c'],
    theme: {
      background: '#0b0d1000',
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
];

export const fontPresets = [
  { label: 'Cascadia Mono', value: '"Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace' },
  { label: 'Consolas', value: 'Consolas, "Cascadia Mono", "Microsoft YaHei UI", monospace' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", "Cascadia Mono", Consolas, monospace' },
  { label: 'Fira Code', value: '"Fira Code", "Cascadia Mono", Consolas, monospace' },
] as const;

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
  fontFamily: fontPresets[0].value,
  fontSize: 16,
  lineHeight: 1.15,
  cursorStyle: 'block',
  cursorBlink: true,
  scrollback: 10000,
  copyOnSelect: true,
  confirmMultilinePaste: true,
  themeId: 'obsidian',
};

export const defaultAppearance: Appearance = {
  material: 'acrylic',
  translucentPane: true,
  animations: true,
};

const configKey = 'coterm.config.v2';
const legacyShellKey = 'coterm.defaultShell';
const legacyAppearanceKey = 'coterm.appearance';

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function readConfig(): AppConfig {
  try {
    const rawText = localStorage.getItem(configKey);
    if (rawText) {
      const raw = JSON.parse(rawText) as Partial<AppConfig>;
      const material: WindowMaterial =
        raw.appearance?.material === 'mica' ||
        raw.appearance?.material === 'solid' ||
        raw.appearance?.material === 'acrylic'
          ? raw.appearance.material
          : 'acrylic';
      const themeId: ThemeId = terminalThemes.some((t) => t.id === raw.terminal?.themeId)
        ? (raw.terminal!.themeId as ThemeId)
        : 'obsidian';
      const cursorStyle: CursorStyle =
        raw.terminal?.cursorStyle === 'underline' || raw.terminal?.cursorStyle === 'bar'
          ? raw.terminal.cursorStyle
          : 'block';

      return {
        version: 2,
        defaultProfileId: typeof raw.defaultProfileId === 'string' && raw.defaultProfileId ? raw.defaultProfileId : 'pwsh',
        appearance: {
          material,
          translucentPane: raw.appearance?.translucentPane ?? true,
          animations: raw.appearance?.animations ?? true,
        },
        terminal: {
          fontFamily:
            typeof raw.terminal?.fontFamily === 'string' && raw.terminal.fontFamily.trim()
              ? raw.terminal.fontFamily
              : defaultTerminalSettings.fontFamily,
          fontSize: clamp(Number(raw.terminal?.fontSize) || 16, 10, 28),
          lineHeight: clamp(Number(raw.terminal?.lineHeight) || 1.15, 1.0, 1.8),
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

    // Migrate Phase 1 settings seamlessly.
    const legacyShell = localStorage.getItem(legacyShellKey);
    const legacyApp = JSON.parse(localStorage.getItem(legacyAppearanceKey) ?? '{}') as Partial<Appearance>;
    const material: WindowMaterial =
      legacyApp.material === 'mica' || legacyApp.material === 'solid' || legacyApp.material === 'acrylic'
        ? legacyApp.material
        : 'acrylic';
    return {
      version: 2,
      defaultProfileId: legacyShell === 'wsl' ? 'wsl' : 'pwsh',
      appearance: {
        material,
        translucentPane: legacyApp.translucentPane ?? true,
        animations: legacyApp.animations ?? true,
      },
      terminal: { ...defaultTerminalSettings },
      favorites: [],
    };
  } catch {
    return {
      version: 2,
      defaultProfileId: 'pwsh',
      appearance: { ...defaultAppearance },
      terminal: { ...defaultTerminalSettings },
      favorites: [],
    };
  }
}

export function saveConfig(config: AppConfig) {
  localStorage.setItem(configKey, JSON.stringify(config));
}

export function applyAppearanceAttrs(appearance: Appearance, runtime: 'tauri' | 'web') {
  const root = document.documentElement;
  root.dataset.runtime = runtime;
  root.dataset.material = appearance.material;
  root.dataset.paneGlass = appearance.translucentPane && appearance.material !== 'solid' ? 'on' : 'off';
  root.dataset.motion = appearance.animations ? 'on' : 'reduced';
}

export function getThemePreset(themeId: ThemeId): TerminalThemePreset {
  return terminalThemes.find((t) => t.id === themeId) ?? terminalThemes[0];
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

export function windowsPathToWsl(path: string): string {
  const drive = /^([A-Za-z]):(?:[\\/](.*))?$/.exec(path.trim());
  if (!drive) return path;
  const letter = drive[1].toLowerCase();
  const rest = (drive[2] ?? '').replace(/\\/g, '/').replace(/\/+$/, '');
  return rest ? `/mnt/${letter}/${rest}` : `/mnt/${letter}`;
}
