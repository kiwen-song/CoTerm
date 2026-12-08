import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Eye } from 'lucide-react';
import { ActivityRows, useGroupedActivity } from './ActivityList';
import type { DesktopInfo, PaneState, TabState } from './model';

type Props = {
  tabs: TabState[];
  panes: Record<string, PaneState>;
  activeTabId: string;
  activePaneId?: string;
  closingTabs: Set<string>;
  desktop?: DesktopInfo;
  processesByPane: Record<string, string[]>;
  closing: boolean;
  onJump: (tabId: string, paneId: string) => void;
  onClose: () => void;
};

export function ActivityModal({
  tabs,
  panes,
  activeTabId,
  activePaneId,
  closingTabs,
  desktop,
  processesByPane,
  closing,
  onJump,
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    inputRef.current?.focus();
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => {
      window.clearInterval(timer);
      if (dialog.open) dialog.close();
    };
  }, []);

  const { groups, flat, totalReporting } = useGroupedActivity(
    tabs,
    panes,
    closingTabs,
    processesByPane,
    desktop,
    query,
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, flat.length]);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, flat.length]);

  function activate(idx: number) {
    const item = flat[idx];
    if (!item) return;
    onClose();
    requestAnimationFrame(() => onJump(item.tab.id, item.pane.id));
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (!closing) onClose();
      return;
    }
    if (!flat.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => (i + 1) % flat.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => (i - 1 + flat.length) % flat.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      activate(selectedIndex);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="command-palette activity-modal"
      data-state={closing ? 'closing' : 'open'}
      aria-label="View Activity"
      onCancel={(e) => {
        e.preventDefault();
        if (!closing) onClose();
      }}
      onClick={(e) => {
        if (closing || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
      }}
    >
      <div className="palette-shell" onKeyDown={handleKeyDown}>
        <label className="palette-search">
          <Eye size={14} aria-hidden="true" />
          <input
            ref={inputRef}
            placeholder="View Activity..."
            aria-label="Filter activity"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="palette-list activity-modal-list" ref={listRef}>
          <ActivityRows
            groups={groups}
            flat={flat}
            totalReporting={totalReporting}
            activeTabId={activeTabId}
            activePaneId={activePaneId}
            selectedIndex={selectedIndex}
            variant="modal"
            now={now}
            onSelectIndex={setSelectedIndex}
            onJump={(tabId, paneId) => {
              onClose();
              requestAnimationFrame(() => onJump(tabId, paneId));
            }}
          />
        </div>
      </div>
    </dialog>
  );
}
