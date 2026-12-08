import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialActivity,
  effectivePaneStatus,
  formatRelativeAge,
  markPaneSeen,
  markPaneUnread,
  reducePaneActivity,
  summarizeWorkspaceActivity,
  tabActivityIndicator,
  toActivityGroup,
} from '../src/activity.ts';
import type { PaneState, TabState } from '../src/model.ts';

test('initial startup prompt transitions unknown -> idle without reporting activity', () => {
  const initial = createInitialActivity(100);
  const next = reducePaneActivity(initial, { kind: 'prompt-ready', at: 200 }, true);
  assert.equal(next.status, 'idle');
  assert.equal(next.promptKnown, true);
  assert.equal(next.unread, false);
  assert.equal(toActivityGroup(next.status), null);
});

test('background command completion and failure set unread until seen', () => {
  let state = reducePaneActivity(createInitialActivity(100), { kind: 'prompt-ready', at: 150 }, true);
  state = reducePaneActivity(state, { kind: 'command-start', at: 200 }, true);
  assert.equal(state.status, 'working');
  assert.equal(toActivityGroup(state.status), 'working');

  const doneBg = reducePaneActivity(state, { kind: 'prompt-ready', exitCode: 0, at: 1200 }, false);
  assert.equal(doneBg.status, 'done');
  assert.equal(doneBg.unread, true);
  assert.equal(doneBg.lastExitCode, 0);

  const seen = markPaneSeen(doneBg);
  assert.equal(seen.unread, false);
  assert.equal(markPaneSeen(seen), seen);

  const working2 = reducePaneActivity(seen, { kind: 'command-start', at: 2000 }, false);
  const failedBg = reducePaneActivity(working2, { kind: 'prompt-ready', exitCode: 2, at: 2500 }, false);
  assert.equal(failedBg.status, 'failed');
  assert.equal(failedBg.unread, true);
  assert.equal(failedBg.lastExitCode, 2);
});

test('OSC 7501 program-status and background bell transition cleanly', () => {
  const idle = reducePaneActivity(createInitialActivity(100), { kind: 'prompt-ready', at: 150 }, true);
  const working = reducePaneActivity(idle, { kind: 'program-status', state: 'working', message: 'Build', at: 200 }, false);
  assert.equal(working.status, 'working');
  assert.equal(working.message, 'Build');

  const blocked = reducePaneActivity(
    working,
    { kind: 'program-status', state: 'blocked', statusKind: 'permission', message: 'Approve?', at: 300 },
    false,
  );
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.statusKind, 'permission');
  assert.equal(blocked.unread, true);

  const err = reducePaneActivity(blocked, { kind: 'program-status', state: 'error', at: 400 }, false);
  assert.equal(err.status, 'failed');
  assert.equal(err.unread, true);

  const focusedBell = reducePaneActivity(idle, { kind: 'bell', at: 200 }, true);
  assert.equal(focusedBell, idle);

  const bgBell = reducePaneActivity(idle, { kind: 'bell', at: 250 }, false);
  assert.equal(bgBell.status, 'blocked');
  assert.equal(bgBell.unread, true);
  assert.equal(bgBell.bell, true);

  const marked = markPaneUnread(idle, 500);
  assert.equal(marked.status, 'blocked');
  assert.equal(marked.unread, true);
});

test('effectivePaneStatus, tab indicator, summary and relative age', () => {
  const p1: PaneState = {
    id: 'p1',
    profileId: 'cmd',
    activity: createInitialActivity(100),
  };
  assert.equal(effectivePaneStatus(p1.activity), 'unknown');
  assert.equal(effectivePaneStatus(p1.activity, ['node.exe']), 'working');

  const p2: PaneState = {
    id: 'p2',
    profileId: 'pwsh',
    activity: {
      status: 'blocked',
      promptKnown: true,
      unread: true,
      bell: true,
      updatedAt: 500,
    },
  };
  const tab: TabState = {
    id: 't1',
    activePaneId: 'p1',
    root: {
      kind: 'split',
      id: 's1',
      direction: 'vertical',
      ratio: 0.5,
      a: { kind: 'pane', paneId: 'p1' },
      b: { kind: 'pane', paneId: 'p2' },
    },
  };
  const panes = { p1, p2 };
  const indicator = tabActivityIndicator(tab, panes, { p1: ['node.exe'] });
  assert.equal(indicator.status, 'blocked');
  assert.equal(indicator.unread, true);
  assert.equal(indicator.bell, true);

  const summary = summarizeWorkspaceActivity([tab], panes, new Set(), { p1: ['node.exe'] });
  assert.deepEqual(summary, {
    total: 2,
    blocked: 1,
    failed: 0,
    working: 1,
    done: 0,
    attention: 1,
    badgeStatus: 'blocked',
  });
  assert.equal(formatRelativeAge(1000, 15_000), 'now');
  assert.equal(formatRelativeAge(1000, 125_000), '2m');
});
