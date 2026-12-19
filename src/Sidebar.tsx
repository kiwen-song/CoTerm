import { useEffect, useState, type DragEvent, type MouseEvent } from 'react';
import { Command, Eye, Menu, Plus, Terminal, X } from 'lucide-react';
import { ActivityRows, useGroupedActivity } from './ActivityList';
import { summarizeWorkspaceActivity, tabActivityIndicator } from './activity';
import { collectTabPaneIds } from './layout';
import { paneDisplayPath, panePath, tabLabel, type DesktopInfo, type PaneState, type TabState } from './model';
import type { MenuPosition } from './TitleBar';

type Props = {
  mode: 'tabs' | 'activity';
  tabs: TabState[];
  panes: Record<string, PaneState>;
  active: string;
  activePaneId?: string;
  closingTabs: Set<string>;
  desktop?: DesktopInfo;
  processesByPane: Record<string, string[]>;
  menu?: MenuPosition;
  onMenu: (menu: MenuPosition) => void;
  onToggleActivity: () => void;
  onCommandPalette: () => void;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onRename: (id: string) => void;
  onReorder: (source: string, target: string, side: 'before' | 'after') => void;
  onTabMenu: (id: string, x: number, y: number) => void;
  onJumpActivity: (tabId: string, paneId: string) => void;
};

export function Sidebar({
  mode,
  tabs,
  panes,
  active,
  activePaneId,
  closingTabs,
  desktop,
  processesByPane,
  menu,
  onMenu,
  onToggleActivity,
  onCommandPalette,
  onSelect,
  onClose,
  onRename,
  onReorder,
  onTabMenu,
  onJumpActivity,
}: Props) {
  const [draggedId, setDraggedId] = useState<string>();
  const [dropTarget, setDropTarget] = useState<{ id: string; side: 'before' | 'after' }>();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (mode !== 'activity') return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [mode]);

  const activitySummary = summarizeWorkspaceActivity(tabs, panes, closingTabs, processesByPane);
  const { groups, flat, totalReporting } = useGroupedActivity(tabs, panes, closingTabs, processesByPane, desktop);
  const liveTabs = tabs.filter((tab) => !closingTabs.has(tab.id));

  function showMenu(event: MouseEvent<HTMLButtonElement>, kind: MenuPosition['kind']) {
    const bounds = event.currentTarget.getBoundingClientRect();
    onMenu({ kind, left: bounds.left, top: bounds.bottom + 5 });
  }

  function dragOver(event: DragEvent<HTMLDivElement>, id: string) {
    if (!draggedId || draggedId === id || closingTabs.has(id)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const bounds = event.currentTarget.getBoundingClientRect();
    setDropTarget({ id, side: event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after' });
  }

  return (
    <aside className="sidebar" aria-label="Sidebar">
      <div className="sidebar-header" data-tauri-drag-region>
        <div className="sidebar-header-left">
          <div className="app-identity" data-tauri-drag-region>
            <img src="/coterm.png" alt="CoTerm" draggable={false} />
          </div>
          <button
            className="icon-button main-trigger"
            aria-label="Main menu"
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'main'}
            data-menu-trigger="main"
            onClick={(e) => showMenu(e, 'main')}
            title="Main menu (Alt+F)"
          >
            <Menu />
          </button>
        </div>
        <div className="sidebar-header-right">
          <button
            className={`icon-button activity-trigger${mode === 'activity' ? ' active' : ''}`}
            title="Show Activity (Ctrl+.)"
            aria-label="Show activity"
            aria-pressed={mode === 'activity'}
            onClick={onToggleActivity}
          >
            <Eye />
            {activitySummary.badgeStatus && (
              <i className={`activity-corner-dot status-${activitySummary.badgeStatus}`} aria-hidden="true" />
            )}
          </button>
          <button
            className="icon-button"
            title="Command palette (Ctrl+Shift+P)"
            aria-label="Command palette"
            onClick={onCommandPalette}
          >
            <Command />
          </button>
          <button
            className="icon-button new-trigger"
            title="New tab (Ctrl+Shift+T)"
            aria-label="New tab"
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'new'}
            data-menu-trigger="new"
            onClick={(e) => showMenu(e, 'new')}
          >
            <Plus />
          </button>
        </div>
      </div>

      {mode === 'tabs' ? (
        <div className="sidebar-body">
          <div className="sidebar-workspace-heading" title={desktop?.hostname ?? 'Windows'}>
            Local workspace
          </div>
          <div
            className="sidebar-tab-list"
            role="tablist"
            aria-label="Terminal tabs"
            aria-orientation="vertical"
            onKeyDown={(e) => {
              if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                const button = (e.target as HTMLElement).closest<HTMLButtonElement>('.tab-select');
                const id = button?.dataset.tabId;
                if (button && id) {
                  e.preventDefault();
                  const bounds = button.getBoundingClientRect();
                  onTabMenu(id, bounds.left, bounds.bottom + 5);
                }
                return;
              }
              if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !liveTabs.length) return;
              if (e.altKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              const offset = e.key === 'ArrowUp' ? -1 : 1;
              const idx = liveTabs.findIndex((t) => t.id === active);
              onSelect(liveTabs[((idx < 0 ? 0 : idx) + offset + liveTabs.length) % liveTabs.length].id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(undefined);
            }}
          >
            {tabs.map((tab) => {
              const paneIds = collectTabPaneIds(tab);
              const activePane = panes[tab.activePaneId] ?? panes[paneIds[0]];
              const label = tabLabel(tab, panes, desktop);
              const fullPath = activePane ? panePath(activePane, desktop) : '';
              const displayPath = activePane ? paneDisplayPath(activePane, desktop) : '';
              const isClosing = closingTabs.has(tab.id);
              const isSelected = tab.id === active && !isClosing;
              const isExited = paneIds.some((pid) => Boolean(panes[pid]?.exited));
              const tabStatus = tabActivityIndicator(tab, panes, processesByPane);
              const dropSide = dropTarget?.id === tab.id ? dropTarget.side : undefined;

              return (
                <div
                  key={tab.id}
                  className={`sidebar-tab${isSelected ? ' selected' : ''}${isClosing ? ' closing' : ''}${draggedId === tab.id ? ' dragging-tab' : ''}${dropSide ? ` drop-${dropSide}` : ''}`}
                  draggable={!isClosing}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (!isClosing) onTabMenu(tab.id, e.clientX, e.clientY);
                  }}
                  onDragStart={(e) => {
                    if (isClosing) {
                      e.preventDefault();
                      return;
                    }
                    e.dataTransfer.setData('application/x-coterm-tab', tab.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDraggedId(tab.id);
                  }}
                  onDragOver={(e) => dragOver(e, tab.id)}
                  onDrop={(e) => {
                    e.preventDefault();
                    const source = e.dataTransfer.getData('application/x-coterm-tab');
                    if (source && dropTarget?.id === tab.id) onReorder(source, tab.id, dropTarget.side);
                    setDraggedId(undefined);
                    setDropTarget(undefined);
                  }}
                  onDragEnd={() => {
                    setDraggedId(undefined);
                    setDropTarget(undefined);
                  }}
                >
                  <button
                    className="tab-select sidebar-tab-select"
                    role="tab"
                    id={`tab-${tab.id}`}
                    data-tab-id={tab.id}
                    aria-controls={`pane-${tab.id}`}
                    aria-selected={isSelected}
                    tabIndex={isSelected ? 0 : -1}
                    title={fullPath ? `${label} — ${fullPath}` : label}
                    onClick={() => onSelect(tab.id)}
                    onDoubleClick={() => onRename(tab.id)}
                  >
                    <span className="icon-badge">
                      <Terminal size={12} aria-hidden="true" />
                      {(tabStatus.status === 'blocked' ||
                        tabStatus.status === 'failed' ||
                        tabStatus.status === 'working' ||
                        tabStatus.unread ||
                        isExited) && (
                        <i
                          className={`status-dot status-${tabStatus.status}${isExited ? ' exited' : ''}${tabStatus.unread ? ' unread' : ''}`}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="tab-text">
                      <span className="tab-name">{label}</span>
                      {!tab.name && displayPath && <span className="tab-path">{displayPath}</span>}
                    </span>
                  </button>
                  {tabStatus.status === 'working' && (
                    <span className="sidebar-working-dots" aria-hidden="true">
                      ···
                    </span>
                  )}
                  <button
                    className="tab-close icon-button"
                    title="Close tab"
                    aria-label={`Close ${label} tab`}
                    onClick={() => onClose(tab.id)}
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="sidebar-body sidebar-activity-body">
          <ActivityRows
            groups={groups}
            flat={flat}
            totalReporting={totalReporting}
            activeTabId={active}
            activePaneId={activePaneId}
            variant="sidebar"
            now={now}
            onJump={onJumpActivity}
          />
        </div>
      )}
    </aside>
  );
}
