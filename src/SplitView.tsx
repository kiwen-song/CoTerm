import { useMemo, useRef, useState } from 'react';
import { Minimize2, Terminal } from 'lucide-react';
import type { TerminalActivityEvent } from './activity';
import type { PaneHeaderMode } from './appearance';
import {
  collectPaneIds,
  collectTabPaneIds,
  computeLayoutGeometry,
  type PaneRect,
  type SplitDirection,
  type SplitHandle,
} from './layout';
import { paneLabel, type DesktopInfo, type FloatingPaneState, type PaneState, type TabState, type TerminalSettings } from './model';
import type { TerminalController } from './terminal';
import { TerminalPane } from './TerminalPane';

type Props = {
  tabs: TabState[];
  activeTabId: string;
  closingTabs: Set<string>;
  panes: Record<string, PaneState>;
  desktop?: DesktopInfo;
  settings: TerminalSettings;
  paneHeaderMode: PaneHeaderMode;
  anyModalOpen: boolean;
  onFocusPane: (tabId: string, paneId: string) => void;
  onDirectory: (paneId: string, cwd: string) => void;
  onTitle: (paneId: string, title: string) => void;
  onExitState: (paneId: string, exited?: string) => void;
  onActivity: (paneId: string, event: TerminalActivityEvent) => void;
  onSplit: (tabId: string, paneId: string, direction: SplitDirection) => void;
  onDuplicate: (tabId: string, paneId: string) => void;
  onToggleMaximize: (tabId: string, paneId: string) => void;
  onToggleFloat: (tabId: string, paneId: string) => void;
  onUpdateFloat: (tabId: string, paneId: string, patch: Partial<FloatingPaneState>) => void;
  onRenamePane: (paneId: string) => void;
  onMovePaneToTab: (tabId: string, paneId: string) => void;
  onBalanceSplits: (tabId: string) => void;
  onClosePane: (tabId: string, paneId: string) => void;
  onShellExit: (tabId: string, paneId: string) => void;
  onUpdateRatio: (tabId: string, splitId: string, ratio: number) => void;
  onConfirmPaste: (text: string, accept: () => void) => void;
  onZoomDelta: (delta: number) => void;
  registerController: (paneId: string, controller: TerminalController | null) => void;
  findTrigger: { paneId: string; seq: number } | undefined;
};

type PanePlacement = {
  tab: TabState;
  rect: PaneRect;
  floating?: FloatingPaneState;
  isActiveTab: boolean;
  isMaximized: boolean;
  paneMaximized: boolean;
  hiddenByMaximize: boolean;
  isMinimized: boolean;
  tiledCount: number;
  totalCount: number;
};

export function SplitView({
  tabs,
  activeTabId,
  closingTabs,
  panes,
  desktop,
  settings,
  paneHeaderMode,
  anyModalOpen,
  onFocusPane,
  onDirectory,
  onTitle,
  onExitState,
  onActivity,
  onSplit,
  onDuplicate,
  onToggleMaximize,
  onToggleFloat,
  onUpdateFloat,
  onRenamePane,
  onMovePaneToTab,
  onBalanceSplits,
  onClosePane,
  onShellExit,
  onUpdateRatio,
  onConfirmPaste,
  onZoomDelta,
  registerController,
  findTrigger,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const liveTabsCount = tabs.filter((t) => !closingTabs.has(t.id)).length;

  const { placements, activeHandles, activeFloatingMinimized, activeTab } = useMemo(() => {
    const map = new Map<string, PanePlacement>();
    let handles: SplitHandle[] = [];
    let minimized: FloatingPaneState[] = [];
    let currentTab: TabState | undefined;

    for (const tab of tabs) {
      const isActiveTab = tab.id === activeTabId && !closingTabs.has(tab.id);
      const tiledIds = collectPaneIds(tab.root);
      const totalIds = collectTabPaneIds(tab);
      const { panes: rects, handles: tabHandles } = computeLayoutGeometry(tab.root);
      const isMaximized = Boolean(tab.maximizedPaneId && panes[tab.maximizedPaneId] && tiledIds.includes(tab.maximizedPaneId));

      if (isActiveTab) {
        currentTab = tab;
        if (!isMaximized) handles = tabHandles;
        minimized = (tab.floatingPanes ?? []).filter((f) => f.minimized);
      }

      for (const paneId of tiledIds) {
        const paneMaximized = isMaximized && tab.maximizedPaneId === paneId;
        const hiddenByMaximize = isMaximized && !paneMaximized;
        const rect = paneMaximized
          ? { left: 0, top: 0, width: 100, height: 100 }
          : rects.get(paneId) ?? { left: 0, top: 0, width: 100, height: 100 };
        map.set(paneId, {
          tab,
          rect,
          isActiveTab,
          isMaximized,
          paneMaximized,
          hiddenByMaximize,
          isMinimized: false,
          tiledCount: tiledIds.length,
          totalCount: totalIds.length,
        });
      }

      for (const floating of tab.floatingPanes ?? []) {
        map.set(floating.paneId, {
          tab,
          rect: { left: floating.x, top: floating.y, width: floating.width, height: floating.height },
          floating,
          isActiveTab,
          isMaximized,
          paneMaximized: false,
          hiddenByMaximize: false,
          isMinimized: Boolean(floating.minimized),
          tiledCount: tiledIds.length,
          totalCount: totalIds.length,
        });
      }
    }

    return {
      placements: map,
      activeHandles: handles,
      activeFloatingMinimized: minimized,
      activeTab: currentTab,
    };
  }, [tabs, activeTabId, closingTabs, panes]);

  function startDividerDrag(tabId: string, handle: SplitHandle, e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingId(handle.id);

    const onMove = (ev: PointerEvent) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0 || box.height <= 0) return;
      if (handle.direction === 'vertical') {
        const pct = ((ev.clientX - box.left) / box.width) * 100;
        const ratio = (pct - handle.containerRect.left) / handle.containerRect.width;
        onUpdateRatio(tabId, handle.id, ratio);
      } else {
        const pct = ((ev.clientY - box.top) / box.height) * 100;
        const ratio = (pct - handle.containerRect.top) / handle.containerRect.height;
        onUpdateRatio(tabId, handle.id, ratio);
      }
    };

    const onUp = () => {
      setDraggingId(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function startFloatDrag(tabId: string, floating: FloatingPaneState, e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const box = containerRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = floating.x;
    const origY = floating.y;

    const onMove = (ev: PointerEvent) => {
      const dx = ((ev.clientX - startX) / box.width) * 100;
      const dy = ((ev.clientY - startY) / box.height) * 100;
      const x = Math.min(Math.max(1, origX + dx), Math.max(1, 99 - floating.width));
      const y = Math.min(Math.max(1, origY + dy), Math.max(1, 99 - floating.height));
      onUpdateFloat(tabId, floating.paneId, { x, y });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function startFloatResize(tabId: string, floating: FloatingPaneState, e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const box = containerRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = floating.width;
    const origH = floating.height;

    const onMove = (ev: PointerEvent) => {
      const dw = ((ev.clientX - startX) / box.width) * 100;
      const dh = ((ev.clientY - startY) / box.height) * 100;
      const width = Math.min(98 - floating.x, Math.max(22, origW + dw));
      const height = Math.min(98 - floating.y, Math.max(22, origH + dh));
      onUpdateFloat(tabId, floating.paneId, { width, height });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  const paneEntries = Object.values(panes);

  return (
    <div
      ref={containerRef}
      className="terminal-deck"
      role="tabpanel"
      id={activeTab ? `pane-${activeTab.id}` : undefined}
      aria-labelledby={activeTab ? `tab-${activeTab.id}` : undefined}
    >
      {paneEntries.map((pane) => {
        const placement = placements.get(pane.id);
        if (!placement) return null;
        const { tab, rect, floating, isActiveTab, paneMaximized, hiddenByMaximize, isMinimized, tiledCount, totalCount } =
          placement;
        const paneVisible = isActiveTab && !hiddenByMaximize && !isMinimized;
        const isActivePane = tab.activePaneId === pane.id;
        const paneFocused = isActiveTab && !anyModalOpen && isActivePane && paneVisible;
        const hasMultiplePanes = totalCount > 1;

        return (
          <div
            key={pane.id}
            className={`split-pane-slot terminal-pane${isActiveTab ? ' active' : ' inactive'}${hasMultiplePanes && isActiveTab ? ' multi-pane' : ''}${floating ? ' floating-pane-slot' : ''}${hiddenByMaximize || isMinimized ? ' hidden-by-maximize' : ''}`}
            aria-hidden={!paneVisible}
            inert={!paneVisible}
            style={{
              left: `${rect.left}%`,
              top: `${rect.top}%`,
              width: `${rect.width}%`,
              height: `${rect.height}%`,
              zIndex: floating ? (isActivePane ? 6 : 5) : 1,
            }}
          >
            <TerminalPane
              pane={pane}
              desktop={desktop}
              settings={settings}
              visible={paneVisible}
              focused={paneFocused}
              isActivePane={isActivePane && hasMultiplePanes}
              canClosePane={true}
              isMaximized={paneMaximized}
              isFloating={Boolean(floating)}
              canFloat={Boolean(floating) || tiledCount > 1}
              canMoveToTab={liveTabsCount > 1}
              showPaneCount={tiledCount > 1}
              paneHeaderMode={paneHeaderMode}
              onFocusPane={(pid) => onFocusPane(tab.id, pid)}
              onDirectory={onDirectory}
              onTitle={onTitle}
              onExitState={onExitState}
              onActivity={onActivity}
              onSplit={(pid, dir) => onSplit(tab.id, pid, dir)}
              onDuplicate={(pid) => onDuplicate(tab.id, pid)}
              onToggleMaximize={(pid) => onToggleMaximize(tab.id, pid)}
              onToggleFloat={(pid) => onToggleFloat(tab.id, pid)}
              onMinimizeFloat={
                floating ? (pid) => onUpdateFloat(tab.id, pid, { minimized: true }) : undefined
              }
              onRenamePane={onRenamePane}
              onMovePaneToTab={(pid) => onMovePaneToTab(tab.id, pid)}
              onBalanceSplits={() => onBalanceSplits(tab.id)}
              onDragFloatStart={floating ? (_pid, e) => startFloatDrag(tab.id, floating, e) : undefined}
              onResizeFloatStart={floating ? (_pid, e) => startFloatResize(tab.id, floating, e) : undefined}
              onClosePane={(pid) => onClosePane(tab.id, pid)}
              onShellExit={(pid) => onShellExit(tab.id, pid)}
              onConfirmPaste={onConfirmPaste}
              onZoomDelta={onZoomDelta}
              registerController={registerController}
              findTrigger={findTrigger?.paneId === pane.id ? findTrigger.seq : 0}
            />
          </div>
        );
      })}

      {activeTab &&
        activeHandles.map((handle) => {
          const isVertical = handle.direction === 'vertical';
          const style = isVertical
            ? {
                left: `${handle.splitPos}%`,
                top: `${handle.containerRect.top}%`,
                height: `${handle.containerRect.height}%`,
              }
            : {
                top: `${handle.splitPos}%`,
                left: `${handle.containerRect.left}%`,
                width: `${handle.containerRect.width}%`,
              };
          return (
            <div
              key={handle.id}
              role="separator"
              aria-orientation={isVertical ? 'vertical' : 'horizontal'}
              className={`split-divider ${handle.direction}${draggingId === handle.id ? ' dragging' : ''}`}
              style={style}
              onPointerDown={(e) => startDividerDrag(activeTab.id, handle, e)}
            />
          );
        })}

      {activeTab && activeFloatingMinimized.length > 0 && (
        <div className="floating-minimized-bar" aria-label="Minimized floating panes">
          {activeFloatingMinimized.map((floating) => {
            const pane = panes[floating.paneId];
            if (!pane) return null;
            return (
              <button
                key={floating.paneId}
                type="button"
                className="floating-minimized-chip"
                onClick={() => onUpdateFloat(activeTab.id, floating.paneId, { minimized: false })}
                title="Restore floating pane"
              >
                <Terminal size={12} aria-hidden="true" />
                <span>{paneLabel(pane, desktop)}</span>
                <Minimize2 size={11} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
