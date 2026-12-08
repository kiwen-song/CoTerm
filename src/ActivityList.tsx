import { useMemo } from 'react';
import { Terminal } from 'lucide-react';
import {
  ACTIVITY_GROUPS,
  effectivePaneStatus,
  formatRelativeAge,
  toActivityGroup,
  type ActivityGroup,
} from './activity';
import { collectTabPaneIds } from './layout';
import { paneLabel, panePath, tabLabel, type DesktopInfo, type PaneState, type TabState } from './model';

export type ActivityItem = {
  tab: TabState;
  pane: PaneState;
  paneIndex: number;
  paneCount: number;
  group: ActivityGroup;
  label: string;
  shellName: string;
  path: string;
  processes: string[];
  detail: string;
};

export type GroupedActivity = {
  group: ActivityGroup;
  heading: string;
  items: ActivityItem[];
};

export function useGroupedActivity(
  tabs: readonly TabState[],
  panes: Record<string, PaneState>,
  closingTabs: ReadonlySet<string>,
  processesByPane: Record<string, string[]>,
  desktop?: DesktopInfo,
  query = '',
): { groups: GroupedActivity[]; flat: ActivityItem[]; totalReporting: number } {
  return useMemo(() => {
    const buckets: Record<ActivityGroup, ActivityItem[]> = {
      blocked: [],
      failed: [],
      working: [],
      done: [],
    };
    let totalReporting = 0;
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

    for (const tab of tabs) {
      if (closingTabs.has(tab.id)) continue;
      const paneIds = collectTabPaneIds(tab);
      paneIds.forEach((paneId, paneIndex) => {
        const pane = panes[paneId];
        if (!pane) return;
        const processes = processesByPane[paneId] ?? [];
        const status = effectivePaneStatus(pane.activity, processes);
        const group = toActivityGroup(status);
        if (!group) return;
        totalReporting += 1;

        const label = tabLabel(tab, panes, desktop);
        const shellName = paneLabel(pane, desktop);
        const path = panePath(pane, desktop);
        const detailParts: string[] = [];
        if (paneIds.length > 1) detailParts.push(`${paneIndex + 1}/${paneIds.length}`);
        if (pane.activity.message) detailParts.push(pane.activity.message);
        else if (processes.length) detailParts.push(processes.join(', '));
        else if (pane.activity.bell) detailParts.push('Bell');
        else detailParts.push('Local workspace');

        const item: ActivityItem = {
          tab,
          pane,
          paneIndex,
          paneCount: paneIds.length,
          group,
          label,
          shellName,
          path,
          processes,
          detail: detailParts.join(' · '),
        };

        if (terms.length) {
          const hay = `${group} ${label} ${shellName} ${path} ${pane.title ?? ''} ${item.detail}`.toLowerCase();
          if (!terms.every((t) => hay.includes(t))) return;
        }
        buckets[group].push(item);
      });
    }

    const groups: GroupedActivity[] = [];
    const flat: ActivityItem[] = [];
    for (const { id, label } of ACTIVITY_GROUPS) {
      const items = buckets[id];
      if (!items.length) continue;
      groups.push({ group: id, heading: label, items });
      flat.push(...items);
    }

    return { groups, flat, totalReporting };
  }, [tabs, panes, closingTabs, processesByPane, desktop, query]);
}

type RowsProps = {
  groups: GroupedActivity[];
  flat: ActivityItem[];
  totalReporting: number;
  activeTabId: string;
  activePaneId?: string;
  selectedIndex?: number;
  variant: 'modal' | 'sidebar';
  now: number;
  onSelectIndex?: (index: number) => void;
  onJump: (tabId: string, paneId: string) => void;
};

export function ActivityRows({
  groups,
  flat,
  totalReporting,
  activeTabId,
  activePaneId,
  selectedIndex = -1,
  variant,
  now,
  onSelectIndex,
  onJump,
}: RowsProps) {
  if (!flat.length) {
    return (
      <p className="activity-empty-state">
        {totalReporting === 0 ? 'No processes are reporting activity' : 'No matching activity'}
      </p>
    );
  }

  return (
    <div className="activity-groups" role={variant === 'modal' ? 'listbox' : 'list'}>
      {groups.map((section) => (
        <div key={section.group} className="activity-section">
          <div className="activity-section-heading">{section.heading}</div>
          {section.items.map((item) => {
            const idx = flat.indexOf(item);
            const isSelected = variant === 'modal' && idx === selectedIndex;
            const isCurrent = item.tab.id === activeTabId && item.pane.id === activePaneId;
            const statusDotClass = `status-dot status-${item.group}${item.pane.activity.unread ? ' unread' : ''}`;
            const rightBadge =
              variant === 'modal' && isCurrent
                ? 'Current'
                : item.group === 'working'
                  ? '···'
                  : formatRelativeAge(item.pane.activity.updatedAt, now);

            return (
              <button
                key={item.pane.id}
                type="button"
                role={variant === 'modal' ? 'option' : 'listitem'}
                aria-selected={variant === 'modal' ? isSelected : undefined}
                data-active={isSelected ? 'true' : undefined}
                className={`activity-row${isSelected ? ' selected' : ''}${isCurrent && variant === 'sidebar' ? ' current' : ''}`}
                onMouseEnter={onSelectIndex ? () => onSelectIndex(idx) : undefined}
                onClick={() => onJump(item.tab.id, item.pane.id)}
              >
                <span className="icon-badge">
                  <Terminal size={13} aria-hidden="true" />
                  <i className={statusDotClass} aria-hidden="true" />
                </span>
                <span className="activity-row-text">
                  <span className="activity-row-title">{item.label}</span>
                  <span className="activity-row-meta">{item.detail}</span>
                </span>
                <span
                  className={`activity-row-pill${item.group === 'working' && !(variant === 'modal' && isCurrent) ? ' working-dots' : ''}`}
                >
                  {rightBadge}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
