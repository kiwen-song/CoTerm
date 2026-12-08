import { useRef, useState } from 'react';
import type { TerminalActivityEvent } from './activity';
import { collectPaneIds, computeLayoutGeometry, type SplitHandle } from './layout';
import type { DesktopInfo, PaneState, TabState, TerminalSettings } from './model';
import type { TerminalController } from './terminal';
import { TerminalPane } from './TerminalPane';

type Props = {
  tab: TabState;
  panes: Record<string, PaneState>;
  desktop?: DesktopInfo;
  settings: TerminalSettings;
  visible: boolean;
  tabFocused: boolean;
  onFocusPane: (tabId: string, paneId: string) => void;
  onDirectory: (paneId: string, cwd: string) => void;
  onTitle: (paneId: string, title: string) => void;
  onExitState: (paneId: string, exited?: string) => void;
  onActivity: (paneId: string, event: TerminalActivityEvent) => void;
  onSplit: (tabId: string, paneId: string, direction: 'vertical' | 'horizontal') => void;
  onDuplicate: (tabId: string, paneId: string) => void;
  onToggleMaximize: (tabId: string, paneId: string) => void;
  onClosePane: (tabId: string, paneId: string) => void;
  onShellExit: (tabId: string, paneId: string) => void;
  onUpdateRatio: (tabId: string, splitId: string, ratio: number) => void;
  onConfirmPaste: (text: string, accept: () => void) => void;
  onZoomDelta: (delta: number) => void;
  registerController: (paneId: string, controller: TerminalController | null) => void;
  findTrigger: { paneId: string; seq: number } | undefined;
};

export function SplitView({
  tab,
  panes,
  desktop,
  settings,
  visible,
  tabFocused,
  onFocusPane,
  onDirectory,
  onTitle,
  onExitState,
  onActivity,
  onSplit,
  onDuplicate,
  onToggleMaximize,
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

  const paneIds = collectPaneIds(tab.root);
  const { panes: rects, handles } = computeLayoutGeometry(tab.root);
  const isMaximized = Boolean(tab.maximizedPaneId && panes[tab.maximizedPaneId]);
  const hasMultiplePanes = paneIds.length > 1;

  function startDrag(handle: SplitHandle, e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    setDraggingId(handle.id);

    const onMove = (ev: PointerEvent) => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box || box.width <= 0 || box.height <= 0) return;
      if (handle.direction === 'vertical') {
        const pct = ((ev.clientX - box.left) / box.width) * 100;
        const ratio = (pct - handle.containerRect.left) / handle.containerRect.width;
        onUpdateRatio(tab.id, handle.id, ratio);
      } else {
        const pct = ((ev.clientY - box.top) / box.height) * 100;
        const ratio = (pct - handle.containerRect.top) / handle.containerRect.height;
        onUpdateRatio(tab.id, handle.id, ratio);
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

  return (
    <section
      ref={containerRef}
      className={`terminal-pane${visible ? ' active' : ' inactive'}${hasMultiplePanes ? ' multi-pane' : ''}`}
      role="tabpanel"
      id={`pane-${tab.id}`}
      aria-labelledby={`tab-${tab.id}`}
      aria-hidden={!visible}
      inert={!visible}
    >
      {paneIds.map((paneId) => {
        const pane = panes[paneId];
        if (!pane) return null;
        const paneMaximized = tab.maximizedPaneId === paneId;
        const hiddenByMaximize = isMaximized && !paneMaximized;
        const rect = paneMaximized
          ? { left: 0, top: 0, width: 100, height: 100 }
          : rects.get(paneId) ?? { left: 0, top: 0, width: 100, height: 100 };
        const paneVisible = visible && !hiddenByMaximize;
        const isActivePane = tab.activePaneId === paneId;
        const paneFocused = tabFocused && isActivePane && paneVisible;

        return (
          <div
            key={paneId}
            className={`split-pane-slot${hiddenByMaximize ? ' hidden-by-maximize' : ''}`}
            style={{
              left: `${rect.left}%`,
              top: `${rect.top}%`,
              width: `${rect.width}%`,
              height: `${rect.height}%`,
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
              showPaneCount={hasMultiplePanes}
              onFocusPane={(pid) => onFocusPane(tab.id, pid)}
              onDirectory={onDirectory}
              onTitle={onTitle}
              onExitState={onExitState}
              onActivity={onActivity}
              onSplit={(pid, dir) => onSplit(tab.id, pid, dir)}
              onDuplicate={(pid) => onDuplicate(tab.id, pid)}
              onToggleMaximize={(pid) => onToggleMaximize(tab.id, pid)}
              onClosePane={(pid) => onClosePane(tab.id, pid)}
              onShellExit={(pid) => onShellExit(tab.id, pid)}
              onConfirmPaste={onConfirmPaste}
              onZoomDelta={onZoomDelta}
              registerController={registerController}
              findTrigger={findTrigger?.paneId === paneId ? findTrigger.seq : 0}
            />
          </div>
        );
      })}

      {!isMaximized &&
        handles.map((handle) => {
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
              onPointerDown={(e) => startDrag(handle, e)}
            />
          );
        })}
    </section>
  );
}
