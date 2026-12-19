import { composeUiFontFamily } from './fonts';

export type WindowMaterial = 'acrylic' | 'mica' | 'solid';
export type ColorMode = 'dark' | 'light' | 'system';
export type ResolvedColorMode = 'dark' | 'light';
export type UiPresetId = 'obsidian' | 'graphite' | 'oled' | 'warm' | 'alabaster' | 'paper' | 'custom';
export type UiDensity = 'compact' | 'default' | 'comfortable';
export type PaneHeaderMode = 'always' | 'multi' | 'hidden';
export type TabLayoutMode = 'top' | 'sidebar';

export type Appearance = {
  colorMode: ColorMode;
  uiPreset: UiPresetId;
  material: WindowMaterial;
  translucentPane: boolean;
  chromeOpacity: number;
  paneOpacity: number;
  accentColor: string;
  syncCanvasWithTheme: boolean;
  customChromeColor: string;
  customCanvasColor: string;
  uiFontFamily: string;
  density: UiDensity;
  panePadding: number;
  dimInactivePanes: boolean;
  defaultTabLayout: TabLayoutMode;
  sidebarSide: 'left' | 'right';
  sidebarWidth: number;
  paneHeaderMode: PaneHeaderMode;
  showWorkspaceBadge: boolean;
  animations: boolean;
};

export type UiPreset = {
  id: Exclude<UiPresetId, 'custom'>;
  name: string;
  mode: ResolvedColorMode;
  description: string;
  chrome: string;
  canvas: string;
  surface: string;
  raised: string;
};

export const uiPresets: readonly UiPreset[] = [
  {
    id: 'obsidian',
    name: 'Obsidian',
    mode: 'dark',
    description: 'Neutral charcoal default',
    chrome: '#121314',
    canvas: '#0b0d10',
    surface: '#181a1d',
    raised: '#1b1c1d',
  },
  {
    id: 'graphite',
    name: 'Graphite',
    mode: 'dark',
    description: 'Softer elevated gray',
    chrome: '#1a1b1e',
    canvas: '#141517',
    surface: '#212226',
    raised: '#26272b',
  },
  {
    id: 'oled',
    name: 'Pitch Black',
    mode: 'dark',
    description: 'Deep contrast pure black',
    chrome: '#090a0b',
    canvas: '#030405',
    surface: '#121316',
    raised: '#16171a',
  },
  {
    id: 'warm',
    name: 'Warm Studio',
    mode: 'dark',
    description: 'Muted tungsten charcoal',
    chrome: '#161513',
    canvas: '#100f0d',
    surface: '#1e1c19',
    raised: '#23211e',
  },
  {
    id: 'alabaster',
    name: 'Alabaster',
    mode: 'light',
    description: 'Crisp neutral daylight',
    chrome: '#eceef2',
    canvas: '#f8f9fb',
    surface: '#ffffff',
    raised: '#f3f5f8',
  },
  {
    id: 'paper',
    name: 'Warm Paper',
    mode: 'light',
    description: 'Soft low-glare off-white',
    chrome: '#efede7',
    canvas: '#faf8f3',
    surface: '#fdfcf9',
    raised: '#f4f1ea',
  },
];

export const accentPresets = [
  { id: 'cobalt', label: 'Cobalt', hex: '#2f6feb' },
  { id: 'slate', label: 'Neutral', hex: '#717882' },
  { id: 'emerald', label: 'Emerald', hex: '#2da44e' },
  { id: 'amber', label: 'Amber', hex: '#c78c24' },
  { id: 'rose', label: 'Rose', hex: '#d4516c' },
  { id: 'violet', label: 'Violet', hex: '#8250df' },
] as const;

export const defaultAppearance: Appearance = {
  colorMode: 'dark',
  uiPreset: 'obsidian',
  material: 'acrylic',
  translucentPane: true,
  chromeOpacity: 0.62,
  paneOpacity: 0.72,
  accentColor: '#2f6feb',
  syncCanvasWithTheme: true,
  customChromeColor: '#121314',
  customCanvasColor: '#0b0d10',
  uiFontFamily: '',
  density: 'default',
  panePadding: 9,
  dimInactivePanes: false,
  defaultTabLayout: 'top',
  sidebarSide: 'left',
  sidebarWidth: 244,
  paneHeaderMode: 'always',
  showWorkspaceBadge: true,
  animations: true,
};

type Rgb = [number, number, number];

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function normalizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): Rgb {
  const clean = normalizeHex(hex, '#121314').slice(1);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex([r, g, b]: Rgb): string {
  const toHex = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgba([r, g, b]: Rgb, alpha: number): string {
  return `rgba(${r}, ${g}, ${b}, ${Number(clamp(alpha, 0, 1).toFixed(3))})`;
}

export function resolveColorMode(mode: ColorMode): ResolvedColorMode {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

export function defaultPresetForMode(mode: ResolvedColorMode): Exclude<UiPresetId, 'custom'> {
  return mode === 'light' ? 'alabaster' : 'obsidian';
}

export function normalizeAppearance(raw?: Partial<Appearance>): Appearance {
  const colorMode: ColorMode =
    raw?.colorMode === 'light' || raw?.colorMode === 'system' || raw?.colorMode === 'dark'
      ? raw.colorMode
      : defaultAppearance.colorMode;

  const validPreset =
    raw?.uiPreset === 'custom' || uiPresets.some((p) => p.id === raw?.uiPreset)
      ? (raw!.uiPreset as UiPresetId)
      : defaultPresetForMode(colorMode === 'light' ? 'light' : 'dark');

  const material: WindowMaterial =
    raw?.material === 'mica' || raw?.material === 'solid' || raw?.material === 'acrylic'
      ? raw.material
      : defaultAppearance.material;

  const density: UiDensity =
    raw?.density === 'compact' || raw?.density === 'comfortable' || raw?.density === 'default'
      ? raw.density
      : defaultAppearance.density;

  const defaultTabLayout: TabLayoutMode =
    raw?.defaultTabLayout === 'sidebar' ? 'sidebar' : 'top';

  const sidebarSide: 'left' | 'right' = raw?.sidebarSide === 'right' ? 'right' : 'left';

  const paneHeaderMode: PaneHeaderMode =
    raw?.paneHeaderMode === 'multi' || raw?.paneHeaderMode === 'hidden' ? raw.paneHeaderMode : 'always';

  return {
    colorMode,
    uiPreset: validPreset,
    material,
    translucentPane: raw?.translucentPane ?? defaultAppearance.translucentPane,
    chromeOpacity: Number(clamp(Number(raw?.chromeOpacity ?? defaultAppearance.chromeOpacity), 0.45, 1).toFixed(2)),
    paneOpacity: Number(clamp(Number(raw?.paneOpacity ?? defaultAppearance.paneOpacity), 0.45, 1).toFixed(2)),
    accentColor: normalizeHex(raw?.accentColor, defaultAppearance.accentColor),
    syncCanvasWithTheme: raw?.syncCanvasWithTheme ?? defaultAppearance.syncCanvasWithTheme,
    customChromeColor: normalizeHex(raw?.customChromeColor, defaultAppearance.customChromeColor),
    customCanvasColor: normalizeHex(raw?.customCanvasColor, defaultAppearance.customCanvasColor),
    uiFontFamily: typeof raw?.uiFontFamily === 'string' ? raw.uiFontFamily.trim() : '',
    density,
    panePadding: Math.round(clamp(Number(raw?.panePadding ?? defaultAppearance.panePadding), 0, 20)),
    dimInactivePanes: raw?.dimInactivePanes ?? defaultAppearance.dimInactivePanes,
    defaultTabLayout,
    sidebarSide,
    sidebarWidth: Math.round(clamp(Number(raw?.sidebarWidth ?? defaultAppearance.sidebarWidth), 200, 340)),
    paneHeaderMode,
    showWorkspaceBadge: raw?.showWorkspaceBadge ?? defaultAppearance.showWorkspaceBadge,
    animations: raw?.animations ?? defaultAppearance.animations,
  };
}

export type AppliedWindowFx = {
  material: WindowMaterial;
  themeMode: ResolvedColorMode;
  borderColor: [number, number, number];
};

export function applyAppearance(
  appearance: Appearance,
  themeCanvasHex: string,
  runtime: 'tauri' | 'web',
): AppliedWindowFx {
  const root = document.documentElement;
  const resolvedMode = resolveColorMode(appearance.colorMode);
  const isLight = resolvedMode === 'light';
  const isOpaqueWindow = appearance.material === 'solid' || runtime === 'web';
  const isPaneGlass = appearance.translucentPane && !isOpaqueWindow;

  root.dataset.runtime = runtime;
  root.dataset.themeMode = resolvedMode;
  root.dataset.material = appearance.material;
  root.dataset.paneGlass = isPaneGlass ? 'on' : 'off';
  root.dataset.motion = appearance.animations ? 'on' : 'reduced';
  root.dataset.density = appearance.density;
  root.dataset.dimInactive = appearance.dimInactivePanes ? 'on' : 'off';
  root.style.colorScheme = resolvedMode;

  // Resolve base surfaces from preset or custom colors
  const matchedPreset =
    appearance.uiPreset === 'custom'
      ? undefined
      : uiPresets.find((p) => p.id === appearance.uiPreset) ??
        uiPresets.find((p) => p.id === defaultPresetForMode(resolvedMode))!;

  // If user chose 'system' mode and preset polarity disagrees, pick the default matching polarity
  const effectivePreset =
    matchedPreset && (appearance.colorMode !== 'system' || matchedPreset.mode === resolvedMode)
      ? matchedPreset
      : appearance.uiPreset === 'custom'
        ? undefined
        : uiPresets.find((p) => p.id === defaultPresetForMode(resolvedMode))!;

  const chromeHex = effectivePreset ? effectivePreset.chrome : appearance.customChromeColor;
  const baseCanvasHex = effectivePreset ? effectivePreset.canvas : appearance.customCanvasColor;
  const canvasHex = appearance.syncCanvasWithTheme ? normalizeHex(themeCanvasHex, baseCanvasHex) : baseCanvasHex;

  const chromeRgb = hexToRgb(chromeHex);
  const canvasRgb = hexToRgb(canvasHex);
  const surfaceRgb = effectivePreset
    ? hexToRgb(effectivePreset.surface)
    : mixRgb(chromeRgb, isLight ? [255, 255, 255] : [255, 255, 255], isLight ? 0.55 : 0.05);
  const raisedRgb = effectivePreset
    ? hexToRgb(effectivePreset.raised)
    : mixRgb(surfaceRgb, isLight ? [230, 234, 240] : [255, 255, 255], isLight ? 0.35 : 0.04);

  const micaOffset = appearance.material === 'mica' ? -0.08 : 0;
  const chromeAlpha = isOpaqueWindow ? 1 : clamp(appearance.chromeOpacity + micaOffset, 0.38, 1);
  const chromeInactiveAlpha = isOpaqueWindow ? 1 : clamp(chromeAlpha + 0.16, 0.55, 1);
  const paneAlpha = isPaneGlass ? clamp(appearance.paneOpacity + micaOffset, 0.4, 1) : 1;
  const tabActiveAlpha = isOpaqueWindow ? 1 : clamp(paneAlpha + 0.04, 0.45, 1);

  const accentRgb = hexToRgb(appearance.accentColor);
  const accentHoverRgb = mixRgb(accentRgb, isLight ? [0, 0, 0] : [255, 255, 255], isLight ? 0.12 : 0.14);
  const accentTextRgb = isLight ? mixRgb(accentRgb, [0, 0, 0], 0.18) : mixRgb(accentRgb, [255, 255, 255], 0.35);

  const borderRgb: Rgb = isLight
    ? mixRgb(chromeRgb, [0, 0, 0], 0.14)
    : mixRgb(chromeRgb, [255, 255, 255], 0.12);

  // Density scale tokens
  const densityTokens =
    appearance.density === 'compact'
      ? {
          uiFontSize: '13px',
          titlebarHeight: '36px',
          tabHeight: '28px',
          paneToolbarHeight: '26px',
          sidebarTabHeight: '28px',
        }
      : appearance.density === 'comfortable'
        ? {
            uiFontSize: '14.5px',
            titlebarHeight: '46px',
            tabHeight: '36px',
            paneToolbarHeight: '34px',
            sidebarTabHeight: '36px',
          }
        : {
            uiFontSize: '14px',
            titlebarHeight: '42px',
            tabHeight: '33px',
            paneToolbarHeight: '30px',
            sidebarTabHeight: '32px',
          };

  const vars: Record<string, string> = {
    '--ui-font': composeUiFontFamily(appearance.uiFontFamily),
    '--ui-font-size': densityTokens.uiFontSize,
    '--titlebar-height': densityTokens.titlebarHeight,
    '--tab-height': densityTokens.tabHeight,
    '--pane-toolbar-height': densityTokens.paneToolbarHeight,
    '--sidebar-tab-height': densityTokens.sidebarTabHeight,
    '--pane-padding': `${appearance.panePadding}px`,
    '--sidebar-width': `${appearance.sidebarWidth}px`,

    '--canvas': rgbToHex(canvasRgb),
    '--chrome': rgbToHex(chromeRgb),
    '--surface': rgbToHex(surfaceRgb),
    '--raised': rgbToHex(raisedRgb),

    '--chrome-surface': rgba(chromeRgb, chromeAlpha),
    '--chrome-inactive': isOpaqueWindow
      ? rgbToHex(mixRgb(chromeRgb, isLight ? [0, 0, 0] : [255, 255, 255], 0.02))
      : rgba(chromeRgb, chromeInactiveAlpha),
    '--pane-surface': rgba(canvasRgb, paneAlpha),
    '--tab-active-bg': rgba(canvasRgb, tabActiveAlpha),
    '--floating-bg': isLight ? rgba(surfaceRgb, 0.96) : rgba(mixRgb(canvasRgb, surfaceRgb, 0.45), 0.96),

    '--glass-menu': rgba(surfaceRgb, isLight ? 0.9 : 0.84),
    '--glass-dialog': rgba(isLight ? surfaceRgb : mixRgb(canvasRgb, chromeRgb, 0.55), isLight ? 0.94 : 0.88),
    '--glass-nav': rgba(isLight ? raisedRgb : mixRgb(chromeRgb, surfaceRgb, 0.65), isLight ? 0.88 : 0.76),
    '--glass-about': rgba(surfaceRgb, isLight ? 0.94 : 0.86),
    '--glass-banner': rgba(surfaceRgb, isLight ? 0.9 : 0.82),
    '--scrim': isLight ? 'rgba(15, 20, 28, 0.24)' : 'rgba(6, 7, 9, 0.48)',

    '--accent': rgbToHex(accentRgb),
    '--accent-hover': rgbToHex(accentHoverRgb),
    '--accent-soft': rgba(accentRgb, isLight ? 0.12 : 0.16),
    '--accent-border': rgba(accentRgb, isLight ? 0.45 : 0.58),
    '--accent-text': rgbToHex(accentTextRgb),

    // Polarity-aware neutral ink, borders, and surfaces
    '--text': isLight ? '#17191c' : '#ebebec',
    '--text-strong': isLight ? '#0d0f12' : '#f4f4f5',
    '--text-secondary': isLight ? '#373b42' : '#d0d1d4',
    '--muted': isLight ? '#5d636d' : '#98999c',
    '--disabled': isLight ? '#9da3ad' : '#6b6c6f',

    '--hover': isLight ? 'rgba(15, 18, 24, 0.065)' : 'rgba(255, 255, 255, 0.08)',
    '--hover-subtle': isLight ? 'rgba(15, 18, 24, 0.04)' : 'rgba(255, 255, 255, 0.045)',
    '--hover-strong': isLight ? 'rgba(15, 18, 24, 0.11)' : 'rgba(255, 255, 255, 0.12)',
    '--active-press': isLight ? 'rgba(15, 18, 24, 0.09)' : 'rgba(255, 255, 255, 0.05)',

    '--line': isLight ? 'rgba(15, 18, 24, 0.13)' : 'rgba(255, 255, 255, 0.12)',
    '--line-strong': isLight ? 'rgba(15, 18, 24, 0.2)' : 'rgba(255, 255, 255, 0.16)',
    '--line-focus': isLight ? 'rgba(15, 18, 24, 0.34)' : 'rgba(255, 255, 255, 0.28)',
    '--hairline': isLight ? 'rgba(15, 18, 24, 0.085)' : 'rgba(255, 255, 255, 0.08)',
    '--specular': isLight ? 'rgba(255, 255, 255, 0.7)' : 'rgba(255, 255, 255, 0.06)',

    '--control-bg': isLight ? 'rgba(15, 18, 24, 0.055)' : 'rgba(255, 255, 255, 0.065)',
    '--control-hover': isLight ? 'rgba(15, 18, 24, 0.1)' : 'rgba(255, 255, 255, 0.11)',
    '--input-bg': isLight ? 'rgba(255, 255, 255, 0.78)' : 'rgba(0, 0, 0, 0.28)',
    '--input-focus-bg': isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(0, 0, 0, 0.42)',
    '--segmented-bg': isLight ? 'rgba(15, 18, 24, 0.07)' : 'rgba(0, 0, 0, 0.30)',
    '--segmented-thumb': isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.11)',
    '--badge-bg': isLight ? 'rgba(15, 18, 24, 0.05)' : 'rgba(255, 255, 255, 0.05)',
    '--badge-active-bg': isLight ? 'rgba(15, 18, 24, 0.09)' : 'rgba(255, 255, 255, 0.08)',
    '--badge-text': isLight ? '#494e57' : '#b8b9bc',
    '--toolbar-tint': isLight ? 'rgba(15, 18, 24, 0.022)' : 'rgba(255, 255, 255, 0.018)',
    '--scrollbar-thumb': isLight ? 'rgba(15, 18, 24, 0.18)' : 'rgba(255, 255, 255, 0.14)',
    '--scrollbar-thumb-hover': isLight ? 'rgba(15, 18, 24, 0.34)' : 'rgba(255, 255, 255, 0.28)',

    '--primary-bg': isLight ? '#181a1d' : '#ffffff',
    '--primary-hover': isLight ? '#2b2e33' : '#e5e5e7',
    '--primary-active': isLight ? '#383c42' : '#d6d6d8',
    '--primary-text': isLight ? '#ffffff' : '#0b0d10',
    '--shadow-menu': isLight ? '0 10px 28px rgba(15, 18, 24, 0.14)' : '0 10px 28px rgba(0, 0, 0, 0.36)',
    '--shadow-dialog': isLight ? '0 20px 50px rgba(15, 18, 24, 0.18)' : '0 18px 48px rgba(0, 0, 0, 0.44)',
    '--shadow-float': isLight ? '0 16px 40px rgba(15, 18, 24, 0.16)' : '0 18px 44px rgba(0, 0, 0, 0.56)',
    '--focus-ring': isLight ? 'rgba(15, 18, 24, 0.35)' : 'rgba(255, 255, 255, 0.45)',
    '--switch-off': isLight ? 'rgba(15, 18, 24, 0.18)' : 'rgba(255, 255, 255, 0.12)',
    '--switch-off-hover': isLight ? 'rgba(15, 18, 24, 0.25)' : 'rgba(255, 255, 255, 0.17)',
    '--switch-knob': isLight ? '#ffffff' : '#e4e5e7',
    '--status-live': isLight ? '#2d8a4e' : '#58b477',
    '--status-exited': isLight ? '#b47722' : '#c89755',
  };

  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }

  return {
    material: appearance.material,
    themeMode: resolvedMode,
    borderColor: borderRgb,
  };
}
