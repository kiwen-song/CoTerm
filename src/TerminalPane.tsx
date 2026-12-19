import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CaseSensitive,
  Maximize2,
  Minimize2,
  Minus,
  PanelLeft,
  PanelTop,
  PictureInPicture2,
  Regex,
  Search,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import type { TerminalActivityEvent } from './activity';
import type { PaneHeaderMode } from './appearance';
import type { SplitDirection } from './layout';
import { cleanPaneTitle, paneDisplayPath, paneLabel, panePath, type DesktopInfo, type PaneState, type TerminalSettings } from './model';
import { attachTerminal, type ExitInfo, type SearchMatchState, type TerminalController } from './terminal';

type Props = {
  pane: PaneState;
  desktop?: DesktopInfo;
  settings: TerminalSettings;
  visible: boolean;
  focused: boolean;
  isActivePane: boolean;
  canClosePane: boolean;
  isMaximized: boolean;
  isFloating?: boolean;
  canFloat?: boolean;
  canMoveToTab?: boolean;
  showPaneCount: boolean;
  paneHeaderMode?: PaneHeaderMode;
  onFocusPane: (paneId: string) => void;
  onDirectory: (paneId: string, cwd: string) => void;
  onTitle: (paneId: string, title: string) => void;
  onExitState: (paneId: string, exited?: string) => void;
  onActivity: (paneId: string, event: TerminalActivityEvent) => void;
  onSplit: (paneId: string, direction: SplitDirection) => void;
  onDuplicate: (paneId: string) => void;
  onToggleMaximize: (paneId: string) => void;
  onToggleFloat: (paneId: string) => void;
  onMinimizeFloat?: (paneId: string) => void;
  onRenamePane: (paneId: string) => void;
  onMovePaneToTab: (paneId: string) => void;
  onBalanceSplits: () => void;
  onDragFloatStart?: (paneId: string, e: React.PointerEvent<HTMLDivElement>) => void;
  onResizeFloatStart?: (paneId: string, e: React.PointerEvent<HTMLDivElement>) => void;
  onClosePane: (paneId: string) => void;
  onShellExit: (paneId: string) => void;
  onConfirmPaste: (text: string, accept: () => void) => void;
  onZoomDelta: (delta: number) => void;
  registerController: (paneId: string, controller: TerminalController | null) => void;
  findTrigger: number;
};

type ContextMenuState = { x: number; y: number };

export function TerminalPane({
  pane,
  desktop,
  settings,
  visible,
  focused,
  isActivePane,
  canClosePane,
  isMaximized,
  isFloating = false,
  canFloat = false,
  canMoveToTab = false,
  showPaneCount,
  paneHeaderMode = 'always',
  onFocusPane,
  onDirectory,
  onTitle,
  onExitState,
  onActivity,
  onSplit,
  onDuplicate,
  onToggleMaximize,
  onToggleFloat,
  onMinimizeFloat,
  onRenamePane,
  onMovePaneToTab,
  onBalanceSplits,
  onDragFloatStart,
  onResizeFloatStart,
  onClosePane,
  onShellExit,
  onConfirmPaste,
  onZoomDelta,
  registerController,
  findTrigger,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<TerminalController | null>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const contextRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const [attempt, setAttempt] = useState(0);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regexMode, setRegexMode] = useState(false);
  const [matchState, setMatchState] = useState<SearchMatchState>({ resultIndex: -1, resultCount: 0 });
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const callbacksRef = useRef({
    onDirectory,
    onTitle,
    onExitState,
    onActivity,
    onClosePane,
    onShellExit,
    onConfirmPaste,
    onZoomDelta,
  });
  callbacksRef.current = {
    onDirectory,
    onTitle,
    onExitState,
    onActivity,
    onClosePane,
    onShellExit,
    onConfirmPaste,
    onZoomDelta,
  };

  useEffect(() => {
    const controller = attachTerminal(host.current!, {
      paneId: pane.id,
      profileId: pane.profileId,
      cwd: pane.cwd,
      settings: settingsRef.current,
      visible,
      onExit(info: ExitInfo) {
        if (info.exitCode === 0 && !info.error) {
          callbacksRef.current.onShellExit(pane.id);
        } else {
          const msg = info.error ?? `Process exited with code ${info.exitCode ?? 'unknown'}.`;
          callbacksRef.current.onExitState(pane.id, msg);
        }
      },
      onActivity(event) {
        callbacksRef.current.onActivity(pane.id, event);
      },
      onDirectory(cwd) {
        callbacksRef.current.onDirectory(pane.id, cwd);
      },
      onTitle(title) {
        callbacksRef.current.onTitle(pane.id, title);
      },
      onSearchResults(res) {
        setMatchState(res);
      },
      onContextMenu(x, y) {
        onFocusPane(pane.id);
        setContextMenu({ x, y });
      },
      onConfirmPaste(text, accept) {
        callbacksRef.current.onConfirmPaste(text, accept);
      },
      onZoomDelta(delta) {
        callbacksRef.current.onZoomDelta(delta);
      },
    });
    instance.current = controller;
    registerController(pane.id, controller);
    return () => {
      registerController(pane.id, null);
      instance.current = null;
      controller.dispose();
    };
  }, [pane.id, pane.profileId, attempt, registerController]);

  useEffect(() => {
    instance.current?.setVisible(visible);
  }, [visible]);

  useEffect(() => {
    instance.current?.updateSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (focused && !findOpen && !contextMenu) {
      instance.current?.focus();
    }
  }, [focused, attempt, findOpen, contextMenu]);

  useEffect(() => {
    if (findTrigger > 0) {
      setFindOpen(true);
      requestAnimationFrame(() => {
        findInput.current?.focus();
        findInput.current?.select();
      });
    }
  }, [findTrigger]);

  useEffect(() => {
    if (!findOpen) return;
    instance.current?.findNext(findQuery, { caseSensitive, regex: regexMode, incremental: true });
  }, [findOpen, findQuery, caseSensitive, regexMode]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = (e: PointerEvent) => {
      if (!contextRef.current?.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [contextMenu]);

  function closeFind() {
    setFindOpen(false);
    instance.current?.clearSearch();
    instance.current?.focus();
  }

  function handleFindKeys(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeFind();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        instance.current?.findPrevious(findQuery, { caseSensitive, regex: regexMode });
      } else {
        instance.current?.findNext(findQuery, { caseSensitive, regex: regexMode });
      }
    }
  }

  const label = paneLabel(pane, desktop);
  const fullPath = panePath(pane, desktop);
  const displayPath = paneDisplayPath(pane, desktop);
  const cleanedTitle = cleanPaneTitle(pane.title, label, fullPath);
  const hasExit = Boolean(pane.exited);
  const showHeader =
    isFloating || paneHeaderMode === 'always' || (paneHeaderMode === 'multi' && showPaneCount);
  const menuLeft = contextMenu ? Math.min(contextMenu.x, window.innerWidth - 220) : 0;
  const menuTop = contextMenu ? Math.min(contextMenu.y, window.innerHeight - 380) : 0;

  return (
    <div
      className={`terminal-pane-cell${isActivePane ? ' pane-focused' : ''}${isFloating ? ' pane-floating' : ''}${showHeader ? '' : ' pane-header-hidden'}`}
      data-pane-id={pane.id}
      onPointerDown={() => onFocusPane(pane.id)}
    >
      {showHeader && (
        <div
          className="pane-toolbar"
          onPointerDown={isFloating && onDragFloatStart ? (e) => onDragFloatStart(pane.id, e) : undefined}
          onDoubleClick={() => onRenamePane(pane.id)}
        >
        <div className="pane-caption">
          <i
            className={`status-dot status-${pane.activity.status}${hasExit ? ' exited' : ''}${pane.activity.unread ? ' unread' : ''}`}
            aria-hidden="true"
          />
          <TerminalIcon size={13} />
          <span className="pane-shell">{label}</span>
          {cleanedTitle && (
            <span className="pane-title-sep" title={cleanedTitle}>
              · {cleanedTitle}
            </span>
          )}
          {displayPath && (
            <span className="path" title={fullPath}>
              {displayPath}
            </span>
          )}
        </div>
        <div className="pane-tools">
          <button
            className="icon-button"
            title="Split right (Ctrl+Shift+E)"
            aria-label="Split vertically"
            onClick={(e) => {
              e.stopPropagation();
              onSplit(pane.id, 'right');
            }}
          >
            <PanelLeft />
          </button>
          <button
            className="icon-button"
            title="Split down (Ctrl+Shift+O)"
            aria-label="Split horizontally"
            onClick={(e) => {
              e.stopPropagation();
              onSplit(pane.id, 'bottom');
            }}
          >
            <PanelTop />
          </button>
          <button
            className={`icon-button${isFloating ? ' active' : ''}`}
            title={isFloating ? 'Dock pane (Ctrl+Alt+Enter)' : 'Float pane (Ctrl+Alt+Enter)'}
            aria-label={isFloating ? 'Dock pane' : 'Float pane'}
            disabled={!canFloat && !isFloating}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFloat(pane.id);
            }}
          >
            <PictureInPicture2 />
          </button>
          {isFloating && onMinimizeFloat ? (
            <button
              className="icon-button"
              title="Minimize floating window (Ctrl+Alt+M)"
              aria-label="Minimize floating window"
              onClick={(e) => {
                e.stopPropagation();
                onMinimizeFloat(pane.id);
              }}
            >
              <Minus />
            </button>
          ) : (
            <button
              className="icon-button"
              title={isMaximized ? 'Restore pane (Ctrl+Shift+Z)' : 'Maximize pane (Ctrl+Shift+Z)'}
              aria-label={isMaximized ? 'Restore pane' : 'Maximize pane'}
              disabled={!showPaneCount && !isMaximized}
              onClick={(e) => {
                e.stopPropagation();
                onToggleMaximize(pane.id);
              }}
            >
              {isMaximized ? <Minimize2 /> : <Maximize2 />}
            </button>
          )}
          <button
            className="icon-button"
            title="Close pane"
            aria-label="Close pane"
            disabled={!canClosePane}
            onClick={(e) => {
              e.stopPropagation();
              onClosePane(pane.id);
            }}
          >
            <X />
          </button>
        </div>
      </div>
      )}

      {findOpen && (
        <div className="find-bar" role="search" aria-label="Find in terminal">
          <Search size={13} className="find-icon" aria-hidden="true" />
          <input
            ref={findInput}
            className="find-input"
            placeholder="Find in terminal…"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={handleFindKeys}
          />
          <span className="find-count">
            {findQuery
              ? matchState.resultCount > 0
                ? `${Math.max(1, matchState.resultIndex + 1)} / ${matchState.resultCount}`
                : '0 / 0'
              : ''}
          </span>
          <button
            type="button"
            className={`icon-button find-toggle${caseSensitive ? ' active' : ''}`}
            title="Match case"
            aria-pressed={caseSensitive}
            onClick={() => setCaseSensitive((v) => !v)}
          >
            <CaseSensitive />
          </button>
          <button
            type="button"
            className={`icon-button find-toggle${regexMode ? ' active' : ''}`}
            title="Use regular expression"
            aria-pressed={regexMode}
            onClick={() => setRegexMode((v) => !v)}
          >
            <Regex />
          </button>
          <button
            type="button"
            className="icon-button"
            title="Previous match (Shift+Enter)"
            aria-label="Previous match"
            onClick={() => instance.current?.findPrevious(findQuery, { caseSensitive, regex: regexMode })}
          >
            <ArrowUp />
          </button>
          <button
            type="button"
            className="icon-button"
            title="Next match (Enter)"
            aria-label="Next match"
            onClick={() => instance.current?.findNext(findQuery, { caseSensitive, regex: regexMode })}
          >
            <ArrowDown />
          </button>
          <button type="button" className="icon-button" title="Close find (Esc)" aria-label="Close find" onClick={closeFind}>
            <X />
          </button>
        </div>
      )}

      <div className="terminal-host" ref={host} />

      {pane.exited && (
        <div className="exit-status" role="status">
          <span>{pane.exited}</span>
          <div className="exit-actions">
            {canClosePane && (
              <button className="secondary-button" onClick={() => onClosePane(pane.id)}>
                Close pane
              </button>
            )}
            <button
              className="primary-button"
              onClick={() => {
                onExitState(pane.id, undefined);
                onActivity(pane.id, { kind: 'reset', at: Date.now() });
                setAttempt((n) => n + 1);
              }}
            >
              Restart shell
            </button>
          </div>
        </div>
      )}

      {contextMenu && (
        <div
          ref={contextRef}
          className="menu-surface pane-context-menu"
          role="menu"
          style={{ left: menuLeft, top: menuTop }}
        >
          <button
            role="menuitem"
            className="menu-row"
            disabled={!instance.current?.hasSelection()}
            onClick={() => {
              instance.current?.copySelection();
              setContextMenu(null);
            }}
          >
            <span>Copy</span>
            <kbd>Ctrl+Shift+C</kbd>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              void instance.current?.pasteFromClipboard();
              setContextMenu(null);
            }}
          >
            <span>Paste</span>
            <kbd>Ctrl+Shift+V</kbd>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              instance.current?.selectAll();
              setContextMenu(null);
            }}
          >
            <span>Select All</span>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              setContextMenu(null);
              setFindOpen(true);
              requestAnimationFrame(() => findInput.current?.focus());
            }}
          >
            <span>Find…</span>
            <kbd>Ctrl+Shift+F</kbd>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              instance.current?.clearBuffer();
              setContextMenu(null);
            }}
          >
            <span>Clear Buffer</span>
          </button>
          <div className="menu-separator" />
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              setContextMenu(null);
              onSplit(pane.id, 'right');
            }}
          >
            <span>Split Right</span>
            <kbd>Ctrl+Shift+E</kbd>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              setContextMenu(null);
              onSplit(pane.id, 'bottom');
            }}
          >
            <span>Split Down</span>
            <kbd>Ctrl+Shift+O</kbd>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              setContextMenu(null);
              onSplit(pane.id, 'left');
            }}
          >
            <span>Split Left</span>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              setContextMenu(null);
              onSplit(pane.id, 'top');
            }}
          >
            <span>Split Top</span>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              setContextMenu(null);
              onDuplicate(pane.id);
            }}
          >
            <span>Duplicate Pane</span>
            <kbd>Ctrl+Shift+D</kbd>
          </button>
          <div className="menu-separator" />
          <button
            role="menuitem"
            className="menu-row"
            disabled={!canFloat && !isFloating}
            onClick={() => {
              setContextMenu(null);
              onToggleFloat(pane.id);
            }}
          >
            <span>{isFloating ? 'Dock Pane' : 'Float Pane'}</span>
            <kbd>Ctrl+Alt+Enter</kbd>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            onClick={() => {
              setContextMenu(null);
              onRenamePane(pane.id);
            }}
          >
            <span>Rename Pane…</span>
          </button>
          <button
            role="menuitem"
            className="menu-row"
            disabled={!canMoveToTab}
            onClick={() => {
              setContextMenu(null);
              onMovePaneToTab(pane.id);
            }}
          >
            <span>Move Pane to Tab…</span>
          </button>
          {showPaneCount && !isFloating && (
            <button
              role="menuitem"
              className="menu-row"
              onClick={() => {
                setContextMenu(null);
                onBalanceSplits();
              }}
            >
              <span>Balance Splits</span>
            </button>
          )}
          {canClosePane && (
            <>
              <div className="menu-separator" />
              <button
                role="menuitem"
                className="menu-row"
                onClick={() => {
                  setContextMenu(null);
                  onClosePane(pane.id);
                }}
              >
                <span>Close Pane</span>
              </button>
            </>
          )}
        </div>
      )}
      {isFloating && onResizeFloatStart && (
        <div
          className="floating-resize-handle"
          onPointerDown={(e) => {
            e.stopPropagation();
            onResizeFloatStart(pane.id, e);
          }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
