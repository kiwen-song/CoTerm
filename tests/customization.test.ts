import assert from 'node:assert/strict';
import test from 'node:test';
import {
  composeTerminalFontFamily,
  composeUiFontFamily,
  normalizeTerminalFont,
  parseFontList,
  parseLegacyFontFamily,
  quoteFontFamily,
} from '../src/fonts.ts';
import { normalizeAppearance, normalizeHex } from '../src/appearance.ts';
import { createDefaultConfig, exportConfigJson, normalizeConfig, parseImportedConfig } from '../src/model.ts';

test('quoteFontFamily quotes spaced and CJK font names while keeping simple/generic names unquoted', () => {
  assert.equal(quoteFontFamily('Consolas'), 'Consolas');
  assert.equal(quoteFontFamily('monospace'), 'monospace');
  assert.equal(quoteFontFamily('JetBrains Mono'), '"JetBrains Mono"');
  assert.equal(quoteFontFamily('Microsoft YaHei UI'), '"Microsoft YaHei UI"');
  assert.equal(quoteFontFamily('霞鹜文楷等宽'), '"霞鹜文楷等宽"');
  assert.equal(quoteFontFamily('"Fira Code"'), '"Fira Code"');
});

test('composeTerminalFontFamily builds deduplicated English + CJK + extra fallback stack', () => {
  const stack = composeTerminalFontFamily({
    primary: 'JetBrains Mono',
    cjkFallback: 'Sarasa Mono SC',
    extraFallbacks: ['Symbols Nerd Font Mono', 'JetBrains Mono', 'Segoe UI Emoji'],
  });
  assert.equal(
    stack,
    '"JetBrains Mono", "Sarasa Mono SC", "Symbols Nerd Font Mono", "Segoe UI Emoji", monospace',
  );

  const withoutCjk = composeTerminalFontFamily({
    primary: 'Consolas',
    cjkFallback: '',
    extraFallbacks: [],
  });
  assert.equal(withoutCjk, 'Consolas, monospace');
});

test('parseLegacyFontFamily migrates v2 CSS font strings cleanly', () => {
  const migrated = parseLegacyFontFamily('"Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace');
  assert.equal(migrated.primary, 'Cascadia Mono');
  assert.equal(migrated.cjkFallback, 'Microsoft YaHei UI');
  assert.deepEqual(migrated.extraFallbacks, ['Consolas']);

  const latinOnly = parseLegacyFontFamily('"JetBrains Mono", "Cascadia Mono", Consolas, monospace');
  assert.equal(latinOnly.primary, 'JetBrains Mono');
  assert.equal(latinOnly.cjkFallback, 'Microsoft YaHei UI');
  assert.deepEqual(latinOnly.extraFallbacks, ['Cascadia Mono', 'Consolas']);
});

test('parseFontList and composeUiFontFamily handle custom UI fonts', () => {
  assert.deepEqual(parseFontList('"Symbols Nerd Font Mono", Segoe UI Emoji, '), [
    'Symbols Nerd Font Mono',
    'Segoe UI Emoji',
  ]);
  assert.ok(composeUiFontFamily('Inter').startsWith('Inter, '));
  assert.ok(composeUiFontFamily('').includes('Segoe UI Variable'));
});

test('normalizeTerminalFont clamps metrics and migrates legacy fields', () => {
  const font = normalizeTerminalFont(
    { primary: 'Maple Mono', cjkFallback: 'LXGW WenKai Mono', size: 99, lineHeight: 0.4, letterSpacing: 12 },
  );
  assert.equal(font.primary, 'Maple Mono');
  assert.equal(font.cjkFallback, 'LXGW WenKai Mono');
  assert.equal(font.size, 28);
  assert.equal(font.lineHeight, 1.0);
  assert.equal(font.letterSpacing, 4);
  assert.equal(font.weight, 400);
  assert.equal(font.boldWeight, 700);
});

test('normalizeAppearance validates color mode, opacity, accent hex, and layout fields', () => {
  assert.equal(normalizeHex('#abc', '#000000'), '#aabbcc');
  assert.equal(normalizeHex('invalid', '#2f6feb'), '#2f6feb');

  const app = normalizeAppearance({
    colorMode: 'light',
    uiPreset: 'alabaster',
    chromeOpacity: 0.1,
    paneOpacity: 2.5,
    accentColor: '#3a9',
    density: 'compact',
    defaultTabLayout: 'sidebar',
    sidebarSide: 'right',
    sidebarWidth: 500,
    paneHeaderMode: 'multi',
    panePadding: -5,
    showWorkspaceBadge: false,
  });

  assert.equal(app.colorMode, 'light');
  assert.equal(app.uiPreset, 'alabaster');
  assert.equal(app.chromeOpacity, 0.45);
  assert.equal(app.paneOpacity, 1);
  assert.equal(app.accentColor, '#33aa99');
  assert.equal(app.density, 'compact');
  assert.equal(app.defaultTabLayout, 'sidebar');
  assert.equal(app.sidebarSide, 'right');
  assert.equal(app.sidebarWidth, 340);
  assert.equal(app.paneHeaderMode, 'multi');
  assert.equal(app.panePadding, 0);
  assert.equal(app.showWorkspaceBadge, false);
});

test('v2 config migrates seamlessly to v3 and round-trips through JSON export/import', () => {
  const v2 = {
    version: 2,
    defaultProfileId: 'wsl:Ubuntu',
    appearance: { material: 'mica' as const, translucentPane: false, animations: false },
    terminal: {
      fontFamily: '"Fira Code", "Cascadia Mono", Consolas, monospace',
      fontSize: 18,
      lineHeight: 1.25,
      cursorStyle: 'bar' as const,
      cursorBlink: false,
      scrollback: 25000,
      copyOnSelect: false,
      confirmMultilinePaste: false,
      themeId: 'nordic' as const,
    },
    favorites: ['C:\\Projects'],
  };

  const migrated = normalizeConfig(v2);
  assert.equal(migrated.version, 3);
  assert.equal(migrated.defaultProfileId, 'wsl:Ubuntu');
  assert.equal(migrated.appearance.material, 'mica');
  assert.equal(migrated.appearance.translucentPane, false);
  assert.equal(migrated.appearance.animations, false);
  assert.equal(migrated.terminal.font.primary, 'Fira Code');
  assert.equal(migrated.terminal.font.cjkFallback, 'Microsoft YaHei UI');
  assert.equal(migrated.terminal.font.size, 18);
  assert.equal(migrated.terminal.font.lineHeight, 1.25);
  assert.equal(migrated.terminal.themeId, 'nordic');
  assert.deepEqual(migrated.favorites, ['C:\\Projects']);

  const json = exportConfigJson(migrated);
  const imported = parseImportedConfig(json);
  assert.equal(imported.ok, true);
  if (imported.ok) {
    assert.deepEqual(imported.config, migrated);
  }

  const badJson = parseImportedConfig('{broken');
  assert.equal(badJson.ok, false);

  const unrelated = parseImportedConfig('{"hello": "world"}');
  assert.equal(unrelated.ok, false);

  const def = createDefaultConfig();
  assert.equal(def.version, 3);
  assert.equal(def.appearance.colorMode, 'dark');
});
