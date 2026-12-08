import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialActivity } from '../src/activity.ts';
import {
  balanceLayoutNode,
  collectPaneIds,
  computeLayoutGeometry,
  splitLayoutNode,
  swapLayoutPanes,
} from '../src/layout.ts';
import type { LayoutNode, PaneState } from '../src/model.ts';
import {
  addFloatingPane,
  minimizeAllFloatingPanes,
  movePaneToTab,
  removePanes,
  toggleFloatPane,
  updateFloatingPane,
  type WorkspaceState,
} from '../src/workspace.ts';

function makePane(id: string): PaneState {
  return { id, profileId: 'pwsh', activity: createInitialActivity(100) };
}

test('4-way split, swap, and axis-aware balanceSplits', () => {
  let root: LayoutNode = { kind: 'pane', paneId: 'p1' };
  root = splitLayoutNode(root, 'p1', 'right', 'p2');
  root = splitLayoutNode(root, 'p2', 'right', 'p3');
  assert.deepEqual(collectPaneIds(root), ['p1', 'p2', 'p3']);

  const leftRoot = splitLayoutNode({ kind: 'pane', paneId: 'a' }, 'a', 'left', 'b');
  assert.deepEqual(collectPaneIds(leftRoot), ['b', 'a']);

  const topRoot = splitLayoutNode({ kind: 'pane', paneId: 'a' }, 'a', 'top', 'b');
  assert.equal(topRoot.kind, 'split');
  if (topRoot.kind === 'split') assert.equal(topRoot.direction, 'horizontal');
  assert.deepEqual(collectPaneIds(topRoot), ['b', 'a']);

  const balanced = balanceLayoutNode(root);
  const { panes } = computeLayoutGeometry(balanced);
  assert.ok(Math.abs(panes.get('p1')!.width - 33.3333) < 0.05);
  assert.ok(Math.abs(panes.get('p2')!.width - 33.3333) < 0.05);
  assert.ok(Math.abs(panes.get('p3')!.width - 33.3333) < 0.05);

  const swapped = swapLayoutPanes(balanced, 'p1', 'p3');
  assert.deepEqual(collectPaneIds(swapped), ['p3', 'p2', 'p1']);
});

test('movePaneToTab preserves pane ID and closes emptied source tab', () => {
  const ws: WorkspaceState = {
    active: 't1',
    panes: { p1: makePane('p1'), p2: makePane('p2') },
    tabs: [
      { id: 't1', root: { kind: 'pane', paneId: 'p1' }, activePaneId: 'p1' },
      { id: 't2', root: { kind: 'pane', paneId: 'p2' }, activePaneId: 'p2' },
    ],
  };

  const moved = movePaneToTab(ws, 't1', 'p1', 't2');
  assert.equal(moved.tabs.length, 1);
  assert.equal(moved.active, 't2');
  assert.deepEqual(collectPaneIds(moved.tabs[0].root), ['p2', 'p1']);
  assert.equal(moved.tabs[0].activePaneId, 'p1');
  assert.ok(moved.panes.p1);
});

test('float, dock, minimize, and removePanes lifecycle', () => {
  let ws: WorkspaceState = {
    active: 't1',
    panes: { p1: makePane('p1'), p2: makePane('p2') },
    tabs: [
      {
        id: 't1',
        activePaneId: 'p2',
        root: {
          kind: 'split',
          id: 's1',
          direction: 'vertical',
          ratio: 0.5,
          a: { kind: 'pane', paneId: 'p1' },
          b: { kind: 'pane', paneId: 'p2' },
        },
      },
    ],
  };

  ws = toggleFloatPane(ws, 't1', 'p2');
  assert.deepEqual(collectPaneIds(ws.tabs[0].root), ['p1']);
  assert.equal(ws.tabs[0].floatingPanes?.length, 1);
  assert.equal(ws.tabs[0].floatingPanes?.[0].paneId, 'p2');

  ws = updateFloatingPane(ws, 't1', 'p2', { minimized: true });
  assert.equal(ws.tabs[0].floatingPanes?.[0].minimized, true);
  assert.equal(ws.tabs[0].activePaneId, 'p1');

  ws = addFloatingPane(ws, 't1', 'pwsh');
  assert.equal(ws.tabs[0].floatingPanes?.length, 2);

  ws = minimizeAllFloatingPanes(ws, 't1');
  assert.ok(ws.tabs[0].floatingPanes?.every((f) => f.minimized));

  // Dock p2 back into tiled layout.
  ws = toggleFloatPane(ws, 't1', 'p2');
  assert.deepEqual(collectPaneIds(ws.tabs[0].root), ['p1', 'p2']);
  assert.equal(ws.tabs[0].floatingPanes?.length, 1);

  const remainingId = ws.tabs[0].floatingPanes![0].paneId;
  ws = removePanes(ws, 't1', ['p2', remainingId]);
  assert.deepEqual(collectPaneIds(ws.tabs[0].root), ['p1']);
  assert.equal(ws.tabs[0].floatingPanes, undefined);
});
