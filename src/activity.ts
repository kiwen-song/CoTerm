import { collectPaneIds } from './layout';
import type { PaneState, TabState } from './model';

export type ActivityStatus = 'idle' | 'working' | 'blocked' | 'done' | 'failed' | 'exited' | 'unknown';
export type ActivityGroup = 'blocked' | 'failed' | 'working' | 'done';

export type PaneActivity = {
  status: ActivityStatus;
  promptKnown: boolean;
  unread: boolean;
  bell: boolean;
  statusKind?: string;
  message?: string;
  lastExitCode?: number | null;
  startedAt?: number;
  finishedAt?: number;
  updatedAt: number;
};

export type TerminalActivityEvent =
  | { kind: 'command-start'; at: number }
  | { kind: 'prompt-ready'; exitCode?: number; at: number }
  | {
      kind: 'program-status';
      state: 'idle' | 'working' | 'done' | 'blocked' | 'error';
      statusKind?: string;
      message?: string;
      at: number;
    }
  | { kind: 'bell'; at: number }
  | { kind: 'exit'; exitCode: number | null; error: string | null; at: number }
  | { kind: 'reset'; at: number };

export const ACTIVITY_GROUPS: readonly { id: ActivityGroup; label: string }[] = [
  { id: 'blocked', label: 'Blocked' },
  { id: 'failed', label: 'Failed' },
  { id: 'working', label: 'Working' },
  { id: 'done', label: 'Done' },
];

export function createInitialActivity(now = Date.now()): PaneActivity {
  return {
    status: 'unknown',
    promptKnown: false,
    unread: false,
    bell: false,
    updatedAt: now,
  };
}

export function reducePaneActivity(
  prev: PaneActivity,
  event: TerminalActivityEvent,
  isFocusedVisible: boolean,
): PaneActivity {
  if (event.kind === 'reset') {
    return createInitialActivity(event.at);
  }
  if (prev.status === 'exited') {
    return prev;
  }
  switch (event.kind) {
    case 'command-start':
      return {
        ...prev,
        status: 'working',
        unread: false,
        bell: false,
        statusKind: undefined,
        message: undefined,
        startedAt: prev.status === 'working' ? prev.startedAt ?? event.at : event.at,
        finishedAt: undefined,
        updatedAt: event.at,
      };
    case 'prompt-ready': {
      if (prev.status === 'blocked' && !prev.bell) {
        return { ...prev, promptKnown: true, updatedAt: event.at };
      }
      const wasWorking = prev.status === 'working';
      if (!wasWorking && event.exitCode === undefined) {
        if (prev.promptKnown && prev.status === 'idle' && !prev.unread) return prev;
        return {
          ...prev,
          status: 'idle',
          promptKnown: true,
          updatedAt: event.at,
        };
      }
      const failed = event.exitCode !== undefined && event.exitCode !== 0;
      return {
        ...prev,
        status: failed ? 'failed' : prev.bell ? 'blocked' : 'done',
        promptKnown: true,
        unread: isFocusedVisible ? false : true,
        lastExitCode: event.exitCode ?? 0,
        finishedAt: event.at,
        updatedAt: event.at,
      };
    }
    case 'program-status': {
      const mapped: ActivityStatus =
        event.state === 'error' ? 'failed' : event.state;
      const shouldUnread =
        !isFocusedVisible && (mapped === 'blocked' || mapped === 'failed' || mapped === 'done');
      return {
        ...prev,
        status: mapped,
        statusKind: event.statusKind,
        message: event.message,
        unread: mapped === 'idle' ? false : shouldUnread || (mapped === 'working' ? false : prev.unread),
        bell: mapped === 'idle' || mapped === 'working' ? false : prev.bell,
        startedAt: mapped === 'working' ? (prev.status === 'working' ? prev.startedAt ?? event.at : event.at) : prev.startedAt,
        finishedAt: mapped === 'done' || mapped === 'failed' ? event.at : undefined,
        updatedAt: event.at,
      };
    }
    case 'bell':
      if (isFocusedVisible) return prev;
      return {
        ...prev,
        status: prev.status === 'working' || prev.status === 'failed' ? prev.status : 'blocked',
        unread: true,
        bell: true,
        updatedAt: event.at,
      };
    case 'exit': {
      const failed = event.exitCode !== 0 || Boolean(event.error);
      return {
        ...prev,
        status: 'exited',
        unread: isFocusedVisible ? false : failed,
        lastExitCode: event.exitCode,
        finishedAt: event.at,
        updatedAt: event.at,
      };
    }
  }
}

export function markPaneSeen(prev: PaneActivity): PaneActivity {
  if (!prev.unread && !prev.bell) return prev;
  return { ...prev, unread: false, bell: false };
}

export function markPaneUnread(prev: PaneActivity, now = Date.now()): PaneActivity {
  return {
    ...prev,
    status: prev.status === 'idle' || prev.status === 'unknown' ? 'blocked' : prev.status,
    unread: true,
    updatedAt: now,
  };
}

export function effectivePaneStatus(activity: PaneActivity, childProcesses?: readonly string[]): ActivityStatus {
  if (activity.status === 'exited') {
    return activity.lastExitCode != null && activity.lastExitCode !== 0 ? 'failed' : 'exited';
  }
  if (activity.status === 'blocked' || activity.status === 'failed') {
    return activity.status;
  }
  if (childProcesses && childProcesses.length > 0) {
    return 'working';
  }
  return activity.status;
}

export function toActivityGroup(status: ActivityStatus): ActivityGroup | null {
  if (status === 'blocked' || status === 'failed' || status === 'working' || status === 'done') {
    return status;
  }
  return null;
}

const STATUS_PRIORITY: Record<ActivityStatus, number> = {
  blocked: 7,
  failed: 6,
  working: 5,
  done: 4,
  exited: 3,
  idle: 2,
  unknown: 1,
};

export function tabActivityIndicator(
  tab: TabState,
  panes: Record<string, PaneState>,
  processesByPane?: Record<string, string[]>,
): { status: ActivityStatus; unread: boolean; bell: boolean } {
  const ids = collectPaneIds(tab.root);
  let bestStatus: ActivityStatus = 'unknown';
  let unread = false;
  let bell = false;
  for (const id of ids) {
    const pane = panes[id];
    if (!pane) continue;
    const status = effectivePaneStatus(pane.activity, processesByPane?.[id]);
    if (STATUS_PRIORITY[status] > STATUS_PRIORITY[bestStatus]) {
      bestStatus = status;
    }
    if (pane.activity.unread) unread = true;
    if (pane.activity.bell) bell = true;
  }
  return { status: bestStatus, unread, bell };
}

export function summarizeWorkspaceActivity(
  tabs: readonly TabState[],
  panes: Record<string, PaneState>,
  closingTabs: ReadonlySet<string>,
  processesByPane?: Record<string, string[]>,
): {
  total: number;
  blocked: number;
  failed: number;
  working: number;
  done: number;
  attention: number;
  badgeStatus: ActivityGroup | null;
} {
  let total = 0;
  let blocked = 0;
  let failed = 0;
  let working = 0;
  let done = 0;
  let unreadDone = 0;
  for (const tab of tabs) {
    if (closingTabs.has(tab.id)) continue;
    for (const paneId of collectPaneIds(tab.root)) {
      const pane = panes[paneId];
      if (!pane) continue;
      total += 1;
      const status = effectivePaneStatus(pane.activity, processesByPane?.[paneId]);
      if (status === 'blocked') blocked += 1;
      else if (status === 'failed') failed += 1;
      else if (status === 'working') working += 1;
      else if (status === 'done') {
        done += 1;
        if (pane.activity.unread) unreadDone += 1;
      }
    }
  }
  const badgeStatus: ActivityGroup | null =
    blocked > 0
      ? 'blocked'
      : failed > 0
        ? 'failed'
        : working > 0
          ? 'working'
          : unreadDone > 0
            ? 'done'
            : null;
  return {
    total,
    blocked,
    failed,
    working,
    done,
    attention: blocked + failed + unreadDone,
    badgeStatus,
  };
}

export function formatRelativeAge(at: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - at) / 1000));
  if (diffSec < 60) return 'now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  return `${hours}h`;
}
