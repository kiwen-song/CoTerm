import { collectPaneIds, removeLayoutLeaf } from './layout';
import type { PaneState, TabState } from './model';

export type WorkspaceState = {
  tabs: TabState[];
  active: string;
  panes: Record<string, PaneState>;
};

export type CloseIntent =
  | { kind: 'tabs'; ids: string[] }
  | { kind: 'pane'; tabId: string; paneId: string }
  | { kind: 'window' };

export function paneIdsForClose(workspace: WorkspaceState, intent: CloseIntent): string[] {
  if (intent.kind === 'pane') {
    const tab = workspace.tabs.find((t) => t.id === intent.tabId);
    return tab && collectPaneIds(tab.root).includes(intent.paneId) ? [intent.paneId] : [];
  }
  const tabs = intent.kind === 'window' ? workspace.tabs : workspace.tabs.filter((t) => intent.ids.includes(t.id));
  return tabs.flatMap((tab) => collectPaneIds(tab.root));
}

export function removeTabs(workspace: WorkspaceState, ids: string[]): WorkspaceState {
  const removed = workspace.tabs.filter((tab) => ids.includes(tab.id));
  if (!removed.length) return workspace;
  const tabs = workspace.tabs.filter((tab) => !ids.includes(tab.id));
  const panes = { ...workspace.panes };
  for (const tab of removed) {
    for (const paneId of collectPaneIds(tab.root)) delete panes[paneId];
  }
  const oldIndex = workspace.tabs.findIndex((t) => t.id === workspace.active);
  const next = workspace.tabs.slice(oldIndex + 1).find((t) => !ids.includes(t.id))
    ?? workspace.tabs.slice(0, oldIndex).reverse().find((t) => !ids.includes(t.id));
  return { tabs, panes, active: ids.includes(workspace.active) ? next?.id ?? '' : workspace.active };
}

export function removePane(workspace: WorkspaceState, tabId: string, paneId: string): WorkspaceState {
  const tab = workspace.tabs.find((t) => t.id === tabId);
  if (!tab) return workspace;
  const result = removeLayoutLeaf(tab.root, paneId);
  if (!result.removed) return workspace;
  if (!result.next) return removeTabs(workspace, [tabId]);
  const panes = { ...workspace.panes };
  delete panes[paneId];
  const root = result.next;
  return {
    ...workspace,
    panes,
    tabs: workspace.tabs.map((t) => t.id === tabId ? {
      ...t,
      root,
      activePaneId: t.activePaneId === paneId ? result.fallbackPaneId ?? collectPaneIds(root)[0] : t.activePaneId,
      maximizedPaneId: t.maximizedPaneId === paneId ? undefined : t.maximizedPaneId,
    } : t),
  };
}

export function reorderTabs(workspace: WorkspaceState, sourceId: string, targetId: string, side: 'before' | 'after'): WorkspaceState {
  if (sourceId === targetId) return workspace;
  const source = workspace.tabs.find((t) => t.id === sourceId);
  if (!source || !workspace.tabs.some((t) => t.id === targetId)) return workspace;
  const tabs = workspace.tabs.filter((t) => t.id !== sourceId);
  const index = tabs.findIndex((t) => t.id === targetId) + (side === 'after' ? 1 : 0);
  tabs.splice(index, 0, source);
  return { ...workspace, tabs };
}
