import {
  collectPaneIds,
  collectTabPaneIds,
  createPane,
  removeLayoutLeaf,
  splitLayoutNode,
} from './layout';
import type { FloatingPaneState, PaneState, TabState } from './model';

export type WorkspaceState = {
  tabs: TabState[];
  active: string;
  panes: Record<string, PaneState>;
};

export type CloseIntent =
  | { kind: 'tabs'; ids: string[] }
  | { kind: 'pane'; tabId: string; paneId: string }
  | { kind: 'panes'; tabId: string; paneIds: string[] }
  | { kind: 'window' };

export function paneIdsForClose(workspace: WorkspaceState, intent: CloseIntent): string[] {
  if (intent.kind === 'pane') {
    const tab = workspace.tabs.find((t) => t.id === intent.tabId);
    return tab && collectTabPaneIds(tab).includes(intent.paneId) ? [intent.paneId] : [];
  }
  if (intent.kind === 'panes') {
    const tab = workspace.tabs.find((t) => t.id === intent.tabId);
    if (!tab) return [];
    const all = new Set(collectTabPaneIds(tab));
    return intent.paneIds.filter((id) => all.has(id));
  }
  const tabs = intent.kind === 'window' ? workspace.tabs : workspace.tabs.filter((t) => intent.ids.includes(t.id));
  return tabs.flatMap((tab) => collectTabPaneIds(tab));
}

export function removeTabs(workspace: WorkspaceState, ids: string[]): WorkspaceState {
  const removed = workspace.tabs.filter((tab) => ids.includes(tab.id));
  if (!removed.length) return workspace;
  const tabs = workspace.tabs.filter((tab) => !ids.includes(tab.id));
  const panes = { ...workspace.panes };
  for (const tab of removed) {
    for (const paneId of collectTabPaneIds(tab)) delete panes[paneId];
  }
  const oldIndex = workspace.tabs.findIndex((t) => t.id === workspace.active);
  const next =
    workspace.tabs.slice(oldIndex + 1).find((t) => !ids.includes(t.id)) ??
    workspace.tabs.slice(0, oldIndex).reverse().find((t) => !ids.includes(t.id));
  return { tabs, panes, active: ids.includes(workspace.active) ? next?.id ?? '' : workspace.active };
}

export function removePane(workspace: WorkspaceState, tabId: string, paneId: string): WorkspaceState {
  const tab = workspace.tabs.find((t) => t.id === tabId);
  if (!tab) return workspace;

  const isFloating = Boolean(tab.floatingPanes?.some((f) => f.paneId === paneId));
  if (isFloating) {
    const nextFloating = tab.floatingPanes!.filter((f) => f.paneId !== paneId);
    const panes = { ...workspace.panes };
    delete panes[paneId];
    const tiledIds = collectPaneIds(tab.root);
    return {
      ...workspace,
      panes,
      tabs: workspace.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              floatingPanes: nextFloating.length ? nextFloating : undefined,
              activePaneId: t.activePaneId === paneId ? tiledIds[0] ?? nextFloating[0]?.paneId ?? '' : t.activePaneId,
            }
          : t,
      ),
    };
  }

  const result = removeLayoutLeaf(tab.root, paneId);
  if (!result.removed) return workspace;
  if (!result.next) {
    // If there are still floating panes in this tab, promote the first floating pane to tiled!
    const remainingFloating = tab.floatingPanes ?? [];
    if (!remainingFloating.length) return removeTabs(workspace, [tabId]);
    const [promoted, ...restFloating] = remainingFloating;
    const panes = { ...workspace.panes };
    delete panes[paneId];
    return {
      ...workspace,
      panes,
      tabs: workspace.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              root: { kind: 'pane', paneId: promoted.paneId },
              floatingPanes: restFloating.length ? restFloating : undefined,
              activePaneId: t.activePaneId === paneId ? promoted.paneId : t.activePaneId,
              maximizedPaneId: t.maximizedPaneId === paneId ? undefined : t.maximizedPaneId,
            }
          : t,
      ),
    };
  }

  const panes = { ...workspace.panes };
  delete panes[paneId];
  const root = result.next;
  return {
    ...workspace,
    panes,
    tabs: workspace.tabs.map((t) =>
      t.id === tabId
        ? {
            ...t,
            root,
            activePaneId: t.activePaneId === paneId ? result.fallbackPaneId ?? collectPaneIds(root)[0] : t.activePaneId,
            maximizedPaneId: t.maximizedPaneId === paneId ? undefined : t.maximizedPaneId,
          }
        : t,
    ),
  };
}

export function removePanes(workspace: WorkspaceState, tabId: string, paneIds: string[]): WorkspaceState {
  let next = workspace;
  for (const id of paneIds) {
    next = removePane(next, tabId, id);
  }
  return next;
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

export function movePaneToTab(
  workspace: WorkspaceState,
  sourceTabId: string,
  paneId: string,
  targetTabId: string,
): WorkspaceState {
  if (sourceTabId === targetTabId) return workspace;
  const sourceTab = workspace.tabs.find((t) => t.id === sourceTabId);
  const targetTab = workspace.tabs.find((t) => t.id === targetTabId);
  const pane = workspace.panes[paneId];
  if (!sourceTab || !targetTab || !pane) return workspace;
  if (!collectTabPaneIds(sourceTab).includes(paneId)) return workspace;

  const isFloating = Boolean(sourceTab.floatingPanes?.some((f) => f.paneId === paneId));
  let removeSourceTab = false;
  let updatedSource: TabState | undefined;

  if (isFloating) {
    const nextFloating = sourceTab.floatingPanes!.filter((f) => f.paneId !== paneId);
    const tiledIds = collectPaneIds(sourceTab.root);
    updatedSource = {
      ...sourceTab,
      floatingPanes: nextFloating.length ? nextFloating : undefined,
      activePaneId: sourceTab.activePaneId === paneId ? tiledIds[0] ?? nextFloating[0]?.paneId ?? '' : sourceTab.activePaneId,
    };
  } else {
    const result = removeLayoutLeaf(sourceTab.root, paneId);
    if (!result.removed) return workspace;
    if (!result.next) {
      const remainingFloating = sourceTab.floatingPanes ?? [];
      if (!remainingFloating.length) {
        removeSourceTab = true;
      } else {
        const [promoted, ...restFloating] = remainingFloating;
        updatedSource = {
          ...sourceTab,
          root: { kind: 'pane', paneId: promoted.paneId },
          floatingPanes: restFloating.length ? restFloating : undefined,
          activePaneId: sourceTab.activePaneId === paneId ? promoted.paneId : sourceTab.activePaneId,
          maximizedPaneId: sourceTab.maximizedPaneId === paneId ? undefined : sourceTab.maximizedPaneId,
        };
      }
    } else {
      updatedSource = {
        ...sourceTab,
        root: result.next,
        activePaneId:
          sourceTab.activePaneId === paneId ? result.fallbackPaneId ?? collectPaneIds(result.next)[0] : sourceTab.activePaneId,
        maximizedPaneId: sourceTab.maximizedPaneId === paneId ? undefined : sourceTab.maximizedPaneId,
      };
    }
  }

  const targetAnchor = collectPaneIds(targetTab.root).includes(targetTab.activePaneId)
    ? targetTab.activePaneId
    : collectPaneIds(targetTab.root)[0];
  const nextTargetRoot = splitLayoutNode(targetTab.root, targetAnchor, 'right', paneId);

  const tabs = workspace.tabs
    .filter((t) => !(removeSourceTab && t.id === sourceTabId))
    .map((t) => {
      if (t.id === sourceTabId && updatedSource) return updatedSource;
      if (t.id === targetTabId) {
        return {
          ...t,
          root: nextTargetRoot,
          activePaneId: paneId,
          maximizedPaneId: undefined,
        };
      }
      return t;
    });

  return { ...workspace, tabs, active: targetTabId };
}

export function toggleFloatPane(workspace: WorkspaceState, tabId: string, paneId: string): WorkspaceState {
  const tab = workspace.tabs.find((t) => t.id === tabId);
  if (!tab) return workspace;

  const existingFloat = tab.floatingPanes?.find((f) => f.paneId === paneId);
  if (existingFloat) {
    // Dock floating pane back into tiled layout.
    const nextFloating = tab.floatingPanes!.filter((f) => f.paneId !== paneId);
    const tiledIds = collectPaneIds(tab.root);
    const anchor = tiledIds.includes(tab.activePaneId) ? tab.activePaneId : tiledIds[0];
    const nextRoot = splitLayoutNode(tab.root, anchor, 'right', paneId);
    return {
      ...workspace,
      tabs: workspace.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              root: nextRoot,
              floatingPanes: nextFloating.length ? nextFloating : undefined,
              activePaneId: paneId,
              maximizedPaneId: undefined,
            }
          : t,
      ),
    };
  }

  // Float a tiled pane (requires at least 2 tiled panes so a tiled backdrop remains).
  const tiledIds = collectPaneIds(tab.root);
  if (tiledIds.length <= 1 || !tiledIds.includes(paneId)) return workspace;
  const result = removeLayoutLeaf(tab.root, paneId);
  if (!result.removed || !result.next) return workspace;

  const count = tab.floatingPanes?.length ?? 0;
  const offset = (count % 4) * 3;
  const floating: FloatingPaneState = {
    paneId,
    x: 24 + offset,
    y: 18 + offset,
    width: 56,
    height: 62,
    minimized: false,
  };
  return {
    ...workspace,
    tabs: workspace.tabs.map((t) =>
      t.id === tabId
        ? {
            ...t,
            root: result.next!,
            floatingPanes: [...(t.floatingPanes ?? []), floating],
            activePaneId: paneId,
            maximizedPaneId: t.maximizedPaneId === paneId ? undefined : t.maximizedPaneId,
          }
        : t,
    ),
  };
}

export function addFloatingPane(
  workspace: WorkspaceState,
  tabId: string,
  profileId: string,
  cwd?: string,
): WorkspaceState {
  const tab = workspace.tabs.find((t) => t.id === tabId);
  if (!tab) return workspace;
  const newPane = createPane(profileId, cwd);
  const count = tab.floatingPanes?.length ?? 0;
  const offset = (count % 4) * 3;
  const floating: FloatingPaneState = {
    paneId: newPane.id,
    x: 24 + offset,
    y: 18 + offset,
    width: 56,
    height: 62,
    minimized: false,
  };
  return {
    ...workspace,
    panes: { ...workspace.panes, [newPane.id]: newPane },
    tabs: workspace.tabs.map((t) =>
      t.id === tabId
        ? {
            ...t,
            floatingPanes: [...(t.floatingPanes ?? []), floating],
            activePaneId: newPane.id,
          }
        : t,
    ),
  };
}

export function updateFloatingPane(
  workspace: WorkspaceState,
  tabId: string,
  paneId: string,
  patch: Partial<FloatingPaneState>,
): WorkspaceState {
  return {
    ...workspace,
    tabs: workspace.tabs.map((t) => {
      if (t.id !== tabId || !t.floatingPanes) return t;
      let changed = false;
      const floatingPanes = t.floatingPanes.map((f) => {
        if (f.paneId !== paneId) return f;
        changed = true;
        return { ...f, ...patch };
      });
      if (!changed) return t;
      const nextActive =
        patch.minimized === true && t.activePaneId === paneId
          ? collectPaneIds(t.root)[0] ?? t.activePaneId
          : patch.minimized === false
            ? paneId
            : t.activePaneId;
      return { ...t, floatingPanes, activePaneId: nextActive };
    }),
  };
}

export function minimizeAllFloatingPanes(workspace: WorkspaceState, tabId: string): WorkspaceState {
  return {
    ...workspace,
    tabs: workspace.tabs.map((t) => {
      if (t.id !== tabId || !t.floatingPanes?.length) return t;
      const floatingPanes = t.floatingPanes.map((f) => (f.minimized ? f : { ...f, minimized: true }));
      const tiledFallback = collectPaneIds(t.root)[0];
      const wasFloatingActive = t.floatingPanes.some((f) => f.paneId === t.activePaneId);
      return {
        ...t,
        floatingPanes,
        activePaneId: wasFloatingActive && tiledFallback ? tiledFallback : t.activePaneId,
      };
    }),
  };
}
