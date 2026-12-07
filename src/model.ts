export type Shell = 'powershell' | 'wsl';
export type Tab = { id: string; shell: Shell; cwd?: string };
export type DesktopInfo = {
  hostname: string;
  cwd: string;
  powershellName: string;
  version: string;
};

export const shellNames: Record<Shell, string> = { powershell: 'PowerShell', wsl: 'WSL' };
export const defaultShellKey = 'coterm.defaultShell';

export function readDefaultShell(): Shell {
  return localStorage.getItem(defaultShellKey) === 'wsl' ? 'wsl' : 'powershell';
}

export function newTab(shell: Shell): Tab {
  return { id: crypto.randomUUID(), shell };
}

export function tabLabel(tab: Tab, desktop?: DesktopInfo) {
  return tab.shell === 'wsl' ? 'wsl' : desktop?.powershellName ?? 'PowerShell';
}

export function tabPath(tab: Tab, desktop?: DesktopInfo) {
  return tab.cwd ?? (tab.shell === 'wsl' ? 'Default distribution' : desktop?.cwd ?? '');
}
