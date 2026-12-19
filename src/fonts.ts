import { invoke, isTauri } from '@tauri-apps/api/core';

export type SystemFont = {
  family: string;
  monospace: boolean;
  supportsCjk: boolean;
};

export type TerminalFontConfig = {
  primary: string;
  cjkFallback: string;
  extraFallbacks: string[];
  size: number;
  lineHeight: number;
  weight: 400 | 500 | 600 | 700;
  boldWeight: 600 | 700 | 800;
  letterSpacing: number;
};

export const DEFAULT_UI_FONT_STACK = '"Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", sans-serif';

export const defaultTerminalFont: TerminalFontConfig = {
  primary: 'Cascadia Mono',
  cjkFallback: 'Microsoft YaHei UI',
  extraFallbacks: [],
  size: 16,
  lineHeight: 1.15,
  weight: 400,
  boldWeight: 700,
  letterSpacing: 0,
};

const GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
]);

const CJK_FALLBACK_HINTS = [
  'yahei',
  'jhenghei',
  'simsun',
  'simhei',
  'nsimsun',
  'fangsong',
  'kaiti',
  'dengxian',
  'pingfang',
  'sarasa',
  'noto sans cjk',
  'noto sans mono cjk',
  'noto sans sc',
  'source han',
  'wenquanyi',
  'lxgw',
  'maple mono cn',
  'maple mono nf cn',
  'harmonyos sans sc',
  'misans',
  'yu gothic',
  'meiryo',
  'malgun',
  '微软雅黑',
  '黑体',
  '宋体',
  '等线',
  '霞鹜',
  '更纱',
];

export const fallbackSystemFonts: readonly SystemFont[] = [
  { family: 'Cascadia Mono', monospace: true, supportsCjk: false },
  { family: 'Cascadia Code', monospace: true, supportsCjk: false },
  { family: 'Consolas', monospace: true, supportsCjk: false },
  { family: 'Courier New', monospace: true, supportsCjk: false },
  { family: 'JetBrains Mono', monospace: true, supportsCjk: false },
  { family: 'Fira Code', monospace: true, supportsCjk: false },
  { family: 'Maple Mono', monospace: true, supportsCjk: false },
  { family: 'Maple Mono NF CN', monospace: true, supportsCjk: true },
  { family: 'Sarasa Mono SC', monospace: true, supportsCjk: true },
  { family: 'Sarasa Term SC', monospace: true, supportsCjk: true },
  { family: 'LXGW WenKai Mono', monospace: true, supportsCjk: true },
  { family: 'Noto Sans Mono CJK SC', monospace: true, supportsCjk: true },
  { family: 'NSimSun', monospace: true, supportsCjk: true },
  { family: 'Microsoft YaHei UI', monospace: false, supportsCjk: true },
  { family: 'Microsoft YaHei', monospace: false, supportsCjk: true },
  { family: 'DengXian', monospace: false, supportsCjk: true },
  { family: 'SimSun', monospace: false, supportsCjk: true },
  { family: 'SimHei', monospace: false, supportsCjk: true },
  { family: 'PingFang SC', monospace: false, supportsCjk: true },
  { family: 'Segoe UI Variable', monospace: false, supportsCjk: false },
  { family: 'Segoe UI', monospace: false, supportsCjk: false },
  { family: 'Segoe UI Emoji', monospace: false, supportsCjk: false },
  { family: 'Segoe UI Symbol', monospace: false, supportsCjk: false },
];

let cachedFontsPromise: Promise<SystemFont[]> | undefined;

export function loadSystemFonts(): Promise<SystemFont[]> {
  if (cachedFontsPromise) return cachedFontsPromise;
  if (!isTauri()) {
    cachedFontsPromise = Promise.resolve([...fallbackSystemFonts]);
    return cachedFontsPromise;
  }
  cachedFontsPromise = invoke<SystemFont[]>('list_system_fonts')
    .then((list) => (Array.isArray(list) && list.length > 0 ? list : [...fallbackSystemFonts]))
    .catch(() => [...fallbackSystemFonts]);
  return cachedFontsPromise;
}

export function cleanFontName(raw: string): string {
  return raw.trim().replace(/^['"]+|['"]+$/g, '').trim();
}

export function quoteFontFamily(raw: string): string {
  const cleaned = cleanFontName(raw);
  if (!cleaned) return '';
  if (GENERIC_FAMILIES.has(cleaned.toLowerCase())) return cleaned.toLowerCase();
  if (/^[A-Za-z][A-Za-z0-9-]*$/.test(cleaned)) return cleaned;
  return `"${cleaned.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function looksLikeCjkFont(family: string): boolean {
  const cleaned = cleanFontName(family);
  if (!cleaned) return false;
  if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(cleaned)) return true;
  const lower = cleaned.toLowerCase();
  return CJK_FALLBACK_HINTS.some((h) => lower.includes(h));
}

export function fontSupportsCjk(family: string, catalog: readonly SystemFont[]): boolean {
  const cleaned = cleanFontName(family);
  if (!cleaned) return false;
  const match = catalog.find((f) => f.family.toLowerCase() === cleaned.toLowerCase());
  if (match) return match.supportsCjk;
  return looksLikeCjkFont(cleaned);
}

export function parseFontList(raw: string): string[] {
  const out: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === '\\' && i + 1 < raw.length) {
        current += raw[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ',') {
      const cleaned = cleanFontName(current);
      if (cleaned) out.push(cleaned);
      current = '';
    } else {
      current += ch;
    }
  }
  const tail = cleanFontName(current);
  if (tail) out.push(tail);
  return out;
}

export function composeTerminalFontFamily(
  font: Pick<TerminalFontConfig, 'primary' | 'cjkFallback' | 'extraFallbacks'>,
): string {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const push = (name: string) => {
    const cleaned = cleanFontName(name);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(quoteFontFamily(cleaned));
  };

  push(font.primary || defaultTerminalFont.primary);
  if (font.cjkFallback.trim()) {
    push(font.cjkFallback);
  }
  for (const extra of font.extraFallbacks) {
    push(extra);
  }
  push('monospace');
  return ordered.join(', ');
}

export function composeUiFontFamily(customFamily: string): string {
  const cleaned = cleanFontName(customFamily);
  if (!cleaned) return DEFAULT_UI_FONT_STACK;
  return `${quoteFontFamily(cleaned)}, ${DEFAULT_UI_FONT_STACK}`;
}

export function parseLegacyFontFamily(
  raw: string,
): Pick<TerminalFontConfig, 'primary' | 'cjkFallback' | 'extraFallbacks'> {
  const parts = parseFontList(raw).filter((name) => name.toLowerCase() !== 'monospace');
  if (!parts.length) {
    return {
      primary: defaultTerminalFont.primary,
      cjkFallback: defaultTerminalFont.cjkFallback,
      extraFallbacks: [],
    };
  }
  const primary = parts[0];
  const rest = parts.slice(1);
  const cjkIndex = rest.findIndex((name) => looksLikeCjkFont(name));
  const cjkFallback =
    cjkIndex >= 0 ? rest[cjkIndex] : looksLikeCjkFont(primary) ? '' : defaultTerminalFont.cjkFallback;
  const extraFallbacks = rest.filter((_, idx) => idx !== cjkIndex);
  return { primary, cjkFallback, extraFallbacks };
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function normalizeWeight(val: unknown): 400 | 500 | 600 | 700 {
  const n = Number(val);
  if (n === 500 || n === 600 || n === 700) return n;
  return 400;
}

function normalizeBoldWeight(val: unknown): 600 | 700 | 800 {
  const n = Number(val);
  if (n === 600 || n === 800) return n;
  return 700;
}

export function normalizeTerminalFont(
  raw?: Partial<TerminalFontConfig>,
  legacy?: { fontFamily?: string; fontSize?: number; lineHeight?: number },
): TerminalFontConfig {
  const fromLegacy = legacy?.fontFamily ? parseLegacyFontFamily(legacy.fontFamily) : undefined;
  const primary =
    typeof raw?.primary === 'string' && cleanFontName(raw.primary)
      ? cleanFontName(raw.primary)
      : fromLegacy?.primary ?? defaultTerminalFont.primary;
  const cjkFallback =
    typeof raw?.cjkFallback === 'string'
      ? cleanFontName(raw.cjkFallback)
      : fromLegacy?.cjkFallback ?? defaultTerminalFont.cjkFallback;
  const extraFallbacks = Array.isArray(raw?.extraFallbacks)
    ? raw.extraFallbacks.map(cleanFontName).filter(Boolean)
    : fromLegacy?.extraFallbacks ?? [];

  const rawSize = raw?.size ?? legacy?.fontSize;
  const rawLineHeight = raw?.lineHeight ?? legacy?.lineHeight;

  return {
    primary,
    cjkFallback,
    extraFallbacks,
    size: Math.round(clamp(Number(rawSize) || defaultTerminalFont.size, 10, 28)),
    lineHeight: Number(clamp(Number(rawLineHeight) || defaultTerminalFont.lineHeight, 1.0, 1.8).toFixed(2)),
    weight: normalizeWeight(raw?.weight),
    boldWeight: normalizeBoldWeight(raw?.boldWeight),
    letterSpacing: Number(clamp(Number(raw?.letterSpacing ?? 0) || 0, -2, 4).toFixed(1)),
  };
}
