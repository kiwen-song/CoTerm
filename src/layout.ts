import { createInitialActivity } from './activity';
import type { LayoutNode, PaneState, TabState } from './model';

export function createPane(profileId: string, cwd?: string): PaneState {
  return { id: crypto.randomUUID(), profileId, cwd, activity: createInitialActivity() };
}

export function createTab(profileId: string, cwd?: string): { tab: TabState; pane: PaneState } {
  const pane = createPane(profileId, cwd);
  return {
    pane,
    tab: {
      id: crypto.randomUUID(),
      root: { kind: 'pane', paneId: pane.id },
      activePaneId: pane.id,
    },
  };
}

export type SplitDirection = 'left' | 'right' | 'top' | 'bottom' | 'horizontal' | 'vertical';

export function splitLayoutNode(
  node: LayoutNode,
  targetPaneId: string,
  side: SplitDirection,
  newPaneId: string,
): LayoutNode {
  if (node.kind === 'pane') {
    if (node.paneId !== targetPaneId) return node;
    const direction: 'horizontal' | 'vertical' =
      side === 'horizontal' || side === 'top' || side === 'bottom' ? 'horizontal' : 'vertical';
    const placeBefore = side === 'left' || side === 'top';
    const leaf: LayoutNode = { kind: 'pane', paneId: newPaneId };
    return {
      kind: 'split',
      id: crypto.randomUUID(),
      direction,
      ratio: 0.5,
      a: placeBefore ? leaf : node,
      b: placeBefore ? node : leaf,
    };
  }
  const nextA = splitLayoutNode(node.a, targetPaneId, side, newPaneId);
  if (nextA !== node.a) return { ...node, a: nextA };
  const nextB = splitLayoutNode(node.b, targetPaneId, side, newPaneId);
  if (nextB !== node.b) return { ...node, b: nextB };
  return node;
}

export function collectPaneIds(node: LayoutNode, out: string[] = []): string[] {
  if (node.kind === 'pane') {
    out.push(node.paneId);
  } else {
    collectPaneIds(node.a, out);
    collectPaneIds(node.b, out);
  }
  return out;
}

export function collectTabPaneIds(tab: TabState): string[] {
  const tiled = collectPaneIds(tab.root);
  const floating = tab.floatingPanes?.map((f) => f.paneId) ?? [];
  return floating.length ? [...tiled, ...floating] : tiled;
}

export function swapLayoutPanes(node: LayoutNode, paneA: string, paneB: string): LayoutNode {
  if (paneA === paneB) return node;
  if (node.kind === 'pane') {
    if (node.paneId === paneA) return { ...node, paneId: paneB };
    if (node.paneId === paneB) return { ...node, paneId: paneA };
    return node;
  }
  const nextA = swapLayoutPanes(node.a, paneA, paneB);
  const nextB = swapLayoutPanes(node.b, paneA, paneB);
  if (nextA === node.a && nextB === node.b) return node;
  return { ...node, a: nextA, b: nextB };
}

function countAxisSpan(node: LayoutNode, axis: 'horizontal' | 'vertical'): number {
  if (node.kind === 'pane') return 1;
  const a = countAxisSpan(node.a, axis);
  const b = countAxisSpan(node.b, axis);
  return node.direction === axis ? a + b : Math.max(a, b);
}

export function balanceLayoutNode(node: LayoutNode): LayoutNode {
  if (node.kind === 'pane') return node;
  const a = balanceLayoutNode(node.a);
  const b = balanceLayoutNode(node.b);
  const spanA = countAxisSpan(a, node.direction);
  const spanB = countAxisSpan(b, node.direction);
  const ratio = Math.min(0.85, Math.max(0.15, spanA / (spanA + spanB)));
  if (a === node.a && b === node.b && Math.abs(node.ratio - ratio) < 0.0001) return node;
  return { ...node, a, b, ratio };
}

export function removeLayoutLeaf(
  node: LayoutNode,
  targetPaneId: string,
): { next: LayoutNode | null; removed: boolean; fallbackPaneId?: string } {
  if (node.kind === 'pane') {
    if (node.paneId === targetPaneId) return { next: null, removed: true };
    return { next: node, removed: false };
  }

  if (node.a.kind === 'pane' && node.a.paneId === targetPaneId) {
    const remaining = collectPaneIds(node.b);
    return { next: node.b, removed: true, fallbackPaneId: remaining[0] };
  }
  if (node.b.kind === 'pane' && node.b.paneId === targetPaneId) {
    const remaining = collectPaneIds(node.a);
    return { next: node.a, removed: true, fallbackPaneId: remaining[remaining.length - 1] };
  }

  const left = removeLayoutLeaf(node.a, targetPaneId);
  if (left.removed) {
    if (!left.next) {
      const remaining = collectPaneIds(node.b);
      return { next: node.b, removed: true, fallbackPaneId: remaining[0] };
    }
    return { next: { ...node, a: left.next }, removed: true, fallbackPaneId: left.fallbackPaneId };
  }

  const right = removeLayoutLeaf(node.b, targetPaneId);
  if (right.removed) {
    if (!right.next) {
      const remaining = collectPaneIds(node.a);
      return { next: node.a, removed: true, fallbackPaneId: remaining[remaining.length - 1] };
    }
    return { next: { ...node, b: right.next }, removed: true, fallbackPaneId: right.fallbackPaneId };
  }

  return { next: node, removed: false };
}

export function updateSplitRatio(node: LayoutNode, splitId: string, ratio: number): LayoutNode {
  if (node.kind === 'pane') return node;
  if (node.id === splitId) {
    return { ...node, ratio: Math.min(0.85, Math.max(0.15, ratio)) };
  }
  const nextA = updateSplitRatio(node.a, splitId, ratio);
  if (nextA !== node.a) return { ...node, a: nextA };
  const nextB = updateSplitRatio(node.b, splitId, ratio);
  if (nextB !== node.b) return { ...node, b: nextB };
  return node;
}

export type PaneRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type SplitHandle = {
  id: string;
  direction: 'horizontal' | 'vertical';
  containerRect: PaneRect;
  splitPos: number; // percentage along primary axis (0..100)
};

export function computeLayoutGeometry(
  node: LayoutNode,
  rect: PaneRect = { left: 0, top: 0, width: 100, height: 100 },
  panes: Map<string, PaneRect> = new Map(),
  handles: SplitHandle[] = [],
): { panes: Map<string, PaneRect>; handles: SplitHandle[] } {
  if (node.kind === 'pane') {
    panes.set(node.paneId, rect);
    return { panes, handles };
  }
  const ratio = Math.min(0.85, Math.max(0.15, node.ratio));
  if (node.direction === 'vertical') {
    const leftW = rect.width * ratio;
    const rightW = rect.width - leftW;
    handles.push({
      id: node.id,
      direction: 'vertical',
      containerRect: rect,
      splitPos: rect.left + leftW,
    });
    computeLayoutGeometry(node.a, { ...rect, width: leftW }, panes, handles);
    computeLayoutGeometry(node.b, { ...rect, left: rect.left + leftW, width: rightW }, panes, handles);
  } else {
    const topH = rect.height * ratio;
    const bottomH = rect.height - topH;
    handles.push({
      id: node.id,
      direction: 'horizontal',
      containerRect: rect,
      splitPos: rect.top + topH,
    });
    computeLayoutGeometry(node.a, { ...rect, height: topH }, panes, handles);
    computeLayoutGeometry(node.b, { ...rect, top: rect.top + topH, height: bottomH }, panes, handles);
  }
  return { panes, handles };
}

export type FocusDirection = 'left' | 'right' | 'up' | 'down';

export function findDirectionalPane(
  currentPaneId: string,
  candidatePaneIds: string[],
  direction: FocusDirection,
): string | undefined {
  if (candidatePaneIds.length <= 1) return undefined;
  const currentEl = document.querySelector<HTMLElement>(`[data-pane-id="${currentPaneId}"]`);
  if (!currentEl) return undefined;
  const cur = currentEl.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let bestId: string | undefined;
  let bestScore = Infinity;

  for (const id of candidatePaneIds) {
    if (id === currentPaneId) continue;
    const el = document.querySelector<HTMLElement>(`[data-pane-id="${id}"]`);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const rx = r.left + r.width / 2;
    const ry = r.top + r.height / 2;

    const valid =
      (direction === 'left' && r.right <= cur.left + 8) ||
      (direction === 'right' && r.left >= cur.right - 8) ||
      (direction === 'up' && r.bottom <= cur.top + 8) ||
      (direction === 'down' && r.top >= cur.bottom - 8);
    if (!valid) continue;

    // Prefer panes sharing perpendicular overlap, then shortest center-to-center distance.
    const perpOverlap =
      direction === 'left' || direction === 'right'
        ? Math.max(0, Math.min(cur.bottom, r.bottom) - Math.max(cur.top, r.top))
        : Math.max(0, Math.min(cur.right, r.right) - Math.max(cur.left, r.left));
    const primaryDist =
      direction === 'left'
        ? cur.left - r.right
        : direction === 'right'
          ? r.left - cur.right
          : direction === 'up'
            ? cur.top - r.bottom
            : r.top - cur.bottom;
    const crossDist = direction === 'left' || direction === 'right' ? Math.abs(cy - ry) : Math.abs(cx - rx);
    const score = (perpOverlap > 0 ? 0 : 10000) + Math.max(0, primaryDist) * 2 + crossDist;
    if (score < bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}
